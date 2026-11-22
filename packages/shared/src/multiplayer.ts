import { z } from "zod";
import {
  appearanceSchema,
  type Appearance,
  type ChatMessageEvent,
  type EmotePlayEvent,
  type PlayerChallengeView,
  type PlayerProgression,
  type SurvivalZoneSnapshot,
} from "./index.ts";
import { ABILITY_IDS } from "./expansion.ts";
import { PROTOCOL_VERSION } from "./protocol.ts";
import { DOOR_WORD_COUNT } from "./buildings.ts";
export {
  abilityEquipSchema,
  chatSendSchema,
  craftRequestSchema,
  emotePlaySchema,
  leaderboardQuerySchema,
  matchmakingTicketSchema,
  moderationReportSchema,
  skillUnlockSchema,
  socialBlockSchema,
  type AbilityEquipCommand,
  type ChatMessageEvent,
  type ChatSendCommand,
  type CraftRequestCommand,
  type EmotePlayCommand,
  type EmotePlayEvent,
  type PlayerChallengeView,
  type SkillUnlockCommand,
  type SurvivalZoneSnapshot,
} from "./expansion.ts";
import {
  CRAFTING_CELL_COUNT,
  EQUIPMENT_SLOT_NAMES,
  INVENTORY_SLOTS,
  ITEM_IDS,
  type GroundDropView,
  type InventorySnapshot,
  type LoadoutStats,
  type PlayerVitals,
  type PublicEquippedItems,
  type WorldNodeState,
} from "./inventory.ts";
export type { GroundDropView };
import type {
  ArenaSimState,
  DuelLocationState,
  DuelOutcomeReason,
} from "./combat.ts";
import type { MotionState } from "./motion.ts";

export const RECONNECT_SECONDS = 30;
export const MAX_PLAYERS = 10;
export const MAX_SPECTATORS = 10;
export const VIEW_DISTANCE = 60;
export const SURVIVAL_COUNTDOWN_MS = 1500;
export const SURVIVAL_DEADLINE_MS = 15 * 60 * 1000;
export const AUTO_ENCOUNTER_RANGE = 3.0;
export const AUTO_ENCOUNTER_DWELL_MS = 1000;
export const FINAL_DUEL_WARNING_MS = 3000;
export const SPECTATOR_DELAY_MS = 3000;
export const TDM_ROUND_DURATION_MS = 5 * 60 * 1000;
export const TDM_SCORE_LIMIT = 20;
export const TDM_RESPAWN_MS = 3000;
export const TDM_SPAWN_PROTECTION_MS = 2000;
export const TDM_MIN_TEAM_SIZE = 2;
export const TDM_MAX_TEAM_SIZE = 5;
export const TDM_MELEE_RANGE = 2.6;
export const TDM_MAP_HALF = 24;
export type TdmTeamId = "alpha" | "bravo";
export const TDM_TEAM_SPAWNS: Record<
  TdmTeamId,
  readonly { x: number; y: number; z: number; facing: number }[]
> = {
  alpha: [
    { x: -16, y: 1.1, z: -6, facing: Math.PI / 2 },
    { x: -16, y: 1.1, z: -3, facing: Math.PI / 2 },
    { x: -16, y: 1.1, z: 0, facing: Math.PI / 2 },
    { x: -16, y: 1.1, z: 3, facing: Math.PI / 2 },
    { x: -16, y: 1.1, z: 6, facing: Math.PI / 2 },
  ],
  bravo: [
    { x: 16, y: 1.1, z: -6, facing: -Math.PI / 2 },
    { x: 16, y: 1.1, z: -3, facing: -Math.PI / 2 },
    { x: 16, y: 1.1, z: 0, facing: -Math.PI / 2 },
    { x: 16, y: 1.1, z: 3, facing: -Math.PI / 2 },
    { x: 16, y: 1.1, z: 6, facing: -Math.PI / 2 },
  ],
};
export const roomConfigSchema = z
  .object({
    name: z.string().trim().min(3).max(40),
    capacity: z.number().int().min(2).max(MAX_PLAYERS),
    encounter: z.enum(["automatic", "accepted"]),
    zoneEnabled: z.boolean().default(false),
    mode: z.enum(["survival", "tdm"]).optional(),
  })
  .strict();
export type PrivateRoomConfig = z.infer<typeof roomConfigSchema>;
export const admitSchema = z
  .object({
    mode: z.enum(["public", "lobby", "tdm"]),
    roomId: z.string().max(64).optional(),
    contentVersion: z.string().max(64),
    region: z.literal("local").default("local"),
  })
  .strict();
export const roomJoinSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z2-9]{8}$/),
  })
  .strict();
const doorWordSchema = z.number().int().min(0).max(2147483647);
export const worldInputSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    locationRevision: z.uuid(),
    inputSeq: z.number().int().min(1).max(2147483647),
    input: z
      .object({
        forward: z.number().int().min(-1).max(1),
        right: z.number().int().min(-1).max(1),
        yaw: z.number().min(-100000).max(100000),
        sprint: z.boolean(),
        jump: z.boolean(),
        dodge: z.boolean(),
        walk: z.boolean(),
        block: z.boolean().optional(),
        doors: z.union([doorWordSchema, z.array(doorWordSchema).min(1).max(DOOR_WORD_COUNT)]).optional(),
      })
      .strict(),
  })
  .strict();
export type WorldInput = z.infer<typeof worldInputSchema>;
export const commandSchema = z.object({
  requestId: z.uuid(),
  locationRevision: z.uuid(),
});
export const readySchema = commandSchema
  .extend({ ready: z.boolean() })
  .strict();
export const lobbyStartSchema = commandSchema
  .extend({
    protocolVersion: z.literal(PROTOCOL_VERSION).optional(),
  })
  .strict();
export const lobbyResetSchema = commandSchema
  .extend({
    protocolVersion: z.literal(PROTOCOL_VERSION).optional(),
  })
  .strict();
export const spectateSelectSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    participantId: z.uuid(),
  })
  .strict();
export type SpectateSelectCommand = z.infer<typeof spectateSelectSchema>;
export const configureSchema = commandSchema
  .extend({
    expectedRevision: z.number().int().nonnegative(),
    config: roomConfigSchema,
  })
  .strict();
export const worldInteractSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    entityId: z.string().trim().min(1).max(64),
    expectedInventoryRevision: z.number().int().nonnegative(),
  })
  .strict();
export type WorldInteractCommand = z.infer<typeof worldInteractSchema>;

export const inventoryMoveSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    fromSlot: z.number().int().min(0).max(INVENTORY_SLOTS - 1),
    toSlot: z.number().int().min(0).max(INVENTORY_SLOTS - 1),
    quantity: z.number().int().min(1).max(99),
    expectedRevision: z.number().int().nonnegative(),
    fromContainerId: z.uuid().optional(),
    toContainerId: z.uuid().optional(),
    expectedToRevision: z.number().int().nonnegative().optional(),
  })
  .strict();
export type InventoryMoveCommand = z.infer<typeof inventoryMoveSchema>;

export const equipmentSetSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    equipmentSlot: z.enum(EQUIPMENT_SLOT_NAMES),
    itemInstanceId: z.uuid().nullable(),
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();
export type EquipmentSetCommand = z.infer<typeof equipmentSetSchema>;

export const inventoryCraftSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    cells: z.array(z.enum(ITEM_IDS).nullable()).length(CRAFTING_CELL_COUNT),
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();
export type InventoryCraftCommand = z.infer<typeof inventoryCraftSchema>;

export const inventoryCombineSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    targetStackId: z.uuid(),
    sourceStackId: z.uuid(),
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();
export type InventoryCombineCommand = z.infer<typeof inventoryCombineSchema>;

export const inventoryDropSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    stackId: z.uuid(),
    quantity: z.number().int().min(1).max(99),
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();
export type InventoryDropCommand = z.infer<typeof inventoryDropSchema>;

export const groundPickupSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    dropId: z.uuid(),
  })
  .strict();
export type GroundPickupCommand = z.infer<typeof groundPickupSchema>;

export const itemConsumeSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    stackId: z.uuid(),
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();
export type ItemConsumeCommand = z.infer<typeof itemConsumeSchema>;

export const duelChallengeSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    targetUserId: z.uuid(),
  })
  .strict();
export type DuelChallengeCommand = z.infer<typeof duelChallengeSchema>;

export const duelRespondSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    challengeId: z.uuid(),
    accept: z.boolean(),
  })
  .strict();
export type DuelRespondCommand = z.infer<typeof duelRespondSchema>;

export const arenaReadySchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    duelId: z.uuid(),
    contentVersion: z.string().trim().min(1).max(64),
  })
  .strict();
export type ArenaReadyCommand = z.infer<typeof arenaReadySchema>;

export const arenaInputSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    locationRevision: z.uuid(),
    duelId: z.uuid(),
    inputSeq: z.number().int().min(1).max(2147483647),
    input: z
      .object({
        horizontalAxis: z.number().int().min(-1).max(1),
        jump: z.boolean(),
        punch: z.boolean(),
        kick: z.boolean(),
        block: z.boolean(),
        dodge: z.boolean(),
        abilityId: z.enum(ABILITY_IDS).nullable().optional(),
      })
      .strict(),
  })
  .strict();
export type ArenaInputCommand = z.infer<typeof arenaInputSchema>;

export interface DuelOfferedEvent {
  challengeId: string;
  challengerId: string;
  challengerUsername: string;
  targetUserId: string;
  targetUsername: string;
  expiresAt: number;
}
export interface DuelPrepareEvent {
  duelId: string;
  opponent: {
    id: string;
    username: string;
    appearance: Appearance;
    equipment: PublicEquippedItems;
    stats: LoadoutStats;
  };
  readinessDeadline: number;
  loadoutRevision: number;
  stats: LoadoutStats;
  seedCommitment: string;
}
export interface LocationChangedEvent {
  mode: "public" | "arena" | "survival" | "spectator" | "lobby";
  roomId: string;
  matchId?: string;
  duelId?: string;
  locationRevision: string;
  spawn?: { x: number; y: number; z: number };
}
export interface ArenaResultEvent {
  outcomeId: string;
  duelId: string;
  reason: DuelOutcomeReason;
  winnerId: string | null;
  winnerUsername: string | null;
  loserId: string | null;
  loserUsername: string | null;
  rewardStatus: "pending" | "committed";
  xpGranted: number;
  roundSeconds: number;
  seedCommitment: string;
  seedReveal: string;
  summary: {
    fighterA: {
      userId: string;
      username: string;
      hp: number;
      damageDealt: number;
    };
    fighterB: {
      userId: string;
      username: string;
      hp: number;
      damageDealt: number;
    };
  };
}

export interface CommandAck {
  requestId: string;
  ok: true;
  code?: string;
  resultingRevision?: number;
  serverTick?: number;
}
export interface CommandError {
  requestId?: string;
  ok?: false;
  code: string;
  message: string;
  serverTick?: number;
}

export const friendRequestSchema = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{2,19}$/),
  })
  .strict();
export const friendRespondSchema = z.object({ accept: z.boolean() }).strict();
export const tdmReadySchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION).optional(),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    ready: z.boolean(),
    team: z.enum(["alpha", "bravo"]).optional(),
  })
  .strict();
export type TdmReadyCommand = z.infer<typeof tdmReadySchema>;

export const tdmTeamSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION).optional(),
    requestId: z.uuid(),
    locationRevision: z.uuid(),
    team: z.enum(["alpha", "bravo"]),
  })
  .strict();
export type TdmTeamCommand = z.infer<typeof tdmTeamSchema>;

export const tdmInputSchema = z
  .object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    locationRevision: z.uuid(),
    inputSeq: z.number().int().min(1).max(2147483647),
    input: z
      .object({
        forward: z.number().int().min(-1).max(1),
        right: z.number().int().min(-1).max(1),
        yaw: z.number().min(-100000).max(100000),
        sprint: z.boolean().optional(),
        jump: z.boolean().optional(),
        dodge: z.boolean().optional(),
        walk: z.boolean().optional(),
        punch: z.boolean().optional(),
        kick: z.boolean().optional(),
        block: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();
export type TdmInputCommand = z.infer<typeof tdmInputSchema>;

export interface PublicPlayer {
  wantedStars?: number;
  restingBedId?: string;
  id: string;
  username: string;
  appearance: z.infer<typeof appearanceSchema>;
  connected: boolean;
  x: number;
  y: number;
  z: number;
  facing: number;
  animation: MotionState["animation"];
  hp: number;
  maxHp: number;
  equipment: PublicEquippedItems;
  inDuel?: boolean;
  team?: TdmTeamId;
  alive?: boolean;
  respawnAt?: number | null;
  spawnProtectedUntil?: number | null;
}
export type SurvivalMatchStatus =
  | "LOBBY"
  | "COUNTDOWN"
  | "ACTIVE"
  | "SETTLING"
  | "FINISHED"
  | "ABORTED";

export type SurvivalParticipantRole = "ALIVE" | "ELIMINATED" | "SPECTATOR";

export interface SurvivalParticipantSummary {
  userId: string;
  username: string;
  appearance: Appearance;
  role: SurvivalParticipantRole;
  connected: boolean;
  inDuel: boolean;
  duelId: string | null;
  hp: number;
  maxHp: number;
  duelWins: number;
  damageDealt: number;
  eliminationReason: string | null;
  placement: number | null;
}

export interface MatchStandingEntry {
  userId: string;
  username: string;
  placement: number;
  role: "WINNER" | "ELIMINATED" | "SPECTATOR" | "DRAW";
  duelWins: number;
  damageDealt: number;
  eliminationReason: string | null;
  sourceOutcomeIds: string[];
  team?: TdmTeamId;
  kills?: number;
  deaths?: number;
}

export interface MatchResultEvent {
  matchId: string;
  roomId: string;
  mode?: "survival" | "tdm";
  status: "winner" | "no_winner" | "aborted" | "draw";
  winnerId: string | null;
  winnerUsername: string | null;
  winnerTeam?: TdmTeamId | null;
  scores?: {
    alpha: number;
    bravo: number;
  };
  reason:
    | "last_survivor"
    | "all_eliminated"
    | "deadline_settlement"
    | "aborted"
    | "score_limit"
    | "time_limit"
    | "time_limit_draw"
    | "simultaneous_score_draw";
  durationSeconds: number;
  seedCommitment: string;
  seedReveal: string;
  standings: MatchStandingEntry[];
}

export interface TDMParticipantSummary {
  userId: string;
  username: string;
  appearance: Appearance;
  team: TdmTeamId;
  connected: boolean;
  ready: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  respawnAt: number | null;
  spawnProtectedUntil: number | null;
}

export interface TDMState {
  matchId: string;
  status: "LOBBY" | "COUNTDOWN" | "ACTIVE" | "FINISHED" | "ABORTED";
  scoreLimit: number;
  roundDurationMs: number;
  startedAt: number | null;
  endsAt: number | null;
  scores: {
    alpha: number;
    bravo: number;
  };
  winnerTeam: TdmTeamId | "draw" | null;
  selfTeam: TdmTeamId;
  selfRespawnAt: number | null;
  selfSpawnProtectedUntil: number | null;
  participants: TDMParticipantSummary[];
  matchResult: MatchResultEvent | null;
}

export interface SpectatorProjection {
  delayedByMs: number;
  targetId: string | null;
  targetUsername: string | null;
  mode: "world" | "arena";
  arenaState: ArenaSimState | null;
}

export interface SurvivalState {
  matchId: string;
  status: SurvivalMatchStatus;
  frozenConfig: PrivateRoomConfig;
  countdownEndsAt: number | null;
  deadlineAt: number;
  aliveCount: number;
  activeArenaCount: number;
  finalDuelWarningEndsAt: number | null;
  role: SurvivalParticipantRole;
  spectatingTargetId: string | null;
  spectatorDelayMs: number;
  participants: SurvivalParticipantSummary[];
  matchResult: MatchResultEvent | null;
  zone?: SurvivalZoneSnapshot | null;
}

export interface WorldSnapshot {
  civic?: import("./civic.ts").CivicSnapshot;
  kind: "world";
  protocolVersion: number;
  roomId: string;
  serverTick: number;
  serverTime: number;
  locationRevision: string;
  locationState?: DuelLocationState;
  userId: string;
  self: MotionState;
  vitals: PlayerVitals;
  inventory: InventorySnapshot;
  storage?: InventorySnapshot | null;
  progression?: PlayerProgression;
  challenges?: PlayerChallengeView[];
  chatHistory?: ChatMessageEvent[];
  recentEmotes?: EmotePlayEvent[];
  dayTimeRatio?: number;
  groundDrops?: GroundDropView[];
  activeChallenge?: DuelOfferedEvent | null;
  prepare?: DuelPrepareEvent | null;
  lastArenaResult?: ArenaResultEvent | null;
  returnImmuneUntil?: number | null;
  penaltyUntil?: number | null;
  survival?: SurvivalState | null;
  tdm?: TDMState | null;
  spectatorProjection?: SpectatorProjection | null;
  nodes: WorldNodeState[];
  lastProcessedInputSeq: number;
  players: PublicPlayer[];
  population: number;
  capacity?: number;
  region: "local";
}
export type PublicWorldMotion = Pick<WorldSnapshot, "locationRevision" | "serverTick" | "serverTime" | "self" | "lastProcessedInputSeq"> & {
  players: [id: string, x: number, y: number, z: number, facing: number, animation: PublicPlayer["animation"]][];
  residents: [id: string, x: number, z: number, facing: number][];
};
export interface ArenaSnapshot {
  kind: "arena";
  protocolVersion: number;
  roomId: string;
  duelId: string;
  serverTick: number;
  serverTime: number;
  locationRevision: string;
  userId: string;
  state: ArenaSimState;
}
export interface LobbyMember {
  id: string;
  username: string;
  appearance: z.infer<typeof appearanceSchema>;
  connected: boolean;
  ready: boolean;
  joinedAt: number;
  role?: SurvivalParticipantRole;
  team?: TdmTeamId;
}
export interface LobbySnapshot {
  kind: "lobby";
  protocolVersion: number;
  roomId: string;
  locationRevision: string;
  userId: string;
  ownerId: string;
  revision: number;
  config: PrivateRoomConfig;
  members: LobbyMember[];
  inviteCode: string;
  startAvailable: boolean;
  matchStatus?: SurvivalMatchStatus;
  matchId?: string | null;
  countdownEndsAt?: number | null;
  matchResult?: MatchResultEvent | null;
  tdm?: TDMState | null;
}
export type RoomSnapshot = WorldSnapshot | ArenaSnapshot | LobbySnapshot;
export interface CurrentSession {
  roomId: string;
  mode: "public" | "lobby" | "tdm";
  connected: boolean;
  reconnectUntil: number | null;
  locationRevision: string;
  locationState?: DuelLocationState;
  duelId?: string | null;
}
export interface RoomSummary {
  roomId: string;
  mode: "public" | "lobby" | "tdm";
  name: string;
  population: number;
  capacity: number;
  region: "local";
}
export interface FriendSummary {
  id: string;
  username: string;
  online: boolean;
}
export interface FriendRequests {
  friends: FriendSummary[];
  incoming: { id: string; username: string }[];
  outgoing: { id: string; username: string }[];
}
