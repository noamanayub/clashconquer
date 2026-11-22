import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  ABILITY_DEFINITIONS,
  ABILITY_IDS,
  ACHIEVEMENT_DEFINITIONS,
  CHALLENGE_DEFINITIONS,
  CHAT_RATE_MAX_MESSAGES,
  CHAT_RATE_WINDOW_MS,
  CONTENT_VERSION,
  CRAFTING_RECIPES,
  CURRENT_SEASON_ID,
  CURRENT_SEASON_NAME,
  EMOTE_COOLDOWN_MS,
  EMOTE_LABELS,
  EXPLORATION_LANDMARKS,
  INITIAL_ELO_RATING,
  SKILL_DEFINITIONS,
  computeEloUpdate,
  computeLevelFromXp,
  getRecipeIngredients,
  sanitizeChatText,
  unlockedAbilitiesFromSkills,
  type AbilityId,
  type AchievementId,
  type ChatMessageEvent,
  type EmoteId,
  type EmotePlayEvent,
  type ItemId,
  type PlayerChallengeView,
  type PlayerProgression,
  type SkillId,
} from "@clash/shared";
import { HttpError } from "../http-error.js";

export interface MatchmakingTicket {
  ticketId: string;
  userId: string;
  username: string;
  mode: "ranked_arena" | "public";
  region: "local";
  rating: number;
  status: "queued" | "matched" | "cancelled" | "expired";
  createdAt: number;
  expiresAt: number;
  roomId: string | null;
  duelId: string | null;
  opponentUsername: string | null;
}

const CRYSTAL_ITEMS = new Set<ItemId>([
  "rare_gem",
  "fire_stone",
  "lightning_stone",
  "venom_stone",
]);

export class ExpansionService {
  private seeded = false;
  private readonly chatLogs = new Map<string, ChatMessageEvent[]>();
  private readonly emoteLogs = new Map<string, EmotePlayEvent[]>();
  private readonly chatRate = new Map<string, number[]>();
  private readonly emoteCooldowns = new Map<string, number>();
  private readonly tickets = new Map<string, MatchmakingTicket>();
  private readonly userTickets = new Map<string, string>();

  constructor(readonly prisma: PrismaClient) {}

  async ensureCatalog() {
    if (this.seeded) return;
    await this.prisma.season.upsert({
      where: { id: CURRENT_SEASON_ID },
      create: {
        id: CURRENT_SEASON_ID,
        name: CURRENT_SEASON_NAME,
        active: true,
      },
      update: {
        name: CURRENT_SEASON_NAME,
        active: true,
      },
    });
    for (const ability of Object.values(ABILITY_DEFINITIONS)) {
      await this.prisma.abilityDefinition.upsert({
        where: { id: ability.id },
        create: {
          id: ability.id,
          contentVersion: CONTENT_VERSION,
          name: ability.name,
          element: ability.element,
          energyCost: ability.energyCost,
          cooldownFrames: ability.cooldownFrames,
          damage: ability.damage,
          reach: ability.reach,
          statusEffect: ability.statusEffect,
          statusDurationFrames: ability.statusDurationFrames,
          statusMaxStacks: ability.statusMaxStacks,
        },
        update: {
          contentVersion: CONTENT_VERSION,
          name: ability.name,
          element: ability.element,
          energyCost: ability.energyCost,
          cooldownFrames: ability.cooldownFrames,
          damage: ability.damage,
          reach: ability.reach,
          statusEffect: ability.statusEffect,
          statusDurationFrames: ability.statusDurationFrames,
          statusMaxStacks: ability.statusMaxStacks,
        },
      });
    }
    for (const recipe of CRAFTING_RECIPES) {
      const ingredients = getRecipeIngredients(recipe);
      await this.prisma.recipeDefinition.upsert({
        where: { id: recipe.id },
        create: {
          id: recipe.id,
          contentVersion: CONTENT_VERSION,
          name: recipe.name,
          outputItemId: recipe.outputId,
          outputQuantity: recipe.outputQuantity,
          ingredients,
        },
        update: {
          contentVersion: CONTENT_VERSION,
          name: recipe.name,
          outputItemId: recipe.outputId,
          outputQuantity: recipe.outputQuantity,
          ingredients,
        },
      });
    }
    for (const ch of CHALLENGE_DEFINITIONS) {
      await this.prisma.challengeDefinition.upsert({
        where: { id: ch.id },
        create: {
          id: ch.id,
          version: ch.version,
          title: ch.title,
          description: ch.description,
          kind: ch.kind,
          targetCount: ch.targetCount,
          xpReward: ch.xpReward,
        },
        update: {
          version: ch.version,
          title: ch.title,
          description: ch.description,
          kind: ch.kind,
          targetCount: ch.targetCount,
          xpReward: ch.xpReward,
        },
      });
    }
    this.seeded = true;
  }

  async getProgression(userId: string): Promise<PlayerProgression> {
    await this.ensureCatalog();
    const [prog, unlocks] = await Promise.all([
      this.prisma.progression.upsert({
        where: { userId },
        create: { userId, xp: 0, level: 1, skillPoints: 0, revision: 0 },
        update: {},
      }),
      this.prisma.skillUnlock.findMany({
        where: { userId },
        orderBy: { unlockedAt: "asc" },
      }),
    ]);
    const expectedLevel = computeLevelFromXp(prog.xp);
    const spentPoints = unlocks.reduce(
      (sum, u) => sum + (SKILL_DEFINITIONS[u.skillId as SkillId]?.cost ?? 1),
      0,
    );
    const expectedSkillPoints = Math.max(0, expectedLevel - 1 - spentPoints);
    let current = prog;
    if (
      prog.level !== expectedLevel ||
      prog.skillPoints !== expectedSkillPoints
    ) {
      current = await this.prisma.progression.update({
        where: { userId },
        data: {
          level: expectedLevel,
          skillPoints: expectedSkillPoints,
        },
      });
    }
    return {
      xp: current.xp,
      level: current.level,
      skillPoints: current.skillPoints,
      revision: current.revision,
      unlockedSkills: unlocks.map((u) => u.skillId),
      slotQ: (current.slotQ as AbilityId | null) ?? null,
      slotR: (current.slotR as AbilityId | null) ?? null,
    };
  }

  async unlockSkill(params: {
    userId: string;
    skillId: SkillId;
    expectedProgressionRevision: number;
  }): Promise<PlayerProgression> {
    await this.ensureCatalog();
    const def = SKILL_DEFINITIONS[params.skillId];
    if (!def) {
      throw new HttpError(422, "UNKNOWN_SKILL", "Unknown skill identifier.");
    }
    await this.prisma.$transaction(
      async (tx) => {
        const prog = await tx.progression.upsert({
          where: { userId: params.userId },
          create: {
            userId: params.userId,
            xp: 0,
            level: 1,
            skillPoints: 0,
            revision: 0,
          },
          update: {},
        });
        const unlocks = await tx.skillUnlock.findMany({
          where: { userId: params.userId },
        });
        const unlockedSet = new Set(unlocks.map((u) => u.skillId));
        if (prog.revision !== params.expectedProgressionRevision) {
          throw new HttpError(
            409,
            "STALE_PROGRESSION",
            "Your progression changed. Refresh and try again.",
          );
        }
        if (unlockedSet.has(params.skillId)) {
          throw new HttpError(
            409,
            "SKILL_ALREADY_UNLOCKED",
            "That skill is already unlocked.",
          );
        }
        if (def.prerequisiteId && !unlockedSet.has(def.prerequisiteId)) {
          throw new HttpError(
            409,
            "MISSING_PREREQUISITE",
            `Unlock ${SKILL_DEFINITIONS[def.prerequisiteId].name} first.`,
          );
        }
        const level = computeLevelFromXp(prog.xp);
        const spent = unlocks.reduce(
          (sum, u) =>
            sum + (SKILL_DEFINITIONS[u.skillId as SkillId]?.cost ?? 1),
          0,
        );
        const availablePoints = Math.max(
          prog.skillPoints,
          Math.max(0, level - 1 - spent),
        );
        if (availablePoints < def.cost) {
          throw new HttpError(
            409,
            "INSUFFICIENT_SKILL_POINTS",
            "Not enough skill points to unlock this node.",
          );
        }

        await tx.skillUnlock.create({
          data: {
            userId: params.userId,
            skillId: params.skillId,
            contentVersion: CONTENT_VERSION,
          },
        });
        let nextSlotQ = prog.slotQ;
        let nextSlotR = prog.slotR;
        if (def.unlocksAbilityId) {
          if (!nextSlotQ) nextSlotQ = def.unlocksAbilityId;
          else if (!nextSlotR && nextSlotQ !== def.unlocksAbilityId)
            nextSlotR = def.unlocksAbilityId;
        }
        await tx.progression.update({
          where: { userId: params.userId },
          data: {
            level,
            skillPoints: availablePoints - def.cost,
            slotQ: nextSlotQ,
            slotR: nextSlotR,
            revision: prog.revision + 1,
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
    return this.getProgression(params.userId);
  }

  async equipAbility(params: {
    userId: string;
    slot: "Q" | "R";
    abilityId: AbilityId | null;
    expectedProgressionRevision: number;
  }): Promise<PlayerProgression> {
    await this.ensureCatalog();
    await this.prisma.$transaction(
      async (tx) => {
        const prog = await tx.progression.upsert({
          where: { userId: params.userId },
          create: {
            userId: params.userId,
            xp: 0,
            level: 1,
            skillPoints: 0,
            revision: 0,
          },
          update: {},
        });
        if (prog.revision !== params.expectedProgressionRevision) {
          throw new HttpError(
            409,
            "STALE_PROGRESSION",
            "Your progression changed. Refresh and try again.",
          );
        }
        if (params.abilityId !== null) {
          const unlocks = await tx.skillUnlock.findMany({
            where: { userId: params.userId },
          });
          const allowed = unlockedAbilitiesFromSkills(
            unlocks.map((u) => u.skillId),
          );
          if (!allowed.includes(params.abilityId)) {
            throw new HttpError(
              403,
              "ABILITY_LOCKED",
              "Unlock this elemental mastery in your skill tree first.",
            );
          }
        }
        const data =
          params.slot === "Q"
            ? {
                slotQ: params.abilityId,
                ...(prog.slotR === params.abilityId && params.abilityId !== null
                  ? { slotR: null }
                  : {}),
                revision: prog.revision + 1,
              }
            : {
                slotR: params.abilityId,
                ...(prog.slotQ === params.abilityId && params.abilityId !== null
                  ? { slotQ: null }
                  : {}),
                revision: prog.revision + 1,
              };
        await tx.progression.update({
          where: { userId: params.userId },
          data,
        });
      },
      { isolationLevel: "Serializable" },
    );
    return this.getProgression(params.userId);
  }

  async grantAchievement(
    userId: string,
    achievementId: AchievementId,
    sourceEventId: string,
  ): Promise<boolean> {
    if (!ACHIEVEMENT_DEFINITIONS[achievementId]) return false;
    try {
      await this.prisma.achievementGrant.upsert({
        where: {
          userId_achievementId: { userId, achievementId },
        },
        create: {
          userId,
          achievementId,
          sourceEventId,
        },
        update: {},
      });
      return true;
    } catch {
      return false;
    }
  }

  async getAchievements(userId: string) {
    const rows = await this.prisma.achievementGrant.findMany({
      where: { userId },
      orderBy: { grantedAt: "asc" },
    });
    return rows.map((r) => {
      const def = ACHIEVEMENT_DEFINITIONS[r.achievementId as AchievementId];
      return {
        achievementId: r.achievementId,
        title: def?.title ?? r.achievementId,
        description: def?.description ?? "",
        sourceEventId: r.sourceEventId,
        grantedAt: r.grantedAt.toISOString(),
      };
    });
  }

  async getPlayerChallenges(userId: string): Promise<PlayerChallengeView[]> {
    await this.ensureCatalog();
    const rows = await this.prisma.playerChallenge.findMany({
      where: { userId },
    });
    const byKey = new Map(
      rows.map((r) => [`${r.challengeId}:${r.version}`, r]),
    );
    return CHALLENGE_DEFINITIONS.map((def) => {
      const row = byKey.get(`${def.id}:${def.version}`);
      return {
        challengeId: def.id,
        version: def.version,
        title: def.title,
        description: def.description,
        kind: def.kind,
        progress: row ? Math.min(def.targetCount, row.progress) : 0,
        targetCount: def.targetCount,
        completed: row?.completed ?? false,
        xpReward: def.xpReward,
      };
    });
  }

  private async advanceChallenge(params: {
    userId: string;
    challengeId: string;
    eventKey: string;
    increment: number;
  }): Promise<{ completedNow: boolean; progression?: PlayerProgression }> {
    const def = CHALLENGE_DEFINITIONS.find((c) => c.id === params.challengeId);
    if (!def || params.increment <= 0) return { completedNow: false };

    let completedNow = false;
    await this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.playerChallenge.upsert({
          where: {
            userId_challengeId_version: {
              userId: params.userId,
              challengeId: def.id,
              version: def.version,
            },
          },
          create: {
            userId: params.userId,
            challengeId: def.id,
            version: def.version,
            progress: 0,
            completed: false,
            sourceEvents: [],
          },
          update: {},
        });
        const events = Array.isArray(existing.sourceEvents)
          ? (existing.sourceEvents as string[])
          : [];
        if (events.includes(params.eventKey)) return;

        const nextEvents = [...events, params.eventKey];
        const nextProgress = Math.min(
          def.targetCount,
          existing.progress + params.increment,
        );
        const nowCompleted = existing.completed || nextProgress >= def.targetCount;

        await tx.playerChallenge.update({
          where: { id: existing.id },
          data: {
            progress: nextProgress,
            completed: nowCompleted,
            sourceEvents: nextEvents,
          },
        });

        if (nowCompleted && !existing.completed) {
          const grantKey = `challenge:${params.userId}:${def.id}:v${def.version}`;
          const alreadyCompleted = await tx.challengeCompletion.findUnique({
            where: {
              userId_challengeId_version: {
                userId: params.userId,
                challengeId: def.id,
                version: def.version,
              },
            },
          });
          if (!alreadyCompleted) {
            completedNow = true;
            await tx.challengeCompletion.create({
              data: {
                userId: params.userId,
                challengeId: def.id,
                version: def.version,
                grantKey,
                xpGranted: def.xpReward,
              },
            });
            const prog = await tx.progression.upsert({
              where: { userId: params.userId },
              create: {
                userId: params.userId,
                xp: 0,
                level: 1,
                skillPoints: 0,
                revision: 0,
              },
              update: {},
            });
            const unlocks = await tx.skillUnlock.findMany({
              where: { userId: params.userId },
            });
            const spent = unlocks.reduce(
              (sum, u) =>
                sum + (SKILL_DEFINITIONS[u.skillId as SkillId]?.cost ?? 1),
              0,
            );
            const nextXp = prog.xp + def.xpReward;
            const nextLevel = computeLevelFromXp(nextXp);
            const nextSkillPoints = Math.max(0, nextLevel - 1 - spent);
            await tx.progression.update({
              where: { userId: params.userId },
              data: {
                xp: nextXp,
                level: nextLevel,
                skillPoints: nextSkillPoints,
                revision: prog.revision + 1,
              },
            });
          }
        }
      },
      { isolationLevel: "Serializable" },
    );

    if (completedNow) {
      await this.grantAchievement(
        params.userId,
        "explorer_complete",
        `challenge:${def.id}:v${def.version}`,
      );
      return {
        completedNow: true,
        progression: await this.getProgression(params.userId),
      };
    }
    return { completedNow: false };
  }

  async checkLandmarkDiscovery(params: {
    userId: string;
    mode: "public" | "lobby";
    locationState: string;
    x: number;
    z: number;
  }): Promise<{ completedNow: boolean; landmarkId?: string; progression?: PlayerProgression }> {
    // Only public world exploration counts toward persistent challenges (never private matches, arenas, or spectators)
    if (params.mode !== "public" || params.locationState !== "WORLD") {
      return { completedNow: false };
    }
    for (const lm of EXPLORATION_LANDMARKS) {
      if (Math.hypot(params.x - lm.x, params.z - lm.z) <= lm.radius) {
        const res = await this.advanceChallenge({
          userId: params.userId,
          challengeId: "discover-three-landmarks",
          eventKey: `landmark:${lm.id}`,
          increment: 1,
        });
        return { ...res, landmarkId: lm.id };
      }
    }
    return { completedNow: false };
  }

  async recordGatherForChallenges(params: {
    userId: string;
    scope: "PUBLIC" | "MATCH";
    requestId: string;
    definitionId: ItemId;
    quantity: number;
  }): Promise<{ completedNow: boolean; progression?: PlayerProgression }> {
    if (params.scope !== "PUBLIC" || !CRYSTAL_ITEMS.has(params.definitionId)) {
      return { completedNow: false };
    }
    return this.advanceChallenge({
      userId: params.userId,
      challengeId: "gather-ten-crystals",
      eventKey: `gather:${params.requestId}`,
      increment: params.quantity,
    });
  }

  async recordPublicDuelWinForChallenges(params: {
    userId: string;
    outcomeId: string;
    mode: "public" | "survival" | "ranked";
  }): Promise<void> {
    await this.grantAchievement(params.userId, "first_duel_win", params.outcomeId);
  }

  async recordWorldDelta(params: {
    worldId: string;
    entityId: string;
    state: Record<string, unknown>;
    respawnAt?: number | null;
  }): Promise<void> {
    await this.prisma.publicWorldDelta.upsert({
      where: {
        worldId_entityId: {
          worldId: params.worldId,
          entityId: params.entityId,
        },
      },
      create: {
        worldId: params.worldId,
        entityId: params.entityId,
        contentVersion: CONTENT_VERSION,
        state: JSON.parse(JSON.stringify(params.state)),
        respawnAt: params.respawnAt ? new Date(params.respawnAt) : null,
      },
      update: {
        contentVersion: CONTENT_VERSION,
        state: JSON.parse(JSON.stringify(params.state)),
        respawnAt: params.respawnAt ? new Date(params.respawnAt) : null,
      },
    });
  }

  // ---- Chat, Emotes, Blocking & Moderation ----

  async getBlockedUserIds(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.block.findMany({
      where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    });
    const set = new Set<string>();
    for (const r of rows) {
      set.add(r.blockerId === userId ? r.blockedId : r.blockerId);
    }
    return set;
  }

  async isPairBlocked(userAId: string, userBId: string): Promise<boolean> {
    const count = await this.prisma.block.count({
      where: {
        OR: [
          { blockerId: userAId, blockedId: userBId },
          { blockerId: userBId, blockedId: userAId },
        ],
      },
    });
    return count > 0;
  }

  async blockUser(blockerId: string, blockedId: string) {
    if (blockerId === blockedId) {
      throw new HttpError(422, "INVALID_BLOCK", "You cannot block yourself.");
    }
    await this.prisma.block.upsert({
      where: {
        blockerId_blockedId: { blockerId, blockedId },
      },
      create: { blockerId, blockedId },
      update: {},
    });
    return { blocked: true, targetUserId: blockedId };
  }

  async unblockUser(blockerId: string, blockedId: string) {
    await this.prisma.block.deleteMany({
      where: { blockerId, blockedId },
    });
    return { blocked: false, targetUserId: blockedId };
  }

  sendChatMessage(params: {
    roomId: string;
    senderId: string;
    senderUsername: string;
    isSpectator: boolean;
    requestedChannel: "room" | "spectator";
    rawText: string;
    now?: number;
  }): ChatMessageEvent {
    const now = params.now ?? Date.now();
    const rateKey = `${params.roomId}:${params.senderId}`;
    const recent = (this.chatRate.get(rateKey) ?? []).filter(
      (t) => now - t < CHAT_RATE_WINDOW_MS,
    );
    if (recent.length >= CHAT_RATE_MAX_MESSAGES) {
      throw new HttpError(
        429,
        "CHAT_RATE_LIMITED",
        "You are sending messages too quickly. Please wait a moment.",
      );
    }
    const sanitized = sanitizeChatText(params.rawText);
    if (!sanitized) {
      throw new HttpError(422, "EMPTY_MESSAGE", "Enter a message to send.");
    }
    recent.push(now);
    this.chatRate.set(rateKey, recent);

    // Spectator messages are strictly isolated to the spectator channel
    const channel: "room" | "spectator" = params.isSpectator
      ? "spectator"
      : params.requestedChannel;

    const event: ChatMessageEvent = {
      messageId: randomUUID(),
      roomId: params.roomId,
      channel,
      senderId: params.senderId,
      senderUsername: params.senderUsername,
      text: sanitized,
      sentAt: now,
    };
    const log = this.chatLogs.get(params.roomId) ?? [];
    log.push(event);
    if (log.length > 50) log.shift();
    this.chatLogs.set(params.roomId, log);
    return event;
  }

  getVisibleChatHistory(
    roomId: string,
    viewerIsSpectator: boolean,
    blockedSet?: Set<string>,
  ): ChatMessageEvent[] {
    const log = this.chatLogs.get(roomId) ?? [];
    return log
      .filter((m) => {
        if (m.channel === "spectator" && !viewerIsSpectator) return false;
        if (blockedSet?.has(m.senderId)) return false;
        return true;
      })
      .slice(-25);
  }

  playEmote(params: {
    roomId: string;
    senderId: string;
    senderUsername: string;
    emoteId: EmoteId;
    now?: number;
  }): EmotePlayEvent {
    const now = params.now ?? Date.now();
    const key = `${params.roomId}:${params.senderId}`;
    const last = this.emoteCooldowns.get(key) ?? 0;
    if (now - last < EMOTE_COOLDOWN_MS) {
      throw new HttpError(
        429,
        "EMOTE_COOLDOWN",
        "Wait a moment before performing another emote.",
      );
    }
    this.emoteCooldowns.set(key, now);
    const event: EmotePlayEvent = {
      roomId: params.roomId,
      senderId: params.senderId,
      senderUsername: params.senderUsername,
      emoteId: params.emoteId,
      label: EMOTE_LABELS[params.emoteId],
      sentAt: now,
    };
    const list = (this.emoteLogs.get(params.roomId) ?? []).filter(
      (e) => now - e.sentAt < 6000,
    );
    list.push(event);
    this.emoteLogs.set(params.roomId, list.slice(-15));
    return event;
  }

  getRecentEmotes(roomId: string, now = Date.now()): EmotePlayEvent[] {
    return (this.emoteLogs.get(roomId) ?? []).filter(
      (e) => now - e.sentAt < 6000,
    );
  }

  async submitModerationReport(params: {
    reporterId: string;
    targetUserId: string;
    roomId: string;
    requestId: string;
    messageId?: string;
    reason: string;
  }) {
    if (params.reporterId === params.targetUserId) {
      throw new HttpError(
        422,
        "INVALID_REPORT_TARGET",
        "You cannot report yourself.",
      );
    }
    const existing = await this.prisma.moderationReport.findUnique({
      where: {
        reporterId_requestId: {
          reporterId: params.reporterId,
          requestId: params.requestId,
        },
      },
    });
    if (existing) {
      return {
        reportId: existing.id,
        status: "recorded" as const,
        replayed: true,
      };
    }

    const roomLog = this.chatLogs.get(params.roomId) ?? [];
    const evidenceMessages = roomLog
      .filter(
        (m) =>
          m.senderId === params.targetUserId ||
          (params.messageId && m.messageId === params.messageId),
      )
      .slice(-10)
      .map((m) => ({
        messageId: m.messageId,
        channel: m.channel,
        text: m.text,
        sentAt: m.sentAt,
      }));

    const created = await this.prisma.moderationReport.create({
      data: {
        reporterId: params.reporterId,
        targetUserId: params.targetUserId,
        roomId: params.roomId,
        requestId: params.requestId,
        messageId: params.messageId ?? null,
        reason: sanitizeChatText(params.reason),
        evidence: {
          roomId: params.roomId,
          capturedAt: new Date().toISOString(),
          messages: evidenceMessages,
        },
      },
    });
    return {
      reportId: created.id,
      status: "recorded" as const,
      replayed: false,
    };
  }

  // ---- Seasonal Elo Rating, Leaderboards & Matchmaking ----

  async getOrCreateRating(
    userId: string,
    mode = "ranked",
    seasonId = CURRENT_SEASON_ID,
  ) {
    await this.ensureCatalog();
    return this.prisma.rating.upsert({
      where: {
        userId_seasonId_mode: { userId, seasonId, mode },
      },
      create: {
        userId,
        seasonId,
        mode,
        rating: INITIAL_ELO_RATING,
      },
      update: {},
    });
  }

  async applyRankedOutcome(params: {
    outcomeId: string;
    playerAId: string;
    playerBId: string;
    winnerId: string | null;
    reason: string;
    seasonId?: string;
  }): Promise<{
    applied: boolean;
    ratingA: number;
    ratingB: number;
    deltaA: number;
    deltaB: number;
  }> {
    await this.ensureCatalog();
    const seasonId = params.seasonId ?? CURRENT_SEASON_ID;
    if (params.reason === "no_contest") {
      const [rA, rB] = await Promise.all([
        this.getOrCreateRating(params.playerAId, "ranked", seasonId),
        this.getOrCreateRating(params.playerBId, "ranked", seasonId),
      ]);
      return {
        applied: false,
        ratingA: rA.rating,
        ratingB: rB.rating,
        deltaA: 0,
        deltaB: 0,
      };
    }

    const res = await this.prisma.$transaction(
      async (tx) => {
        const [firstId, secondId] = [params.playerAId, params.playerBId].sort();
        await tx.rating.upsert({
          where: {
            userId_seasonId_mode: {
              userId: firstId!,
              seasonId,
              mode: "ranked",
            },
          },
          create: {
            userId: firstId!,
            seasonId,
            mode: "ranked",
            rating: INITIAL_ELO_RATING,
          },
          update: {},
        });
        await tx.rating.upsert({
          where: {
            userId_seasonId_mode: {
              userId: secondId!,
              seasonId,
              mode: "ranked",
            },
          },
          create: {
            userId: secondId!,
            seasonId,
            mode: "ranked",
            rating: INITIAL_ELO_RATING,
          },
          update: {},
        });

        const rA = await tx.rating.findUniqueOrThrow({
          where: {
            userId_seasonId_mode: {
              userId: params.playerAId,
              seasonId,
              mode: "ranked",
            },
          },
        });
        const rB = await tx.rating.findUniqueOrThrow({
          where: {
            userId_seasonId_mode: {
              userId: params.playerBId,
              seasonId,
              mode: "ranked",
            },
          },
        });

        // Idempotency guard: replaying the same outcomeId never updates Elo twice
        if (
          rA.lastOutcomeId === params.outcomeId ||
          rB.lastOutcomeId === params.outcomeId
        ) {
          return {
            applied: false,
            ratingA: rA.rating,
            ratingB: rB.rating,
            deltaA: 0,
            deltaB: 0,
          };
        }

        const scoreA: 0 | 0.5 | 1 =
          params.winnerId === params.playerAId
            ? 1
            : params.winnerId === params.playerBId
              ? 0
              : 0.5;
        const { nextA, nextB, deltaA, deltaB } = computeEloUpdate(
          rA.rating,
          rB.rating,
          scoreA,
        );

        await tx.rating.update({
          where: { id: rA.id },
          data: {
            rating: nextA,
            wins: rA.wins + (scoreA === 1 ? 1 : 0),
            losses: rA.losses + (scoreA === 0 ? 1 : 0),
            draws: rA.draws + (scoreA === 0.5 ? 1 : 0),
            matchesPlayed: rA.matchesPlayed + 1,
            lastOutcomeId: params.outcomeId,
          },
        });
        await tx.rating.update({
          where: { id: rB.id },
          data: {
            rating: nextB,
            wins: rB.wins + (scoreA === 0 ? 1 : 0),
            losses: rB.losses + (scoreA === 1 ? 1 : 0),
            draws: rB.draws + (scoreA === 0.5 ? 1 : 0),
            matchesPlayed: rB.matchesPlayed + 1,
            lastOutcomeId: params.outcomeId,
          },
        });

        return {
          applied: true,
          ratingA: nextA,
          ratingB: nextB,
          deltaA,
          deltaB,
        };
      },
      { isolationLevel: "Serializable" },
    );

    if (res.applied) {
      if (res.ratingA >= 1012) {
        await this.grantAchievement(
          params.playerAId,
          "ranked_contender",
          params.outcomeId,
        );
      }
      if (res.ratingB >= 1012) {
        await this.grantAchievement(
          params.playerBId,
          "ranked_contender",
          params.outcomeId,
        );
      }
    }
    return res;
  }

  async getLeaderboard(params: {
    mode: "ranked" | "public" | "survival" | "tdm";
    season: string;
    cursor: number;
    limit: number;
  }) {
    await this.ensureCatalog();
    if (params.mode === "ranked" || params.mode === "tdm") {
      const rows = await this.prisma.rating.findMany({
        where: { seasonId: params.season, mode: params.mode },
        include: { user: { select: { username: true } } },
      });
      const sorted = rows
        .map((r) => ({
          userId: r.userId,
          username: r.user.username,
          rating: r.rating,
          wins: r.wins,
          losses: r.losses,
          draws: r.draws,
          matchesPlayed: r.matchesPlayed,
        }))
        .sort(
          (a, b) =>
            b.rating - a.rating ||
            b.wins - a.wins ||
            a.username.localeCompare(b.username) ||
            a.userId.localeCompare(b.userId),
        )
        .map((entry, idx) => ({ ...entry, rank: idx + 1 }));

      const entries = sorted.slice(params.cursor, params.cursor + params.limit);
      const nextCursor =
        params.cursor + params.limit < sorted.length
          ? params.cursor + params.limit
          : null;
      return {
        mode: params.mode,
        season: params.season,
        total: sorted.length,
        nextCursor,
        entries,
      };
    }

    if (params.mode === "public") {
      const rows = await this.prisma.progression.findMany({
        include: { user: { select: { username: true } } },
      });
      const sorted = rows
        .map((r) => ({
          userId: r.userId,
          username: r.user.username,
          xp: r.xp,
          level: computeLevelFromXp(r.xp),
        }))
        .sort(
          (a, b) =>
            b.xp - a.xp ||
            a.username.localeCompare(b.username) ||
            a.userId.localeCompare(b.userId),
        )
        .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
      const entries = sorted.slice(params.cursor, params.cursor + params.limit);
      const nextCursor =
        params.cursor + params.limit < sorted.length
          ? params.cursor + params.limit
          : null;
      return {
        mode: "public" as const,
        season: params.season,
        total: sorted.length,
        nextCursor,
        entries,
      };
    }

    // mode === "survival": strictly aggregate from private survival ParticipantResult rows
    const results = await this.prisma.participantResult.findMany({
      where: {
        role: { not: "SPECTATOR" },
        matchResult: {
          reason: {
            notIn: [
              "score_limit",
              "time_limit",
              "time_limit_draw",
              "simultaneous_score_draw",
            ],
          },
        },
      },
    });
    const byUser = new Map<
      string,
      {
        userId: string;
        username: string;
        survivalWins: number;
        matchesPlayed: number;
        duelWins: number;
        damageDealt: number;
      }
    >();
    for (const r of results) {
      const cur = byUser.get(r.userId) ?? {
        userId: r.userId,
        username: r.username,
        survivalWins: 0,
        matchesPlayed: 0,
        duelWins: 0,
        damageDealt: 0,
      };
      cur.matchesPlayed += 1;
      if (r.role === "WINNER") cur.survivalWins += 1;
      cur.duelWins += r.duelWins;
      cur.damageDealt += r.damageDealt;
      byUser.set(r.userId, cur);
    }
    const sorted = [...byUser.values()]
      .sort(
        (a, b) =>
          b.survivalWins - a.survivalWins ||
          b.duelWins - a.duelWins ||
          b.damageDealt - a.damageDealt ||
          a.username.localeCompare(b.username) ||
          a.userId.localeCompare(b.userId),
      )
      .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
    const entries = sorted.slice(params.cursor, params.cursor + params.limit);
    const nextCursor =
      params.cursor + params.limit < sorted.length
        ? params.cursor + params.limit
        : null;
    return {
      mode: "survival" as const,
      season: params.season,
      total: sorted.length,
      nextCursor,
      entries,
    };
  }

  private pruneExpiredTickets(now = Date.now()) {
    for (const [, ticket] of this.tickets) {
      if (ticket.status === "queued" && now >= ticket.expiresAt) {
        ticket.status = "expired";
        if (this.userTickets.get(ticket.userId) === ticket.ticketId) {
          this.userTickets.delete(ticket.userId);
        }
      }
    }
  }

  getActiveTicketForUser(userId: string, now = Date.now()): MatchmakingTicket | null {
    this.pruneExpiredTickets(now);
    const id = this.userTickets.get(userId);
    if (!id) return null;
    const t = this.tickets.get(id);
    if (!t || t.status === "cancelled" || t.status === "expired") return null;
    return t;
  }

  async createMatchmakingTicket(params: {
    userId: string;
    username: string;
    mode: "ranked_arena" | "public";
    region: "local";
    tryPairRankedDuel?: (
      ticketA: MatchmakingTicket,
      ticketB: MatchmakingTicket,
    ) => Promise<{ duelId: string; roomId: string } | null>;
  }): Promise<MatchmakingTicket> {
    const now = Date.now();
    this.pruneExpiredTickets(now);
    const existing = this.getActiveTicketForUser(params.userId, now);
    if (existing && existing.status === "queued") {
      return existing;
    }

    const ratingRow = await this.getOrCreateRating(params.userId, "ranked");
    const ticket: MatchmakingTicket = {
      ticketId: randomUUID(),
      userId: params.userId,
      username: params.username,
      mode: params.mode,
      region: params.region,
      rating: ratingRow.rating,
      status: "queued",
      createdAt: now,
      expiresAt: now + 60_000,
      roomId: null,
      duelId: null,
      opponentUsername: null,
    };
    this.tickets.set(ticket.ticketId, ticket);
    this.userTickets.set(params.userId, ticket.ticketId);

    if (params.mode === "ranked_arena" && params.tryPairRankedDuel) {
      const candidates = [...this.tickets.values()]
        .filter(
          (t) =>
            t.ticketId !== ticket.ticketId &&
            t.status === "queued" &&
            t.mode === "ranked_arena" &&
            t.region === ticket.region &&
            Math.abs(t.rating - ticket.rating) <= 400,
        )
        .sort(
          (a, b) =>
            Math.abs(a.rating - ticket.rating) -
              Math.abs(b.rating - ticket.rating) || a.createdAt - b.createdAt,
        );

      for (const candidate of candidates) {
        if (await this.isPairBlocked(ticket.userId, candidate.userId)) continue;
        const paired = await params.tryPairRankedDuel(candidate, ticket);
        if (paired) {
          candidate.status = "matched";
          candidate.duelId = paired.duelId;
          candidate.roomId = paired.roomId;
          candidate.opponentUsername = ticket.username;

          ticket.status = "matched";
          ticket.duelId = paired.duelId;
          ticket.roomId = paired.roomId;
          ticket.opponentUsername = candidate.username;
          break;
        }
      }
    }

    return ticket;
  }

  cancelMatchmakingTicket(userId: string, ticketId: string): MatchmakingTicket {
    const ticket = this.tickets.get(ticketId);
    if (!ticket || ticket.userId !== userId) {
      throw new HttpError(
        404,
        "TICKET_NOT_FOUND",
        "That matchmaking ticket was not found.",
      );
    }
    if (ticket.status === "queued") {
      ticket.status = "cancelled";
    }
    if (this.userTickets.get(userId) === ticketId) {
      this.userTickets.delete(userId);
    }
    return ticket;
  }

  releaseUserTickets(userId: string) {
    const id = this.userTickets.get(userId);
    if (!id) return;
    const t = this.tickets.get(id);
    if (t && t.status === "queued") {
      t.status = "cancelled";
    }
    this.userTickets.delete(userId);
  }
}

export { ABILITY_IDS };
