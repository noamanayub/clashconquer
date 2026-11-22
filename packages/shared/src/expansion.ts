import { z } from "zod";
import { PROTOCOL_VERSION } from "./protocol.ts";

// ---- 1. Five Elemental Abilities & Skill Tree (Task 1) ----

export const ABILITY_ELEMENTS = [
  "fire",
  "ice",
  "lightning",
  "wind",
  "earth",
] as const;
export type AbilityElement = (typeof ABILITY_ELEMENTS)[number];

export const ABILITY_IDS = [
  "fire_burst",
  "ice_lance",
  "lightning_surge",
  "wind_gale",
  "earth_shatter",
] as const;
export type AbilityId = (typeof ABILITY_IDS)[number];

export type ArenaStatusKind = "burn" | "slow" | "stun";

export interface AbilityDef {
  id: AbilityId;
  name: string;
  element: AbilityElement;
  description: string;
  energyCost: number;
  cooldownFrames: number;
  damage: number;
  reach: number;
  statusEffect: ArenaStatusKind | "knockback";
  statusDurationFrames: number;
  statusMaxStacks: number;
}

export const ABILITY_DEFINITIONS: Record<AbilityId, AbilityDef> = {
  fire_burst: {
    id: "fire_burst",
    name: "Ember Burst",
    element: "fire",
    description: "Unleash a searing wave of flame that applies stacking burn.",
    energyCost: 35,
    cooldownFrames: 240, // 4.0s at 60Hz
    damage: 14,
    reach: 3.2,
    statusEffect: "burn",
    statusDurationFrames: 180, // 3.0s
    statusMaxStacks: 2,
  },
  ice_lance: {
    id: "ice_lance",
    name: "Glacial Lance",
    element: "ice",
    description: "Pierce with a frost lance that slows movement speed.",
    energyCost: 30,
    cooldownFrames: 210, // 3.5s
    damage: 11,
    reach: 3.6,
    statusEffect: "slow",
    statusDurationFrames: 150, // 2.5s
    statusMaxStacks: 2,
  },
  lightning_surge: {
    id: "lightning_surge",
    name: "Storm Surge",
    element: "lightning",
    description: "Call down an arc of lightning that briefly stuns on impact.",
    energyCost: 40,
    cooldownFrames: 270, // 4.5s
    damage: 15,
    reach: 3.0,
    statusEffect: "stun",
    statusDurationFrames: 18, // 0.3s capped stun
    statusMaxStacks: 1,
  },
  wind_gale: {
    id: "wind_gale",
    name: "Zephyr Gale",
    element: "wind",
    description: "Blast a gale burst that pushes the opponent back.",
    energyCost: 25,
    cooldownFrames: 180, // 3.0s
    damage: 9,
    reach: 3.8,
    statusEffect: "knockback",
    statusDurationFrames: 12,
    statusMaxStacks: 1,
  },
  earth_shatter: {
    id: "earth_shatter",
    name: "granite Shatter",
    element: "earth",
    description: "Slam the ground with seismic force, slowing the target.",
    energyCost: 35,
    cooldownFrames: 240, // 4.0s
    damage: 13,
    reach: 2.8,
    statusEffect: "slow",
    statusDurationFrames: 150, // 2.5s
    statusMaxStacks: 2,
  },
};

export const SKILL_IDS = [
  "skill_ember_focus",
  "skill_fire_burst",
  "skill_frost_ward",
  "skill_ice_lance",
  "skill_storm_attunement",
  "skill_lightning_surge",
  "skill_zephyr_step",
  "skill_wind_gale",
  "skill_stone_resolve",
  "skill_earth_shatter",
] as const;
export type SkillId = (typeof SKILL_IDS)[number];

export interface SkillNodeDef {
  id: SkillId;
  name: string;
  element: AbilityElement;
  description: string;
  cost: number;
  prerequisiteId: SkillId | null;
  unlocksAbilityId: AbilityId | null;
}

export const SKILL_DEFINITIONS: Record<SkillId, SkillNodeDef> = {
  skill_ember_focus: {
    id: "skill_ember_focus",
    name: "Ember Focus",
    element: "fire",
    description: "Attune to the Ember flame, preparing for fire mastery.",
    cost: 1,
    prerequisiteId: null,
    unlocksAbilityId: null,
  },
  skill_fire_burst: {
    id: "skill_fire_burst",
    name: "Ember Burst Mastery",
    element: "fire",
    description: "Unlocks the Ember Burst (Fire) elemental ability for Q/R slots.",
    cost: 1,
    prerequisiteId: "skill_ember_focus",
    unlocksAbilityId: "fire_burst",
  },
  skill_frost_ward: {
    id: "skill_frost_ward",
    name: "Frost Ward",
    element: "ice",
    description: "Channel the northern glacier, preparing for ice mastery.",
    cost: 1,
    prerequisiteId: null,
    unlocksAbilityId: null,
  },
  skill_ice_lance: {
    id: "skill_ice_lance",
    name: "Glacial Lance Mastery",
    element: "ice",
    description: "Unlocks the Glacial Lance (Ice) elemental ability for Q/R slots.",
    cost: 1,
    prerequisiteId: "skill_frost_ward",
    unlocksAbilityId: "ice_lance",
  },
  skill_storm_attunement: {
    id: "skill_storm_attunement",
    name: "Storm Attunement",
    element: "lightning",
    description: "Harness sky voltage, preparing for lightning mastery.",
    cost: 1,
    prerequisiteId: null,
    unlocksAbilityId: null,
  },
  skill_lightning_surge: {
    id: "skill_lightning_surge",
    name: "Storm Surge Mastery",
    element: "lightning",
    description: "Unlocks the Storm Surge (Lightning) elemental ability for Q/R slots.",
    cost: 1,
    prerequisiteId: "skill_storm_attunement",
    unlocksAbilityId: "lightning_surge",
  },
  skill_zephyr_step: {
    id: "skill_zephyr_step",
    name: "Zephyr Step",
    element: "wind",
    description: "Move with the ridge wind, preparing for wind mastery.",
    cost: 1,
    prerequisiteId: null,
    unlocksAbilityId: null,
  },
  skill_wind_gale: {
    id: "skill_wind_gale",
    name: "Zephyr Gale Mastery",
    element: "wind",
    description: "Unlocks the Zephyr Gale (Wind) elemental ability for Q/R slots.",
    cost: 1,
    prerequisiteId: "skill_zephyr_step",
    unlocksAbilityId: "wind_gale",
  },
  skill_stone_resolve: {
    id: "skill_stone_resolve",
    name: "Stone Resolve",
    element: "earth",
    description: "Anchor your stance like bedrock, preparing for earth mastery.",
    cost: 1,
    prerequisiteId: null,
    unlocksAbilityId: null,
  },
  skill_earth_shatter: {
    id: "skill_earth_shatter",
    name: "Granite Shatter Mastery",
    element: "earth",
    description: "Unlocks the Granite Shatter (Earth) elemental ability for Q/R slots.",
    cost: 1,
    prerequisiteId: "skill_stone_resolve",
    unlocksAbilityId: "earth_shatter",
  },
};

export function computeLevelFromXp(xp: number): number {
  return 1 + Math.floor(Math.max(0, xp) / 100);
}

export function unlockedAbilitiesFromSkills(
  unlockedSkills: readonly string[],
): AbilityId[] {
  const set = new Set<AbilityId>();
  for (const sid of unlockedSkills) {
    const def = SKILL_DEFINITIONS[sid as SkillId];
    if (def?.unlocksAbilityId) set.add(def.unlocksAbilityId);
  }
  return [...set];
}

// ---- 2. Optional Shrinking Safe Zone (D15, D16) ----

export const SURVIVAL_ZONE_CENTER = { x: 0, z: 12 } as const;
export const SURVIVAL_ZONE_INITIAL_RADIUS = 120;
export const SURVIVAL_ZONE_DAMAGE_PER_SEC = 5;

export interface SurvivalZoneStageDef {
  phase: "waiting" | "shrinking";
  durationMs: number;
  startRatio: number;
  endRatio: number;
}

// D15: wait 120s, shrink 60s to 70%, wait 90s, shrink 60s to 40%, wait 60s, shrink 60s to 10%, then radius 0 over 120s
export const SURVIVAL_ZONE_STAGES: readonly SurvivalZoneStageDef[] = [
  { phase: "waiting", durationMs: 120_000, startRatio: 1.0, endRatio: 1.0 },
  { phase: "shrinking", durationMs: 60_000, startRatio: 1.0, endRatio: 0.7 },
  { phase: "waiting", durationMs: 90_000, startRatio: 0.7, endRatio: 0.7 },
  { phase: "shrinking", durationMs: 60_000, startRatio: 0.7, endRatio: 0.4 },
  { phase: "waiting", durationMs: 60_000, startRatio: 0.4, endRatio: 0.4 },
  { phase: "shrinking", durationMs: 60_000, startRatio: 0.4, endRatio: 0.1 },
  { phase: "shrinking", durationMs: 120_000, startRatio: 0.1, endRatio: 0.0 },
];

export interface SurvivalZoneSnapshot {
  enabled: boolean;
  stageIndex: number;
  phase: "waiting" | "shrinking" | "closed";
  centerX: number;
  centerZ: number;
  currentRadius: number;
  targetRadius: number;
  stageRemainingMs: number;
  damagePerSecond: number;
}

export function computeSurvivalZoneState(
  elapsedMs: number,
  initialRadius = SURVIVAL_ZONE_INITIAL_RADIUS,
  timeScale = 1,
): SurvivalZoneSnapshot {
  const clampedElapsed = Math.max(0, elapsedMs);
  let cursor = 0;
  for (let i = 0; i < SURVIVAL_ZONE_STAGES.length; i++) {
    const stage = SURVIVAL_ZONE_STAGES[i]!;
    const scaledDuration = Math.max(100, Math.round(stage.durationMs * timeScale));
    if (clampedElapsed < cursor + scaledDuration) {
      const stageElapsed = clampedElapsed - cursor;
      const t = Math.min(1, Math.max(0, stageElapsed / scaledDuration));
      const ratio = stage.startRatio + (stage.endRatio - stage.startRatio) * t;
      const nextTargetRatio =
        stage.phase === "waiting" && i + 1 < SURVIVAL_ZONE_STAGES.length
          ? SURVIVAL_ZONE_STAGES[i + 1]!.endRatio
          : stage.endRatio;
      return {
        enabled: true,
        stageIndex: i + 1,
        phase: stage.phase,
        centerX: SURVIVAL_ZONE_CENTER.x,
        centerZ: SURVIVAL_ZONE_CENTER.z,
        currentRadius: Number((initialRadius * ratio).toFixed(2)),
        targetRadius: Number((initialRadius * nextTargetRatio).toFixed(2)),
        stageRemainingMs: Math.max(0, scaledDuration - stageElapsed),
        damagePerSecond: SURVIVAL_ZONE_DAMAGE_PER_SEC,
      };
    }
    cursor += scaledDuration;
  }
  return {
    enabled: true,
    stageIndex: SURVIVAL_ZONE_STAGES.length,
    phase: "closed",
    centerX: SURVIVAL_ZONE_CENTER.x,
    centerZ: SURVIVAL_ZONE_CENTER.z,
    currentRadius: 0,
    targetRadius: 0,
    stageRemainingMs: 0,
    damagePerSecond: SURVIVAL_ZONE_DAMAGE_PER_SEC,
  };
}

export function isPointInsideSafeZone(
  point: { x: number; z: number },
  zone: Pick<SurvivalZoneSnapshot, "centerX" | "centerZ" | "currentRadius">,
): boolean {
  if (zone.currentRadius <= 0) return false;
  return (
    Math.hypot(point.x - zone.centerX, point.z - zone.centerZ) <=
    zone.currentRadius
  );
}

// ---- 3. Exploration Challenges & Landmarks (Task 3) ----

export interface LandmarkDef {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
}

export const EXPLORATION_LANDMARKS: readonly LandmarkDef[] = [
  {
    id: "landmark_royal_castle",
    name: "Royal Ember Castle",
    x: 0,
    z: -60,
    radius: 24,
  },
  {
    id: "landmark_arcane_academy",
    name: "Arcane Academy",
    x: 112,
    z: -96,
    radius: 24,
  },
  {
    id: "landmark_ember_forge",
    name: "Doran's Great Forge",
    x: -182,
    z: 71,
    radius: 24,
  },
  {
    id: "landmark_crystal_shrine",
    name: "Crystal Shrine",
    x: 182,
    z: -84,
    radius: 24,
  },
];

export interface ChallengeDef {
  id: string;
  version: number;
  title: string;
  description: string;
  kind: "landmark_discovery" | "gather_crystal" | "duel_wins";
  targetCount: number;
  xpReward: number;
}

export const CHALLENGE_DEFINITIONS: readonly ChallengeDef[] = [
  {
    id: "discover-three-landmarks",
    version: 1,
    title: "Cartographer of Greenvalley",
    description: "Discover 3 major landmarks across the public realm.",
    kind: "landmark_discovery",
    targetCount: 3,
    xpReward: 100,
  },
  {
    id: "gather-ten-crystals",
    version: 1,
    title: "Crystal Harvester",
    description: "Gather 10 rare gems or elemental stones from world nodes.",
    kind: "gather_crystal",
    targetCount: 10,
    xpReward: 100,
  },
];

export interface PlayerChallengeView {
  challengeId: string;
  version: number;
  title: string;
  description: string;
  kind: ChallengeDef["kind"];
  progress: number;
  targetCount: number;
  completed: boolean;
  xpReward: number;
}

// ---- 4. Chat, Emotes & Moderation (Task 5) ----

export const EMOTE_IDS = [
  "wave",
  "bow",
  "cheer",
  "taunt",
  "shield_salute",
] as const;
export type EmoteId = (typeof EMOTE_IDS)[number];

export const EMOTE_LABELS: Record<EmoteId, string> = {
  wave: "waves warmly",
  bow: "bows with respect",
  cheer: "cheers in triumph",
  taunt: "beckons a challenge",
  shield_salute: "salutes with raised guard",
};

export const CHAT_MAX_LENGTH = 240;
export const CHAT_RATE_WINDOW_MS = 10_000;
export const CHAT_RATE_MAX_MESSAGES = 5;
export const EMOTE_COOLDOWN_MS = 2_000;

/**
 * Strip control chars and neutralize HTML/script markup so chat messages
 * are guaranteed inert plain text when stored or rendered.
 */
export function sanitizeChatText(input: string): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/</g, "‹")
    .replace(/>/g, "›")
    .trim()
    .slice(0, CHAT_MAX_LENGTH);
}

export interface ChatMessageEvent {
  messageId: string;
  roomId: string;
  channel: "room" | "spectator";
  senderId: string;
  senderUsername: string;
  text: string;
  sentAt: number;
}

export interface EmotePlayEvent {
  roomId: string;
  senderId: string;
  senderUsername: string;
  emoteId: EmoteId;
  label: string;
  sentAt: number;
}

// ---- 5. Seasonal Elo Leaderboards, Matchmaking & Achievements (Task 5) ----

export const CURRENT_SEASON_ID = "season-1";
export const CURRENT_SEASON_NAME = "Season 1: Ember Awakening";
export const INITIAL_ELO_RATING = 1000;
export const ELO_K_FACTOR = 24;

export function computeEloUpdate(
  ratingA: number,
  ratingB: number,
  scoreA: 0 | 0.5 | 1,
): {
  nextA: number;
  nextB: number;
  deltaA: number;
  deltaB: number;
} {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  const expectedB = 1 - expectedA;
  const scoreB = 1 - scoreA;
  const deltaA = Math.round(ELO_K_FACTOR * (scoreA - expectedA));
  const deltaB = Math.round(ELO_K_FACTOR * (scoreB - expectedB));
  return {
    nextA: Math.max(100, ratingA + deltaA),
    nextB: Math.max(100, ratingB + deltaB),
    deltaA,
    deltaB,
  };
}

export const ACHIEVEMENT_IDS = [
  "first_duel_win",
  "first_survival_win",
  "explorer_complete",
  "ranked_contender",
  "master_crafter",
] as const;
export type AchievementId = (typeof ACHIEVEMENT_IDS)[number];

export interface AchievementDef {
  id: AchievementId;
  title: string;
  description: string;
}

export const ACHIEVEMENT_DEFINITIONS: Record<AchievementId, AchievementDef> = {
  first_duel_win: {
    id: "first_duel_win",
    title: "First Blood",
    description: "Win your first verified 1v1 arena duel.",
  },
  first_survival_win: {
    id: "first_survival_win",
    title: "Last Adventurer Standing",
    description: "Claim victory in a private survival elimination match.",
  },
  explorer_complete: {
    id: "explorer_complete",
    title: "Realm Cartographer",
    description: "Complete a verified public exploration challenge.",
  },
  ranked_contender: {
    id: "ranked_contender",
    title: "Ranked Contender",
    description: "Reach 1012+ Elo rating in normalized ranked arena duels.",
  },
  master_crafter: {
    id: "master_crafter",
    title: "Master Artisan",
    description: "Forge or upgrade equipment at the crafting table.",
  },
};

// ---- 6. Phase 6 Realtime & HTTP Schemas ----

export const skillUnlockSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    skillId: z.enum(SKILL_IDS),
    expectedProgressionRevision: z.number().int().nonnegative(),
  })
  .strict();
export type SkillUnlockCommand = z.infer<typeof skillUnlockSchema>;

export const abilityEquipSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    slot: z.enum(["Q", "R"]),
    abilityId: z.enum(ABILITY_IDS).nullable(),
    expectedProgressionRevision: z.number().int().nonnegative(),
  })
  .strict();
export type AbilityEquipCommand = z.infer<typeof abilityEquipSchema>;

export const craftRequestSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    recipeId: z.string().trim().min(1).max(64),
    count: z.number().int().min(1).max(20).default(1),
    expectedRevision: z.number().int().nonnegative(),
    targetItemInstanceId: z.uuid().optional(),
    sourceItemInstanceId: z.uuid().optional(),
  })
  .strict();
export type CraftRequestCommand = z.infer<typeof craftRequestSchema>;

export const chatSendSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    text: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
    channel: z.enum(["room", "spectator"]).default("room"),
  })
  .strict();
export type ChatSendCommand = z.infer<typeof chatSendSchema>;

export const emotePlaySchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    emoteId: z.enum(EMOTE_IDS),
  })
  .strict();
export type EmotePlayCommand = z.infer<typeof emotePlaySchema>;

export const matchmakingTicketSchema = z
  .object({
    mode: z.enum(["ranked_arena", "public"]).default("ranked_arena"),
    region: z.literal("local").default("local"),
    contentVersion: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

export const moderationReportSchema = z
  .object({
    requestId: z.uuid(),
    targetUserId: z.uuid(),
    roomId: z.string().trim().min(1).max(64).optional(),
    messageId: z.string().trim().min(1).max(64).optional(),
    reason: z.string().trim().min(3).max(240),
  })
  .strict();

export const socialBlockSchema = z
  .object({
    targetUserId: z.uuid(),
  })
  .strict();

export const leaderboardQuerySchema = z
  .object({
    mode: z.enum(["ranked", "public", "survival", "tdm"]).default("ranked"),
    season: z.string().trim().min(1).max(64).default(CURRENT_SEASON_ID),
    cursor: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
