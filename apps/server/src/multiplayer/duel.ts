import { randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  ARENA_HZ,
  ARENA_RECONNECT_SECONDS,
  CHALLENGE_EXPIRY_MS,
  CHALLENGE_RANGE,
  CONTENT_VERSION,
  DAILY_PAIR_XP_CAP,
  DEFEAT_PENALTY_MS,
  DUEL_WIN_XP,
  INITIAL_VITALS,
  MOVE_FRAME_DATA,
  NEUTRAL_ARENA_INPUT,
  OBSTACLES,
  PREPARE_DEADLINE_MS,
  PROTOCOL_VERSION,
  RETURN_IMMUNITY_MS,
  SPAWN,
  applyPenaltyToStats,
  createInitialArenaState,
  freshCivicSave,
  isPointInsideSafeZone,
  stepArenaState,
  unlockedAbilitiesFromSkills,
  type AbilityId,
  type ArenaControlInput,
  type ArenaSimState,
  type DuelOutcomeReason,
  type InventorySnapshot,
  type PlayerProgression,
  type PlayerVitals,
  type SurvivalZoneSnapshot,
} from "@clash/shared";
import type {
  ArenaInputCommand,
  ArenaResultEvent,
  ArenaSnapshot,
  DuelOfferedEvent,
  DuelPrepareEvent,
} from "@clash/shared/multiplayer";
import { digest } from "../security.js";
import { HttpError } from "../http-error.js";
import type { Lease, MultiplayerService } from "./service.js";

export interface ActiveDuelSession {
  duelId: string;
  outcomeId: string;
  parentRoomId: string;
  mode: "public" | "survival";
  playerAId: string;
  playerBId: string;
  epoch: string;
  state: "TRANSFERRING" | "ARENA" | "RESULT_PENDING" | "COMPLETED" | "ABORTED";
  readinessDeadline: number;
  readySeats: Set<string>;
  seedSecret: string;
  seedCommitment: string;
  tieBreakWinnerId: string;
  returnPositions: Record<string, { x: number; y: number; z: number }>;
  returnVitals: Record<string, PlayerVitals>;
  sim: ArenaSimState;
  inputsA: ArenaInputCommand[];
  inputsB: ArenaInputCommand[];
  lastQueuedSeqA: number;
  lastQueuedSeqB: number;
  heldInputA: ArenaControlInput;
  heldInputB: ArenaControlInput;
  disconnectUntilA: number | null;
  disconnectUntilB: number | null;
  startedAt: number;
  finalizing: boolean;
  civicFight?: boolean;
  rankedDuel?: boolean;
  pendingResult?: ArenaResultEvent;
}

const WORLD_CORNER_RESPAWNS: readonly { x: number; y: number; z: number }[] = [
  { x: -175, y: 1.1, z: -175 },
  { x: 175, y: 1.1, z: -175 },
  { x: -175, y: 1.1, z: 175 },
  { x: 175, y: 1.1, z: 175 },
];

const SAFE_RESPAWN_CANDIDATES: readonly [number, number, number][] = [
  [0, SPAWN[1], 12],
  [-3.2, SPAWN[1], 12],
  [3.2, SPAWN[1], 12],
  [-1.8, SPAWN[1], 16],
  [1.8, SPAWN[1], 16],
  [0, SPAWN[1], 18],
  [-6, SPAWN[1], 8],
  [6, SPAWN[1], 8],
];

export function isWalkableWorldPoint(
  pos: { x: number; y: number; z: number },
  occupied: { x: number; z: number }[] = [],
): boolean {
  for (const o of OBSTACLES) {
    if (
      Math.abs(pos.x - o.position[0]) < o.size[0] / 2 + 0.35 &&
      Math.abs(pos.z - o.position[2]) < o.size[2] / 2 + 0.35 &&
      Math.abs(pos.y - o.position[1]) < o.size[1] / 2 + 0.9
    )
      return false;
  }
  for (const other of occupied) {
    if (Math.hypot(pos.x - other.x, pos.z - other.z) < 0.75) return false;
  }
  return true;
}

export function selectSafeWorldDestination(
  preferred: { x: number; y: number; z: number } | null,
  occupied: { x: number; z: number }[],
  seedIndex = 0,
  zone?: Pick<
    SurvivalZoneSnapshot,
    "centerX" | "centerZ" | "currentRadius"
  > | null,
): { x: number; y: number; z: number } {
  const validForZone = (pt: { x: number; z: number }) =>
    !zone || zone.currentRadius <= 0 || isPointInsideSafeZone(pt, zone);

  if (
    preferred &&
    validForZone(preferred) &&
    isWalkableWorldPoint(preferred, occupied)
  ) {
    return { ...preferred };
  }

  // D16: If active zone has shrunk past preferred point, sample inward toward zone center
  if (zone && zone.currentRadius > 0 && preferred) {
    const dx = preferred.x - zone.centerX;
    const dz = preferred.z - zone.centerZ;
    const dist = Math.hypot(dx, dz) || 1;
    const maxR = Math.max(0, zone.currentRadius - 0.8);
    for (const ratio of [0.9, 0.7, 0.5, 0.3, 0]) {
      const candidate = {
        x: Number((zone.centerX + (dx / dist) * maxR * ratio).toFixed(2)),
        y: SPAWN[1],
        z: Number((zone.centerZ + (dz / dist) * maxR * ratio).toFixed(2)),
      };
      if (
        validForZone(candidate) &&
        isWalkableWorldPoint(candidate, occupied)
      ) {
        return candidate;
      }
    }
  }

  for (let i = 0; i < SAFE_RESPAWN_CANDIDATES.length; i++) {
    const [x, y, z] =
      SAFE_RESPAWN_CANDIDATES[(seedIndex + i) % SAFE_RESPAWN_CANDIDATES.length];
    const candidate = { x, y, z };
    if (validForZone(candidate) && isWalkableWorldPoint(candidate, occupied))
      return candidate;
  }

  // Designated central emergency platform inside current zone (D16)
  if (zone) {
    return { x: zone.centerX, y: SPAWN[1], z: zone.centerZ };
  }
  return { x: SPAWN[0], y: SPAWN[1], z: SPAWN[2] };
}

export class DuelCoordinator {
  readonly challenges = new Map<string, DuelOfferedEvent>();
  readonly duels = new Map<string, ActiveDuelSession>();
  readonly timings: number[] = [];
  private queue: Promise<void> = Promise.resolve();
  private seededMoves = false;
  private reconciling = false;
  prepareTimeoutMs = PREPARE_DEADLINE_MS;
  arenaReconnectSeconds = ARENA_RECONNECT_SECONDS;
  /** Test hook to simulate transient DB write failure during result persistence */
  simulateOutcomeDbFailure = false;

  constructor(
    readonly service: MultiplayerService,
    readonly parentRoomId: string,
    readonly callbacks: {
      mode?: "public" | "survival";
      getScope?: () => { scope: "PUBLIC" | "MATCH"; scopeId: string };
      canStartNewDuel?: (leaseA: Lease, leaseB: Lease) => void;
      onSurvivalOutcomeCommitted?: (
        duel: ActiveDuelSession,
        resultEvent: ArenaResultEvent,
      ) => Promise<void>;
      getMember: (userId: string) => Lease | undefined;
      getWorldPosition: (
        userId: string,
      ) => { x: number; y: number; z: number } | null;
      removeWorldBody: (userId: string) => void;
      restoreWorldBody: (
        userId: string,
        position: { x: number; y: number; z: number },
        stamina: number,
      ) => void;
      occupiedPositions: (excludeUserIds: string[]) => { x: number; z: number }[];
      sendWorldSnapshots: () => void;
    },
  ) {}

  private get mode(): "public" | "survival" {
    return this.callbacks.mode ?? "public";
  }

  private currentScope(): { scope: "PUBLIC" | "MATCH"; scopeId: string } {
    return (
      this.callbacks.getScope?.() ?? { scope: "PUBLIC", scopeId: "public" }
    );
  }

  private get prisma(): PrismaClient {
    return this.service.prisma;
  }

  async ensureMoveCatalog() {
    if (this.seededMoves) return;
    for (const move of Object.values(MOVE_FRAME_DATA)) {
      await this.prisma.moveDefinition.upsert({
        where: { id: move.id },
        create: {
          ...move,
          contentVersion: CONTENT_VERSION,
        },
        update: {
          ...move,
          contentVersion: CONTENT_VERSION,
        },
      });
    }
    this.seededMoves = true;
  }

  async getOrCreateProgression(userId: string): Promise<PlayerProgression> {
    return this.service.expansion.getProgression(userId);
  }

  serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.then(
      () => {},
      () => {},
    );
    return next;
  }

  activeChallengeFor(userId: string): DuelOfferedEvent | null {
    const now = Date.now();
    for (const [id, c] of this.challenges) {
      if (c.expiresAt <= now) {
        this.challenges.delete(id);
        continue;
      }
      if (c.challengerId === userId || c.targetUserId === userId) return c;
    }
    return null;
  }

  prepareEventFor(userId: string): DuelPrepareEvent | null {
    for (const duel of this.duels.values()) {
      if (duel.state !== "TRANSFERRING") continue;
      if (duel.playerAId !== userId && duel.playerBId !== userId) continue;
      const isA = duel.playerAId === userId;
      const selfFighter = isA ? duel.sim.fighters[0] : duel.sim.fighters[1];
      const oppFighter = isA ? duel.sim.fighters[1] : duel.sim.fighters[0];
      const selfLease = this.callbacks.getMember(userId);
      return {
        duelId: duel.duelId,
        opponent: {
          id: oppFighter.userId,
          username: oppFighter.username,
          appearance: oppFighter.appearance,
          equipment: oppFighter.equipment,
          stats: oppFighter.stats,
        },
        readinessDeadline: duel.readinessDeadline,
        loadoutRevision: selfLease?.inventory.revision ?? 0,
        stats: selfFighter.stats,
        seedCommitment: duel.seedCommitment,
      };
    }
    return null;
  }

  private ensureWorldEligible(lease: Lease | undefined, label: string): Lease {
    if (lease?.civic?.jailed) throw new HttpError(409, "IN_JAIL", "Escape prison before entering an arena.");
    if (!lease || !lease.connected || lease.revoked)
      throw new HttpError(
        409,
        "PLAYER_UNAVAILABLE",
        `${label} is not available in the world.`,
      );
    if (lease.locationState !== "WORLD" || lease.duelId !== null)
      throw new HttpError(
        409,
        "PLAYER_BUSY",
        `${label} is already reserved or fighting in an arena.`,
      );
    if (lease.unsettledDuelId)
      throw new HttpError(
        409,
        "OUTCOME_PENDING",
        "Wait for the previous duel outcome to finish reconciling.",
      );
    if (lease.vitals.hp <= 0)
      throw new HttpError(
        409,
        "PLAYER_DEFEATED",
        `${label} cannot enter a duel while defeated.`,
      );
    if (lease.returnImmuneUntil && lease.returnImmuneUntil > Date.now())
      throw new HttpError(
        409,
        "RETURN_IMMUNE",
        `${label} has brief post-duel return protection.`,
      );
    return lease;
  }

  async offerChallenge(
    challenger: Lease,
    targetUserId: string,
  ): Promise<DuelOfferedEvent> {
    return this.serialize(async () => {
      if (challenger.userId === targetUserId)
        throw new HttpError(
          422,
          "INVALID_TARGET",
          "Choose another adventurer to challenge.",
        );
      this.ensureWorldEligible(challenger, "You");
      const target = this.ensureWorldEligible(
        this.callbacks.getMember(targetUserId),
        "That adventurer",
      );
      if (challenger.civic?.friends.includes(targetUserId) || target.civic?.friends.includes(challenger.userId))
        throw new HttpError(409, "FRIEND_PROTECTED", "Hold F to break your friendship before fighting.");
      if (await this.service.expansion.isPairBlocked(challenger.userId, targetUserId))
        throw new HttpError(403, "PLAYER_BLOCKED", "Cannot challenge a blocked adventurer.");
      this.callbacks.canStartNewDuel?.(challenger, target);
      const posA = this.callbacks.getWorldPosition(challenger.userId);
      const posB = this.callbacks.getWorldPosition(target.userId);
      if (
        !posA ||
        !posB ||
        Math.hypot(posA.x - posB.x, posA.z - posB.z) > CHALLENGE_RANGE
      )
        throw new HttpError(
          409,
          "OUT_OF_RANGE",
          "Move closer to challenge that adventurer to a 1v1 duel.",
        );

      // Remove any expired challenges
      const now = Date.now();
      for (const [id, c] of this.challenges) {
        if (c.expiresAt <= now) this.challenges.delete(id);
      }

      const challenge: DuelOfferedEvent = {
        challengeId: randomUUID(),
        challengerId: challenger.userId,
        challengerUsername: challenger.username,
        targetUserId: target.userId,
        targetUsername: target.username,
        expiresAt: now + CHALLENGE_EXPIRY_MS,
      };
      this.challenges.set(challenge.challengeId, challenge);
      challenger.client?.send("duel.offered", challenge);
      target.client?.send("duel.offered", challenge);
      this.callbacks.sendWorldSnapshots();
      return challenge;
    });
  }

  async respondChallenge(
    responder: Lease,
    challengeId: string,
    accept: boolean,
  ): Promise<{ accepted: boolean; duelId?: string }> {
    return this.serialize(async () => {
      await this.ensureMoveCatalog();
      const challenge = this.challenges.get(challengeId);
      const now = Date.now();
      if (!challenge || challenge.expiresAt <= now) {
        this.challenges.delete(challengeId);
        throw new HttpError(
          404,
          "CHALLENGE_EXPIRED",
          "That duel challenge has expired.",
        );
      }
      if (challenge.targetUserId !== responder.userId)
        throw new HttpError(
          403,
          "NOT_CHALLENGE_TARGET",
          "Only the challenged adventurer can respond.",
        );
      this.challenges.delete(challengeId);

      const challenger = this.callbacks.getMember(challenge.challengerId);
      if (!accept) {
        challenger?.client?.send("duel.declined", {
          challengeId,
          byUsername: responder.username,
        });
        responder.client?.send("duel.declined", {
          challengeId,
          byUsername: responder.username,
        });
        this.callbacks.sendWorldSnapshots();
        return { accepted: false };
      }

      // Atomic reservation check inside the parent serialized queue (D10)
      const validChallenger = this.ensureWorldEligible(
        challenger,
        "Challenger",
      );
      const validTarget = this.ensureWorldEligible(responder, "You");
      this.callbacks.canStartNewDuel?.(validChallenger, validTarget);
      const posA = this.callbacks.getWorldPosition(validChallenger.userId);
      const posB = this.callbacks.getWorldPosition(validTarget.userId);
      if (
        !posA ||
        !posB ||
        Math.hypot(posA.x - posB.x, posA.z - posB.z) > CHALLENGE_RANGE + 1
      )
        throw new HttpError(
          409,
          "OUT_OF_RANGE",
          "Challenger moved too far away to start the duel.",
        );

      const duelId = await this.reserveAndStartTransfer(
        validChallenger,
        validTarget,
        posA,
        posB,
      );
      return { accepted: true, duelId };
    });
  }

  /**
   * Automatic encounter pairing for private survival matches (D06, D17).
   */
  async startAutomaticDuel(
    fighterA: Lease,
    fighterB: Lease,
  ): Promise<{ duelId: string }> {
    return this.serialize(async () => {
      await this.ensureMoveCatalog();
      const validA = this.ensureWorldEligible(fighterA, "Fighter A");
      const validB = this.ensureWorldEligible(fighterB, "Fighter B");
      if (validA.civic?.friends.includes(validB.userId) || validB.civic?.friends.includes(validA.userId))
        throw new HttpError(409, "FRIEND_PROTECTED", "Hold F to break your friendship before fighting.");
      this.callbacks.canStartNewDuel?.(validA, validB);
      const posA = this.callbacks.getWorldPosition(validA.userId) ?? {
        x: SPAWN[0],
        y: SPAWN[1],
        z: SPAWN[2],
      };
      const posB = this.callbacks.getWorldPosition(validB.userId) ?? {
        x: SPAWN[0],
        y: SPAWN[1],
        z: SPAWN[2],
      };
      const duelId = await this.reserveAndStartTransfer(
        validA,
        validB,
        posA,
        posB,
      );
      return { duelId };
    });
  }

  async startCivicDuel(
    challenger: Lease,
    targetId: string,
  ): Promise<{ duelId: string }> {
    return this.serialize(async () => {
      await this.ensureMoveCatalog();
      const target = this.callbacks.getMember(targetId);
      if (!target) {
        throw new HttpError(404, "TARGET_NOT_FOUND", "Opponent is no longer here.");
      }
      const validA = this.ensureWorldEligible(challenger, "Challenger");
      const validB = this.ensureWorldEligible(target, "Opponent");
      const posA = this.callbacks.getWorldPosition(validA.userId) ?? {
        x: SPAWN[0],
        y: SPAWN[1],
        z: SPAWN[2],
      };
      const posB = this.callbacks.getWorldPosition(validB.userId) ?? {
        x: SPAWN[0],
        y: SPAWN[1],
        z: SPAWN[2],
      };
      const duelId = await this.reserveAndStartTransfer(
        validA,
        validB,
        posA,
        posB,
        true,
      );
      return { duelId };
    });
  }

  /**
   * Phase 6 Task 5: Normalized ranked quick-match arena duel.
   * Uses baseline stats (ATK 10 / DEF 0) regardless of public equipment.
   */
  async startRankedDuel(
    fighterA: Lease,
    fighterB: Lease,
  ): Promise<{ duelId: string }> {
    return this.serialize(async () => {
      await this.ensureMoveCatalog();
      const validA = this.ensureWorldEligible(fighterA, "Fighter A");
      const validB = this.ensureWorldEligible(fighterB, "Fighter B");
      this.callbacks.canStartNewDuel?.(validA, validB);
      const posA = this.callbacks.getWorldPosition(validA.userId) ?? {
        x: SPAWN[0],
        y: SPAWN[1],
        z: SPAWN[2],
      };
      const posB = this.callbacks.getWorldPosition(validB.userId) ?? {
        x: SPAWN[0],
        y: SPAWN[1],
        z: SPAWN[2],
      };
      const duelId = await this.reserveAndStartTransfer(
        validA,
        validB,
        posA,
        posB,
        false,
        true,
      );
      return { duelId };
    });
  }

  private resolveArenaAbilities(
    lease: Lease,
    inv: InventorySnapshot,
  ): {
    allowedAbilities: AbilityId[];
    slotQ: AbilityId | null;
    slotR: AbilityId | null;
  } {
    // D04: Private survival matches never import public skill unlocks; only match-found stones/scrolls grant abilities
    if (this.mode === "survival") {
      const matchFound: AbilityId[] = [];
      for (const item of inv.items) {
        if (item.definitionId === "fire_stone" && !matchFound.includes("fire_burst"))
          matchFound.push("fire_burst");
        if (item.definitionId === "lightning_stone" && !matchFound.includes("lightning_surge"))
          matchFound.push("lightning_surge");
        if (item.definitionId === "venom_stone" && !matchFound.includes("earth_shatter"))
          matchFound.push("earth_shatter");
        if (item.definitionId === "rare_gem" && !matchFound.includes("ice_lance"))
          matchFound.push("ice_lance");
      }
      return {
        allowedAbilities: matchFound,
        slotQ: matchFound[0] ?? null,
        slotR: matchFound[1] ?? null,
      };
    }
    const unlocked = unlockedAbilitiesFromSkills(
      lease.progression?.unlockedSkills ?? [],
    );
    const slotQ =
      lease.progression?.slotQ && unlocked.includes(lease.progression.slotQ)
        ? lease.progression.slotQ
        : (unlocked[0] ?? null);
    const slotR =
      lease.progression?.slotR &&
      unlocked.includes(lease.progression.slotR) &&
      lease.progression.slotR !== slotQ
        ? lease.progression.slotR
        : (unlocked.find((a) => a !== slotQ) ?? null);
    return {
      allowedAbilities: unlocked,
      slotQ,
      slotR,
    };
  }

  private async reserveAndStartTransfer(
    validChallenger: Lease,
    validTarget: Lease,
    posA: { x: number; y: number; z: number },
    posB: { x: number; y: number; z: number },
    civicFight = false,
    rankedDuel = false,
  ): Promise<string> {
    const { scope, scopeId } = this.currentScope();
    // Refresh both players' durable inventory snapshots and lock both containers atomically
    const [invA, invB, progA, progB] = await Promise.all([
      this.service.inventory.getOrCreateSnapshot(
        validChallenger.userId,
        scope,
        scopeId,
      ),
      this.service.inventory.getOrCreateSnapshot(
        validTarget.userId,
        scope,
        scopeId,
      ),
      this.mode === "public"
        ? this.getOrCreateProgression(validChallenger.userId)
        : Promise.resolve(validChallenger.progression),
      this.mode === "public"
        ? this.getOrCreateProgression(validTarget.userId)
        : Promise.resolve(validTarget.progression),
    ]);
    validChallenger.inventory = invA;
    validTarget.inventory = invB;
    validChallenger.progression = progA;
    validTarget.progression = progB;

    const abilitiesA = this.resolveArenaAbilities(validChallenger, invA);
    const abilitiesB = this.resolveArenaAbilities(validTarget, invB);

    const duelId = randomUUID();
    const outcomeId = randomUUID();
    const epoch = randomUUID();
    const seedSecret = randomBytes(32).toString("hex");
    const seedCommitment = digest(seedSecret);
    const tieBreakWinnerId =
      parseInt(seedSecret.slice(0, 8), 16) % 2 === 0
        ? validChallenger.userId
        : validTarget.userId;
    const readinessDeadline = Date.now() + this.prepareTimeoutMs;

    const returnPositions = {
      [validChallenger.userId]: { x: posA.x, y: posA.y, z: posA.z },
      [validTarget.userId]: { x: posB.x, y: posB.y, z: posB.z },
    };
    const returnVitals = {
      [validChallenger.userId]: { ...validChallenger.vitals },
      [validTarget.userId]: { ...validTarget.vitals },
    };
    const now = Date.now();
    const normalizedStats = {
      attack: 10,
      defense: 0,
      healthBonus: 0,
      staminaBonus: 0,
    };
    const statsA = rankedDuel
      ? normalizedStats
      : applyPenaltyToStats(invA.stats, validChallenger.penaltyUntil, now);
    const statsB = rankedDuel
      ? normalizedStats
      : applyPenaltyToStats(invB.stats, validTarget.penaltyUntil, now);
    const loadoutSnapshot = {
      [validChallenger.userId]: {
        revision: invA.revision,
        equipment: invA.publicEquipment,
        stats: statsA,
      },
      [validTarget.userId]: {
        revision: invB.revision,
        equipment: invB.publicEquipment,
        stats: statsB,
      },
    };
    const loadoutHash = digest(JSON.stringify(loadoutSnapshot));

    validChallenger.locationState = "RESERVED";
    validTarget.locationState = "RESERVED";

    await this.prisma.$transaction(async (tx) => {
      await tx.inventoryContainer.updateMany({
        where: {
          userId: { in: [validChallenger.userId, validTarget.userId] },
          scope,
          scopeId,
        },
        data: { locked: true },
      });
      await tx.duelTransfer.create({
        data: {
          duelId,
          parentId: this.parentRoomId,
          mode: this.mode,
          playerAId: validChallenger.userId,
          playerBId: validTarget.userId,
          epoch,
          loadoutSnapshot: JSON.parse(JSON.stringify(loadoutSnapshot)),
          loadoutVersion: CONTENT_VERSION,
          loadoutHash,
          returnPositions: JSON.parse(JSON.stringify(returnPositions)),
          returnVitals: JSON.parse(JSON.stringify(returnVitals)),
          seedCommitment,
          seedSecret,
          state: "TRANSFERRING",
          deadline: new Date(readinessDeadline),
        },
      });
    });

    validChallenger.inventory = { ...validChallenger.inventory, locked: true };
    validTarget.inventory = { ...validTarget.inventory, locked: true };
    validChallenger.locationState = "TRANSFERRING";
    validTarget.locationState = "TRANSFERRING";
    validChallenger.duelId = duelId;
    validTarget.duelId = duelId;
    validChallenger.inputs = [];
    validTarget.inputs = [];

    // Remove interactive world bodies as soon as transfer is reserved (D11)
    this.callbacks.removeWorldBody(validChallenger.userId);
    this.callbacks.removeWorldBody(validTarget.userId);

    const sim = createInitialArenaState({
      duelId,
      fighterA: {
        userId: validChallenger.userId,
        username: validChallenger.username,
        appearance: validChallenger.appearance,
        equipment: invA.publicEquipment,
        stats: statsA,
        allowedAbilities: abilitiesA.allowedAbilities,
        slotQ: abilitiesA.slotQ,
        slotR: abilitiesA.slotR,
      },
      fighterB: {
        userId: validTarget.userId,
        username: validTarget.username,
        appearance: validTarget.appearance,
        equipment: invB.publicEquipment,
        stats: statsB,
        allowedAbilities: abilitiesB.allowedAbilities,
        slotQ: abilitiesB.slotQ,
        slotR: abilitiesB.slotR,
      },
      tieBreakWinnerId,
      seedCommitment,
    });

    const session: ActiveDuelSession = {
      duelId,
      outcomeId,
      parentRoomId: this.parentRoomId,
      mode: this.mode,
      playerAId: validChallenger.userId,
      playerBId: validTarget.userId,
      epoch,
      state: "TRANSFERRING",
      readinessDeadline,
      readySeats: new Set(),
      seedSecret,
      seedCommitment,
      tieBreakWinnerId,
      returnPositions,
      returnVitals,
      sim,
      inputsA: [],
      inputsB: [],
      lastQueuedSeqA: 0,
      lastQueuedSeqB: 0,
      heldInputA: { ...NEUTRAL_ARENA_INPUT },
      heldInputB: { ...NEUTRAL_ARENA_INPUT },
      disconnectUntilA: null,
      disconnectUntilB: null,
      startedAt: Date.now(),
      finalizing: false,
      civicFight,
      rankedDuel,
    };
    this.duels.set(duelId, session);

    const prepA = this.prepareEventFor(validChallenger.userId)!;
    const prepB = this.prepareEventFor(validTarget.userId)!;
    validChallenger.client?.send("duel.prepare", prepA);
    validTarget.client?.send("duel.prepare", prepB);
    this.callbacks.sendWorldSnapshots();
    return duelId;
  }

  async markArenaReady(
    lease: Lease,
    duelId: string,
    contentVersion: string,
  ): Promise<{ committed: boolean }> {
    return this.serialize(async () => {
      const duel = this.duels.get(duelId);
      if (
        !duel ||
        duel.state !== "TRANSFERRING" ||
        (duel.playerAId !== lease.userId && duel.playerBId !== lease.userId)
      )
        throw new HttpError(
          409,
          "TRANSFER_INACTIVE",
          "That arena transfer is no longer active.",
        );
      if (contentVersion !== CONTENT_VERSION) {
        await this.abortPreStartDuel(
          duelId,
          "Content version mismatch during arena preload.",
        );
        throw new HttpError(
          409,
          "CONTENT_MISMATCH",
          "Reload the page to update game content.",
        );
      }
      if (Date.now() > duel.readinessDeadline) {
        await this.abortPreStartDuel(
          duelId,
          "Arena readiness handshake timed out.",
        );
        throw new HttpError(
          409,
          "PREPARE_TIMEOUT",
          "Arena preparation timed out. Returning to the world.",
        );
      }

      duel.readySeats.add(lease.userId);
      if (duel.readySeats.size < 2) {
        return { committed: false };
      }

      const leaseA = this.callbacks.getMember(duel.playerAId);
      const leaseB = this.callbacks.getMember(duel.playerBId);
      if (
        !leaseA?.connected ||
        leaseA.revoked ||
        !leaseB?.connected ||
        leaseB.revoked
      ) {
        await this.abortPreStartDuel(
          duelId,
          "An opponent disconnected before the arena started.",
        );
        throw new HttpError(
          409,
          "OPPONENT_DISCONNECTED",
          "Your opponent disconnected before combat began.",
        );
      }

      await this.prisma.duelTransfer.update({
        where: { duelId },
        data: { state: "ARENA" },
      });
      duel.state = "ARENA";
      duel.startedAt = Date.now();
      leaseA.generation = randomUUID();
      leaseB.generation = randomUUID();
      leaseA.locationState = "ARENA";
      leaseB.locationState = "ARENA";

      leaseA.client?.send("location.changed", {
        mode: "arena",
        roomId: this.parentRoomId,
        duelId,
        locationRevision: leaseA.generation,
      });
      leaseB.client?.send("location.changed", {
        mode: "arena",
        roomId: this.parentRoomId,
        duelId,
        locationRevision: leaseB.generation,
      });
      this.sendArenaSnapshot(duel);
      this.callbacks.sendWorldSnapshots();
      return { committed: true };
    });
  }

  async abortPreStartDuel(duelId: string, reason: string) {
    const duel = this.duels.get(duelId);
    if (!duel || duel.state !== "TRANSFERRING") return;
    duel.state = "ABORTED";
    this.duels.delete(duelId);
    const { scope, scopeId } = this.currentScope();

    await this.prisma
      .$transaction([
        this.prisma.duelTransfer.updateMany({
          where: { duelId },
          data: { state: "ABORTED" },
        }),
        this.prisma.inventoryContainer.updateMany({
          where: {
            userId: { in: [duel.playerAId, duel.playerBId] },
            scope,
            scopeId,
          },
          data: { locked: false },
        }),
      ])
      .catch(() => {});

    for (const userId of [duel.playerAId, duel.playerBId]) {
      const lease = this.callbacks.getMember(userId);
      if (!lease) continue;
      lease.locationState = "WORLD";
      lease.duelId = null;
      lease.inventory = { ...lease.inventory, locked: false };
      lease.vitals = { ...(duel.returnVitals[userId] ?? INITIAL_VITALS) };
      const pos = duel.returnPositions[userId] ?? {
        x: SPAWN[0],
        y: SPAWN[1],
        z: SPAWN[2],
      };
      this.callbacks.restoreWorldBody(userId, pos, lease.vitals.stamina);
      lease.client?.send("duel.aborted", { duelId, reason });
    }
    this.callbacks.sendWorldSnapshots();
  }

  queueArenaInput(lease: Lease, command: ArenaInputCommand) {
    const duel = this.duels.get(command.duelId);
    if (
      !duel ||
      duel.state !== "ARENA" ||
      lease.locationState !== "ARENA" ||
      lease.duelId !== duel.duelId
    )
      return;
    if (lease.userId === duel.playerAId) {
      if (
        command.inputSeq <= duel.lastQueuedSeqA ||
        command.inputSeq > duel.sim.fighters[0].lastProcessedInputSeq + 64 ||
        duel.inputsA.length >= 8
      )
        return;
      duel.lastQueuedSeqA = command.inputSeq;
      duel.inputsA.push(command);
    } else if (lease.userId === duel.playerBId) {
      if (
        command.inputSeq <= duel.lastQueuedSeqB ||
        command.inputSeq > duel.sim.fighters[1].lastProcessedInputSeq + 64 ||
        duel.inputsB.length >= 8
      )
        return;
      duel.lastQueuedSeqB = command.inputSeq;
      duel.inputsB.push(command);
    }
  }

  handleMemberDropped(lease: Lease) {
    if (!lease.duelId) return;
    const duel = this.duels.get(lease.duelId);
    if (!duel) return;
    if (duel.state === "TRANSFERRING") {
      // Pre-start disconnect will abort when readiness deadline expires unless reconnected
      return;
    }
    if (duel.state === "ARENA") {
      const deadline = Date.now() + this.arenaReconnectSeconds * 1000;
      if (lease.userId === duel.playerAId) {
        duel.disconnectUntilA = deadline;
        duel.inputsA = [];
        duel.heldInputA = { ...NEUTRAL_ARENA_INPUT };
        duel.sim.fighters[0].connected = false;
        duel.sim.fighters[0].reconnectUntil = deadline;
      } else if (lease.userId === duel.playerBId) {
        duel.disconnectUntilB = deadline;
        duel.inputsB = [];
        duel.heldInputB = { ...NEUTRAL_ARENA_INPUT };
        duel.sim.fighters[1].connected = false;
        duel.sim.fighters[1].reconnectUntil = deadline;
      }
      this.sendArenaSnapshot(duel);
    }
  }

  handleMemberReconnected(lease: Lease) {
    if (!lease.duelId) return;
    const duel = this.duels.get(lease.duelId);
    if (!duel) return;
    if (duel.state === "ARENA") {
      if (lease.userId === duel.playerAId) {
        duel.disconnectUntilA = null;
        duel.inputsA = [];
        duel.lastQueuedSeqA = duel.sim.fighters[0].lastProcessedInputSeq;
        duel.sim.fighters[0].connected = true;
        duel.sim.fighters[0].reconnectUntil = null;
      } else if (lease.userId === duel.playerBId) {
        duel.disconnectUntilB = null;
        duel.inputsB = [];
        duel.lastQueuedSeqB = duel.sim.fighters[1].lastProcessedInputSeq;
        duel.sim.fighters[1].connected = true;
        duel.sim.fighters[1].reconnectUntil = null;
      }
      lease.client?.send("location.changed", {
        mode: "arena",
        roomId: this.parentRoomId,
        duelId: duel.duelId,
        locationRevision: lease.generation,
      });
      this.sendArenaSnapshot(duel);
    }
  }

  async handleExplicitLeave(lease: Lease) {
    if (!lease.duelId) return;
    const duel = this.duels.get(lease.duelId);
    if (!duel) return;
    if (duel.state === "TRANSFERRING") {
      await this.abortPreStartDuel(
        duel.duelId,
        "A participant left before combat began.",
      );
      return;
    }
    if (duel.state === "ARENA") {
      const winnerId =
        lease.userId === duel.playerAId ? duel.playerBId : duel.playerAId;
      const loserId = lease.userId;
      duel.sim = {
        ...duel.sim,
        status: "finished",
        winnerId,
        loserId,
        reason: "forfeit",
      };
      await this.finalizeDuel(duel);
    }
  }

  /** Step all active 60 Hz arenas and check prepare/reconnect timeouts */
  stepArenas() {
    const stepStart = performance.now();
    const now = Date.now();
    for (const [id, c] of this.challenges) {
      if (c.expiresAt <= now) this.challenges.delete(id);
    }
    for (const duel of [...this.duels.values()]) {
      if (duel.state === "TRANSFERRING") {
        if (now > duel.readinessDeadline) {
          void this.serialize(() =>
            this.abortPreStartDuel(
              duel.duelId,
              "Arena readiness handshake timed out.",
            ),
          );
        }
        continue;
      }
      if (duel.state === "RESULT_PENDING") {
        continue;
      }
      if (duel.state !== "ARENA") continue;

      // Check 10-second arena disconnect grace expiry (D12)
      const aExpired =
        duel.disconnectUntilA !== null && now >= duel.disconnectUntilA;
      const bExpired =
        duel.disconnectUntilB !== null && now >= duel.disconnectUntilB;
      const aDisconnected = duel.disconnectUntilA !== null;
      const bDisconnected = duel.disconnectUntilB !== null;

      if ((aExpired && bDisconnected) || (bExpired && aDisconnected)) {
        // Both disconnected and expired -> public no-contest (D12)
        duel.sim = {
          ...duel.sim,
          status: "finished",
          winnerId: null,
          loserId: null,
          reason: "no_contest",
        };
        void this.finalizeDuel(duel);
        continue;
      } else if (aExpired) {
        duel.sim = {
          ...duel.sim,
          status: "finished",
          winnerId: duel.playerBId,
          loserId: duel.playerAId,
          reason: "forfeit",
        };
        void this.finalizeDuel(duel);
        continue;
      } else if (bExpired) {
        duel.sim = {
          ...duel.sim,
          status: "finished",
          winnerId: duel.playerAId,
          loserId: duel.playerBId,
          reason: "forfeit",
        };
        void this.finalizeDuel(duel);
        continue;
      }

      const cmdA = !aDisconnected ? duel.inputsA.shift() : undefined;
      const cmdB = !bDisconnected ? duel.inputsB.shift() : undefined;
      if (cmdA) {
        duel.sim.fighters[0].lastProcessedInputSeq = cmdA.inputSeq;
        duel.heldInputA = cmdA.input;
      }
      if (cmdB) {
        duel.sim.fighters[1].lastProcessedInputSeq = cmdB.inputSeq;
        duel.heldInputB = cmdB.input;
      }
      const inA = aDisconnected
        ? NEUTRAL_ARENA_INPUT
        : (cmdA?.input ?? {
            ...duel.heldInputA,
            punch: false,
            kick: false,
            jump: false,
            dodge: false,
          });
      const inB = bDisconnected
        ? NEUTRAL_ARENA_INPUT
        : (cmdB?.input ?? {
            ...duel.heldInputB,
            punch: false,
            kick: false,
            jump: false,
            dodge: false,
          });

      duel.sim = stepArenaState(duel.sim, inA, inB);
      if (duel.sim.frame % 3 === 0 || duel.sim.lastHits.length > 0 || duel.sim.status === "finished") {
        this.sendArenaSnapshot(duel);
      }
      if (duel.sim.status === "finished") {
        void this.finalizeDuel(duel);
      }
    }
    if (this.duels.size > 0) {
      this.timings.push(performance.now() - stepStart);
      if (this.timings.length > 900) this.timings.shift();
    }
  }

  sendArenaSnapshot(duel: ActiveDuelSession) {
    for (const userId of [duel.playerAId, duel.playerBId]) {
      const lease = this.callbacks.getMember(userId);
      if (!lease || !lease.connected || lease.revoked) continue;
      const snapshot: ArenaSnapshot = {
        kind: "arena",
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.parentRoomId,
        duelId: duel.duelId,
        serverTick: duel.sim.frame,
        serverTime: Date.now(),
        locationRevision: lease.generation,
        userId,
        state: duel.sim,
      };
      lease.client?.send("snapshot", snapshot);
    }
  }

  async finalizeDuel(duel: ActiveDuelSession) {
    if (duel.finalizing || duel.state === "COMPLETED" || duel.state === "ABORTED")
      return;
    duel.finalizing = true;
    duel.state = "RESULT_PENDING";

    const leaseA = this.callbacks.getMember(duel.playerAId);
    const leaseB = this.callbacks.getMember(duel.playerBId);
    if (leaseA) {
      leaseA.locationState = "RESULT_PENDING";
      leaseA.unsettledDuelId = duel.duelId;
    }
    if (leaseB) {
      leaseB.locationState = "RESULT_PENDING";
      leaseB.unsettledDuelId = duel.duelId;
    }

    const winnerId = duel.sim.winnerId;
    const loserId = duel.sim.loserId;
    const reason: DuelOutcomeReason = duel.sim.reason ?? "no_contest";
    const roundSeconds = Math.max(
      1,
      Math.round(duel.sim.frame / ARENA_HZ),
    );
    const fighterA = duel.sim.fighters[0];
    const fighterB = duel.sim.fighters[1];
    const winnerUsername =
      winnerId === fighterA.userId
        ? fighterA.username
        : winnerId === fighterB.userId
          ? fighterB.username
          : null;
    const loserUsername =
      loserId === fighterA.userId
        ? fighterA.username
        : loserId === fighterB.userId
          ? fighterB.username
          : null;
    const summary = {
      fighterA: {
        userId: fighterA.userId,
        username: fighterA.username,
        hp: fighterA.hp,
        damageDealt: fighterA.damageDealt,
      },
      fighterB: {
        userId: fighterB.userId,
        username: fighterB.username,
        hp: fighterB.hp,
        damageDealt: fighterB.damageDealt,
      },
    };

    const pendingEvent: ArenaResultEvent = {
      outcomeId: duel.outcomeId,
      duelId: duel.duelId,
      reason,
      winnerId,
      winnerUsername,
      loserId,
      loserUsername,
      rewardStatus: "pending",
      xpGranted: 0,
      roundSeconds,
      seedCommitment: duel.seedCommitment,
      seedReveal: duel.seedSecret,
      summary,
    };
    const isFirstPendingAttempt = !duel.pendingResult;
    duel.pendingResult = pendingEvent;

    try {
      if (this.simulateOutcomeDbFailure) {
        if (isFirstPendingAttempt) {
          leaseA?.client?.send("arena.result", pendingEvent);
          leaseB?.client?.send("arena.result", pendingEvent);
        }
        throw new Error("Simulated transient database outage during outcome persistence");
      }

      const { xpGranted } = await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.duelOutcome.findUnique({
            where: { duelId: duel.duelId },
            include: { grants: true },
          });
          if (existing) {
            const granted = existing.grants.reduce(
              (sum, g) => sum + g.amount,
              0,
            );
            return { xpGranted: granted };
          }

          let xp = 0;
          if (
            duel.mode === "public" &&
            winnerId &&
            loserId &&
            reason !== "forfeit" &&
            reason !== "no_contest"
          ) {
            const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
            const recentPairWins = await tx.duelOutcome.count({
              where: {
                winnerId,
                loserId,
                reason: { notIn: ["forfeit", "no_contest"] },
                createdAt: { gte: since },
              },
            });
            if (recentPairWins < DAILY_PAIR_XP_CAP) {
              xp = DUEL_WIN_XP;
            }
          }

          await tx.duelTransfer.update({
            where: { duelId: duel.duelId },
            data: { state: "RESULT_PENDING" },
          });

          await tx.duelOutcome.create({
            data: {
              outcomeId: duel.outcomeId,
              duelId: duel.duelId,
              parentId: duel.parentRoomId,
              mode: duel.mode,
              playerAId: duel.playerAId,
              playerBId: duel.playerBId,
              winnerId,
              loserId,
              reason,
              roundSeconds,
              seedCommitment: duel.seedCommitment,
              seedReveal: duel.seedSecret,
              summary,
            },
          });

          if (winnerId && xp > 0) {
            const grantKey = `duel:${duel.outcomeId}:xp:${winnerId}`;
            await tx.rewardGrant.create({
              data: {
                grantKey,
                outcomeId: duel.outcomeId,
                recipientId: winnerId,
                rewardType: "xp",
                amount: xp,
              },
            });
            const currentProg = await tx.progression.upsert({
              where: { userId: winnerId },
              create: { userId: winnerId, xp: 0, level: 1, skillPoints: 0, revision: 0 },
              update: {},
            });
            const nextXp = currentProg.xp + xp;
            const nextLevel = 1 + Math.floor(nextXp / 100);
            const gainedLevels = Math.max(0, nextLevel - currentProg.level);
            await tx.progression.update({
              where: { userId: winnerId },
              data: {
                xp: nextXp,
                level: nextLevel,
                skillPoints: currentProg.skillPoints + gainedLevels,
                revision: { increment: 1 },
              },
            });
          }

          await tx.outboxEvent.upsert({
            where: { eventId: duel.outcomeId },
            create: {
              eventId: duel.outcomeId,
              aggregateType: "duel_outcome",
              aggregateId: duel.duelId,
              aggregateRevision: 1,
              destination: duel.parentRoomId,
              status: "pending",
              payload: {
                outcomeId: duel.outcomeId,
                duelId: duel.duelId,
                winnerId,
                loserId,
                reason,
                xpGranted: xp,
              },
            },
            update: {},
          });

          return { xpGranted: xp };
        },
        { isolationLevel: "Serializable" },
      );

      const committedEvent: ArenaResultEvent = {
        ...pendingEvent,
        rewardStatus: "committed",
        xpGranted,
      };
      if (duel.rankedDuel) {
        await this.service.expansion
          .applyRankedOutcome({
            outcomeId: duel.outcomeId,
            playerAId: duel.playerAId,
            playerBId: duel.playerBId,
            winnerId,
            reason,
          })
          .catch(() => {});
      }
      if (winnerId && reason !== "no_contest") {
        await this.service.expansion
          .recordPublicDuelWinForChallenges({
            userId: winnerId,
            outcomeId: duel.outcomeId,
            mode: duel.rankedDuel ? "ranked" : duel.mode,
          })
          .catch(() => {});
      }
      await this.applyOutcomeToWorld(duel, committedEvent);
    } catch {
      duel.finalizing = false;
    }
  }

  private async applyOutcomeToWorld(
    duel: ActiveDuelSession,
    resultEvent: ArenaResultEvent,
  ) {
    const { scope, scopeId } = this.currentScope();
    // Consume the outbox event once for this parent room and unlock both inventory containers
    await this.prisma.$transaction(async (tx) => {
      await tx.appliedEvent.upsert({
        where: {
          consumerId_eventId: {
            consumerId: this.parentRoomId,
            eventId: duel.outcomeId,
          },
        },
        create: {
          consumerId: this.parentRoomId,
          eventId: duel.outcomeId,
        },
        update: {},
      });
      await tx.outboxEvent.updateMany({
        where: { eventId: duel.outcomeId },
        data: { status: "applied" },
      });
      await tx.duelTransfer.updateMany({
        where: { duelId: duel.duelId },
        data: { state: "COMPLETED" },
      });
      await tx.inventoryContainer.updateMany({
        where: {
          userId: { in: [duel.playerAId, duel.playerBId] },
          scope,
          scopeId,
        },
        data: { locked: false },
      });
    });

    duel.state = "COMPLETED";
    this.duels.delete(duel.duelId);

    if (this.callbacks.onSurvivalOutcomeCommitted) {
      await this.callbacks.onSurvivalOutcomeCommitted(duel, resultEvent);
      return;
    }

    const occupied = this.callbacks.occupiedPositions([
      duel.playerAId,
      duel.playerBId,
    ]);
    const now = Date.now();

    const notifications: {
      lease: Lease;
      destination: { x: number; y: number; z: number };
    }[] = [];

    for (let idx = 0; idx < 2; idx++) {
      const userId = idx === 0 ? duel.playerAId : duel.playerBId;
      const lease = this.callbacks.getMember(userId);
      const isWinner =
        resultEvent.winnerId === userId || resultEvent.winnerId === null;
      const preVitals = duel.returnVitals[userId] ?? INITIAL_VITALS;
      // D09: Returning winner restores pre-duel world HP/stamina/energy; public loser respawns full.
      const restoredVitals: PlayerVitals = isWinner
        ? { ...preVitals }
        : { ...INITIAL_VITALS };
      let preferredPos: { x: number; y: number; z: number } | null = isWinner
        ? duel.returnPositions[userId] ?? null
        : null;
      if (duel.civicFight && !isWinner) {
        // Defeated player respawns in a random far corner of the world
        preferredPos =
          WORLD_CORNER_RESPAWNS[
            Math.floor(Math.random() * WORLD_CORNER_RESPAWNS.length)
          ] ?? WORLD_CORNER_RESPAWNS[0]!;
        await this.service.inventory.applyDefeatItemLoss(
          userId,
          "PUBLIC",
          "public",
        );
      }
      const destination = selectSafeWorldDestination(
        preferredPos,
        occupied,
        idx,
      );
      occupied.push({ x: destination.x, z: destination.z });

      if (lease) {
        lease.locationState = "RETURNING";
        const [freshInventory, freshProgression] = await Promise.all([
          this.service.inventory.getOrCreateSnapshot(
            userId,
            "PUBLIC",
            "public",
          ),
          this.getOrCreateProgression(userId),
        ]);
        lease.inventory = freshInventory;
        lease.progression = freshProgression;
        lease.vitals = restoredVitals;
        if (duel.civicFight && resultEvent.winnerId !== null) {
          if (isWinner) {
            lease.civic = lease.civic ?? freshCivicSave();
            lease.civic.stars = Math.min(5, lease.civic.stars + 1);
            lease.civic.concealedUntil = 0;
          } else {
            lease.penaltyUntil = now + DEFEAT_PENALTY_MS;
          }
        }
        lease.duelId = null;
        lease.unsettledDuelId = null;
        lease.returnImmuneUntil = now + RETURN_IMMUNITY_MS;
        lease.lastArenaResult = resultEvent;
        lease.generation = randomUUID();
        lease.locationState = "WORLD";
        lease.inputs = [];
        lease.lastQueuedSeq = lease.lastInputSeq;

        this.callbacks.restoreWorldBody(
          userId,
          destination,
          restoredVitals.stamina,
        );
        await this.service.savePosition(lease, destination, restoredVitals);
        notifications.push({ lease, destination });
      }
    }

    for (const { lease, destination } of notifications) {
      lease.client?.send("location.changed", {
        mode: "public",
        roomId: this.parentRoomId,
        duelId: duel.duelId,
        locationRevision: lease.generation,
        spawn: destination,
      });
    }
    this.callbacks.sendWorldSnapshots();
    for (const { lease } of notifications) {
      lease.client?.send("arena.result", resultEvent);
    }
  }

  /** Reconciliation worker for pending outcomes or interrupted transfers */
  async reconcilePending() {
    // A newly created room has a unique ID. Without live duels there are no
    // unapplied outcomes owned by this room, so idle lobbies need no SQL polls.
    if (this.reconciling || ![...this.duels.values()].some((duel) => duel.state === "RESULT_PENDING")) return;
    this.reconciling = true;
    try {
      await this.reconcileOutcomes();
    } finally {
      this.reconciling = false;
    }
  }
  private async reconcileOutcomes() {
    for (const duel of [...this.duels.values()]) {
      if (duel.state === "RESULT_PENDING" && !duel.finalizing) {
        await this.finalizeDuel(duel);
      }
    }
    const pendingEvents = await this.prisma.outboxEvent.findMany({
      where: {
        destination: this.parentRoomId,
        status: "pending",
      },
      take: 20,
    });
    for (const evt of pendingEvents) {
      const payload = evt.payload as { duelId?: string } | null;
      const duel = payload?.duelId ? this.duels.get(payload.duelId) : undefined;
      if (duel && duel.pendingResult) {
        await this.applyOutcomeToWorld(duel, {
          ...duel.pendingResult,
          rewardStatus: "committed",
        });
      } else {
        await this.prisma.outboxEvent.update({
          where: { eventId: evt.eventId },
          data: { status: "applied" },
        });
      }
    }
  }
}
