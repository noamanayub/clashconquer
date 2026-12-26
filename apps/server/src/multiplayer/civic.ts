import {
  ATTACK_CANCEL_WINDOW_MS,
  CIVIC_HOLD_MS, CIVIC_RANGE, CIVIC_STRIKE_COOLDOWN_MS, ITEM_DEFINITIONS,
  JOB_COOLDOWN_MS, JAIL_BEDS, JAIL_BOXES, JAIL_CELL_MAX_Z, JAIL_CHAMBER_BOUNDS, JAIL_CHAMBER_SPAWN, JAIL_CHESTS, JAIL_DOORS, JAIL_ESCAPE,
  JAIL_SPAWN, MOVE, NPC_RESPAWN_MS, NPC_ROSTER, SPAWN, WANTED_CONCEAL_MS,
  applyPenaltyToStats, bountyRewardForStars, civicLineOfSight, freshCivicSave, isCastleGuardian, npcFightsBack, PRISON_KEY_IDS, wantedStarsForKills,
  npcCombatProfile, npcAttackProgress, segmentDistance, NPC_TRADE_COOLDOWN_MS, prisonTradeOfferForNpc,
  withinMeleeArc, shieldImpact,
  isPotion, isShield, itemEffect, effectiveItemStats, LEGENDARY_CHESTS, LEGENDARY_LOOT,
  instrumentAbility, weaponAbility, type PerformanceCue,
  loadoutVitalLimits,
  ARENA_STEWARD_ID, CHAMPIONS_ARENA, MAX_HP, MAX_STAMINA, sparringEquipment,
  CROP_BY_ID, OUTLAW_BY_ID, WORLD_SHOP_BY_ID, inOutlawWard, shopAttendantPosition,
  BLACKGLASS_BEDS, BLACKGLASS_BED_BY_ID, BLACKGLASS_GATE_PATHS, BLACKGLASS_PIT, BLACKGLASS_RESPAWN, inBlackglassPit, nearBlackglassBed,
  drawsTeasing, hashId,
  VILLAGE_FOOL_ID, ARENA_ENTRY, ARENA_KNOCKDOWN_HP, COMBATANT_PROFILE, challengeVerdict, npcMood, type ChallengeVerdict,
  DUNGEON_GATE_MONSTER_VALLEY, DUNGEON_GATE_VILLAGE, MONSTER_VALLEY_BOXES, isHostileMonster, isMonsterNpc,
  type CivicZone,
  type PublicEquippedItems,
  type ItemId, type Element,
  type CivicCommand, type CivicSnapshot, type NpcDefinition, type NpcState, type NpcAttackState, type NpcCombatProfile,
} from "@clash/shared";
import { dodgesBlows } from "@clash/shared/motion";
import type { Lease, MultiplayerService } from "./service.js";
import { HttpError } from "../http-error.js";
import { randomUUID } from "node:crypto";
import { WorldPhysics } from "./physics.js";
import { ChampionsArena } from "./champions-arena.js";
import { Settlement, type SettlementSave } from "./settlement.js";
import { SettlementEconomy } from "./settlement-economy.js";
import { FreeWill } from "./free-will.js";
import { emptyPerception, type NpcPerception } from "./npc-brain.js";
import { farmWaypoint, residentWaypoint } from "./farm-path.js";
import { canWalk, crowds, overBridge, stride, wayAround } from "./npc-steering.js";
import { TownTalk, type Talker } from "./npc-talk.js";
import { BlackglassPit } from "./blackglass-pit.js";

export const civicState = (lease: Lease) => lease.civic ??= freshCivicSave();
const isInsideCastle = (p: { x: number; z: number }) =>
  Math.abs(p.x) < 23.5 && p.z > -71.5 && p.z < -52;
const planarDistance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const MONSTER_AGGRO_RADIUS = { deo: 46, dragon: 50, orc: 30, goblin: 26, elf: 0 } as const;
const MONSTER_LEASH_RADIUS = 85;
const MONSTER_PACK_RALLY_RADIUS = 18;
const ELF_DEFEND_RADIUS = 24;
const MONSTER_GATE_INTERACT_RADIUS = 7.0;
const inMonsterSanctuary = (p: { x: number; z: number }) =>
  Math.hypot(p.x, p.z) < DUNGEON_GATE_MONSTER_VALLEY.safeRadius;
const monsterChaseSpeed = (race: NpcDefinition["race"]) => {
  if (race === "goblin") return 4.2;
  if (race === "dragon") return 4.0;
  if (race === "deo") return 3.4;
  return 3.6;
};
const wardPaths = [...BLACKGLASS_GATE_PATHS, ...BLACKGLASS_BEDS.flatMap((bed, i) => i % 2 === 0 ? [bed.door, bed.hall] : [])];
const giftDay = (now: number) => Math.floor(now / 86_400_000);
const giftKey = (shopId: string) => `blackglass-gift:${shopId}`;
interface Hold { action: "attack" | "friend" | "trade"; targetId: string; startedAt: number; pulseAt: number }
const OPEN_STEPS = [0, 0.7, -0.7, 1.4, -1.4].map((offset) => [offset, false] as const);
const CROWDED_STEPS = [...[0, 0.5, 1, 1.5, -0.7, -1.4].map((offset) => [offset, true] as const), ...OPEN_STEPS];
interface Resident {
  def: NpcDefinition;
  x: number;
  z: number;
  facing: number;
  speed: number;
  /** nobody walks at quite the same pace */
  gait: number;
  blockedAt?: number;
  idle?: { asked: { x: number; z: number }; spot: { x: number; z: number } };
  carrying?: NpcState["carrying"];
  health: number;
  maxHp: number;
  tier: number;
  attack: number;
  respawnAt: number | null;
  lastStrike: number;
  attackState: NpcAttackState | null;
  lastAttackStep: number;
  enemy: string | null;
  activity?: string;
  pose?: "sleeping";
  wardBed?: string;
  elevation?: number;
  path?: { goal: { x: number; z: number }; waypoint: { x: number; z: number }; obstacles: Parameters<typeof civicLineOfSight>[2]; until?: number };
}
interface Host {
  members: Map<string, Lease>;
  physics: () => WorldPhysics;
  eligible: (lease: Lease) => boolean;
  livingWorld?: boolean;
  worldShard?: number;
  challenge: (lease: Lease, targetId: string) => Promise<unknown>;
  onPlayerDeathDrop?: (
    lease: Lease,
    x: number,
    y: number,
    z: number,
    zone: CivicZone,
  ) => Promise<void>;
}
export class CivicController {
  readonly jail = new WorldPhysics("jail");
  readonly monsterValley = new WorldPhysics("monster_valley");
  readonly residents = new Map<string, Resident>(
    NPC_ROSTER.map((def) => [
      def.id,
      {
        def,
        x: def.x,
        z: def.z,
        facing: WORLD_SHOP_BY_ID.get(def.id)?.stall?.[2] ?? 0,
        speed: 0,
        gait: 0.92 + (hashId(def.id) % 19) / 100,
        health: def.hp,
        maxHp: def.hp,
        tier: 1,
        attack: def.job === "jail_guard" || def.job === "warrior" || def.job === "magician" ? 18 : 9,
        respawnAt: null,
        lastStrike: 0,
        attackState: null,
        lastAttackStep: 0,
        enemy: null,
      },
    ]),
  );
  readonly holds = new Map<string, Hold>();
  readonly attacks = new Map<string, Set<string>>();
  private attackCancelDeadlines = new Map<string, Map<string, number>>();
  private pendingFights = new Map<
    string,
    { id: string; initiatorId: string; targetId: string; expiresAt: number }
  >();
  private unlockedJailDoors = new Map<string, Set<string>>();
  private prisonHostile = new Set<string>();
  private prisonChamber = new Set<string>();
  private escaping = new Set<string>();
  private lastSleep = new Map<string, number>();
  private trades = new Map<string, { targetId: string; until: number }>();
  private strikeReadyAt = new Map<string, number>();
  private performanceReadyAt = new Map<string, number>();
  private musicWards = new Map<string, { until: number; reduction: number }>();
  private performances: (PerformanceCue & { zone: CivicZone })[] = [];
  private npcFriends = new Map<string, Set<string>>();
  private lastTick = 0;
  private effects = new Map<string, { sourceId: string; targetId: string; element: Element; damage: number; nextAt: number; expiresAt: number; busy: boolean }>();
  private projectiles: (NonNullable<CivicSnapshot["projectiles"]>[number] & { sourceId: string; targetId: string; damage: number; upgradeLevel: number })[] = [];
  private legendaryOpened = new Map<string, Set<string>>();
  private legendaryRefreshAt = 0;
  readonly will = new FreeWill();
  private readonly talk = new TownTalk((id, text, now, ms) => this.will.say(id, text, now, ms));
  private greetAt = 0;
  readonly arena = new ChampionsArena({
    guestDone: (id, won, opponentLevel) => this.arenaBoutDone(id, won, opponentLevel),
    physics: () => this.host.physics(),
    prepare: (lease) => {
      this.clearRelations(lease.userId);
      this.clearEffects(lease.userId);
      this.projectiles = this.projectiles.filter((p) => p.sourceId !== lease.userId && p.targetId !== lease.userId);
      for (const [id, fight] of this.pendingFights) {
        if (fight.initiatorId === lease.userId || fight.targetId === lease.userId) this.cancelPendingFight(id, "The challenger entered the sparring ring.");
      }
    },
    settle: (lease) => {
      this.syncGearVitals(lease);
      // Persist at the room checkpoint, where movement, vitals and civic data are saved together.
      lease.lastSavedKey = undefined;
    },
  });
  private readonly settlement = new Settlement();
  private readonly economy: SettlementEconomy | null;
  private readonly pit = new BlackglassPit();
  private plansLeft = 0;
  private wardFollowers = new Map<string, string>();
  private wardDefense = new Map<string, { leader: string; attacker: string; until: number }>();
  private wardCheering = new Map<string, number>();
  private cheeredRespect = new Map<string, number>();
  private wardRest = new Map<string, { bedId: string; x: number; z: number; nextAt: number }>();
  constructor(readonly host: Host, readonly service: MultiplayerService) {
    this.economy = host.worldShard === undefined ? null : new SettlementEconomy(service.inventory, host.worldShard);
  }
  async openEconomy() { await this.economy?.open(); }
  restingBedId(id: string) { return this.wardRest.get(id)?.bedId; }
  stopResting(id: string) { this.wardRest.delete(id); }
  isPitFighter(id: string) { return !!this.pit.opponent(id); }
  loadProgress(save: SettlementSave) {
    this.settlement.load(save);
    this.arena.load(save.arena);
    this.economy?.load(save.economy);
    if (this.economy) this.host.physics().setConstruction(this.economy.construction());
  }
  saveProgress() { return this.settlement.save(this.arena.save(), this.economy?.save()); }
  takeProgressChanged() {
    const settlement = this.settlement.takeChanged(), arena = this.arena.takeChanged();
    const economy = this.economy?.takeChanged();
    return settlement || arena || economy;
  }
  visibleEquipment(lease: Lease): PublicEquippedItems {
    const equipment = lease.inventory.publicEquipment;
    if (!this.arena.includes(lease.userId)) return equipment;
    return sparringEquipment(equipment);
  }
  visibleVitals(lease: Lease) {
    const hp = this.arena.hp(lease.userId);
    return hp === null ? lease.vitals : { ...lease.vitals, hp, maxHp: MAX_HP, maxStamina: MAX_STAMINA };
  }
  physics(userId: string) {
    const state = this.host.members.get(userId)?.civic;
    if (state?.jailed) return this.jail;
    if (state?.inMonsterValley) return this.monsterValley;
    return this.host.physics();
  }
  zone(lease: Lease): CivicZone {
    const state = civicState(lease);
    if (state.jailed) return "jail";
    if (state.inMonsterValley) return "monster_valley";
    return "village";
  }
  private accessibleDoors(lease: Lease) {
    const state = civicState(lease);
    const doors = new Set(state.unlockedDoors);
    for (const friendId of state.friends) {
      const friend = this.host.members.get(friendId);
      if (friend && !civicState(friend).friends.includes(lease.userId)) continue;
      for (const door of this.unlockedJailDoors.get(friendId) ?? []) doors.add(door);
    }
    return doors;
  }
  private syncDoorAccess() {
    for (const lease of this.host.members.values()) {
      const actor = this.jail.actors.get(lease.userId);
      if (!actor) continue;
      const doors = this.accessibleDoors(lease);
      actor.doors = JAIL_DOORS.reduce((mask, door, index) => mask | (doors.has(door.id) ? 1 << index : 0), 0);
    }
  }
  private syncGearVitals(lease: Lease) {
    if (lease.locationState !== "WORLD") return;
    const limits = loadoutVitalLimits(lease.inventory.stats);
    lease.vitals = { ...lease.vitals, ...limits, hp: Math.min(lease.vitals.hp, limits.maxHp), stamina: Math.min(lease.vitals.stamina, limits.maxStamina) };
    const actor = this.physics(lease.userId).actors.get(lease.userId);
    if (actor) {
      const maxStamina = this.arena.includes(lease.userId) ? MAX_STAMINA : limits.maxStamina;
      actor.motion.maxStamina = maxStamina;
      actor.motion.stamina = Math.min(actor.motion.stamina, maxStamina);
    }
  }
  private position(lease: Lease) { return this.physics(lease.userId).actors.get(lease.userId)?.motion; }
  private lawless(lease: Lease, target: { x: number; z: number }) {
    const point = this.position(lease);
    return !!this.economy && !!point && this.zone(lease) === "village" && inOutlawWard(point) && inOutlawWard(target);
  }

  private watchGuard(npc: Resident) {
    return npc.def.zone === "village" && (npc.def.job === "warrior" || npc.def.job === "magician") && !isCastleGuardian(npc.def.id);
  }

  private wardPlayer(lease: Lease | undefined) {
    if (!lease || !lease.connected || lease.revoked || lease.locationState !== "WORLD" || !this.host.eligible(lease) ||
      lease.vitals.hp <= 0 || this.arena.isEngaged(lease.userId) || this.zone(lease) !== "village") return undefined;
    const pos = this.position(lease);
    return pos && inOutlawWard(pos) ? pos : undefined;
  }

  private endPit(id: string, message: string) {
    const opponent = this.pit.opponent(id);
    this.pit.remove(id);
    if (!opponent) return;
    for (const fighter of [id, opponent]) {
      this.clearRelations(fighter);
      this.clearEffects(fighter);
      const npc = this.residents.get(fighter);
      if (npc) npc.enemy = null;
      this.host.members.get(fighter)?.client?.send("civic.notice", message);
    }
    this.projectiles = this.projectiles.filter((shot) => ![id, opponent].includes(shot.sourceId) && ![id, opponent].includes(shot.targetId));
  }

  private pitAllows(source: string, target: string, from: { x: number; z: number } | undefined, to: { x: number; z: number }) {
    return this.pit.permits(source, target) && (!this.pit.opponent(source) || (!!from && inBlackglassPit(from) && inBlackglassPit(to)));
  }

  private async startPit(challenger: Lease, opponent: Lease | Resident, now: number) {
    const player = "userId" in opponent ? opponent : undefined;
    const npc = "def" in opponent ? opponent : undefined;
    if (this.pit.current()) throw new HttpError(409, "PIT_BUSY", "The Blackglass pit already has a fight.");
    const a = this.wardPlayer(challenger), b = player ? this.wardPlayer(player) : npc;
    if (!a || !b || !inOutlawWard(b) || (npc && (npc.health <= 0 || npc.def.zone !== "village" ||
      this.watchGuard(npc) || isCastleGuardian(npc.def.id) || this.arena.hasGuest(npc.def.id))))
      throw new HttpError(409, "PIT_UNAVAILABLE", "Both fighters must be in Blackglass Ward.");
    const opponentId = player?.userId ?? npc!.def.id;
    for (const id of [challenger.userId, opponentId]) {
      this.clearRelations(id);
      this.clearEffects(id);
      this.wardRest.delete(id);
    }
    for (const [id, fight] of this.pendingFights) {
      if ([challenger.userId, opponentId].some((fighter) => fighter === fight.initiatorId || fighter === fight.targetId))
        this.cancelPendingFight(id, "Fight canceled. A challenger entered the Blackglass pit.");
    }
    this.projectiles = this.projectiles.filter((shot) => ![challenger.userId, opponentId].includes(shot.sourceId) &&
      ![challenger.userId, opponentId].includes(shot.targetId));
    this.pit.start(challenger.userId, opponentId);
    this.host.physics().teleport(challenger.userId, { x: BLACKGLASS_PIT.x - 3, y: 1.1, z: BLACKGLASS_PIT.z });
    challenger.inputs = [];
    if (player) {
      player.inputs = [];
      this.host.physics().teleport(player.userId, { x: BLACKGLASS_PIT.x + 3, y: 1.1, z: BLACKGLASS_PIT.z });
    } else if (npc) {
      this.will.endDuel(npc.def.id);
      this.wardFollowers.delete(npc.def.id);
      this.wardDefense.delete(npc.def.id);
      npc.wardBed = undefined;
      npc.x = BLACKGLASS_PIT.x + 3; npc.z = BLACKGLASS_PIT.z;
      npc.enemy = challenger.userId; npc.facing = -Math.PI / 2; npc.lastStrike = now;
    }
    const message = "Blackglass pit fight started. Bring your gear. The fight ends at defeat or if you leave the ring.";
    challenger.client?.send("civic.notice", message);
    player?.client?.send("civic.notice", message);
    await this.persist(challenger);
    if (player) await this.persist(player);
  }

  private rallyWard(victim: Lease, attacker: string, now: number, followersOnly = false) {
    const point = this.wardPlayer(victim), state = civicState(victim);
    if (!point || this.pit.opponent(victim.userId) || this.pit.opponent(attacker) || (!state.blackglassRespect && state.stars < 4)) return;
    for (const [id, npc] of this.residents) {
      const leader = this.wardFollowers.get(id);
      if (id === attacker || !OUTLAW_BY_ID.has(id) || npc.health <= 0 || npc.def.zone !== "village" ||
        !inOutlawWard(npc) || planarDistance(npc, point) > 30 || (followersOnly && leader !== victim.userId) || (leader && leader !== victim.userId)) continue;
      this.wardDefense.set(id, { leader: victim.userId, attacker, until: now + 18_000 });
    }
  }

  private updateBlackglass(now: number) {
    const fight = this.pit.current();
    if (fight) {
      for (const id of [fight.challenger, fight.opponent]) {
        const npc = this.residents.get(id);
        const point = npc?.health ? npc : this.wardPlayer(this.host.members.get(id));
        if (!point || !inBlackglassPit(point)) { this.endPit(id, "Blackglass pit fight ended when a fighter left the ring."); break; }
      }
    }
    this.pit.pending(now);
    if (!this.economy) return;
    const leaders = [...this.host.members.values()].flatMap((lease) => {
      const point = this.wardPlayer(lease);
      return point && !this.pit.opponent(lease.userId) ? [{ lease, point, state: civicState(lease) }] : [];
    });
    const crewSizes = new Map<string, number>();
    for (const [id, outlaw] of OUTLAW_BY_ID) {
      const npc = this.residents.get(id)!;
      const previous = this.wardFollowers.get(id);
      const eligible = (entry: typeof leaders[number]) => entry.state.stars >= outlaw.loyaltyStars &&
        npc.enemy !== entry.lease.userId && (crewSizes.get(entry.lease.userId) ?? 0) < 3 &&
        planarDistance(npc, entry.point) <= (entry.lease.userId === previous ? 55 : 32);
      const leader = npc.health > 0 && npc.def.zone === "village" && inOutlawWard(npc) && !this.pit.opponent(id)
        ? leaders.find((entry) => entry.lease.userId === previous && eligible(entry)) ??
          leaders.filter(eligible).sort((a, b) => b.state.stars - a.state.stars || planarDistance(npc, a.point) - planarDistance(npc, b.point))[0]
        : undefined;
      if (leader) {
        const userId = leader.lease.userId;
        crewSizes.set(userId, (crewSizes.get(userId) ?? 0) + 1);
        this.wardFollowers.set(id, userId);
        if (previous !== userId && !npc.enemy) this.will.say(id, `I'm with you, ${leader.lease.username}.`, now);
      } else this.wardFollowers.delete(id);
    }
    for (const { lease, point, state } of leaders) {
      if (!state.blackglassRespect || (this.cheeredRespect.get(lease.userId) ?? 0) >= state.blackglassRespect) continue;
      const witnesses = [...this.residents.values()].filter((npc) => npc.health > 0 && !npc.enemy &&
        npc.def.zone === "village" && (OUTLAW_BY_ID.has(npc.def.id) || WORLD_SHOP_BY_ID.get(npc.def.id)?.outlaw) && planarDistance(npc, point) <= 30);
      if (!witnesses.length) continue;
      this.cheeredRespect.set(lease.userId, state.blackglassRespect);
      for (const npc of witnesses) this.wardCheering.set(npc.def.id, now + 3_500);
      lease.client?.send("civic.notice", "Blackglass cheers you for defeating the watch. Nearby outlaws will come to your defense.");
    }
    for (const [id, rest] of this.wardRest) {
      const lease = this.host.members.get(id), point = this.wardPlayer(lease);
      if (!lease || !point || planarDistance(rest, point) > 0.55 || this.pit.opponent(id) || lease.vitals.hp >= lease.vitals.maxHp) {
        this.wardRest.delete(id);
      } else if (now >= rest.nextAt) {
        lease.vitals.hp = Math.min(lease.vitals.maxHp, lease.vitals.hp + 8);
        rest.nextAt = now + 1000;
      }
    }
    for (const [id, defense] of this.wardDefense) if (now >= defense.until || !this.wardPlayer(this.host.members.get(defense.leader))) this.wardDefense.delete(id);
    for (const [id, until] of this.wardCheering) if (now >= until) this.wardCheering.delete(id);
  }

  private wardLodging(npc: Resident, minute: number, boxes: Parameters<typeof civicLineOfSight>[2], dt: number) {
    const outlaw = OUTLAW_BY_ID.has(npc.def.id);
    if (!outlaw && !WORLD_SHOP_BY_ID.get(npc.def.id)?.outlaw) return undefined;
    let bed = npc.wardBed ? BLACKGLASS_BED_BY_ID.get(npc.wardBed) : undefined;
    const offDuty = outlaw && !this.wardFollowers.has(npc.def.id) && (minute < 360 || minute >= 1320);
    if (!bed && (offDuty || npc.health < npc.maxHp * 0.7)) {
      const occupied = new Set([...this.residents.values()].map((other) => other.wardBed));
      for (const rest of this.wardRest.values()) occupied.add(rest.bedId);
      bed = BLACKGLASS_BEDS.filter((entry) => !occupied.has(entry.id) && planarDistance(npc, entry) < 45)
        .sort((a, b) => planarDistance(npc, a) - planarDistance(npc, b))[0];
      npc.wardBed = bed?.id;
    }
    if (!bed) return undefined;
    if (!offDuty && npc.health >= npc.maxHp) {
      if (planarDistance(npc, bed.door) <= 0.35 || planarDistance(npc, bed) > 10) {
        npc.wardBed = undefined;
        return undefined;
      }
      return civicLineOfSight(npc, bed.door, boxes) ? bed.door : bed.hall;
    }
    npc.activity = "Heading to a bed";
    if (planarDistance(npc, bed) > 0.25) return bed;
    npc.activity = "Sleeping";
    npc.health = Math.min(npc.maxHp, npc.health + 9 * dt);
    npc.pose = "sleeping";
    npc.elevation = 0.48;
    npc.facing = 0;
    return bed;
  }

  private transferOutlaw(npc: Resident, jailed: boolean) {
    const original = NPC_ROSTER.find((def) => def.id === npc.def.id)!;
    const offset = [...OUTLAW_BY_ID.keys()].indexOf(original.id) * 2.5;
    npc.def = jailed ? { ...original, zone: "jail", x: -5 + offset, z: JAIL_SPAWN.z - 3, title: "Blackglass Outlaw · Serving a sentence" } : original;
    npc.x = npc.def.x;
    npc.z = npc.def.z;
    npc.health = npc.maxHp;
    npc.respawnAt = null;
    npc.enemy = null;
    this.clearRelations(npc.def.id);
    this.clearEffects(npc.def.id);
  }

  private rallyFriends(npc: Resident, attacker: Lease) {
    if (!this.economy || !OUTLAW_BY_ID.has(npc.def.id)) return;
    for (const friend of this.residents.values()) {
      if (friend === npc || friend.def.zone !== npc.def.zone || friend.health <= 0 || !OUTLAW_BY_ID.has(friend.def.id) ||
          this.economy.bond(friend.def.id, npc.def.id) < 2 || Math.hypot(friend.x - npc.x, friend.z - npc.z) > 23) continue;
      friend.enemy = attacker.userId;
      this.npcFriends.get(attacker.userId)?.delete(friend.def.id);
    }
  }
  private boxes(lease: Lease) {
    const zone = this.zone(lease);
    if (zone === "monster_valley") return MONSTER_VALLEY_BOXES;
    if (zone !== "jail") return this.host.physics().obstacles;
    const unlocked = this.accessibleDoors(lease);
    return [...JAIL_BOXES, ...JAIL_DOORS.filter((d) => !unlocked.has(d.id)).map((d) => ({
      position: [d.x, 2.5, d.z] as [number, number, number], size: [d.w, 5, d.d] as [number, number, number],
    }))];
  }
  private target(lease: Lease, id: string, range = CIVIC_RANGE, counter?: { x: number; z: number }) {
    const self = this.position(lease);
    const npc = this.residents.get(id);
    const peer = this.host.members.get(id);
    const point = npc && (counter ?? npc);
    const position = point ? { x: point.x, y: 1.1, z: point.z } : peer ? this.position(peer) : null;
    if (!self || !position || id === lease.userId ||
      (npc ? npc.health <= 0 || npc.def.zone !== this.zone(lease) : !peer || !peer.connected || peer.revoked || peer.vitals.hp <= 0 || peer.locationState !== "WORLD" || this.arena.includes(id) || !this.host.eligible(peer) || this.zone(peer) !== this.zone(lease)) ||
      Math.hypot(self.x - position.x, self.z - position.z) > range ||
      (counter && Math.abs(self.y - 1.1) > 1.25) ||
      (!npc && Math.abs(self.y - position.y) > 2) ||
      !civicLineOfSight(self, position, this.boxes(lease)))
      throw new HttpError(409, "OUT_OF_RANGE", "Move close to this character with a clear path.");
    return { npc, peer, position };
  }
  private clearRelations(id: string) {
    this.musicWards.delete(id);
    this.holds.delete(id); this.attacks.delete(id); this.trades.delete(id);
    for (const [owner, targets] of this.attacks) { targets.delete(id); if (!targets.size) this.attacks.delete(owner); }
    for (const [owner, hold] of this.holds) if (hold.targetId === id) this.holds.delete(owner);
    for (const npc of this.residents.values()) {
      if (npc.enemy === id) npc.enemy = null;
      if (npc.def.id === id || npc.attackState?.targetId === id) npc.attackState = null;
    }
  }
  private clearEffects(id: string) {
    this.musicWards.delete(id);
    for (const [key, effect] of this.effects) if (effect.targetId === id) this.effects.delete(key);
  }
  private addEffect(source: Lease, targetId: string, itemId: ItemId, level: number, now: number) {
    const effect = itemEffect(itemId, level);
    const npc = this.residents.get(targetId);
    if (!effect || npc && npc.health <= 0) return;
    const key = `${targetId}:${effect.element}`, previous = this.effects.get(key);
    this.effects.set(key, { sourceId: source.userId, targetId, element: effect.element, damage: effect.damage,
      nextAt: previous?.nextAt ?? now + 1000, expiresAt: Math.max(previous?.expiresAt ?? 0, now + effect.duration), busy: false });
  }
  private async loadLegendary(scopeId: string) {
    const claimed = await this.service.inventory?.legendaryClaims?.(scopeId) ?? [];
    this.legendaryOpened.set(scopeId, new Set(claimed));
  }
  private effectTarget(source: Lease, targetId: string) {
    const npc = this.residents.get(targetId), peer = this.host.members.get(targetId);
    const position = npc ? { x: npc.x, y: 1.1, z: npc.z } : peer ? this.position(peer) : undefined;
    if (!source.connected || source.revoked || source.locationState !== "WORLD" || this.arena.includes(source.userId) || this.arena.includes(targetId) || !position || !this.pitAllows(source.userId, targetId, this.position(source), position) || (!this.lawless(source, position) && (civicState(source).friends.includes(targetId) || this.npcFriends.get(source.userId)?.has(targetId))) ||
      (npc ? npc.health <= 0 || npc.def.zone !== this.zone(source) : !peer || !peer.connected || peer.revoked || peer.locationState !== "WORLD" || peer.vitals.hp <= 0 || this.zone(peer) !== this.zone(source))) return null;
    return { npc, peer, position };
  }
  private tickElements(now: number) {
    for (const shot of this.projectiles.filter((p) => p.impactAt <= now)) {
      const source = this.host.members.get(shot.sourceId);
      if (!source) continue;
      source.mutationQueue = source.mutationQueue.then(async () => {
        const target = this.effectTarget(source, shot.targetId);
        if (!target || Math.hypot(target.position.x - shot.to.x, target.position.z - shot.to.z) > 0.9 ||
          Math.abs(target.position.y - shot.to.y) > 1.1 || !civicLineOfSight(shot.from, shot.to, this.boxes(source))) return;
        const survivingHit = await this.applyStrikeDamage(source, shot.targetId, target, shot.damage, now, { from: shot.from });
        if (survivingHit) this.addEffect(source, shot.targetId, shot.itemId, shot.upgradeLevel, now);
      }).catch(() => { source.client?.send("civic.notice", "Could not apply the projectile impact."); });
    }
    this.projectiles = this.projectiles.filter((p) => p.impactAt > now);
    for (const [key, effect] of this.effects) {
      if (effect.busy) continue;
      const source = this.host.members.get(effect.sourceId);
      if (!source || !this.effectTarget(source, effect.targetId) || effect.nextAt > effect.expiresAt) { this.effects.delete(key); continue; }
      if (effect.nextAt > now) continue;
      effect.busy = true;
      source.mutationQueue = source.mutationQueue.then(async () => {
        const target = this.effectTarget(source, effect.targetId);
        if (!target || this.effects.get(key) !== effect) return;
        effect.nextAt += 1000;
        await this.applyStrikeDamage(source, effect.targetId, target, effect.damage, now, { periodic: true });
      }).catch(() => { this.effects.delete(key); }).finally(() => { effect.busy = false; });
    }
  }
  private inChamberNpc(npc: Resident) {
    return npc.def.id.startsWith("chamber-");
  }
  private resetChamberFighters(enemyUserId: string | null) {
    for (const npc of this.residents.values()) {
      if (!this.inChamberNpc(npc)) continue;
      npc.health = npc.maxHp;
      npc.respawnAt = null;
      npc.x = npc.def.x;
      npc.z = npc.def.z;
      npc.enemy = enemyUserId;
      npc.attackState = null;
    }
  }
  remove(id: string) {
    this.endPit(id, "The pit challenge ended when a fighter disconnected.");
    this.wardRest.delete(id);
    this.cheeredRespect.delete(id);
    this.clearRelations(id);
    this.jail.remove(id);
    this.monsterValley.remove(id);
    this.strikeReadyAt.delete(id);
    this.performanceReadyAt.delete(id);
    this.npcFriends.delete(id);
    this.prisonHostile.delete(id);
    this.prisonChamber.delete(id);
  }
  restore(lease: Lease) {
    const state = civicState(lease);
    if (state.jailed) {
      this.unlockedJailDoors.set(lease.userId, new Set(state.unlockedDoors));
      this.host.physics().remove(lease.userId);
      this.monsterValley.remove(lease.userId);
      this.jail.remove(lease.userId);
      this.jail.add(lease.userId, JAIL_SPAWN, lease.vitals.stamina);
      this.syncDoorAccess();
      return;
    }
    if (state.inMonsterValley) {
      this.host.physics().remove(lease.userId);
      this.monsterValley.remove(lease.userId);
      this.monsterValley.add(lease.userId, DUNGEON_GATE_MONSTER_VALLEY.spawn, lease.vitals.stamina);
    }
  }
  private async persist(lease: Lease) {
    const p = this.position(lease);
    if (lease.mode === "public" && p) await this.service.savePosition(lease, p, lease.vitals);
    else await this.service.saveCivic(lease);
  }
  private perform(lease: Lease, requestedItem: string, now: number) {
    const itemId = lease.inventory.publicEquipment.offhand, ability = instrumentAbility(itemId), point = this.position(lease);
    if (!itemId || itemId !== requestedItem || !ability || !point)
      throw new HttpError(409, "INSTRUMENT_REQUIRED", "Equip the instrument in your left hand to play it.");
    if (now < (this.performanceReadyAt.get(lease.userId) ?? 0))
      throw new HttpError(409, "INSTRUMENT_COOLDOWN", "Your next performance is still on cooldown.");
    this.performanceReadyAt.set(lease.userId, now + ability.cooldownMs);
    const zone = this.zone(lease), friends = new Set(civicState(lease).friends);
    const listeners = [lease, ...[...this.host.members.values()].filter((peer) => peer !== lease && friends.has(peer.userId) && civicState(peer).friends.includes(lease.userId))];
    for (const peer of listeners) {
      if (!peer.connected || peer.revoked || peer.locationState !== "WORLD" || peer.vitals.hp <= 0 || !this.host.eligible(peer) || this.zone(peer) !== zone || this.arena.includes(peer.userId)) continue;
      const actor = this.physics(peer.userId).actors.get(peer.userId);
      if (!actor || Math.hypot(actor.motion.x - point.x, actor.motion.z - point.z) > ability.radius ||
        Math.abs(actor.motion.y - point.y) > 2 || (peer !== lease && !civicLineOfSight(point, actor.motion, this.boxes(peer)))) continue;
      if (ability.health) peer.vitals.hp = Math.min(peer.vitals.maxHp, peer.vitals.hp + ability.health);
      if (ability.stamina) {
        actor.motion.stamina = Math.min(peer.vitals.maxStamina, actor.motion.stamina + ability.stamina);
        peer.vitals.stamina = actor.motion.stamina;
      }
      if (ability.ward) this.musicWards.set(peer.userId, { until: now + ability.ward.durationMs, reduction: ability.ward.reduction });
    }
    this.performances.push({ sourceId: lease.userId, itemId, x: point.x, y: point.y, z: point.z, at: now, zone });
  }
  async command(lease: Lease, command: CivicCommand, now = Date.now()) {
    if (!lease.connected || lease.revoked || lease.locationState !== "WORLD" || !this.host.eligible(lease) || lease.vitals.hp <= 0)
      throw new HttpError(409, "CIVIC_UNAVAILABLE", "Return to the world before interacting.");
    const { action, targetId, phase } = command;
    if (phase === "cancel") { this.holds.delete(lease.userId); return; }
    if (action === "spar_join" || action === "spar_leave") {
      if (this.host.livingWorld && phase === "complete" && targetId === ARENA_STEWARD_ID) {
        if (action === "spar_join") this.arena.join(lease);
        else this.arena.leave(lease, now);
      }
      return;
    }
    if (this.arena.includes(lease.userId)) {
      if (action === "strike" && phase === "complete") this.arena.strike(lease, targetId, now);
      else throw new HttpError(409, "SPAR_RULES", "Only hand-to-hand sparring is available in the ring.");
      return;
    }
    if (this.pit.opponent(lease.userId) && !["strike", "throw_potion", "perform"].includes(action))
      throw new HttpError(409, "PIT_FIGHT", "Finish the fight or leave the pit first.");
    if (action === "pit_accept" || action === "pit_decline") {
      if (phase !== "complete") return;
      const invitation = this.pit.pending(now);
      if (invitation?.opponent !== lease.userId || invitation.challenger !== targetId)
        throw new HttpError(409, "PIT_INVITE_EXPIRED", "The pit challenge has expired.");
      const challenger = this.host.members.get(targetId);
      this.pit.remove(lease.userId);
      if (action === "pit_decline") {
        challenger?.client?.send("civic.notice", `${lease.username} declined the pit fight.`);
        return;
      }
      if (!challenger) throw new HttpError(409, "PIT_UNAVAILABLE", "The challenger has left.");
      await this.startPit(challenger, lease, now);
      return;
    }
    if (action === "perform") {
      if (phase === "complete") this.perform(lease, targetId, now);
      return;
    }
    if (action === "challenge") { if (phase === "complete") await this.challenge(lease, targetId, now); return; }
    if (action === "harvest_crop" || action === "seed_crop" || action === "water_crop") {
      if (phase !== "complete") return;
      const crop = CROP_BY_ID.get(targetId), point = this.position(lease), economy = this.economy;
      if (!economy || !crop || !point || this.zone(lease) !== "village" || point.y > 2.3 || Math.hypot(point.x - crop.x, point.z - crop.z) > CIVIC_RANGE || !civicLineOfSight(point, crop, this.boxes(lease)))
        throw new HttpError(409, "CROP_OUT_OF_RANGE", "Move closer to the crop row.");
      if (action !== "harvest_crop") {
        const seeding = action === "seed_crop";
        if (!economy.careForCrop(crop, seeding ? "seed" : "water", now))
          throw new HttpError(409, "CROP_ALREADY_TENDED", "This crop row has already been tended.");
        lease.client?.send("civic.notice", `${seeding ? "Sowed" : "Watered"} ${ITEM_DEFINITIONS[crop.crop].name}.`);
        return;
      }
      const cycle = economy.reserveCrop(crop, now);
      if (cycle === null) throw new HttpError(409, "CROP_GROWING", "The crop is still growing. Try a ripe row.");
      try {
        const result = await this.service.inventory.civicExchange({
          userId: lease.userId, scope: lease.inventory.scope, scopeId: lease.inventory.scopeId, requestId: command.requestId,
          npcId: crop.id, expectedRevision: lease.inventory.revision, item: crop.crop, quantity: 0, reward: crop.crop,
          rewardQuantity: crop.quantity, now, cooldownMs: 0, claimId: `field.${this.host.worldShard}.${crop.id}.${cycle}`,
        });
        lease.inventory = result.snapshot;
        economy.releaseCrop(crop, now);
        lease.client?.send("civic.notice", `Harvested ${crop.quantity} × ${ITEM_DEFINITIONS[crop.crop].name}.`);
      } finally { economy.releaseCrop(crop); }
      return;
    }
    if (action === "loot_legendary") {
      const chest = LEGENDARY_CHESTS.find((c) => c.id === targetId), p = this.position(lease);
      if (!chest || !p || chest.zone !== this.zone(lease) || Math.hypot(p.x - chest.x, p.z - chest.z) > 3 || !civicLineOfSight(p, chest, this.boxes(lease))) throw new HttpError(409, "OUT_OF_RANGE", "Reach the hidden reliquary through its guarded room.");
      const scopeId = lease.inventory.scopeId;
      await this.loadLegendary(scopeId);
      if (this.legendaryOpened.get(scopeId)?.has(chest.id)) throw new HttpError(409, "ALREADY_CLAIMED", "Another explorer already claimed this legendary chest. It stays open forever.");
      try {
        const result = await this.service.inventory.gatherNode({ userId: lease.userId, scope: lease.inventory.scope, scopeId, worldId: `legendary:${scopeId}`, claimEpoch: 1, requestId: command.requestId, expectedInventoryRevision: lease.inventory.revision, respawnAt: Date.UTC(9999, 0, 1), node: { ...chest, definitionId: "fire_stone", quantity: 6, kind: "chest", legendary: true, loot: LEGENDARY_LOOT } });
        lease.inventory = result.snapshot;
        this.legendaryOpened.get(scopeId)!.add(chest.id);
        lease.client?.send("civic.notice", "First discovery! Recovered 6 Emberheart, 6 Stormglass, and 6 Nightshade stones.");
      } catch (error) {
        await this.loadLegendary(scopeId);
        if (error && typeof error === "object" && "code" in error && error.code === "P2002") throw new HttpError(409, "ALREADY_CLAIMED", "Another explorer claimed this legendary chest first.");
        throw error;
      }
      return;
    }
    if (action === "dungeon_gate") {
      if (phase !== "complete") return;
      const state = civicState(lease);
      if (state.jailed || this.arena.isEngaged(lease.userId) || this.pit.opponent(lease.userId)) {
        throw new HttpError(409, "GATE_UNAVAILABLE", "You cannot use the Dungeon Gate right now.");
      }
      const currentZone = this.zone(lease);
      const validDestination =
        (currentZone === "village" && targetId === "monster_valley") ||
        (currentZone === "monster_valley" && targetId === "village");
      if (!validDestination) {
        throw new HttpError(409, "INVALID_GATE_TARGET", "Invalid Dungeon Gate destination.");
      }
      const playerPos = this.position(lease);
      const activeGate = currentZone === "village" ? DUNGEON_GATE_VILLAGE : DUNGEON_GATE_MONSTER_VALLEY;
      if (!playerPos || Math.hypot(playerPos.x - activeGate.x, playerPos.z - activeGate.z) > MONSTER_GATE_INTERACT_RADIUS) {
        throw new HttpError(409, "GATE_OUT_OF_RANGE", "Stand closer to the Dungeon Gate beam of light.");
      }
      this.clearRelations(lease.userId);
      this.clearEffects(lease.userId);
      this.holds.delete(lease.userId);
      this.wardRest.delete(lease.userId);
      for (const [id, fight] of this.pendingFights) {
        if (fight.initiatorId === lease.userId || fight.targetId === lease.userId) {
          this.cancelPendingFight(id, "Fight canceled. A player entered the Dungeon Gate.");
        }
      }
      this.projectiles = this.projectiles.filter((p) => p.sourceId !== lease.userId && p.targetId !== lease.userId);
      const sourcePhysics = currentZone === "village" ? this.host.physics() : this.monsterValley;
      const destPhysics = targetId === "monster_valley" ? this.monsterValley : this.host.physics();
      const destSpawn = targetId === "monster_valley" ? DUNGEON_GATE_MONSTER_VALLEY.spawn : DUNGEON_GATE_VILLAGE.spawn;
      sourcePhysics.remove(lease.userId);
      state.inMonsterValley = targetId === "monster_valley";
      destPhysics.remove(lease.userId);
      destPhysics.add(lease.userId, destSpawn, lease.vitals.stamina);
      lease.inputs = [];
      lease.lastSavedKey = undefined;
      await this.persist(lease);
      lease.client?.send(
        "civic.notice",
        targetId === "monster_valley"
          ? "Entered Monster Valley through the Dungeon Gate."
          : "Returned to Greenvalley through the Dungeon Gate.",
      );
      return;
    }
    if (action === "escape") {
      const p = this.position(lease);
      if (!civicState(lease).jailed || !p || !this.accessibleDoors(lease).has("door-exit") || Math.hypot(p.x - JAIL_ESCAPE.x, p.z - JAIL_ESCAPE.z) > 2.2)
        throw new HttpError(409, "NO_PASSAGE", "Unlock the North Exit Gate and reach the escape tunnel.");
      await this.escape(lease, now); return;
    }
    if (action === "unlock_door") {
      const state = civicState(lease);
      const p = this.position(lease);
      const door = JAIL_DOORS.find((d) => d.id === targetId);
      if (!state.jailed || !p || !door || Math.hypot(p.x - door.x, p.z - door.z) > 4.2)
        throw new HttpError(409, "OUT_OF_RANGE", "Move closer to the locked prison door.");
      if (this.accessibleDoors(lease).has(door.id)) return;
      const hasKey = lease.inventory.items.some((i) => i.definitionId === door.keyId && i.quantity > 0);
      if (!hasKey)
        throw new HttpError(409, "LOCKED", `Locked — Requires ${ITEM_DEFINITIONS[door.keyId].name}.`);
      // each key is used up by the door it opens
      lease.inventory = await this.service.inventory.removeItems(lease.userId, lease.inventory.scope, lease.inventory.scopeId, [door.keyId], 1);
      const set = this.unlockedJailDoors.get(lease.userId) ?? new Set<string>();
      set.add(door.id);
      this.unlockedJailDoors.set(lease.userId, set);
      state.unlockedDoors = [...set];
      await this.persist(lease);
      this.syncDoorAccess();
      lease.client?.send("civic.notice", `Unlocked ${door.label}! The ${ITEM_DEFINITIONS[door.keyId].name} was used up.`);
      return;
    }
    if (action === "loot_jail") {
      const state = civicState(lease);
      const p = this.position(lease);
      const chest = JAIL_CHESTS.find((c) => c.id === targetId);
      if (!state.jailed || !p || !chest || Math.hypot(p.x - chest.x, p.z - chest.z) > 3.2)
        throw new HttpError(409, "OUT_OF_RANGE", "Move closer to the hidden prison chest.");
      if (!civicLineOfSight(p, chest, JAIL_BOXES)) throw new HttpError(409, "OUT_OF_RANGE", "Reach the chest through its cell doorway first.");
      const looted = new Set(state.lootedChests);
      if (looted.has(chest.id))
        throw new HttpError(409, "ALREADY_CLAIMED", "This prison chest is already empty.");
      if (chest.itemId.startsWith("key_") && lease.inventory.items.some((i) => i.definitionId === chest.itemId && i.quantity > 0)) {
        state.lootedChests = [...looted, chest.id]; await this.persist(lease);
        lease.client?.send("civic.notice", `You already have ${ITEM_DEFINITIONS[chest.itemId].name}. No duplicate key was added.`); return;
      }
      if (chest.keyId && !lease.inventory.items.some((i) => i.definitionId === chest.keyId && i.quantity > 0))
        throw new HttpError(409, "LOCKED", `Locked — Requires ${ITEM_DEFINITIONS[chest.keyId].name}.`);
      if (!state.prisonVisitId) { state.prisonVisitId = randomUUID(); await this.persist(lease); }
      const result = await this.service.inventory.civicExchange({
        userId: lease.userId, scope: lease.inventory.scope, scopeId: lease.inventory.scopeId,
        requestId: command.requestId, npcId: chest.id, expectedRevision: lease.inventory.revision,
        item: chest.keyId ?? chest.itemId, quantity: chest.keyId ? 1 : 0,
        reward: chest.itemId, rewardQuantity: chest.quantity, now, cooldownMs: 0,
        claimId: `${state.prisonVisitId}.${chest.id}`,
      });
      lease.inventory = result.snapshot;
      looted.add(chest.id);
      state.lootedChests = [...looted];
      await this.persist(lease);
      lease.client?.send("civic.notice", `Found ${chest.quantity}× ${ITEM_DEFINITIONS[chest.itemId].name}!`);
      return;
    }
    if (action === "sleep") {
      if (phase !== "complete") return;
      const wardBed = BLACKGLASS_BED_BY_ID.get(targetId);
      if (wardBed) {
        const point = this.economy && this.wardPlayer(lease);
        if (!point || !nearBlackglassBed(point, wardBed) || !civicLineOfSight(point, wardBed, this.boxes(lease)))
          throw new HttpError(409, "OUT_OF_RANGE", "Walk inside the lodging to rest by a bed.");
        if (this.restingBedId(lease.userId) === targetId) {
          this.stopResting(lease.userId);
        } else if (lease.vitals.hp < lease.vitals.maxHp) {
          if ([...this.wardRest.values()].some((rest) => rest.bedId === targetId) ||
              [...this.residents.values()].some((npc) => npc.wardBed === targetId && npc.pose === "sleeping"))
            throw new HttpError(409, "BED_OCCUPIED", "This bed is occupied. Try the other bed.");
          for (const npc of this.residents.values()) if (npc.wardBed === targetId) npc.wardBed = undefined;
          this.wardRest.set(lease.userId, { bedId: targetId, x: point.x, z: point.z, nextAt: now + 1000 });
        }
        return;
      }
      const state = civicState(lease);
      const p = this.position(lease);
      const bed = JAIL_BEDS.find((b) => b.id === targetId);
      if (!state.jailed || !p || !bed || Math.hypot(p.x - bed.x, p.z - bed.z) > 3.2)
        throw new HttpError(409, "OUT_OF_RANGE", "Move closer to a bed to rest.");
      if (now - (this.lastSleep.get(lease.userId) ?? 0) < 2500) return;
      this.lastSleep.set(lease.userId, now);
      lease.vitals.hp = Math.min(lease.vitals.maxHp, lease.vitals.hp + 35);
      await this.persist(lease);
      lease.client?.send("civic.notice", `Rested on ${bed.label} and recovered health (${lease.vitals.hp}/${lease.vitals.maxHp} HP).`);
      return;
    }
    const marketAction = action === "trade" || action === "exchange" || action === "shop_buy" || action === "shop_sell" || action === "shop_gift";
    const hand = action === "throw_potion" ? "offhand" : command.hand ?? "weapon";
    const weapon = action === "strike" ? weaponAbility(lease.inventory.publicEquipment[hand]) : undefined;
    const target = this.target(lease, targetId, action === "throw_potion" ? 8 : weapon?.range ?? CIVIC_RANGE, marketAction && this.economy && this.zone(lease) === "village" ? WORLD_SHOP_BY_ID.get(targetId) : undefined);
    if (action === "shop_buy" || action === "shop_sell" || action === "shop_gift") {
      if (phase !== "complete") return;
      const shard = this.host.worldShard, trade = this.trades.get(lease.userId);
      const shop = WORLD_SHOP_BY_ID.get(targetId), offer = shop?.offers.find((entry) => entry.item === command.shopItem);
      if (shard === undefined || !target.npc || !trade || trade.targetId !== targetId || trade.until < now || this.attacks.get(lease.userId)?.has(targetId) || target.npc.enemy === lease.userId)
        throw new HttpError(409, "SHOP_UNAVAILABLE", "Speak to this trader again within reach.");
      const gift = action === "shop_gift", buy = action !== "shop_sell";
      const crew = gift && this.wardFollowers.get(targetId) === lease.userId;
      const crewOffer = crew ? target.npc.def.request : undefined;
      const state = civicState(lease);
      const giftOffer = crewOffer ? crewOffer.reward === command.shopItem : shop?.outlaw && offer === shop.offers[0];
      if (gift && (!giftOffer || state.stars < 4 || !this.lawless(lease, target.position)))
        throw new HttpError(409, "GIFT_UNAVAILABLE", "This trader is not offering you a Blackglass gift.");
      const item = crewOffer?.reward ?? offer?.item;
      if (!item) throw new HttpError(409, "SHOP_UNAVAILABLE", "This trader does not carry that item.");
      const price = gift ? 0 : buy ? offer!.buy : offer!.sell;
      const result = await this.service.inventory.civicExchange({
        userId: lease.userId, scope: lease.inventory.scope, scopeId: lease.inventory.scopeId, requestId: command.requestId,
        npcId: targetId, expectedRevision: lease.inventory.revision, item, reward: item,
        quantity: buy ? 0 : 1, rewardQuantity: buy ? crewOffer?.rewardQuantity ?? 1 : 0,
        now, cooldownMs: 0, market: crew ? undefined : { shard, buy, price },
        claimId: gift ? `${giftKey(targetId)}:${giftDay(now)}` : undefined,
      });
      lease.inventory = result.snapshot;
      if (result.stock) this.economy?.applyStock([result.stock]);
      this.trades.set(lease.userId, { targetId, until: now + 90_000 });
      if (gift) {
        state.jobs[giftKey(targetId)] = giftDay(now);
        await this.persist(lease);
      }
      lease.client?.send("civic.notice", gift
        ? result.replayed ? "You already claimed today's gift from this trader." : `Received ${ITEM_DEFINITIONS[item].name} as a gift.`
        : `${buy ? "Bought" : "Sold"} ${ITEM_DEFINITIONS[item].name} for ${price} Shadow.`);
      return;
    }
    if (action === "strike" || action === "throw_potion") {
      if (phase === "complete") await this.strike(lease, targetId, target, now, hand, command.requestId, action === "throw_potion");
      return;
    }
    if (action === "cancel_attack") {
      const pending = this.findPendingFightFor(lease.userId, targetId);
      if (pending && now <= pending.expiresAt) {
        this.cancelPendingFight(pending.id, "Fight canceled.");
        return;
      }
      const deadline = this.attackCancelDeadlines.get(lease.userId)?.get(targetId);
      if (!deadline || now > deadline) {
        throw new HttpError(409, "CANCEL_EXPIRED", "Fight mode can only be canceled within 10 seconds.");
      }
      this.attacks.get(lease.userId)?.delete(targetId);
      this.attacks.get(targetId)?.delete(lease.userId);
      this.attackCancelDeadlines.get(lease.userId)?.delete(targetId);
      this.attackCancelDeadlines.get(targetId)?.delete(lease.userId);
      return;
    }
    if (action === "exchange") {
      const trade = this.trades.get(lease.userId);
      if (!target.npc || !trade || trade.targetId !== targetId || trade.until < now || this.attacks.get(lease.userId)?.has(targetId))
        throw new HttpError(409, "NO_TRADE", "Hold E to speak with this character first.");
      if (target.npc.def.job === "jail_guard" || isCastleGuardian(targetId))
        throw new HttpError(409, "NO_TRADE", "Guards do not trade.");
      const state = civicState(lease);
      if ((state.jobs[targetId] ?? 0) > now) throw new HttpError(409, "JOB_COOLDOWN", "One trade per person every 24 hours. Try a different trader.");
      const request = state.jailed
        ? prisonTradeOfferForNpc(targetId, state.prisonFeared)
        : target.npc.def.request;
      const result = await this.service.inventory.civicExchange({
        userId: lease.userId, scope: lease.inventory.scope, scopeId: lease.inventory.scopeId,
        requestId: command.requestId, expectedRevision: lease.inventory.revision, npcId: targetId,
        item: request.item, quantity: request.quantity, reward: request.reward, rewardQuantity: request.rewardQuantity,
        now, cooldownMs: NPC_TRADE_COOLDOWN_MS,
      });
      lease.inventory = result.snapshot;
      if (!result.replayed) {
        if (!this.lawless(lease, target.position)) state.stars = Math.max(0, state.stars - 1);
        state.jobs[targetId] = now + NPC_TRADE_COOLDOWN_MS;
        await this.persist(lease);
      }
      return;
    }
    if (action === "trade") {
      if (!target.npc || isCastleGuardian(targetId)) throw new HttpError(409, "NOT_A_MERCHANT", "Only residents offer these jobs.");
      const state = civicState(lease);
      const nextTradeAt = await this.service.inventory?.nextCivicTradeAt(lease.userId, targetId);
      if (nextTradeAt) state.jobs[targetId] = Math.max(state.jobs[targetId] ?? 0, nextTradeAt);
      const inAttackMode =
        (this.attacks.get(lease.userId)?.size ?? 0) > 0 ||
        this.findPendingFightFor(lease.userId) !== null;
      const isFriend =
        this.npcFriends.get(lease.userId)?.has(targetId) ||
        state.friends.includes(targetId);
      if (inAttackMode && !isFriend && !this.lawless(lease, target.position))
        throw new HttpError(409, "HOSTILE", "In attack mode you can only trade with friends.");
      if (this.attacks.get(lease.userId)?.has(targetId) || target.npc.enemy === lease.userId)
        throw new HttpError(409, "HOSTILE", "This character will not trade while fighting you.");
      this.holds.delete(lease.userId);
      this.trades.set(lease.userId, { targetId, until: now + 60_000 });
      lease.client?.send("civic.trade", { targetId });
      return;
    }
    if (action === "friend" && target.npc && target.npc.def.job !== "criminal")
      throw new HttpError(409, "NOT_A_PRISONER", "Friendship agreements are available with players and fellow prisoners.");
    if (phase === "begin") {
      const existing = this.holds.get(lease.userId);
      if (!existing || existing.targetId !== targetId || existing.action !== action)
        this.holds.set(lease.userId, { action, targetId, startedAt: now, pulseAt: now });
      return;
    }
    const hold = this.holds.get(lease.userId);
    if (!hold || hold.action !== action || hold.targetId !== targetId || now - hold.pulseAt > 600)
      throw new HttpError(409, "HOLD_INTERRUPTED", "Hold the key continuously to agree.");
    hold.pulseAt = now;
    if (phase === "pulse") return;
    if (now - hold.startedAt < CIVIC_HOLD_MS - 150) return;
    if (action === "friend" && target.peer) {
      const other = this.holds.get(targetId);
      if (!other || other.action !== "friend" || other.targetId !== lease.userId || now - other.pulseAt > 600 || now - Math.max(other.startedAt, hold.startedAt) < CIVIC_HOLD_MS) return;
      const state = civicState(lease), peerState = civicState(target.peer);
      if (state.friends.length >= 100 || peerState.friends.length >= 100) throw new HttpError(409, "FRIENDS_FULL", "Friendship list is full.");
      if (!state.friends.includes(targetId)) state.friends.push(targetId);
      if (!peerState.friends.includes(lease.userId)) peerState.friends.push(lease.userId);
      this.attacks.get(lease.userId)?.delete(targetId); this.attacks.get(targetId)?.delete(lease.userId);
      this.holds.delete(targetId);
      this.holds.delete(lease.userId);
      await this.persist(target.peer); await this.persist(lease);
    } else if (action === "friend") {
      const friends = this.npcFriends.get(lease.userId) ?? new Set<string>();
      friends.add(targetId); this.npcFriends.set(lease.userId, friends);
      this.attacks.get(lease.userId)?.delete(targetId);
      if (target.npc?.enemy === lease.userId) target.npc.enemy = null;
    } else {
      const state = civicState(lease);
      state.friends = state.friends.filter((id) => id !== targetId);
      this.npcFriends.get(lease.userId)?.delete(targetId);
      if (target.peer) {
        civicState(target.peer).friends = civicState(target.peer).friends.filter((id) => id !== lease.userId);
        this.holds.delete(targetId);
        await this.persist(target.peer);
        if (!state.jailed) {
          // Open a 10s fight countdown; if the other person hits/cancels within 10s it cancels, otherwise both teleport to the Fighting Arena
          await this.persist(lease);
          this.holds.delete(lease.userId);
          const existing = this.findPendingFightFor(lease.userId, targetId);
          if (!existing) {
            const fightId = `${lease.userId}:${targetId}:${now}`;
            const expiresAt = now + ATTACK_CANCEL_WINDOW_MS;
            this.pendingFights.set(fightId, {
              id: fightId,
              initiatorId: lease.userId,
              targetId,
              expiresAt,
            });
            const attacks = this.attacks.get(lease.userId) ?? new Set<string>();
            attacks.add(targetId);
            this.attacks.set(lease.userId, attacks);
            const peerAttacks = this.attacks.get(targetId) ?? new Set<string>();
            peerAttacks.add(lease.userId);
            this.attacks.set(targetId, peerAttacks);
            const d1 = this.attackCancelDeadlines.get(lease.userId) ?? new Map<string, number>();
            d1.set(targetId, expiresAt);
            this.attackCancelDeadlines.set(lease.userId, d1);
            const d2 = this.attackCancelDeadlines.get(targetId) ?? new Map<string, number>();
            d2.set(lease.userId, expiresAt);
            this.attackCancelDeadlines.set(targetId, d2);
          }
          return;
        }
      }
      this.holds.delete(lease.userId);
      const attacks = this.attacks.get(lease.userId) ?? new Set<string>();
      attacks.add(targetId);
      this.attacks.set(lease.userId, attacks);
      const cancelDeadlines = this.attackCancelDeadlines.get(lease.userId) ?? new Map<string, number>();
      cancelDeadlines.set(targetId, now + ATTACK_CANCEL_WINDOW_MS);
      this.attackCancelDeadlines.set(lease.userId, cancelDeadlines);
      if (target.peer) {
        // Mutual fight mode so both players can attack and damage each other, and both see the red fighting icon
        const peerAttacks = this.attacks.get(targetId) ?? new Set<string>();
        peerAttacks.add(lease.userId);
        this.attacks.set(targetId, peerAttacks);
        const peerDeadlines = this.attackCancelDeadlines.get(targetId) ?? new Map<string, number>();
        peerDeadlines.set(lease.userId, now + ATTACK_CANCEL_WINDOW_MS);
        this.attackCancelDeadlines.set(targetId, peerDeadlines);
      }
      await this.persist(lease);
    }
    this.holds.delete(lease.userId);
  }
  private residentLevel(npc: Resident) {
    const working = this.host.livingWorld && npc.def.zone === "village" && !isCastleGuardian(npc.def.id) ? this.settlement.level(npc.def.id) : 1;
    return Math.max(working, this.will.level(npc.def.id));
  }
  private fightsBack(npc: Resident, now: number) {
    return isMonsterNpc(npc.def) || npcFightsBack(npc.def.job) || !!this.pit.opponent(npc.def.id) || !!this.will.peek(npc.def.id)?.combatant || this.will.duelWith(npc.def.id, now) !== null;
  }
  private profileOf(npc: Resident, now: number) {
    return npcCombatProfile({ ...npc.def, tier: npc.tier }) ?? (this.fightsBack(npc, now) ? COMBATANT_PROFILE : null);
  }
  private answer(lease: Lease, id: string, name: string, verdict: ChallengeVerdict, now: number, extra = "") {
    this.will.say(id, `${verdict.accept ? "Accepts" : "Refuses"}: ${verdict.reason}`, now);
    lease.client?.send("civic.notice", `${name} ${verdict.accept ? "accepts" : "refuses"}: “${verdict.reason}”${extra}`);
  }
  /** A challenge to a fair fight. The NPC decides with its own free will; a duel ends when someone yields, so nobody dies. */
  private async challenge(lease: Lease, targetId: string, now: number) {
    if (this.economy && this.wardPlayer(lease)) {
      const { npc, peer } = this.target(lease, targetId, CIVIC_RANGE + 1.5);
      if (npc) await this.startPit(lease, npc, now);
      else if (peer && this.wardPlayer(peer) && peer !== lease) {
        if (this.pit.current() || this.pit.pending(now))
          throw new HttpError(409, "PIT_BUSY", "The Blackglass pit already has a fight or a pending challenge.");
        this.pit.invite(lease.userId, peer.userId, now);
        lease.client?.send("civic.notice", `Pit challenge sent to ${peer.username}.`);
        peer.client?.send("civic.notice", `${lease.username} challenged you in the Blackglass pit.`);
      } else throw new HttpError(409, "PIT_UNAVAILABLE", "Both fighters must be in Blackglass Ward.");
      return;
    }
    const challengerLevel = lease.progression?.level ?? 1;
    const contender = this.host.livingWorld && this.zone(lease) === "village" ? this.arena.contender(targetId, now) : null;
    if (contender) {
      const p = this.position(lease);
      if (!p || Math.hypot(p.x - contender.x, p.z - contender.z) > CIVIC_RANGE + 1.5) throw new HttpError(409, "OUT_OF_RANGE", "Move close to this character with a clear path.");
      const mind = this.will.mind(targetId), spectator = targetId.startsWith("arena-spectator-");
      const verdict = challengeVerdict({
        personality: mind.personality, hpFraction: contender.hpFraction, npcLevel: contender.level || this.will.level(targetId), challengerLevel,
        fighter: !spectator || mind.combatant, mood: npcMood(targetId, now), busy: contender.busy ?? (this.arena.isEngaged(lease.userId) ? "You already have a bout lined up." : undefined),
      });
      this.answer(lease, targetId, contender.name, verdict, now, verdict.accept ? " Speak to the arena steward to start the bout." : "");
      if (verdict.accept) this.arena.reserve(lease, targetId, now, { id: targetId, name: contender.name, color: "#7a6250", xp: mind.arenaXp });
      return;
    }
    const { npc } = this.target(lease, targetId);
    if (!npc) throw new HttpError(409, "NOT_AN_NPC", "Hold F to challenge another player to a duel.");
    const mind = this.will.mind(npc.def.id, npc.def.job);
    const busy = isCastleGuardian(npc.def.id) || npc.def.zone !== "village" ? "No duels here."
      : mind.criminal ? "I'm not stopping for you!"
        : this.watchGuard(npc) && civicState(lease).stars > 0 ? "The watch doesn't duel criminals."
          : npc.enemy || this.attacks.get(lease.userId)?.has(npc.def.id) ? "I'm already in a fight!" : undefined;
    const verdict = challengeVerdict({
      personality: mind.personality, hpFraction: npc.health / npc.maxHp, npcLevel: this.residentLevel(npc), challengerLevel,
      fighter: npcFightsBack(npc.def.job) || mind.combatant, mood: npcMood(npc.def.id, now), busy,
    });
    this.answer(lease, npc.def.id, npc.def.name, verdict, now, verdict.accept ? " Fight until one of you yields." : "");
    if (!verdict.accept) return;
    this.will.startDuel(npc.def.id, lease.userId, now);
    npc.enemy = lease.userId;
    const attacks = this.attacks.get(lease.userId) ?? new Set<string>();
    attacks.add(npc.def.id);
    this.attacks.set(lease.userId, attacks);
  }
  private endDuel(npc: Resident, lease: Lease, npcWon: boolean, now: number) {
    this.will.endDuel(npc.def.id);
    npc.enemy = null; npc.attackState = null;
    this.attacks.get(lease.userId)?.delete(npc.def.id);
    this.clearEffects(npc.def.id); this.clearEffects(lease.userId);
    this.learnFromFight(npc, npcWon, lease.progression?.level ?? 1, now);
    this.will.say(npc.def.id, npcWon ? "Good fight. I win!" : "I yield! Well fought.", now);
    lease.client?.send("civic.notice", npcWon ? `${npc.def.name} wins the duel. You yield.` : `${npc.def.name} yields. You win the duel!`);
  }
  /** every fight teaches: experience, more health and harder blows, and peaceful villagers learn to fight */
  private learnFromFight(npc: Resident, won: boolean, opponentLevel: number, now: number) {
    this.will.afterFight(npc.def.id, npc.def.job, won, opponentLevel, now);
    if (npc.def.zone !== "village") return;
    const lvl = this.will.level(npc.def.id);
    npc.maxHp = Math.max(npc.maxHp, npc.def.hp + (lvl - 1) * 12);
    npc.attack = Math.max(npc.attack, (npcFightsBack(npc.def.job) ? 18 : 9) + (lvl - 1) * 2);
  }
  private arenaBoutDone(id: string, won: boolean, opponentLevel: number) {
    const npc = this.residents.get(id), now = this.lastTick || Date.now();
    if (!npc) { this.will.afterFight(id, undefined, won, opponentLevel, now); return; }
    this.learnFromFight(npc, won, opponentLevel, now);
    npc.x = CHAMPIONS_ARENA.x + 8; npc.z = CHAMPIONS_ARENA.z - 7;
    this.will.say(id, won ? "Won my bout!" : "Lost, but I learned a lot.", now);
  }
  /** anyone who kills becomes a criminal, except the watch doing its job, monsters, and anything inside the lawless ward */
  private npcKilled(killer: Resident, victim: { x: number; z: number }, victimGuilty: boolean, now: number) {
    if (killer.def.zone !== "village" || victimGuilty || isCastleGuardian(killer.def.id) || this.watchGuard(killer) ||
        (this.economy && inOutlawWard(victim) && inOutlawWard(killer))) return;
    this.will.markCriminal(killer.def.id, killer.def.job, now);
    this.will.say(killer.def.id, "Wanted for murder!", now);
  }
  private async strike(lease: Lease, targetId: string, target: ReturnType<CivicController["target"]>, now: number, hand: "weapon" | "offhand", requestId: string, throwing: boolean) {
    if (now < (this.strikeReadyAt.get(lease.userId) ?? 0)) return;
    const held = lease.inventory.publicEquipment[hand], profile = weaponAbility(held);
    const actor = this.physics(lease.userId).actors.get(lease.userId);
    if (!actor || instrumentAbility(held) || (throwing && !isPotion(held))) return;
    if (!this.pitAllows(lease.userId, targetId, actor.motion, target.position))
      throw new HttpError(409, "PIT_TARGET", "Only the two challengers may fight each other inside the pit.");
    const definition = held ? ITEM_DEFINITIONS[held] : null;
    const weaponDef = definition?.category === "weapon" ? definition : null;
    const stack = weaponDef || throwing ? lease.inventory.items.find((item) => item.id === lease.inventory.equipment[hand]) : undefined;
    if (throwing && !stack) return;
    const yaw = actor.combatYaw ?? (profile ? actor.motion.facing : undefined);
    if (yaw !== undefined && !withinMeleeArc(actor.motion, target.position, yaw, throwing ? 8 : profile?.range ?? CIVIC_RANGE, profile?.minimumDot)) return;
    if (profile?.projectile && actor.motion.stamina < profile.projectile.stamina)
      throw new HttpError(409, "LOW_STAMINA", "Recover stamina before firing again.");
    const pending = this.findPendingFightFor(lease.userId, targetId);
    if (pending && now < pending.expiresAt) {
      // Hitting during the 10s fight countdown cancels the fight
      this.cancelPendingFight(pending.id, "Fight canceled by hit during countdown.");
      return;
    }
    const state = civicState(lease);
    const lawless = this.lawless(lease, target.position);
    if (!lawless && (
      state.friends.includes(targetId) ||
      this.npcFriends.get(lease.userId)?.has(targetId)
    ))
      throw new HttpError(409, "ATTACK_NOT_AGREED", "Hold F to break peace before attacking a friend.");
    const selfWanted = state.stars > 0;
    const peerWanted = Boolean(target.peer && civicState(target.peer).stars >= 2);
    // castle guardians attack intruders on sight, so they can always be fought back
    const freeWantedCombat = selfWanted || peerWanted || state.jailed || isCastleGuardian(targetId) || Boolean(target.npc && isMonsterNpc(target.npc.def)) || lawless;
    if (!freeWantedCombat && !this.attacks.get(lease.userId)?.has(targetId))
      throw new HttpError(409, "ATTACK_NOT_AGREED", "Hold F to agree to attack this individual first.");
    this.strikeReadyAt.set(lease.userId, now + (throwing ? 1500 : profile?.cooldownMs ?? CIVIC_STRIKE_COOLDOWN_MS));
    this.wardRest.delete(lease.userId);
    if (state.jailed && !this.prisonChamber.has(lease.userId)) {
      this.prisonHostile.add(lease.userId);
    }
    if (lease.inventory.publicEquipment.chest === "guard_uniform") {
      // Hitting anyone while disguised as a guard blows your cover and destroys the uniform
      lease.inventory = await this.service.inventory.removeGuardDisguise(
        lease.userId,
        lease.inventory.scope,
        lease.inventory.scopeId,
      );
      lease.client?.send("civic.notice", "Cover blown! Your Guard Uniform vanished and guards identified you!");
      for (const npc of this.residents.values()) {
        if (npc.def.job === "jail_guard" && npc.health > 0) npc.enemy = lease.userId;
      }
    }
    actor.guardingUntil = 0;
    const upgradeLevel = stack?.upgradeLevel ?? 1;
    const effectiveStats = applyPenaltyToStats(
      { ...lease.inventory.stats, attack: 10 + (weaponDef ? effectiveItemStats(weaponDef, upgradeLevel).attack : 0) },
      lease.penaltyUntil,
      now,
    );
    const damage = Math.max(8, effectiveStats.attack);
    const projectile = profile?.projectile;
    if (held && (throwing || projectile)) {
      if (throwing && stack) {
        const result = await this.service.inventory.spendThrownPotion(lease.userId, lease.inventory.scope, lease.inventory.scopeId, stack.id, requestId, lease.inventory.revision);
        lease.inventory = result.snapshot;
        if (result.replayed) return;
      } else if (projectile) {
        actor.motion.stamina -= projectile.stamina;
        actor.motion.spentTick = actor.motion.tick;
        lease.vitals.stamina = actor.motion.stamina;
      }
      const from = { x: actor.motion.x, y: actor.motion.y + 0.4, z: actor.motion.z };
      const to = { x: target.position.x, y: target.position.y, z: target.position.z };
      const travelMs = Math.hypot(to.x - from.x, to.z - from.z) / (projectile?.speed ?? 12) * 1000;
      this.projectiles.push({
        id: requestId, sourceId: lease.userId, targetId, itemId: held, from, to, startedAt: now,
        damage: throwing ? held === "lightning_potion" ? 16 : definition?.element ? 14 : 12 : damage,
        upgradeLevel, impactAt: now + Math.max(throwing ? 250 : 120, travelMs),
      });
      return;
    }
    const survivingHit = await this.applyStrikeDamage(lease, targetId, target, damage, now, { pressure: profile?.guardPressure });
    if (held && survivingHit) this.addEffect(lease, targetId, held, upgradeLevel, now);
  }
  private rallyMonsterPack(npc: Resident, attackerId: string) {
    if (npc.def.zone !== "monster_valley") return;
    if (npc.def.race !== "goblin" && npc.def.race !== "orc") return;
    const attacker = this.host.members.get(attackerId);
    const attackerPos = attacker ? this.position(attacker) : null;
    if (!attacker || !attackerPos || this.zone(attacker) !== "monster_valley" || inMonsterSanctuary(attackerPos)) return;
    for (const ally of this.residents.values()) {
      if (
        ally === npc ||
        ally.def.zone !== "monster_valley" ||
        ally.health <= 0 ||
        ally.def.race !== npc.def.race ||
        Math.hypot(ally.x - npc.x, ally.z - npc.z) > MONSTER_PACK_RALLY_RADIUS
      ) continue;
      ally.enemy = attackerId;
    }
  }
  private async applyStrikeDamage(lease: Lease, targetId: string, target: ReturnType<CivicController["target"]>, damage: number, now: number,
    { periodic = false, from, pressure }: { periodic?: boolean; from?: { x: number; z: number }; pressure?: number } = {}) {
    if ((target.npc?.health ?? target.peer?.vitals.hp ?? 0) <= 0) return false;
    const state = civicState(lease), actor = this.physics(lease.userId).actors.get(lease.userId);
    const pitFight = this.pit.opponent(lease.userId) === targetId;
    let defeated = false;
    if (target.npc) {
      const npc = target.npc;
      npc.health = Math.max(0, npc.health - damage); npc.enemy = lease.userId;
      if (this.will.duelWith(npc.def.id, now) === lease.userId && npc.health <= npc.maxHp * 0.15) {
        npc.health = Math.max(1, npc.health);
        this.endDuel(npc, lease, false, now);
        return true;
      }
      if (damage > 0 && !pitFight) this.rallyFriends(npc, lease);
      if (damage > 0 && npc.health > 0 && npc.def.zone === "monster_valley") this.rallyMonsterPack(npc, lease.userId);
      if (damage > 0 && npc.health > 0 && inOutlawWard(npc)) this.rallyWard(lease, targetId, now, true);
      if (npc.health > 0 && actor && !periodic) {
        const dx = npc.x - actor.motion.x, dz = npc.z - actor.motion.z, length = Math.hypot(dx, dz) || 1;
        const next = { x: npc.x + dx / length * 0.18, z: npc.z + dz / length * 0.18 };
        if (civicLineOfSight(npc, next, this.boxes(lease)) && (npc.def.zone !== "monster_valley" || !inMonsterSanctuary(next))) { npc.x = next.x; npc.z = next.z; }
      }
      if (!npc.health) {
        defeated = true;
        if (pitFight) this.endPit(targetId, `${lease.username} defeated ${npc.def.name} in the Blackglass pit.`);
        this.clearEffects(targetId);
        this.clearRelations(targetId);
        if (npc.def.job === "jail_guard") {
          npc.tier += 1;
          npc.maxHp = npc.def.hp + (npc.tier - 1) * 70;
          npc.attack = 18 + (npc.tier - 1) * 8;
          npc.respawnAt = now + 2500;
          npc.enemy = null;
          lease.client?.send(
            "civic.notice",
            `Guard defeated! A Tier ${npc.tier} Watch Guard with stronger armor and more weapons is deploying!`,
          );
          await this.persist(lease);
        } else if (this.inChamberNpc(npc) && this.prisonChamber.has(lease.userId)) {
          npc.respawnAt = now + 999_999;
          npc.enemy = null;
          const remaining = [...this.residents.values()].filter(
            (r) => this.inChamberNpc(r) && r.health > 0,
          ).length;
          if (remaining === 0) {
            this.prisonChamber.delete(lease.userId);
            this.prisonHostile.delete(lease.userId);
            state.prisonFeared = true;
            lease.vitals.hp = lease.vitals.maxHp;
            lease.inputs = [];
            this.jail.teleport(lease.userId, JAIL_SPAWN);
            this.resetChamberFighters(null);
            lease.client?.send(
              "civic.notice",
              "Chamber Victory! Prisoners now FEAR you — trade with any inmate for FREE without giving anything!",
            );
          }
          await this.persist(lease);
        } else {
          npc.respawnAt = now + NPC_RESPAWN_MS;
          npc.enemy = null;
          if (this.economy && npc.def.zone === "village" && this.watchGuard(npc)) state.blackglassRespect += 1;
          if (!state.jailed && !isCastleGuardian(npc.def.id) && !isMonsterNpc(npc.def) && !this.lawless(lease, target.position)) {
            if (npc.def.job === "criminal") {
              state.stars = Math.max(0, state.stars - 1);
              if (!state.stars) state.kills = 0;
            } else {
              state.kills += 1;
              state.stars = Math.max(state.stars, wantedStarsForKills(state.kills));
              state.concealedUntil = 0;
            }
          }
          await this.persist(lease);
        }
      }
    } else if (target.peer) {
      const peer = target.peer;
      const dealt = periodic ? damage : this.incomingDamage(peer, from ?? this.position(lease) ?? target.position, Math.max(0, damage - peer.inventory.stats.defense), lease.userId, now, pressure);
      if (dealt <= 0) return false;
      this.wardRest.delete(peer.userId);
      peer.vitals.hp = Math.max(0, peer.vitals.hp - dealt);
      if (peer.vitals.hp > 0) {
        this.rallyWard(peer, lease.userId, now);
        if (inOutlawWard(target.position)) this.rallyWard(lease, targetId, now, true);
      }
      if (!peer.vitals.hp) {
        defeated = true;
        if (pitFight) this.endPit(peer.userId, `${lease.username} defeated ${peer.username} in the Blackglass pit.`);
        this.clearEffects(peer.userId);
        const deathPos = this.position(peer);
        const deathZone = this.zone(peer);
        if (deathPos && this.host.onPlayerDeathDrop && deathZone !== "monster_valley") {
          await this.host.onPlayerDeathDrop(peer, deathPos.x, deathPos.y, deathPos.z, deathZone);
        }
        if (state.jailed) {
          await this.handlePrisonDeath(peer);
        } else if (deathZone === "monster_valley") {
          this.monsterValley.teleport(peer.userId, DUNGEON_GATE_MONSTER_VALLEY.spawn, peer.vitals.maxStamina);
          peer.vitals.hp = peer.vitals.maxHp;
          peer.vitals.stamina = peer.vitals.maxStamina;
          for (const npc of this.residents.values()) {
            if (npc.def.zone === "monster_valley" && npc.enemy === peer.userId) npc.enemy = null;
          }
        } else if (this.lawless(lease, target.position)) {
          this.host.physics().teleport(peer.userId, BLACKGLASS_RESPAWN);
          peer.vitals.hp = peer.vitals.maxHp;
        } else {
          const peerState = civicState(peer);
          const bountyKey = `bounty:${peer.userId}`;
          if (peerState.stars >= 2 && (state.jobs[bountyKey] ?? 0) <= now) {
            const reward = bountyRewardForStars(peerState.stars);
            if (reward) {
              lease.inventory = await this.service.inventory.grantItem(
                lease.userId,
                lease.inventory.scope,
                lease.inventory.scopeId,
                reward.item,
                reward.quantity,
              );
              lease.client?.send(
                "civic.notice",
                `Bounty claimed! Received ${reward.quantity}× ${ITEM_DEFINITIONS[reward.item].name} for defeating a ${peerState.stars}★ wanted player!`,
              );
            }
            state.stars = Math.max(0, state.stars - 1);
            if (!state.stars) state.kills = 0;
            state.jobs[bountyKey] = now + JOB_COOLDOWN_MS;
          } else if (peerState.stars === 0) {
            state.kills += 1;
            state.stars = Math.max(state.stars, wantedStarsForKills(state.kills));
            state.concealedUntil = 0;
          }
          this.host.physics().teleport(peer.userId, { x: SPAWN[0], y: SPAWN[1], z: SPAWN[2] });
          peer.vitals.hp = peer.vitals.maxHp;
        }
        this.attacks.get(lease.userId)?.delete(peer.userId);
        this.attacks.get(peer.userId)?.delete(lease.userId);
        this.attackCancelDeadlines.get(lease.userId)?.delete(peer.userId);
        this.attackCancelDeadlines.get(peer.userId)?.delete(lease.userId);
        peer.inputs = [];
        await this.persist(peer); await this.persist(lease);
      }
    }
    return !defeated;
  }
  private async handlePrisonDeath(victim: Lease) {
    const state = civicState(victim);
    this.prisonHostile.delete(victim.userId);
    victim.vitals.hp = victim.vitals.maxHp;
    victim.inputs = [];
    this.clearRelations(victim.userId);
    if (this.prisonChamber.has(victim.userId)) {
      this.prisonChamber.delete(victim.userId);
      state.prisonFeared = false;
      this.jail.teleport(victim.userId, JAIL_SPAWN);
      this.resetChamberFighters(null);
      await this.persist(victim);
      victim.client?.send(
        "civic.notice",
        "Defeated in the Prison Chamber! You were thrown back into your cell.",
      );
      return;
    }
    this.prisonChamber.add(victim.userId);
    this.jail.teleport(victim.userId, JAIL_CHAMBER_SPAWN);
    this.resetChamberFighters(victim.userId);
    await this.persist(victim);
    victim.client?.send(
      "civic.notice",
      "You fell in prison and were thrown into the Prison Chamber Ring! Defeat all 3 prisoners to make the prison fear you!",
    );
  }
  private async arrest(lease: Lease) {
    const state = civicState(lease), p = this.position(lease);
    if (!state.jailed && p) state.returnPosition = { x: p.x, y: p.y, z: p.z };
    this.physics(lease.userId).remove(lease.userId);
    state.jailed = true;
    state.prisonVisitId = randomUUID();
    state.lootedChests = []; state.unlockedDoors = [];
    this.unlockedJailDoors.delete(lease.userId);
    state.prisonFeared = false;
    this.prisonHostile.delete(lease.userId);
    this.prisonChamber.delete(lease.userId);
    lease.vitals.hp = lease.vitals.maxHp; lease.inputs = [];
    this.clearRelations(lease.userId);
    this.jail.add(lease.userId, JAIL_SPAWN);
    await this.persist(lease);
    lease.client?.send("civic.notice", "The watch arrested you. Explore the prison and find a concealed way out.");
  }
  private async escape(lease: Lease, now: number) {
    const state = civicState(lease);
    lease.inventory = await this.service.inventory.removeItems(lease.userId, lease.inventory.scope, lease.inventory.scopeId, PRISON_KEY_IDS);
    this.jail.remove(lease.userId);
    state.jailed = false;
    state.unlockedDoors = [];
    state.lootedChests = [];
    this.unlockedJailDoors.delete(lease.userId);
    state.prisonFeared = false;
    this.prisonHostile.delete(lease.userId);
    this.prisonChamber.delete(lease.userId);
    state.concealedUntil = now + WANTED_CONCEAL_MS;
    lease.inputs = []; this.clearRelations(lease.userId);
    // A safe village arrival avoids spawning back into a guard or the crime scene.
    this.host.physics().add(lease.userId, { x: 0, y: 1.1, z: 12 }, lease.vitals.stamina);
    await this.persist(lease);
    lease.client?.send("civic.notice", "You escaped. Your wanted stars remain, concealed for 24 hours. Complete jobs to clear them; new crimes expose you.");
  }
  private findPendingFightFor(userId: string, otherId?: string) {
    for (const f of this.pendingFights.values()) {
      if (
        (f.initiatorId === userId && (!otherId || f.targetId === otherId)) ||
        (f.targetId === userId && (!otherId || f.initiatorId === otherId))
      ) {
        return f;
      }
    }
    return null;
  }

  private cancelPendingFight(fightId: string, reason: string) {
    const f = this.pendingFights.get(fightId);
    if (!f) return;
    this.pendingFights.delete(fightId);
    this.attacks.get(f.initiatorId)?.delete(f.targetId);
    this.attacks.get(f.targetId)?.delete(f.initiatorId);
    this.attackCancelDeadlines.get(f.initiatorId)?.delete(f.targetId);
    this.attackCancelDeadlines.get(f.targetId)?.delete(f.initiatorId);
    this.host.members.get(f.initiatorId)?.client?.send("civic.notice", reason);
    this.host.members.get(f.targetId)?.client?.send("civic.notice", reason);
  }

  private beginNpcAttack(npc: Resident, targetId: string, target: { x: number; y?: number; z: number }, profile: NpcCombatProfile, now: number) {
    if (npc.attackState?.outcome === "pending" || now - npc.lastStrike < profile.cooldownMs) return;
    const from = { x: npc.x, y: (npc.elevation ?? 0) + 1.5, z: npc.z }, to = { x: target.x, y: target.y ?? 1.1, z: target.z };
    const releasedAt = now + profile.windupMs;
    npc.attackState = {
      sequence: (npc.attackState?.sequence ?? 0) + 1, abilityId: profile.id, targetId,
      startedAt: now, releasedAt,
      impactAt: releasedAt + (profile.projectileSpeed ? Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / profile.projectileSpeed * 1000 : 0),
      from, to, outcome: "pending", finishedAt: null,
    };
    npc.lastStrike = now; npc.lastAttackStep = releasedAt;
    npc.facing = Math.atan2(to.x - from.x, to.z - from.z);
  }
  private incomingDamage(victim: Lease, source: { x: number; z: number }, damage: number, attackerId?: string, now = Date.now(), pressure = 1) {
    const actor = this.physics(victim.userId).actors.get(victim.userId);
    if (!actor) return damage;
    if (dodgesBlows(actor.motion)) return 0;
    const shield = victim.inventory.publicEquipment.offhand;
    const guarding = isShield(shield) && (actor.guardingUntil ?? 0) > Date.now();
    const dx = source.x - actor.motion.x, dz = source.z - actor.motion.z;
    const yaw = actor.combatYaw ?? actor.motion.facing;
    const frontal = guarding
      ? dx * Math.sin(yaw) + dz * Math.cos(yaw) >= -Math.hypot(dx, dz) * 0.45
      : dx * Math.sin(yaw) + dz * Math.cos(yaw) >= Math.hypot(dx, dz) * 0.3;
    const result = shieldImpact(damage, actor.motion.stamina, frontal, guarding, pressure);
    if (result.blocked && shield && attackerId) {
      const stack = victim.inventory.items.find((i) => i.id === victim.inventory.equipment.offhand);
      this.addEffect(victim, attackerId, shield, stack?.upgradeLevel ?? 1, now);
    }
    if (!result.blocked) {
      const distance = Math.hypot(dx, dz) || 1;
      actor.motion.knockbackX = -dx / distance * 2.5;
      actor.motion.knockbackZ = -dz / distance * 2.5;
    }
    if (result.stamina !== actor.motion.stamina) {
      actor.motion.stamina = result.stamina; actor.motion.spentTick = actor.motion.tick;
      victim.vitals.stamina = result.stamina;
    }
    const ward = this.musicWards.get(victim.userId);
    return ward && ward.until > now ? Math.round(result.damage * (1 - ward.reduction)) : result.damage;
  }
  private hurtByNpc(npc: Resident, victim: Lease, damage: number, now: number) {
    if (this.arena.includes(victim.userId)) return;
    const dealt = this.incomingDamage(victim, npc, Math.max(0, damage - victim.inventory.stats.defense), npc.def.id, now);
    if (dealt <= 0) return;
    this.wardRest.delete(victim.userId);
    if (this.will.duelWith(npc.def.id, now) === victim.userId && victim.vitals.hp - dealt <= ARENA_KNOCKDOWN_HP) {
      victim.vitals.hp = Math.max(1, Math.min(victim.vitals.hp, ARENA_KNOCKDOWN_HP));
      this.endDuel(npc, victim, true, now);
      return;
    }
    victim.vitals.hp = Math.max(0, victim.vitals.hp - dealt);
    if (victim.vitals.hp > 0) { this.rallyWard(victim, npc.def.id, now); return; }
    const pitFight = this.pit.opponent(npc.def.id) === victim.userId;
    if (pitFight) this.endPit(victim.userId, `${npc.def.name} defeated ${victim.username} in the Blackglass pit.`);
    const fallen = this.position(victim);
    if (fallen && !civicState(victim).jailed) this.npcKilled(npc, fallen, civicState(victim).stars > 0, now);
    victim.mutationQueue = victim.mutationQueue.then(async () => {
      const deathPos = this.position(victim);
      const deathZone = this.zone(victim);
      if (deathZone === "monster_valley") {
        victim.vitals.hp = victim.vitals.maxHp;
        victim.vitals.stamina = victim.vitals.maxStamina;
        this.monsterValley.teleport(victim.userId, DUNGEON_GATE_MONSTER_VALLEY.spawn, victim.vitals.maxStamina);
        victim.inputs = [];
        this.clearRelations(victim.userId);
        this.clearEffects(victim.userId);
        for (const resident of this.residents.values()) {
          if (resident.def.zone === "monster_valley" && resident.enemy === victim.userId) resident.enemy = null;
        }
        await this.persist(victim);
        victim.client?.send("civic.notice", "Defeated in Monster Valley. You awoke safely by the Dungeon Gate.");
        return;
      }
      if (deathPos && this.host.onPlayerDeathDrop) {
        await this.host.onPlayerDeathDrop(victim, deathPos.x, deathPos.y, deathPos.z, deathZone);
      }
      if (civicState(victim).jailed) await this.handlePrisonDeath(victim);
      else if (npc.def.job === "warrior" || npc.def.job === "magician") await this.arrest(victim);
      else {
        victim.vitals.hp = victim.vitals.maxHp;
        this.host.physics().teleport(victim.userId, pitFight || (deathPos && this.economy && inOutlawWard(deathPos)) ? BLACKGLASS_RESPAWN : { x: 0, y: 1.1, z: 12 });
        victim.inputs = []; this.clearRelations(victim.userId); await this.persist(victim);
      }
    }).catch(() => { victim.client?.send("civic.notice", "Could not save the defeat. Your next checkpoint will retry."); });
  }
  private advanceNpcAttack(npc: Resident, now: number) {
    const attack = npc.attackState;
    if (!attack || attack.outcome !== "pending") return;
    const profile = this.profileOf(npc, now);
    const peer = this.host.members.get(attack.targetId), resident = this.residents.get(attack.targetId);
    const position = peer ? this.position(peer) : resident ? { x: resident.x, y: 1.1, z: resident.z } : null;
    const monsterNpc = npc.def.zone === "monster_valley";
    const valid = profile && npc.health > 0 && position && this.pitAllows(npc.def.id, attack.targetId, npc, position) && !(this.economy && this.watchGuard(npc) && inOutlawWard(position)) && (peer
      ? peer.connected && !peer.revoked && peer.locationState === "WORLD" && !this.arena.includes(peer.userId) && this.host.eligible(peer) && peer.vitals.hp > 0 && this.zone(peer) === npc.def.zone &&
        !(monsterNpc && inMonsterSanctuary(position)) &&
        (this.pit.opponent(npc.def.id) === peer.userId || (!this.npcFriends.get(peer.userId)?.has(npc.def.id) && !(npc.def.job === "jail_guard" && peer.inventory.publicEquipment.chest === "guard_uniform")))
      : resident && resident.health > 0 && resident.def.zone === npc.def.zone);
    if (!valid) { attack.outcome = "miss"; attack.finishedAt = now; return; }
    if (now < attack.releasedAt) {
      npc.facing = Math.atan2(position.x - npc.x, position.z - npc.z);
      if (profile.projectileSpeed) {
        attack.from = { x: npc.x, y: (npc.elevation ?? 0) + 1.5, z: npc.z };
        attack.to = { x: position.x, y: position.y, z: position.z };
        const dist = Math.hypot(attack.to.x - attack.from.x, attack.to.y - attack.from.y, attack.to.z - attack.from.z);
        attack.impactAt = attack.releasedAt + (dist / profile.projectileSpeed) * 1000;
      }
      return;
    }
    const boxes = peer ? this.boxes(peer) : npc.def.zone === "jail" ? JAIL_BOXES : monsterNpc ? MONSTER_VALLEY_BOXES : this.host.physics().obstacles;
    let hit = false, blocked = false;
    if (profile.projectileSpeed) {
      const t = npcAttackProgress(attack, now).flight, previous = npcAttackProgress(attack, npc.lastAttackStep).flight;
      const at = (fraction: number) => ({ x: attack.from.x + (attack.to.x - attack.from.x) * fraction, y: attack.from.y + (attack.to.y - attack.from.y) * fraction, z: attack.from.z + (attack.to.z - attack.from.z) * fraction });
      const from = at(previous), to = at(t);
      blocked = !civicLineOfSight(from, to, boxes);
      hit = !blocked && segmentDistance(position, from, to) <= 1.0 && civicLineOfSight(from, position, boxes);
      npc.lastAttackStep = now;
      if (!hit && !blocked && now < attack.impactAt) return;
    } else {
      const yaw = Math.atan2(position.x - npc.x, position.z - npc.z);
      hit = Math.hypot(position.x - npc.x, position.z - npc.z) <= profile.range && Math.abs(position.y - ((npc.elevation ?? 0) + 1.1)) < 2.6 && Math.cos(yaw - npc.facing) >= 0.3 && civicLineOfSight(npc, position, boxes);
    }
    attack.outcome = hit ? "hit" : "miss"; attack.finishedAt = now;
    if (!hit) return;
    attack.to = { x: position.x, y: position.y, z: position.z };
    const base = npc.def.job === "criminal" || profile === COMBATANT_PROFILE ? 9 : 18;
    const starDamageBonus =
      (npc.def.job === "warrior" || npc.def.job === "magician") && peer
        ? civicState(peer).stars >= 5
          ? 32
          : civicState(peer).stars === 4
            ? 20
            : civicState(peer).stars === 3
              ? 10
              : 0
        : 0;
    const damage = monsterNpc ? profile.damage : npc.attack + profile.damage - base + starDamageBonus;
    if (peer) this.hurtByNpc(npc, peer, damage, now);
    else if (resident) {
      resident.health = Math.max(0, resident.health - damage);
      if (!resident.health && this.economy && this.watchGuard(npc) && OUTLAW_BY_ID.has(resident.def.id) && resident.def.zone === "village") {
        this.economy.detain(resident.def.id, now + 5 * 60_000);
        this.transferOutlaw(resident, true);
      } else if (!resident.health) { resident.respawnAt = now + NPC_RESPAWN_MS; this.clearRelations(resident.def.id); }
      if (!resident.health) this.npcKilled(npc, resident, resident.def.job === "criminal" || this.will.criminal(resident.def.id), now);
    }
  }
  /** Scans nearby players and other NPCs with line-of-sight for the NPC's SOM + neural brain. */
  /** Straight on while the way is clear; otherwise round the obstacle, re-planned for one resident per tick. */
  private steer(npc: Resident, goal: { x: number; z: number }, boxes: Parameters<typeof civicLineOfSight>[2], now: number) {
    const distance = planarDistance(npc, goal), reach = Math.min(1, 18 / Math.max(distance, 0.01));
    if (canWalk(npc, { x: npc.x + (goal.x - npc.x) * reach, z: npc.z + (goal.z - npc.z) * reach }, boxes)) {
      npc.path = undefined;
      return goal;
    }
    const path = npc.path;
    if (path && path.obstacles === boxes && planarDistance(path.goal, goal) <= 2 && planarDistance(npc, path.waypoint) > 0.3) {
      if (now < (path.until ?? 0)) return path.waypoint;
      // stay with the side once chosen: two equal ways round a castle would turn a walker back for ever
      if (canWalk(npc, path.waypoint, boxes)) { path.until = now + 3000; return path.waypoint; }
    }
    if (this.plansLeft <= 0) return path?.waypoint ?? goal;
    this.plansLeft--;
    npc.path = { goal, waypoint: wayAround(npc, goal, boxes) ?? goal, obstacles: boxes, until: now + 3000 };
    return npc.path.waypoint;
  }
  /** the asked spot, or home when a wall stands in it */
  private idleSpot(npc: Resident, asked: { x: number; z: number }, boxes: Parameters<typeof civicLineOfSight>[2]) {
    if (npc.idle?.asked.x !== asked.x || npc.idle.asked.z !== asked.z) {
      const from = planarDistance(npc.def, asked) < 14 ? npc.def : asked;
      npc.idle = { asked, spot: civicLineOfSight(from, asked, boxes) ? asked : { x: npc.def.x, z: npc.def.z } };
    }
    return npc.idle.spot;
  }
  private talker(npc: Resident): Talker { return { def: npc.def, personality: this.will.mind(npc.def.id, npc.def.job).personality }; }
  private canTalk(npc: Resident) { return npc.health > 0 && !npc.enemy && !npc.pose && !npc.attackState && !isCastleGuardian(npc.def.id) && !this.arena.hasGuest(npc.def.id); }
  /** once a second, someone near a player may have a word for them */
  private greetPlayers(minute: number, now: number) {
    if (now < this.greetAt) return;
    this.greetAt = now + 1000;
    for (const lease of this.host.members.values()) {
      const at = lease.connected && lease.locationState === "WORLD" && this.zone(lease) === "village" ? this.position(lease) : undefined;
      if (!at || this.arena.isEngaged(lease.userId)) continue;
      const near = [...this.residents.values()].filter((npc) => npc.def.zone === "village" && planarDistance(npc, at) < 4 && this.canTalk(npc))
        .sort((a, b) => planarDistance(a, at) - planarDistance(b, at));
      if (!near.length) continue;
      const state = civicState(lease), gear = this.visibleEquipment(lease);
      const visibleStars = state.concealedUntil > now ? 0 : state.stars;
      if (visibleStars > 0 && !(this.economy && inOutlawWard(at))) continue;
      this.talk.greet(near.map((npc) => this.talker(npc)), {
        id: lease.userId, name: lease.username, friends: this.npcFriends.get(lease.userId),
        stars: visibleStars, level: lease.progression?.level ?? 1,
        weapon: gear.weapon ? ITEM_DEFINITIONS[gear.weapon].name : undefined,
        tease: drawsTeasing(lease.appearance, gear) ? (lease.appearance.body === "woman" ? "braces" : "skirt") : undefined,
      }, minute, now);
    }
  }
  private perceive(npc: Resident, boxes: Parameters<typeof civicLineOfSight>[2], now: number): NpcPerception {
    const out = emptyPerception();
    let bestPlayer = 20, bestNpc = 14, bestThreat = 20, bestAlly = 14;
    for (const lease of this.host.members.values()) {
      if (!lease.connected || lease.locationState !== "WORLD") continue;
      const pos = this.position(lease);
      if (!pos) continue;
      const d = Math.hypot(pos.x - npc.x, pos.z - npc.z);
      if (d > 20 || !civicLineOfSight(npc, pos, boxes)) continue;
      out.nearbyPlayerCount++;
      const c = civicState(lease);
      const hostile = (c.stars > 0 && c.concealedUntil <= now) || npc.enemy === lease.userId;
      const entity = { id: lease.userId, name: lease.username, x: pos.x, z: pos.z, dist: d, hostile, injured: lease.vitals.hp < MAX_HP * 0.65, isPlayer: true };
      if (d < bestPlayer) { bestPlayer = d; out.nearestPlayer = entity; }
      if (hostile && d < bestThreat) { bestThreat = d; out.nearestThreat = entity; }
    }
    for (const other of this.residents.values()) {
      if (other === npc || other.health <= 0 || other.def.zone !== npc.def.zone) continue;
      const d = Math.hypot(other.x - npc.x, other.z - npc.z);
      if (d > 14 || !civicLineOfSight(npc, other, boxes)) continue;
      out.nearbyNpcCount++;
      const otherMind = this.will.peek(other.def.id);
      const hostile = isCastleGuardian(other.def.id) || !!otherMind?.criminal || other.enemy === npc.def.id;
      const injured = other.health < other.maxHp * 0.65;
      const entity = { id: other.def.id, name: other.def.name, x: other.x, z: other.z, dist: d, hostile, injured, isPlayer: false };
      if (d < bestNpc) { bestNpc = d; out.nearestNpc = entity; }
      if (hostile && d < bestThreat) { bestThreat = d; out.nearestThreat = entity; }
      if (!hostile && (injured || !!other.enemy) && d < bestAlly) { bestAlly = d; out.nearestAllyInNeed = entity; }
    }
    return out;
  }

  tick(now = Date.now()) {
    this.performances = this.performances.filter((cue) => now - cue.at < 1600);
    for (const [id, ward] of this.musicWards) if (ward.until <= now) this.musicWards.delete(id);
    for (const lease of this.host.members.values()) this.syncGearVitals(lease);
    this.tickElements(now);
    if (now >= this.legendaryRefreshAt) {
      this.legendaryRefreshAt = now + 1000;
      for (const scopeId of new Set([...this.host.members.values()].map((l) => l.inventory.scopeId))) void this.loadLegendary(scopeId).catch(() => {});
    }
    this.syncDoorAccess();
    const dt = this.lastTick ? Math.min(0.1, (now - this.lastTick) / 1000) : 0;
    this.lastTick = now;
    if (this.host.livingWorld) {
      this.settlement.tick(now);
      this.arena.tick(now, dt);
    }
    const economy = this.economy, physics = this.host.physics();
    this.updateBlackglass(now);
    const minute = this.host.livingWorld ? this.settlement.status(now).minute : 0;
    const players: { x: number; z: number }[] = [];
    for (const lease of this.host.members.values()) {
      const at = lease.connected && lease.locationState === "WORLD" && this.zone(lease) === "village" ? this.position(lease) : undefined;
      if (at) players.push(at);
    }
    if (this.host.livingWorld) {
      this.talk.tick(now);
      this.greetPlayers(minute, now);
    }
    if (economy) {
      economy.plant(now);
      economy.tick(now, dt, players);
      physics.setConstruction(economy.construction());
      const outlaws = [];
      for (const id of OUTLAW_BY_ID.keys()) {
        const npc = this.residents.get(id)!;
        const until = economy.custody(id);
        if (until && until <= now) {
          economy.release(id);
          this.transferOutlaw(npc, false);
        } else if (until && npc.def.zone !== "jail") this.transferOutlaw(npc, true);
        if (npc.def.zone === "village" && npc.health > 0 && inOutlawWard(npc)) outlaws.push({ id, x: npc.x, z: npc.z });
      }
      economy.bondNearby(now, outlaws);
    }
    let hasJailedMember = false;
    let hasMonsterValleyMember = false;
    for (const m of this.host.members.values()) {
      if (!m.connected) continue;
      if (m.civic?.jailed) hasJailedMember = true;
      else if (m.civic?.inMonsterValley) hasMonsterValleyMember = true;
      if (hasJailedMember && hasMonsterValleyMember) break;
    }
    for (const [fightId, fight] of this.pendingFights) {
      if (now < fight.expiresAt) continue;
      this.pendingFights.delete(fightId);
      this.attacks.get(fight.initiatorId)?.delete(fight.targetId);
      this.attacks.get(fight.targetId)?.delete(fight.initiatorId);
      this.attackCancelDeadlines.get(fight.initiatorId)?.delete(fight.targetId);
      this.attackCancelDeadlines.get(fight.targetId)?.delete(fight.initiatorId);
      const initiator = this.host.members.get(fight.initiatorId);
      const target = this.host.members.get(fight.targetId);
      if (
        initiator &&
        target &&
        initiator.connected &&
        target.connected &&
        initiator.locationState === "WORLD" &&
        target.locationState === "WORLD" &&
        !this.arena.isEngaged(initiator.userId) && !this.arena.isEngaged(target.userId) &&
        this.host.eligible(initiator) &&
        this.host.eligible(target)
      ) {
        void this.host.challenge(initiator, fight.targetId).catch(() => {});
      }
    }
    for (const [id, hold] of this.holds) {
      const lease = this.host.members.get(id);
      try {
        if (!lease || !lease.connected || lease.locationState !== "WORLD" || now - hold.pulseAt > 600) throw new Error();
        this.target(lease, hold.targetId);
      } catch { this.holds.delete(id); }
    }
    this.plansLeft = 1;
    for (const npc of this.residents.values()) {
      const monster = npc.def.zone === "monster_valley";
      if (npc.def.zone === "jail" && !hasJailedMember) continue;
      if (monster && !hasMonsterValleyMember) continue;
      npc.activity = undefined;
      npc.carrying = undefined;
      npc.pose = undefined;
      npc.elevation = undefined;
      if (hasJailedMember && npc.def.id.startsWith("jail-guard-exit-")) {
        let maxLv = 1, maxPlayerHp = 100, maxPlayerAtk = 15;
        for (const m of this.host.members.values()) {
          if (!m.connected || !m.civic?.jailed) continue;
          maxLv = Math.max(maxLv, m.progression?.level ?? 1);
          maxPlayerHp = Math.max(maxPlayerHp, m.vitals.maxHp);
          maxPlayerAtk = Math.max(maxPlayerAtk, m.inventory.stats.attack);
        }
        const targetMaxHp = Math.max(280, Math.round(maxPlayerHp * 1.8) + (npc.tier - 1) * 80);
        const targetAtk = Math.max(28, Math.round(maxPlayerAtk * 1.4) + (npc.tier - 1) * 10);
        if (npc.maxHp < targetMaxHp) {
          const diff = targetMaxHp - npc.maxHp;
          npc.maxHp = targetMaxHp;
          if (!npc.respawnAt) npc.health = Math.min(npc.maxHp, npc.health + diff);
        }
        npc.attack = Math.max(npc.attack, targetAtk);
      }
      if (npc.respawnAt) {
        if (now >= npc.respawnAt) { npc.health = npc.maxHp; npc.respawnAt = null; npc.x = npc.def.x; npc.z = npc.def.z; this.will.pardon(npc.def.id); }
        continue;
      }
      // a resident fighting in the arena is simulated there
      if (this.arena.hasGuest(npc.def.id)) continue;
      const skeleton = !monster && isCastleGuardian(npc.def.id);
      const guard = !monster && (npc.def.job === "warrior" || npc.def.job === "magician") && !skeleton;
      const prisonGuard = !monster && npc.def.job === "jail_guard";
      const chamberNpc = !monster && this.inChamberNpc(npc);
      const fighter = this.fightsBack(npc, now);
      const profile = this.profileOf(npc, now);
      const mind = this.will.peek(npc.def.id);
      const pitOpponent = this.pit.opponent(npc.def.id);
      this.advanceNpcAttack(npc, now);
      if (npc.attackState?.outcome === "pending") continue;
      if (guard && profile && now - npc.lastStrike >= profile.cooldownMs) {
        const threat = [...this.residents.values()].find((other) => {
          const victim = other.enemy ? this.host.members.get(other.enemy) : undefined;
          return other !== npc && other.def.zone === npc.def.zone && other.health > 0 && (!economy || !inOutlawWard(other)) && npcFightsBack(other.def.job) && !this.will.duelWith(other.def.id, now) && other.def.job !== "warrior" && other.def.job !== "magician" && victim && victim.connected && victim.locationState === "WORLD" && !civicState(victim).jailed && civicState(victim).stars === 0 && Math.hypot(other.x - npc.x, other.z - npc.z) <= profile.range && civicLineOfSight(npc, other, physics.obstacles);
        });
        if (threat) {
          this.beginNpcAttack(npc, threat.def.id, threat, profile, now);
          continue;
        }
      }
      let enemy = npc.enemy ? this.host.members.get(npc.enemy) : undefined;
      if (guard) {
        const spotted = [...this.host.members.values()].find((l) => {
          const lp = this.position(l), state = civicState(l);
          const aggroRange = state.stars >= 5 ? 48 : state.stars === 4 ? 38 : state.stars === 3 ? 30 : 22;
          return l.connected && l.locationState === "WORLD" && !state.jailed && state.stars > 0 && state.concealedUntil <= now && lp && Math.hypot(lp.x - npc.x, lp.z - npc.z) < aggroRange && (!economy || (!inOutlawWard(lp) && civicLineOfSight(npc, lp, physics.obstacles)));
        });
        if (spotted) {
          npc.enemy = spotted.userId;
          enemy = spotted;
        } else if (enemy) {
          const ep = this.position(enemy), state = civicState(enemy);
          const mutual = Boolean(this.attacks.get(enemy.userId)?.has(npc.def.id)) || this.will.duelWith(npc.def.id, now) === enemy.userId;
          const aggroRange = state.stars >= 5 ? 48 : state.stars === 4 ? 38 : state.stars === 3 ? 30 : 22;
          if (!mutual && (state.concealedUntil > now || !ep || Math.hypot(ep.x - npc.x, ep.z - npc.z) > aggroRange + 14)) {
            npc.enemy = null;
            enemy = undefined;
          }
        }
      }
      if (skeleton && npc.def.zone === "village") enemy = [...this.host.members.values()].find((l) => {
        const p = this.position(l);
        return l.connected && l.locationState === "WORLD" && !civicState(l).jailed && l.vitals.hp > 0 && p && !this.npcFriends.get(l.userId)?.has(npc.def.id) && ((npc.def.id.startsWith("castle-") && isInsideCastle(p)) || (Math.hypot(p.x - npc.x, p.z - npc.z) < 24 && civicLineOfSight(npc, p, physics.obstacles)));
      }) ?? enemy;
      if (prisonGuard) {
        const isTreasureGuard = npc.def.id.includes("reliquary");
        // In cell (z >= JAIL_CELL_MAX_Z) no guard attacks. In fear mode only treasure/reliquary guards attack!
        enemy = [...this.host.members.values()].find((l) => {
          const p = this.position(l), state = civicState(l);
          if (!l.connected || l.locationState !== "WORLD" || !state.jailed || !p) return false;
          if (this.prisonChamber.has(l.userId)) return false;
          if (p.z >= JAIL_CELL_MAX_Z) return false;
          if (state.prisonFeared && !isTreasureGuard) return false;
          if (l.inventory.publicEquipment.chest === "guard_uniform" && !isTreasureGuard) return false;
          return Math.hypot(p.x - npc.x, p.z - npc.z) < 28 && civicLineOfSight(npc, p, this.boxes(l));
        }) ?? (enemy && !this.prisonChamber.has(enemy.userId) && (this.position(enemy)?.z ?? 0) < JAIL_CELL_MAX_Z && (!civicState(enemy).prisonFeared || isTreasureGuard) && (enemy.inventory.publicEquipment.chest !== "guard_uniform" || isTreasureGuard) ? enemy : undefined);
      }
      if (chamberNpc) {
        enemy = [...this.host.members.values()].find(
          (l) => l.connected && l.locationState === "WORLD" && civicState(l).jailed && this.prisonChamber.has(l.userId),
        );
      }
      if (monster && isHostileMonster(npc.def)) {
        const homeDist = Math.hypot(npc.x - npc.def.x, npc.z - npc.def.z);
        if (homeDist > MONSTER_LEASH_RADIUS) {
          npc.enemy = null;
          enemy = undefined;
        } else {
          const aggroRadius = npc.def.race ? MONSTER_AGGRO_RADIUS[npc.def.race] : 26;
          const closest = [...this.host.members.values()].find((l) => {
            const lp = this.position(l);
            return (
              l.connected &&
              l.locationState === "WORLD" &&
              this.zone(l) === "monster_valley" &&
              l.vitals.hp > 0 &&
              lp &&
              !inMonsterSanctuary(lp) &&
              Math.hypot(lp.x - npc.x, lp.z - npc.z) <= aggroRadius
            );
          });
          if (closest) enemy = closest;
        }
      }
      if (monster && enemy) {
        const ep = this.position(enemy);
        if (!ep || this.zone(enemy) !== "monster_valley" || inMonsterSanctuary(ep) || Math.hypot(npc.x - npc.def.x, npc.z - npc.def.z) > MONSTER_LEASH_RADIUS) {
          npc.enemy = null;
          enemy = undefined;
        } else if (npc.def.race === "goblin" || npc.def.race === "orc") {
          this.rallyMonsterPack(npc, enemy.userId);
        }
      }
      if (enemy && (!enemy.connected || enemy.vitals.hp <= 0 || enemy.locationState !== "WORLD" || this.arena.includes(enemy.userId) || this.zone(enemy) !== npc.def.zone || !this.pit.permits(npc.def.id, enemy.userId) || (!pitOpponent && !chamberNpc && this.npcFriends.get(enemy.userId)?.has(npc.def.id)))) enemy = undefined;
      if (enemy && guard && economy) {
        const point = this.position(enemy);
        if (point && inOutlawWard(point)) { npc.enemy = null; enemy = undefined; }
      }
      const boxes = npc.def.zone === "jail" ? JAIL_BOXES : monster ? MONSTER_VALLEY_BOXES : physics.obstacles;
      let residentTarget: Resident | undefined;
      if (monster && npc.def.race === "elf") {
        let bestDist = ELF_DEFEND_RADIUS;
        for (const other of this.residents.values()) {
          if (
            other === npc ||
            other.def.zone !== "monster_valley" ||
            other.health <= 0 ||
            (other.def.race !== "goblin" && other.def.race !== "orc") ||
            inMonsterSanctuary(other)
          ) continue;
          const d = Math.hypot(other.x - npc.x, other.z - npc.z);
          if (d < bestDist && civicLineOfSight(npc, other, boxes)) {
            bestDist = d;
            residentTarget = other;
          }
        }
      } else if (skeleton) {
        let bestDist = 24;
        for (const other of this.residents.values()) {
          if (other === npc || isCastleGuardian(other.def.id) || other.def.zone !== npc.def.zone || other.health <= 0) continue;
          const d = Math.hypot(other.x - npc.x, other.z - npc.z);
          if (d < bestDist && civicLineOfSight(npc, other, boxes)) {
            bestDist = d;
            residentTarget = other;
          }
        }
      } else if (guard && !enemy) {
        let bestDist = 80;
        for (const other of this.residents.values()) {
          if (other.def.zone !== npc.def.zone || other.health <= 0) continue;
          const d = Math.hypot(other.x - npc.x, other.z - npc.z);
          const visibleOutlaw = economy && OUTLAW_BY_ID.has(other.def.id) && d < 27 && !inOutlawWard(other) && civicLineOfSight(npc, other, boxes);
          // killers are hunted everywhere except inside the lawless ward
          const fugitive = this.will.criminal(other.def.id) && d < 27 && !(economy && inOutlawWard(other)) && civicLineOfSight(npc, other, boxes);
          if (!visibleOutlaw && !fugitive && (!isCastleGuardian(other.def.id) || isInsideCastle(other))) continue;
          if (d < bestDist) {
            bestDist = d;
            residentTarget = other;
          }
        }
      } else if (fighter && !enemy && !prisonGuard && npc.def.zone === "village") {
        // in Blackglass everyone who can fight hunts an intruding guard; volunteers help the watch catch killers
        const hunting = economy && inOutlawWard(npc);
        let bestDist = hunting ? 30 : 20;
        if (hunting || mind?.role === "volunteer") for (const other of this.residents.values()) {
          if (other === npc || other.def.zone !== "village" || other.health <= 0 || this.arena.hasGuest(other.def.id)) continue;
          const prey = hunting ? this.watchGuard(other) && inOutlawWard(other) : this.will.criminal(other.def.id) && !(economy && inOutlawWard(other));
          const d = Math.hypot(other.x - npc.x, other.z - npc.z);
          if (prey && d < bestDist && civicLineOfSight(npc, other, boxes)) { bestDist = d; residentTarget = other; }
        }
      }
      const defense = this.wardDefense.get(npc.def.id);
      if (defense && !pitOpponent && this.pit.permits(npc.def.id, defense.attacker)) {
        const aggressor = this.host.members.get(defense.attacker);
        const hostileNpc = this.residents.get(defense.attacker);
        if (aggressor && this.wardPlayer(aggressor)) { enemy = aggressor; residentTarget = undefined; }
        else if (hostileNpc && hostileNpc.health > 0 && hostileNpc.def.zone === npc.def.zone &&
          (inOutlawWard(hostileNpc) || this.watchGuard(hostileNpc)) && planarDistance(npc, hostileNpc) <= 36) {
          enemy = undefined; residentTarget = hostileNpc;
        }
      }
      if (residentTarget && !this.pit.permits(npc.def.id, residentTarget.def.id)) residentTarget = undefined;
      const playerPos = enemy ? this.position(enemy) : undefined;
      const useResidentTarget = !!residentTarget && (!playerPos || (skeleton && Math.hypot(residentTarget.x - npc.x, residentTarget.z - npc.z) < Math.hypot(playerPos.x - npc.x, playerPos.z - npc.z)));
      let spottedThreatPos: { x: number; y: number; z: number } | undefined;
      if (!useResidentTarget && !playerPos && !fighter && !monster && !skeleton && npc.def.zone === "village" && !OUTLAW_BY_ID.has(npc.def.id) && !(economy && inOutlawWard(npc))) {
        let bestDist = 18;
        for (const l of this.host.members.values()) {
          if (!l.connected || l.locationState !== "WORLD" || this.zone(l) !== "village") continue;
          const state = civicState(l);
          if (state.jailed || state.stars <= 0 || state.concealedUntil > now || l.vitals.hp <= 0) continue;
          const lp = this.position(l);
          if (!lp || (economy && inOutlawWard(lp))) continue;
          const d = Math.hypot(lp.x - npc.x, lp.z - npc.z);
          if (d < bestDist && civicLineOfSight(npc, lp, boxes)) {
            bestDist = d;
            spottedThreatPos = lp;
          }
        }
      }
      const p = useResidentTarget ? { x: residentTarget!.x, y: 1.1, z: residentTarget!.z } : playerPos ?? spottedThreatPos;
      const targetId = useResidentTarget ? residentTarget!.def.id : spottedThreatPos ? undefined : enemy?.userId;
      const targetAlive = useResidentTarget ? residentTarget!.health > 0 : spottedThreatPos ? false : (enemy?.vitals.hp ?? 0) > 0;
      const patrol = guard || prisonGuard || npc.def.job === "criminal";
      const fleeing = !!p && !fighter;
      if (p) npc.pose = undefined;
      if (p && !fleeing) npc.facing = Math.atan2(p.x - npc.x, p.z - npc.z);
      const threatDistance = p ? Math.hypot(npc.x - p.x, npc.z - p.z) : 0;
      if (fleeing && npc.enemy && threatDistance >= 18) npc.enemy = null;
      if (spottedThreatPos) npc.activity = "Fleeing";
      const awayX = p ? npc.x - p.x : 0, awayZ = p ? npc.z - p.z : 0;
      const awayLength = Math.hypot(awayX, awayZ);
      // Injured guards/prisoners walk to their own faction's beds (guards -> Guard Barracks, prisoners -> Cell Blocks) to sleep & heal
      let sleepBed: (typeof JAIL_BEDS)[number] | undefined;
      const earlyNight = this.host.livingWorld && this.settlement.status(now).minute < (prisonGuard ? 180 : 360);
      if (!p && npc.def.zone === "jail" && !chamberNpc && (npc.health < npc.maxHp * 0.7 || earlyNight) && (prisonGuard || npc.def.job === "criminal")) {
        const owner = prisonGuard ? "guard" : "prisoner";
        sleepBed = JAIL_BEDS.filter((b) => b.owner === owner).sort(
          (a, b) => Math.hypot(a.x - npc.x, a.z - npc.z) - Math.hypot(b.x - npc.x, b.z - npc.z),
        )[0];
        if (sleepBed && Math.hypot(sleepBed.x - npc.x, sleepBed.z - npc.z) <= 2.4) {
          npc.health = Math.min(npc.maxHp, Math.round((npc.health + 12 * dt) * 10) / 10);
          npc.pose = "sleeping";
        }
      }
      const shop = monster ? undefined : WORLD_SHOP_BY_ID.get(npc.def.id);
      const lodge = !monster && !p && economy && npc.def.zone === "village" && inOutlawWard(npc) ? this.wardLodging(npc, minute, boxes, dt) : undefined;
      const leaderId = monster ? undefined : this.wardFollowers.get(npc.def.id);
      const leader = !p && !lodge && leaderId ? this.wardPlayer(this.host.members.get(leaderId)) : undefined;
      const followAngle = (npc.def.x + npc.def.z) * 2.39996;
      const formation = leader ? { x: leader.x + Math.sin(followAngle) * 2.8, z: leader.z + Math.cos(followAngle) * 2.8 } : undefined;
      const follow = formation && inOutlawWard(formation) && civicLineOfSight(formation, formation, boxes) ? formation : leader;
      const cheering = !monster && !p && this.wardCheering.has(npc.def.id);
      if (follow) npc.activity = "Following the crew leader";
      const work = !monster && !p && !lodge && !follow && !cheering && this.host.livingWorld ? this.settlement.decide(npc.def, npc, npc.health, npc.maxHp, now) : null;
      const route = work?.onDuty ? economy?.outlawGoal(npc.def.id, now) : undefined;
      const tradeWork = !route && work?.onDuty ? economy?.work(npc.def, npc, now, this.settlement.level(npc.def.id), (project, stage) => physics.canBuild(project, stage)) : undefined;
      if (work) {
        npc.activity = route ? (inOutlawWard(npc) ? "Travelling through Blackglass" : "Venturing past the watch") : tradeWork?.activity ?? (shop?.outlaw ? "Serving at the stall" : work.activity);
        npc.carrying = tradeWork?.carrying;
        if (work.healing) npc.health = Math.min(npc.maxHp, npc.health + dt * (work.sleeping ? 8 : 5));
      }
      // free will: outlaw gangs keep their own routines, and shopkeepers stay at their counters unless they turn killer
      const canThink = this.host.livingWorld && npc.def.zone === "village" && !skeleton && !OUTLAW_BY_ID.has(npc.def.id) && (!WORLD_SHOP_BY_ID.has(npc.def.id) || this.will.criminal(npc.def.id));
      const perception = canThink && now >= this.will.mind(npc.def.id, npc.def.job).nextThinkAt ? this.perceive(npc, boxes, now) : undefined;
      const plan = canThink
        ? this.will.think(npc.def.id, npc.def.job, npc, npc.def, { guard, hpFraction: npc.health / npc.maxHp, ward: !!economy }, now, perception) : undefined;
      const urgent = plan?.intent === "flee" || plan?.intent === "outlaw" || plan?.intent === "assist";
      const freeGoal = !p && plan?.goal && (urgent || (work?.onDuty && !tradeWork)) ? plan.goal : undefined;
      if (freeGoal) { npc.activity = this.will.label(plan!); npc.pose = undefined; }
      else if (!p && mind?.role === "volunteer" && work?.onDuty) npc.activity = "Volunteer watch";
      // help is worth something: a friend at the side of the wounded gets them back on their feet
      const patient = plan?.intent === "assist" && !p && perception?.nearestAllyInNeed && !perception.nearestAllyInNeed.hostile ? this.residents.get(perception.nearestAllyInNeed.id) : undefined;
      if (patient && patient.health > 0 && !patient.enemy && planarDistance(npc, patient) < 3) patient.health = Math.min(patient.maxHp, patient.health + 6);
      const counter = shop ? shopAttendantPosition(shop) : undefined;
      const busy = !!p || urgent || !!lodge || !!follow || cheering || !!npc.pose;
      const met = !busy && work?.onDuty && this.host.livingWorld ? perception?.nearestNpc : undefined;
      if (met && !met.hostile && (met.dist < 2.8 || (met.dist < 5 && (met.id === VILLAGE_FOOL_ID || npc.def.id === VILLAGE_FOOL_ID)))) {
        const other = this.residents.get(met.id)!;
        if (this.canTalk(npc) && this.canTalk(other)) this.talk.meet(this.talker(npc), this.talker(other), minute, economy?.news() ?? [], now);
      }
      if (busy) this.talk.end(npc.def.id);
      const focus = busy ? undefined : this.talk.focus(npc.def.id, now), visitor = focus && this.host.members.get(focus.id);
      const partner = focus && (this.residents.get(focus.id) ?? (visitor && this.position(visitor)));
      const listening = focus && partner && (focus.chat || !tradeWork) ? partner : undefined;
      if (listening && focus?.chat) npc.activity = `Talking with ${(listening as Resident).def.name}`;
      // someone standing about steps out of a player's way
      const crowding = busy || shop || tradeWork ? undefined : players.find((at) => planarDistance(at, npc) < 0.8);
      const aside = crowding && Math.max(0.01, planarDistance(crowding, npc));
      const goal = aside ? { x: npc.x + ((npc.x - crowding.x) / aside) * 0.9, z: npc.z + ((npc.z - crowding.z) / aside) * 0.9 } : listening ? { x: npc.x, z: npc.z } : cheering ? npc : fleeing ? (threatDistance < 18 ? {
        x: npc.x + (awayLength > 0.01 ? awayX / awayLength : Math.sin(npc.facing)) * 8,
        z: npc.z + (awayLength > 0.01 ? awayZ / awayLength : Math.cos(npc.facing)) * 8,
      } : { x: npc.x, z: npc.z }) : p ?? lodge ?? follow ?? freeGoal ?? route ?? tradeWork?.goal ?? counter ?? (work && (work.onDuty ? this.idleSpot(npc, work.goal, boxes) : work.goal)) ?? (sleepBed ? { x: sleepBed.x, z: sleepBed.z } : patrol ? { x: npc.def.x + Math.sin(now / 5000 + npc.def.x) * 2.5, z: npc.def.z + Math.cos(now / 5000 + npc.def.z) * 2.5 } : { x: npc.def.x, z: npc.def.z });
      const distance = Math.hypot(goal.x - npc.x, goal.z - npc.z);
      const targetLos = !!p && civicLineOfSight(npc, p, boxes);
      const targetDist = p ? Math.hypot(p.x - npc.x, p.z - npc.z) : Infinity;
      const standOff = p && !fleeing ? (!targetLos ? 0.5 : (profile?.range ?? 2.4) * (profile?.projectileSpeed ? 0.7 : 0.75)) : follow ? 0.7 : 0.1;
      if (!npc.pose && distance > standOff) {
        let waypoint = goal;
        const wardTravel = !!(economy && !pitOpponent && npc.def.zone === "village" && inOutlawWard(npc) && (lodge || follow || defense || route || shop?.outlaw));
        if (wardTravel || (!p && !shop && npc.def.zone === "village" && npc.def.job === "farmer" && (tradeWork || work?.onDuty === undefined))) {
          const path = npc.path;
          if (path && path.obstacles === boxes && now < (path.until ?? 0) && planarDistance(path.goal, goal) <= (wardTravel ? 2 : 0) &&
            Math.hypot(npc.x - path.waypoint.x, npc.z - path.waypoint.z) > 0.15) {
            waypoint = path.waypoint;
          } else {
            waypoint = wardTravel ? residentWaypoint(npc, goal, boxes, wardPaths) : farmWaypoint(npc, goal, boxes);
            // no straight walk to the next gate, or no gate leads there: feel the way round
            if (!canWalk(npc, waypoint, boxes)) waypoint = this.steer(npc, overBridge(npc, waypoint), boxes, now);
            npc.path = { goal, waypoint, obstacles: boxes, until: now + 2000 };
          }
        } else waypoint = this.steer(npc, npc.def.zone === "village" ? overBridge(npc, goal) : goal, boxes, now);
        const stepDistance = Math.hypot(waypoint.x - npc.x, waypoint.z - npc.z);
        const yaw = Math.atan2(waypoint.x - npc.x, waypoint.z - npc.z);
        const starSpeedBonus =
          guard && enemy && !useResidentTarget
            ? civicState(enemy).stars >= 5
              ? 2.2
              : civicState(enemy).stars === 4
                ? 1.5
                : civicState(enemy).stars === 3
                  ? 0.8
                  : 0
            : 0;
        const chaseSpeed = monster ? monsterChaseSpeed(npc.def.race) : (prisonGuard ? 3.8 + Math.min(2.0, (npc.tier - 1) * 0.35) : 3.8) + starSpeedBonus;
        const nearby: { x: number; z: number }[] = [];
        for (const other of this.residents.values())
          if (other !== npc && other.health > 0 && other.def.zone === npc.def.zone && Math.abs(other.x - npc.x) < 2 && Math.abs(other.z - npc.z) < 2) nearby.push(other);
        if (npc.def.zone === "village") for (const at of players) if (Math.abs(at.x - npc.x) < 2 && Math.abs(at.z - npc.z) < 2) nearby.push(at);
        const pace = p || follow ? chaseSpeed : freeGoal && urgent ? 3.4
          : npc.gait * (freeGoal ? 1.9 : lodge || route ? 2.7 : tradeWork ? tradeWork.pace ?? 2.4 : aside ? 1.4 : distance > 6 ? 1.9 : 0.9);
        const waiting = !p && now - (npc.blockedAt ?? now) < 2000;
        let moved = false;
        // everyone gives way to the same side, so two walkers pass; with nowhere to give way they squeeze through
        for (const [offset, polite] of nearby.length ? CROWDED_STEPS : OPEN_STEPS) {
          const step = Math.min(stepDistance, dt * pace);
          const next = { x: npc.x + Math.sin(yaw + offset) * step, z: npc.z + Math.cos(yaw + offset) * step };
          if (Math.abs(next.x) >= MOVE.bounds || Math.abs(next.z) >= MOVE.bounds) continue;
          if (monster && inMonsterSanctuary(next)) {
            if (p) { npc.enemy = null; }
            break;
          }
          // the watch never walks into Blackglass, but one caught inside may walk out
          if (guard && economy && inOutlawWard(next) && !inOutlawWard(npc)) continue;
          if (!canWalk(npc, next, boxes)) continue;
          const crowded = crowds(npc, next, nearby);
          if (crowded && (polite || waiting)) { npc.blockedAt ??= now; continue; }
          if (!crowded) npc.blockedAt = undefined;
          moved = true;
          if (p) { npc.x = next.x; npc.z = next.z; npc.facing = yaw + offset; break; }
          const gone = stride(npc.facing, npc.speed, yaw + offset, pace, distance, dt), length = Math.min(step, gone.speed * dt);
          npc.speed = gone.speed; npc.facing = gone.facing;
          npc.x += Math.sin(yaw + offset) * length; npc.z += Math.cos(yaw + offset) * length;
          break;
        }
        if (!moved) npc.speed = 0;
      } else {
        npc.speed = 0;
        const look = listening ?? tradeWork?.face;
        const wanted = look ? Math.atan2(look.x - npc.x, look.z - npc.z) : counter && goal === counter ? counter.facing : undefined;
        if (wanted !== undefined) npc.facing = stride(npc.facing, 0, wanted, 0, 0, dt).facing;
      }
      if (!fleeing && profile && targetId && targetAlive && p && targetDist <= profile.range && Math.abs(p.y - ((npc.elevation ?? 0) + 1.1)) < 2.6 && targetLos)
        this.beginNpcAttack(npc, targetId, p, profile, now);
      if (plan?.intent === "train" && Math.hypot(npc.x - ARENA_ENTRY.x, npc.z - ARENA_ENTRY.z) < 3.5 &&
          this.arena.volunteer({ id: npc.def.id, name: npc.def.name, color: npc.def.color, xp: plan.arenaXp })) {
        npc.enemy = null; npc.attackState = null;
      }
    }
    if (hasJailedMember) {
      for (const lease of this.host.members.values()) {
        if (!lease.connected || !civicState(lease).jailed || lease.locationState !== "WORLD") continue;
        const p = this.position(lease);
        if (p && !this.prisonChamber.has(lease.userId)) {
          const unlocked = this.accessibleDoors(lease);
          if (!unlocked?.has("door-cell") && p.z < 54.7 && p.z > 50.5 && Math.abs(p.x) < 3.5) {
            this.jail.teleport(lease.userId, { x: p.x, y: p.y, z: 55.4 });
          } else if (!unlocked?.has("door-armory") && p.x < -44.3 && p.x > -48.5 && Math.abs(p.z - 12) < 3.5) {
            this.jail.teleport(lease.userId, { x: -43.6, y: p.y, z: p.z });
          } else if (!unlocked?.has("door-warden") && p.x > 44.3 && p.x < 48.5 && Math.abs(p.z - 12) < 3.5) {
            this.jail.teleport(lease.userId, { x: 43.6, y: p.y, z: p.z });
          } else if (!unlocked?.has("door-corridor") && p.z < -9.3 && p.z > -13.5 && Math.abs(p.x) < 3.5) {
            this.jail.teleport(lease.userId, { x: p.x, y: p.y, z: -8.6 });
          } else if (!unlocked?.has("door-exit") && p.z < -54.3 && p.z > -58.5 && Math.abs(p.x) < 3.5) {
            this.jail.teleport(lease.userId, { x: p.x, y: p.y, z: -53.6 });
          }
        }
        if (
          p &&
          this.prisonChamber.has(lease.userId) &&
          (p.x < JAIL_CHAMBER_BOUNDS.minX + 1 ||
            p.x > JAIL_CHAMBER_BOUNDS.maxX - 1 ||
            p.z < JAIL_CHAMBER_BOUNDS.minZ + 1 ||
            p.z > JAIL_CHAMBER_BOUNDS.maxZ - 1)
        ) {
          this.jail.teleport(lease.userId, JAIL_CHAMBER_SPAWN);
        }
        if (
          p &&
          !this.prisonChamber.has(lease.userId) &&
          !this.escaping.has(lease.userId) &&
          Math.hypot(p.x - JAIL_ESCAPE.x, p.z - JAIL_ESCAPE.z) < 2.2 &&
          this.accessibleDoors(lease).has("door-exit")
        ) {
          this.escaping.add(lease.userId);
          lease.mutationQueue = lease.mutationQueue.then(async () => {
            if (civicState(lease).jailed) await this.escape(lease, now);
          }).catch(() => {}).finally(() => { this.escaping.delete(lease.userId); });
        }
      }
    }
  }
  snapshot(lease: Lease, now = Date.now()): CivicSnapshot {
    this.syncGearVitals(lease);
    const state = civicState(lease), p = this.position(lease);
    const attackTargets = [...(this.attacks.get(lease.userId) ?? [])];
    const cancelMap = this.attackCancelDeadlines.get(lease.userId);
    const attackCancelUntil: Record<string, number> = {};
    if (cancelMap) {
      for (const id of attackTargets) {
        const deadline = cancelMap.get(id);
        if (deadline && deadline > now) attackCancelUntil[id] = deadline;
      }
    }
    const pending = this.findPendingFightFor(lease.userId);
    let pendingFight: CivicSnapshot["pendingFight"] = null;
    if (pending && pending.expiresAt > now) {
      const opponentId =
        pending.initiatorId === lease.userId
          ? pending.targetId
          : pending.initiatorId;
      const opponentName =
        this.host.members.get(opponentId)?.username ?? "Opponent";
      pendingFight = {
        initiatorId: pending.initiatorId,
        targetId: pending.targetId,
        opponentId,
        opponentName,
        expiresAt: pending.expiresAt,
      };
    }
    const jailAlert =
      state.jailed &&
      (this.prisonHostile.has(lease.userId) ||
        [...this.residents.values()].some(
          (n) => n.def.job === "jail_guard" && n.health > 0 && n.enemy === lease.userId,
        ));
    const chamberRemaining = [...this.residents.values()].filter(
      (n) => this.inChamberNpc(n) && n.health > 0,
    ).length;
    const currentZone = this.zone(lease);
    const arenaNearby = this.host.livingWorld && currentZone === "village" && p && Math.hypot(p.x - CHAMPIONS_ARENA.x, p.z - CHAMPIONS_ARENA.z) < 58;
    const economy = currentZone === "village" && p ? this.economy : null;
    const outlawWard = !!economy && !!p && inOutlawWard(p);
    const activeOpponent = this.pit.opponent(lease.userId);
    const invitation = outlawWard ? this.pit.pending(now) : null;
    const incoming = invitation?.opponent === lease.userId ? invitation : undefined;
    const pitOpponent = activeOpponent ?? incoming?.challenger;
    const rest = this.wardRest.get(lease.userId);
    return {
      outlawWard,
      blackglass: outlawWard ? {
        respected: state.blackglassRespect > 0,
        followers: [...this.wardFollowers].flatMap(([id, leader]) => leader === lease.userId ? [this.residents.get(id)!.def.name] : []),
        resting: rest ? BLACKGLASS_BED_BY_ID.get(rest.bedId)?.label : undefined,
        restingBedId: rest?.bedId,
        claimedGifts: [...WORLD_SHOP_BY_ID.keys(), ...OUTLAW_BY_ID.keys()].filter((id) => state.jobs[giftKey(id)] === giftDay(now)),
        pit: pitOpponent ? {
          opponentId: pitOpponent,
          opponentName: this.host.members.get(pitOpponent)?.username ?? this.residents.get(pitOpponent)?.def.name ?? "Challenger",
          status: activeOpponent ? "fighting" : "invited",
          expiresAt: incoming?.expiresAt,
        } : undefined,
      } : undefined,
      crops: economy && p ? economy.crops(p, now) : undefined,
      shops: economy && p ? economy.market(p) : undefined,
      construction: economy?.construction(),
      game: economy && p ? economy.animals(p) : undefined,
      settlement: this.host.livingWorld ? this.settlement.status(now) : undefined,
      arena: arenaNearby ? this.arena.snapshot(lease.userId) : undefined,
      effects: [...this.effects.values()].filter((e) => e.expiresAt > now).map(({ targetId, element, expiresAt }) => ({ targetId, element, expiresAt })),
      projectiles: this.projectiles.filter((p) => this.host.members.get(p.sourceId) && this.zone(this.host.members.get(p.sourceId)!) === this.zone(lease))
        .map(({ id, itemId, from, to, startedAt, impactAt }) => ({ id, itemId, from, to, startedAt, impactAt })),
      performances: this.performances.filter((cue) => cue.zone === this.zone(lease) && p && Math.hypot(cue.x - p.x, cue.z - p.z) < 34)
        .map(({ sourceId, itemId, x, y, z, at }) => ({ sourceId, itemId, x, y, z, at })),
      performanceReadyAt: this.performanceReadyAt.get(lease.userId),
      wardUntil: this.musicWards.get(lease.userId)?.until,
      legendaryChests: LEGENDARY_CHESTS.filter((c) => c.zone === this.zone(lease)).map((c) => ({ id: c.id, opened: !this.legendaryOpened.has(lease.inventory.scopeId) || this.legendaryOpened.get(lease.inventory.scopeId)!.has(c.id) })),
      zone: this.zone(lease), stars: state.stars, kills: state.kills, concealedUntil: state.concealedUntil,
      friends: state.friends, attackTargets, attackCancelUntil, pendingFight,
      unlockedJailDoors: state.jailed ? [...this.accessibleDoors(lease)] : [],
      lootedJailChests: state.lootedChests,
      tradeAvailableAt: state.jobs,
      jailAlert,
      inPrisonChamber: this.prisonChamber.has(lease.userId),
      prisonFeared: state.prisonFeared,
      chamberRemaining,
      hold: this.holds.get(lease.userId) ?? null,
      friendshipOffers: [...this.holds].filter(([id, h]) => {
        const other = this.host.members.get(id), pos = other ? this.position(other) : null;
        return h.action === "friend" && other && pos && p && this.zone(other) === this.zone(lease) && Math.hypot(p.x - pos.x, p.z - pos.z) < 35;
      }).map(([userId, h]) => ({ userId, targetId: h.targetId, startedAt: h.startedAt })),
      npcs: [...[...this.residents.values()].filter((n) => n.def.zone === currentZone && (!p || Math.hypot(n.x - p.x, n.z - p.z) < (currentZone === "monster_valley" ? 120 : 70))).map((n) => {
        const isSleeping =
          !n.respawnAt &&
          !n.enemy &&
          n.def.zone === "jail" &&
          n.health < n.maxHp * 0.7 &&
          JAIL_BEDS.some(
            (b) =>
              b.owner === (n.def.job === "jail_guard" ? "guard" : "prisoner") &&
              Math.hypot(b.x - n.x, b.z - n.z) <= 2.4,
          );
        const playerLevel = lease.progression?.level ?? 1;
        const npcLevel = n.def.id.startsWith("jail-guard-exit-")
          ? playerLevel + 3 + (n.tier - 1)
          : n.def.job === "jail_guard"
            ? n.tier
            : this.host.livingWorld && n.def.zone === "village" && !isCastleGuardian(n.def.id) ? this.residentLevel(n) : undefined;
        const mind = this.will.peek(n.def.id), saying = this.will.saying(n.def.id, now);
        return {
          ...n.def,
          hp: n.maxHp,
          name: n.def.job === "jail_guard" && n.tier > 1 ? `${n.def.name} (Tier ${n.tier})` : n.def.name,
          tier: n.tier,
          level: npcLevel, pose: n.pose, elevation: n.elevation,
          sleepingBedId: n.pose === "sleeping" ? n.wardBed : undefined,
          blackglassCheering: this.wardCheering.has(n.def.id) && !n.enemy || undefined,
          wardAlly: this.wardFollowers.get(n.def.id) === lease.userId || undefined,
          attack: n.attackState,
          fightingPlayer: n.enemy === lease.userId && this.fightsBack(n, now),
          x: n.x, z: n.z, health: Math.round(n.health), respawnAt: n.respawnAt, facing: n.facing,
          activity: n.respawnAt
            ? `Returns in ${Math.ceil((n.respawnAt - now) / 1000)}s`
          : n.attackState?.outcome === "pending"
            ? `${n.def.job === "magician" || n.def.race === "dragon" || n.def.race === "elf" ? "Casting" : "Using"} ${this.profileOf(n, now)?.name ?? "skill"}`
            : (n.enemy
              ? (this.fightsBack(n, now) ? "Fighting back" : "Fleeing")
              : isSleeping || n.pose === "sleeping"
                ? "Sleeping"
                : n.def.job === "jail_guard" && n.tier > 1
                  ? `Tier ${n.tier} · ${n.tier} Weapons`
                  : n.activity ?? n.def.title.split(" · ")[1]),
          saying, carrying: n.carrying,
          friend: this.npcFriends.get(lease.userId)?.has(n.def.id) ?? false,
          attackAgreed: this.attacks.get(lease.userId)?.has(n.def.id) ?? false,
          combatant: (!npcFightsBack(n.def.job) && mind?.combatant) || undefined,
          criminal: mind?.criminal || undefined,
        };
      }).filter((n) => !this.arena.hasGuest(n.id)), ...(this.host.livingWorld && currentZone === "village" && p ? this.arena.npcs(lease.userId, now).filter((n) => Math.hypot(n.x - p.x, n.z - p.z) < 70).map((n) => {
        const mind = this.will.peek(n.id), saying = this.will.saying(n.id, now);
        return mind ? { ...n, saying, combatant: mind.combatant || undefined, criminal: mind.criminal || undefined } : n;
      }) : [])],
    };
  }
  close() { this.jail.close(); this.monsterValley.close(); }
}
