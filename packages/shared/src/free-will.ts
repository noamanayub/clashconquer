import type { NpcJob } from "./civic.ts";
import type { NpcCombatProfile } from "./npc-combat.ts";

/** Each trait is 0..1. Seeded from the NPC id, so a person keeps the same character across restarts. */
export interface Personality { bravery: number; aggression: number; ambition: number; lawfulness: number }

export function hashId(id: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** mulberry32: the same small seeded generator the arena uses */
export function seededRandom(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const temper: Partial<Record<NpcJob, Partial<Personality>>> = {
  warrior: { bravery: 0.3, lawfulness: 0.35 }, magician: { bravery: 0.2, lawfulness: 0.35 },
  jail_guard: { bravery: 0.25, lawfulness: 0.3 }, criminal: { aggression: 0.3, lawfulness: -0.45 },
  hunter: { bravery: 0.1 }, fool: { bravery: 0.2, aggression: -0.3 },
  farmer: { aggression: -0.15 }, healer: { aggression: -0.25, bravery: -0.1 }, teacher: { aggression: -0.15 },
  smith: { bravery: 0.1 }, miner: { bravery: 0.1 }, stonebreaker: { bravery: 0.1 }, merchant: { bravery: -0.1, ambition: 0.15 },
};
export function npcPersonality(id: string, job?: NpcJob): Personality {
  const roll = seededRandom(hashId(id)), bias = (job && temper[job]) || {};
  const trait = (key: keyof Personality) => clamp01(0.15 + roll() * 0.7 + (bias[key] ?? 0));
  return { bravery: trait("bravery"), aggression: trait("aggression"), ambition: trait("ambition"), lawfulness: trait("lawfulness") };
}
/** -1..1, drifting slowly over about an hour of real time */
export const npcMood = (id: string, now: number) => Math.sin(now / 600_000 + (hashId(id) % 628) / 100);

export interface ChallengeInput {
  personality: Personality;
  /** current health share, 0..1 */
  hpFraction: number;
  npcLevel: number;
  challengerLevel: number;
  /** a fighting profession, arena regular or villager who already fought */
  fighter: boolean;
  mood: number;
  /** a reason the NPC cannot fight right now */
  busy?: string;
}
export interface ChallengeVerdict { accept: boolean; reason: string }
/** An NPC weighs courage against the odds: bravery, temper, experience, mood and health versus the level gap. */
export function challengeVerdict(input: ChallengeInput): ChallengeVerdict {
  if (input.busy) return { accept: false, reason: input.busy };
  if (input.hpFraction < 0.4) return { accept: false, reason: "Too hurt to fight right now." };
  const gap = input.challengerLevel - input.npcLevel, { bravery, aggression } = input.personality;
  const courage = bravery * 0.9 + aggression * 0.5 + (input.fighter ? 0.35 : 0) + input.mood * 0.12
    + (input.hpFraction - 0.7) * 0.5 - Math.max(0, gap) * 0.18 + Math.max(0, -gap) * 0.05;
  if (courage >= 0.9) return { accept: true, reason: gap >= 3 ? "Bold of me, but I accept!" : "You're on!" };
  if (gap >= 3) return { accept: false, reason: "You're far too strong for me." };
  if (bravery < 0.35) return { accept: false, reason: "I'm too afraid to fight you." };
  return { accept: false, reason: "Not in the mood for a fight." };
}

/** bare-handed blows for villagers who learned to fight */
export const COMBATANT_PROFILE: NpcCombatProfile = {
  id: "villager_brawl", name: "Brawler's Punch", weapon: "fists", color: "#dfaf79",
  range: 2, windupMs: 550, cooldownMs: 1500, damage: 14, projectileSpeed: 0,
};
