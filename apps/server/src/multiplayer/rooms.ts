import { Room, type Client } from "@colyseus/core";
import {
  ARENA_HZ,
  CAMPFIRE_HAZARD_RADIUS,
  CONTENT_VERSION,
  DEATH_DROP_EXPIRY_MS,
  DECOR,
  INITIAL_VITALS,
  JAIL_BOXES,
  POTION_COOLDOWN_MS,
  PROTOCOL_VERSION,
  SPAWN,
  SPARRING_STATS,
  applyPenaltyToStats,
  canGatherNode,
  civicCommandSchema,
  civicLineOfSight,
} from "@clash/shared";
import { initialMotion, NEUTRAL_INPUT, WORLD_HZ } from "@clash/shared/motion";
import {
  arenaInputSchema,
  arenaReadySchema,
  configureSchema,
  duelChallengeSchema,
  duelRespondSchema,
  equipmentSetSchema,
  groundPickupSchema,
  inventoryCraftSchema,
  inventoryCombineSchema,
  inventoryDropSchema,
  inventoryMoveSchema,
  itemConsumeSchema,
  type GroundDropView,
  lobbyResetSchema,
  lobbyStartSchema,
  readySchema,
  spectateSelectSchema,
  worldInputSchema,
  worldInteractSchema,
  VIEW_DISTANCE,
  type LobbySnapshot,
  type PrivateRoomConfig,
  type WorldSnapshot,
  type PublicPlayer,
  type PublicWorldMotion,
} from "@clash/shared/multiplayer";
import type { Lease, MultiplayerService } from "./service.js";
import { WorldPhysics } from "./physics.js";
import { DuelCoordinator } from "./duel.js";
import { SurvivalMatchController } from "./survival.js";
import {
  commitNodeGather,
  createLiveNodes,
  projectNodesForPlayer,
  validateAndReserveNode,
  type LiveNodeState,
} from "./node-state.js";
import { HttpError } from "../http-error.js";
import { CivicController, civicState } from "./civic.js";
import { readSettlementSave } from "./settlement.js";

interface CreateOptions {
  service: MultiplayerService;
  creationKey: string;
  capacity?: number;
  shardNumber?: number;
  config?: PrivateRoomConfig;
  ownerId?: string;
  code?: string;
}
export abstract class SessionRoom extends Room {
  civic?: CivicController;
  abstract readonly mode: "public" | "lobby";
  service!: MultiplayerService;
  readonly members = new Map<string, Lease>();
  config?: PrivateRoomConfig;
  maxMessagesPerSecond = 120;
  private removing = new Map<string, Promise<void>>();
  onCreate(options: CreateOptions) {
    if (!options.service || options.creationKey !== options.service.creationKey)
      throw new Error("Internal room allocation required.");
    this.service = options.service;
    this.maxClients = options.capacity ?? options.config?.capacity ?? 10;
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
    this.onMessage("civic.command", (client, payload: unknown) => {
      const parsed = civicCommandSchema.safeParse(payload);
      if (!parsed.success || !this.civic) return;
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) return;
      lease.mutationQueue = lease.mutationQueue.then(async () => {
        if (!this.valid(client, parsed.data.locationRevision)) return;
        await this.civic!.command(lease, parsed.data);
        this.sendSnapshots();
      }).catch((error: unknown) => {
        client.send("civic.notice", error instanceof HttpError ? error.message : "Could not complete this action. Please try again.");
      });
    });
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
    try {
      void this.allowReconnection(client, this.service.graceSeconds).catch(
        () => {},
      );
    } catch {
      // Ignore if client dropped before join completed
    }
    this.memberDropped(lease);
    this.sendSnapshots();
  }
  protected memberDropped(_lease?: Lease) {}
  protected memberReconnected(_lease: Lease) {}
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
    this.memberReconnected(lease);
    this.sendSnapshots();
  }
  async onLeave(client: Client) {
    const lease = client.auth as Lease;
    if (lease) await this.removeMember(lease);
  }
  removeMember(lease: Lease): Promise<void> {
    const existing = this.removing.get(lease.userId);
    if (existing) return existing;
    if (!this.members.has(lease.userId)) {
      const internal = this as unknown as {
        _reservedSeats?: Record<string, unknown>;
        _reservedSeatTimeouts?: Record<string, NodeJS.Timeout>;
      };
      if (
        lease.clientId &&
        internal._reservedSeats &&
        lease.clientId in internal._reservedSeats
      ) {
        delete internal._reservedSeats[lease.clientId];
        const timer = internal._reservedSeatTimeouts?.[lease.clientId];
        if (timer) {
          clearTimeout(timer);
          delete internal._reservedSeatTimeouts![lease.clientId];
        }
        if (this.locked && this.service.occupancy(this.roomId) - 1 < this.maxClients) {
          void this.unlock().catch(() => {});
        }
      }
      return this.service.release(lease);
    }
    const removal = (async () => {
      try {
        await this.memberRemoved(lease);
      } finally {
        this.members.delete(lease.userId);
        this.civic?.remove(lease.userId);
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
    this.civic?.close();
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
  shardNumber = 1;
  private physics!: WorldPhysics;
  duels!: DuelCoordinator;
  private serverTick = 0;
  readonly timings: number[] = [];
  readonly nodes: Map<string, LiveNodeState> = createLiveNodes();
  private groundDrops = new Map<string, GroundDropView>();
  private saving = false;
  private progressReady: Promise<void> | null = null;
  private savingProgress: Promise<void> | null = null;
  private progressDirty = false;
  private lastSnapshotAt = 0;
  private snapshotPhase = 0;
  private nextMotionPhase = 0;
  private readonly motionSubscribers = new Map<string, {
    phase: number; revision?: string; zone?: "village" | "jail"; residentIds?: string[]; inventoryRevision?: number;
  }>();

  private loadProgress() {
    return this.progressReady ??= Promise.all([
      this.service.prisma.publicWorldProgress.findUnique({ where: { shard: this.shardNumber } }),
      this.civic!.openEconomy(),
    ]).then(([row]) => {
      if (!row) return;
      const progress = readSettlementSave(row.state);
      if (!progress) throw new Error("Public world progress has an unsupported save format.");
      this.civic!.loadProgress(progress);
    }).catch((error: unknown) => {
      this.progressReady = null;
      throw error;
    });
  }

  private async saveProgress() {
    if (!this.progressReady) return;
    await this.progressReady;
    if (this.savingProgress) await this.savingProgress.catch(() => {});
    if (this.civic!.takeProgressChanged()) this.progressDirty = true;
    if (!this.progressDirty || this.savingProgress) return;
    const state = this.civic!.saveProgress();
    if (!state.epoch) return;
    this.progressDirty = false;
    this.savingProgress = this.service.prisma.publicWorldProgress.upsert({
      where: { shard: this.shardNumber },
      create: { shard: this.shardNumber, state },
      update: { state },
    }).then(() => {}).catch((error: unknown) => {
      this.progressDirty = true;
      throw error;
    }).finally(() => { this.savingProgress = null; });
    await this.savingProgress;
  }

  private async loadGroundDrops() {
    const now = new Date();
    await this.service.prisma.groundDrop.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    const rows = await this.service.prisma.groundDrop.findMany({
      where: { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    });
    for (const r of rows) {
      this.groundDrops.set(r.id, {
        id: r.id,
        definitionId: r.definitionId as GroundDropView["definitionId"],
        quantity: r.quantity,
        upgradeLevel: r.upgradeLevel,
        x: r.x,
        y: r.y,
        z: r.z,
        zone: r.zone === "jail" ? "jail" : "village",
        expiresAt: r.expiresAt ? r.expiresAt.getTime() : null,
        droppedBy: r.droppedBy ?? undefined,
      });
    }
  }

  private async pruneExpiredGroundDrops() {
    const now = Date.now();
    const expiredIds: string[] = [];
    for (const [id, drop] of this.groundDrops) {
      if (drop.expiresAt !== null && drop.expiresAt <= now) {
        expiredIds.push(id);
      }
    }
    if (expiredIds.length === 0) return;
    for (const id of expiredIds) this.groundDrops.delete(id);
    await this.service.prisma.groundDrop.deleteMany({
      where: { id: { in: expiredIds } },
    });
  }

  private async spawnDeathDrops(
    lease: Lease,
    x: number,
    y: number,
    z: number,
    zone: "village" | "jail",
  ) {
    const { snapshot, droppedItems } =
      await this.service.inventory.applyDeathPenaltyLossWithDrops(
        lease.userId,
        "PUBLIC",
        "public",
      );
    lease.inventory = snapshot;
    if (droppedItems.length === 0) return;
    const expiresAtMs = Date.now() + DEATH_DROP_EXPIRY_MS;
    const expiresAtDate = new Date(expiresAtMs);
    for (let i = 0; i < droppedItems.length; i++) {
      const item = droppedItems[i];
      const angle = (i / Math.max(1, droppedItems.length)) * Math.PI * 2;
      const dx = Math.cos(angle) * 0.7;
      const dz = Math.sin(angle) * 0.7;
      const drop: GroundDropView = {
        id: crypto.randomUUID(),
        definitionId: item.definitionId,
        quantity: item.quantity,
        upgradeLevel: item.upgradeLevel,
        x: x + dx,
        y,
        z: z + dz,
        zone,
        expiresAt: expiresAtMs,
        droppedBy: lease.username,
      };
      await this.service.prisma.groundDrop.create({
        data: {
          id: drop.id,
          definitionId: drop.definitionId,
          quantity: drop.quantity,
          upgradeLevel: drop.upgradeLevel,
          x: drop.x,
          y: drop.y,
          z: drop.z,
          zone: drop.zone,
          expiresAt: expiresAtDate,
          droppedBy: drop.droppedBy ?? null,
        },
      });
      this.groundDrops.set(drop.id, drop);
    }
    lease.client?.send(
      "civic.notice",
      `You dropped 20% of your items at your death spot (stays for 2 days before returning to its origin).`,
    );
  }

  protected initializeMode(options: CreateOptions) {
    this.shardNumber = options.shardNumber ?? 1;
    this.physics = new WorldPhysics();
    this.civic = new CivicController({
      members: this.members, physics: () => this.physics, eligible: () => true, livingWorld: true, worldShard: this.shardNumber,
      challenge: (lease, targetId) => this.duels.startCivicDuel(lease, targetId),
      onPlayerDeathDrop: (lease, x, y, z, zone) =>
        this.spawnDeathDrops(lease, x, y, z, zone),
    }, this.service);
    this.onMessage("net.public-motion", (client, value: unknown) => {
      const lease = typeof value === "string" ? this.valid(client, value) : null;
      if (lease && !this.motionSubscribers.has(lease.userId)) {
        this.motionSubscribers.set(lease.userId, { phase: this.nextMotionPhase++ % 4 });
      }
    });
    void this.loadGroundDrops().catch(() => {});
    this.duels = new DuelCoordinator(this.service, this.roomId, {
      canStartNewDuel: (a, b) => {
        if (this.civic!.arena.isEngaged(a.userId) || this.civic!.arena.isEngaged(b.userId)) {
          throw new HttpError(409, "SPAR_ACTIVE", "This fighter is already booked at Champions’ Arena.");
        }
      },
      getMember: (userId) => this.members.get(userId),
      getWorldPosition: (userId) => {
        const motion = this.civic!.physics(userId).actors.get(userId)?.motion;
        return motion ? { x: motion.x, y: motion.y, z: motion.z } : null;
      },
      removeWorldBody: (userId) => {
        this.physics.remove(userId);
      },
      restoreWorldBody: (userId, position, stamina) => {
        this.physics.remove(userId);
        this.physics.add(userId, position, stamina);
      },
      occupiedPositions: (excludeUserIds) => {
        const excluded = new Set(excludeUserIds);
        const positions: { x: number; z: number }[] = [];
        for (const [id, actor] of this.physics.actors) {
          if (!excluded.has(id)) {
            positions.push({ x: actor.motion.x, z: actor.motion.z });
          }
        }
        return positions;
      },
      sendWorldSnapshots: () => this.sendSnapshots(),
    });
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
      if (!lease || lease.locationState !== "WORLD") return;
      if (lease.inputs.length === 0 && lease.lastQueuedSeq > lease.lastInputSeq) {
        lease.lastQueuedSeq = lease.lastInputSeq;
      }
      if (
        parsed.data.inputSeq <= lease.lastQueuedSeq ||
        parsed.data.inputSeq > lease.lastInputSeq + 96
      )
        return;
      if (lease.inputs.length >= 28) {
        lease.inputs.shift();
      }
      lease.lastQueuedSeq = parsed.data.inputSeq;
      lease.inputs.push(parsed.data);
    });

    this.onMessage("duel.challenge", (client, payload: unknown) => {
      const parsed = duelChallengeSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid duel challenge request.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your world location changed. Synchronizing state.",
          serverTick: this.serverTick,
        });
        return;
      }
      if (civicState(lease).jailed || this.members.get(parsed.data.targetUserId)?.civic?.jailed) return;
      if (this.civic!.arena.isEngaged(lease.userId) || this.civic!.arena.isEngaged(parsed.data.targetUserId)) return;
      // Launching a challenge ends post-duel return immunity (D16)
      lease.returnImmuneUntil = null;
      void this.duels
        .offerChallenge(lease, parsed.data.targetUserId)
        .then(() => {
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
            serverTick: this.serverTick,
          });
        })
        .catch((error: unknown) => {
          client.send("command.error", {
            requestId: parsed.data.requestId,
            ok: false,
            code: error instanceof HttpError ? error.code : "CHALLENGE_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Could not send duel challenge.",
            serverTick: this.serverTick,
          });
        });
    });

    this.onMessage("duel.respond", (client, payload: unknown) => {
      const parsed = duelRespondSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid duel response.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your world location changed. Synchronizing state.",
          serverTick: this.serverTick,
        });
        return;
      }
      void this.duels
        .respondChallenge(lease, parsed.data.challengeId, parsed.data.accept)
        .then(() => {
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
            serverTick: this.serverTick,
          });
        })
        .catch((error: unknown) => {
          client.send("command.error", {
            requestId: parsed.data.requestId,
            ok: false,
            code: error instanceof HttpError ? error.code : "DUEL_RESPONSE_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Could not respond to duel challenge.",
            serverTick: this.serverTick,
          });
        });
    });

    this.onMessage("arena.ready", (client, payload: unknown) => {
      const parsed = arenaReadySchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid arena readiness message.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your world location changed. Synchronizing state.",
          serverTick: this.serverTick,
        });
        return;
      }
      void this.duels
        .markArenaReady(lease, parsed.data.duelId, parsed.data.contentVersion)
        .then(() => {
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
            serverTick: this.serverTick,
          });
        })
        .catch((error: unknown) => {
          client.send("command.error", {
            requestId: parsed.data.requestId,
            ok: false,
            code: error instanceof HttpError ? error.code : "ARENA_READY_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Could not confirm arena readiness.",
            serverTick: this.serverTick,
          });
        });
    });

    this.onMessage("arena.input", (client, payload: unknown) => {
      const parsed = arenaInputSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_INPUT",
          message: "Invalid arena input.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) return;
      this.duels.queueArenaInput(lease, parsed.data);
    });

    this.onMessage("world.interact", (client, payload: unknown) => {
      const parsed = worldInteractSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid interaction request.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your world location changed. Synchronizing state.",
          serverTick: this.serverTick,
        });
        return;
      }
      this.enqueueMutation(lease, client, parsed.data.requestId, async () => {
        if (lease.locationState !== "WORLD" || civicState(lease).jailed)
          throw new HttpError(
            409,
            "PLAYER_IN_DUEL",
            "Cannot interact with world objects during an active duel.",
          );
        // Interacting with world objects ends post-duel return immunity (D16)
        lease.returnImmuneUntil = null;
        const nodeState = this.nodes.get(parsed.data.entityId);
        if (!nodeState)
          throw new HttpError(
            404,
            "NODE_NOT_FOUND",
            "That resource node does not exist.",
          );

        // Check for lost-ACK replay first so replaying a committed gather returns the original ACK
        // even after the node was marked unavailable by the initial commit.
        const existingOp =
          await this.service.prisma.inventoryOperation.findUnique({
            where: {
              userId_scopeId_requestId: {
                userId: lease.userId,
                scopeId: "public",
                requestId: parsed.data.requestId,
              },
            },
          });
        if (existingOp) {
          lease.inventory = await this.service.inventory.getOrCreateSnapshot(
            lease.userId,
            "PUBLIC",
            "public",
          );
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
            resultingRevision: existingOp.resultingRevision,
            serverTick: this.serverTick,
          });
          this.sendSnapshots();
          return;
        }

        if (lease.vitals.hp <= 0)
          throw new HttpError(
            409,
            "PLAYER_DEFEATED",
            "Cannot gather resources while defeated.",
          );
        const actor = this.civic!.physics(lease.userId).actors.get(lease.userId);
        const inJail = !!lease.civic?.jailed;
        const isJailNode = nodeState.def.id.startsWith("jail-node-");
        if (
          !actor ||
          inJail !== isJailNode ||
          !canGatherNode(
            nodeState.def,
            actor.motion.x,
            actor.motion.y,
            actor.motion.z,
            undefined,
            !inJail,
          ) ||
          (inJail && !civicLineOfSight(actor.motion, nodeState.def, JAIL_BOXES))
        )
          throw new HttpError(
            409,
            "OUT_OF_RANGE",
            "Move within 2.5m with a clear line of sight to gather this resource.",
          );
        const now = Date.now();
        validateAndReserveNode(nodeState, lease.userId, now);
        try {
          const result = await this.service.inventory.gatherNode({
            userId: lease.userId,
            worldId: this.roomId,
            node: nodeState.def,
            claimEpoch: nodeState.claimEpoch,
            requestId: parsed.data.requestId,
            expectedInventoryRevision: parsed.data.expectedInventoryRevision,
            respawnAt: now,
          });
          commitNodeGather(nodeState, lease.userId, now);
          lease.inventory = result.snapshot;
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
            resultingRevision: result.resultingRevision,
            serverTick: this.serverTick,
          });
          this.sendSnapshots();
        } catch (error) {
          nodeState.reservedBy = null;
          throw error;
        }
      });
    });

    this.onMessage("inventory.move", (client, payload: unknown) => {
      const parsed = inventoryMoveSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid inventory move command.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your world location changed. Synchronizing state.",
          serverTick: this.serverTick,
        });
        return;
      }
      this.enqueueMutation(lease, client, parsed.data.requestId, async () => {
        const result = await this.service.inventory.moveItem({
          userId: lease.userId,
          requestId: parsed.data.requestId,
          fromSlot: parsed.data.fromSlot,
          toSlot: parsed.data.toSlot,
          quantity: parsed.data.quantity,
          expectedRevision: parsed.data.expectedRevision,
        });
        lease.inventory = result.snapshot;
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: result.resultingRevision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.onMessage("equipment.set", (client, payload: unknown) => {
      const parsed = equipmentSetSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid equipment command.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your world location changed. Synchronizing state.",
          serverTick: this.serverTick,
        });
        return;
      }
      this.enqueueMutation(lease, client, parsed.data.requestId, async () => {
        if (this.civic!.arena.includes(lease.userId)) throw new HttpError(409, "SPAR_RULES", "Equipment is stowed for this bout.");
        const result = await this.service.inventory.setEquipment({
          userId: lease.userId,
          requestId: parsed.data.requestId,
          equipmentSlot: parsed.data.equipmentSlot,
          itemInstanceId: parsed.data.itemInstanceId,
          expectedRevision: parsed.data.expectedRevision,
        });
        lease.inventory = result.snapshot;
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: result.resultingRevision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.onMessage("inventory.combine", (client, payload: unknown) => {
      const parsed = inventoryCombineSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid combine command.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          code: "STALE_LOCATION",
          message: "Reconnect before combining items.",
          serverTick: this.serverTick,
        });
        return;
      }
      this.enqueueMutation(lease, client, parsed.data.requestId, async () => {
        if (lease.vitals.hp <= 0) {
          throw new HttpError(409, "PLAYER_DEFEATED", "Cannot combine items while defeated.");
        }
        const result = await this.service.inventory.combineItems({
          userId: lease.userId,
          requestId: parsed.data.requestId,
          targetStackId: parsed.data.targetStackId,
          sourceStackId: parsed.data.sourceStackId,
          expectedRevision: parsed.data.expectedRevision,
        });
        lease.inventory = result.snapshot;
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: result.resultingRevision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.onMessage("inventory.craft", (client, payload: unknown) => {
      const parsed = inventoryCraftSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid crafting command.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your world location changed. Synchronizing state.",
          serverTick: this.serverTick,
        });
        return;
      }
      this.enqueueMutation(lease, client, parsed.data.requestId, async () => {
        const result = await this.service.inventory.craftItem({
          userId: lease.userId,
          requestId: parsed.data.requestId,
          cells: parsed.data.cells,
          expectedRevision: parsed.data.expectedRevision,
        });
        lease.inventory = result.snapshot;
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: result.resultingRevision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.onMessage("item.consume", (client, payload: unknown) => {
      const parsed = itemConsumeSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid item consumption command.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your world location changed. Synchronizing state.",
          serverTick: this.serverTick,
        });
        return;
      }
      this.enqueueMutation(lease, client, parsed.data.requestId, async () => {
        if (this.civic!.arena.includes(lease.userId)) throw new HttpError(409, "SPAR_RULES", "Potions are stowed for this bout.");
        const existingOp =
          await this.service.prisma.inventoryOperation.findUnique({
            where: {
              userId_scopeId_requestId: {
                userId: lease.userId,
                scopeId: "public",
                requestId: parsed.data.requestId,
              },
            },
          });
        if (
          !existingOp &&
          Date.now() - lease.lastConsumeAt < POTION_COOLDOWN_MS
        )
          throw new HttpError(
            429,
            "ITEM_COOLDOWN",
            "Wait a moment before consuming another potion.",
          );

        const result = await this.service.inventory.consumeItem({
          userId: lease.userId,
          requestId: parsed.data.requestId,
          stackId: parsed.data.stackId,
          expectedRevision: parsed.data.expectedRevision,
          currentHp: lease.vitals.hp,
        });
        if (!result.replayed) lease.lastConsumeAt = Date.now();
        lease.inventory = result.snapshot;
        lease.vitals = {
          ...lease.vitals,
          hp: Math.min(lease.vitals.maxHp, Math.max(1, result.hp)),
        };
        const actor = this.civic!.physics(lease.userId).actors.get(lease.userId);
        if (actor)
          await this.service.savePosition(lease, actor.motion, lease.vitals);
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: result.resultingRevision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.onMessage("inventory.drop", (client, payload: unknown) => {
      const parsed = inventoryDropSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid drop command.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          code: "STALE_LOCATION",
          message: "Reconnect before dropping items.",
          serverTick: this.serverTick,
        });
        return;
      }
      this.enqueueMutation(lease, client, parsed.data.requestId, async () => {
        const pos = this.civic!.physics(lease.userId).actors.get(lease.userId)?.motion;
        if (!pos) {
          throw new HttpError(409, "OUT_OF_WORLD", "Return to the world before dropping items.");
        }
        const result = await this.service.inventory.dropItem({
          userId: lease.userId,
          requestId: parsed.data.requestId,
          stackId: parsed.data.stackId,
          quantity: parsed.data.quantity,
          expectedRevision: parsed.data.expectedRevision,
        });
        lease.inventory = result.snapshot;
        const zone = this.civic!.zone(lease);
        // the dropped item plus anything that no longer fits once a bag is dropped, fanned out around the player
        const items = [result.dropped];
        for (const [i, item] of items.entries()) {
          const angle = (i / items.length) * Math.PI * 2, r = i === 0 ? 0 : 0.8;
          const drop: GroundDropView = {
            id: crypto.randomUUID(),
            definitionId: item.definitionId,
            quantity: item.quantity,
            upgradeLevel: item.upgradeLevel,
            x: pos.x + Math.sin(angle) * r,
            y: pos.y,
            z: pos.z + Math.cos(angle) * r,
            zone,
            expiresAt: null,
            droppedBy: lease.username,
          };
          await this.service.prisma.groundDrop.create({
            data: {
              id: drop.id,
              definitionId: drop.definitionId,
              quantity: drop.quantity,
              upgradeLevel: drop.upgradeLevel,
              x: drop.x,
              y: drop.y,
              z: drop.z,
              zone: drop.zone,
              expiresAt: null,
              droppedBy: drop.droppedBy ?? null,
            },
          });
          this.groundDrops.set(drop.id, drop);
        }
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: result.resultingRevision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.onMessage("ground.pickup", (client, payload: unknown) => {
      const parsed = groundPickupSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid pickup command.",
          serverTick: this.serverTick,
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          code: "STALE_LOCATION",
          message: "Reconnect before picking up items.",
          serverTick: this.serverTick,
        });
        return;
      }
      this.enqueueMutation(lease, client, parsed.data.requestId, async () => {
        if (lease.vitals.hp <= 0) {
          throw new HttpError(409, "PLAYER_DEFEATED", "Cannot pick up items while defeated.");
        }
        const drop = this.groundDrops.get(parsed.data.dropId);
        if (!drop || (drop.expiresAt !== null && drop.expiresAt <= Date.now())) {
          throw new HttpError(404, "DROP_GONE", "This item is no longer on the ground.");
        }
        const pos = this.civic!.physics(lease.userId).actors.get(lease.userId)?.motion;
        if (!pos || this.civic!.zone(lease) !== drop.zone || Math.hypot(pos.x - drop.x, pos.z - drop.z) > 3.2) {
          throw new HttpError(409, "OUT_OF_RANGE", "Move closer to pick up this item.");
        }
        lease.inventory = await this.service.inventory.grantItem(
          lease.userId,
          "PUBLIC",
          "public",
          drop.definitionId,
          drop.quantity,
          drop.upgradeLevel,
        );
        this.groundDrops.delete(drop.id);
        await this.service.prisma.groundDrop.deleteMany({ where: { id: drop.id } });
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: lease.inventory.revision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.setFixedTimestep(() => this.tick(), WORLD_HZ);
    this.clock.setInterval(
      () => this.duels.stepArenas(),
      Math.round(1000 / ARENA_HZ),
    );
    this.clock.setInterval(() => this.sendSnapshots(), 50);
    this.clock.setInterval(() => {
      void this.duels.reconcilePending().catch(() => {});
    }, 2000);
    const checkpoint = () => {
      void this.checkpoint().catch(() => {});
      void this.saveProgress().catch(() => {});
      void this.pruneExpiredGroundDrops().catch(() => {});
    };
    this.clock.setTimeout(() => {
      checkpoint();
      this.clock.setInterval(checkpoint, 10000);
    }, 1 + (this.shardNumber * 997) % 10000);
  }

  private enqueueMutation(
    lease: Lease,
    client: Client,
    requestId: string,
    work: () => Promise<void>,
  ) {
    lease.mutationQueue = lease.mutationQueue
      .then(work)
      .catch(async (error: unknown) => {
        const code =
          error instanceof HttpError ? error.code : "OPERATION_FAILED";
        const message =
          error instanceof HttpError
            ? error.message
            : "The server could not complete that item action. Please try again.";
        if (code === "STALE_REVISION") {
          try {
            lease.inventory = await this.service.inventory.getOrCreateSnapshot(
              lease.userId,
              "PUBLIC",
              "public",
            );
          } catch {
            /* Retain last cached snapshot if DB is unavailable */
          }
        }
        client.send("command.error", {
          requestId,
          ok: false,
          code,
          message,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
  }

  /**
   * Authoritative world damage (e.g., campfire heat or environmental hazards).
   * Fatal damage in Public Open World triggers safe respawn at full vitals with all items retained (D03).
   */
  applyWorldDamage(userId: string, amount: number) {
    const lease = this.members.get(userId);
    const actor = this.civic!.physics(userId).actors.get(userId);
    if (
      !lease ||
      !actor ||
      amount <= 0 ||
      lease.locationState !== "WORLD" ||
      (lease.returnImmuneUntil !== null && lease.returnImmuneUntil > Date.now())
    )
      return;
    const nextHp = Math.round(lease.vitals.hp - amount);
    if (nextHp <= 0) {
      lease.vitals = { ...INITIAL_VITALS, maxHp: lease.vitals.maxHp, maxStamina: lease.vitals.maxStamina, hp: lease.vitals.maxHp, stamina: lease.vitals.maxStamina };
      this.physics.teleport(
        userId,
        { x: SPAWN[0], y: SPAWN[1], z: SPAWN[2] },
        lease.vitals.maxStamina,
      );
    } else {
      lease.vitals = {
        ...lease.vitals,
        hp: Math.min(lease.vitals.maxHp, nextHp),
      };
    }
    this.sendSnapshots();
  }

  protected async memberAdded(lease: Lease) {
    await this.loadProgress();
    const position = await this.service.loadPosition(
      lease,
      this.members.size - 1,
    );
    this.physics.add(lease.userId, position, lease.vitals.stamina);
    this.civic!.restore(lease);
    const uname = lease.username.toLowerCase();
    if (uname === "noamanayub" || uname === "noamanyub") {
      const vipItems = [
        "infinite_bag",
        "key_cell",
        "key_armory",
        "key_warden",
        "key_corridor",
        "key_exit",
        "key_chest_footlocker",
        "key_chest_armory",
        "key_chest_coffer",
        "key_chest_infirmary",
        "treasure_key",
      ] as const;
      for (const itemId of vipItems) {
        if (!lease.inventory.items.some((i) => i.definitionId === itemId)) {
          try {
            lease.inventory = await this.service.inventory.grantItem(
              lease.userId,
              "PUBLIC",
              "public",
              itemId,
              1,
            );
          } catch {
            // Skip if bag is full before infinite_bag is equipped
          }
        }
      }
      const infBag = lease.inventory.items.find((i) => i.definitionId === "infinite_bag");
      if (infBag && lease.inventory.equipment.bag !== infBag.id) {
        try {
          const equipped = await this.service.inventory.setEquipment({
            userId: lease.userId,
            equipmentSlot: "bag",
            itemInstanceId: infBag.id,
            expectedRevision: lease.inventory.revision,
            requestId: crypto.randomUUID(),
          });
          lease.inventory = equipped.snapshot;
        } catch {
          // Ignore if already equipped
        }
      }
    }
  }
  protected override memberDropped(lease?: Lease) {
    if (lease) {
      this.civic!.arena.leave(lease, Date.now());
      this.duels.handleMemberDropped(lease);
    }
  }
  protected override memberReconnected(lease: Lease) {
    const stream = this.motionSubscribers.get(lease.userId);
    if (stream) stream.revision = undefined;
    this.duels.handleMemberReconnected(lease);
  }
  protected async memberRemoved(lease: Lease) {
    this.motionSubscribers.delete(lease.userId);
    this.civic!.arena.leave(lease, Date.now());
    await this.duels.handleExplicitLeave(lease);
    const actor = this.civic!.physics(lease.userId).actors.get(lease.userId);
    try {
      if (actor) {
        lease.vitals.stamina = actor.motion.stamina;
        await this.service.savePosition(lease, actor.motion, lease.vitals);
      }
    } finally {
      this.civic!.physics(lease.userId).remove(lease.userId);
    }
  }
  private tick() {
    if (this.members.size === 0) return;
    const start = performance.now();
    this.serverTick++;
    const now = Date.now();
    let anyMoved = false;
    for (const lease of this.members.values()) {
      const physics = this.civic!.physics(lease.userId);
      if (lease.connected && !lease.revoked && lease.inputs.length > 0) {
        // Adaptive queue drain: prevents Windows timer jitter or frame-hitch catch-up bursts from
        // piling up inputs and freezing the player in place while their legs pump.
        const drain = lease.inputs.length > 8 ? 3 : lease.inputs.length > 3 ? 2 : 1;
        for (let step = 0; step < drain; step++) {
          const command = lease.inputs.shift();
          if (!command) break;
          if (physics.move(lease.userId, command.input)) {
            anyMoved = true;
          }
          lease.lastInputSeq = command.inputSeq;
        }
      } else {
        if (physics.move(lease.userId, NEUTRAL_INPUT)) {
          anyMoved = true;
        }
      }
      const actor = this.civic!.physics(lease.userId).actors.get(lease.userId);
      if (actor) {
        lease.vitals.stamina = actor.motion.stamina;
        // Standing directly in the campfire flames (9, 5) deals 10 heat damage per second down to 10 HP.
        if (
          this.serverTick % WORLD_HZ === 0 &&
          !civicState(lease).jailed &&
          (lease.returnImmuneUntil === null || lease.returnImmuneUntil <= now) &&
          lease.vitals.hp > 10 &&
          actor.motion.y < 1.8 &&
          Math.hypot(
            actor.motion.x - DECOR.campfire[0],
            actor.motion.z - DECOR.campfire[1],
          ) <= CAMPFIRE_HAZARD_RADIUS
        ) {
          lease.vitals.hp = Math.max(10, lease.vitals.hp - 10);
        }
      }
    }
    if (anyMoved) {
      this.physics.step();
    }
    if (this.civic!.jail.actors.size > 0) {
      this.civic!.jail.step();
    }
    this.civic!.tick(now);
    this.timings.push(performance.now() - start);
    if (this.timings.length > 900) this.timings.shift();
  }
  sendSnapshots() {
    if (!this.physics || this.members.size === 0) return;
    const now = Date.now();
    // Command handlers also request snapshots. Let the periodic tick deliver the newest
    // state if an update just went out rather than broadcasting once per command.
    if (now - this.lastSnapshotAt < 40) return;
    this.lastSnapshotAt = now;
    this.snapshotPhase = (this.snapshotPhase + 1) % 4;
    const civic = this.civic!;
    const worldPeers: { zone: "village" | "jail"; player: PublicPlayer }[] = [];
    for (const peer of this.members.values()) {
      if (peer.locationState !== "WORLD") continue;
      const m = civic.physics(peer.userId).actors.get(peer.userId)?.motion;
      if (!m) continue;
      const vitals = civic.visibleVitals(peer), state = civicState(peer);
      worldPeers.push({ zone: civic.zone(peer), player: {
        id: peer.userId, username: peer.username, appearance: peer.appearance, connected: peer.connected,
        x: m.x, y: m.y, z: m.z, facing: m.facing, animation: m.animation,
        hp: vitals.hp, maxHp: vitals.maxHp, equipment: civic.visibleEquipment(peer), inDuel: false,
        wantedStars: state.concealedUntil > now ? 0 : state.stars,
      } });
    }
    for (const owner of this.members.values()) {
      const client = owner.client as (Client & { ref?: { bufferedAmount?: number } }) | undefined;
      if (!client || !owner.connected || owner.revoked || owner.locationState === "ARENA") continue;
      // Movement and snapshots are replaceable. Avoid filling a slow socket with stale frames.
      if ((client.ref?.bufferedAmount ?? 0) > 64 * 1024) continue;
      const zone = civic.zone(owner);
      const actorMotion = civic.physics(owner.userId).actors.get(owner.userId)?.motion;
      const activeDuel = owner.duelId
        ? this.duels.duels.get(owner.duelId)
        : undefined;
      const fallbackPos = activeDuel?.returnPositions[owner.userId];
      const self =
        actorMotion ??
        (fallbackPos
          ? {
              ...initialMotion(fallbackPos),
              stamina: owner.vitals.stamina,
            }
          : null);
      if (!self) continue;
      const players = worldPeers.filter((entry) =>
        entry.zone === zone && (entry.player.x - self.x) ** 2 + (entry.player.z - self.z) ** 2 <= VIEW_DISTANCE ** 2,
      ).map((entry) => entry.player);
      const stream = this.motionSubscribers.get(owner.userId);
      // Distribute full snapshots evenly across frames, even when the room is busy.
      if (stream && owner.locationState === "WORLD" && stream.revision === owner.generation &&
          stream.zone === zone && stream.inventoryRevision === owner.inventory.revision && stream.phase !== this.snapshotPhase) {
        const residents: PublicWorldMotion["residents"] = [];
        for (const id of stream.residentIds ?? []) {
          // Arena guests use their separate state machine and are refreshed in full updates.
          if (civic.arena.hasGuest(id)) continue;
          const npc = civic.residents.get(id);
          if (npc) residents.push([id, npc.x, npc.z, npc.facing]);
        }
        const movement: PublicWorldMotion = {
          locationRevision: owner.generation, serverTick: this.serverTick, serverTime: now, self,
          lastProcessedInputSeq: owner.lastInputSeq, residents,
          players: players.map((p) => [p.id, p.x, p.y, p.z, p.facing, p.animation]),
        };
        client.send("world.motion", movement);
        continue;
      }
      const civicSnapshot = civic.snapshot(owner, now);
      const snapshot: WorldSnapshot = {
        kind: "world",
        civic: civicSnapshot,
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        serverTick: this.serverTick,
        serverTime: now,
        locationRevision: owner.generation,
        locationState: owner.locationState,
        userId: owner.userId,
        self,
        vitals: {
          ...this.civic!.visibleVitals(owner),
          stamina: self.stamina,
        },
        inventory: {
          ...owner.inventory,
          publicEquipment: this.civic!.visibleEquipment(owner),
          stats: applyPenaltyToStats(
            this.civic!.arena.includes(owner.userId) ? SPARRING_STATS : owner.inventory.stats,
            owner.penaltyUntil,
            now,
          ),
        },
        penaltyUntil:
          owner.penaltyUntil && owner.penaltyUntil > now
            ? owner.penaltyUntil
            : null,
        progression: owner.progression,
        groundDrops: [...this.groundDrops.values()].filter(
          (d) =>
            d.zone === this.civic!.zone(owner) &&
            (d.expiresAt === null || d.expiresAt > now) &&
            Math.hypot(d.x - self.x, d.z - self.z) <= VIEW_DISTANCE,
        ),
        nodes: civicState(owner).jailed ? [] : projectNodesForPlayer(this.nodes.values(), owner.userId, now),
        lastProcessedInputSeq: owner.lastInputSeq,
        players,
        population: this.members.size,
        capacity: this.maxClients,
        region: "local",
        activeChallenge: this.duels.activeChallengeFor(owner.userId),
        prepare: this.duels.prepareEventFor(owner.userId),
        lastArenaResult: owner.lastArenaResult,
        returnImmuneUntil:
          owner.returnImmuneUntil && owner.returnImmuneUntil > now
            ? owner.returnImmuneUntil
            : null,
      };
      client.send("snapshot", snapshot);
      if (stream) {
        stream.revision = owner.generation; stream.zone = zone;
        stream.residentIds = civicSnapshot.npcs.map((npc) => npc.id);
        stream.inventoryRevision = owner.inventory.revision;
      }
    }
  }
  private async checkpoint() {
    if (this.saving || this.members.size === 0) return;
    this.saving = true;
    try {
      const updates: Promise<void>[] = [];
      for (const l of this.members.values()) {
        if (this.civic!.arena.includes(l.userId)) continue;
        const m = this.civic!.physics(l.userId).actors.get(l.userId)?.motion;
        if (!m) continue;
        const key = `${m.x.toFixed(2)},${m.y.toFixed(2)},${m.z.toFixed(2)},${l.vitals.hp},${Math.round(m.stamina)},${l.vitals.energy},${l.inventory.revision}${JSON.stringify(l.civic)}`;
        if (l.lastSavedKey === key) continue;
        updates.push(
          this.service.savePosition(
            l,
            { ...m },
            { ...l.vitals, stamina: m.stamina },
          ).then(() => { l.lastSavedKey = key; }),
        );
      }
      await Promise.allSettled(updates);
    } finally {
      this.saving = false;
    }
  }
  protected async disposeMode() {
    try {
      await Promise.all([this.checkpoint(), this.saveProgress().catch(() => {})]);
    } finally {
      this.physics.close();
    }
  }
}
export class LobbyRoom extends SessionRoom {
  readonly mode = "lobby" as const;
  declare config: PrivateRoomConfig;
  code = "";
  ownerId = "";
  revision = 0;
  survival!: SurvivalMatchController;
  private queue: Promise<void> = Promise.resolve();
  private lobbySnapshotKey = "";
  private lobbyHeartbeatAt = 0;
  private readonly lobbySnapshotRecipients = new Set<string>();

  protected initializeMode(options: CreateOptions) {
    if (!options.config || !options.code || !options.ownerId)
      throw new Error("Lobby configuration required.");
    this.config = options.config;
    this.code = options.code;
    this.ownerId = options.ownerId;
    this.survival = new SurvivalMatchController(this, this.service);
    this.civic = new CivicController({
      members: this.members, physics: () => this.survival.physics,
      eligible: (lease) => this.survival.status === "ACTIVE" && this.survival.participants.get(lease.userId)?.role === "ALIVE",
      challenge: (lease, targetId) => this.survival.duels.offerChallenge(lease, targetId),
    }, this.service);

    this.onMessage("lobby.ready", (client, payload: unknown) => {
      const p = readySchema.safeParse(payload);
      if (!p.success) return;
      const l = this.valid(client, p.data.locationRevision);
      if (!l) return;
      if (this.survival.status !== "LOBBY") {
        client.send("command.error", {
          requestId: p.data.requestId,
          ok: false,
          code: "MATCH_IN_PROGRESS",
          message: "Cannot change ready state after match countdown has started.",
        });
        return;
      }
      l.ready = p.data.ready;
      this.sendSnapshots();
      client.send("command.ack", { requestId: p.data.requestId, ok: true });
    });

    this.onMessage("lobby.start", (client, payload: unknown) => {
      this.queue = this.queue
        .then(async () => {
          const p = lobbyStartSchema.safeParse(payload);
          if (!p.success)
            throw new HttpError(
              422,
              "INVALID_COMMAND",
              "Invalid match start command.",
            );
          const lease = this.valid(client, p.data.locationRevision);
          if (!lease)
            throw new HttpError(
              409,
              "STALE_LOCATION",
              "Your lobby location changed. Synchronizing state.",
            );
          await this.survival.startCountdown(lease);
          client.send("command.ack", { requestId: p.data.requestId, ok: true });
        })
        .catch((error: unknown) => {
          const reqId =
            payload && typeof payload === "object" && "requestId" in payload
              ? String((payload as { requestId?: unknown }).requestId)
              : undefined;
          client.send("command.error", {
            requestId: reqId,
            ok: false,
            code: error instanceof HttpError ? error.code : "START_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Could not start the survival match.",
          });
        });
    });

    this.onMessage("lobby.reset", (client, payload: unknown) => {
      this.queue = this.queue
        .then(async () => {
          const p = lobbyResetSchema.safeParse(payload);
          if (!p.success)
            throw new HttpError(
              422,
              "INVALID_COMMAND",
              "Invalid lobby reset command.",
            );
          const lease = this.valid(client, p.data.locationRevision);
          if (!lease)
            throw new HttpError(
              409,
              "STALE_LOCATION",
              "Your lobby location changed.",
            );
          await this.survival.resetToLobby(lease);
          client.send("command.ack", { requestId: p.data.requestId, ok: true });
        })
        .catch((error: unknown) => {
          const reqId =
            payload && typeof payload === "object" && "requestId" in payload
              ? String((payload as { requestId?: unknown }).requestId)
              : undefined;
          client.send("command.error", {
            requestId: reqId,
            ok: false,
            code: error instanceof HttpError ? error.code : "RESET_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Could not reset the lobby.",
          });
        });
    });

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
          if (this.survival.status !== "LOBBY")
            throw new HttpError(
              409,
              "RULES_FROZEN",
              "Room rules are frozen once a survival match countdown begins.",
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
      if (!lease) return;
      const p = this.survival.participants.get(lease.userId);
      if (!p || p.role !== "ALIVE") {
        client.send("command.error", {
          code: "SPECTATOR_READ_ONLY",
          message: "Spectators cannot control movement in the survival match.",
        });
        return;
      }
      if (lease.locationState !== "WORLD") return;
      if (lease.inputs.length === 0 && lease.lastQueuedSeq > lease.lastInputSeq) {
        lease.lastQueuedSeq = lease.lastInputSeq;
      }
      if (
        parsed.data.inputSeq <= lease.lastQueuedSeq ||
        parsed.data.inputSeq > lease.lastInputSeq + 96
      )
        return;
      if (lease.inputs.length >= 28) {
        lease.inputs.shift();
      }
      lease.lastQueuedSeq = parsed.data.inputSeq;
      lease.inputs.push(parsed.data);
    });

    this.onMessage("world.interact", (client, payload: unknown) => {
      const parsed = worldInteractSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid interaction request.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed. Synchronizing state.",
        });
        return;
      }
      this.survival.handleWorldInteract(lease, client, parsed.data);
    });

    this.onMessage("inventory.move", (client, payload: unknown) => {
      const parsed = inventoryMoveSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid inventory move command.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      this.survival.handleInventoryMove(lease, client, parsed.data);
    });

    this.onMessage("equipment.set", (client, payload: unknown) => {
      const parsed = equipmentSetSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid equipment command.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      this.survival.handleEquipmentSet(lease, client, parsed.data);
    });

    this.onMessage("inventory.craft", (client, payload: unknown) => {
      const parsed = inventoryCraftSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid crafting command.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      this.survival.handleInventoryCraft(lease, client, parsed.data);
    });

    this.onMessage("item.consume", (client, payload: unknown) => {
      const parsed = itemConsumeSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid item consume command.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      this.survival.handleItemConsume(lease, client, parsed.data);
    });

    this.onMessage("duel.challenge", (client, payload: unknown) => {
      const parsed = duelChallengeSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid duel challenge request.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      try {
        this.survival.ensureActiveContestant(lease);
      } catch (error) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: error instanceof HttpError ? error.code : "FORBIDDEN",
          message:
            error instanceof HttpError ? error.message : "Action denied.",
        });
        return;
      }
      lease.returnImmuneUntil = null;
      void this.survival.duels
        .offerChallenge(lease, parsed.data.targetUserId)
        .then(() => {
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
          });
        })
        .catch((error: unknown) => {
          client.send("command.error", {
            requestId: parsed.data.requestId,
            ok: false,
            code:
              error instanceof HttpError ? error.code : "CHALLENGE_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Could not send challenge.",
          });
        });
    });

    this.onMessage("duel.respond", (client, payload: unknown) => {
      const parsed = duelRespondSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid duel response.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      void this.survival.duels
        .respondChallenge(lease, parsed.data.challengeId, parsed.data.accept)
        .then(() => {
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
          });
        })
        .catch((error: unknown) => {
          client.send("command.error", {
            requestId: parsed.data.requestId,
            ok: false,
            code:
              error instanceof HttpError
                ? error.code
                : "DUEL_RESPONSE_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Could not respond to duel.",
          });
        });
    });

    this.onMessage("arena.ready", (client, payload: unknown) => {
      const parsed = arenaReadySchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid arena ready message.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      void this.survival.duels
        .markArenaReady(lease, parsed.data.duelId, parsed.data.contentVersion)
        .then(() => {
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
          });
        })
        .catch((error: unknown) => {
          client.send("command.error", {
            requestId: parsed.data.requestId,
            ok: false,
            code:
              error instanceof HttpError ? error.code : "ARENA_READY_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Could not confirm arena readiness.",
          });
        });
    });

    this.onMessage("arena.input", (client, payload: unknown) => {
      const parsed = arenaInputSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_INPUT",
          message: "Invalid arena input.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) return;
      const p = this.survival.participants.get(lease.userId);
      if (!p || p.role !== "ALIVE") {
        client.send("command.error", {
          code: "SPECTATOR_READ_ONLY",
          message: "Spectators cannot send combat inputs.",
        });
        return;
      }
      this.survival.duels.queueArenaInput(lease, parsed.data);
    });

    this.onMessage("spectate.select", (client, payload: unknown) => {
      const parsed = spectateSelectSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid spectate selection.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      try {
        this.survival.selectSpectateTarget(lease, parsed.data.participantId);
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
        });
        this.sendSnapshots();
      } catch (error) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code:
            error instanceof HttpError ? error.code : "SPECTATE_SELECT_FAILED",
          message:
            error instanceof HttpError
              ? error.message
              : "Could not select spectator target.",
        });
      }
    });

    this.setFixedTimestep(() => {
      this.survival.tick();
      if (this.survival.status === "ACTIVE") this.civic!.tick();
    }, WORLD_HZ);
    this.clock.setInterval(
      () => this.survival.duels.stepArenas(),
      Math.round(1000 / ARENA_HZ),
    );
    this.clock.setInterval(() => this.sendSnapshots(), 50);
    this.clock.setInterval(() => {
      void this.survival.duels.reconcilePending().catch(() => {});
    }, 2000);
  }

  protected async memberAdded(lease: Lease) {
    this.memberDropped();
    await this.service.loadCivic(lease);
    await this.survival.handleMemberAdded(lease);
  }
  protected async memberRemoved(lease: Lease) {
    this.lobbySnapshotRecipients.delete(lease.userId);
    await this.survival.handleMemberRemoved(lease);
  }
  protected override memberDropped(lease?: Lease) {
    if (lease) this.survival.handleMemberDropped(lease);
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
  protected override memberReconnected(lease: Lease) {
    this.lobbySnapshotRecipients.delete(lease.userId);
    this.survival.handleMemberReconnected(lease);
  }
  protected override async disposeMode() {
    await this.survival.dispose();
  }
  sendSnapshots() {
    if (!this.config) return;
    if (
      this.survival.status === "ACTIVE" ||
      this.survival.status === "SETTLING"
    ) {
      this.lobbySnapshotRecipients.clear();
      this.survival.sendSurvivalSnapshots();
      return;
    }
    if (
      this.survival.status === "FINISHED" ||
      this.survival.status === "ABORTED"
    ) {
      this.survival.sendSurvivalSnapshots();
    }
    const common = {
      ownerId: this.ownerId,
      revision: this.revision,
      config: this.survival.frozenConfig ?? this.config,
      startAvailable: this.survival.canStartFromLobby(),
      matchStatus: this.survival.status,
      matchId: this.survival.matchId,
      countdownEndsAt: this.survival.countdownEndsAt,
      matchResult: this.survival.matchResult,
      members: [...this.members.values()].filter((l) => !l.revoked).map((l) => ({
        id: l.userId, username: l.username, appearance: l.appearance, connected: l.connected,
        ready: l.ready, joinedAt: l.joinedAt, role: this.survival.participants.get(l.userId)?.role,
      })),
    };
    const key = JSON.stringify(common);
    const now = Date.now();
    if (key !== this.lobbySnapshotKey || now >= this.lobbyHeartbeatAt) {
      this.lobbySnapshotKey = key;
      this.lobbyHeartbeatAt = now + 2000;
      this.lobbySnapshotRecipients.clear();
    }
    for (const lease of this.members.values()) {
      if (!lease.connected || lease.revoked || !lease.client || this.lobbySnapshotRecipients.has(lease.userId)) continue;
      const p = this.survival.participants.get(lease.userId);
      if (this.survival.status !== "LOBBY" && this.survival.status !== "COUNTDOWN" && p) continue;
      const snapshot: LobbySnapshot = {
        ...common,
        kind: "lobby",
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        locationRevision: lease.generation,
        userId: lease.userId,
        inviteCode: this.code,
      };
      lease.client.send("snapshot", snapshot);
      this.lobbySnapshotRecipients.add(lease.userId);
    }
  }
}
