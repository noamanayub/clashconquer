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
  PRISON_KEY_IDS,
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
import { ExpansionService } from "./expansion-service.js";
import { LobbyRoom, PublicWorldRoom, type SessionRoom } from "./rooms.js";
import { TDMRoom } from "./tdm.js";
type SeatReservation = Awaited<ReturnType<typeof matchMaker.joinById>>;

export interface Lease {
  civic?: import("@clash/shared").CivicSave;
  penaltyUntil?: number | null;
  userId: string;
  authSessionId: string;
  authExpiresAt: number;
  username: string;
  appearance: Appearance;
  mode: "public" | "lobby" | "tdm";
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
  storage?: InventorySnapshot;
  progression: PlayerProgression;
  challenges?: import("@clash/shared").PlayerChallengeView[];
  blockedUsers?: Set<string>;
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
  readonly expansion: ExpansionService;
  private gameServer?: Server;
  private timer?: NodeJS.Timeout;
  private validating = false;
  private lastSessionSweepAt = 0;
  private publicAdmission: Promise<unknown> = Promise.resolve();
  private stopping = false;
  draining = false;
  readonly graceSeconds = RECONNECT_SECONDS;
  constructor(
    readonly prisma: PrismaClient,
    readonly config: Config,
  ) {
    this.inventory = new InventoryService(prisma);
    this.expansion = new ExpansionService(prisma);
  }
  async start() {
    if (this.gameServer) return;
    await initializePhysics();
    await this.inventory.ensureCatalog();
    await this.expansion.ensureCatalog();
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
    server.define("tdm_room", TDMRoom, {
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
    if (this.draining)
      throw new HttpError(
        503,
        "HOST_DRAINING",
        "This host is draining for maintenance. Please retry shortly.",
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
    const roomMode: Lease["mode"] = config.mode === "tdm" ? "tdm" : "lobby";
    // Reserve identity before any asynchronous operation, including room creation.
    const lease = await this.reserveIdentity(userId, authSessionId, roomMode);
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
      const room = await matchMaker.createRoom(
        roomMode === "tdm" ? "tdm_room" : "private_lobby",
        {
          config,
          ownerId: userId,
          code,
        },
      );
      roomId = room.roomId;
      await this.prisma.roomConfig.create({
        data: {
          id: roomId,
          ownerId: userId,
          codeHash: digest(code),
          name: config.name,
          capacity: config.capacity,
          encounter: config.encounter,
          zoneEnabled: config.zoneEnabled,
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
    mode: "public" | "lobby" | "tdm",
    roomId?: string,
    invited = false,
  ) {
    this.ensureAvailable(userId);
    const targetRoom = roomId ? this.rooms.get(roomId) : undefined;
    const effectiveMode: Lease["mode"] =
      mode === "tdm" || (mode === "lobby" && targetRoom?.mode === "tdm")
        ? "tdm"
        : mode;
    const lease = await this.reserveIdentity(
      userId,
      authSessionId,
      effectiveMode,
    );
    try {
      if (effectiveMode === "lobby" || effectiveMode === "tdm") {
        if (!invited && mode !== "tdm")
          throw new HttpError(
            403,
            "INVITATION_REQUIRED",
            "Join private rooms with their invitation code.",
          );
        const target = roomId ? this.rooms.get(roomId) : undefined;
        if (
          !target ||
          (target.mode !== "lobby" && target.mode !== "tdm")
        )
          throw new HttpError(
            404,
            "ROOM_EXPIRED",
            "That private room has expired. Ask for a new invitation.",
          );
        lease.mode = target.mode;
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
    const [saved, inventory, storage, progression, challenges, blockedUsers] = await Promise.all([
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
      this.inventory.getOrCreateSnapshot(lease.userId, "PUBLIC", "storage"),
      this.expansion.getProgression(lease.userId),
      this.expansion.getPlayerChallenges(lease.userId),
      this.expansion.getBlockedUserIds(lease.userId),
    ]);
    lease.storage = storage;
    lease.progression = progression;
    lease.challenges = challenges;
    lease.blockedUsers = blockedUsers;
    const limits = loadoutVitalLimits(inventory.stats);
    const parsedVitals = vitalsSchema.safeParse(saved.vitals);
    const { civicSaveSchema, freshCivicSave } = await import("@clash/shared");
    const civic = civicSaveSchema.safeParse((saved.vitals as { civic?: unknown })?.civic);
    lease.civic = civic.success ? civic.data : freshCivicSave();
    lease.inventory = !lease.civic.jailed && inventory.items.some((item) => PRISON_KEY_IDS.includes(item.definitionId))
      ? await this.inventory.removeItems(lease.userId, "PUBLIC", "public", PRISON_KEY_IDS)
      : inventory;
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
    this.expansion.releaseUserTickets(lease.userId);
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
    this.draining = false;
    if (this.timer) clearInterval(this.timer);
    if (this.gameServer) {
      for (const l of [...this.leases.values()]) await this.leave(l.userId);
      await this.gameServer.gracefullyShutdown(false);
      this.gameServer = undefined;
    }
    this.presence.clear();
  }

  /**
   * Phase 7 Task 5 & 6: Graceful host drain before maintenance or release rollout.
   * Refuses new admissions, aborts uncommitted transfers, waits up to `deadlineMs` for
   * active arenas to settle, checkpoints public worlds, and aborts any private survival
   * matches exceeding the drain deadline as `no-contest` (`aborted`).
   */
  async beginDrain(options?: { deadlineMs?: number }): Promise<{
    draining: true;
    publicCheckpointed: number;
    arenasSettled: number;
    privateMatchesAborted: number;
  }> {
    this.draining = true;
    const deadlineMs = options?.deadlineMs ?? 2000;
    const deadline = Date.now() + deadlineMs;

    for (const userId of this.leases.keys()) {
      this.expansion.releaseUserTickets(userId);
    }

    let publicCheckpointed = 0;
    let arenasSettled = 0;
    let privateMatchesAborted = 0;

    // 1. Cancel uncommitted TRANSFERRING duels immediately
    for (const room of this.rooms.values()) {
      if (room.mode === "tdm") continue;
      const coordinator =
        room.mode === "public"
          ? (room as PublicWorldRoom).duels
          : (room as LobbyRoom).survival.duels;
      coordinator.challenges.clear();
      for (const duel of [...coordinator.duels.values()]) {
        if (duel.state === "TRANSFERRING") {
          await coordinator.abortPreStartDuel(
            duel.duelId,
            "Server is draining for maintenance.",
          );
        }
      }
    }

    // 2. Wait up to deadlineMs for active ARENA / RESULT_PENDING duels to settle
    while (Date.now() < deadline) {
      let activeDuels = 0;
      for (const room of this.rooms.values()) {
        if (room.mode === "tdm") continue;
        const coordinator =
          room.mode === "public"
            ? (room as PublicWorldRoom).duels
            : (room as LobbyRoom).survival.duels;
        await coordinator.reconcilePending().catch(() => {});
        activeDuels += coordinator.duels.size;
      }
      if (activeDuels === 0) break;
      await new Promise((r) => setTimeout(r, 40));
    }

    // 3. Checkpoint public worlds and abort any private survival/TDM matches exceeding the drain deadline as no-contest
    for (const room of this.rooms.values()) {
      if (room.mode === "public") {
        const pub = room as PublicWorldRoom;
        await pub.duels.reconcilePending().catch(() => {});
        await pub.flushCheckpoint().catch(() => {});
        publicCheckpointed++;
      } else if (room.mode === "lobby") {
        const lob = room as LobbyRoom;
        await lob.survival.duels.reconcilePending().catch(() => {});
        if (
          lob.survival.status === "COUNTDOWN" ||
          lob.survival.status === "ACTIVE" ||
          lob.survival.status === "SETTLING"
        ) {
          await lob.survival.dispose();
          privateMatchesAborted++;
        }
      } else if (room.mode === "tdm") {
        const tdm = room as TDMRoom;
        if (tdm.status === "ACTIVE" || tdm.status === "COUNTDOWN") {
          await tdm.finalizeMatch("aborted", "aborted", null).catch(() => {});
          privateMatchesAborted++;
        }
      }
    }

    const appliedCount = await this.prisma.outboxEvent.count({
      where: { status: "applied" },
    });
    arenasSettled = appliedCount;

    return {
      draining: true,
      publicCheckpointed,
      arenasSettled,
      privateMatchesAborted,
    };
  }

  resumeAdmissions() {
    this.draining = false;
  }

  /**
   * Phase 7 Task 6: Observability metrics and threshold alerts.
   */
  async getMetricsAndAlerts() {
    const percentile95 = (values: readonly number[]): number => {
      if (!values.length) return 0;
      const sorted = [...values].sort((a, b) => a - b);
      const idx = Math.min(
        sorted.length - 1,
        Math.floor(sorted.length * 0.95),
      );
      return Number(sorted[idx]!.toFixed(3));
    };

    const worldSamples: number[] = [];
    const arenaSamples: number[] = [];
    let activeArenas = 0;
    let inMemoryPendingOutcomes = 0;
    for (const room of this.rooms.values()) {
      if (room.mode === "public") {
        const pub = room as PublicWorldRoom;
        worldSamples.push(...pub.timings);
        arenaSamples.push(...pub.duels.timings);
        activeArenas += pub.duels.duels.size;
        for (const d of pub.duels.duels.values()) {
          if (d.state === "RESULT_PENDING") inMemoryPendingOutcomes++;
        }
      } else if (room.mode === "lobby") {
        const lob = room as LobbyRoom;
        arenaSamples.push(...lob.survival.duels.timings);
        activeArenas += lob.survival.duels.duels.size;
        for (const d of lob.survival.duels.duels.values()) {
          if (d.state === "RESULT_PENDING") inMemoryPendingOutcomes++;
        }
      }
    }

    const pendingOutbox = await this.prisma.outboxEvent.findMany({
      where: { status: "pending" },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
    const now = Date.now();
    const oldestPendingOutcomeMs =
      pendingOutbox.length > 0
        ? Math.max(0, now - pendingOutbox[0]!.createdAt.getTime())
        : 0;

    const worldTickP95Ms = percentile95(worldSamples);
    const arenaTickP95Ms = percentile95(arenaSamples);
    const rssMiB = Math.round(process.memoryUsage().rss / (1024 * 1024));

    const alerts: string[] = [];
    if (this.draining) alerts.push("host_draining");
    if (oldestPendingOutcomeMs > 30_000) alerts.push("pending_outcome_stalled");
    if (worldTickP95Ms > 25) alerts.push("world_tick_budget_breach");
    if (arenaTickP95Ms > 12) alerts.push("arena_tick_budget_breach");

    return {
      draining: this.draining,
      activeSessions: this.leases.size,
      connectedSessions: [...this.leases.values()].filter((l) => l.connected)
        .length,
      maxSessions: this.config.REALM_MAX_SESSIONS,
      publicShardCapacity: this.config.PUBLIC_SHARD_CAPACITY,
      publicShards: this.publicShardIds.length,
      totalRooms: this.rooms.size,
      activeArenas,
      worldTickP95Ms,
      arenaTickP95Ms,
      rssMiB,
      pendingOutcomesCount: pendingOutbox.length + inMemoryPendingOutcomes,
      oldestPendingOutcomeMs,
      alerts,
    };
  }

  /**
   * Phase 7 Task 6: Crash-recovery & backup-restore reconciliation drill.
   * Reconciles unapplied outbox events, unlocks containers from interrupted transfers,
   * aborts orphaned private matches as no-contest, and verifies grant ledger uniqueness.
   */
  async reconcileStartupAndVerifyLedger(): Promise<{
    reconciledOutboxCount: number;
    abortedTransfersCount: number;
    abortedOrphanMatchesCount: number;
    totalRewardGrants: number;
    uniqueGrantKeys: number;
  }> {
    let reconciledOutboxCount = 0;
    let abortedTransfersCount = 0;
    let abortedOrphanMatchesCount = 0;

    // 1. Reconcile any live room pending outcomes first
    for (const room of this.rooms.values()) {
      if (room.mode === "tdm") continue;
      const coordinator =
        room.mode === "public"
          ? (room as PublicWorldRoom).duels
          : (room as LobbyRoom).survival.duels;
      await coordinator.reconcilePending().catch(() => {});
    }

    // 2. Reconcile remaining pending OutboxEvents whose destination room is no longer live
    const pendingEvents = await this.prisma.outboxEvent.findMany({
      where: { status: "pending" },
      take: 100,
    });
    for (const evt of pendingEvents) {
      if (this.rooms.has(evt.destination)) continue;
      const payload = evt.payload as { duelId?: string } | null;
      await this.prisma.$transaction(async (tx) => {
        await tx.appliedEvent.upsert({
          where: {
            consumerId_eventId: {
              consumerId: evt.destination,
              eventId: evt.eventId,
            },
          },
          create: {
            consumerId: evt.destination,
            eventId: evt.eventId,
          },
          update: {},
        });
        await tx.outboxEvent.update({
          where: { eventId: evt.eventId },
          data: { status: "applied" },
        });
        if (payload?.duelId) {
          const transfer = await tx.duelTransfer.findUnique({
            where: { duelId: payload.duelId },
          });
          if (transfer) {
            await tx.duelTransfer.update({
              where: { duelId: transfer.duelId },
              data: { state: "COMPLETED" },
            });
            await tx.inventoryContainer.updateMany({
              where: {
                userId: { in: [transfer.playerAId, transfer.playerBId] },
              },
              data: { locked: false },
            });
          }
        }
      });
      reconciledOutboxCount++;
    }

    // 3. Abort any orphaned TRANSFERRING duel transfers whose parent room is not live and unlock their containers
    const stuckTransfers = await this.prisma.duelTransfer.findMany({
      where: { state: "TRANSFERRING" },
      take: 100,
    });
    for (const tr of stuckTransfers) {
      if (this.rooms.has(tr.parentId)) continue;
      await this.prisma.$transaction([
        this.prisma.duelTransfer.update({
          where: { duelId: tr.duelId },
          data: { state: "ABORTED" },
        }),
        this.prisma.inventoryContainer.updateMany({
          where: { userId: { in: [tr.playerAId, tr.playerBId] } },
          data: { locked: false },
        }),
      ]);
      abortedTransfersCount++;
    }

    // 4. Mark any orphaned private Match rows (whose room is not live) as ABORTED (no-contest)
    const activeMatches = await this.prisma.match.findMany({
      where: {
        status: {
          in: [
            "COUNTDOWN",
            "ACTIVE",
            "SETTLING",
            "countdown",
            "active",
            "settling",
          ],
        },
      },
      take: 100,
    });
    for (const m of activeMatches) {
      if (this.rooms.has(m.roomId)) continue;
      await this.prisma.$transaction([
        this.prisma.match.update({
          where: { id: m.id },
          data: { status: "ABORTED", endedAt: new Date() },
        }),
        this.prisma.inventoryContainer.deleteMany({
          where: { scope: "MATCH", scopeId: m.id },
        }),
      ]);
      abortedOrphanMatchesCount++;
    }

    // 5. Verify durable grant uniqueness invariant
    const grants = await this.prisma.rewardGrant.findMany({
      select: { grantKey: true },
    });
    const uniqueKeys = new Set(grants.map((g) => g.grantKey));

    return {
      reconciledOutboxCount,
      abortedTransfersCount,
      abortedOrphanMatchesCount,
      totalRewardGrants: grants.length,
      uniqueGrantKeys: uniqueKeys.size,
    };
  }
}
