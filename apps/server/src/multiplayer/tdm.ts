import { randomBytes, randomUUID } from "node:crypto";
import type { Client } from "@colyseus/core";
import {
  BASE_INVENTORY_SLOTS,
  CURRENT_SEASON_ID,
  EMPTY_EQUIPPED_ITEMS,
  EMPTY_PUBLIC_EQUIPMENT,
  INITIAL_VITALS,
  MAX_HP,
  PROTOCOL_VERSION,
   type Appearance,
  type InventorySnapshot,
} from "@clash/shared";
import { initialMotion, NEUTRAL_INPUT, WORLD_HZ } from "@clash/shared/motion";
import {
  TDM_MAP_HALF,
  TDM_MAX_TEAM_SIZE,
  TDM_MELEE_RANGE,
  TDM_MIN_TEAM_SIZE,
  TDM_RESPAWN_MS,
  TDM_ROUND_DURATION_MS,
  TDM_SCORE_LIMIT,
  TDM_SPAWN_PROTECTION_MS,
  TDM_TEAM_SPAWNS,
  configureSchema,
  lobbyResetSchema,
  lobbyStartSchema,
  readySchema,
  tdmInputSchema,
  tdmReadySchema,
  tdmTeamSchema,
  worldInputSchema,
  type LobbySnapshot,
  type MatchResultEvent,
  type MatchStandingEntry,
  type PrivateRoomConfig,
  type PublicPlayer,
  type TDMParticipantSummary,
  type TDMState,
  type TdmTeamId,
  type WorldSnapshot,
} from "@clash/shared/multiplayer";
import { digest } from "../security.js";
import { HttpError } from "../http-error.js";
import { WorldPhysics } from "./physics.js";
import { SessionRoom, type CreateOptions } from "./rooms.js";
import type { Lease } from "./service.js";

export interface LiveTDMParticipant {
  userId: string;
  username: string;
  appearance: Appearance;
  team: TdmTeamId;
  alive: boolean;
  kills: number;
  deaths: number;
  damageDealt: number;
  respawnAt: number | null;
  spawnProtectedUntil: number | null;
  attackCooldownUntil: number;
  blocking: boolean;
  joinedOrder: number;
}

const EMPTY_TDM_INVENTORY: InventorySnapshot = {
  containerId: "tdm-normalized",
  scope: "MATCH",
  scopeId: "tdm",
  revision: 0,
  capacity: BASE_INVENTORY_SLOTS,
  locked: true,
  items: [],
  equipment: { ...EMPTY_EQUIPPED_ITEMS },
  publicEquipment: { ...EMPTY_PUBLIC_EQUIPMENT },
  stats: { attack: 10, defense: 0 },
};

export class TDMRoom extends SessionRoom {
  readonly mode = "tdm" as const;
  declare config: PrivateRoomConfig;
  code = "";
  ownerId = "";
  revision = 0;
  physics!: WorldPhysics;

  matchId: string | null = null;
  status: TDMState["status"] = "LOBBY";
  scoreLimit = TDM_SCORE_LIMIT;
  roundDurationMs = TDM_ROUND_DURATION_MS;
  respawnDelayMs = TDM_RESPAWN_MS;
  spawnProtectionMs = TDM_SPAWN_PROTECTION_MS;
  minTeamSize = TDM_MIN_TEAM_SIZE;
  countdownDurationMs = 50;

  startedAt: number | null = null;
  endsAt: number | null = null;
  scores: { alpha: number; bravo: number } = { alpha: 0, bravo: 0 };
  winnerTeam: TdmTeamId | "draw" | null = null;
  matchResult: MatchResultEvent | null = null;

  readonly teams = new Map<string, TdmTeamId>();
  readonly participants = new Map<string, LiveTDMParticipant>();

  private settling = false;
  private serverTick = 0;
  private seedSecret = "";
  private seedCommitment = "";
  private queue: Promise<void> = Promise.resolve();

  protected initializeMode(options: CreateOptions) {
    if (!options.config || !options.code || !options.ownerId) {
      throw new Error("TDM room configuration required.");
    }
    this.config = { ...options.config, mode: "tdm" };
    this.code = options.code;
    this.ownerId = options.ownerId;
    this.physics = new WorldPhysics();

    const handleReady = (client: Client, payload: unknown) => {
      const parsedTdm = tdmReadySchema.safeParse(payload);
      const parsedLobby = !parsedTdm.success
        ? readySchema.safeParse(payload)
        : null;
      const data = parsedTdm.success
        ? parsedTdm.data
        : parsedLobby?.success
          ? { ...parsedLobby.data, team: undefined }
          : null;
      if (!data) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid TDM ready command.",
        });
        return;
      }
      const lease = this.valid(client, data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          requestId: data.requestId,
          ok: false,
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      if (this.status !== "LOBBY") {
        client.send("command.error", {
          requestId: data.requestId,
          ok: false,
          code: "MATCH_ALREADY_ACTIVE",
          message: "Cannot change readiness after the TDM match has started.",
        });
        return;
      }
      try {
        if (data.team) {
          this.selectTeam(lease, data.team);
        }
        lease.ready = data.ready;
        client.send("command.ack", {
          requestId: data.requestId,
          ok: true,
        });
        this.sendSnapshots();
      } catch (error) {
        client.send("command.error", {
          requestId: data.requestId,
          ok: false,
          code: error instanceof HttpError ? error.code : "TEAM_SELECT_FAILED",
          message:
            error instanceof HttpError
              ? error.message
              : "Could not update team readiness.",
        });
      }
    };

    this.onMessage("tdm.ready", handleReady);
    this.onMessage("lobby.ready", handleReady);

    this.onMessage("tdm.team", (client, payload: unknown) => {
      const parsed = tdmTeamSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid team selection.",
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
        this.selectTeam(lease, parsed.data.team);
        client.send("command.ack", {
          requestId: parsed.data.requestId,
          ok: true,
        });
        this.sendSnapshots();
      } catch (error) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: error instanceof HttpError ? error.code : "TEAM_SELECT_FAILED",
          message:
            error instanceof HttpError
              ? error.message
              : "Could not switch team.",
        });
      }
    });

    this.onMessage("lobby.configure", (client, payload: unknown) => {
      const parsed = configureSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid room settings.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) return;
      if (this.status !== "LOBBY") {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "MATCH_ACTIVE",
          message: "Room settings are locked while a match is running.",
        });
        return;
      }
      this.queue = this.queue
        .then(async () => {
          if (lease.userId !== this.ownerId) {
            client.send("command.error", {
              requestId: parsed.data.requestId,
              ok: false,
              code: "FORBIDDEN",
              message: "Only the room owner can change settings.",
            });
            return;
          }
          if (parsed.data.expectedRevision !== this.revision) {
            client.send("command.error", {
              requestId: parsed.data.requestId,
              ok: false,
              code: "STALE_REVISION",
              message: "Room settings changed.",
            });
            this.sendSnapshots();
            return;
          }
          this.config = { ...parsed.data.config, mode: "tdm" };
          this.maxClients = parsed.data.config.capacity;
          this.revision++;
          await this.service.prisma.roomConfig.update({
            where: { id: this.roomId },
            data: {
              name: this.config.name,
              capacity: this.config.capacity,
              encounter: this.config.encounter,
              zoneEnabled: this.config.zoneEnabled,
              revision: this.revision,
            },
          });
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
            resultingRevision: this.revision,
          });
          this.sendSnapshots();
        })
        .catch(() => {});
    });

    const handleStart = (client: Client, payload: unknown) => {
      const parsed = lobbyStartSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid TDM start command.",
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
      this.queue = this.queue
        .then(async () => {
          await this.startMatch(lease);
          client.send("command.ack", {
            requestId: parsed.data.requestId,
            ok: true,
            resultingRevision: this.revision,
          });
          this.sendSnapshots();
        })
        .catch((error: unknown) => {
          client.send("command.error", {
            requestId: parsed.data.requestId,
            ok: false,
            code: error instanceof HttpError ? error.code : "START_FAILED",
            message:
              error instanceof HttpError
                ? error.message
                : "Could not start the TDM match.",
          });
        });
    };

    this.onMessage("tdm.start", handleStart);
    this.onMessage("lobby.start", handleStart);

    this.onMessage("lobby.reset", (client, payload: unknown) => {
      const parsed = lobbyResetSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_COMMAND",
          message: "Invalid reset command.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) return;
      if (lease.userId !== this.ownerId) {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "FORBIDDEN",
          message: "Only the room owner can reset to the lobby.",
        });
        return;
      }
      if (this.status !== "FINISHED" && this.status !== "ABORTED") {
        client.send("command.error", {
          requestId: parsed.data.requestId,
          ok: false,
          code: "MATCH_STILL_ACTIVE",
          message: "Wait for the current TDM match to finish before resetting.",
        });
        return;
      }
      this.resetToLobby();
      client.send("command.ack", {
        requestId: parsed.data.requestId,
        ok: true,
        resultingRevision: this.revision,
      });
      this.sendSnapshots();
    });

    // D26: No 1v1 arena duel teleport in TDM; reject duel.challenge
    this.onMessage("duel.challenge", (client, payload: unknown) => {
      const reqId =
        payload && typeof payload === "object" && "requestId" in payload
          ? String((payload as { requestId?: unknown }).requestId ?? "")
          : undefined;
      client.send("command.error", {
        ...(reqId ? { requestId: reqId } : {}),
        ok: false,
        code: "MODE_FORBIDDEN",
        message:
          "Team Deathmatch uses direct world combat without 1v1 duel teleports.",
      });
    });

    // D26: No public progression or skill tree unlocks inside TDM
    this.onMessage("skill.unlock", (client, payload: unknown) => {
      const reqId =
        payload && typeof payload === "object" && "requestId" in payload
          ? String((payload as { requestId?: unknown }).requestId ?? "")
          : undefined;
      client.send("command.error", {
        ...(reqId ? { requestId: reqId } : {}),
        ok: false,
        code: "MODE_FORBIDDEN",
        message: "Skill tree unlocks are only available in the public world.",
      });
    });

    this.onMessage("tdm.input", (client, payload: unknown) => {
      const parsed = tdmInputSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_INPUT",
          message: "Invalid TDM combat input.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) {
        client.send("command.error", {
          code: "STALE_LOCATION",
          message: "Your location changed.",
        });
        return;
      }
      this.handleTdmInput(lease, parsed.data.inputSeq, parsed.data.input);
    });

    this.onMessage("world.input", (client, payload: unknown) => {
      const parsed = worldInputSchema.safeParse(payload);
      if (!parsed.success) {
        client.send("command.error", {
          code: "INVALID_INPUT",
          message: "Invalid movement input.",
        });
        return;
      }
      const lease = this.valid(client, parsed.data.locationRevision);
      if (!lease) return;
      this.handleTdmInput(lease, parsed.data.inputSeq, {
        ...parsed.data.input,
        punch: false,
        kick: false,
      });
    });

    this.setFixedTimestep(() => this.tick(), WORLD_HZ);
    this.clock.setInterval(() => this.sendSnapshots(), 50);
  }

  selectTeam(lease: Lease, team: TdmTeamId) {
    if (this.status !== "LOBBY") {
      throw new HttpError(
        409,
        "MATCH_ALREADY_ACTIVE",
        "Teams are locked once the TDM match begins.",
      );
    }
    const current = this.teams.get(lease.userId);
    if (current === team) return;
    let countOnTarget = 0;
    for (const [uid, t] of this.teams) {
      if (uid !== lease.userId && this.members.has(uid) && t === team) {
        countOnTarget++;
      }
    }
    if (countOnTarget >= TDM_MAX_TEAM_SIZE) {
      throw new HttpError(
        409,
        "TEAM_FULL",
        "That team already has the maximum of 5 players.",
      );
    }
    this.teams.set(lease.userId, team);
  }

  canStartFromLobby(): boolean {
    if (this.status !== "LOBBY") return false;
    let alphaConnected = 0;
    let bravoConnected = 0;
    for (const m of this.members.values()) {
      if (!m.connected || m.revoked) continue;
      if (!m.ready) return false;
      const t = this.teams.get(m.userId) ?? "alpha";
      if (t === "alpha") alphaConnected++;
      else bravoConnected++;
    }
    if (
      alphaConnected < this.minTeamSize ||
      bravoConnected < this.minTeamSize ||
      alphaConnected > TDM_MAX_TEAM_SIZE ||
      bravoConnected > TDM_MAX_TEAM_SIZE
    ) {
      return false;
    }
    return Math.abs(alphaConnected - bravoConnected) <= 1;
  }

  async startMatch(hostLease: Lease) {
    if (hostLease.userId !== this.ownerId) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Only the room host can start the TDM match.",
      );
    }
    if (this.status !== "LOBBY") {
      throw new HttpError(
        409,
        "MATCH_ALREADY_ACTIVE",
        "A TDM match is already in progress.",
      );
    }
    if (!this.canStartFromLobby()) {
      throw new HttpError(
        409,
        "TEAMS_NOT_READY",
        "Both teams need at least 2 ready players with balanced team sizes (2v2 through 5v5).",
      );
    }

    const matchId = randomUUID();
    this.matchId = matchId;
    this.seedSecret = randomBytes(16).toString("hex");
    this.seedCommitment = digest(this.seedSecret);
    this.scores = { alpha: 0, bravo: 0 };
    this.winnerTeam = null;
    this.matchResult = null;
    this.settling = false;
    this.participants.clear();

    const now = Date.now();
    this.startedAt = now;
    this.endsAt = now + this.roundDurationMs;

    const connectedMembers = [...this.members.values()]
      .filter((m) => m.connected && !m.revoked)
      .sort((a, b) => a.joinedAt - b.joinedAt);

    let alphaIdx = 0;
    let bravoIdx = 0;
    let order = 0;

    for (const member of connectedMembers) {
      const team = this.teams.get(member.userId) ?? "alpha";
      const spawnList = TDM_TEAM_SPAWNS[team];
      const spawnIdx = team === "alpha" ? alphaIdx++ : bravoIdx++;
      const spawn = spawnList[spawnIdx % spawnList.length]!;

      // Create isolated match inventory container (normalized baseline stats, no public items)
      const matchInventory =
        await this.service.inventory.createIsolatedMatchContainer(
          member.userId,
          matchId,
        );
      member.inventory = matchInventory;
      member.vitals = { ...INITIAL_VITALS };
      member.locationState = "WORLD";
      member.duelId = null;
      member.unsettledDuelId = null;

      if (this.physics.actors.has(member.userId)) {
        this.physics.teleport(
          member.userId,
          { x: spawn.x, y: spawn.y, z: spawn.z },
          INITIAL_VITALS.stamina,
        );
      } else {
        this.physics.add(
          member.userId,
          { x: spawn.x, y: spawn.y, z: spawn.z },
          INITIAL_VITALS.stamina,
        );
      }

      this.participants.set(member.userId, {
        userId: member.userId,
        username: member.username,
        appearance: member.appearance,
        team,
        alive: true,
        kills: 0,
        deaths: 0,
        damageDealt: 0,
        respawnAt: null,
        spawnProtectedUntil: now + this.spawnProtectionMs,
        attackCooldownUntil: 0,
        blocking: false,
        joinedOrder: order++,
      });
    }

    await this.service.prisma.match.create({
      data: {
        id: matchId,
        roomId: this.roomId,
        status: "ACTIVE",
        encounter: this.config.encounter,
        zoneEnabled: false,
        capacity: this.maxClients,
        revision: 1,
        seedCommitment: this.seedCommitment,
        seedSecret: this.seedSecret,
        startedAt: new Date(now),
        deadlineAt: new Date(this.endsAt),
        participants: {
          create: [...this.participants.values()].map((p) => ({
            userId: p.userId,
            username: p.username,
            role: "ALIVE",
          })),
        },
      },
    });

    this.status = "ACTIVE";
  }

  private selectSafestTeamSpawn(team: TdmTeamId, fallbackIdx: number) {
    const candidates = TDM_TEAM_SPAWNS[team];
    const enemyPositions: { x: number; z: number }[] = [];
    for (const p of this.participants.values()) {
      if (p.team === team || !p.alive) continue;
      const m = this.physics.actors.get(p.userId)?.motion;
      if (m) enemyPositions.push({ x: m.x, z: m.z });
    }
    if (enemyPositions.length === 0) {
      return candidates[fallbackIdx % candidates.length]!;
    }
    let best = candidates[fallbackIdx % candidates.length]!;
    let bestMinDist = -1;
    for (const c of candidates) {
      let minDist = Infinity;
      for (const e of enemyPositions) {
        const d = Math.hypot(c.x - e.x, c.z - e.z);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        best = c;
      }
    }
    return best;
  }

  handleTdmInput(
    lease: Lease,
    inputSeq: number,
    input: {
      forward: number;
      right: number;
      yaw: number;
      sprint?: boolean;
      jump?: boolean;
      dodge?: boolean;
      walk?: boolean;
      punch?: boolean;
      kick?: boolean;
      block?: boolean;
    },
  ) {
    if (this.status !== "ACTIVE" || this.settling) return;
    if (inputSeq <= lease.lastInputSeq) return;
    lease.lastInputSeq = inputSeq;

    const p = this.participants.get(lease.userId);
    if (!p || !p.alive) return;

    const now = Date.now();
    p.blocking = Boolean(input.block);

    const hasMovement =
      input.forward !== 0 ||
      input.right !== 0 ||
      Boolean(input.jump) ||
      Boolean(input.dodge);
    if (hasMovement) {
      this.physics.move(lease.userId, {
        ...NEUTRAL_INPUT,
        forward: input.forward,
        right: input.right,
        yaw: input.yaw,
        sprint: Boolean(input.sprint),
        jump: Boolean(input.jump),
        dodge: Boolean(input.dodge),
        walk: Boolean(input.walk),
        block: Boolean(input.block),
      });
    }
    const actor = this.physics.actors.get(lease.userId);
    if (actor) {
      actor.motion.facing = input.yaw;
      // Clamp within compact dedicated TDM map bounds [-TDM_MAP_HALF, TDM_MAP_HALF]
      const clampedX = Math.max(
        -TDM_MAP_HALF,
        Math.min(TDM_MAP_HALF, actor.motion.x),
      );
      const clampedZ = Math.max(
        -TDM_MAP_HALF,
        Math.min(TDM_MAP_HALF, actor.motion.z),
      );
      if (clampedX !== actor.motion.x || clampedZ !== actor.motion.z) {
        this.physics.teleport(
          lease.userId,
          { x: clampedX, y: actor.motion.y, z: clampedZ },
          actor.motion.stamina,
        );
      }
      lease.vitals.stamina = actor.motion.stamina;
    }

    if ((input.punch || input.kick) && now >= p.attackCooldownUntil) {
      p.attackCooldownUntil = now + (input.kick ? 350 : 220);
      // Attacking ends own spawn protection immediately
      p.spawnProtectedUntil = null;
      const baseDamage = input.kick ? 16 : 10;
      const attackerMotion = this.physics.actors.get(lease.userId)?.motion;
      if (attackerMotion) {
        for (const target of this.participants.values()) {
          // D26: No friendly damage
          if (target.userId === p.userId || target.team === p.team) continue;
          // Must be alive (one death yields one score)
          if (!target.alive) continue;
          // 2s spawn protection blocks incoming hits
          if (
            target.spawnProtectedUntil !== null &&
            target.spawnProtectedUntil > now
          ) {
            continue;
          }
          const targetLease = this.members.get(target.userId);
          const targetMotion = this.physics.actors.get(target.userId)?.motion;
          if (!targetLease || !targetMotion || targetLease.vitals.hp <= 0) {
            continue;
          }
          const dist = Math.hypot(
            targetMotion.x - attackerMotion.x,
            targetMotion.z - attackerMotion.z,
          );
          if (dist > TDM_MELEE_RANGE) continue;

          if (target.blocking && targetLease.vitals.stamina >= baseDamage) {
            targetLease.vitals.stamina = Math.max(
              0,
              targetLease.vitals.stamina - baseDamage,
            );
            continue;
          }

          const prevHp = targetLease.vitals.hp;
          const nextHp = Math.max(0, prevHp - baseDamage);
          const dealt = prevHp - nextHp;
          targetLease.vitals.hp = nextHp;
          p.damageDealt += dealt;

          if (nextHp <= 0 && target.alive) {
            target.alive = false;
            target.deaths += 1;
            target.respawnAt = now + this.respawnDelayMs;
            target.spawnProtectedUntil = null;
            target.blocking = false;
            p.kills += 1;
            this.scores[p.team] += 1;
          }
        }
      }
      void this.checkTerminalConditions(now);
      this.sendSnapshots();
    }
  }

  tick() {
    if (this.status !== "ACTIVE" || this.settling) return;
    this.serverTick++;
    const now = Date.now();
    this.physics.step();

    for (const p of this.participants.values()) {
      if (!p.alive && p.respawnAt !== null && now >= p.respawnAt) {
        const lease = this.members.get(p.userId);
        // D26 failure handling: team member leaving does not respawn endlessly while disconnected
        if (!lease || !lease.connected || lease.revoked) continue;
        const spawn = this.selectSafestTeamSpawn(p.team, p.joinedOrder);
        this.physics.teleport(
          p.userId,
          { x: spawn.x, y: spawn.y, z: spawn.z },
          INITIAL_VITALS.stamina,
        );
        lease.vitals = { ...INITIAL_VITALS };
        p.alive = true;
        p.respawnAt = null;
        p.spawnProtectedUntil = now + this.spawnProtectionMs;
        p.blocking = false;
      }
    }

    void this.checkTerminalConditions(now);
  }

  async checkTerminalConditions(now = Date.now()) {
    if (this.settling || this.status !== "ACTIVE") return;
    const alphaReached = this.scores.alpha >= this.scoreLimit;
    const bravoReached = this.scores.bravo >= this.scoreLimit;
    const timeExpired = this.endsAt !== null && now >= this.endsAt;
    if (!alphaReached && !bravoReached && !timeExpired) return;

    if (this.scores.alpha > this.scores.bravo) {
      await this.finalizeMatch(
        "winner",
        alphaReached ? "score_limit" : "time_limit",
        "alpha",
      );
    } else if (this.scores.bravo > this.scores.alpha) {
      await this.finalizeMatch(
        "winner",
        bravoReached ? "score_limit" : "time_limit",
        "bravo",
      );
    } else {
      await this.finalizeMatch(
        "draw",
        alphaReached && bravoReached
          ? "simultaneous_score_draw"
          : "time_limit_draw",
        "draw",
      );
    }
  }

  async finalizeMatch(
    status: "winner" | "draw" | "aborted",
    reason:
      | "score_limit"
      | "time_limit"
      | "time_limit_draw"
      | "simultaneous_score_draw"
      | "aborted",
    winnerTeam: TdmTeamId | "draw" | null,
  ) {
    if (
      this.settling ||
      !this.matchId ||
      (this.status !== "ACTIVE" && this.status !== "COUNTDOWN")
    ) {
      return;
    }
    this.settling = true;
    const matchId = this.matchId;
    const now = Date.now();
    const durationSeconds = this.startedAt
      ? Math.max(1, Math.round((now - this.startedAt) / 1000))
      : 1;

    const sortedParticipants = [...this.participants.values()].sort((a, b) => {
      const aWon = winnerTeam === a.team ? 1 : 0;
      const bWon = winnerTeam === b.team ? 1 : 0;
      if (aWon !== bWon) return bWon - aWon;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
      return a.joinedOrder - b.joinedOrder;
    });

    const standings: MatchStandingEntry[] = sortedParticipants.map((p, idx) => ({
      userId: p.userId,
      username: p.username,
      placement: idx + 1,
      role:
        status === "draw"
          ? "DRAW"
          : winnerTeam === p.team
            ? "WINNER"
            : "ELIMINATED",
      duelWins: p.kills,
      damageDealt: p.damageDealt,
      eliminationReason: status === "draw" ? "draw" : reason,
      sourceOutcomeIds: [],
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
    }));

    const topWinner =
      winnerTeam === "alpha" || winnerTeam === "bravo"
        ? sortedParticipants.find((p) => p.team === winnerTeam) ?? null
        : null;

    const resultEvent: MatchResultEvent = {
      matchId,
      roomId: this.roomId,
      mode: "tdm",
      status,
      winnerId: topWinner?.userId ?? null,
      winnerUsername:
        winnerTeam === "alpha"
          ? "Team Alpha"
          : winnerTeam === "bravo"
            ? "Team Bravo"
            : null,
      winnerTeam:
        winnerTeam === "alpha" || winnerTeam === "bravo" ? winnerTeam : null,
      scores: { ...this.scores },
      reason,
      durationSeconds,
      seedCommitment: this.seedCommitment,
      seedReveal: this.seedSecret,
      standings,
    };

    try {
      await this.service.prisma.$transaction(async (tx) => {
        await tx.match.update({
          where: { id: matchId },
          data: {
            status: status === "aborted" ? "ABORTED" : "FINISHED",
            endedAt: new Date(now),
          },
        });
        const created = await tx.matchResult.create({
          data: {
            matchId,
            roomId: this.roomId,
            status: status === "draw" ? "no_winner" : status,
            winnerId: topWinner?.userId ?? null,
            winnerUsername: resultEvent.winnerUsername,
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
            role: s.role === "DRAW" ? "ELIMINATED" : s.role,
            duelWins: s.duelWins,
            damageDealt: s.damageDealt,
            eliminationReason: s.eliminationReason,
            sourceOutcomeIds: [],
          })),
        });
        // Clean up match-only inventory containers so nothing leaks into public inventory
        await tx.inventoryContainer.deleteMany({
          where: { scope: "MATCH", scopeId: matchId },
        });
        // Update separate TDM statistics in Rating (mode: "tdm")
        if (status !== "aborted") {
          for (const p of sortedParticipants) {
            const isWin = winnerTeam === p.team;
            const isDraw = winnerTeam === "draw";
            const delta = isDraw ? 0 : isWin ? 15 : -15;
            await tx.rating.upsert({
              where: {
                userId_seasonId_mode: {
                  userId: p.userId,
                  seasonId: CURRENT_SEASON_ID,
                  mode: "tdm",
                },
              },
              create: {
                userId: p.userId,
                seasonId: CURRENT_SEASON_ID,
                mode: "tdm",
                rating: Math.max(100, 1000 + delta),
                wins: isWin ? 1 : 0,
                losses: !isWin && !isDraw ? 1 : 0,
                draws: isDraw ? 1 : 0,
                matchesPlayed: 1,
                lastOutcomeId: matchId,
              },
              update: {
                rating: { increment: delta },
                wins: { increment: isWin ? 1 : 0 },
                losses: { increment: !isWin && !isDraw ? 1 : 0 },
                draws: { increment: isDraw ? 1 : 0 },
                matchesPlayed: { increment: 1 },
                lastOutcomeId: matchId,
              },
            });
          }
        }
      });
    } catch {
      await this.service.prisma.inventoryContainer
        .deleteMany({
          where: { scope: "MATCH", scopeId: matchId },
        })
        .catch(() => {});
    }

    this.winnerTeam = winnerTeam;
    this.status = status === "aborted" ? "ABORTED" : "FINISHED";
    this.matchResult = resultEvent;

    for (const member of this.members.values()) {
      member.inventory = { ...EMPTY_TDM_INVENTORY };
      member.client?.send("match.result", resultEvent);
    }
    this.sendSnapshots();
  }

  private resetToLobby() {
    this.status = "LOBBY";
    this.matchId = null;
    this.startedAt = null;
    this.endsAt = null;
    this.scores = { alpha: 0, bravo: 0 };
    this.winnerTeam = null;
    this.matchResult = null;
    this.settling = false;
    this.participants.clear();
    for (const m of this.members.values()) {
      m.ready = false;
      m.vitals = { ...INITIAL_VITALS };
    }
    this.revision++;
  }

  protected async memberAdded(lease: Lease) {
    this.memberDropped();
    // Retain existing team on reconnect or assign to smaller team in lobby
    if (!this.teams.has(lease.userId)) {
      let alphaCount = 0;
      let bravoCount = 0;
      for (const [uid, t] of this.teams) {
        if (this.members.has(uid) && uid !== lease.userId) {
          if (t === "alpha") alphaCount++;
          else bravoCount++;
        }
      }
      this.teams.set(
        lease.userId,
        alphaCount <= bravoCount ? "alpha" : "bravo",
      );
    }
    const team = this.teams.get(lease.userId)!;
    const existingP = this.participants.get(lease.userId);
    if (existingP) {
      existingP.team = team;
      if (!this.physics.actors.has(lease.userId)) {
        const spawn = this.selectSafestTeamSpawn(team, existingP.joinedOrder);
        this.physics.add(
          lease.userId,
          { x: spawn.x, y: spawn.y, z: spawn.z },
          lease.vitals.stamina,
        );
      }
    }
  }

  protected async memberRemoved(lease: Lease) {
    this.physics.remove(lease.userId);
    if (this.status === "LOBBY") {
      this.teams.delete(lease.userId);
    }
  }

  protected override memberDropped() {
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

  protected override async disposeMode() {
    if (
      this.matchId &&
      (this.status === "ACTIVE" || this.status === "COUNTDOWN")
    ) {
      await this.finalizeMatch("aborted", "aborted", null).catch(() => {});
    }
    this.physics.close();
  }

  buildTDMStateFor(userId: string): TDMState {
    const selfTeam = this.teams.get(userId) ?? "alpha";
    const selfP = this.participants.get(userId);
    const participants: TDMParticipantSummary[] =
      this.status === "LOBBY"
        ? [...this.members.values()]
            .sort((a, b) => a.joinedAt - b.joinedAt)
            .map((m) => ({
              userId: m.userId,
              username: m.username,
              appearance: m.appearance,
              team: this.teams.get(m.userId) ?? "alpha",
              connected: m.connected,
              ready: m.ready,
              alive: true,
              hp: m.vitals.hp,
              maxHp: m.vitals.maxHp,
              kills: 0,
              deaths: 0,
              damageDealt: 0,
              respawnAt: null,
              spawnProtectedUntil: null,
            }))
        : [...this.participants.values()]
            .sort((a, b) => a.joinedOrder - b.joinedOrder)
            .map((p) => {
              const l = this.members.get(p.userId);
              return {
                userId: p.userId,
                username: p.username,
                appearance: p.appearance,
                team: p.team,
                connected: l?.connected ?? false,
                ready: l?.ready ?? true,
                alive: p.alive,
                hp: p.alive ? (l?.vitals.hp ?? MAX_HP) : 0,
                maxHp: l?.vitals.maxHp ?? MAX_HP,
                kills: p.kills,
                deaths: p.deaths,
                damageDealt: p.damageDealt,
                respawnAt: p.respawnAt,
                spawnProtectedUntil: p.spawnProtectedUntil,
              };
            });

    return {
      matchId: this.matchId ?? this.roomId,
      status: this.status,
      scoreLimit: this.scoreLimit,
      roundDurationMs: this.roundDurationMs,
      startedAt: this.startedAt,
      endsAt: this.endsAt,
      scores: { ...this.scores },
      winnerTeam: this.winnerTeam,
      selfTeam,
      selfRespawnAt: selfP?.respawnAt ?? null,
      selfSpawnProtectedUntil: selfP?.spawnProtectedUntil ?? null,
      participants,
      matchResult: this.matchResult,
    };
  }

  sendSnapshots() {
    if (!this.config) return;
    const now = Date.now();

    if (
      this.status === "ACTIVE" ||
      this.status === "FINISHED" ||
      this.status === "ABORTED"
    ) {
      for (const owner of this.members.values()) {
        if (!owner.connected || owner.revoked) continue;
        const tdmState = this.buildTDMStateFor(owner.userId);
        const actorMotion = this.physics.actors.get(owner.userId)?.motion;
        const self = actorMotion ?? initialMotion();

        const players: PublicPlayer[] = [...this.participants.values()].flatMap(
          (peerP) => {
            if (peerP.userId === owner.userId) return [];
            const peerLease = this.members.get(peerP.userId);
            const m = this.physics.actors.get(peerP.userId)?.motion;
            if (!peerLease || !m) return [];
            return [
              {
                id: peerP.userId,
                username: peerP.username,
                appearance: peerP.appearance,
                connected: peerLease.connected,
                x: m.x,
                y: m.y,
                z: m.z,
                facing: m.facing,
                animation: m.animation,
                hp: peerP.alive ? peerLease.vitals.hp : 0,
                maxHp: peerLease.vitals.maxHp,
                equipment: { ...EMPTY_PUBLIC_EQUIPMENT },
                inDuel: false,
                team: peerP.team,
                alive: peerP.alive,
                respawnAt: peerP.respawnAt,
                spawnProtectedUntil: peerP.spawnProtectedUntil,
              },
            ];
          },
        );

        const worldSnap: WorldSnapshot = {
          kind: "world",
          protocolVersion: PROTOCOL_VERSION,
          roomId: this.roomId,
          serverTick: this.serverTick,
          serverTime: now,
          locationRevision: owner.generation,
          locationState: "WORLD",
          userId: owner.userId,
          self: { ...self },
          vitals: {
            ...owner.vitals,
            stamina: self.stamina,
          },
          inventory: owner.inventory ?? EMPTY_TDM_INVENTORY,
          progression: { xp: 0, level: 1, skillPoints: 0, revision: 0 },
          chatHistory: this.service.expansion.getVisibleChatHistory(
            this.roomId,
            false,
            owner.blockedUsers,
          ),
          recentEmotes: this.service.expansion.getRecentEmotes(
            this.roomId,
            now,
          ),
          nodes: [],
          lastProcessedInputSeq: owner.lastInputSeq,
          players,
          population: this.members.size,
          capacity: this.maxClients,
          region: "local",
          activeChallenge: null,
          prepare: null,
          lastArenaResult: null,
          returnImmuneUntil: null,
          survival: null,
          tdm: tdmState,
          spectatorProjection: null,
        };
        owner.client?.send("snapshot", worldSnap);
      }
      if (this.status === "ACTIVE") return;
    }

    const startAvailable = this.canStartFromLobby();
    for (const lease of this.members.values()) {
      if (!lease.connected || lease.revoked) continue;
      const tdmState = this.buildTDMStateFor(lease.userId);
      const lobbySnap: LobbySnapshot = {
        kind: "lobby",
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        locationRevision: lease.generation,
        userId: lease.userId,
        ownerId: this.ownerId,
        revision: this.revision,
        config: this.config,
        inviteCode: this.code,
        startAvailable,
        matchStatus: this.status,
        matchId: this.matchId,
        countdownEndsAt: null,
        matchResult: this.matchResult,
        tdm: tdmState,
        members: [...this.members.values()]
          .sort((a, b) => a.joinedAt - b.joinedAt)
          .map((m) => ({
            id: m.userId,
            username: m.username,
            appearance: m.appearance,
            connected: m.connected,
            ready: m.ready,
            joinedAt: m.joinedAt,
            team: this.teams.get(m.userId) ?? "alpha",
          })),
      };
      lease.client?.send("snapshot", lobbySnap);
    }
  }
}
