import { Room, type Client } from "@colyseus/core";
import {
  ARENA_HZ,
  CAMPFIRE_HAZARD_RADIUS,
  CONTENT_VERSION,
  DECOR,
  DUNGEON_GATE_MONSTER_VALLEY,
  INITIAL_VITALS,
  JAIL_BOXES,
  MAX_HP,
  NODE_RESPAWN_MS,
  POTION_COOLDOWN_MS,
  PROTOCOL_VERSION,
  SPAWN,
  SPARRING_STATS,
  applyPenaltyToStats,
  canGatherNode,
  civicCommandSchema,
  civicLineOfSight,
  isShield,
  type CivicZone,
} from "@clash/shared";
import { initialMotion, NEUTRAL_INPUT, WORLD_HZ } from "@clash/shared/motion";
import {
  abilityEquipSchema,
  arenaInputSchema,
  arenaReadySchema,
  chatSendSchema,
  configureSchema,
  craftRequestSchema,
  duelChallengeSchema,
  duelRespondSchema,
  emotePlaySchema,
  equipmentSetSchema,
  inventoryCombineSchema,
  inventoryCraftSchema,
  inventoryMoveSchema,
  itemConsumeSchema,
  lobbyResetSchema,
  lobbyStartSchema,
  readySchema,
  skillUnlockSchema,
  spectateSelectSchema,
  worldInputSchema,
  worldInteractSchema,
  VIEW_DISTANCE,
  type LobbySnapshot,
  type PrivateRoomConfig,
  type PublicPlayer,
  type PublicWorldMotion,
  type WorldSnapshot,
} from "@clash/shared/multiplayer";
import type { Lease, MultiplayerService } from "./service.js";
import { WorldPhysics } from "./physics.js";
import { DuelCoordinator } from "./duel.js";
import { SurvivalMatchController } from "./survival.js";
import { HttpError } from "../http-error.js";
import { CivicController, civicState } from "./civic.js";
import { readSettlementSave } from "./settlement.js";
import {
  commitNodeGather,
  createLiveNodes,
  projectNodesForPlayer,
  validateAndReserveNode,
  type LiveNodeState,
} from "./node-state.js";

export interface CreateOptions {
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
  abstract readonly mode: "public" | "lobby" | "tdm";
  service!: MultiplayerService;
  readonly members = new Map<string, Lease>();
  config?: PrivateRoomConfig;
  maxMessagesPerSecond = 75;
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
    this.onMessage("chat.send", (client, payload: unknown) => {
      const parsed = chatSendSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid chat message.",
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
      const isSpectator =
        this.mode === "lobby" &&
        (this as unknown as LobbyRoom).survival.status !== "LOBBY" &&
        (this as unknown as LobbyRoom).survival.participants.get(lease.userId)
          ?.role !== "ALIVE";
      try {
        const msg = this.service.expansion.sendChatMessage({
          roomId: this.roomId,
          senderId: lease.userId,
          senderUsername: lease.username,
          isSpectator,
          requestedChannel: parsed.data.channel,
          rawText: parsed.data.text,
        });
        for (const peer of this.members.values()) {
          if (!peer.connected || peer.revoked) continue;
          if (peer.blockedUsers?.has(lease.userId)) continue;
          const peerSpectator =
            this.mode === "lobby" &&
            (this as unknown as LobbyRoom).survival.status !== "LOBBY" &&
            (this as unknown as LobbyRoom).survival.participants.get(
              peer.userId,
            )?.role !== "ALIVE";
          if (msg.channel === "spectator" && !peerSpectator) continue;
          peer.client?.send("chat.message", msg);
        }
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
        });
        this.sendSnapshots();
      } catch (error) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: error instanceof HttpError ? error.code : "CHAT_FAILED",
          message:
            error instanceof HttpError
              ? error.message
              : "Could not send chat message.",
        });
      }
    });
    this.onMessage("emote.play", (client, payload: unknown) => {
      const parsed = emotePlaySchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid emote command.",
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
      const isSpectator =
        this.mode === "lobby" &&
        (this as unknown as LobbyRoom).survival.status !== "LOBBY" &&
        (this as unknown as LobbyRoom).survival.participants.get(lease.userId)
          ?.role !== "ALIVE";
      if (isSpectator) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "SPECTATOR_READ_ONLY",
          message: "Spectators cannot perform character emotes.",
        });
        return;
      }
      try {
        const evt = this.service.expansion.playEmote({
          roomId: this.roomId,
          senderId: lease.userId,
          senderUsername: lease.username,
          emoteId: parsed.data.emoteId,
        });
        for (const peer of this.members.values()) {
          if (!peer.connected || peer.revoked) continue;
          if (peer.blockedUsers?.has(lease.userId)) continue;
          peer.client?.send("emote.played", evt);
        }
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
        });
        this.sendSnapshots();
      } catch (error) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: error instanceof HttpError ? error.code : "EMOTE_FAILED",
          message:
            error instanceof HttpError
              ? error.message
              : "Could not play emote.",
        });
      }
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
    this.allowReconnection(client, this.service.graceSeconds);
    this.memberDropped(lease);
    this.sendSnapshots();
  }
  protected memberDropped(_lease?: Lease) { }
  protected memberReconnected(_lease: Lease) { }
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
        _reservedSeats?: Set<string> | Record<string, unknown>;
        _reservedSeatTimeouts?: Record<string, NodeJS.Timeout>;
      };
      const hasReservedSeat =
        Boolean(lease.clientId) &&
        (internal._reservedSeats instanceof Set
          ? internal._reservedSeats.has(lease.clientId!)
          : Boolean(
              internal._reservedSeats &&
                lease.clientId! in internal._reservedSeats,
            ));
      if (lease.clientId && hasReservedSeat) {
        if (internal._reservedSeats instanceof Set) {
          internal._reservedSeats.delete(lease.clientId);
        } else if (internal._reservedSeats) {
          delete (internal._reservedSeats as Record<string, unknown>)[
            lease.clientId
          ];
        }
        const timer = internal._reservedSeatTimeouts?.[lease.clientId];
        if (timer) {
          clearTimeout(timer);
          delete internal._reservedSeatTimeouts![lease.clientId];
        }
        if (this.locked && this.service.occupancy(this.roomId) - 1 < this.maxClients) {
          void this.unlock().catch(() => { });
        }
      }
      return this.service.release(lease);
    }
    const removal = (async () => {
      try {
        await this.memberRemoved(lease);
      } finally {
        this.civic?.remove(lease.userId);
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
      .catch(() => { });
    return removal;
  }
  async onDispose() {
    try {
      await this.disposeMode();
    } finally {
      this.civic?.close();
      await this.service.roomClosed(this);
    }
  }
  protected async disposeMode() { }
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
  physics!: WorldPhysics;
  duels!: DuelCoordinator;
  private serverTick = 0;
  readonly timings: number[] = [];
  readonly nodes: Map<string, LiveNodeState> = createLiveNodes();
  private nodesDirty = true;
  private saving = false;
  private progressReady: Promise<void> | null = null;
  private progressDirty = false;
  private lastSnapshotAt = 0;
  private snapshotPhase = 0;
  private nextMotionPhase = 0;
  private readonly motionSubscribers = new Map<string, {
    phase: number; revision?: string; zone?: CivicZone; residentIds?: string[]; inventoryRevision?: number;
  }>();

  private loadProgress() {
    return this.progressReady ??= Promise.all([
      this.service.prisma.publicWorldProgress.findUnique({ where: { shard: this.shardNumber } }),
      this.civic!.openEconomy(),
    ]).then(([row]) => {
      const progress = row && readSettlementSave(row.state);
      if (progress) this.civic!.loadProgress(progress);
    }).catch((error: unknown) => {
      this.progressReady = null;
      throw error;
    });
  }

  protected initializeMode(options: CreateOptions) {
    this.shardNumber = options.shardNumber ?? 1;
    this.physics = new WorldPhysics();
    this.civic = new CivicController({
      members: this.members, physics: () => this.physics, eligible: () => true, livingWorld: true, worldShard: this.shardNumber,
      challenge: (lease, targetId) => this.duels.startCivicDuel(lease, targetId),
    }, this.service);
    this.onMessage("net.public-motion", (client, value: unknown) => {
      const lease = typeof value === "string" ? this.valid(client, value) : null;
      if (lease && !this.motionSubscribers.has(lease.userId)) {
        this.motionSubscribers.set(lease.userId, { phase: this.nextMotionPhase++ % 4 });
      }
    });
    this.duels = new DuelCoordinator(this.service, this.roomId, {
      getMember: (userId) => this.members.get(userId),
      canStartNewDuel: (a, b) => {
        if (civicState(a).jailed || civicState(b).jailed || this.civic!.arena.isEngaged(a.userId) ||
          this.civic!.arena.isEngaged(b.userId) || this.civic!.isPitFighter(a.userId) || this.civic!.isPitFighter(b.userId))
          throw new HttpError(409, "DUEL_UNAVAILABLE", "A fighter is already in custody or booked in an arena.");
      },
      getWorldPosition: (userId) => {
        const motion = this.physics.actors.get(userId)?.motion;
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
      if (
        !lease ||
        lease.locationState !== "WORLD" ||
        parsed.data.inputSeq <= lease.lastQueuedSeq ||
        parsed.data.inputSeq > lease.lastInputSeq + 64 ||
        lease.inputs.length >= 8
      )
        return;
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
        if (lease.locationState !== "WORLD")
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
        const zone = this.civic!.zone(lease);
        const jailed = zone === "jail";
        const actor = this.civic!.physics(lease.userId).actors.get(lease.userId);
        if (
          !actor ||
          zone === "monster_valley" ||
          jailed !== nodeState.def.id.startsWith("jail-node-") ||
          !canGatherNode(
            nodeState.def,
            actor.motion.x,
            actor.motion.y,
            actor.motion.z,
          ) ||
          (jailed && !civicLineOfSight(actor.motion, nodeState.def, JAIL_BOXES))
        )
          throw new HttpError(
            409,
            "OUT_OF_RANGE",
            "Move within 2.5m with a clear line of sight to gather this resource.",
          );
        const now = Date.now();
        validateAndReserveNode(nodeState, lease.userId, now);
        const respawnAt = now + NODE_RESPAWN_MS;
        try {
          const result = await this.service.inventory.gatherNode({
            userId: lease.userId,
            worldId: this.roomId,
            node: nodeState.def,
            claimEpoch: nodeState.claimEpoch,
            requestId: parsed.data.requestId,
            expectedInventoryRevision: parsed.data.expectedInventoryRevision,
            respawnAt,
          });
          commitNodeGather(nodeState, lease.userId, now);
          this.nodesDirty = true;
          lease.inventory = result.snapshot;
          if (!result.replayed) {
            await this.service.expansion
              .recordWorldDelta({
                worldId: this.roomId,
                entityId: nodeState.def.id,
                state: {
                  available: nodeState.available,
                  claimEpoch: nodeState.claimEpoch,
                  claimedBy: lease.userId,
                },
                respawnAt,
              })
              .catch(() => { });
            const chRes = await this.service.expansion
              .recordGatherForChallenges({
                userId: lease.userId,
                scope: "PUBLIC",
                requestId: parsed.data.requestId,
                definitionId: nodeState.def.definitionId,
                quantity: nodeState.def.quantity,
              })
              .catch(() => ({ completedNow: false, progression: undefined }));
            if (chRes.progression) lease.progression = chRes.progression;
            lease.challenges = await this.service.expansion
              .getPlayerChallenges(lease.userId)
              .catch(() => lease.challenges);
          }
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
        if (parsed.data.fromContainerId && parsed.data.toContainerId) {
          const transferred =
            await this.service.inventory.transferBetweenContainers({
              userId: lease.userId,
              fromContainerId: parsed.data.fromContainerId,
              toContainerId: parsed.data.toContainerId,
              fromSlot: parsed.data.fromSlot,
              toSlot: parsed.data.toSlot,
              quantity: parsed.data.quantity,
              expectedFromRevision: parsed.data.expectedRevision,
              expectedToRevision: parsed.data.expectedToRevision,
              requestId: parsed.data.requestId,
            });
          lease.inventory = transferred.backpack;
          lease.storage = transferred.storage;
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
            resultingRevision: transferred.resultingRevision,
            serverTick: this.serverTick,
          });
          this.sendSnapshots();
          return;
        }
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
        await this.service.expansion
          .grantAchievement(
            lease.userId,
            "master_crafter",
            parsed.data.requestId,
          )
          .catch(() => { });
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: result.resultingRevision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.onMessage("craft.request", (client, payload: unknown) => {
      const parsed = craftRequestSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid craft request command.",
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
        const result = await this.service.inventory.craftByRecipeId({
          userId: lease.userId,
          requestId: parsed.data.requestId,
          recipeId: parsed.data.recipeId,
          count: parsed.data.count,
          expectedRevision: parsed.data.expectedRevision,
          targetItemInstanceId: parsed.data.targetItemInstanceId,
          sourceItemInstanceId: parsed.data.sourceItemInstanceId,
        });
        lease.inventory = result.snapshot;
        await this.service.expansion
          .grantAchievement(
            lease.userId,
            "master_crafter",
            parsed.data.requestId,
          )
          .catch(() => { });
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: result.resultingRevision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.onMessage("skill.unlock", (client, payload: unknown) => {
      const parsed = skillUnlockSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid skill unlock command.",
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
        lease.progression = await this.service.expansion.unlockSkill({
          userId: lease.userId,
          skillId: parsed.data.skillId,
          expectedProgressionRevision: parsed.data.expectedProgressionRevision,
        });
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: lease.progression.revision,
          serverTick: this.serverTick,
        });
        this.sendSnapshots();
      });
    });

    this.onMessage("ability.equip", (client, payload: unknown) => {
      const parsed = abilityEquipSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid ability equip command.",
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
        lease.progression = await this.service.expansion.equipAbility({
          userId: lease.userId,
          slot: parsed.data.slot,
          abilityId: parsed.data.abilityId,
          expectedProgressionRevision: parsed.data.expectedProgressionRevision,
        });
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
          resultingRevision: lease.progression.revision,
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
          hp: Math.min(MAX_HP, Math.max(1, result.hp)),
        };
        const actor = this.physics.actors.get(lease.userId);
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

    this.setFixedTimestep(() => this.tick(), WORLD_HZ);
    this.clock.setInterval(
      () => this.duels.stepArenas(),
      Math.round(1000 / ARENA_HZ),
    );
    this.clock.setInterval(() => this.sendSnapshots(), 50);
    this.clock.setInterval(() => {
      void this.duels.reconcilePending().catch(() => { });
    }, 2000);
    this.clock.setInterval(() => {
      void this.checkpoint().catch(() => { });
    }, 10000);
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
    const physics = this.civic!.physics(userId);
    const actor = physics.actors.get(userId);
    if (
      !lease ||
      !actor ||
      lease.civic?.jailed ||
      amount <= 0 ||
      lease.locationState !== "WORLD" ||
      (lease.returnImmuneUntil !== null && lease.returnImmuneUntil > Date.now())
    )
      return;
    const nextHp = Math.round(lease.vitals.hp - amount);
    if (nextHp <= 0) {
      lease.vitals = { ...INITIAL_VITALS };
      const respawn = this.civic!.zone(lease) === "monster_valley"
        ? DUNGEON_GATE_MONSTER_VALLEY.spawn
        : { x: SPAWN[0], y: SPAWN[1], z: SPAWN[2] };
      physics.teleport(
        userId,
        respawn,
        INITIAL_VITALS.stamina,
      );
    } else {
      lease.vitals = {
        ...lease.vitals,
        hp: Math.min(MAX_HP, nextHp),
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
    const physics = this.civic!.physics(lease.userId);
    const actor = physics.actors.get(lease.userId);
    try {
      if (actor) {
        lease.vitals.stamina = actor.motion.stamina;
        await this.service.savePosition(lease, actor.motion, lease.vitals);
      }
    } finally {
      physics.remove(lease.userId);
    }
  }
  private tick() {
    if (this.members.size === 0) return;
    const start = performance.now();
    this.serverTick++;
    const now = Date.now();
    for (const nodeState of this.nodes.values()) {
      if (
        !nodeState.available &&
        nodeState.respawnAt !== null &&
        now >= nodeState.respawnAt
      ) {
        nodeState.available = true;
        nodeState.respawnAt = null;
        nodeState.claimEpoch += 1;
        nodeState.reservedBy = null;
        this.nodesDirty = true;
      }
    }
    let anyMoved = false;
    let jailMoved = false;
    let monsterValleyMoved = false;
    for (const lease of this.members.values()) {
      const physics = this.civic!.physics(lease.userId);
      const command =
        lease.connected && !lease.revoked ? lease.inputs.shift() : undefined;
      const input = command?.input ?? NEUTRAL_INPUT;
      if (input.forward || input.right || input.jump || input.dodge) this.civic!.stopResting(lease.userId);
      if (physics.move(lease.userId, input, isShield(this.civic!.visibleEquipment(lease).offhand))) {
        if (physics === this.physics) anyMoved = true;
        else if (physics === this.civic!.jail) jailMoved = true;
        else monsterValleyMoved = true;
      }
      if (command) lease.lastInputSeq = command.inputSeq;
      const actor = physics.actors.get(lease.userId);
      if (actor) {
        lease.vitals.stamina = actor.motion.stamina;
        const inVillage = this.civic!.zone(lease) === "village";
        // Standing directly in the campfire flames (9, 5) deals 10 heat damage per second down to 10 HP.
        if (
          this.serverTick % WORLD_HZ === 0 &&
          inVillage &&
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
        if (
          this.serverTick % WORLD_HZ === 0 &&
          inVillage &&
          lease.locationState === "WORLD"
        ) {
          void this.service.expansion
            .checkLandmarkDiscovery({
              userId: lease.userId,
              mode: "public",
              locationState: lease.locationState,
              x: actor.motion.x,
              z: actor.motion.z,
            })
            .then(async (res) => {
              if (res.landmarkId) {
                if (res.progression) lease.progression = res.progression;
                lease.challenges =
                  await this.service.expansion.getPlayerChallenges(
                    lease.userId,
                  );
              }
            })
            .catch(() => { });
        }
      }
    }
    if (anyMoved) {
      this.physics.step();
    }
    if (jailMoved) this.civic!.jail.step();
    if (monsterValleyMoved) this.civic!.monsterValley.step();
    this.civic!.tick(now);
    this.timings.push(performance.now() - start);
    if (this.timings.length > 900) this.timings.shift();
  }
  sendSnapshots() {
    if (!this.physics || this.members.size === 0) return;
    const civic = this.civic!;
    const now = Date.now();
    if (now - this.lastSnapshotAt < 40) return;
    this.lastSnapshotAt = now;
    this.snapshotPhase = (this.snapshotPhase + 1) % 4;
    if (this.nodesDirty) {
      this.nodesDirty = false;
    }
    const worldPeers: { zone: CivicZone; player: PublicPlayer }[] = [];
    for (const peer of this.members.values()) {
      if (peer.locationState !== "WORLD") continue;
      const m = civic.physics(peer.userId).actors.get(peer.userId)?.motion;
      if (!m) continue;
      const vitals = civic.visibleVitals(peer), state = civicState(peer);
      worldPeers.push({ zone: civic.zone(peer), player: {
        id: peer.userId, username: peer.username, appearance: peer.appearance, connected: peer.connected,
        x: m.x, y: m.y, z: m.z, facing: m.facing, animation: m.animation,
        hp: vitals.hp, maxHp: vitals.maxHp, equipment: civic.visibleEquipment(peer), inDuel: false,
        restingBedId: civic.restingBedId(peer.userId),
        wantedStars: state.concealedUntil > now ? 0 : state.stars,
      } });
    }
    for (const owner of this.members.values()) {
      const client = owner.client as (Client & { ref?: { bufferedAmount?: number } }) | undefined;
      if (!client || !owner.connected || owner.revoked || (client.ref?.bufferedAmount ?? 0) > 64 * 1024) continue;
      if (owner.locationState === "ARENA") continue;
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
      const zone = civic.zone(owner);
      const players = worldPeers.filter((entry) =>
        entry.zone === zone && (entry.player.x - self.x) ** 2 + (entry.player.z - self.z) ** 2 <= VIEW_DISTANCE ** 2,
      ).map((entry) => entry.player);
      const stream = this.motionSubscribers.get(owner.userId);
      if (stream && owner.locationState === "WORLD" && stream.revision === owner.generation &&
        stream.zone === zone && stream.inventoryRevision === owner.inventory.revision && stream.phase !== this.snapshotPhase) {
        const residents: PublicWorldMotion["residents"] = [];
        for (const id of stream.residentIds ?? []) {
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
          ...civic.visibleVitals(owner),
          stamina: self.stamina,
        },
        inventory: {
          ...owner.inventory,
          publicEquipment: civic.visibleEquipment(owner),
          stats: applyPenaltyToStats(civic.arena.includes(owner.userId) ? SPARRING_STATS : owner.inventory.stats, owner.penaltyUntil, now),
        },
        storage: owner.storage ?? null,
        progression: owner.progression,
        challenges: owner.challenges ?? [],
        chatHistory: this.service.expansion.getVisibleChatHistory(
          this.roomId,
          false,
          owner.blockedUsers,
        ),
        recentEmotes: this.service.expansion.getRecentEmotes(this.roomId, now),
        dayTimeRatio: Number(((((now / 180_000) % 1) + 1) % 1).toFixed(4)),
        nodes: projectNodesForPlayer(
          this.nodes.values(),
          owner.userId,
          now,
        ).filter((node) => {
          if (zone === "monster_valley") return false;
          return (zone === "jail") === node.id.startsWith("jail-node-");
        }),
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
        stream.revision = owner.generation;
        stream.zone = zone;
        stream.residentIds = civicSnapshot.npcs.map((npc) => npc.id);
        stream.inventoryRevision = owner.inventory.revision;
      }
    }
  }
  private async checkpoint() {
    if (this.saving || !this.progressReady) return;
    this.saving = true;
    try {
      const updates: Promise<void>[] = [];
      const civic = this.civic!;
      if (civic.takeProgressChanged()) this.progressDirty = true;
      const state = this.progressDirty ? civic.saveProgress() : undefined;
      if (state?.epoch) {
        this.progressDirty = false;
        updates.push(this.service.prisma.publicWorldProgress.upsert({
          where: { shard: this.shardNumber }, create: { shard: this.shardNumber, state }, update: { state },
        }).then(() => {}).catch((error: unknown) => {
          this.progressDirty = true;
          throw error;
        }));
      }
      for (const l of this.members.values()) {
        if (civic.arena.includes(l.userId)) continue;
        const m = civic.physics(l.userId).actors.get(l.userId)?.motion;
        if (!m) continue;
        const key = `${m.x.toFixed(2)},${m.y.toFixed(2)},${m.z.toFixed(2)},${l.vitals.hp},${Math.round(m.stamina)},${l.vitals.energy},${l.inventory.revision},${JSON.stringify(l.civic)}`;
        if (l.lastSavedKey === key) continue;
        l.lastSavedKey = key;
        updates.push(
          this.service.savePosition(
            l,
            { ...m },
            { ...l.vitals, stamina: m.stamina },
          ),
        );
      }
      if (updates.length > 0) await Promise.all(updates);
    } finally {
      this.saving = false;
    }
  }
  async flushCheckpoint() {
    await this.checkpoint();
  }
  protected async disposeMode() {
    try {
      await this.flushCheckpoint();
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

  protected initializeMode(options: CreateOptions) {
    if (!options.config || !options.code || !options.ownerId)
      throw new Error("Lobby configuration required.");
    this.config = options.config;
    this.code = options.code;
    this.ownerId = options.ownerId;
    this.survival = new SurvivalMatchController(this, this.service);
    this.civic = new CivicController({
      members: this.members,
      physics: () => this.survival.physics,
      eligible: (lease) => this.survival.status === "ACTIVE" && this.survival.participants.get(lease.userId)?.role === "ALIVE",
      challenge: (lease, targetId) => this.survival.duels.startCivicDuel(lease, targetId),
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
      if (
        lease.locationState !== "WORLD" ||
        parsed.data.inputSeq <= lease.lastQueuedSeq ||
        parsed.data.inputSeq > lease.lastInputSeq + 64 ||
        lease.inputs.length >= 8
      )
        return;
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

    this.onMessage("craft.request", (client, payload: unknown) => {
      const parsed = craftRequestSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid craft request command.",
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
      this.survival.handleCraftRequest(lease, client, parsed.data);
    });

    this.onMessage("skill.unlock", (client, payload: unknown) => {
      const reqId =
        payload && typeof payload === "object" && "requestId" in payload
          ? String((payload as { requestId?: unknown }).requestId)
          : undefined;
      client.send("command.error", {
        requestId: reqId,
        ok: false,
        code: "MODE_FORBIDDEN",
        message:
          "Public skill unlocks are disabled in isolated private survival matches.",
      });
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
      void this.survival.duels.reconcilePending().catch(() => { });
    }, 2000);
  }

  protected async memberAdded(lease: Lease) {
    this.memberDropped();
    await this.service.loadCivic(lease);
    await this.survival.handleMemberAdded(lease);
  }
  protected async memberRemoved(lease: Lease) {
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
      void this.service.ownerChanged(this.roomId, this.ownerId).catch(() => { });
    }
  }
  protected override memberReconnected(lease: Lease) {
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
      this.survival.sendSurvivalSnapshots();
      return;
    }
    if (
      this.survival.status === "FINISHED" ||
      this.survival.status === "ABORTED"
    ) {
      this.survival.sendSurvivalSnapshots();
    }
    const startAvailable = this.survival.canStartFromLobby();
    for (const lease of this.members.values()) {
      if (!lease.connected || lease.revoked) continue;
      const p = this.survival.participants.get(lease.userId);
      const snapshot: LobbySnapshot = {
        kind: "lobby",
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        locationRevision: lease.generation,
        userId: lease.userId,
        ownerId: this.ownerId,
        revision: this.revision,
        config: { ...(this.survival.frozenConfig ?? this.config) },
        inviteCode: this.code,
        startAvailable,
        matchStatus: this.survival.status,
        matchId: this.survival.matchId,
        countdownEndsAt: this.survival.countdownEndsAt,
        matchResult: this.survival.matchResult,
        members: [...this.members.values()]
          .filter((l) => !l.revoked)
          .map((l) => ({
            id: l.userId,
            username: l.username,
            appearance: l.appearance,
            connected: l.connected,
            ready: l.ready,
            joinedAt: l.joinedAt,
            role: this.survival.participants.get(l.userId)?.role,
          })),
      };
      if (this.survival.status === "LOBBY" || this.survival.status === "COUNTDOWN" || !p) {
        lease.client?.send("snapshot", snapshot);
      }
    }
  }
}
