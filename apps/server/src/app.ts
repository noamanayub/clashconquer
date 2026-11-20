import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { SignJWT, jwtVerify } from "jose";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import {
  DEFAULT_APPEARANCE,
  DEFAULT_PREFERENCES,
  MANIFEST,
  appearanceSchema,
  preferencesSchema,
  registerSchema,
  loginSchema,
  appearanceUpdateSchema,
  preferencesUpdateSchema,
} from "@clash/shared";
import type { Config } from "./config.js";
import {
  digest,
  equal,
  hashPassword,
  token,
  verifyPassword,
} from "./security.js";
import { HttpError } from "./http-error.js";
import { isAllowedOrigin } from "./origin.js";
import { MultiplayerService } from "./multiplayer/service.js";
import { registerMultiplayerRoutes } from "./multiplayer/routes.js";

declare module "fastify" {
  interface FastifyRequest {
    account: { userId: string; sessionId: string } | null;
  }
}
const unauthorized = () =>
  new HttpError(
    401,
    "UNAUTHENTICATED",
    "Your session has ended. Please sign in again.",
  );

const loadAssetCatalog = createRequire(import.meta.url);

export function buildApp(config: Config) {
  const assetCatalog = loadAssetCatalog(
    resolve("apps/client/public/assets/manifest.json"),
  ) as { version: string; assets: unknown[] };
  if (assetCatalog.version !== MANIFEST.version)
    throw new Error(
      "Asset manifest version differs from shared content version. Run npm run setup.",
    );
  const app = Fastify({
    logger: config.NODE_ENV !== "test",
    bodyLimit: 16 * 1024,
    trustProxy: config.TRUST_LOOPBACK_PROXY === "1" ? "loopback" : false,
    requestTimeout: 15000,
  });
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: config.DATABASE_URL }),
  });
  const secret = new TextEncoder().encode(config.JWT_SECRET);
  const multiplayer = new MultiplayerService(prisma, config);
  const production = config.NODE_ENV === "production";
  const cookieOptions = {
    httpOnly: true,
    secure: production,
    sameSite: "strict" as const,
    path: "/api/v1",
  };
  const dummyHash = hashPassword("This password cannot be used to log in");
  app.decorateRequest("account", null);
  app.register(cookie);
  app.register(rateLimit, {
    max: config.NODE_ENV === "test" ? 10_000 : 180,
    timeWindow: "1 minute",
  });
  app.addHook("onClose", async () => {
    await multiplayer.close();
    await prisma.$disconnect();
  });
  app.addHook("onRequest", async (request, reply) => {
    reply
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "same-origin")
      .header("Cache-Control", "no-store");
    const originAllowed = isAllowedOrigin(
      request.headers.origin,
      config.APP_ORIGIN,
      production,
    );
    if (request.headers.origin && !originAllowed)
      throw new HttpError(403, "ORIGIN_DENIED", "This origin is not allowed.");
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      const csrf = request.headers["x-csrf-token"];
      const stored = request.cookies.cc_csrf;
      if (
        !request.headers.origin || !originAllowed ||
        typeof csrf !== "string" ||
        !stored ||
        !equal(csrf, stored)
      )
        throw new HttpError(
          403,
          "CSRF_INVALID",
          "Please refresh this page and try again.",
        );
    }
  });
  app.setErrorHandler((error, request, reply) => {
    const failure =
      error instanceof Error
        ? (error as Error & { statusCode?: number; code?: string })
        : (new Error("Unknown failure") as Error & {
            statusCode?: number;
            code?: string;
          });
    const status = failure.statusCode ?? 500;
    if (status >= 500)
      request.log.error({ code: failure.code }, "Request failed");
    reply.status(status).send({
      error: {
        code:
          status >= 500 ? "SERVER_ERROR" : (failure.code ?? "REQUEST_FAILED"),
        message:
          status >= 500
            ? "The server could not complete this request. Please try again."
            : failure.message,
        retryable: status >= 500,
      },
      requestId: request.id,
    });
  });
  const send = (request: FastifyRequest, reply: FastifyReply, data: unknown) =>
    reply.send({ data, requestId: request.id });
  const parse = <T>(
    schema: {
      safeParse: (
        input: unknown,
      ) =>
        | { success: true; data: T }
        | { success: false; error: { issues: { message: string }[] } };
    },
    input: unknown,
  ): T => {
    const parsed = schema.safeParse(input);
    if (!parsed.success)
      throw new HttpError(
        422,
        "VALIDATION_FAILED",
        parsed.error.issues[0]?.message ?? "Invalid request.",
      );
    return parsed.data;
  };
  const publicProfile = async (userId: string) => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, progression: true },
    });
    if (!user?.profile) throw unauthorized();
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      createdAt: user.createdAt.toISOString(),
      appearance: appearanceSchema.parse(user.profile.appearance),
      preferences: preferencesSchema.parse(user.profile.preferences),
      appearanceRevision: user.profile.appearanceRevision,
      preferencesRevision: user.profile.preferencesRevision,
      progression: user.progression
        ? {
            xp: user.progression.xp,
            level: user.progression.level,
            skillPoints: user.progression.skillPoints,
            revision: user.progression.revision,
          }
        : { xp: 0, level: 1, skillPoints: 0, revision: 0 },
    };
  };
  const authenticate = async (request: FastifyRequest) => {
    try {
      const access = request.cookies.cc_access;
      if (!access) throw unauthorized();
      const { payload } = await jwtVerify(access, secret, {
        issuer: "clash-and-conquer",
        audience: "clash-client",
        algorithms: ["HS256"],
      });
      if (!payload.sub || typeof payload.sid !== "string") throw unauthorized();
      const session = await prisma.authSession.findUnique({
        where: { id: payload.sid },
      });
      if (
        !session ||
        session.userId !== payload.sub ||
        session.revokedAt ||
        session.expiresAt <= new Date()
      )
        throw unauthorized();
      if (
        !["GET", "HEAD"].includes(request.method) &&
        !equal(
          digest(String(request.headers["x-csrf-token"])),
          session.csrfHash,
        )
      )
        throw new HttpError(
          403,
          "CSRF_INVALID",
          "Your session changed. Refresh and try again.",
        );
      request.account = { userId: payload.sub, sessionId: session.id };
      multiplayer.touch(payload.sub);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw unauthorized();
    }
  };
  const writeAccess = async (
    reply: FastifyReply,
    userId: string,
    sessionId: string,
  ) => {
    const jwt = await new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("clash-and-conquer")
      .setAudience("clash-client")
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(secret);
    reply.setCookie("cc_access", jwt, { ...cookieOptions, maxAge: 15 * 60 });
  };
  const createSession = async (reply: FastifyReply, userId: string) => {
    const refresh = token();
    const csrf = token();
    const session = await prisma.$transaction(async (tx) => {
      await tx.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return tx.authSession.create({
        data: {
          userId,
          refreshHash: digest(refresh),
          csrfHash: digest(csrf),
          expiresAt: new Date(Date.now() + 7 * 86400000),
        },
      });
    });
    await writeAccess(reply, userId, session.id);
    await multiplayer.revokeUser(userId);
    reply.setCookie("cc_refresh", refresh, {
      ...cookieOptions,
      maxAge: 7 * 86400,
    });
    reply.setCookie("cc_csrf", csrf, { ...cookieOptions, maxAge: 7 * 86400 });
    return csrf;
  };

  app.get("/api/v1/health", async (request, reply) => {
    await prisma.$queryRaw`SELECT 1`;
    return send(request, reply, { status: "ok", phase: 5 });
  });
  app.get("/api/v1/content/manifest", async (request, reply) =>
    send(request, reply, { ...MANIFEST, assets: assetCatalog.assets }),
  );
  app.get("/api/v1/auth/csrf", async (request, reply) => {
    const csrf = request.cookies.cc_csrf ?? token();
    reply.setCookie("cc_csrf", csrf, { ...cookieOptions, maxAge: 7 * 86400 });
    return send(request, reply, { csrf });
  });
  app.post(
    "/api/v1/auth/register",
    {
      config: {
        rateLimit: {
          max: config.NODE_ENV === "test" ? 10_000 : 8,
          timeWindow: "15 minutes",
        },
      },
    },
    async (request, reply) => {
      const body = parse(registerSchema, request.body);
      const passwordHash = await hashPassword(body.password);
      try {
        const user = await prisma.user.create({
          data: {
            email: body.email,
            username: body.username,
            passwordHash,
            profile: {
              create: {
                appearance: DEFAULT_APPEARANCE,
                preferences: DEFAULT_PREFERENCES,
              },
            },
          },
        });
        const csrf = await createSession(reply, user.id);
        return send(request, reply.status(201), {
          profile: await publicProfile(user.id),
          csrf,
        });
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "P2002"
        )
          throw new HttpError(
            409,
            "ACCOUNT_UNAVAILABLE",
            "That email or adventurer name is unavailable.",
          );
        throw error;
      }
    },
  );
  app.post(
    "/api/v1/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const body = parse(loginSchema, request.body);
      const user = await prisma.user.findUnique({
        where: { email: body.email },
      });
      const valid = await verifyPassword(
        body.password,
        user?.passwordHash ?? (await dummyHash),
      );
      if (!user || !valid)
        throw new HttpError(
          401,
          "INVALID_CREDENTIALS",
          "Email or password is incorrect.",
        );
      const csrf = await createSession(reply, user.id);
      return send(request, reply, {
        profile: await publicProfile(user.id),
        csrf,
      });
    },
  );
  app.post("/api/v1/auth/refresh", async (request, reply) => {
    const refresh = request.cookies.cc_refresh;
    if (!refresh) throw unauthorized();
    const session = await prisma.authSession.findUnique({
      where: { refreshHash: digest(refresh) },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date())
      throw unauthorized();
    if (
      !equal(digest(String(request.headers["x-csrf-token"])), session.csrfHash)
    )
      throw new HttpError(
        403,
        "CSRF_INVALID",
        "Refresh the page to restore your session.",
      );
    const next = token();
    const changed = await prisma.authSession.updateMany({
      where: { id: session.id, refreshHash: digest(refresh), revokedAt: null },
      data: { refreshHash: digest(next) },
    });
    if (changed.count !== 1) throw unauthorized();
    await writeAccess(reply, session.userId, session.id);
    reply.setCookie("cc_refresh", next, {
      ...cookieOptions,
      maxAge: Math.max(
        0,
        Math.floor((session.expiresAt.getTime() - Date.now()) / 1000),
      ),
    });
    return send(request, reply, {
      profile: await publicProfile(session.userId),
    });
  });
  app.post(
    "/api/v1/auth/logout",
    { preHandler: authenticate },
    async (request, reply) => {
      await multiplayer.revokeSession(request.account!.sessionId);
      await prisma.authSession.update({
        where: { id: request.account!.sessionId },
        data: { revokedAt: new Date() },
      });
      for (const name of ["cc_access", "cc_refresh", "cc_csrf"])
        reply.clearCookie(name, cookieOptions);
      return send(request, reply, { signedOut: true });
    },
  );
  app.get("/api/v1/me", { preHandler: authenticate }, async (request, reply) =>
    send(request, reply, await publicProfile(request.account!.userId)),
  );
  app.patch(
    "/api/v1/me/appearance",
    { preHandler: authenticate },
    async (request, reply) => {
      const body = parse(appearanceUpdateSchema, request.body);
      const update = await prisma.profile.updateMany({
        where: {
          userId: request.account!.userId,
          appearanceRevision: body.expectedRevision,
        },
        data: {
          appearance: body.appearance,
          appearanceRevision: { increment: 1 },
        },
      });
      if (update.count !== 1)
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Your character was updated elsewhere. Reload and try again.",
        );
      const lease = multiplayer.leases.get(request.account!.userId);
      if (lease) {
        lease.appearance = body.appearance;
        multiplayer.rooms.get(lease.roomId)?.sendSnapshots();
      }
      return send(request, reply, await publicProfile(request.account!.userId));
    },
  );
  app.patch(
    "/api/v1/me/preferences",
    { preHandler: authenticate },
    async (request, reply) => {
      const body = parse(preferencesUpdateSchema, request.body);
      const update = await prisma.profile.updateMany({
        where: {
          userId: request.account!.userId,
          preferencesRevision: body.expectedRevision,
        },
        data: {
          preferences: body.preferences,
          preferencesRevision: { increment: 1 },
        },
      });
      if (update.count !== 1)
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Settings were updated elsewhere. Reload and try again.",
        );
      return send(request, reply, await publicProfile(request.account!.userId));
    },
  );
  registerMultiplayerRoutes(app, {
    service: multiplayer,
    prisma,
    authenticate,
  });
  return { app, prisma, multiplayer };
}
