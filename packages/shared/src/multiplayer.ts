import { z } from "zod";
import {
  appearanceSchema,
  PROTOCOL_VERSION,
  type Appearance,
  type PlayerProgression,
} from "./index.ts";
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
export const roomConfigSchema = z
  .object({
    name: z.string().trim().min(3).max(40),
    capacity: z.number().int().min(2).max(MAX_PLAYERS),
    encounter: z.enum(["automatic", "accepted"]),
    zoneEnabled: z.literal(false).default(false),
  })
  .strict();
export type PrivateRoomConfig = z.infer<typeof roomConfigSchema>;
export const admitSchema = z
  .object({
    mode: z.enum(["public", "lobby"]),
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
        doors: z.number().int().min(0).max(2147483647).optional(),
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
export interface PublicPlayer {
  wantedStars?: number;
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
  role: "WINNER" | "ELIMINATED" | "SPECTATOR";
  duelWins: number;
  damageDealt: number;
  eliminationReason: string | null;
  sourceOutcomeIds: string[];
}

export interface MatchResultEvent {
  matchId: string;
  roomId: string;
  status: "winner" | "no_winner" | "aborted";
  winnerId: string | null;
  winnerUsername: string | null;
  reason:
    | "last_survivor"
    | "all_eliminated"
    | "deadline_settlement"
    | "aborted";
  durationSeconds: number;
  seedCommitment: string;
  seedReveal: string;
  standings: MatchStandingEntry[];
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
  progression?: PlayerProgression;
  groundDrops?: GroundDropView[];
  activeChallenge?: DuelOfferedEvent | null;
  prepare?: DuelPrepareEvent | null;
  lastArenaResult?: ArenaResultEvent | null;
  returnImmuneUntil?: number | null;
  penaltyUntil?: number | null;
  survival?: SurvivalState | null;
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
}
export type RoomSnapshot = WorldSnapshot | ArenaSnapshot | LobbySnapshot;
export interface CurrentSession {
  roomId: string;
  mode: "public" | "lobby";
  connected: boolean;
  reconnectUntil: number | null;
  locationRevision: string;
  locationState?: DuelLocationState;
  duelId?: string | null;
}
export interface RoomSummary {
  roomId: string;
  mode: "public" | "lobby";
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
