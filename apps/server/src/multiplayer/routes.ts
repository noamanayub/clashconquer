import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { CONTENT_VERSION } from "@clash/shared";
import {
  admitSchema,
  friendRequestSchema,
  friendRespondSchema,
  roomConfigSchema,
  roomJoinSchema,
} from "@clash/shared/multiplayer";
import type { MultiplayerService } from "./service.js";
import type { LobbyRoom } from "./rooms.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../http-error.js";

interface Dependencies {
  service: MultiplayerService;
  prisma: PrismaClient;
  authenticate: (request: FastifyRequest) => Promise<void>;
}
export function registerMultiplayerRoutes(
  app: FastifyInstance,
  { service, prisma, authenticate }: Dependencies,
) {
  const options = { preHandler: authenticate };
  const send = (req: FastifyRequest, reply: FastifyReply, data: unknown) =>
    reply.send({ data, requestId: req.id });
  const parse = <T>(
    schema: { parse: (value: unknown) => T },
    value: unknown,
  ): T => {
    try {
      return schema.parse(value);
    } catch {
      throw new HttpError(
        422,
        "INVALID_REQUEST",
        "Check the submitted values and try again.",
      );
    }
  };
  const user = (req: FastifyRequest) => req.account!.userId;
  const pair = (a: string, b: string) => [a, b].sort().join(":");
  const inventoryQuerySchema = z
    .object({
      scope: z.enum(["PUBLIC", "MATCH"]).default("PUBLIC"),
      scopeId: z.string().trim().min(1).max(64).default("public"),
      userId: z.uuid().optional(),
    })
    .strict();
  app.get("/api/v1/me/inventory", options, async (req, reply) => {
    const query = parse(inventoryQuerySchema, req.query ?? {});
    const id = user(req);
    if (query.userId && query.userId !== id)
      throw new HttpError(
        403,
        "FORBIDDEN_INVENTORY",
        "You cannot view another adventurer's inventory.",
      );
    if (query.scope === "MATCH") {
      const current = service.current(id);
      const room = current
        ? (service.rooms.get(current.roomId) as LobbyRoom | undefined)
        : undefined;
      const activeMatchId = room?.survival?.matchId;
      if (
        !current ||
        (current.roomId !== query.scopeId && activeMatchId !== query.scopeId) ||
        query.scopeId === "public"
      )
        throw new HttpError(
          403,
          "SCOPE_FORBIDDEN",
          "Private match inventory requires active membership in that match.",
        );
    } else if (query.scopeId !== "public") {
      throw new HttpError(
        403,
        "SCOPE_MISMATCH",
        "Public inventory cannot be accessed through a private match scope.",
      );
    }
    return send(
      req,
      reply,
      await service.inventory.getOrCreateSnapshot(
        id,
        query.scope,
        query.scopeId,
      ),
    );
  });
  app.get("/api/v1/sessions/current", options, async (req, reply) =>
    send(req, reply, service.current(user(req))),
  );
  app.get<{ Params: { id: string } }>(
    "/api/v1/matches/:id/results",
    options,
    async (req, reply) => {
      const matchId = parse(z.uuid(), req.params.id);
      const result = await prisma.matchResult.findUnique({
        where: { matchId },
        include: {
          participants: {
            orderBy: [{ placement: "asc" }, { username: "asc" }],
          },
        },
      });
      if (!result)
        throw new HttpError(
          404,
          "MATCH_NOT_FOUND",
          "That survival match result was not found.",
        );
      return send(req, reply, {
        matchId: result.matchId,
        roomId: result.roomId,
        status: result.status,
        winnerId: result.winnerId,
        winnerUsername: result.winnerUsername,
        reason: result.reason,
        durationSeconds: result.durationSeconds,
        seedCommitment: result.seedCommitment,
        seedReveal: result.seedReveal,
        createdAt: result.createdAt.toISOString(),
        standings: result.participants.map((p) => ({
          userId: p.userId,
          username: p.username,
          placement: p.placement,
          role: p.role,
          duelWins: p.duelWins,
          damageDealt: p.damageDealt,
          eliminationReason: p.eliminationReason,
          sourceOutcomeIds: Array.isArray(p.sourceOutcomeIds)
            ? p.sourceOutcomeIds
            : [],
        })),
      });
    },
  );
  app.get("/api/v1/me/history", options, async (req, reply) => {
    const id = user(req);
    const [matches, duels] = await Promise.all([
      prisma.participantResult.findMany({
        where: { userId: id },
        include: { matchResult: true },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.duelOutcome.findMany({
        where: { OR: [{ playerAId: id }, { playerBId: id }] },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);
    const survivalPlayed = matches.filter((m) => m.role !== "SPECTATOR").length;
    const survivalWins = matches.filter((m) => m.role === "WINNER").length;
    const duelWins = duels.filter((d) => d.winnerId === id).length;
    const totalDamageDealt = matches.reduce((sum, m) => sum + m.damageDealt, 0);
    return send(req, reply, {
      summary: {
        survivalPlayed,
        survivalWins,
        duelWins,
        totalDamageDealt,
      },
      matches: matches.map((m) => ({
        matchId: m.matchId,
        roomId: m.matchResult.roomId,
        status: m.matchResult.status,
        reason: m.matchResult.reason,
        placement: m.placement,
        role: m.role,
        duelWins: m.duelWins,
        damageDealt: m.damageDealt,
        eliminationReason: m.eliminationReason,
        winnerUsername: m.matchResult.winnerUsername,
        durationSeconds: m.matchResult.durationSeconds,
        createdAt: m.createdAt.toISOString(),
      })),
      duels: duels.map((d) => ({
        outcomeId: d.outcomeId,
        duelId: d.duelId,
        mode: d.mode,
        won: d.winnerId === id,
        winnerId: d.winnerId,
        loserId: d.loserId,
        reason: d.reason,
        roundSeconds: d.roundSeconds,
        createdAt: d.createdAt.toISOString(),
      })),
    });
  });
  app.post(
    "/api/v1/sessions/admit",
    {
      ...options,
      config: {
        rateLimit: {
          max: service.config.NODE_ENV === "test" ? 10_000 : 15,
          timeWindow: "1 minute",
        },
      },
    },
    async (req, reply) => {
      const body = parse(admitSchema, req.body);
      if (body.contentVersion !== CONTENT_VERSION)
        throw new HttpError(
          409,
          "CONTENT_MISMATCH",
          "Reload the page to update game content.",
        );
      return send(
        req,
        reply,
        await service.admit(
          user(req),
          req.account!.sessionId,
          body.mode,
          body.roomId,
        ),
      );
    },
  );
  app.post("/api/v1/sessions/leave", options, async (req, reply) => {
    await service.leave(user(req));
    return send(req, reply, { left: true });
  });
  app.get("/api/v1/rooms", options, async (req, reply) =>
    send(req, reply, {
      rooms: service.list(user(req)),
      regions: [{ id: "local", name: "Local realm" }],
    }),
  );
  app.post(
    "/api/v1/rooms",
    { ...options, config: { rateLimit: { max: 6, timeWindow: "1 minute" } } },
    async (req, reply) =>
      send(
        req,
        reply.status(201),
        await service.createLobby(
          user(req),
          req.account!.sessionId,
          parse(roomConfigSchema, req.body),
        ),
      ),
  );
  app.post(
    "/api/v1/rooms/join",
    { ...options, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) =>
      send(
        req,
        reply,
        await service.joinCode(
          user(req),
          req.account!.sessionId,
          parse(roomJoinSchema, req.body).code,
        ),
      ),
  );
  app.get("/api/v1/friends", options, async (req, reply) => {
    const id = user(req);
    service.touch(id);
    const [friends, incoming, outgoing] = await Promise.all([
      prisma.friendship.findMany({
        where: { OR: [{ userAId: id }, { userBId: id }] },
        include: {
          userA: { select: { id: true, username: true } },
          userB: { select: { id: true, username: true } },
        },
        take: 200,
      }),
      prisma.friendRequest.findMany({
        where: { recipientId: id },
        include: { requester: { select: { username: true } } },
        orderBy: { createdAt: "asc" },
        take: 100,
      }),
      prisma.friendRequest.findMany({
        where: { requesterId: id },
        include: { recipient: { select: { username: true } } },
        orderBy: { createdAt: "asc" },
        take: 100,
      }),
    ]);
    return send(req, reply, {
      friends: friends
        .map((f) => {
          const other = f.userAId === id ? f.userB : f.userA;
          return { ...other, online: service.online(other.id) };
        })
        .sort(
          (a, b) =>
            Number(b.online) - Number(a.online) ||
            a.username.localeCompare(b.username),
        ),
      incoming: incoming.map((r) => ({
        id: r.id,
        username: r.requester.username,
      })),
      outgoing: outgoing.map((r) => ({
        id: r.id,
        username: r.recipient.username,
      })),
    });
  });
  app.get(
    "/api/v1/players",
    { ...options, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const query = parse(friendRequestSchema, req.query);
      const target = await prisma.user.findUnique({
        where: { username: query.username },
        select: { id: true, username: true },
      });
      return send(req, reply, {
        players: target && target.id !== user(req) ? [target] : [],
      });
    },
  );
  async function transaction<T>(
    run: (
      tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0],
    ) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++)
      try {
        return await prisma.$transaction(run, {
          isolationLevel: "Serializable",
        });
      } catch (error) {
        const retry =
          error &&
          typeof error === "object" &&
          "code" in error &&
          ["P2034", "P2002"].includes(String(error.code));
        if (!retry || attempt === 2) throw error;
      }
    throw new HttpError(
      409,
      "FRIEND_CONFLICT",
      "Please try that friendship action again.",
    );
  }
  app.post(
    "/api/v1/friends/requests",
    { ...options, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const body = parse(friendRequestSchema, req.body),
        id = user(req);
      const target = await prisma.user.findUnique({
        where: { username: body.username },
        select: { id: true },
      });
      if (!target || target.id === id)
        throw new HttpError(
          422,
          "INVALID_PLAYER",
          "Choose another existing adventurer.",
        );
      const pairKey = pair(id, target.id);
      const result = await transaction(async (tx) => {
        if (await tx.friendship.findUnique({ where: { pairKey } }))
          return { status: "friends" };
        const pending = await tx.friendRequest.findUnique({
          where: { pairKey },
        });
        if (pending?.requesterId === id) return { status: "pending" };
        if (pending) {
          const [userAId, userBId] = [id, target.id].sort();
          await tx.friendship.create({ data: { pairKey, userAId, userBId } });
          await tx.friendRequest.delete({ where: { id: pending.id } });
          return { status: "friends" };
        }
        await tx.friendRequest.create({
          data: { pairKey, requesterId: id, recipientId: target.id },
        });
        return { status: "pending" };
      });
      return send(req, reply, result);
    },
  );
  app.post<{ Params: { id: string } }>(
    "/api/v1/friends/requests/:id/respond",
    options,
    async (req, reply) => {
      const requestId = parse(z.uuid(), req.params.id),
        body = parse(friendRespondSchema, req.body),
        id = user(req);
      await transaction(async (tx) => {
        const pending = await tx.friendRequest.findUnique({
          where: { id: requestId },
        });
        if (!pending || pending.recipientId !== id)
          throw new HttpError(
            404,
            "REQUEST_NOT_FOUND",
            "That friend request is no longer available.",
          );
        if (body.accept) {
          const [userAId, userBId] = [
            pending.requesterId,
            pending.recipientId,
          ].sort();
          await tx.friendship.upsert({
            where: { pairKey: pending.pairKey },
            create: { pairKey: pending.pairKey, userAId, userBId },
            update: {},
          });
        }
        await tx.friendRequest.delete({ where: { id: requestId } });
      });
      return send(req, reply, { accepted: body.accept });
    },
  );
  app.delete<{ Params: { userId: string } }>(
    "/api/v1/friends/:userId",
    options,
    async (req, reply) => {
      const target = parse(z.uuid(), req.params.userId);
      await prisma.friendship.deleteMany({
        where: { pairKey: pair(user(req), target) },
      });
      return send(req, reply, { removed: true });
    },
  );
}
