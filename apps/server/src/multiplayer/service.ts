import { randomInt, randomUUID } from "node:crypto";
import { Server, matchMaker, type Client } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { z } from "zod";
import { isAllowedOrigin } from "../origin.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  appearanceSchema,
  BASE_INVENTORY_SLOTS,
  CONTENT_VERSION,
  EMPTY_EQUIPPED_ITEMS,
  EMPTY_PUBLIC_EQUIPMENT,
  INITIAL_VITALS, loadoutVitalLimits,
  MAX_ENERGY,
  MOVE,
  OBSTACLES,
  SPAWN,
  type Appearance,
  type DuelLocationState,
  type InventorySnapshot,
  type PlayerProgression,
  type PlayerVitals,
} from "@clash/shared";
import {
  RECONNECT_SECONDS,
  type ArenaResultEvent,
  type CurrentSession,
  type PrivateRoomConfig,
  type RoomSummary,
  type WorldInput,
} from "@clash/shared/multiplayer";
import type { Config } from "../config.js";
import { digest, token } from "../security.js";
import { HttpError } from "../http-error.js";
import { initializePhysics } from "./physics.js";
import { InventoryService } from "./inventory.js";
import { LobbyRoom, PublicWorldRoom, type SessionRoom } from "./rooms.js";
type SeatReservation = Awaited<ReturnType<typeof matchMaker.joinById>>;

export interface Lease {
  civic?: import("@clash/shared").CivicSave;
  penaltyUntil?: number | null;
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
  vitals: PlayerVitals;
  inventory: InventorySnapshot;
  progression: PlayerProgression;
  locationState: DuelLocationState;
  duelId: string | null;
  unsettledDuelId: string | null;
  returnImmuneUntil: number | null;
  lastArenaResult: ArenaResultEvent | null;
  lastConsumeAt: number;
  mutationQueue: Promise<void>;
  seatCounted?: boolean;
  lastSavedKey?: string;
  client?: Client;
  closing?: Promise<void>;
}
const positionSchema = z.object({
  x: z.number().min(-MOVE.bounds).max(MOVE.bounds),
  y: z.number().min(-1).max(8),
  z: z.number().min(-MOVE.bounds).max(MOVE.bounds),
});
const vitalsSchema = z.object({
  hp: z.number().min(1).max(100000),
  stamina: z.number().min(0).max(100000),
  energy: z.number().min(0).max(MAX_ENERGY),
});
export class MultiplayerService {
  readonly rooms = new Map<string, SessionRoom>();
  readonly publicShardIds: string[] = [];
  private readonly roomOccupancy = new Map<string, number>();
  readonly leases = new Map<string, Lease>();
  readonly tickets = new Map<string, Lease>();
  readonly codes = new Map<string, string>();
  readonly presence = new Map<string, number>();
  readonly creationKey = token();
  readonly inventory: InventoryService;
  private gameServer?: Server;
  private timer?: NodeJS.Timeout;
  private validating = false;
  private lastSessionSweepAt = 0;
  private publicAdmission: Promise<unknown> = Promise.resolve();
  private stopping = false;
  readonly graceSeconds = RECONNECT_SECONDS;
  constructor(
    readonly prisma: PrismaClient,
    readonly config: Config,
  ) {
    this.inventory = new InventoryService(prisma);
  }
  async start() {
    if (this.gameServer) return;
    await initializePhysics();
    await this.inventory.ensureCatalog();
    await this.prisma.roomConfig.updateMany({
      where: { status: "lobby" },
      data: { status: "closed" },
    });
    const transport = new WebSocketTransport({
      maxPayload: 4096,
      pingInterval: 3000,
      pingMaxRetries: 3,
      verifyClient: (info: { origin: string }) =>
        isAllowedOrigin(info.origin, this.config.APP_ORIGIN, this.config.NODE_ENV === "production"),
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
          locationState: l.locationState,
          duelId: l.duelId,
        };
  }
  list(userId: string): RoomSummary[] {
    return [...this.rooms.values()]
      .filter((r) => r.mode === "public" || r.members.has(userId))
      .map((r) => ({
        roomId: r.roomId,
        mode: r.mode,
        name:
          r.mode === "public"
            ? (r as PublicWorldRoom).shardNumber > 1
              ? `Greenvalley #${(r as PublicWorldRoom).shardNumber}`
              : "Greenvalley"
            : r.config!.name,
        population: this.occupancy(r.roomId),
        capacity: r.maxClients,
        region: "local",
      }));
  }
  occupancy(roomId: string) {
    return this.roomOccupancy.get(roomId) ?? 0;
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
    if (this.leases.size >= this.config.REALM_MAX_SESSIONS)
      throw new HttpError(503, "REALM_AT_CAPACITY", "This realm is full. Try again shortly.");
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
      // Serialize shard allocation so each public lobby fills to capacity before spilling to the next.
      const admission = this.publicAdmission.then(async () => {
        let target: SessionRoom | undefined;
        for (const shardId of this.publicShardIds) {
          const candidate = this.rooms.get(shardId);
          if (
            candidate &&
            candidate.mode === "public" &&
            this.occupancy(shardId) < candidate.maxClients
          ) {
            target = candidate;
            break;
          }
        }
        if (!target) {
          const occupiedNumbers = new Set(this.publicShardIds.map((id) => (this.rooms.get(id) as PublicWorldRoom | undefined)?.shardNumber));
          let shardNumber = 1;
          while (occupiedNumbers.has(shardNumber)) shardNumber++;
          const room = await matchMaker.createRoom("public_world", {
            capacity: this.config.PUBLIC_SHARD_CAPACITY,
            shardNumber,
          });
          target = this.rooms.get(room.roomId);
          if (target && !this.publicShardIds.includes(target.roomId)) {
            this.publicShardIds.push(target.roomId);
          }
        }
        if (!target)
          throw new HttpError(
            503,
            "REALM_UNAVAILABLE",
            "The world could not be opened.",
          );
        // reserveSeat counts this seat synchronously, so the allocator can move on
        // while the realtime service finishes issuing the individual ticket.
        return { seat: this.reserveSeat(lease, target.roomId) };
      });
      this.publicAdmission = admission.catch(() => {});
      return await (await admission).seat;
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
      vitals: { ...INITIAL_VITALS },
      inventory: {
        containerId: "",
        scope: "PUBLIC",
        scopeId: "public",
        revision: 0,
        capacity: BASE_INVENTORY_SLOTS,
        locked: false,
        items: [],
        equipment: { ...EMPTY_EQUIPPED_ITEMS },
        publicEquipment: { ...EMPTY_PUBLIC_EQUIPMENT },
        stats: { attack: 10, defense: 0 },
      },
      progression: { xp: 0, level: 1, skillPoints: 0, revision: 0 },
      locationState: "WORLD",
      duelId: null,
      unsettledDuelId: null,
      returnImmuneUntil: null,
      lastArenaResult: null,
      lastConsumeAt: 0,
      mutationQueue: Promise.resolve(),
    };
    this.leases.set(userId, lease);
    try {
      const session = await this.prisma.authSession.findUnique({
        where: { id: authSessionId },
        select: {
          userId: true, revokedAt: true, expiresAt: true,
          user: { select: { username: true, profile: { select: { appearance: true } } } },
        },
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
    if (lease.revoked || this.leases.get(lease.userId) !== lease)
      throw new HttpError(409, "SESSION_ENDED", "This admission was canceled. Please enter the realm again.");
    const room = this.rooms.get(roomId);
    if (!room || this.occupancy(roomId) >= room.maxClients)
      throw new HttpError(
        409,
        "ROOM_FULL",
        "That room is full, including reserved reconnect seats.",
      );
    lease.roomId = roomId;
    lease.ticketUntil = Date.now() + 30_000;
    lease.seatCounted = true;
    this.roomOccupancy.set(roomId, (this.roomOccupancy.get(roomId) ?? 0) + 1);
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
      if (lease.seatCounted) {
        lease.seatCounted = false;
        const nextOcc = Math.max(0, (this.roomOccupancy.get(roomId) ?? 1) - 1);
        if (nextOcc === 0) this.roomOccupancy.delete(roomId);
        else this.roomOccupancy.set(roomId, nextOcc);
      }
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
      select: { userId: true, revokedAt: true, expiresAt: true },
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
    const [saved, inventory, progression] = await Promise.all([
      this.prisma.worldSave.upsert({
        where: { userId: lease.userId },
        create: {
          userId: lease.userId,
          position: spawn,
          vitals: {
            hp: INITIAL_VITALS.hp,
            stamina: INITIAL_VITALS.stamina,
            energy: INITIAL_VITALS.energy,
          },
          inventoryRevision: 0,
          contentVersion: CONTENT_VERSION,
          generation: lease.generation,
        },
        update: { generation: lease.generation },
      }),
      this.inventory.getOrCreateSnapshot(lease.userId, "PUBLIC", "public"),
      this.prisma.progression.upsert({
        where: { userId: lease.userId },
        create: {
          userId: lease.userId,
          xp: 0,
          level: 1,
          skillPoints: 0,
          revision: 0,
        },
        update: {},
      }),
    ]);
    lease.inventory = inventory;
    lease.progression = {
      xp: progression.xp,
      level: progression.level,
      skillPoints: progression.skillPoints,
      revision: progression.revision,
    };
    const limits = loadoutVitalLimits(inventory.stats);
    const parsedVitals = vitalsSchema.safeParse(saved.vitals);
    const { civicSaveSchema, freshCivicSave } = await import("@clash/shared");
    const civic = civicSaveSchema.safeParse((saved.vitals as { civic?: unknown })?.civic);
    lease.civic = civic.success ? civic.data : freshCivicSave();
    const rawPenalty = (saved.vitals as { penaltyUntil?: unknown })?.penaltyUntil;
    lease.penaltyUntil =
      typeof rawPenalty === "number" && rawPenalty > Date.now()
        ? rawPenalty
        : null;
    lease.vitals = parsedVitals.success
      ? {
          hp: Math.min(limits.maxHp, Math.round(parsedVitals.data.hp)),
          maxHp: limits.maxHp,
          stamina: Math.min(limits.maxStamina, parsedVitals.data.stamina),
          maxStamina: limits.maxStamina,
          energy: Math.round(parsedVitals.data.energy),
          maxEnergy: MAX_ENERGY,
        }
      : { ...INITIAL_VITALS, ...limits };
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
  async loadCivic(lease: Lease) {
    const { civicSaveSchema, freshCivicSave } = await import("@clash/shared");
    const saved = await this.prisma.worldSave.findUnique({ where: { userId: lease.userId } });
    const parsed = civicSaveSchema.safeParse((saved?.vitals as { civic?: unknown } | undefined)?.civic);
    lease.civic = parsed.success ? parsed.data : freshCivicSave();
  }
  async saveCivic(lease: Lease) {
    const saved = await this.prisma.worldSave.findUnique({ where: { userId: lease.userId } });
    const vitals = saved?.vitals && typeof saved.vitals === "object" && !Array.isArray(saved.vitals) ? saved.vitals : { hp: 100, stamina: 100, energy: 100 };
    await this.prisma.worldSave.upsert({
      where: { userId: lease.userId },
      create: { userId: lease.userId, position: { x: 0, y: 1.1, z: 12 }, vitals: { ...vitals, civic: lease.civic! }, contentVersion: CONTENT_VERSION, generation: lease.generation },
      update: { vitals: { ...vitals, civic: lease.civic! } },
    });
  }
  async savePosition(
    lease: Lease,
    position: { x: number; y: number; z: number; stamina?: number },
    vitals?: Partial<PlayerVitals>,
  ) {
    const limits = loadoutVitalLimits(lease.inventory.stats);
    const currentVitals = lease.vitals ?? INITIAL_VITALS;
    const hp = Math.max(
      1,
      Math.min(limits.maxHp, Math.round(vitals?.hp ?? currentVitals.hp)),
    );
    const stamina = Math.max(
      0,
      Math.min(
              Math.round(
          vitals?.stamina ??
            (typeof position.stamina === "number"
              ? position.stamina
              : currentVitals.stamina),
        ),
      ),
    );
    const energy = Math.max(
      0,
      Math.min(MAX_ENERGY, Math.round(vitals?.energy ?? currentVitals.energy)),
    );
    if (lease.vitals) {
      lease.vitals = {
        ...lease.vitals,
        ...limits,
        hp,
        stamina,
        energy,
      };
    }
    await this.prisma.worldSave.updateMany({
      where: { userId: lease.userId, generation: lease.generation },
      data: {
        position: { x: position.x, y: position.y, z: position.z },
        vitals: {
          hp,
          stamina,
          energy,
          ...(lease.civic ? { civic: lease.civic } : {}),
          ...(lease.penaltyUntil && lease.penaltyUntil > Date.now()
            ? { penaltyUntil: lease.penaltyUntil }
            : {}),
        },
        inventoryRevision: lease.inventory?.revision ?? 0,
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
    if (lease.seatCounted && lease.roomId) {
      lease.seatCounted = false;
      const nextOcc = Math.max(
        0,
        (this.roomOccupancy.get(lease.roomId) ?? 1) - 1,
      );
      if (nextOcc === 0) this.roomOccupancy.delete(lease.roomId);
      else this.roomOccupancy.set(lease.roomId, nextOcc);
    }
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
    this.roomOccupancy.delete(room.roomId);
    const idx = this.publicShardIds.indexOf(room.roomId);
    if (idx !== -1) this.publicShardIds.splice(idx, 1);
    if (room.mode === "lobby") {
      this.codes.delete(digest((room as LobbyRoom).code));
      await this.prisma.roomConfig.updateMany({
        where: { id: room.roomId },
        data: { status: "closed" },
      });
    }
  }
  private async sweep() {
    const now = Date.now();
    for (const [id, until] of this.presence)
      if (until < now) this.presence.delete(id);
    for (const l of [...this.leases.values()])
      if (
        !l.connected &&
        l.seatCounted &&
        l.reconnectUntil === null &&
        l.ticketUntil < now
      )
        await this.leave(l.userId);
    if (this.validating || now - this.lastSessionSweepAt < 15_000) return;
    this.lastSessionSweepAt = now;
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
