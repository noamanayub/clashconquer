import {
  ARENA_ENTRY, OUTLAW_CROSSING, OUTLAW_WARD, hashId, inOutlawWard, npcPersonality, seededRandom,
  type NpcJob, type Personality,
} from "@clash/shared";
import { arenaLevel } from "./champions-arena.js";

export type Intent = "work" | "wander" | "train" | "flee" | "outlaw";
export interface Mind {
  personality: Personality;
  /** fought at least once, so a peaceful villager now attacks and defends */
  combatant: boolean;
  criminal: boolean;
  /** a combatant's chosen path: helping the watch, or chasing arena glory */
  role: "volunteer" | "fighter" | null;
  arenaXp: number;
  intent: Intent;
  goal: { x: number; z: number } | null;
  intentUntil: number;
  nextThinkAt: number;
  trainedAt: number;
  say: { text: string; until: number } | null;
  duel: { userId: string; until: number } | null;
}
export interface Situation {
  personality: Personality;
  combatant: boolean;
  criminal: boolean;
  role: Mind["role"];
  guard: boolean;
  hpFraction: number;
  /** the lawless ward exists in this world */
  ward: boolean;
  inWard: boolean;
  nearWard: boolean;
  sinceTrained: number;
  roll: number;
}
const THINK_MS = 1500;
/** a fighter rests this long after a bout before choosing the arena again */
export const TRAIN_REST_MS = 5 * 60_000;
export const DUEL_MS = 90_000;
const GUARD_FEAR_MARGIN = 4;

/** Utility choice: crime and fear first, then a small personality-weighted chance to train or stroll; otherwise keep working. */
export function chooseIntent(s: Situation): Intent {
  if (s.criminal) return s.inWard ? "outlaw" : "flee";
  if (s.guard && s.ward && (s.inWard || s.nearWard)) return "flee";
  if (s.hpFraction < 0.6) return "work";
  const { ambition, aggression, lawfulness } = s.personality;
  const trainChance = s.sinceTrained < TRAIN_REST_MS ? 0
    : 0.004 * (0.4 + ambition + aggression * 0.5 + (s.combatant ? 0.5 : 0) + (s.role === "fighter" ? 1 : 0)) * (s.guard ? 1 - lawfulness * 0.6 : 1);
  if (s.roll < trainChance) return "train";
  if (s.roll > 1 - 0.01 * (1.5 - ambition)) return "wander";
  return "work";
}

export const nearWard = (p: { x: number; z: number }) =>
  Math.max(Math.abs(p.x - OUTLAW_WARD.x), Math.abs(p.z - OUTLAW_WARD.z)) <= OUTLAW_WARD.radius + GUARD_FEAR_MARGIN;

/** Per-NPC free will: personality, crimes, duels and arena experience. Decisions run every 1.5-3 s, not every tick. */
export class FreeWill {
  private readonly minds = new Map<string, Mind>();
  private readonly roll = seededRandom(0x5eed_f1ee);

  mind(id: string, job?: NpcJob): Mind {
    let mind = this.minds.get(id);
    if (!mind) {
      mind = {
        personality: npcPersonality(id, job), combatant: false, criminal: false, role: null, arenaXp: 0,
        intent: "work", goal: null, intentUntil: 0, nextThinkAt: hashId(id) % THINK_MS, trainedAt: -TRAIN_REST_MS,
        say: null, duel: null,
      };
      this.minds.set(id, mind);
    }
    return mind;
  }
  peek(id: string) { return this.minds.get(id); }
  level(id: string) { return arenaLevel({ xp: this.minds.get(id)?.arenaXp ?? 0, training: 0 }); }
  criminal(id: string) { return !!this.minds.get(id)?.criminal; }
  say(id: string, text: string, now: number) { this.mind(id).say = { text, until: now + 5000 }; }
  /** the speech bubble, when one is showing */
  saying(id: string, now: number) { const say = this.minds.get(id)?.say; return say && say.until > now ? say.text : undefined; }

  markCriminal(id: string, job: NpcJob | undefined, now: number) {
    const mind = this.mind(id, job);
    mind.criminal = true; mind.role = null; mind.duel = null;
    mind.nextThinkAt = now;
  }
  /** justice served: a criminal who falls comes back with a clean slate */
  pardon(id: string) { const mind = this.minds.get(id); if (mind) { mind.criminal = false; mind.intent = "work"; mind.goal = null; } }

  startDuel(id: string, userId: string, now: number) { this.mind(id).duel = { userId, until: now + DUEL_MS }; }
  duelWith(id: string, now: number) { const duel = this.minds.get(id)?.duel; return duel && duel.until > now ? duel.userId : null; }
  endDuel(id: string) { const mind = this.minds.get(id); if (mind) mind.duel = null; }

  /** any fight teaches: experience like an arena bout, and a peaceful villager becomes a combatant */
  afterFight(id: string, job: NpcJob | undefined, won: boolean, opponentLevel: number, now: number) {
    const mind = this.mind(id, job), own = this.level(id), gap = opponentLevel - own;
    mind.arenaXp += won ? 12 + 4 * Math.max(0, gap) : 5 + 2 * Math.max(0, gap);
    mind.trainedAt = now;
    if (mind.intent === "train") { mind.intent = "work"; mind.goal = null; }
    if (!mind.combatant) {
      mind.combatant = true;
      const { lawfulness, bravery, ambition } = mind.personality;
      mind.role = lawfulness > 0.6 && bravery > 0.55 ? "volunteer" : ambition > 0.55 ? "fighter" : null;
    }
  }

  /** re-plan when due; returns the mind with its current intent and goal */
  think(id: string, job: NpcJob, pos: { x: number; z: number }, home: { x: number; z: number }, s: Omit<Situation, "personality" | "combatant" | "criminal" | "role" | "sinceTrained" | "roll" | "inWard" | "nearWard">, now: number) {
    const mind = this.mind(id, job);
    if (now < mind.nextThinkAt) return mind;
    const roll = this.roll();
    mind.nextThinkAt = now + THINK_MS + roll * THINK_MS;
    // a chosen errand runs until done or timed out; danger can always interrupt it
    const danger = mind.criminal || (s.guard && s.ward && nearWard(pos));
    if (!danger && (mind.intent === "train" || mind.intent === "wander") && now < mind.intentUntil) return mind;
    const intent = chooseIntent({
      ...s, personality: mind.personality, combatant: mind.combatant, criminal: mind.criminal, role: mind.role,
      inWard: inOutlawWard(pos), nearWard: nearWard(pos), sinceTrained: now - mind.trainedAt, roll,
    });
    const kept = intent === mind.intent && mind.goal;
    if (intent !== mind.intent) mind.intentUntil = now + (intent === "train" ? 180_000 : 45_000);
    mind.intent = intent;
    const spread = (hashId(id) % 1000) / 1000 * Math.PI * 2;
    mind.goal = intent === "train" ? { x: ARENA_ENTRY.x + Math.sin(spread) * 1.5, z: ARENA_ENTRY.z - 1.5 - Math.abs(Math.cos(spread)) }
      : intent === "flee" ? (mind.criminal ? { x: OUTLAW_WARD.x + Math.sin(spread) * 8, z: OUTLAW_WARD.z + Math.cos(spread) * 8 } : { x: OUTLAW_CROSSING.x, z: OUTLAW_CROSSING.z - 8 })
        : intent === "outlaw" ? { x: OUTLAW_WARD.x + Math.sin(spread + now / 60_000) * OUTLAW_WARD.radius * 0.5, z: OUTLAW_WARD.z + Math.cos(spread + now / 60_000) * OUTLAW_WARD.radius * 0.5 }
          : intent === "wander" ? kept ? kept : { x: home.x + Math.sin(spread + roll * 6) * (10 + roll * 15), z: home.z + Math.cos(spread + roll * 6) * (10 + roll * 15) }
            : null;
    return mind;
  }

  label(mind: Mind) {
    if (mind.criminal) return mind.intent === "outlaw" ? "Lying low in Blackglass" : "Fleeing the watch";
    if (mind.intent === "flee") return "Avoiding Blackglass";
    if (mind.intent === "train") return "Heading to the arena";
    if (mind.intent === "wander") return "Taking a stroll";
    return undefined;
  }
}
