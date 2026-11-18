import { Room, type Client } from "@colyseus/core";
import { CONTENT_VERSION, PROTOCOL_VERSION } from "@clash/shared";
import { NEUTRAL_INPUT, WORLD_HZ } from "@clash/shared/motion";
import {
  configureSchema,
  readySchema,
  worldInputSchema,
  VIEW_DISTANCE,
  type LobbySnapshot,
  type PrivateRoomConfig,
  type WorldSnapshot,
} from "@clash/shared/multiplayer";
import type { Lease, MultiplayerService } from "./service.js";
import { WorldPhysics } from "./physics.js";
import { HttpError } from "../http-error.js";

interface CreateOptions {
  service: MultiplayerService;
  creationKey: string;
  config?: PrivateRoomConfig;
  ownerId?: string;
  code?: string;
}
export abstract class SessionRoom extends Room {
  abstract readonly mode: "public" | "lobby";
  service!: MultiplayerService;
  readonly members = new Map<string, Lease>();
  config?: PrivateRoomConfig;
  maxMessagesPerSecond = 75;
  private removing = new Map<string, Promise<void>>();
  onCreate(options: CreateOptions) {
    if (!options.service || options.creationKey !== options.service.creationKey)
      throw new Error("Internal room allocation required.");
    this.service = options.service;
    this.maxClients = options.config?.capacity ?? 10;
    this.seatReservationTimeout = 30;
    this.service.rooms.set(this.roomId, this);
    this.onMessage("net.ping", (client, payload: unknown) => {
      if (typeof payload === "number" && Number.isFinite(payload))
        client.send("net.pong", payload);
    });
    this.onMessage("*", (client) =>
      client.send("command.error", {
        code: "UNKNOWN_COMMAND",
        message: "That action is unavailable.",
      }),
    );
    this.initializeMode(options);
  }
  protected abstract initializeMode(options: CreateOptions): void;
  async onAuth(
    client: Client,
    options: { ticket?: string; contentVersion?: string },
  ) {
    if (options.contentVersion !== CONTENT_VERSION)
      throw new Error("Reload to update game content.");
    return this.service.consumeTicket(
      options.ticket,
      this.roomId,
      client.sessionId,
    );
  }
  async onJoin(client: Client) {
    const lease = client.auth as Lease;
    if (lease.revoked || lease.roomId !== this.roomId)
      throw new Error("Invalid room membership.");
    lease.client = client;
    this.members.set(lease.userId, lease);
    try {
      await this.memberAdded(lease);
      lease.connected = true;
      lease.reconnectUntil = null;
      this.service.touch(lease.userId);
    } catch (error) {
      await this.removeMember(lease);
      throw error;
    }
    this.sendSnapshots();
  }
  protected abstract memberAdded(lease: Lease): Promise<void>;
  protected abstract memberRemoved(lease: Lease): Promise<void>;
  abstract sendSnapshots(): void;
  onDrop(client: Client) {
    const lease = client.auth as Lease;
    if (!lease || lease.revoked) return;
    lease.connected = false;
    lease.ready = false;
    lease.inputs = [];
    lease.reconnectUntil = Date.now() + this.service.graceSeconds * 1000;
    this.allowReconnection(client, this.service.graceSeconds);
    this.memberDropped();
    this.sendSnapshots();
  }
  protected memberDropped() {}
  async onReconnect(client: Client) {
    const lease = client.auth as Lease;
    if (
      !lease ||
      this.service.leases.get(lease.userId) !== lease ||
      !(await this.service.authorized(lease))
    ) {
      client.leave(4000);
      return;
    }
    lease.client = client;
    await this.service.reconnected(lease);
    this.memberDropped();
    this.sendSnapshots();
  }
  async onLeave(client: Client) {
    const lease = client.auth as Lease;
    if (lease) await this.removeMember(lease);
  }
  removeMember(lease: Lease): Promise<void> {
    const existing = this.removing.get(lease.userId);
    if (existing) return existing;
    if (!this.members.has(lease.userId)) return this.service.release(lease);
    const removal = (async () => {
      try {
        await this.memberRemoved(lease);
      } finally {
        this.members.delete(lease.userId);
        await this.service.release(lease);
        this.memberDropped();
        this.sendSnapshots();
      }
    })();
    this.removing.set(lease.userId, removal);
    void removal
      .finally(() => {
        if (this.removing.get(lease.userId) === removal)
          this.removing.delete(lease.userId);
      })
      .catch(() => {});
    return removal;
  }
  async onDispose() {
    await this.disposeMode();
    await this.service.roomClosed(this);
  }
  protected async disposeMode() {}
  protected valid(client: Client, revision: string) {
    const l = client.auth as Lease;
    return l &&
      !l.revoked &&
      l.connected &&
      l.generation === revision &&
      this.service.leases.get(l.userId) === l
      ? l
      : null;
  }
}
export class PublicWorldRoom extends SessionRoom {
  readonly mode = "public" as const;
  private physics!: WorldPhysics;
  private serverTick = 0;
  readonly timings: number[] = [];
  private saving = false;
  protected initializeMode() {
    this.physics = new WorldPhysics();
    this.onMessage("world.input", (client, payload: unknown) => {
      const parsed = worldInputSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_INPUT",
          message: "Invalid world input.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (
        !lease ||
        parsed.data.inputSeq <= lease.lastQueuedSeq ||
        parsed.data.inputSeq > lease.lastInputSeq + 64 ||
        lease.inputs.length >= 8
      )
        return;
      lease.lastQueuedSeq = parsed.data.inputSeq;
      lease.inputs.push(parsed.data);
    });
    this.setFixedTimestep(() => this.tick(), WORLD_HZ);
    this.clock.setInterval(() => this.sendSnapshots(), 50);
    this.clock.setInterval(() => {
      void this.checkpoint().catch(() => {});
    }, 10000);
  }
  protected async memberAdded(lease: Lease) {
    const position = await this.service.loadPosition(
      lease,
      this.members.size - 1,
    );
    this.physics.add(lease.userId, position);
  }
  protected async memberRemoved(lease: Lease) {
    const actor = this.physics.actors.get(lease.userId);
    try {
      if (actor) await this.service.savePosition(lease, actor.motion);
    } finally {
      this.physics.remove(lease.userId);
    }
  }
  private tick() {
    const start = performance.now();
    this.serverTick++;
    for (const lease of this.members.values()) {
      const command =
        lease.connected && !lease.revoked ? lease.inputs.shift() : undefined;
      this.physics.move(lease.userId, command?.input ?? NEUTRAL_INPUT);
      if (command) lease.lastInputSeq = command.inputSeq;
    }
    this.physics.step();
    this.timings.push(performance.now() - start);
    if (this.timings.length > 900) this.timings.shift();
  }
  sendSnapshots() {
    if (!this.physics) return;
    for (const owner of this.members.values()) {
      const self = this.physics.actors.get(owner.userId)?.motion;
      if (!self || !owner.connected || owner.revoked) continue;
      const players = [...this.members.values()].flatMap((peer) => {
        const m = this.physics.actors.get(peer.userId)?.motion;
        if (!m || Math.hypot(m.x - self.x, m.z - self.z) > VIEW_DISTANCE)
          return [];
        return [
          {
            id: peer.userId,
            username: peer.username,
            appearance: peer.appearance,
            connected: peer.connected,
            x: m.x,
            y: m.y,
            z: m.z,
            facing: m.facing,
            animation: m.animation,
          },
        ];
      });
      const snapshot: WorldSnapshot = {
        kind: "world",
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        serverTick: this.serverTick,
        serverTime: Date.now(),
        locationRevision: owner.generation,
        userId: owner.userId,
        self: { ...self },
        lastProcessedInputSeq: owner.lastInputSeq,
        players,
        population: this.members.size,
        region: "local",
      };
      owner.client?.send("snapshot", snapshot);
    }
  }
  private async checkpoint() {
    if (this.saving) return;
    this.saving = true;
    try {
      await Promise.all(
        [...this.members.values()].map((l) => {
          const m = this.physics.actors.get(l.userId)?.motion;
          return m ? this.service.savePosition(l, { ...m }) : Promise.resolve();
        }),
      );
    } finally {
      this.saving = false;
    }
  }
  protected async disposeMode() {
    await this.checkpoint();
    this.physics.close();
  }
}
export class LobbyRoom extends SessionRoom {
  readonly mode = "lobby" as const;
  declare config: PrivateRoomConfig;
  code = "";
  ownerId = "";
  revision = 0;
  private queue: Promise<void> = Promise.resolve();
  protected initializeMode(options: CreateOptions) {
    if (!options.config || !options.code || !options.ownerId)
      throw new Error("Lobby configuration required.");
    this.config = options.config;
    this.code = options.code;
    this.ownerId = options.ownerId;
    this.onMessage("lobby.ready", (client, payload: unknown) => {
      const p = readySchema.safeParse(payload);
      if (!p.success) return;
      const l = this.valid(client, p.data.locationRevision);
      if (!l) return;
      l.ready = p.data.ready;
      this.sendSnapshots();
      client.send("command.ack", { requestId: p.data.requestId, ok: true });
    });
    this.onMessage("lobby.start", (client) =>
      client.send("command.error", {
        code: "MODE_UNAVAILABLE",
        message:
          "Survival matches are coming soon. This room is currently a gathering lobby.",
      }),
    );
    this.onMessage("lobby.configure", (client, payload: unknown) => {
      this.queue = this.queue
        .then(async () => {
          const p = configureSchema.safeParse(payload);
          if (!p.success)
            throw new HttpError(
              422,
              "INVALID_CONFIG",
              "Invalid room settings.",
            );
          const lease = this.valid(client, p.data.locationRevision);
          if (!lease || lease.userId !== this.ownerId)
            throw new HttpError(
              403,
              "HOST_ONLY",
              "Only the current host can change room settings.",
            );
          if (p.data.expectedRevision !== this.revision)
            throw new HttpError(
              409,
              "STALE_REVISION",
              "Room settings changed. Try again.",
            );
          if (p.data.config.capacity < this.service.occupancy(this.roomId))
            throw new HttpError(
              409,
              "ROOM_OCCUPIED",
              "Capacity must include connected and reserved seats.",
            );
          const previousCapacity = this.maxClients;
          this.maxClients = p.data.config.capacity;
          try {
            await this.service.updateLobby(this, p.data.config, this.revision);
          } catch (error) {
            this.maxClients = previousCapacity;
            throw error;
          }
          this.config = p.data.config;
          this.revision++;
          for (const member of this.members.values()) member.ready = false;
          if (this.service.occupancy(this.roomId) < this.maxClients)
            await this.unlock();
          this.sendSnapshots();
          client.send("command.ack", { requestId: p.data.requestId, ok: true });
        })
        .catch((error: unknown) => {
          client.send("command.error", {
            code: error instanceof HttpError ? error.code : "SAVE_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Room settings could not be saved. Try again.",
          });
        });
    });
    this.clock.setInterval(() => this.sendSnapshots(), 1000);
  }
  protected async memberAdded() {
    this.memberDropped();
  }
  protected async memberRemoved() {}
  protected memberDropped() {
    const current = this.members.get(this.ownerId);
    if (current?.connected && !current.revoked) return;
    const next = [...this.members.values()]
      .filter((l) => l.connected && !l.revoked)
      .sort((a, b) => a.joinedAt - b.joinedAt)[0];
    if (next && next.userId !== this.ownerId) {
      this.ownerId = next.userId;
      void this.service.ownerChanged(this.roomId, this.ownerId).catch(() => {});
    }
  }
  sendSnapshots() {
    if (!this.config) return;
    for (const lease of this.members.values()) {
      if (!lease.connected || lease.revoked) continue;
      const snapshot: LobbySnapshot = {
        kind: "lobby",
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        locationRevision: lease.generation,
        userId: lease.userId,
        ownerId: this.ownerId,
        revision: this.revision,
        config: { ...this.config },
        inviteCode: this.code,
        startAvailable: false,
        members: [...this.members.values()]
          .filter((l) => !l.revoked)
          .map((l) => ({
            id: l.userId,
            username: l.username,
            appearance: l.appearance,
            connected: l.connected,
            ready: l.ready,
            joinedAt: l.joinedAt,
          })),
      };
      lease.client?.send("snapshot", snapshot);
    }
  }
}
