import { randomBytes, randomUUID } from "node:crypto";
import type { Client } from "@colyseus/core";
import {
  BASE_INVENTORY_SLOTS,
  CAMPFIRE_HAZARD_RADIUS,
  DECOR,
  EMPTY_EQUIPPED_ITEMS,
  EMPTY_PUBLIC_EQUIPMENT,
  INITIAL_VITALS,
  MAX_HP,
  POTION_COOLDOWN_MS,
  PROTOCOL_VERSION,
  RETURN_IMMUNITY_MS,
  SPAWN,
  SURVIVAL_ZONE_INITIAL_RADIUS,
  canGatherNode,
  computeSurvivalZoneState,
  isPointInsideSafeZone,
  isShield,
  type Appearance,
  type EquipmentSlotName,
  type InventorySnapshot,
  type ItemId,
  type SurvivalZoneSnapshot,
  type WorldNodeState,
} from "@clash/shared";
import { initialMotion, NEUTRAL_INPUT, WORLD_HZ } from "@clash/shared/motion";
import {
  AUTO_ENCOUNTER_DWELL_MS,
  AUTO_ENCOUNTER_RANGE,
  FINAL_DUEL_WARNING_MS,
  MAX_SPECTATORS,
  RECONNECT_SECONDS,
  SPECTATOR_DELAY_MS,
  SURVIVAL_COUNTDOWN_MS,
  SURVIVAL_DEADLINE_MS,
  VIEW_DISTANCE,
  type ArenaResultEvent,
  type MatchResultEvent,
  type MatchStandingEntry,
  type PrivateRoomConfig,
  type PublicPlayer,
  type SpectatorProjection,
  type SurvivalMatchStatus,
  type SurvivalParticipantRole,
  type SurvivalParticipantSummary,
  type SurvivalState,
  type WorldSnapshot,
} from "@clash/shared/multiplayer";
import { digest } from "../security.js";
import { HttpError } from "../http-error.js";
import { civicState } from "./civic.js";
import { WorldPhysics } from "./physics.js";
import {
  DuelCoordinator,
  selectSafeWorldDestination,
  type ActiveDuelSession,
} from "./duel.js";
import type { Lease, MultiplayerService } from "./service.js";
import type { LobbyRoom } from "./rooms.js";
import {
  commitNodeGather,
  createLiveNodes,
  projectNodesForPlayer,
  validateAndReserveNode,
  type LiveNodeState,
} from "./node-state.js";

export interface LiveSurvivalParticipant {
  userId: string;
  username: string;
  appearance: Appearance;
  role: SurvivalParticipantRole;
  duelWins: number;
  damageDealt: number;
  eliminationReason: string | null;
  eliminatedById: string | null;
  eliminatedAt: number | null;
  placement: number | null;
  sourceOutcomeIds: string[];
  spectatingTargetId: string | null;
  worldDisconnectUntil: number | null;
  joinedOrder: number;
}

interface SpectatorHistoryFrame {
  timestamp: number;
  serverTick: number;
  players: PublicPlayer[];
  nodes: WorldNodeState[];
  arenas: Map<string, ActiveDuelSession["sim"]>;
  playerDuelMap: Map<string, string>;
}

const EMPTY_SPECTATOR_INVENTORY: InventorySnapshot = {
  containerId: "spectator",
  scope: "MATCH",
  scopeId: "spectator",
  revision: 0,
  capacity: BASE_INVENTORY_SLOTS,
  locked: true,
  items: [],
  equipment: { ...EMPTY_EQUIPPED_ITEMS },
  publicEquipment: { ...EMPTY_PUBLIC_EQUIPMENT },
  stats: { attack: 10, defense: 0 },
};

// 10 distinct spawn candidates arranged on a 9.5m ring around village plaza (0, 1.1, 12)
// Adjacent points are ~5.87m apart (> 3.0m auto-encounter range) so contestants do not auto-pair on spawn.
const PRIVATE_SPAWN_RING: readonly [number, number, number][] = Array.from(
  { length: 10 },
  (_, i) => {
    const angle = (i / 10) * Math.PI * 2;
    return [
      Number((Math.cos(angle) * 9.5).toFixed(2)),
      SPAWN[1],
      Number((12 + Math.sin(angle) * 9.5).toFixed(2)),
    ] as [number, number, number];
  },
);

export class SurvivalMatchController {
  status: SurvivalMatchStatus = "LOBBY";
  matchId: string | null = null;
  frozenConfig: PrivateRoomConfig | null = null;
  countdownEndsAt: number | null = null;
  startedAt = 0;
  deadlineAt = 0;
  seedSecret = "";
  seedCommitment = "";
  finalDuelWarningEndsAt: number | null = null;
  matchResult: MatchResultEvent | null = null;

  countdownDurationMs = SURVIVAL_COUNTDOWN_MS;
  matchDurationMs = SURVIVAL_DEADLINE_MS;
  autoEncounterDwellMs = AUTO_ENCOUNTER_DWELL_MS;
  finalDuelWarningMs = FINAL_DUEL_WARNING_MS;
  spectatorDelayMs = SPECTATOR_DELAY_MS;
  worldDisconnectSeconds = RECONNECT_SECONDS;
  zoneInitialRadius = SURVIVAL_ZONE_INITIAL_RADIUS;
  zoneTimeScale = 1;
  zoneActivatedAt = 0;

  currentZone(now = Date.now()): SurvivalZoneSnapshot | null {
    if (!this.frozenConfig?.zoneEnabled) return null;
    const baseTime = this.zoneActivatedAt || this.startedAt || now;
    return computeSurvivalZoneState(
      Math.max(0, now - baseTime),
      this.zoneInitialRadius,
      this.zoneTimeScale,
    );
  }

  physics!: WorldPhysics;
  duels!: DuelCoordinator;
  readonly nodes = new Map<string, LiveNodeState>();
  readonly participants = new Map<string, LiveSurvivalParticipant>();
  private proximityDwell = new Map<string, number>();
  private spectatorHistory: SpectatorHistoryFrame[] = [];
  private pendingOutcomes: {
    duel: ActiveDuelSession;
    resultEvent: ArenaResultEvent;
  }[] = [];
  private batchQueue: Promise<void> = Promise.resolve();
  private serverTick = 0;
  private joinCounter = 0;
  private CommittingStart = false;
  private finalizingMatch = false;
  private autoPairingInFlight = false;

  constructor(
    readonly room: LobbyRoom,
    readonly service: MultiplayerService,
  ) {
    this.physics = new WorldPhysics();
    this.duels = new DuelCoordinator(this.service, this.room.roomId, {
      mode: "survival",
      getScope: () => ({
        scope: "MATCH",
        scopeId: this.matchId ?? this.room.roomId,
      }),
      canStartNewDuel: (leaseA, leaseB) => {
        if (this.status !== "ACTIVE") {
          throw new HttpError(
            409,
            "MATCH_NOT_ACTIVE",
            "New duels can only begin while the survival match is active.",
          );
        }
        if (Date.now() >= this.deadlineAt) {
          throw new HttpError(
            409,
            "MATCH_DEADLINE_REACHED",
            "The 15-minute match deadline has been reached. Settling active fights.",
          );
        }
        const pA = this.participants.get(leaseA.userId);
        const pB = this.participants.get(leaseB.userId);
        if (!pA || pA.role !== "ALIVE" || !pB || pB.role !== "ALIVE") {
          throw new HttpError(
            403,
            "SPECTATOR_READ_ONLY",
            "Only active surviving contestants can enter a duel.",
          );
        }
      },
      onSurvivalOutcomeCommitted: async (duel, resultEvent) => {
        this.pendingOutcomes.push({ duel, resultEvent });
        await this.flushBatch();
      },
      getMember: (userId) => this.room.members.get(userId),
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
      sendWorldSnapshots: () => this.room.sendSnapshots(),
    });
    this.resetNodes();
  }

  private resetNodes() {
    this.nodes.clear();
    for (const [id, node] of createLiveNodes()) {
      this.nodes.set(id, node);
    }
  }

  /** Total alive contestants, including those currently reserved, transferring, fighting, or settling in child arenas (D11, D14) */
  aliveParticipants(): LiveSurvivalParticipant[] {
    return [...this.participants.values()]
      .filter((p) => p.role === "ALIVE")
      .sort((a, b) => a.joinedOrder - b.joinedOrder);
  }

  aliveCount(): number {
    return this.aliveParticipants().length;
  }

  activeArenaCount(): number {
    return this.duels.duels.size + this.pendingOutcomes.length;
  }

  canStartFromLobby(): boolean {
    if (this.status !== "LOBBY") return false;
    const activeMembers = [...this.room.members.values()].filter(
      (m) => m.connected && !m.revoked,
    );
    return (
      activeMembers.length >= 2 &&
      activeMembers.length <= this.room.config.capacity &&
      activeMembers.every((m) => m.ready)
    );
  }

  async startCountdown(caller: Lease): Promise<{ matchId: string }> {
    if (caller.userId !== this.room.ownerId) {
      throw new HttpError(
        403,
        "HOST_ONLY",
        "Only the lobby host can start the survival match.",
      );
    }
    if (this.status !== "LOBBY") {
      throw new HttpError(
        409,
        "MATCH_ALREADY_STARTED",
        "A survival match is already in progress.",
      );
    }
    const connectedMembers = [...this.room.members.values()]
      .filter((m) => m.connected && !m.revoked)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    if (connectedMembers.length < 2) {
      throw new HttpError(
        409,
        "NOT_ENOUGH_PLAYERS",
        "At least 2 ready adventurers are required to start a survival match.",
      );
    }
    if (!connectedMembers.every((m) => m.ready)) {
      throw new HttpError(
        409,
        "PLAYERS_NOT_READY",
        "All adventurers in the lobby must mark ready before starting.",
      );
    }

    const matchId = randomUUID();
    const frozenConfig: PrivateRoomConfig = { ...this.room.config };
    const seedSecret = randomBytes(32).toString("hex");
    const seedCommitment = digest(seedSecret);
    const now = Date.now();
    const countdownEndsAt = now + this.countdownDurationMs;
    const deadlineAt = countdownEndsAt + this.matchDurationMs;

    this.matchId = matchId;
    this.frozenConfig = frozenConfig;
    this.seedSecret = seedSecret;
    this.seedCommitment = seedCommitment;
    this.countdownEndsAt = countdownEndsAt;
    this.startedAt = now;
    this.deadlineAt = deadlineAt;
    this.finalDuelWarningEndsAt = null;
    this.matchResult = null;
    this.participants.clear();
    this.proximityDwell.clear();
    this.spectatorHistory = [];
    this.pendingOutcomes = [];
    this.joinCounter = 0;

    for (const member of connectedMembers) {
      this.participants.set(member.userId, {
        userId: member.userId,
        username: member.username,
        appearance: member.appearance,
        role: "ALIVE",
        duelWins: 0,
        damageDealt: 0,
        eliminationReason: null,
        eliminatedById: null,
        eliminatedAt: null,
        placement: null,
        sourceOutcomeIds: [],
        spectatingTargetId: null,
        worldDisconnectUntil: null,
        joinedOrder: ++this.joinCounter,
      });
    }

    await this.service.prisma.$transaction(async (tx) => {
      await tx.roomConfig.updateMany({
        where: { id: this.room.roomId },
        data: { status: "active" },
      });
      await tx.match.create({
        data: {
          id: matchId,
          roomId: this.room.roomId,
          status: "COUNTDOWN",
          encounter: frozenConfig.encounter,
          zoneEnabled: frozenConfig.zoneEnabled,
          capacity: frozenConfig.capacity,
          seedCommitment,
          seedSecret,
          startedAt: new Date(now),
          deadlineAt: new Date(deadlineAt),
        },
      });
      await tx.matchParticipant.createMany({
        data: connectedMembers.map((m) => ({
          matchId,
          userId: m.userId,
          username: m.username,
          role: "ALIVE",
        })),
      });
    });

    this.status = "COUNTDOWN";
    // Allow up to MAX_SPECTATORS late joiners while freezing active contestant roster (D02, D19)
    this.room.maxClients = frozenConfig.capacity + MAX_SPECTATORS;
    await this.room.unlock();

    if (this.countdownDurationMs <= 0) {
      await this.commitMatchActive();
    } else {
      this.room.sendSnapshots();
    }
    return { matchId };
  }

  async commitMatchActive() {
    if (
      this.status !== "COUNTDOWN" ||
      this.CommittingStart ||
      !this.matchId ||
      !this.frozenConfig
    )
      return;
    this.CommittingStart = true;
    try {
      const matchId = this.matchId;
      this.resetNodes();
      for (const id of [...this.physics.actors.keys()]) {
        this.physics.remove(id);
      }

      const alive = this.aliveParticipants();
      const occupied: { x: number; z: number }[] = [];

      for (let i = 0; i < alive.length; i++) {
        const p = alive[i]!;
        const lease = this.room.members.get(p.userId);
        // Allocate fresh isolated MATCH inventory container with baseline stats (D04)
        const matchInventory =
          await this.service.inventory.createIsolatedMatchContainer(
            p.userId,
            matchId,
          );
        const [rx, ry, rz] =
          PRIVATE_SPAWN_RING[i % PRIVATE_SPAWN_RING.length]!;
        const spawn = selectSafeWorldDestination(
          { x: rx, y: ry, z: rz },
          occupied,
          i,
        );
        occupied.push({ x: spawn.x, z: spawn.z });

        if (lease) {
          lease.inventory = matchInventory;
          lease.vitals = { ...INITIAL_VITALS };
          lease.progression = { xp: 0, level: 1, skillPoints: 0, revision: 0 };
          lease.locationState = "WORLD";
          lease.duelId = null;
          lease.unsettledDuelId = null;
          lease.returnImmuneUntil = null;
          lease.lastArenaResult = null;
          lease.inputs = [];
          lease.lastInputSeq = 0;
          lease.lastQueuedSeq = 0;
          lease.generation = randomUUID();
          this.physics.add(p.userId, spawn, INITIAL_VITALS.stamina);
          this.room.civic?.restore(lease);
          lease.client?.send("location.changed", {
            mode: "survival",
            roomId: this.room.roomId,
            matchId,
            locationRevision: lease.generation,
            spawn,
          });
        }
      }

      await this.service.prisma.match.update({
        where: { id: matchId },
        data: { status: "ACTIVE" },
      });
      this.status = "ACTIVE";
      this.countdownEndsAt = null;
      this.zoneActivatedAt = Date.now();
      this.recordSpectatorFrame();
      this.room.sendSnapshots();
    } finally {
      this.CommittingStart = false;
    }
  }

  /** Handle a new member joining the room while in LOBBY or late-joining during COUNTDOWN/ACTIVE/SETTLING (D19) */
  async handleMemberAdded(lease: Lease) {
    if (this.status === "LOBBY") return;
    const existing = this.participants.get(lease.userId);
    if (existing) return;

    const currentSpectators = [...this.participants.values()].filter(
      (p) => p.role === "SPECTATOR",
    ).length;
    if (currentSpectators >= MAX_SPECTATORS) {
      throw new HttpError(
        409,
        "SPECTATOR_CAPACITY_FULL",
        "All spectator seats for this survival match are full.",
      );
    }

    const firstAlive = this.aliveParticipants()[0]?.userId ?? null;
    const spectator: LiveSurvivalParticipant = {
      userId: lease.userId,
      username: lease.username,
      appearance: lease.appearance,
      role: "SPECTATOR",
      duelWins: 0,
      damageDealt: 0,
      eliminationReason: "late_join_spectator",
      eliminatedById: null,
      eliminatedAt: Date.now(),
      placement: null,
      sourceOutcomeIds: [],
      spectatingTargetId: firstAlive,
      worldDisconnectUntil: null,
      joinedOrder: ++this.joinCounter,
    };
    this.participants.set(lease.userId, spectator);
    lease.inventory = { ...EMPTY_SPECTATOR_INVENTORY };
    lease.vitals = { ...INITIAL_VITALS };
    lease.locationState = "WORLD";
    lease.duelId = null;

    if (this.matchId) {
      await this.service.prisma.matchParticipant
        .upsert({
          where: {
            matchId_userId: {
              matchId: this.matchId,
              userId: lease.userId,
            },
          },
          create: {
            matchId: this.matchId,
            userId: lease.userId,
            username: lease.username,
            role: "SPECTATOR",
            eliminationReason: "late_join_spectator",
          },
          update: {},
        })
        .catch(() => {});
    }

    lease.client?.send("location.changed", {
      mode: "spectator",
      roomId: this.room.roomId,
      matchId: this.matchId ?? undefined,
      locationRevision: lease.generation,
    });
  }

  handleMemberDropped(lease: Lease) {
    if (this.status === "LOBBY" || this.status === "FINISHED") return;
    const p = this.participants.get(lease.userId);
    if (!p || p.role !== "ALIVE") return;
    if (lease.duelId) {
      this.duels.handleMemberDropped(lease);
    } else {
      p.worldDisconnectUntil =
        Date.now() + this.worldDisconnectSeconds * 1000;
    }
  }

  handleMemberReconnected(lease: Lease) {
    if (this.status === "LOBBY") return;
    const p = this.participants.get(lease.userId);
    if (!p) return;
    p.worldDisconnectUntil = null;
    if (p.role === "ALIVE" && lease.duelId) {
      this.duels.handleMemberReconnected(lease);
    } else if (p.role === "ALIVE") {
      lease.client?.send("location.changed", {
        mode: "survival",
        roomId: this.room.roomId,
        matchId: this.matchId ?? undefined,
        locationRevision: lease.generation,
      });
    } else {
      lease.client?.send("location.changed", {
        mode: "spectator",
        roomId: this.room.roomId,
        matchId: this.matchId ?? undefined,
        locationRevision: lease.generation,
      });
    }
  }

  async handleMemberRemoved(lease: Lease) {
    if (this.status === "LOBBY" || this.status === "FINISHED") {
      this.physics.remove(lease.userId);
      return;
    }
    const p = this.participants.get(lease.userId);
    if (!p || p.role !== "ALIVE") {
      this.physics.remove(lease.userId);
      return;
    }
    if (lease.duelId) {
      await this.duels.handleExplicitLeave(lease);
    } else {
      await this.eliminateInBatch([
        {
          userId: lease.userId,
          reason: "explicit_leave",
          eliminatedById: null,
        },
      ]);
    }
  }

  ensureActiveContestant(lease: Lease): LiveSurvivalParticipant {
    if (this.status !== "ACTIVE" && this.status !== "SETTLING") {
      throw new HttpError(
        409,
        "MATCH_NOT_ACTIVE",
        "That survival match action is only available during an active match.",
      );
    }
    const p = this.participants.get(lease.userId);
    if (!p || p.role !== "ALIVE") {
      throw new HttpError(
        403,
        "SPECTATOR_READ_ONLY",
        "Eliminated players and spectators cannot perform gameplay actions.",
      );
    }
    return p;
  }

  selectSpectateTarget(lease: Lease, targetParticipantId: string) {
    const self = this.participants.get(lease.userId);
    if (!self || self.role === "ALIVE") {
      throw new HttpError(
        403,
        "NOT_SPECTATOR",
        "Only eliminated players and spectators can switch spectator targets.",
      );
    }
    const target = this.participants.get(targetParticipantId);
    if (!target || target.role !== "ALIVE") {
      throw new HttpError(
        404,
        "TARGET_UNAVAILABLE",
        "That contestant is no longer active to spectate.",
      );
    }
    self.spectatingTargetId = target.userId;
  }

  /** Reset finished match back to LOBBY with a fresh match state and expired match loot */
  async resetToLobby(caller?: Lease) {
    if (caller && caller.userId !== this.room.ownerId) {
      throw new HttpError(
        403,
        "HOST_ONLY",
        "Only the current host can reset the lobby for the next match.",
      );
    }
    if (this.status !== "FINISHED" && this.status !== "ABORTED") {
      throw new HttpError(
        409,
        "MATCH_IN_PROGRESS",
        "Wait for the current survival match to finish before resetting.",
      );
    }
    const oldMatchId = this.matchId;
    if (oldMatchId) {
      await this.service.prisma.inventoryContainer
        .deleteMany({
          where: { scope: "MATCH", scopeId: oldMatchId },
        })
        .catch(() => {});
    }
    await this.service.prisma.roomConfig
      .updateMany({
        where: { id: this.room.roomId },
        data: { status: "lobby" },
      })
      .catch(() => {});

    for (const id of [...this.physics.actors.keys()]) {
      this.physics.remove(id);
    }
    this.duels.challenges.clear();
    this.duels.duels.clear();
    this.participants.clear();
    this.proximityDwell.clear();
    this.spectatorHistory = [];
    this.pendingOutcomes = [];
    this.status = "LOBBY";
    this.matchId = null;
    this.frozenConfig = null;
    this.countdownEndsAt = null;
    this.finalDuelWarningEndsAt = null;
    this.matchResult = null;
    this.room.maxClients = Math.max(
      this.room.config.capacity,
      this.room.members.size,
    );

    for (const member of this.room.members.values()) {
      member.ready = false;
      member.locationState = "WORLD";
      member.duelId = null;
      member.unsettledDuelId = null;
      member.returnImmuneUntil = null;
      member.lastArenaResult = null;
      member.inputs = [];
      member.generation = randomUUID();
      member.client?.send("location.changed", {
        mode: "lobby",
        roomId: this.room.roomId,
        locationRevision: member.generation,
      });
    }
    this.room.sendSnapshots();
  }

  /** 30 Hz world simulation step for active survival matches */
  tick() {
    const now = Date.now();
    if (this.status === "COUNTDOWN") {
      if (this.countdownEndsAt !== null && now >= this.countdownEndsAt) {
        void this.commitMatchActive();
      }
      return;
    }
    if (this.status !== "ACTIVE" && this.status !== "SETTLING") return;

    this.serverTick++;

    // Check 30-second world disconnect expiry for ALIVE players in WORLD (D13)
    const worldExpired: {
      userId: string;
      reason: string;
      eliminatedById: string | null;
    }[] = [];
    for (const p of this.aliveParticipants()) {
      const lease = this.room.members.get(p.userId);
      if (
        p.worldDisconnectUntil !== null &&
        now >= p.worldDisconnectUntil &&
        (!lease || !lease.connected) &&
        !lease?.duelId
      ) {
        p.worldDisconnectUntil = null;
        worldExpired.push({
          userId: p.userId,
          reason: "world_disconnect",
          eliminatedById: null,
        });
      }
    }
    if (worldExpired.length > 0) {
      void this.eliminateInBatch(worldExpired);
    }

    // Step physics for ALIVE players currently in WORLD
    for (const p of this.aliveParticipants()) {
      const lease = this.room.members.get(p.userId);
      if (!lease || lease.locationState !== "WORLD") continue;
      const actorPhysics = this.room.civic?.physics(lease.userId) ?? this.physics;
      const equipment = this.room.civic?.visibleEquipment(lease) ?? lease.inventory.publicEquipment;
      const shieldEquipped = isShield(equipment.offhand);
      if (lease.connected && !lease.revoked && lease.inputs.length > 0) {
        const drain = lease.inputs.length > 8 ? 3 : lease.inputs.length > 3 ? 2 : 1;
        for (let step = 0; step < drain; step++) {
          const command = lease.inputs.shift();
          if (!command) break;
          actorPhysics.move(lease.userId, command.input, shieldEquipped);
          lease.lastInputSeq = command.inputSeq;
        }
      } else {
        actorPhysics.move(lease.userId, NEUTRAL_INPUT, shieldEquipped);
      }
      const actor = (this.room.civic?.physics(lease.userId) ?? this.physics).actors.get(lease.userId);
      if (actor) {
        lease.vitals.stamina = actor.motion.stamina;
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
    this.physics.step();
    this.room.civic?.jail.step();

    // D15: Optional shrinking safe zone damage (5 HP/s outside current radius for WORLD players; arena fighters are exempt while isolated)
    if (
      this.status === "ACTIVE" &&
      this.frozenConfig?.zoneEnabled &&
      this.serverTick % WORLD_HZ === 0
    ) {
      const zone = this.currentZone(now);
      if (zone) {
        const zoneEliminations: {
          userId: string;
          reason: string;
          eliminatedById: string | null;
        }[] = [];
        for (const p of this.aliveParticipants()) {
          const lease = this.room.members.get(p.userId);
          // Duel entrants in RESERVED, TRANSFERRING, ARENA, or RESULT_PENDING are exempt while isolated (D15)
          if (
            !lease ||
            lease.locationState !== "WORLD" ||
            lease.duelId !== null ||
            lease.unsettledDuelId !== null
          ) {
            continue;
          }
          // D16: Post-duel 3s return immunity protects against environmental damage until it expires
          if (
            lease.returnImmuneUntil !== null &&
            lease.returnImmuneUntil > now
          ) {
            continue;
          }
          const actor = (
            this.room.civic?.physics(lease.userId) ?? this.physics
          ).actors.get(lease.userId);
          if (!actor) continue;
          if (!isPointInsideSafeZone(actor.motion, zone)) {
            const nextHp = Math.max(
              0,
              Math.round(lease.vitals.hp - zone.damagePerSecond),
            );
            lease.vitals.hp = nextHp;
            if (nextHp <= 0) {
              zoneEliminations.push({
                userId: p.userId,
                reason: "zone_damage",
                eliminatedById: null,
              });
            }
          }
        }
        if (zoneEliminations.length > 0) {
          void this.eliminateInBatch(zoneEliminations);
        }
      }
    }

    // Check 15-minute match deadline (D18)
    if (this.status === "ACTIVE" && now >= this.deadlineAt) {
      void this.enterDeadlineSettlement();
      return;
    }
    if (this.status === "SETTLING") {
      if (this.activeArenaCount() === 0) {
        void this.flushBatch();
      }
      return;
    }

    // Automatic encounter pairing in stable server order (D06, D17)
    if (this.frozenConfig?.encounter === "automatic") {
      this.checkAutomaticEncounters(now);
    }
  }

  private checkAutomaticEncounters(now: number) {
    if (this.autoPairingInFlight) return;
    const eligibleWorldAlive = this.aliveParticipants()
      .map((p) => ({ p, lease: this.room.members.get(p.userId) }))
      .filter(
        (entry): entry is { p: LiveSurvivalParticipant; lease: Lease } =>
          !!entry.lease &&
          entry.lease.connected &&
          !entry.lease.revoked &&
          entry.lease.locationState === "WORLD" &&
          !entry.lease.civic?.jailed &&
          entry.lease.duelId === null &&
          entry.lease.unsettledDuelId === null &&
          entry.p.worldDisconnectUntil === null &&
          (entry.lease.returnImmuneUntil === null ||
            entry.lease.returnImmuneUntil <= now),
      )
      .sort((a, b) => a.p.userId.localeCompare(b.p.userId));

    // D17: When total alive contestants is 2 and both are in world, connected and past return protection,
    // auto mode pairs them regardless of distance after a 3s final-duel warning.
    if (
      this.aliveCount() === 2 &&
      this.activeArenaCount() === 0 &&
      eligibleWorldAlive.length === 2
    ) {
      if (this.finalDuelWarningEndsAt === null) {
        this.finalDuelWarningEndsAt = now + this.finalDuelWarningMs;
      } else if (now >= this.finalDuelWarningEndsAt) {
        this.finalDuelWarningEndsAt = null;
        const [first, second] = eligibleWorldAlive;
        this.autoPairingInFlight = true;
        void this.duels
          .startAutomaticDuel(first!.lease, second!.lease)
          .catch(() => {})
          .finally(() => {
            this.autoPairingInFlight = false;
          });
        return;
      }
    } else {
      this.finalDuelWarningEndsAt = null;
    }

    // D06: Eligible unpaired players within 3 m for 1 second pair in stable server order
    const pairedIds = new Set<string>();
    const activePairKeys = new Set<string>();
    const dtMs = 1000 / WORLD_HZ;

    for (let i = 0; i < eligibleWorldAlive.length; i++) {
      const a = eligibleWorldAlive[i]!;
      if (pairedIds.has(a.p.userId)) continue;
      const posA = this.physics.actors.get(a.p.userId)?.motion;
      if (!posA) continue;

      for (let j = i + 1; j < eligibleWorldAlive.length; j++) {
        const b = eligibleWorldAlive[j]!;
          if (a.lease.civic?.friends.includes(b.p.userId) || b.lease.civic?.friends.includes(a.p.userId)) continue;
        if (pairedIds.has(b.p.userId)) continue;
        const posB = this.physics.actors.get(b.p.userId)?.motion;
        if (!posB) continue;

        const dist = Math.hypot(posA.x - posB.x, posA.z - posB.z);
        if (dist <= AUTO_ENCOUNTER_RANGE) {
          const pairKey = `${a.p.userId}:${b.p.userId}`;
          activePairKeys.add(pairKey);
          const nextDwell = (this.proximityDwell.get(pairKey) ?? 0) + dtMs;
          this.proximityDwell.set(pairKey, nextDwell);
          if (nextDwell >= this.autoEncounterDwellMs) {
            this.proximityDwell.delete(pairKey);
            pairedIds.add(a.p.userId);
            pairedIds.add(b.p.userId);
            this.autoPairingInFlight = true;
            void this.duels
              .startAutomaticDuel(a.lease, b.lease)
              .catch(() => {})
              .finally(() => {
                this.autoPairingInFlight = false;
              });
            break;
          }
        }
      }
    }

    for (const key of [...this.proximityDwell.keys()]) {
      if (!activePairKeys.has(key)) this.proximityDwell.delete(key);
    }
  }

  /** Enter 15-minute deadline settlement: stop new challenges, cancel uncommitted transfers, wait for committed arenas (D18) */
  async enterDeadlineSettlement() {
    if (this.status !== "ACTIVE") return;
    this.status = "SETTLING";
    this.duels.challenges.clear();
    if (this.matchId) {
      await this.service.prisma.match
        .update({
          where: { id: this.matchId },
          data: { status: "SETTLING" },
        })
        .catch(() => {});
    }
    // Cancel uncommitted TRANSFERRING duels
    for (const duel of [...this.duels.duels.values()]) {
      if (duel.state === "TRANSFERRING") {
        await this.duels.abortPreStartDuel(
          duel.duelId,
          "Match 15-minute deadline reached before arena start.",
        );
      }
    }
    await this.flushBatch();
  }

  eliminateInBatch(
    eliminations: {
      userId: string;
      reason: string;
      eliminatedById: string | null;
      outcomeId?: string;
    }[],
  ): Promise<void> {
    return this.enqueueBatchWork(async () => {
      this.applyEliminations(eliminations);
      await this.evaluateMatchTermination();
    });
  }

  private flushBatch(): Promise<void> {
    return this.enqueueBatchWork(async () => {
      // Wait one microtask so simultaneous duels finishing in the same stepArenas() loop batch together
      await Promise.resolve();
      const batch = this.pendingOutcomes.splice(0, this.pendingOutcomes.length);
      const occupied = this.duels.callbacks.occupiedPositions(
        batch.flatMap((b) => [b.duel.playerAId, b.duel.playerBId]),
      );
      const now = Date.now();
      const eliminations: {
        userId: string;
        reason: string;
        eliminatedById: string | null;
        outcomeId: string;
      }[] = [];
      const notifications: {
        lease: Lease;
        mode: "survival" | "spectator";
        destination?: { x: number; y: number; z: number };
        resultEvent: ArenaResultEvent;
        duelId: string;
      }[] = [];

      for (const { duel, resultEvent } of batch) {
        const pA = this.participants.get(duel.playerAId);
        const pB = this.participants.get(duel.playerBId);
        if (pA) {
          pA.damageDealt += resultEvent.summary.fighterA.damageDealt;
          pA.sourceOutcomeIds.push(resultEvent.outcomeId);
        }
        if (pB) {
          pB.damageDealt += resultEvent.summary.fighterB.damageDealt;
          pB.sourceOutcomeIds.push(resultEvent.outcomeId);
        }

        if (resultEvent.winnerId === null) {
          // D12: Both disconnected & expired in private match -> both eliminated
          eliminations.push(
            {
              userId: duel.playerAId,
              reason: "duel_forfeit",
              eliminatedById: null,
              outcomeId: resultEvent.outcomeId,
            },
            {
              userId: duel.playerBId,
              reason: "duel_forfeit",
              eliminatedById: null,
              outcomeId: resultEvent.outcomeId,
            },
          );
          for (const uid of [duel.playerAId, duel.playerBId]) {
            const lease = this.room.members.get(uid);
            if (lease) {
              lease.duelId = null;
              lease.unsettledDuelId = null;
              lease.lastArenaResult = resultEvent;
              lease.locationState = "WORLD";
              lease.generation = randomUUID();
              notifications.push({
                lease,
                mode: "spectator",
                resultEvent,
                duelId: duel.duelId,
              });
            }
          }
        } else {
          const winnerId = resultEvent.winnerId;
          const loserId =
            winnerId === duel.playerAId ? duel.playerBId : duel.playerAId;
          const winnerP = this.participants.get(winnerId);
          if (winnerP) winnerP.duelWins += 1;

          eliminations.push({
            userId: loserId,
            reason:
              resultEvent.reason === "forfeit" ? "duel_forfeit" : "duel_defeat",
            eliminatedById: winnerId,
            outcomeId: resultEvent.outcomeId,
          });

          // Winner restores pre-duel world vitals and returns to safe world point inside active zone (D09, D16)
          const winnerLease = this.room.members.get(winnerId);
          const preVitals = duel.returnVitals[winnerId] ?? INITIAL_VITALS;
          const activeZone = this.currentZone(now);
          const destination = selectSafeWorldDestination(
            duel.returnPositions[winnerId] ?? null,
            occupied,
            0,
            activeZone,
          );
          occupied.push({ x: destination.x, z: destination.z });

          if (winnerLease && this.matchId) {
            winnerLease.inventory =
              await this.service.inventory.getOrCreateSnapshot(
                winnerId,
                "MATCH",
                this.matchId,
              );
            winnerLease.vitals = { ...preVitals };
            winnerLease.duelId = null;
            winnerLease.unsettledDuelId = null;
            winnerLease.returnImmuneUntil = now + RETURN_IMMUNITY_MS;
            winnerLease.lastArenaResult = resultEvent;
            winnerLease.locationState = "WORLD";
            winnerLease.inputs = [];
            winnerLease.lastQueuedSeq = winnerLease.lastInputSeq;
            winnerLease.generation = randomUUID();
            this.physics.remove(winnerId);
            this.physics.add(winnerId, destination, preVitals.stamina);
            notifications.push({
              lease: winnerLease,
              mode: "survival",
              destination,
              resultEvent,
              duelId: duel.duelId,
            });
          }

          // Loser is eliminated and transitions to spectator mode (D09)
          const loserLease = this.room.members.get(loserId);
          this.physics.remove(loserId);
          if (loserLease) {
            loserLease.inventory = { ...EMPTY_SPECTATOR_INVENTORY };
            loserLease.duelId = null;
            loserLease.unsettledDuelId = null;
            loserLease.lastArenaResult = resultEvent;
            loserLease.locationState = "WORLD";
            loserLease.inputs = [];
            loserLease.generation = randomUUID();
            notifications.push({
              lease: loserLease,
              mode: "spectator",
              resultEvent,
              duelId: duel.duelId,
            });
          }
        }
      }

      if (eliminations.length > 0) {
        this.applyEliminations(eliminations);
      }

      for (const n of notifications) {
        n.lease.client?.send("location.changed", {
          mode: n.mode,
          roomId: this.room.roomId,
          matchId: this.matchId ?? undefined,
          duelId: n.duelId,
          locationRevision: n.lease.generation,
          ...(n.destination ? { spawn: n.destination } : {}),
        });
      }
      this.room.sendSnapshots();
      for (const n of notifications) {
        n.lease.client?.send("arena.result", n.resultEvent);
      }

      await this.evaluateMatchTermination();
    });
  }

  private enqueueBatchWork(work: () => Promise<void>): Promise<void> {
    const next = this.batchQueue.then(work);
    this.batchQueue = next.then(
      () => {},
      () => {},
    );
    return next;
  }

  private applyEliminations(
    eliminations: {
      userId: string;
      reason: string;
      eliminatedById: string | null;
      outcomeId?: string;
    }[],
  ) {
    const now = Date.now();
    // All players eliminated in the same batch share placement based on remaining alive count after the batch
    const aliveBefore = this.aliveCount();
    const validElims = eliminations.filter(
      (e) => this.participants.get(e.userId)?.role === "ALIVE",
    );
    if (validElims.length === 0) return;
    const sharedPlacement = Math.max(1, aliveBefore - validElims.length + 1);

    for (const e of validElims) {
      const p = this.participants.get(e.userId);
      if (!p) continue;
      p.role = "ELIMINATED";
      p.eliminationReason = e.reason;
      p.eliminatedById = e.eliminatedById;
      p.eliminatedAt = now;
      p.placement = sharedPlacement;
      p.worldDisconnectUntil = null;
      this.physics.remove(e.userId);
      const lease = this.room.members.get(e.userId);
      if (lease) {
        lease.inventory = { ...EMPTY_SPECTATOR_INVENTORY };
        lease.duelId = null;
        lease.unsettledDuelId = null;
        lease.locationState = "WORLD";
      }
    }

    // Reassign spectator targets for newly eliminated players and any spectators watching them
    const firstAlive = this.aliveParticipants()[0]?.userId ?? null;
    for (const p of this.participants.values()) {
      if (p.role !== "ALIVE") {
        const currentTarget = p.spectatingTargetId
          ? this.participants.get(p.spectatingTargetId)
          : undefined;
        if (!currentTarget || currentTarget.role !== "ALIVE") {
          p.spectatingTargetId = firstAlive;
        }
      }
    }
  }

  private async evaluateMatchTermination() {
    if (
      (this.status !== "ACTIVE" && this.status !== "SETTLING") ||
      this.finalizingMatch
    )
      return;
    // Never declare a winner while any transfer or duel is still unresolved (D14)
    if (this.duels.duels.size > 0 || this.pendingOutcomes.length > 0) return;

    const alive = this.aliveParticipants();
    if (alive.length === 1) {
      const winner = alive[0]!;
      winner.placement = 1;
      await this.finalizeMatch("winner", "last_survivor", winner);
      return;
    }
    if (alive.length === 0) {
      await this.finalizeMatch("no_winner", "all_eliminated", null);
      return;
    }

    // D18: If in deadline SETTLING and all committed duels have finished with >1 alive, rank remaining contestants
    if (this.status === "SETTLING" && alive.length > 1) {
      const ranked = [...alive].sort((a, b) => {
        const hpA = this.room.members.get(a.userId)?.vitals.hp ?? 0;
        const hpB = this.room.members.get(b.userId)?.vitals.hp ?? 0;
        if (hpB !== hpA) return hpB - hpA;
        if (b.duelWins !== a.duelWins) return b.duelWins - a.duelWins;
        if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
        const tieA = digest(`${this.seedSecret}:${a.userId}`);
        const tieB = digest(`${this.seedSecret}:${b.userId}`);
        return tieA.localeCompare(tieB);
      });
      const winner = ranked[0]!;
      winner.placement = 1;
      const now = Date.now();
      for (let i = 1; i < ranked.length; i++) {
        const runnerUp = ranked[i]!;
        runnerUp.role = "ELIMINATED";
        runnerUp.eliminationReason = "deadline_tiebreak";
        runnerUp.eliminatedAt = now;
        runnerUp.placement = i + 1;
        this.physics.remove(runnerUp.userId);
      }
      await this.finalizeMatch("winner", "deadline_settlement", winner);
    }
  }

  private async finalizeMatch(
    status: "winner" | "no_winner" | "aborted",
    reason:
      | "last_survivor"
      | "all_eliminated"
      | "deadline_settlement"
      | "aborted",
    winner: LiveSurvivalParticipant | null,
  ) {
    if (this.finalizingMatch || !this.matchId) return;
    this.finalizingMatch = true;
    try {
      const matchId = this.matchId;
      const durationSeconds = Math.max(
        1,
        Math.round((Date.now() - this.startedAt) / 1000),
      );
      const allParticipants = [...this.participants.values()].sort((a, b) => {
        const pa = a.placement ?? 999;
        const pb = b.placement ?? 999;
        if (pa !== pb) return pa - pb;
        return a.joinedOrder - b.joinedOrder;
      });

      let nextPlacement =
        Math.max(
          0,
          ...allParticipants.map((p) => p.placement ?? 0),
        ) + 1;
      const standings: MatchStandingEntry[] = allParticipants.map((p) => {
        const role: MatchStandingEntry["role"] =
          winner && p.userId === winner.userId
            ? "WINNER"
            : p.role === "SPECTATOR"
              ? "SPECTATOR"
              : "ELIMINATED";
        const placement =
          winner && p.userId === winner.userId
            ? 1
            : (p.placement ?? nextPlacement++);
        return {
          userId: p.userId,
          username: p.username,
          placement,
          role,
          duelWins: p.duelWins,
          damageDealt: p.damageDealt,
          eliminationReason: p.eliminationReason,
          sourceOutcomeIds: p.sourceOutcomeIds,
        };
      });

      const resultEvent: MatchResultEvent = {
        matchId,
        roomId: this.room.roomId,
        status,
        winnerId: winner?.userId ?? null,
        winnerUsername: winner?.username ?? null,
        reason,
        durationSeconds,
        seedCommitment: this.seedCommitment,
        seedReveal: this.seedSecret,
        standings,
      };

      await this.service.prisma.$transaction(async (tx) => {
        const existing = await tx.matchResult.findUnique({
          where: { matchId },
        });
        if (!existing) {
          await tx.match.update({
            where: { id: matchId },
            data: {
              status: status === "aborted" ? "ABORTED" : "FINISHED",
              endedAt: new Date(),
            },
          });
          for (const p of allParticipants) {
            await tx.matchParticipant.updateMany({
              where: { matchId, userId: p.userId },
              data: {
                role: p.role,
                eliminationReason: p.eliminationReason,
                eliminatedById: p.eliminatedById,
                eliminatedAt: p.eliminatedAt ? new Date(p.eliminatedAt) : null,
                duelWins: p.duelWins,
                damageDealt: p.damageDealt,
              },
            });
          }
          const created = await tx.matchResult.create({
            data: {
              matchId,
              roomId: this.room.roomId,
              status,
              winnerId: winner?.userId ?? null,
              winnerUsername: winner?.username ?? null,
              reason,
              durationSeconds,
              seedCommitment: this.seedCommitment,
              seedReveal: this.seedSecret,
            },
          });
          await tx.participantResult.createMany({
            data: standings.map((s) => ({
              matchResultId: created.id,
              matchId,
              userId: s.userId,
              username: s.username,
              placement: s.placement,
              role: s.role,
              duelWins: s.duelWins,
              damageDealt: s.damageDealt,
              eliminationReason: s.eliminationReason,
              sourceOutcomeIds: JSON.parse(JSON.stringify(s.sourceOutcomeIds)),
            })),
          });
        }
        // Expire all per-match inventory containers so match loot never persists after match end (D04)
        await tx.inventoryContainer.deleteMany({
          where: { scope: "MATCH", scopeId: matchId },
        });
      });

      this.status = status === "aborted" ? "ABORTED" : "FINISHED";
      this.matchResult = resultEvent;
      if (winner) {
        await this.service.expansion
          .grantAchievement(winner.userId, "first_survival_win", matchId)
          .catch(() => {});
      }
      for (const member of this.room.members.values()) {
        member.inventory = { ...EMPTY_SPECTATOR_INVENTORY };
        member.client?.send("match.result", resultEvent);
      }
      this.room.sendSnapshots();
    } finally {
      this.finalizingMatch = false;
    }
  }

  /** Record a public-only snapshot in the rolling 3s spectator buffer */
  recordSpectatorFrame() {
    if (this.status !== "ACTIVE" && this.status !== "SETTLING") return;
    const now = Date.now();
    const nodes: WorldNodeState[] = projectNodesForPlayer(
      this.nodes.values(),
      null,
      now,
    );
    const players: PublicPlayer[] = [];
    for (const p of this.aliveParticipants()) {
      const lease = this.room.members.get(p.userId);
      if (!lease || lease.locationState !== "WORLD") continue;
      const m = this.physics.actors.get(p.userId)?.motion;
      if (!m) continue;
      players.push({
        id: p.userId,
        username: p.username,
        appearance: p.appearance,
        connected: lease.connected,
        x: m.x,
        y: m.y,
        z: m.z,
        facing: m.facing,
        animation: m.animation,
        hp: lease.vitals.hp,
        maxHp: lease.vitals.maxHp,
        equipment: { ...lease.inventory.publicEquipment },
        inDuel: false,
      });
    }
    const arenas = new Map<string, ActiveDuelSession["sim"]>();
    const playerDuelMap = new Map<string, string>();
    for (const [duelId, duel] of this.duels.duels) {
      if (duel.state === "ARENA" || duel.state === "RESULT_PENDING") {
        arenas.set(duelId, JSON.parse(JSON.stringify(duel.sim)));
        playerDuelMap.set(duel.playerAId, duelId);
        playerDuelMap.set(duel.playerBId, duelId);
      }
    }
    this.spectatorHistory.push({
      timestamp: now,
      serverTick: this.serverTick,
      players,
      nodes,
      arenas,
      playerDuelMap,
    });
    const cutoff = now - Math.max(this.spectatorDelayMs + 2000, 6000);
    while (
      this.spectatorHistory.length > 1 &&
      this.spectatorHistory[0]!.timestamp < cutoff
    ) {
      this.spectatorHistory.shift();
    }
  }

  private getDelayedSpectatorFrame(now: number): SpectatorHistoryFrame | null {
    if (this.spectatorHistory.length === 0) return null;
    const targetTime = now - this.spectatorDelayMs;
    let chosen = this.spectatorHistory[0]!;
    for (const frame of this.spectatorHistory) {
      if (frame.timestamp <= targetTime) {
        chosen = frame;
      } else {
        break;
      }
    }
    return chosen;
  }

  buildSurvivalStateFor(userId: string): SurvivalState | null {
    if (!this.matchId || !this.frozenConfig) return null;
    const selfP = this.participants.get(userId);
    const participants: SurvivalParticipantSummary[] = [
      ...this.participants.values(),
    ]
      .sort((a, b) => a.joinedOrder - b.joinedOrder)
      .map((p) => {
        const lease = this.room.members.get(p.userId);
        return {
          userId: p.userId,
          username: p.username,
          appearance: p.appearance,
          role: p.role,
          connected: lease?.connected ?? false,
          inDuel: !!lease?.duelId,
          duelId: lease?.duelId ?? null,
          hp: p.role === "ALIVE" ? (lease?.vitals.hp ?? 100) : 0,
          maxHp: lease?.vitals.maxHp ?? MAX_HP,
          duelWins: p.duelWins,
          damageDealt: p.damageDealt,
          eliminationReason: p.eliminationReason,
          placement: p.placement,
        };
      });
    return {
      matchId: this.matchId,
      status: this.status,
      frozenConfig: { ...this.frozenConfig },
      countdownEndsAt: this.countdownEndsAt,
      deadlineAt: this.deadlineAt,
      aliveCount: this.aliveCount(),
      activeArenaCount: this.activeArenaCount(),
      finalDuelWarningEndsAt: this.finalDuelWarningEndsAt,
      role: selfP?.role ?? "SPECTATOR",
      spectatingTargetId: selfP?.spectatingTargetId ?? null,
      spectatorDelayMs: this.spectatorDelayMs,
      participants,
      matchResult: this.matchResult,
      zone: this.currentZone(),
    };
  }

  sendSurvivalSnapshots() {
    if (!this.matchId || !this.frozenConfig) return;
    const now = Date.now();
    this.recordSpectatorFrame();
    const delayedFrame = this.getDelayedSpectatorFrame(now);

    for (const owner of this.room.members.values()) {
      if (!owner.connected || owner.revoked) continue;
      const p = this.participants.get(owner.userId);
      const role = p?.role ?? "SPECTATOR";
      const survivalState = this.buildSurvivalStateFor(owner.userId)!;

      if (role === "ALIVE") {
        if (owner.locationState === "ARENA") continue;
        const actorMotion = (this.room.civic?.physics(owner.userId) ?? this.physics).actors.get(owner.userId)?.motion;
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
            : initialMotion());

        const players = [...this.room.members.values()].flatMap((peer) => {
          const peerP = this.participants.get(peer.userId);
          if (!peerP || peerP.role !== "ALIVE" || peer.locationState !== "WORLD")
            return [];
          if (this.room.civic?.zone(peer) !== this.room.civic?.zone(owner)) return [];
          const m = (this.room.civic?.physics(peer.userId) ?? this.physics).actors.get(peer.userId)?.motion;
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
              hp: peer.vitals.hp,
              maxHp: peer.vitals.maxHp,
              equipment: { ...peer.inventory.publicEquipment },
              inDuel: false,
            },
          ];
        });

        const snapshot: WorldSnapshot = {
          kind: "world",
          civic: this.room.civic?.snapshot(owner, now),
          protocolVersion: PROTOCOL_VERSION,
          roomId: this.room.roomId,
          serverTick: this.serverTick,
          serverTime: now,
          locationRevision: owner.generation,
          locationState: owner.locationState,
          userId: owner.userId,
          self: { ...self },
          vitals: {
            ...owner.vitals,
            stamina: self.stamina,
          },
          inventory: owner.inventory,
          progression: { xp: 0, level: 1, skillPoints: 0, revision: 0 },
          nodes: civicState(owner).jailed ? [] : projectNodesForPlayer(this.nodes.values(), owner.userId, now),
          lastProcessedInputSeq: owner.lastInputSeq,
          players,
          population: this.room.members.size,
          region: "local",
          activeChallenge: this.duels.activeChallengeFor(owner.userId),
          prepare: this.duels.prepareEventFor(owner.userId),
          lastArenaResult: owner.lastArenaResult,
          returnImmuneUntil:
            owner.returnImmuneUntil && owner.returnImmuneUntil > now
              ? owner.returnImmuneUntil
              : null,
          survival: survivalState,
          spectatorProjection: null,
        };
        owner.client?.send("snapshot", snapshot);
      } else {
        // Spectator / Eliminated player: serve 3s delayed role-filtered public projection (D19)
        const targetId =
          p?.spectatingTargetId ?? this.aliveParticipants()[0]?.userId ?? null;
        const targetP = targetId ? this.participants.get(targetId) : undefined;
        const delayedDuelId =
          targetId && delayedFrame
            ? delayedFrame.playerDuelMap.get(targetId)
            : undefined;
        const delayedArena =
          delayedDuelId && delayedFrame
            ? (delayedFrame.arenas.get(delayedDuelId) ?? null)
            : null;
        const delayedTargetWorld =
          targetId && delayedFrame
            ? delayedFrame.players.find((pl) => pl.id === targetId)
            : undefined;

        const followPos = delayedTargetWorld
          ? {
              x: delayedTargetWorld.x,
              y: delayedTargetWorld.y,
              z: delayedTargetWorld.z,
            }
          : { x: SPAWN[0], y: SPAWN[1], z: SPAWN[2] };

        // Filter delayed world players to only what the followed participant is authorized to see (within VIEW_DISTANCE)
        const visibleDelayedPlayers = (delayedFrame?.players ?? []).filter(
          (pl) =>
            Math.hypot(pl.x - followPos.x, pl.z - followPos.z) <= VIEW_DISTANCE,
        );

        const spectatorProjection: SpectatorProjection = {
          delayedByMs: this.spectatorDelayMs,
          targetId,
          targetUsername: targetP?.username ?? null,
          mode: delayedArena ? "arena" : "world",
          arenaState: delayedArena,
        };

        const snapshot: WorldSnapshot = {
          kind: "world",
          civic: this.room.civic?.snapshot(owner, now),
          protocolVersion: PROTOCOL_VERSION,
          roomId: this.room.roomId,
          serverTick: delayedFrame?.serverTick ?? this.serverTick,
          serverTime: now,
          locationRevision: owner.generation,
          locationState: "WORLD",
          userId: owner.userId,
          self: initialMotion(followPos),
          vitals: {
            hp: delayedTargetWorld?.hp ?? INITIAL_VITALS.hp,
            maxHp: delayedTargetWorld?.maxHp ?? MAX_HP,
            stamina: INITIAL_VITALS.stamina,
            maxStamina: INITIAL_VITALS.maxStamina,
            energy: INITIAL_VITALS.energy,
            maxEnergy: INITIAL_VITALS.maxEnergy,
          },
          inventory: EMPTY_SPECTATOR_INVENTORY,
          progression: { xp: 0, level: 1, skillPoints: 0, revision: 0 },
          nodes:
            delayedFrame?.nodes ??
            projectNodesForPlayer(this.nodes.values(), null, now),
          lastProcessedInputSeq: owner.lastInputSeq,
          players: visibleDelayedPlayers,
          population: this.room.members.size,
          region: "local",
          activeChallenge: null,
          prepare: null,
          lastArenaResult: owner.lastArenaResult,
          returnImmuneUntil: null,
          survival: survivalState,
          spectatorProjection,
        };
        owner.client?.send("snapshot", snapshot);
      }
    }
  }

  /** Handle world.interact in active survival match (scoped to MATCH container) */
  handleWorldInteract(
    lease: Lease,
    client: Client,
    payload: {
      requestId: string;
      entityId: string;
      expectedInventoryRevision: number;
    },
  ) {
    this.enqueueMutation(lease, client, payload.requestId, async () => {
      this.ensureActiveContestant(lease);
      if (lease.locationState !== "WORLD" || !this.matchId) {
        throw new HttpError(
          409,
          "PLAYER_IN_DUEL",
          "Cannot interact with world objects during an active duel.",
        );
      }
      lease.returnImmuneUntil = null;
      const nodeState = this.nodes.get(payload.entityId);
      if (!nodeState) {
        throw new HttpError(
          404,
          "NODE_NOT_FOUND",
          "That resource node does not exist.",
        );
      }

      const existingOp =
        await this.service.prisma.inventoryOperation.findUnique({
          where: {
            userId_scopeId_requestId: {
              userId: lease.userId,
              scopeId: this.matchId,
              requestId: payload.requestId,
            },
          },
        });
      if (existingOp) {
        lease.inventory = await this.service.inventory.getOrCreateSnapshot(
          lease.userId,
          "MATCH",
          this.matchId,
        );
        client.send("command.ack", {
          requestId: payload.requestId,
          ok: true,
          resultingRevision: existingOp.resultingRevision,
          serverTick: this.serverTick,
        });
        this.room.sendSnapshots();
        return;
      }

      const actor = this.physics.actors.get(lease.userId);
      if (
        !actor ||
        !canGatherNode(
          nodeState.def,
          actor.motion.x,
          actor.motion.y,
          actor.motion.z,
        )
      ) {
        throw new HttpError(
          409,
          "OUT_OF_RANGE",
          "Move within 2.5m with a clear line of sight to gather this resource.",
        );
      }
      const now = Date.now();
      validateAndReserveNode(nodeState, lease.userId, now);
      try {
        const result = await this.service.inventory.gatherNode({
          userId: lease.userId,
          worldId: this.matchId,
          scope: "MATCH",
          scopeId: this.matchId,
          node: nodeState.def,
          claimEpoch: nodeState.claimEpoch,
          requestId: payload.requestId,
          expectedInventoryRevision: payload.expectedInventoryRevision,
          respawnAt: now,
        });
        commitNodeGather(nodeState, lease.userId, now);
        lease.inventory = result.snapshot;
        client.send("command.ack", {
          requestId: payload.requestId,
          ok: true,
          resultingRevision: result.resultingRevision,
          serverTick: this.serverTick,
        });
        this.room.sendSnapshots();
      } catch (error) {
        nodeState.reservedBy = null;
        throw error;
      }
    });
  }

  handleInventoryMove(
    lease: Lease,
    client: Client,
    payload: {
      requestId: string;
      fromSlot: number;
      toSlot: number;
      quantity: number;
      expectedRevision: number;
    },
  ) {
    this.enqueueMutation(lease, client, payload.requestId, async () => {
      this.ensureActiveContestant(lease);
      if (!this.matchId) throw new HttpError(409, "MATCH_NOT_ACTIVE", "No active match.");
      const result = await this.service.inventory.moveItem({
        userId: lease.userId,
        scope: "MATCH",
        scopeId: this.matchId,
        requestId: payload.requestId,
        fromSlot: payload.fromSlot,
        toSlot: payload.toSlot,
        quantity: payload.quantity,
        expectedRevision: payload.expectedRevision,
      });
      lease.inventory = result.snapshot;
      client.send("command.ack", {
        requestId: payload.requestId,
        ok: true,
        resultingRevision: result.resultingRevision,
        serverTick: this.serverTick,
      });
      this.room.sendSnapshots();
    });
  }

  handleEquipmentSet(
    lease: Lease,
    client: Client,
    payload: {
      requestId: string;
      equipmentSlot: EquipmentSlotName;
      itemInstanceId: string | null;
      expectedRevision: number;
    },
  ) {
    this.enqueueMutation(lease, client, payload.requestId, async () => {
      this.ensureActiveContestant(lease);
      if (!this.matchId) throw new HttpError(409, "MATCH_NOT_ACTIVE", "No active match.");
      const result = await this.service.inventory.setEquipment({
        userId: lease.userId,
        scope: "MATCH",
        scopeId: this.matchId,
        requestId: payload.requestId,
        equipmentSlot: payload.equipmentSlot,
        itemInstanceId: payload.itemInstanceId,
        expectedRevision: payload.expectedRevision,
      });
      lease.inventory = result.snapshot;
      client.send("command.ack", {
        requestId: payload.requestId,
        ok: true,
        resultingRevision: result.resultingRevision,
        serverTick: this.serverTick,
      });
      this.room.sendSnapshots();
    });
  }

  handleInventoryCraft(
    lease: Lease,
    client: Client,
    payload: {
      requestId: string;
      cells: readonly (ItemId | null)[];
      expectedRevision: number;
    },
  ) {
    this.enqueueMutation(lease, client, payload.requestId, async () => {
      this.ensureActiveContestant(lease);
      if (!this.matchId) throw new HttpError(409, "MATCH_NOT_ACTIVE", "No active match.");
      const result = await this.service.inventory.craftItem({
        userId: lease.userId,
        scope: "MATCH",
        scopeId: this.matchId,
        requestId: payload.requestId,
        cells: payload.cells,
        expectedRevision: payload.expectedRevision,
      });
      lease.inventory = result.snapshot;
      client.send("command.ack", {
        requestId: payload.requestId,
        ok: true,
        resultingRevision: result.resultingRevision,
        serverTick: this.serverTick,
      });
      this.room.sendSnapshots();
    });
  }

  handleCraftRequest(
    lease: Lease,
    client: Client,
    payload: {
      requestId: string;
      recipeId: string;
      count: number;
      expectedRevision: number;
      targetItemInstanceId?: string;
      sourceItemInstanceId?: string;
    },
  ) {
    this.enqueueMutation(lease, client, payload.requestId, async () => {
      this.ensureActiveContestant(lease);
      if (!this.matchId)
        throw new HttpError(409, "MATCH_NOT_ACTIVE", "No active match.");
      const result = await this.service.inventory.craftByRecipeId({
        userId: lease.userId,
        scope: "MATCH",
        scopeId: this.matchId,
        requestId: payload.requestId,
        recipeId: payload.recipeId,
        count: payload.count,
        expectedRevision: payload.expectedRevision,
        targetItemInstanceId: payload.targetItemInstanceId,
        sourceItemInstanceId: payload.sourceItemInstanceId,
      });
      lease.inventory = result.snapshot;
      client.send("command.ack", {
        requestId: payload.requestId,
        ok: true,
        resultingRevision: result.resultingRevision,
        serverTick: this.serverTick,
      });
      this.room.sendSnapshots();
    });
  }

  handleItemConsume(
    lease: Lease,
    client: Client,
    payload: {
      requestId: string;
      stackId: string;
      expectedRevision: number;
    },
  ) {
    this.enqueueMutation(lease, client, payload.requestId, async () => {
      this.ensureActiveContestant(lease);
      if (!this.matchId) throw new HttpError(409, "MATCH_NOT_ACTIVE", "No active match.");
      const existingOp =
        await this.service.prisma.inventoryOperation.findUnique({
          where: {
            userId_scopeId_requestId: {
              userId: lease.userId,
              scopeId: this.matchId,
              requestId: payload.requestId,
            },
          },
        });
      if (
        !existingOp &&
        Date.now() - lease.lastConsumeAt < POTION_COOLDOWN_MS
      ) {
        throw new HttpError(
          429,
          "ITEM_COOLDOWN",
          "Wait a moment before consuming another potion.",
        );
      }
      const result = await this.service.inventory.consumeItem({
        userId: lease.userId,
        scope: "MATCH",
        scopeId: this.matchId,
        requestId: payload.requestId,
        stackId: payload.stackId,
        expectedRevision: payload.expectedRevision,
        currentHp: lease.vitals.hp,
      });
      if (!result.replayed) lease.lastConsumeAt = Date.now();
      lease.inventory = result.snapshot;
      lease.vitals = {
        ...lease.vitals,
        hp: Math.min(lease.vitals.maxHp, Math.max(1, result.hp)),
      };
      client.send("command.ack", {
        requestId: payload.requestId,
        ok: true,
        resultingRevision: result.resultingRevision,
        serverTick: this.serverTick,
      });
      this.room.sendSnapshots();
    });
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
            : "The server could not complete that action.";
        client.send("command.error", {
          requestId,
          ok: false,
          code,
          message,
          serverTick: this.serverTick,
        });
        this.room.sendSnapshots();
      });
  }

  async dispose() {
    if (
      this.matchId &&
      (this.status === "COUNTDOWN" ||
        this.status === "ACTIVE" ||
        this.status === "SETTLING")
    ) {
      await this.finalizeMatch("aborted", "aborted", null).catch(() => {});
    }
    this.physics.close();
  }
}
