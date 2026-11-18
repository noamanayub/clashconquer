import { randomInt, randomUUID } from "node:crypto";
import { Server, matchMaker, type Client } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  appearanceSchema,
  CONTENT_VERSION,
  MOVE,
  OBSTACLES,
  SPAWN,
  type Appearance,
} from "@clash/shared";
import {
  RECONNECT_SECONDS,
  type CurrentSession,
  type PrivateRoomConfig,
  type RoomSummary,
  type WorldInput,
} from "@clash/shared/multiplayer";
import type { Config } from "../config.js";
import { digest, token } from "../security.js";
import { HttpError } from "../http-error.js";
import { initializePhysics } from "./physics.js";
import { LobbyRoom, PublicWorldRoom, type SessionRoom } from "./rooms.js";
type SeatReservation = Awaited<ReturnType<typeof matchMaker.joinById>>;

export interface Lease {
  userId: string;
  authSessionId: string;
  authExpiresAt: number;
  username: string;
  appearance: Appearance;
  mode: "public" | "lobby";
  roomId: string;
  generation: string;
  clientId: string;
  ticket: string;
  ticketUntil: number;
  connected: boolean;
  reconnectUntil: number | null;
  revoked: boolean;
  ready: boolean;
  joinedAt: number;
  lastInputSeq: number;
  lastQueuedSeq: number;
  inputs: WorldInput[];
  client?: Client;
  closing?: Promise<void>;
}
const positionSchema = z.object({
  x: z.number().min(-MOVE.bounds).max(MOVE.bounds),
  y: z.number().min(-1).max(8),
  z: z.number().min(-MOVE.bounds).max(MOVE.bounds),
});
export class MultiplayerService {
  readonly rooms = new Map<string, SessionRoom>();
  readonly leases = new Map<string, Lease>();
  readonly tickets = new Map<string, Lease>();
  readonly codes = new Map<string, string>();
  readonly presence = new Map<string, number>();
  readonly creationKey = token();
  private gameServer?: Server;
  private timer?: NodeJS.Timeout;
  private validating = false;
  private publicAdmission: Promise<unknown> = Promise.resolve();
  private stopping = false;
  readonly graceSeconds = RECONNECT_SECONDS;
  constructor(
    readonly prisma: PrismaClient,
    readonly config: Config,
  ) {}
  async start() {
    if (this.gameServer) return;
    await initializePhysics();
    await this.prisma.roomConfig.updateMany({
      where: { status: "lobby" },
      data: { status: "closed" },
    });
    const transport = new WebSocketTransport({
      maxPayload: 4096,
      pingInterval: 3000,
      pingMaxRetries: 3,
      verifyClient: (info: { origin: string }) =>
        info.origin === this.config.APP_ORIGIN,
    });
    matchMaker.controller.exposedMethods = ["reconnect"];
    matchMaker.controller.standardHttpStatus = true;
    const server = new Server({
      transport,
      greet: false,
      gracefullyShutdown: false,
      auth: false,
    });
    server.define("public_world", PublicWorldRoom, {
      service: this,
      creationKey: this.creationKey,
    });
    server.define("private_lobby", LobbyRoom, {
      service: this,
      creationKey: this.creationKey,
    });
    await server.listen(this.config.GAME_PORT, this.config.HOST);
    this.gameServer = server;
    this.timer = setInterval(() => {
      void this.sweep().catch(() => {});
    }, 1000);
    this.timer.unref();
  }
  touch(userId: string) {
    this.presence.set(userId, Date.now() + 45000);
  }
  online(userId: string) {
    return (
      (this.presence.get(userId) ?? 0) > Date.now() ||
      this.leases.get(userId)?.connected === true
    );
  }
  current(userId: string): CurrentSession | null {
    const l = this.leases.get(userId);
    return !l || l.revoked
      ? null
      : {
          roomId: l.roomId,
          mode: l.mode,
          connected: l.connected,
          reconnectUntil: l.connected
            ? null
            : (l.reconnectUntil ?? l.ticketUntil),
          locationRevision: l.generation,
        };
  }
  list(userId: string): RoomSummary[] {
    return [...this.rooms.values()]
      .filter((r) => r.mode === "public" || r.members.has(userId))
      .map((r) => ({
        roomId: r.roomId,
        mode: r.mode,
        name: r.mode === "public" ? "Greenvalley" : r.config!.name,
        population: this.occupancy(r.roomId),
        capacity: r.maxClients,
        region: "local",
      }));
  }
  occupancy(roomId: string) {
    return [...this.leases.values()].filter(
      (l) => !l.revoked && l.roomId === roomId,
    ).length;
  }
  private ensureAvailable(userId: string) {
    if (!this.gameServer || this.stopping)
      throw new HttpError(
        503,
        "REALM_UNAVAILABLE",
        "The realm is not ready. Please try again.",
      );
    if (this.leases.has(userId))
      throw new HttpError(
        409,
        "SESSION_ACTIVE",
        "You already have a world or lobby session. Resume it or leave it first.",
      );
  }
  async createLobby(
    userId: string,
    authSessionId: string,
    config: PrivateRoomConfig,
  ) {
    this.ensureAvailable(userId);
    // Reserve identity before any asynchronous operation, including room creation.
    const lease = await this.reserveIdentity(userId, authSessionId, "lobby");
    let roomId = "";
    try {
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let code = "";
      do {
        code = Array.from(
          { length: 8 },
          () => alphabet[randomInt(alphabet.length)],
        ).join("");
      } while (this.codes.has(digest(code)));
      const room = await matchMaker.createRoom("private_lobby", {
        config,
        ownerId: userId,
        code,
      });
      roomId = room.roomId;
      await this.prisma.roomConfig.create({
        data: {
          id: roomId,
          ownerId: userId,
          codeHash: digest(code),
          ...config,
        },
      });
      this.codes.set(digest(code), roomId);
      return await this.reserveSeat(lease, roomId);
    } catch (error) {
      await this.release(lease);
      if (roomId) await this.rooms.get(roomId)?.disconnect();
      throw error;
    }
  }
  async admit(
    userId: string,
    authSessionId: string,
    mode: "public" | "lobby",
    roomId?: string,
    invited = false,
  ) {
    this.ensureAvailable(userId);
    const lease = await this.reserveIdentity(userId, authSessionId, mode);
    try {
      if (mode === "lobby") {
        if (!invited)
          throw new HttpError(
            403,
            "INVITATION_REQUIRED",
            "Join private rooms with their invitation code.",
          );
        const target = roomId ? this.rooms.get(roomId) : undefined;
        if (!target || target.mode !== "lobby")
          throw new HttpError(
            404,
            "ROOM_EXPIRED",
            "That private room has expired. Ask for a new invitation.",
          );
        return await this.reserveSeat(lease, target.roomId);
      }
      // Serialize shard allocation so simultaneous first joins cannot create duplicate empty shards.
      const admission = this.publicAdmission.then(async () => {
        let target = [...this.rooms.values()].find(
          (r) => r.mode === "public" && this.occupancy(r.roomId) < r.maxClients,
        );
        if (!target) {
          const room = await matchMaker.createRoom("public_world", {});
          target = this.rooms.get(room.roomId);
        }
        if (!target)
          throw new HttpError(
            503,
            "REALM_UNAVAILABLE",
            "The world could not be opened.",
          );
        return this.reserveSeat(lease, target.roomId);
      });
      this.publicAdmission = admission.catch(() => {});
      return await admission;
    } catch (error) {
      await this.release(lease);
      throw error;
    }
  }
  async joinCode(userId: string, authSessionId: string, code: string) {
    const roomId = this.codes.get(digest(code));
    if (!roomId)
      throw new HttpError(
        404,
        "ROOM_EXPIRED",
        "That invitation is invalid or has expired.",
      );
    return this.admit(userId, authSessionId, "lobby", roomId, true);
  }
  private async reserveIdentity(
    userId: string,
    authSessionId: string,
    mode: Lease["mode"],
  ): Promise<Lease> {
    const lease: Lease = {
      userId,
      authSessionId,
      authExpiresAt: 0,
      username: "",
      appearance: { cape: "crimson", hair: "ember", skin: "sunlit" },
      mode,
      roomId: "",
      generation: randomUUID(),
      clientId: "",
      ticket: token(),
      ticketUntil: Date.now() + 30000,
      connected: false,
      reconnectUntil: null,
      revoked: false,
      ready: false,
      joinedAt: Date.now(),
      lastInputSeq: 0,
      lastQueuedSeq: 0,
      inputs: [],
    };
    this.leases.set(userId, lease);
    try {
      const session = await this.prisma.authSession.findUnique({
        where: { id: authSessionId },
        include: { user: { include: { profile: true } } },
      });
      if (
        !session ||
        session.userId !== userId ||
        session.revokedAt ||
        session.expiresAt <= new Date() ||
        !session.user.profile
      )
        throw new HttpError(
          401,
          "UNAUTHENTICATED",
          "Sign in again to enter the world.",
        );
      lease.username = session.user.username;
      lease.appearance = appearanceSchema.parse(
        session.user.profile.appearance,
      );
      lease.authExpiresAt = session.expiresAt.getTime();
      return lease;
    } catch (error) {
      this.leases.delete(userId);
      throw error;
    }
  }
  private async reserveSeat(
    lease: Lease,
    roomId: string,
  ): Promise<{
    reservation: SeatReservation;
    roomId: string;
    mode: Lease["mode"];
    locationRevision: string;
  }> {
    const room = this.rooms.get(roomId);
    if (!room || this.occupancy(roomId) >= room.maxClients)
      throw new HttpError(
        409,
        "ROOM_FULL",
        "That room is full, including reserved reconnect seats.",
      );
    lease.roomId = roomId;
    this.tickets.set(lease.ticket, lease);
    try {
      const reservation = await matchMaker.joinById(roomId, {
        ticket: lease.ticket,
        contentVersion: CONTENT_VERSION,
      });
      lease.clientId = reservation.sessionId;
      return {
        reservation,
        roomId,
        mode: lease.mode,
        locationRevision: lease.generation,
      };
    } catch (error) {
      this.tickets.delete(lease.ticket);
      if (error instanceof HttpError) throw error;
      throw new HttpError(
        409,
        "ROOM_FULL",
        "The last seat was just taken. Please try again.",
      );
    }
  }
  async consumeTicket(
    ticket: unknown,
    roomId: string,
    clientId: string,
  ): Promise<Lease> {
    if (typeof ticket !== "string")
      throw new Error("Admission ticket required.");
    const lease = this.tickets.get(ticket);
    if (
      !lease ||
      lease.revoked ||
      lease.ticketUntil < Date.now() ||
      lease.roomId !== roomId ||
      lease.clientId !== clientId ||
      this.leases.get(lease.userId) !== lease
    )
      throw new Error("Admission ticket expired or already used.");
    this.tickets.delete(ticket);
    if (!(await this.authorized(lease))) {
      await this.release(lease);
      throw new Error("Account session expired.");
    }
    return lease;
  }
  async authorized(lease: Lease) {
    const session = await this.prisma.authSession.findUnique({
      where: { id: lease.authSessionId },
    });
    return (
      !!session &&
      !session.revokedAt &&
      session.userId === lease.userId &&
      session.expiresAt > new Date() &&
      !lease.revoked
    );
  }
  async loadPosition(lease: Lease, index: number) {
    const spawn = {
      x: index % 2 ? 1.2 : -1.2,
      y: SPAWN[1],
      z: SPAWN[2] + Math.floor(index / 2) * 2,
    };
    const saved = await this.prisma.worldSave.upsert({
      where: { userId: lease.userId },
      create: {
        userId: lease.userId,
        position: spawn,
        contentVersion: CONTENT_VERSION,
        generation: lease.generation,
      },
      update: { generation: lease.generation },
    });
    const parsed = positionSchema.safeParse(saved.position);
    if (saved.contentVersion !== CONTENT_VERSION || !parsed.success)
      return spawn;
    if (
      OBSTACLES.some(
        (o) =>
          Math.abs(parsed.data.x - o.position[0]) < o.size[0] / 2 + 0.3 &&
          Math.abs(parsed.data.z - o.position[2]) < o.size[2] / 2 + 0.3 &&
          Math.abs(parsed.data.y - o.position[1]) < o.size[1] / 2 + 0.9,
      )
    )
      return spawn;
    return parsed.data;
  }
  async savePosition(
    lease: Lease,
    position: { x: number; y: number; z: number },
  ) {
    await this.prisma.worldSave.updateMany({
      where: { userId: lease.userId, generation: lease.generation },
      data: {
        position: { x: position.x, y: position.y, z: position.z },
        contentVersion: CONTENT_VERSION,
      },
    });
  }
  async reconnected(lease: Lease) {
    lease.generation = randomUUID();
    lease.inputs = [];
    lease.lastQueuedSeq = lease.lastInputSeq;
    lease.connected = true;
    lease.reconnectUntil = null;
    this.touch(lease.userId);
    if (lease.mode === "public")
      await this.prisma.worldSave.updateMany({
        where: { userId: lease.userId },
        data: { generation: lease.generation },
      });
  }
  async release(lease: Lease) {
    this.tickets.delete(lease.ticket);
    if (this.leases.get(lease.userId) === lease)
      this.leases.delete(lease.userId);
    lease.revoked = true;
  }
  async leave(userId: string) {
    const lease = this.leases.get(userId);
    if (!lease) return;
    lease.revoked = true;
    lease.client?.send("session.revoked", { reason: "You left this session." });
    lease.client?.leave(4000);
    const room = this.rooms.get(lease.roomId);
    if (room) await room.removeMember(lease);
    else await this.release(lease);
  }
  async revokeUser(userId: string) {
    await this.leave(userId);
    this.presence.delete(userId);
  }
  async revokeSession(sessionId: string) {
    for (const l of this.leases.values())
      if (l.authSessionId === sessionId) await this.revokeUser(l.userId);
  }
  async updateLobby(
    room: LobbyRoom,
    config: PrivateRoomConfig,
    expectedRevision: number,
  ) {
    const result = await this.prisma.roomConfig.updateMany({
      where: { id: room.roomId, status: "lobby", revision: expectedRevision },
      data: { ...config, revision: { increment: 1 } },
    });
    if (result.count !== 1)
      throw new HttpError(
        409,
        "STALE_REVISION",
        "Room settings changed. Please try again.",
      );
  }
  async ownerChanged(roomId: string, ownerId: string) {
    await this.prisma.roomConfig.updateMany({
      where: { id: roomId, status: "lobby" },
      data: { ownerId },
    });
  }
  async roomClosed(room: SessionRoom) {
    this.rooms.delete(room.roomId);
    if (room.mode === "lobby") {
      this.codes.delete(digest((room as LobbyRoom).code));
      await this.prisma.roomConfig.updateMany({
        where: { id: room.roomId },
        data: { status: "closed" },
      });
    }
  }
  private async sweep() {
    for (const [id, until] of this.presence)
      if (until < Date.now()) this.presence.delete(id);
    for (const l of [...this.leases.values()])
      if (
        !l.connected &&
        l.reconnectUntil === null &&
        l.ticketUntil < Date.now()
      )
        await this.leave(l.userId);
    if (this.validating) return;
    this.validating = true;
    try {
      const leases = [...this.leases.values()];
      if (!leases.length) return;
      const sessions = await this.prisma.authSession.findMany({
        where: {
          id: { in: leases.map((l) => l.authSessionId) },
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      const valid = new Set(sessions.map((s) => s.id));
      for (const l of leases)
        if (!valid.has(l.authSessionId)) await this.revokeUser(l.userId);
    } finally {
      this.validating = false;
    }
  }
  async close() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    if (this.gameServer) {
      for (const l of [...this.leases.values()]) await this.leave(l.userId);
      await this.gameServer.gracefullyShutdown(false);
      this.gameServer = undefined;
    }
    this.presence.clear();
  }
}
