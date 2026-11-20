import {
  ARENA_ENTRY, ARENA_KNOCKDOWN_HP, ARENA_RING_RADIUS, ARENA_SPECTATORS, ARENA_STEWARD_ID,
  CHAMPIONS_ARENA, CIVIC_STRIKE_COOLDOWN_MS, MAX_HP, MAX_STAMINA, NPC_ROSTER, SPARRING_STATS, SPAR_RANGE,
  applyPenaltyToStats, nearArenaSteward, withinMeleeArc, type ArenaActivity, type ChampionsArenaState, type NpcState,
  DISTRICTS, HUB_HALF, civicLineOfSight, seededRandom,
} from "@clash/shared";
import { HttpError } from "../http-error.js";
import type { WorldPhysics } from "./physics.js";
import type { Lease } from "./service.js";

const CENTER = CHAMPIONS_ARENA;
const CALL_MS = 3500;
const BANDAGE_MS = 1350;
const DRINK_MS = 1450;
const PLAYER_ROUND_MS = 90_000;
/** NPC bouts that run this long go to the judges, so a queued player never waits long */
const NPC_ROUND_MS = 75_000;
/** NPC-vs-NPC bouts are only scheduled between fighters this many levels apart or closer. */
export const ARENA_MATCH_GAP = 2;
const WINDUP_MS = 450;
const roster = [
  ["Maren Vale", "#835247"], ["Tarin Flint", "#3b6372"], ["Iona Reed", "#64724e"],
  ["Garrick Moss", "#815f48"], ["Sera Ash", "#77566f"], ["Kellan Pike", "#485663"],
  ["Anya Holt", "#874e65"], ["Oren Fell", "#675034"],
] as const;

interface FighterRecord {
  bouts: number;
  wins: number;
  streak: number;
  upsets: number;
  pressure: number;
  honor: string;
  /** experience earned in bouts */
  xp: number;
  /** drill points earned while waiting; only counts up to half of the fight experience */
  training: number;
}
type Tactic = "press" | "circle" | "retreat" | "guard";
interface Fighter {
  id: string;
  name: string;
  color: string;
  index: number;
  record: FighterRecord;
  hp: number;
  x: number;
  z: number;
  facing: number;
  nextPunchAt: number;
  punchAt: number;
  incoming: number;
  tactic: Tactic;
  tacticUntil: number;
  orbit: number;
  stamina: number;
  hand: number;
}

/** hub districts a resting fighter may stroll to between bouts */
const STROLL_SPOTS = DISTRICTS.filter((d) => d.kind !== "outlaw" && Math.max(Math.abs(d.x), Math.abs(d.z)) < HUB_HALF - 20);
/** at least this many idle regulars stay at the arena, so fair bouts can always be paired */
const MIN_AT_ARENA = 4;
/** a visiting challenger: a villager, guard or spectator who steps into the ring */
export interface ArenaGuest { id: string; name: string; color: string; xp: number }
const benchNames = ["Edda", "Bram", "Nessa", "Lio", "Rowen", "Tess", "Nial", "Alba", "Dale", "Oona", "Bess", "Corin", "Vera", "Idris", "Soren", "Alys"];
const citizen = NPC_ROSTER.find((npc) => npc.job === "merchant")!;
const toNameplate = (id: string, name: string, x: number, z: number, activity: string, arenaActivity: ArenaActivity): NpcState => ({
  ...citizen, id, name, x, z, title: activity, activity, arenaActivity,
  health: citizen.hp, facing: Math.atan2(CENTER.x - x, CENTER.z - z), respawnAt: null,
  friend: false, attackAgreed: false,
});

const newRecord = (): FighterRecord => ({ bouts: 0, wins: 0, streak: 0, upsets: 0, pressure: 0, honor: "", xp: 0, training: 0 });
/** experience needed to climb from `lvl` to `lvl + 1`; grows faster than linearly */
export const arenaXpToNext = (lvl: number) => Math.round(60 * lvl ** 1.5);
export function arenaLevel(record: Pick<FighterRecord, "xp" | "training">) {
  let pool = record.xp + Math.min(record.training, record.xp * 0.5), lvl = 1;
  while (pool >= arenaXpToNext(lvl)) pool -= arenaXpToNext(lvl++);
  return lvl;
}
const level = (fighter: Fighter) => arenaLevel(fighter.record);
const strength = (fighter: Fighter) => 10 + Math.ceil(14 * (level(fighter) - 1) / (level(fighter) + 4)) + (fighter.record.honor ? 5 : 0);
const maxHp = (fighter: Fighter) => 90 + 2 * fighter.index + Math.round(105 * (level(fighter) - 1) / (level(fighter) + 6)) + (fighter.record.honor ? 20 : 0);
const defense = (fighter: Fighter) => Math.min(6, Math.floor(Math.log2(level(fighter))) + (fighter.record.honor ? 2 : 0));
const fighterName = (fighter: Fighter) => fighter.record.honor ? `${fighter.name} ${fighter.record.honor}` : fighter.name;
const punchDamage = (attack: number, armor: number, guard = false) => Math.max(3, Math.round((attack - armor) * (guard ? 0.38 : 1)));
const ringPosition = (point: { x: number; z: number }) => Math.hypot(point.x - CENTER.x, point.z - CENTER.z);
/** experience for one bout: beating weaker fighters teaches little, standing up to stronger ones teaches a lot */
function boutXp(won: boolean, own: number, opponent: number) {
  const gap = opponent - own;
  if (won) return gap <= -ARENA_MATCH_GAP ? 4 : 12 + 4 * Math.max(0, gap);
  return 5 + 2 * Math.max(0, gap);
}

export class ChampionsArena {
  // seeded so bouts are varied but reproducible in tests
  private seed = 0x2f6e2b1;
  private rng() {
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  private readonly roster = roster.map(([name, color], index): Fighter => ({
    id: `arena-fighter-${index}`, name, color, index, record: newRecord(), hp: 90 + 2 * index,
    x: CENTER.x, z: CENTER.z, facing: 0, nextPunchAt: 0, punchAt: 0, incoming: 0,
    tactic: "circle", tacticUntil: 0, orbit: index % 2 ? 1 : -1, stamina: 100, hand: 0,
  }));
  private champion = this.roster[0];
  private challenger = this.roster[1];
  private cursor = 2;
  private round = 0;
  private phase: ChampionsArenaState["phase"] = "calling";
  private phaseAt = 0;
  private cheerAt = 0;
  private call = "The crowd is gathering.";
  private queued: Lease | null = null;
  private player: { lease: Lease; hp: number; startingHp: number; lastStrike: number; outsideAt: number | null } | null = null;
  private recovering: Fighter | null = null;
  private finishedPlayer: ChampionsArenaState["fighters"][number] | null = null;
  private cornerAt: number | null = null;
  private enabled = false;
  private changed = false;

  constructor(private readonly host: {
    physics: () => WorldPhysics;
    prepare: (lease: Lease) => void;
    settle: (lease: Lease) => void;
    /** a guest's bout ended (not on withdrawal) */
    guestDone?: (id: string, won: boolean, opponentLevel: number) => void;
  }) {}
  // separate stream so strolling never changes the seeded bout sequence
  private readonly strollRoll = seededRandom(0x0a7e5a);
  private strollAt = 0;
  private readonly roaming = new Map<Fighter, { goal: { x: number; z: number }; label: string; until: number; back: boolean }>();
  private guests: Fighter[] = [];
  private guest: Fighter | null = null;
  /** the champion stepping aside while a player fights the opponent they challenged */
  private holder: Fighter | null = null;
  private preferred: { userId: string; foe: Fighter; until: number } | null = null;
  private guestFighter(guest: ArenaGuest): Fighter {
    const fighter: Fighter = {
      id: guest.id, name: guest.name, color: guest.color, index: 0, record: { ...newRecord(), xp: guest.xp }, hp: 0,
      x: ARENA_ENTRY.x, z: ARENA_ENTRY.z, facing: 0, nextPunchAt: 0, punchAt: 0, incoming: 0, tactic: "circle", tacticUntil: 0, orbit: 1, stamina: 100, hand: 0,
    };
    fighter.hp = maxHp(fighter);
    return fighter;
  }
  /** a free-willed NPC volunteers for the next bout; voluntary bouts ignore the level gap */
  volunteer(guest: ArenaGuest) {
    if (!this.enabled || this.hasGuest(guest.id) || this.guests.length >= 3) return false;
    this.guests.push(this.guestFighter(guest));
    return true;
  }
  hasGuest(id: string) { return this.guest?.id === id || this.guests.some((g) => g.id === id) || this.preferred?.foe.id === id; }
  /** someone who can be challenged: an arena regular or a spectator */
  contender(id: string, now: number) {
    const regular = this.roster.find((f) => f.id === id);
    if (regular) {
      const at = this.npcs("", now).find((n) => n.id === id)!;
      return { id, name: fighterName(regular), x: at.x, z: at.z, level: level(regular), hpFraction: regular.hp / maxHp(regular), busy: this.busy(regular) ? "Busy with a bout right now." : undefined };
    }
    const index = Number(id.replace("arena-spectator-", ""));
    const seat = id.startsWith("arena-spectator-") ? ARENA_SPECTATORS[index] : undefined;
    return seat ? { id, name: benchNames[index], x: seat.x, z: seat.z, level: 0, hpFraction: 1, busy: this.hasGuest(id) ? "Already waiting for a bout." : undefined } : null;
  }
  /** an accepted challenge: the named opponent faces this player in their next bout */
  reserve(lease: Lease, id: string, now: number, guest?: ArenaGuest) {
    const foe = this.roster.find((f) => f.id === id) ?? (guest ? this.guestFighter(guest) : null);
    if (foe) this.preferred = { userId: lease.userId, foe, until: now + 120_000 };
  }
  private home(fighter: Fighter) {
    return { x: CENTER.x - 11.2 - Math.floor(fighter.index / 4) * 1.15, z: CENTER.z + (fighter.index % 4 - 1.5) * 2.5 };
  }
  private busy(fighter: Fighter) {
    return fighter === this.champion || fighter === this.challenger || fighter === this.recovering || fighter === this.holder || this.preferred?.foe === fighter;
  }
  /** walk around obstacles; returns true on arrival */
  private walk(fighter: Fighter, goal: { x: number; z: number }, dt: number, speed: number) {
    const distance = Math.hypot(goal.x - fighter.x, goal.z - fighter.z);
    if (distance < 0.3) return true;
    const yaw = Math.atan2(goal.x - fighter.x, goal.z - fighter.z), step = Math.min(distance, dt * speed);
    for (const offset of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
      const next = { x: fighter.x + Math.sin(yaw + offset) * step, z: fighter.z + Math.cos(yaw + offset) * step };
      if (!civicLineOfSight(fighter, next, this.host.physics().obstacles)) continue;
      fighter.x = next.x; fighter.z = next.z; fighter.facing = yaw + offset;
      break;
    }
    return false;
  }
  /** idle regulars wander the lobby on their own and come back to fight, no registration needed */
  private stroll(now: number, dt: number) {
    if (now >= this.strollAt) {
      this.strollAt = now + 2000;
      let idle = this.roster.filter((f) => !this.busy(f) && !this.roaming.has(f)).length;
      for (const fighter of this.roster) {
        if (idle <= MIN_AT_ARENA) break;
        if (this.busy(fighter) || this.roaming.has(fighter) || this.strollRoll() > 0.05) continue;
        const spot = STROLL_SPOTS[Math.floor(this.strollRoll() * STROLL_SPOTS.length)];
        Object.assign(fighter, this.home(fighter));
        this.roaming.set(fighter, { goal: { x: spot.x + (this.strollRoll() - 0.5) * 16, z: spot.z + (this.strollRoll() - 0.5) * 16 }, label: `Strolling to ${spot.name}`, until: now + 60_000 + this.strollRoll() * 90_000, back: false });
        idle--;
      }
    }
    for (const [fighter, trip] of this.roaming) {
      if (this.busy(fighter)) { this.roaming.delete(fighter); continue; }
      if (!trip.back && now >= trip.until) { trip.back = true; trip.goal = this.home(fighter); trip.label = "Returning to the arena"; }
      // a fighter stuck on scenery gives up and is simply back at the bench a little later
      if ((this.walk(fighter, trip.goal, dt, trip.back ? 3.6 : 2.2) && trip.back) || now > trip.until + 150_000) this.roaming.delete(fighter);
    }
  }

  private available(lease: Lease) {
    return lease.connected && !lease.revoked && lease.locationState === "WORLD" && !lease.civic?.jailed && lease.vitals.hp > ARENA_KNOCKDOWN_HP;
  }

  private position(lease: Lease) { return this.host.physics().actors.get(lease.userId)?.motion; }
  includes(id: string) { return this.player?.lease.userId === id; }
  isEngaged(id: string) { return this.includes(id) || this.queued?.userId === id; }
  hp(id: string) { return this.includes(id) ? this.player!.hp : null; }

  // A player who walks up to the steward volunteers, so they may face the champion whatever the level gap.
  join(lease: Lease) {
    const pos = this.position(lease);
    if (!this.enabled || !this.available(lease) || !pos || !nearArenaSteward(pos))
      throw new HttpError(409, "SPAR_UNAVAILABLE", "Speak to the steward on the arena floor with more than 20 HP.");
    if (this.isEngaged(lease.userId)) return;
    if (this.queued || this.player) throw new HttpError(409, "SPAR_BUSY", "Another challenger has the next bout.");
    this.queued = lease;
    lease.client?.send("civic.notice", "You’re next. Stay near the steward until the ring is ready.");
  }

  leave(lease: Lease, now: number) {
    if (this.queued?.userId === lease.userId) this.queued = null;
    if (this.includes(lease.userId)) this.finish(this.champion, "withdrawal", now);
  }

  private teleport(lease: Lease, position: { x: number; z: number }) {
    const stamina = Math.min(MAX_STAMINA, this.position(lease)?.stamina ?? lease.vitals.stamina);
    this.host.physics().teleport(lease.userId, { ...position, y: 1.1 }, stamina);
    lease.inputs = [];
  }

  private stage(fighter: Fighter, side: number, now: number) {
    fighter.x = CENTER.x + side * 2.7;
    fighter.z = CENTER.z;
    fighter.facing = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    fighter.nextPunchAt = now + CALL_MS + 900 + this.rng() * 900;
    fighter.punchAt = 0;
    fighter.incoming = 0;
    fighter.stamina = 100;
    fighter.hp = maxHp(fighter); // training on the bench can raise max HP between bouts
    fighter.tactic = "circle";
    fighter.tacticUntil = now + CALL_MS + 1200;
  }

  /** next fighter in rotation within ARENA_MATCH_GAP levels of `anchor`, or null if nobody fair is free */
  private fairPartner(anchor: Fighter) {
    for (let count = 0; count < this.roster.length; count++) {
      const fighter = this.roster[(this.cursor + count) % this.roster.length];
      if (fighter === anchor || fighter === this.recovering || this.roaming.has(fighter) || Math.abs(level(fighter) - level(anchor)) > ARENA_MATCH_GAP) continue;
      this.cursor = (fighter.index + 1) % this.roster.length;
      return fighter;
    }
    return null;
  }

  /** keep the champion if a fair challenger exists; otherwise the champion stands down for a fair pairing */
  private pair() {
    const partner = this.fairPartner(this.champion);
    if (partner) { this.challenger = partner; return; }
    for (const anchor of this.roster) {
      if (anchor === this.recovering || this.roaming.has(anchor)) continue;
      const other = this.fairPartner(anchor);
      if (other) { this.champion = anchor; this.challenger = other; this.changed = true; return; }
    }
  }

  private callRound(now: number) {
    this.finishedPlayer = null;
    const lease = this.queued;
    const guest = lease ? null : this.guests.shift() ?? null;
    if (!lease && !guest && (this.challenger === this.champion || !this.roster.includes(this.challenger) || Math.abs(level(this.challenger) - level(this.champion)) > ARENA_MATCH_GAP)) this.pair();
    if (guest) this.challenger = guest;
    const foe = lease && this.preferred?.userId === lease.userId && this.preferred.foe !== this.recovering ? this.preferred.foe : null;
    if (lease && this.preferred?.userId === lease.userId) this.preferred = null;
    if (foe && foe !== this.champion) { this.holder = this.champion; this.champion = foe; }
    this.guest = guest ?? (this.roster.includes(this.champion) ? null : this.champion);
    this.phase = "calling";
    this.phaseAt = now;
    this.cheerAt = now;
    this.stage(this.champion, -1, now);
    this.stage(this.challenger, 1, now);
    this.queued = null;
    if (lease) {
      this.host.prepare(lease);
      const hp = Math.min(MAX_HP, lease.vitals.hp);
      this.player = { lease, hp, startingHp: hp, lastStrike: 0, outsideAt: null };
      this.teleport(lease, { x: CENTER.x + 2.7, z: CENTER.z });
      lease.client?.send("civic.notice", "Sparring rules active. Use punches and bare-handed guard.");
    }
    this.call = `${fighterName(this.champion)} (Lv. ${level(this.champion)}) vs ${lease ? `${lease.username} (Lv. ${lease.progression?.level ?? 1})` : `${fighterName(this.challenger)} (Lv. ${level(this.challenger)})`}!`;
  }

  private finish(winner: Fighter | null, result: "knockdown" | "decision" | "withdrawal", now: number) {
    const sparringPlayer = this.player;
    const loser = sparringPlayer ? (winner ? null : this.champion) : winner === this.champion ? this.challenger : this.champion;
    let promoted: Fighter | null = null;
    if (result !== "withdrawal") {
      const participants = sparringPlayer ? [this.champion] : [this.champion, this.challenger];
      const levels = new Map(participants.map((fighter) => [fighter, level(fighter)]));
      for (const fighter of participants) {
        const opponent = fighter === this.champion ? this.challenger : this.champion;
        const opponentLevel = sparringPlayer?.lease.progression?.level ?? levels.get(opponent) ?? level(opponent);
        const own = levels.get(fighter)!, won = fighter === winner;
        fighter.record.bouts++;
        fighter.record.pressure = (fighter.record.pressure * 3 + fighter.incoming) / 4;
        fighter.record.xp += boutXp(won, own, opponentLevel);
        if (level(fighter) > own) promoted = fighter;
        if (!won) { fighter.record.streak = 0; continue; }
        fighter.record.wins++;
        fighter.record.streak++;
        if (opponentLevel >= own + 2) fighter.record.upsets++;
        const outstanding = fighter.record.upsets >= 4 || (fighter.record.streak >= 16 && fighter.record.wins >= 32);
        if (outstanding && !fighter.record.honor && this.roster.filter((f) => f.record.honor).length < 2) {
          fighter.record.honor = fighter.record.upsets >= 4 ? "the Giantbreaker" : "the Unbroken";
        }
      }
      this.round++;
      this.changed = true;
    }
    if (sparringPlayer) {
      const { lease, hp, startingHp } = sparringPlayer;
      this.finishedPlayer = { id: lease.userId, name: lease.username, hp, maxHp: MAX_HP };
      lease.vitals.hp = winner && result === "knockdown" ? ARENA_KNOCKDOWN_HP : Math.max(ARENA_KNOCKDOWN_HP, lease.vitals.hp - (startingHp - hp));
      if (lease.locationState === "WORLD" && !lease.civic?.jailed) this.teleport(lease, { x: CENTER.x + 8, z: CENTER.z - 7 });
      this.player = null;
      this.host.settle(lease);
      lease.client?.send("civic.notice", result === "withdrawal" ? "You left the ring." : winner ? "Knocked down at 20 HP. The bout is over." : "You won the bout!");
    }
    if (winner) this.champion = winner;
    const guest = this.guest;
    if (guest && result !== "withdrawal") {
      const opponent = sparringPlayer ? null : guest === winner ? loser : winner;
      this.host.guestDone?.(guest.id, winner === guest, opponent ? level(opponent) : sparringPlayer?.lease.progression?.level ?? 1);
    }
    if (this.holder) { this.champion = this.holder; this.holder = null; }
    else if (guest && this.champion === guest) this.champion = loser ?? this.champion;
    this.guest = null;
    this.recovering = loser === guest ? null : loser;
    this.cornerAt = null;
    this.phaseAt = this.cheerAt = now;
    this.phase = "recovery";
    const victor = winner ? fighterName(winner) : sparringPlayer?.lease.username;
    this.call = result === "withdrawal" ? "The ring is being reset."
      : `${victor} wins ${result === "decision" ? "on points" : "by knockdown"}!${promoted ? ` ${fighterName(promoted)} reaches level ${level(promoted)}.` : ""}`;
  }

  strike(lease: Lease, targetId: string, now: number) {
    const player = this.player, npc = this.champion;
    if (!player || player.lease !== lease || this.phase !== "fighting" || npc.id !== targetId || now - player.lastStrike < CIVIC_STRIKE_COOLDOWN_MS) return;
    const actor = this.host.physics().actors.get(lease.userId), pos = actor?.motion;
    if (!pos || ringPosition(pos) > ARENA_RING_RADIUS || Math.abs(pos.y - 1.1) > 1.3 || !withinMeleeArc(pos, npc, actor?.combatYaw ?? pos.facing, SPAR_RANGE)) return;
    player.lastStrike = now;
    if (actor) actor.guardingUntil = 0;
    const damage = punchDamage(applyPenaltyToStats(SPARRING_STATS, lease.penaltyUntil, now).attack, defense(npc), npc.tactic === "guard");
    npc.hp = Math.max(ARENA_KNOCKDOWN_HP, npc.hp - damage);
    npc.incoming++;
    if (npc.hp <= ARENA_KNOCKDOWN_HP) this.finish(null, "knockdown", now);
  }

  private move(fighter: Fighter, goal: { x: number; z: number }, dt: number, stop: number, speed: number) {
    const dx = goal.x - fighter.x, dz = goal.z - fighter.z, distance = Math.hypot(dx, dz);
    if (distance > 0.001) fighter.facing = Math.atan2(dx, dz);
    const step = Math.min(distance - stop, dt * speed);
    if (step <= 0) return distance <= stop + 0.001;
    fighter.x += dx / distance * step;
    fighter.z += dz / distance * step;
    return distance - step <= stop + 0.001;
  }

  /** choose a short-lived plan from health and fatigue, so fighters press, circle, back off and cover up */
  private plan(fighter: Fighter, now: number) {
    const health = (fighter.hp - ARENA_KNOCKDOWN_HP) / Math.max(1, maxHp(fighter) - ARENA_KNOCKDOWN_HP);
    const tired = fighter.stamina < 35, roll = this.rng();
    const weights: [Tactic, number][] = [
      ["press", tired ? 0.15 : 0.35 + health * 0.25],
      ["circle", 0.35],
      ["retreat", tired ? 0.35 : 0.1 + (1 - health) * 0.2],
      ["guard", 0.12 + (1 - health) * 0.18 + Math.min(0.15, fighter.incoming / 40)],
    ];
    let pick = roll * weights.reduce((sum, [, w]) => sum + w, 0);
    fighter.tactic = weights.find(([, w]) => (pick -= w) < 0)?.[0] ?? "circle";
    if (this.rng() < 0.3) fighter.orbit = -fighter.orbit;
    fighter.tacticUntil = now + 1200 + this.rng() * 1600;
  }

  private fight(fighter: Fighter, opponent: Fighter | Lease, now: number, dt: number) {
    const npc = "record" in opponent ? opponent : null;
    const actor = npc ? undefined : this.host.physics().actors.get((opponent as Lease).userId);
    const pos = npc ?? actor?.motion;
    if (!pos || ringPosition(pos) > ARENA_RING_RADIUS) return;
    if (now >= fighter.tacticUntil && fighter.punchAt <= now) this.plan(fighter, now);
    fighter.stamina = Math.min(100, fighter.stamina + dt * (fighter.tactic === "guard" || fighter.tactic === "retreat" ? 14 : 7));
    // footwork: hold a tactic-dependent range, drift sideways around the opponent, stay inside the ropes
    const dx = fighter.x - pos.x, dz = fighter.z - pos.z, gap = Math.hypot(dx, dz) || 1;
    const range = { press: 1.5, circle: 2.1, retreat: 3.3, guard: 1.9 }[fighter.tactic];
    const side = fighter.tactic === "circle" ? 0.9 : fighter.tactic === "press" ? 0.25 : 0;
    const goal = { x: pos.x + (dx / gap) * range + (-dz / gap) * side * fighter.orbit, z: pos.z + (dz / gap) * range + (dx / gap) * side * fighter.orbit };
    const fromCenter = ringPosition(goal), limit = ARENA_RING_RADIUS - 1.2;
    if (fromCenter > limit) { goal.x = CENTER.x + (goal.x - CENTER.x) * limit / fromCenter; goal.z = CENTER.z + (goal.z - CENTER.z) * limit / fromCenter; }
    const speed = fighter.tactic === "retreat" ? 1.7 : fighter.tactic === "press" ? 2.2 : 1.5;
    this.move(fighter, goal, fighter.punchAt > now ? dt * 0.3 : dt, 0.05, speed);
    fighter.facing = Math.atan2(pos.x - fighter.x, pos.z - fighter.z);
    const distance = Math.hypot(pos.x - fighter.x, pos.z - fighter.z);
    const inReach = distance <= SPAR_RANGE - 0.25 && (!actor || Math.abs(actor.motion.y - 1.1) <= 1.3);
    if (fighter.punchAt && now >= fighter.punchAt && fighter.nextPunchAt === 0) {
      const lvl = level(fighter);
      fighter.hand = 1 - fighter.hand;
      fighter.nextPunchAt = now + 1600 + this.rng() * 1100 - Math.min(300, (lvl - 1) * 40) + (fighter.stamina < 30 ? 700 : 0);
      if (!inReach) return;
      // NPC defenders slip some punches; better-levelled defenders slip more
      if (npc && this.rng() < Math.min(0.35, Math.max(0.08, 0.2 + 0.04 * (level(npc) - lvl)))) return;
      const guard = npc ? npc.tactic === "guard" : !!actor && actor.motion.stamina >= 6 && (actor.guardingUntil ?? 0) > now && withinMeleeArc(actor.motion, fighter, actor.combatYaw ?? actor.motion.facing, SPAR_RANGE);
      const damage = Math.max(2, Math.round(punchDamage(strength(fighter), npc ? defense(npc) : 0, guard) * (0.55 + this.rng() * 0.25)));
      if (guard && actor) {
        actor.motion.stamina -= 6;
        actor.motion.spentTick = actor.motion.tick;
      }
      if (npc) {
        npc.incoming++;
        npc.hp = Math.max(ARENA_KNOCKDOWN_HP, npc.hp - damage);
        if (npc.hp <= ARENA_KNOCKDOWN_HP) this.finish(fighter, "knockdown", now);
      } else if (this.player) {
        this.player.hp = Math.max(ARENA_KNOCKDOWN_HP, this.player.hp - damage);
        if (this.player.hp <= ARENA_KNOCKDOWN_HP) this.finish(fighter, "knockdown", now);
      }
    } else if (inReach && fighter.nextPunchAt && now >= fighter.nextPunchAt && fighter.tactic !== "retreat" && fighter.tactic !== "guard" && fighter.stamina >= 12) {
      fighter.nextPunchAt = 0;
      fighter.stamina -= 12;
      fighter.punchAt = now + WINDUP_MS;
    }
  }

  /** fighters waiting on the bench drill; drills slow down as a fighter climbs */
  private train(dt: number) {
    for (const fighter of this.roster)
      if (fighter !== this.champion && fighter !== this.challenger && fighter !== this.recovering)
        fighter.record.training += dt / 60 / level(fighter);
  }

  tick(now: number, dt: number) {
    if (!this.enabled) { this.enabled = true; this.callRound(now); }
    this.train(dt);
    this.stroll(now, dt);
    if (this.preferred && now > this.preferred.until) this.preferred = null;
    if (this.queued) {
      const pending = this.position(this.queued);
      if (!this.available(this.queued) || !pending || Math.hypot(pending.x - ARENA_ENTRY.x, pending.z - ARENA_ENTRY.z) > 7) this.queued = null;
    }
    if (this.player) {
      const { lease } = this.player, pos = this.position(lease);
      if (!this.available(lease) || !pos) { this.leave(lease, now); return; }
      this.player.outsideAt = ringPosition(pos) > ARENA_RING_RADIUS ? this.player.outsideAt ?? now : null;
      if ((this.player.outsideAt !== null && now - this.player.outsideAt > 2500) || now - this.phaseAt >= PLAYER_ROUND_MS) { this.leave(lease, now); return; }
    }
    const elapsed = now - this.phaseAt;
    if (this.phase === "recovery") {
      const loserReady = !this.recovering || this.move(this.recovering, { x: CENTER.x - 7.4, z: CENTER.z + 5 }, dt, 0, 3.8);
      const winnerReady = this.champion === this.recovering || this.move(this.champion, { x: CENTER.x + 6.6, z: CENTER.z + 4 }, dt, 0, 3.8);
      if (loserReady && winnerReady) this.cornerAt ??= now;
      if (this.cornerAt === null) return;
      const recoveryTime = (this.recovering ? BANDAGE_MS : 0) + DRINK_MS;
      if (now - this.cornerAt >= recoveryTime) {
        this.champion.hp = maxHp(this.champion);
        if (this.recovering) this.recovering.hp = maxHp(this.recovering);
      }
      if (now - this.cornerAt >= recoveryTime + 750) {
        if (this.champion === this.recovering) { this.recovering = null; this.champion = this.fairPartner(this.champion) ?? this.champion; this.changed = true; }
        this.pair();
        this.recovering = null;
        this.callRound(now);
      }
      return;
    }
    if (this.phase === "calling") {
      if (elapsed < CALL_MS) return;
      this.phase = "fighting";
      this.phaseAt = now;
      this.call = "Fight!";
    }
    if (!this.player && now - this.phaseAt >= NPC_ROUND_MS) {
      const share = (f: Fighter) => (f.hp - ARENA_KNOCKDOWN_HP) / (maxHp(f) - ARENA_KNOCKDOWN_HP);
      this.finish(share(this.challenger) > share(this.champion) ? this.challenger : this.champion, "decision", now);
      return;
    }
    this.fight(this.champion, this.player?.lease ?? this.challenger, now, dt);
    if (this.phase === "fighting" && !this.player) this.fight(this.challenger, this.champion, now, dt);
  }

  snapshot(id: string): ChampionsArenaState {
    const fightingPlayer = this.player;
    const second = this.phase === "recovery" ? this.recovering !== this.champion ? this.recovering : null : this.challenger;
    const fighters: ChampionsArenaState["fighters"] = [this.champion, ...(second && !fightingPlayer ? [second] : [])].map((f) => (
      { id: f.id, name: fighterName(f), hp: f.hp, maxHp: Math.max(maxHp(f), f.hp), level: level(f) }
    ));
    if (fightingPlayer) fighters.push({ id: fightingPlayer.lease.userId, name: fightingPlayer.lease.username, hp: fightingPlayer.hp, maxHp: MAX_HP });
    else if (this.finishedPlayer) fighters.push(this.finishedPlayer);
    const standings = this.roster
      .map((f) => ({ id: f.id, name: fighterName(f), level: level(f), wins: f.record.wins, losses: f.record.bouts - f.record.wins }))
      .sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.level - a.level);
    return {
      phase: this.phase, player: this.includes(id) ? "fighting" : this.queued?.userId === id ? "queued" : null,
      opponentId: this.includes(id) ? this.champion.id : null,
      fighters, standings,
      bouts: this.round, cheerAt: this.cheerAt, call: this.call,
    };
  }

  npcs(id: string, now: number): NpcState[] {
    const crowd = ARENA_SPECTATORS.map((seat, index) => ({
      ...toNameplate(`arena-spectator-${index}`, benchNames[index], seat.x, seat.z, "Spectating", "spectator"),
      elevation: seat.y, pose: "sitting" as const, color: roster[index % roster.length][1], actionAt: this.cheerAt + (index % 4) * 110,
    }));
    const visiting = new Set([this.guest?.id, this.preferred?.foe.id, ...this.guests.map((g) => g.id)]);
    const waitingGuests = this.guests.map((g, index) => ({
      ...toNameplate(g.id, fighterName(g), ARENA_ENTRY.x + 2 + index * 1.2, ARENA_ENTRY.z - 2, "Waiting for a bout", "waiting"), color: g.color, level: level(g),
    }));
    const contenders = [...this.roster, ...(this.guest ? [this.guest] : [])].map((fighter) => {
      const active = fighter === this.champion || (fighter === this.challenger && !this.player && this.phase !== "recovery");
      const recovering = fighter === this.recovering;
      const activity = active && this.phase === "fighting" ? "fighting" : (recovering || active && this.phase === "recovery")
        ? this.cornerAt === null ? "returning" : recovering && now - this.cornerAt < BANDAGE_MS ? "bandaging" : "drinking" : "waiting";
      const trip = this.roaming.get(fighter);
      const x = active || recovering || trip ? fighter.x : this.home(fighter).x;
      const z = active || recovering || trip ? fighter.z : this.home(fighter).z;
      const label = trip?.label ?? { fighting: "Sparring", bandaging: "Applying bandages", drinking: "Drinking a health potion", returning: "Heading to the corner", waiting: "Training on the bench" }[activity];
      return {
        ...toNameplate(fighter.id, fighterName(fighter), x, z, label, activity), color: fighter.color,
        facing: active || recovering || trip ? fighter.facing : Math.atan2(CENTER.x - x, CENTER.z - z),
        hp: Math.max(maxHp(fighter), fighter.hp), health: fighter.hp, level: level(fighter), defense: defense(fighter), strength: strength(fighter), honor: fighter.record.honor || undefined,
        actionAt: activity === "fighting" ? fighter.punchAt : undefined, fightingPlayer: active && this.includes(id), attackAgreed: active && this.includes(id),
        guarding: activity === "fighting" && fighter.tactic === "guard", punchHand: fighter.hand,
      };
    });
    return [toNameplate(ARENA_STEWARD_ID, "Steward Talin", ARENA_ENTRY.x, ARENA_ENTRY.z, "Ask about fighting", "steward"), ...crowd.filter((n) => !visiting.has(n.id)), ...contenders, ...waitingGuests];
  }

  load(data: { bouts: number; incumbent?: string; challenger?: string; cursor?: number; fighters: Record<string, Partial<FighterRecord>> }) {
    this.round = data.bouts;
    this.champion = this.roster.find((fighter) => fighter.id === data.incumbent) ?? this.champion;
    this.challenger = this.roster.find((fighter) => fighter.id === data.challenger) ?? this.challenger;
    this.cursor = (data.cursor ?? this.cursor) % this.roster.length;
    for (const fighter of this.roster) {
      const record = data.fighters[fighter.id];
      // saves from the old "level per five bouts" rule carry no xp: rebuild it from the bout history
      if (record) fighter.record = { ...newRecord(), ...record, xp: record.xp ?? (record.wins ?? 0) * 12 + ((record.bouts ?? 0) - (record.wins ?? 0)) * 5, training: record.training ?? 0 };
      fighter.hp = maxHp(fighter);
    }
  }

  save() {
    return {
      bouts: this.round, incumbent: this.champion.id, challenger: this.challenger.id, cursor: this.cursor,
      fighters: Object.fromEntries(this.roster.map((fighter) => [fighter.id, { ...fighter.record }])),
    };
  }
  takeChanged() { const changed = this.changed; this.changed = false; return changed; }
}
