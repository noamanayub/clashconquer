import { z } from "zod";
import { appearanceSchema, PROTOCOL_VERSION } from "./index.ts";
import type { MotionState } from "./motion.ts";

export const RECONNECT_SECONDS = 30;
export const MAX_PLAYERS = 10;
export const VIEW_DISTANCE = 60;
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
export const configureSchema = commandSchema
  .extend({
    expectedRevision: z.number().int().nonnegative(),
    config: roomConfigSchema,
  })
  .strict();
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
  id: string;
  username: string;
  appearance: z.infer<typeof appearanceSchema>;
  connected: boolean;
  x: number;
  y: number;
  z: number;
  facing: number;
  animation: MotionState["animation"];
}
export interface WorldSnapshot {
  kind: "world";
  protocolVersion: number;
  roomId: string;
  serverTick: number;
  serverTime: number;
  locationRevision: string;
  userId: string;
  self: MotionState;
  lastProcessedInputSeq: number;
  players: PublicPlayer[];
  population: number;
  region: "local";
}
export interface LobbyMember {
  id: string;
  username: string;
  appearance: z.infer<typeof appearanceSchema>;
  connected: boolean;
  ready: boolean;
  joinedAt: number;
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
  startAvailable: false;
}
export type RoomSnapshot = WorldSnapshot | LobbySnapshot;
export interface CurrentSession {
  roomId: string;
  mode: "public" | "lobby";
  connected: boolean;
  reconnectUntil: number | null;
  locationRevision: string;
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
