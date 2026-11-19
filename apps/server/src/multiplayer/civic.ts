import {
  ATTACK_CANCEL_WINDOW_MS,
  CIVIC_HOLD_MS, CIVIC_RANGE, CIVIC_STRIKE_COOLDOWN_MS, ITEM_DEFINITIONS,
  JOB_COOLDOWN_MS, JAIL_BEDS, JAIL_BOXES, JAIL_CELL_MAX_Z, JAIL_CHAMBER_BOUNDS, JAIL_CHAMBER_SPAWN, JAIL_CHESTS, JAIL_DOORS, JAIL_ESCAPE,
  JAIL_SPAWN, MAP_COLLIDERS, MOVE, NPC_RESPAWN_MS, NPC_ROSTER, SPAWN, WANTED_CONCEAL_MS,
  applyPenaltyToStats, bountyRewardForStars, civicLineOfSight, freshCivicSave, isCastleGuardian, npcFightsBack, PRISON_KEY_IDS, wantedStarsForKills,
  npcCombatProfile, npcAttackProgress, segmentDistance, NPC_TRADE_COOLDOWN_MS, prisonTradeOfferForNpc,
  withinMeleeArc, shieldImpact,
  isPotion, isShield, itemEffect, effectiveItemStats, LEGENDARY_CHESTS, LEGENDARY_LOOT,
  loadoutVitalLimits,
  type ItemId, type Element,
  type CivicCommand, type CivicSnapshot, type NpcDefinition, type NpcAttackState, type NpcCombatProfile,
} from "@clash/shared";
import type { Lease, MultiplayerService } from "./service.js";
import { HttpError } from "../http-error.js";
import { randomUUID } from "node:crypto";
import { WorldPhysics } from "./physics.js";

export const civicState = (lease: Lease) => lease.civic ??= freshCivicSave();
const isInsideCastle = (p: { x: number; z: number }) =>
  Math.abs(p.x) < 23.5 && p.z > -71.5 && p.z < -52;
interface Hold { action: "attack" | "friend" | "trade"; targetId: string; startedAt: number; pulseAt: number }
interface Resident {
  def: NpcDefinition;
  x: number;
  z: number;
  facing: number;
  health: number;
  maxHp: number;
  tier: number;
  attack: number;
  respawnAt: number | null;
  lastStrike: number;
  attackState: NpcAttackState | null;
  lastAttackStep: number;
  enemy: string | null;
}
interface Host {
  members: Map<string, Lease>;
  physics: () => WorldPhysics;
  eligible: (lease: Lease) => boolean;
  challenge: (lease: Lease, targetId: string) => Promise<unknown>;
  onPlayerDeathDrop?: (
    lease: Lease,
    x: number,
    y: number,
    z: number,
    zone: "village" | "jail",
  ) => Promise<void>;
}
export class CivicController {
  readonly jail = new WorldPhysics(true);
  readonly residents = new Map<string, Resident>(
    NPC_ROSTER.map((def) => [
      def.id,
      {
        def,
        x: def.x,
        z: def.z,
        facing: 0,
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
  private lastSleep = new Map<string, number>();
  private trades = new Map<string, { targetId: string; until: number }>();
  private lastStrikes = new Map<string, number>();
  private npcFriends = new Map<string, Set<string>>();
  private lastTick = 0;
  private effects = new Map<string, { sourceId: string; targetId: string; element: Element; damage: number; nextAt: number; expiresAt: number; busy: boolean }>();
  private potions: { id: string; sourceId: string; targetId: string; itemId: ItemId; damage: number; from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; startedAt: number; impactAt: number }[] = [];
  private legendaryOpened = new Map<string, Set<string>>();
  private legendaryRefreshAt = 0;
  constructor(readonly host: Host, readonly service: MultiplayerService) {}
  physics(userId: string) { return this.host.members.get(userId)?.civic?.jailed ? this.jail : this.host.physics(); }
  zone(lease: Lease) { return civicState(lease).jailed ? "jail" as const : "village" as const; }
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
    if (actor) { actor.motion.maxStamina = limits.maxStamina; actor.motion.stamina = Math.min(actor.motion.stamina, limits.maxStamina); }
  }
  private position(lease: Lease) { return this.physics(lease.userId).actors.get(lease.userId)?.motion; }
  private boxes(lease: Lease) {
    if (!civicState(lease).jailed) return MAP_COLLIDERS;
    const unlocked = this.accessibleDoors(lease);
    return [...JAIL_BOXES, ...JAIL_DOORS.filter((d) => !unlocked.has(d.id)).map((d) => ({
      position: [d.x, 2.5, d.z] as [number, number, number], size: [d.w, 5, d.d] as [number, number, number],
    }))];
  }
  private target(lease: Lease, id: string, range = CIVIC_RANGE) {
    const self = this.position(lease);
    const npc = this.residents.get(id);
    const peer = this.host.members.get(id);
    const position = npc ?? (peer ? this.position(peer) : null);
    if (!self || !position || id === lease.userId ||
      (npc ? npc.health <= 0 || npc.def.zone !== this.zone(lease) : !peer || !peer.connected || peer.revoked || peer.locationState !== "WORLD" || !this.host.eligible(peer) || this.zone(peer) !== this.zone(lease)) ||
      Math.hypot(self.x - position.x, self.z - position.z) > range ||
      (!npc && Math.abs(self.y - (position as { y: number }).y) > 2) ||
      !civicLineOfSight(self, position, this.boxes(lease)))
      throw new HttpError(409, "OUT_OF_RANGE", "Move close to this character with a clear path.");
    return { npc, peer, position };
  }
  private clearRelations(id: string) {
    this.holds.delete(id); this.attacks.delete(id); this.trades.delete(id);
    for (const [owner, targets] of this.attacks) { targets.delete(id); if (!targets.size) this.attacks.delete(owner); }
    for (const [owner, hold] of this.holds) if (hold.targetId === id) this.holds.delete(owner);
    for (const npc of this.residents.values()) {
      if (npc.enemy === id) npc.enemy = null;
      if (npc.def.id === id || npc.attackState?.targetId === id) npc.attackState = null;
    }
  }
  private clearEffects(id: string) {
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
    const position = npc ?? (peer ? this.position(peer) : undefined);
    if (!source.connected || source.revoked || source.locationState !== "WORLD" || !position || civicState(source).friends.includes(targetId) || this.npcFriends.get(source.userId)?.has(targetId) ||
      (npc ? npc.health <= 0 || npc.def.zone !== this.zone(source) : !peer || !peer.connected || peer.revoked || peer.locationState !== "WORLD" || peer.vitals.hp <= 0 || this.zone(peer) !== this.zone(source))) return null;
    return { npc, peer, position };
  }
  private tickElements(now: number) {
    for (const potion of this.potions.filter((p) => p.impactAt <= now)) {
      const source = this.host.members.get(potion.sourceId);
      if (!source) continue;
      source.mutationQueue = source.mutationQueue.then(async () => {
        const target = this.effectTarget(source, potion.targetId);
        if (!target || Math.hypot(target.position.x - potion.to.x, target.position.z - potion.to.z) > 0.9 || !civicLineOfSight(potion.from, potion.to, this.boxes(source))) return;
        const survivingHit = await this.applyStrikeDamage(source, potion.targetId, target, potion.damage, now);
        if (survivingHit) this.addEffect(source, potion.targetId, potion.itemId, 1, now);
      }).catch(() => { source.client?.send("civic.notice", "Could not apply the flask impact."); });
    }
    this.potions = this.potions.filter((p) => p.impactAt > now);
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
        await this.applyStrikeDamage(source, effect.targetId, target, effect.damage, now, true);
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
    this.clearRelations(id);
    this.jail.remove(id);
    this.lastStrikes.delete(id);
    this.npcFriends.delete(id);
    this.prisonHostile.delete(id);
    this.prisonChamber.delete(id);
  }
  restore(lease: Lease) {
    if (!civicState(lease).jailed) return;
    this.unlockedJailDoors.set(lease.userId, new Set(civicState(lease).unlockedDoors));
    this.host.physics().remove(lease.userId);
    this.jail.remove(lease.userId);
    this.jail.add(lease.userId, JAIL_SPAWN, lease.vitals.stamina);
    this.syncDoorAccess();
  }
  private async persist(lease: Lease) {
    const p = this.position(lease);
    if (lease.mode === "public" && p) await this.service.savePosition(lease, p, lease.vitals);
    else await this.service.saveCivic(lease);
  }
  async command(lease: Lease, command: CivicCommand, now = Date.now()) {
    if (!lease.connected || lease.revoked || lease.locationState !== "WORLD" || !this.host.eligible(lease) || lease.vitals.hp <= 0)
      throw new HttpError(409, "CIVIC_UNAVAILABLE", "Return to the world before interacting.");
    const { action, targetId, phase } = command;
    if (phase === "cancel") { this.holds.delete(lease.userId); return; }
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
    const target = this.target(lease, targetId, action === "throw_potion" ? 8 : CIVIC_RANGE);
    if (action === "strike" || action === "throw_potion") { await this.strike(lease, targetId, target, now, action === "throw_potion" ? "offhand" : command.hand, action === "throw_potion" ? command.requestId : undefined); return; }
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
        state.stars = Math.max(0, state.stars - 1); state.jobs[targetId] = now + NPC_TRADE_COOLDOWN_MS;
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
      if (inAttackMode && !isFriend)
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
  private async strike(lease: Lease, targetId: string, target: ReturnType<CivicController["target"]>, now: number, hand: "weapon" | "offhand" = "weapon", potionRequestId?: string) {
    const pending = this.findPendingFightFor(lease.userId, targetId);
    if (pending && now < pending.expiresAt) {
      // Hitting during the 10s fight countdown cancels the fight
      this.cancelPendingFight(pending.id, "Fight canceled by hit during countdown.");
      return;
    }
    const state = civicState(lease);
    if (
      state.friends.includes(targetId) ||
      this.npcFriends.get(lease.userId)?.has(targetId)
    )
      throw new HttpError(409, "ATTACK_NOT_AGREED", "Hold F to break peace before attacking a friend.");
    const selfWanted = state.stars > 0;
    const peerWanted = Boolean(target.peer && civicState(target.peer).stars >= 2);
    // castle guardians attack intruders on sight, so they can always be fought back
    const freeWantedCombat = selfWanted || peerWanted || state.jailed || isCastleGuardian(targetId);
    if (!freeWantedCombat && !this.attacks.get(lease.userId)?.has(targetId))
      throw new HttpError(409, "ATTACK_NOT_AGREED", "Hold F to agree to attack this individual first.");
    if (now - (this.lastStrikes.get(lease.userId) ?? 0) < (potionRequestId ? 1500 : CIVIC_STRIKE_COOLDOWN_MS)) return;
    this.lastStrikes.set(lease.userId, now);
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
    const held = lease.inventory.publicEquipment[hand];
    const definition = held ? ITEM_DEFINITIONS[held] : null;
    const throwing = !!potionRequestId && isPotion(held);
    if (potionRequestId && !throwing) return;
    const weaponDef = definition && definition.category === "weapon" ? definition : null;
    const stack = (weaponDef || throwing) ? lease.inventory.items.find((i) => i.id === lease.inventory.equipment[hand]) : undefined;
    const actor = this.physics(lease.userId).actors.get(lease.userId);
    if (actor?.combatYaw !== undefined && !withinMeleeArc(actor.motion, target.position, actor.combatYaw, throwing ? 8 : CIVIC_RANGE)) return;
    if (actor) actor.guardingUntil = 0;
    if (throwing && held && stack && actor) {
      const result = await this.service.inventory.spendThrownPotion(lease.userId, lease.inventory.scope, lease.inventory.scopeId, stack.id, potionRequestId!, lease.inventory.revision);
      lease.inventory = result.snapshot;
      if (result.replayed) return;
      const from = { x: actor.motion.x, y: actor.motion.y + 0.4, z: actor.motion.z };
      const to = { x: target.position.x, y: "y" in target.position ? target.position.y : 1.1, z: target.position.z };
      this.potions.push({ id: potionRequestId!, sourceId: lease.userId, targetId, itemId: held, damage: held === "lightning_potion" ? 16 : definition?.element ? 14 : 12, from, to, startedAt: now, impactAt: now + Math.max(250, Math.hypot(to.x - from.x, to.z - from.z) / 12 * 1000) });
      return;
    }
    const effectiveStats = applyPenaltyToStats(
      { ...lease.inventory.stats, attack: 10 + (weaponDef ? effectiveItemStats(weaponDef, stack?.upgradeLevel ?? 1).attack : 0) },
      lease.penaltyUntil,
      now,
    );
    const damage = Math.max(8, effectiveStats.attack);
    const survivingHit = await this.applyStrikeDamage(lease, targetId, target, damage, now);
    if (held && survivingHit) this.addEffect(lease, targetId, held, stack?.upgradeLevel ?? 1, now);
  }
  private async applyStrikeDamage(lease: Lease, targetId: string, target: ReturnType<CivicController["target"]>, damage: number, now: number, periodic = false) {
    const state = civicState(lease), actor = this.physics(lease.userId).actors.get(lease.userId);
    let defeated = false;
    if (target.npc) {
      const npc = target.npc;
      npc.health = Math.max(0, npc.health - damage); npc.enemy = lease.userId;
      if (npc.health > 0 && actor && !periodic) {
        const dx = npc.x - actor.motion.x, dz = npc.z - actor.motion.z, length = Math.hypot(dx, dz) || 1;
        const next = { x: npc.x + dx / length * 0.18, z: npc.z + dz / length * 0.18 };
        if (civicLineOfSight(npc, next, this.boxes(lease))) { npc.x = next.x; npc.z = next.z; }
      }
      if (!npc.health) {
        defeated = true;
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
          if (!state.jailed && !isCastleGuardian(npc.def.id)) {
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
      const dealt = periodic ? damage : this.incomingDamage(peer, this.position(lease)!, Math.max(0, damage - peer.inventory.stats.defense), lease.userId, now);
      if (dealt <= 0) return false;
      peer.vitals.hp = Math.max(0, peer.vitals.hp - dealt);
      if (!peer.vitals.hp) {
        defeated = true;
        this.clearEffects(peer.userId);
        const deathPos = this.position(peer);
        const deathZone = this.zone(peer);
        if (deathPos && this.host.onPlayerDeathDrop) {
          await this.host.onPlayerDeathDrop(peer, deathPos.x, deathPos.y, deathPos.z, deathZone);
        }
        if (state.jailed) {
          await this.handlePrisonDeath(peer);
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
    this.jail.remove(lease.userId); state.jailed = false;
    lease.inventory = await this.service.inventory.removeItems(lease.userId, lease.inventory.scope, lease.inventory.scopeId, PRISON_KEY_IDS);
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
    const from = { x: npc.x, y: 1.5, z: npc.z }, to = { x: target.x, y: target.y ?? 1.1, z: target.z };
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
  private incomingDamage(victim: Lease, source: { x: number; z: number }, damage: number, attackerId?: string, now = Date.now()) {
    const actor = this.physics(victim.userId).actors.get(victim.userId);
    if (!actor) return damage;
    if (actor.motion.tick < actor.motion.dodgeUntil) return 0;
    const shield = victim.inventory.publicEquipment.offhand;
    const guarding = isShield(shield) && (actor.guardingUntil ?? 0) > Date.now();
    const dx = source.x - actor.motion.x, dz = source.z - actor.motion.z;
    const yaw = actor.combatYaw ?? actor.motion.facing;
    const frontal = guarding
      ? dx * Math.sin(yaw) + dz * Math.cos(yaw) >= -Math.hypot(dx, dz) * 0.45
      : dx * Math.sin(yaw) + dz * Math.cos(yaw) >= Math.hypot(dx, dz) * 0.3;
    const result = shieldImpact(damage, actor.motion.stamina, frontal, guarding);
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
    return result.damage;
  }
  private hurtByNpc(npc: Resident, victim: Lease, damage: number, now: number) {
    victim.vitals.hp = Math.max(0, victim.vitals.hp - this.incomingDamage(victim, npc, Math.max(0, damage - victim.inventory.stats.defense), npc.def.id, now));
    if (victim.vitals.hp > 0) return;
    victim.mutationQueue = victim.mutationQueue.then(async () => {
      const deathPos = this.position(victim);
      const deathZone = this.zone(victim);
      if (deathPos && this.host.onPlayerDeathDrop) {
        await this.host.onPlayerDeathDrop(victim, deathPos.x, deathPos.y, deathPos.z, deathZone);
      }
      if (civicState(victim).jailed) await this.handlePrisonDeath(victim);
      else if (npc.def.job === "warrior" || npc.def.job === "magician") await this.arrest(victim);
      else {
        victim.vitals.hp = victim.vitals.maxHp;
        this.host.physics().teleport(victim.userId, { x: 0, y: 1.1, z: 12 });
        victim.inputs = []; this.clearRelations(victim.userId); await this.persist(victim);
      }
    }).catch(() => { victim.client?.send("civic.notice", "Could not save the defeat. Your next checkpoint will retry."); });
  }
  private advanceNpcAttack(npc: Resident, now: number) {
    const attack = npc.attackState;
    if (!attack || attack.outcome !== "pending") return;
    const profile = npcCombatProfile({ ...npc.def, tier: npc.tier });
    const peer = this.host.members.get(attack.targetId), resident = this.residents.get(attack.targetId);
    const position = peer ? this.position(peer) : resident ? { x: resident.x, y: 1.1, z: resident.z } : null;
    const valid = profile && npc.health > 0 && position && (peer
      ? peer.connected && !peer.revoked && peer.locationState === "WORLD" && this.host.eligible(peer) && peer.vitals.hp > 0 && this.zone(peer) === npc.def.zone && !this.npcFriends.get(peer.userId)?.has(npc.def.id) && !(npc.def.job === "jail_guard" && peer.inventory.publicEquipment.chest === "guard_uniform")
      : resident && resident.health > 0 && resident.def.zone === npc.def.zone);
    if (!valid) { attack.outcome = "miss"; attack.finishedAt = now; return; }
    if (now < attack.releasedAt) return;
    const boxes = peer ? this.boxes(peer) : npc.def.zone === "jail" ? JAIL_BOXES : MAP_COLLIDERS;
    let hit = false, blocked = false;
    if (profile.projectileSpeed) {
      const t = npcAttackProgress(attack, now).flight, previous = npcAttackProgress(attack, npc.lastAttackStep).flight;
      const at = (fraction: number) => ({ x: attack.from.x + (attack.to.x - attack.from.x) * fraction, y: attack.from.y + (attack.to.y - attack.from.y) * fraction, z: attack.from.z + (attack.to.z - attack.from.z) * fraction });
      const from = at(previous), to = at(t);
      blocked = !civicLineOfSight(from, to, boxes);
      hit = !blocked && segmentDistance(position, from, to) <= 0.65 && civicLineOfSight(from, position, boxes);
      npc.lastAttackStep = now;
      if (!hit && !blocked && now < attack.impactAt) return;
    } else {
      const yaw = Math.atan2(position.x - npc.x, position.z - npc.z);
      hit = Math.hypot(position.x - npc.x, position.z - npc.z) <= profile.range && Math.abs(position.y - 1.1) < 2 && Math.cos(yaw - npc.facing) >= 0.3 && civicLineOfSight(npc, position, boxes);
    }
    attack.outcome = hit ? "hit" : "miss"; attack.finishedAt = now;
    if (!hit) return;
    attack.to = { x: position.x, y: position.y, z: position.z };
    const base = npc.def.job === "criminal" ? 9 : 18;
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
    const damage = npc.attack + profile.damage - base + starDamageBonus;
    if (peer) this.hurtByNpc(npc, peer, damage, now);
    else if (resident) {
      resident.health = Math.max(0, resident.health - damage);
      if (!resident.health) { resident.respawnAt = now + NPC_RESPAWN_MS; this.clearRelations(resident.def.id); }
    }
  }
  tick(now = Date.now()) {
    for (const lease of this.host.members.values()) this.syncGearVitals(lease);
    this.tickElements(now);
    if (now >= this.legendaryRefreshAt) {
      this.legendaryRefreshAt = now + 1000;
      for (const scopeId of new Set([...this.host.members.values()].map((l) => l.inventory.scopeId))) void this.loadLegendary(scopeId).catch(() => {});
    }
    this.syncDoorAccess();
    const dt = this.lastTick ? Math.min(0.1, (now - this.lastTick) / 1000) : 0;
    this.lastTick = now;
    let hasJailedMember = false;
    for (const m of this.host.members.values()) {
      if (m.connected && m.civic?.jailed) {
        hasJailedMember = true;
        break;
      }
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
    for (const npc of this.residents.values()) {
      if (npc.def.zone === "jail" && !hasJailedMember) continue;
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
        if (now >= npc.respawnAt) { npc.health = npc.maxHp; npc.respawnAt = null; npc.x = npc.def.x; npc.z = npc.def.z; }
        continue;
      }
      const skeleton = isCastleGuardian(npc.def.id);
      const guard = (npc.def.job === "warrior" || npc.def.job === "magician") && !skeleton;
      const prisonGuard = npc.def.job === "jail_guard";
      const chamberNpc = this.inChamberNpc(npc);
      const profile = npcCombatProfile({ ...npc.def, tier: npc.tier });
      this.advanceNpcAttack(npc, now);
      if (npc.attackState?.outcome === "pending") continue;
      if (guard && profile && now - npc.lastStrike >= profile.cooldownMs) {
        const threat = [...this.residents.values()].find((other) => {
          const victim = other.enemy ? this.host.members.get(other.enemy) : undefined;
          return other !== npc && other.def.zone === npc.def.zone && other.health > 0 && npcFightsBack(other.def.job) && other.def.job !== "warrior" && other.def.job !== "magician" && victim && victim.connected && victim.locationState === "WORLD" && !civicState(victim).jailed && civicState(victim).stars === 0 && Math.hypot(other.x - npc.x, other.z - npc.z) <= profile.range && civicLineOfSight(npc, other, MAP_COLLIDERS);
        });
        if (threat) {
          this.beginNpcAttack(npc, threat.def.id, threat, profile, now);
          continue;
        }
      }
      let enemy = npc.enemy ? this.host.members.get(npc.enemy) : undefined;
      if (guard) enemy = [...this.host.members.values()].find((l) => {
        const p = this.position(l), state = civicState(l);
        const aggroRange = state.stars >= 5 ? 48 : state.stars === 4 ? 38 : state.stars === 3 ? 30 : 22;
        return l.connected && l.locationState === "WORLD" && !state.jailed && state.stars > 0 && state.concealedUntil <= now && p && Math.hypot(p.x - npc.x, p.z - npc.z) < aggroRange;
      }) ?? enemy;
      if (skeleton && npc.def.zone === "village") enemy = [...this.host.members.values()].find((l) => {
        const p = this.position(l);
        return l.connected && l.locationState === "WORLD" && !civicState(l).jailed && l.vitals.hp > 0 && p && !this.npcFriends.get(l.userId)?.has(npc.def.id) && (isInsideCastle(p) || (Math.hypot(p.x - npc.x, p.z - npc.z) < 24 && civicLineOfSight(npc, p, MAP_COLLIDERS)));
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
      if (enemy && (!enemy.connected || enemy.locationState !== "WORLD" || this.zone(enemy) !== npc.def.zone || (!chamberNpc && this.npcFriends.get(enemy.userId)?.has(npc.def.id)))) enemy = undefined;
      const boxes = npc.def.zone === "jail" ? JAIL_BOXES : MAP_COLLIDERS;
      let residentTarget: Resident | undefined;
      if (skeleton) {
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
          if (!isCastleGuardian(other.def.id) || other.def.zone !== npc.def.zone || other.health <= 0 || isInsideCastle(other)) continue;
          const d = Math.hypot(other.x - npc.x, other.z - npc.z);
          if (d < bestDist) {
            bestDist = d;
            residentTarget = other;
          }
        }
      }
      const playerPos = enemy ? this.position(enemy) : undefined;
      const useResidentTarget = !!residentTarget && (!playerPos || (skeleton && Math.hypot(residentTarget.x - npc.x, residentTarget.z - npc.z) < Math.hypot(playerPos.x - npc.x, playerPos.z - npc.z)));
      const p = useResidentTarget ? { x: residentTarget!.x, y: 1.1, z: residentTarget!.z } : playerPos;
      const targetId = useResidentTarget ? residentTarget!.def.id : enemy?.userId;
      const targetAlive = useResidentTarget ? residentTarget!.health > 0 : (enemy?.vitals.hp ?? 0) > 0;
      const patrol = guard || prisonGuard || npc.def.job === "criminal";
      const fleeing = !!p && !npcFightsBack(npc.def.job);
      if (p && !fleeing) npc.facing = Math.atan2(p.x - npc.x, p.z - npc.z);
      const threatDistance = p ? Math.hypot(npc.x - p.x, npc.z - p.z) : 0;
      if (fleeing && threatDistance >= 12) npc.enemy = null;
      const awayX = p ? npc.x - p.x : 0, awayZ = p ? npc.z - p.z : 0;
      const awayLength = Math.hypot(awayX, awayZ);
      // Injured guards/prisoners walk to their own faction's beds (guards -> Guard Barracks, prisoners -> Cell Blocks) to sleep & heal
      let sleepBed: (typeof JAIL_BEDS)[number] | undefined;
      if (!p && npc.def.zone === "jail" && !chamberNpc && npc.health < npc.maxHp * 0.7 && (prisonGuard || npc.def.job === "criminal")) {
        const owner = prisonGuard ? "guard" : "prisoner";
        sleepBed = JAIL_BEDS.filter((b) => b.owner === owner).sort(
          (a, b) => Math.hypot(a.x - npc.x, a.z - npc.z) - Math.hypot(b.x - npc.x, b.z - npc.z),
        )[0];
        if (sleepBed && Math.hypot(sleepBed.x - npc.x, sleepBed.z - npc.z) <= 2.4) {
          npc.health = Math.min(npc.maxHp, Math.round((npc.health + 12 * dt) * 10) / 10);
        }
      }
      const goal = fleeing ? (threatDistance < 12 ? {
        x: npc.x + (awayLength > 0.01 ? awayX / awayLength : Math.sin(npc.facing)) * 6,
        z: npc.z + (awayLength > 0.01 ? awayZ / awayLength : Math.cos(npc.facing)) * 6,
      } : { x: npc.x, z: npc.z }) : p ?? (sleepBed ? { x: sleepBed.x, z: sleepBed.z } : patrol ? { x: npc.def.x + Math.sin(now / 5000 + npc.def.x) * 2.5, z: npc.def.z + Math.cos(now / 5000 + npc.def.z) * 2.5 } : { x: npc.def.x, z: npc.def.z });
      const distance = Math.hypot(goal.x - npc.x, goal.z - npc.z);
      if (distance > (p && !fleeing ? (profile?.range ?? 2.4) * (profile?.projectileSpeed ? 0.7 : 0.75) : 0.1)) {
        const yaw = Math.atan2(goal.x - npc.x, goal.z - npc.z);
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
        const chaseSpeed = (prisonGuard ? 3.8 + Math.min(2.0, (npc.tier - 1) * 0.35) : 3.8) + starSpeedBonus;
        for (const offset of [0, 0.7, -0.7, 1.4, -1.4]) {
          const step = Math.min(distance, dt * (p ? chaseSpeed : 0.85));
          const next = { x: npc.x + Math.sin(yaw + offset) * step, z: npc.z + Math.cos(yaw + offset) * step };
          if (Math.abs(next.x) >= MOVE.bounds || Math.abs(next.z) >= MOVE.bounds) continue;
          if (!civicLineOfSight(npc, next, boxes)) continue;
          npc.x = next.x; npc.z = next.z; npc.facing = yaw + offset; break;
        }
      }
      if (profile && targetId && targetAlive && p && distance <= profile.range && Math.abs(p.y - 1.1) < 2 && civicLineOfSight(npc, p, boxes))
        this.beginNpcAttack(npc, targetId, p, profile, now);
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
          Math.hypot(p.x - JAIL_ESCAPE.x, p.z - JAIL_ESCAPE.z) < 2.2 &&
          this.accessibleDoors(lease).has("door-exit")
        ) {
          lease.mutationQueue = lease.mutationQueue.then(async () => { if (civicState(lease).jailed) await this.escape(lease, now); }).catch(() => {});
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
    return {
      effects: [...this.effects.values()].filter((e) => e.expiresAt > now).map(({ targetId, element, expiresAt }) => ({ targetId, element, expiresAt })),
      projectiles: this.potions.filter((p) => this.host.members.get(p.sourceId) && this.zone(this.host.members.get(p.sourceId)!) === this.zone(lease)),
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
      npcs: [...this.residents.values()].filter((n) => n.def.zone === this.zone(lease) && (!p || Math.hypot(n.x - p.x, n.z - p.z) < 70)).map((n) => {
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
            : undefined;
        return {
          ...n.def,
          hp: n.maxHp,
          name: n.def.job === "jail_guard" && n.tier > 1 ? `${n.def.name} (Tier ${n.tier})` : n.def.name,
          tier: n.tier,
          level: npcLevel,
        attack: n.attackState,
          fightingPlayer: n.enemy === lease.userId,
          x: n.x, z: n.z, health: Math.round(n.health), respawnAt: n.respawnAt, facing: n.facing,
          activity: n.respawnAt
            ? `Returns in ${Math.ceil((n.respawnAt - now) / 1000)}s`
          : n.attackState?.outcome === "pending"
            ? `${n.def.job === "magician" ? "Casting" : "Using"} ${npcCombatProfile({ ...n.def, tier: n.tier })?.name ?? "skill"}`
            : n.enemy
              ? (npcFightsBack(n.def.job) ? "Fighting back" : "Fleeing")
              : isSleeping
                ? "Sleeping"
                : n.def.job === "jail_guard" && n.tier > 1
                  ? `Tier ${n.tier} · ${n.tier} Weapons`
                  : n.def.title.split(" · ")[1],
          friend: this.npcFriends.get(lease.userId)?.has(n.def.id) ?? false,
          attackAgreed: this.attacks.get(lease.userId)?.has(n.def.id) ?? false,
        };
      }),
    };
  }
  close() { this.jail.close(); }
}
