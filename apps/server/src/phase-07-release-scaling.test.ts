import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, type Room, type SeatReservation } from "@colyseus/sdk";
import {
  CONTENT_VERSION,
  DEFAULT_APPEARANCE,
  DEFAULT_PREFERENCES,
  NEUTRAL_ARENA_INPUT,
  PROTOCOL_VERSION,
} from "@clash/shared";
import { NEUTRAL_INPUT } from "@clash/shared/motion";
import type {
  ArenaResultEvent,
  ArenaSnapshot,
  CommandAck,
  CommandError,
  DuelPrepareEvent,
  LobbySnapshot,
  LocationChangedEvent,
  MatchResultEvent,
  RoomSnapshot,
  WorldSnapshot,
} from "@clash/shared/multiplayer";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { LobbyRoom, PublicWorldRoom } from "./multiplayer/rooms.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(
  predicate: () => boolean,
  timeout = 8000,
  label = "condition",
) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) {
      throw new Error(`Timed out waiting for ${label}`);
    }
    await sleep(20);
  }
}

test(
  "phase 7 release and scaling: 10->25->50->100 capacity ladder with simultaneous arenas, security/exploit audit, staging HTTPS/cookie/origin guards, host drain, DB outage recovery, and backup/restore ledger reconciliation",
  { timeout: 180000 },
  async () => {
    // ---- 1. Production HTTPS APP_ORIGIN enforcement check ----
    assert.throws(
      () =>
        readConfig({
          ...process.env,
          NODE_ENV: "production",
          DATABASE_URL:
            process.env.DATABASE_URL ??
            "postgresql://postgres:postgres@127.0.0.1:55435/clash_and_conquer?schema=public",
          APP_ORIGIN: "http://clash.example.com",
          JWT_SECRET: "production-secret-at-least-32-chars-long!!",
        }),
      /HTTPS/,
      "production config must reject non-HTTPS APP_ORIGIN",
    );

    const config = readConfig({
      ...process.env,
      NODE_ENV: "test",
      GAME_PORT: "3127",
      REALM_MAX_SESSIONS: "100",
      PUBLIC_SHARD_CAPACITY: "25",
    });
    const { app, prisma, multiplayer } = buildApp(config);
    const ids: string[] = [];
    const orphanMatchIds: string[] = [];
    const orphanDuelIds: string[] = [];
    const orphanEventIds: string[] = [];
    const sockets: Room<unknown, unknown>[] = [];
    const clients = new Client(`ws://127.0.0.1:${config.GAME_PORT}`, {
      headers: { Origin: config.APP_ORIGIN },
    });

    type Account = {
      id: string;
      username: string;
      cookies: Record<string, string>;
      csrf: string;
    };

    async function request(
      account: Account,
      path: string,
      method: "GET" | "POST" | "PATCH" | "DELETE" = "GET",
      payload?: unknown,
    ) {
      return app.inject({
        url: `/api/v1${path}`,
        method,
        cookies: account.cookies,
        headers: { origin: config.APP_ORIGIN, "x-csrf-token": account.csrf },
        ...(payload ? { payload } : {}),
      });
    }

    async function attach(reservation: SeatReservation) {
      const room = await clients.consumeSeatReservation<unknown>(reservation);
      room.reconnection.enabled = false;
      sockets.push(room);
      let latestLobby: LobbySnapshot | null = null;
      let latestWorld: WorldSnapshot | null = null;
      let latestArena: ArenaSnapshot | null = null;
      let currentRevision = "";
      const errors: CommandError[] = [];
      const acks: CommandAck[] = [];
      const prepares: DuelPrepareEvent[] = [];
      const locations: LocationChangedEvent[] = [];
      const arenaResults: ArenaResultEvent[] = [];
      const matchResults: MatchResultEvent[] = [];

      room.onMessage("snapshot", (s: RoomSnapshot) => {
        currentRevision = s.locationRevision;
        if (s.kind === "lobby") latestLobby = s;
        else if (s.kind === "world") latestWorld = s;
        else if (s.kind === "arena") latestArena = s;
      });
      room.onMessage("command.error", (e: CommandError) => errors.push(e));
      room.onMessage("command.ack", (a: CommandAck) => acks.push(a));
      room.onMessage("duel.prepare", (p: DuelPrepareEvent) => prepares.push(p));
      room.onMessage("location.changed", (l: LocationChangedEvent) => {
        currentRevision = l.locationRevision;
        locations.push(l);
      });
      room.onMessage("arena.result", (r: ArenaResultEvent) =>
        arenaResults.push(r),
      );
      room.onMessage("match.result", (r: MatchResultEvent) =>
        matchResults.push(r),
      );

      await until(
        () => Boolean(latestLobby || latestWorld || latestArena),
        8000,
        "initial snapshot",
      );
      return {
        room,
        lobby: () => latestLobby!,
        world: () => latestWorld!,
        arena: () => latestArena!,
        rev: () =>
          currentRevision ||
          latestWorld?.locationRevision ||
          latestLobby?.locationRevision ||
          "",
        errors,
        acks,
        prepares,
        locations,
        arenaResults,
        matchResults,
      };
    }

    async function createUser(prefix: string): Promise<Account> {
      const tag = randomUUID().slice(0, 6);
      const csrfRes = await app.inject({ url: "/api/v1/auth/csrf" });
      assert.equal(csrfRes.headers["x-content-type-options"], "nosniff");
      assert.equal(csrfRes.headers["cache-control"], "no-store");
      const cookies: Record<string, string> = {};
      for (const c of csrfRes.cookies) {
        assert.equal(c.httpOnly, true);
        assert.equal(c.sameSite, "Strict");
        cookies[c.name] = c.value;
      }
      const csrf = csrfRes.json().data.csrf;
      const username = `${prefix}_${tag}`;
      const regRes = await app.inject({
        url: "/api/v1/auth/register",
        method: "POST",
        cookies,
        headers: { origin: config.APP_ORIGIN, "x-csrf-token": csrf },
        payload: {
          email: `${username}@example.test`,
          password: "A-long-test-password-1",
          username,
        },
      });
      assert.equal(regRes.statusCode, 201, regRes.body);
      for (const c of regRes.cookies) cookies[c.name] = c.value;
      const body = regRes.json().data;
      ids.push(body.profile.id);
      return {
        id: body.profile.id,
        username,
        cookies,
        csrf: body.csrf,
      };
    }

    await app.ready();
    await multiplayer.start();

    try {
      const [userA, userB, userC] = await Promise.all([
        createUser("p7a"),
        createUser("p7b"),
        createUser("p7c"),
      ]);

      // ---- 2. Origin allowlist, CSRF guard, and accessibility preferences ----
      const forgedOrigin = await app.inject({
        url: "/api/v1/sessions/admit",
        method: "POST",
        cookies: userA.cookies,
        headers: {
          origin: "https://evil.example.test",
          "x-csrf-token": userA.csrf,
        },
        payload: { mode: "public", contentVersion: CONTENT_VERSION },
      });
      assert.equal(forgedOrigin.statusCode, 403);
      assert.equal(forgedOrigin.json().error.code, "ORIGIN_DENIED");

      const meInitial = await request(userA, "/me", "GET");
      assert.equal(meInitial.statusCode, 200);
      const initialPrefRev = meInitial.json().data
        .preferencesRevision as number;

      const conflictPrefs = await request(userA, "/me/preferences", "PATCH", {
        expectedRevision: initialPrefRev,
        preferences: {
          ...DEFAULT_PREFERENCES,
          reducedMotion: true,
          bindings: {
            ...DEFAULT_PREFERENCES.bindings,
            forward: "KeyW",
            backward: "KeyW",
          },
        },
      });
      assert.equal(conflictPrefs.statusCode, 422);

      const validPrefs = await request(userA, "/me/preferences", "PATCH", {
        expectedRevision: initialPrefRev,
        preferences: {
          ...DEFAULT_PREFERENCES,
          reducedMotion: true,
        },
      });
      assert.equal(validPrefs.statusCode, 200, validPrefs.body);
      assert.equal(validPrefs.json().data.preferences.reducedMotion, true);

      const stalePrefs = await request(userA, "/me/preferences", "PATCH", {
        expectedRevision: initialPrefRev,
        preferences: {
          ...DEFAULT_PREFERENCES,
          reducedMotion: false,
        },
      });
      assert.equal(stalePrefs.statusCode, 409);
      assert.equal(stalePrefs.json().error.code, "STALE_REVISION");

      // ---- 3. Security & exploit audit: tampered schema, stale locationRevision, forged actions, and idempotent replay ----
      const admitA = await request(userA, "/sessions/admit", "POST", {
        mode: "public",
        contentVersion: CONTENT_VERSION,
      });
      assert.equal(admitA.statusCode, 200, admitA.body);
      const worldA = await attach(admitA.json().data.reservation);

      // Tampered payload missing required schema field must be rejected with INVALID_INPUT
      worldA.room.send("world.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: worldA.rev(),
        inputSeq: 1,
      });
      await until(
        () => worldA.errors.some((e) => e.code === "INVALID_INPUT"),
        4000,
        "tampered input schema rejected",
      );

      // Stale locationRevision must be rejected with STALE_LOCATION
      const staleReqId = randomUUID();
      worldA.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: staleReqId,
        locationRevision: randomUUID(),
        entityId: "node-1",
        expectedInventoryRevision: worldA.world().inventory.revision,
      });
      await until(
        () =>
          worldA.errors.some(
            (e) => e.requestId === staleReqId && e.code === "STALE_LOCATION",
          ),
        4000,
        "stale location revision rejected",
      );

      // Forged equipment item not owned by player must be rejected
      const forgedEquipReqId = randomUUID();
      worldA.room.send("equipment.set", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: forgedEquipReqId,
        locationRevision: worldA.rev(),
        equipmentSlot: "weapon",
        itemInstanceId: randomUUID(),
        expectedRevision: worldA.world().inventory.revision,
      });
      await until(
        () => worldA.errors.some((e) => e.requestId === forgedEquipReqId),
        4000,
        "forged equipment item rejected",
      );

      // Idempotent operation replay on resource gather
      const publicRoom = multiplayer.rooms.get(
        admitA.json().data.roomId,
      ) as PublicWorldRoom;
      assert.ok(publicRoom);
      const node = [...publicRoom.nodes.values()].find((n) => n.available)!;
      assert.ok(node);
      publicRoom.physics.teleport(userA.id, {
        x: node.def.x,
        y: node.def.y,
        z: node.def.z,
      });

      const replayReqId = randomUUID();
      const initialInvRev = worldA.world().inventory.revision;
      worldA.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: replayReqId,
        locationRevision: worldA.rev(),
        entityId: node.def.id,
        expectedInventoryRevision: initialInvRev,
      });
      await until(
        () => worldA.acks.some((a) => a.requestId === replayReqId),
        4000,
        "first gather ack",
      );
      const opsAfterFirst = await prisma.inventoryOperation.count({
        where: { userId: userA.id, requestId: replayReqId },
      });
      assert.equal(opsAfterFirst, 1);

      // Replay exact same requestId
      const acksBeforeReplay = worldA.acks.length;
      worldA.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: replayReqId,
        locationRevision: worldA.rev(),
        entityId: node.def.id,
        expectedInventoryRevision: initialInvRev,
      });
      await until(
        () => worldA.acks.length > acksBeforeReplay,
        4000,
        "replayed gather ack",
      );
      const opsAfterReplay = await prisma.inventoryOperation.count({
        where: { userId: userA.id, requestId: replayReqId },
      });
      assert.equal(
        opsAfterReplay,
        1,
        "replayed requestId must not duplicate inventory operations",
      );

      // ---- 4. Database outage recovery during duel outcome settlement ----
      const admitB = await request(userB, "/sessions/admit", "POST", {
        mode: "public",
        contentVersion: CONTENT_VERSION,
      });
      assert.equal(admitB.statusCode, 200, admitB.body);
      const worldB = await attach(admitB.json().data.reservation);

      publicRoom.physics.teleport(userA.id, { x: 0, y: 1.1, z: 0 });
      publicRoom.physics.teleport(userB.id, { x: 1.5, y: 1.1, z: 0 });

      worldA.room.send("duel.challenge", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: worldA.rev(),
        targetUserId: userB.id,
      });
      await until(
        () =>
          Boolean(
            worldB.world()?.activeChallenge?.challengerId === userA.id,
          ),
        4000,
        "challenge broadcast",
      );
      const challengeId = worldB.world()!.activeChallenge!.challengeId;

      worldB.room.send("duel.respond", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: worldB.rev(),
        challengeId,
        accept: true,
      });
      await until(
        () => worldA.prepares.length > 0 && worldB.prepares.length > 0,
        5000,
        "duel prepare",
      );

      const duelId = worldA.prepares[0]!.duelId;
      worldA.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: worldA.rev(),
        duelId,
        contentVersion: CONTENT_VERSION,
      });
      worldB.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: worldB.rev(),
        duelId,
        contentVersion: CONTENT_VERSION,
      });
      await until(
        () => publicRoom.duels.duels.get(duelId)?.state === "ARENA",
        5000,
        "arena active",
      );

      const activeDuel = publicRoom.duels.duels.get(duelId)!;
      assert.ok(activeDuel);

      // Simulate transient database outage on duel settlement
      publicRoom.duels.simulateOutcomeDbFailure = true;
      activeDuel.sim.fighters[1].hp = 0;
      activeDuel.sim.status = "finished";
      activeDuel.sim.winnerId = userA.id;
      activeDuel.sim.loserId = userB.id;
      activeDuel.sim.reason = "ko";
      await publicRoom.duels.finalizeDuel(activeDuel);

      assert.equal(
        activeDuel.state,
        "RESULT_PENDING",
        "failed DB commit keeps duel in RESULT_PENDING for retry",
      );
      const metricsDuringOutage = await request(userA, "/ops/metrics", "GET");
      assert.equal(metricsDuringOutage.statusCode, 200);
      assert.ok(metricsDuringOutage.json().data.pendingOutcomesCount >= 1);

      // Restore DB availability and reconcile pending outcome
      publicRoom.duels.simulateOutcomeDbFailure = false;
      await publicRoom.duels.reconcilePending();
      assert.equal(
        publicRoom.duels.duels.has(duelId),
        false,
        "pending outcome reconciled after DB recovery",
      );
      await until(
        () => worldA.arenaResults.length > 0 && worldB.arenaResults.length > 0,
        5000,
        "arena result after recovery",
      );

      await request(userA, "/sessions/leave", "POST");
      await request(userB, "/sessions/leave", "POST");

      // ---- 5. Spectator read-only enforcement, private backpack isolation, and 3-second delayed view ----
      const createRoomRes = await request(userA, "/rooms", "POST", {
        name: "Phase 7 Audit Room",
        capacity: 4,
        encounter: "accepted",
        zoneEnabled: true,
      });
      assert.equal(createRoomRes.statusCode, 201, createRoomRes.body);
      const lobbyRoomId = createRoomRes.json().data.roomId as string;
      const privA = await attach(createRoomRes.json().data.reservation);
      const inviteCode = privA.lobby().inviteCode;

      const joinB = await request(userB, "/rooms/join", "POST", {
        code: inviteCode,
      });
      const privB = await attach(joinB.json().data.reservation);
      const joinC = await request(userC, "/rooms/join", "POST", {
        code: inviteCode,
      });
      const privC = await attach(joinC.json().data.reservation);

      const lobbyRoom = multiplayer.rooms.get(lobbyRoomId) as LobbyRoom;
      assert.ok(lobbyRoom?.survival);
      lobbyRoom.survival.countdownDurationMs = 50;

      for (const client of [privA, privB, privC]) {
        client.room.send("lobby.ready", {
          requestId: randomUUID(),
          locationRevision: client.rev(),
          ready: true,
        });
      }
      await until(
        () => privA.lobby()?.startAvailable === true,
        5000,
        "all 3 lobby members ready",
      );
      privA.room.send("lobby.start", {
        requestId: randomUUID(),
        locationRevision: privA.rev(),
      });
      await until(
        () =>
          privA.world()?.survival?.status === "ACTIVE" &&
          privB.world()?.survival?.status === "ACTIVE" &&
          privC.world()?.survival?.status === "ACTIVE",
        6000,
        "private survival started",
      );

      // Eliminate userC into spectator mode while A and B keep match alive
      await lobbyRoom.survival.eliminateInBatch([
        {
          userId: userC.id,
          reason: "duel_defeat",
          eliminatedById: userA.id,
        },
      ]);
      await until(
        () =>
          lobbyRoom.survival.participants.get(userC.id)?.role === "ELIMINATED",
        5000,
        "userC eliminated into spectator role",
      );

      // Spectator attempting mutating arena or world commands must be rejected
      privC.room.send("arena.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: privC.rev(),
        duelId: randomUUID(),
        inputSeq: 1,
        input: {
          ...NEUTRAL_ARENA_INPUT,
          punch: true,
        },
      });
      await until(
        () => privC.errors.some((e) => e.code === "SPECTATOR_READ_ONLY"),
        4000,
        "spectator arena input forbidden",
      );

      const specGatherReq = randomUUID();
      privC.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: specGatherReq,
        locationRevision: privC.rev(),
        entityId: "node-1",
        expectedInventoryRevision: 0,
      });
      await until(
        () => privC.errors.some((e) => e.requestId === specGatherReq),
        4000,
        "spectator world interact forbidden",
      );

      // Select userA as spectated target
      const spectateReq = randomUUID();
      privC.room.send("spectate.select", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: spectateReq,
        locationRevision: privC.rev(),
        participantId: userA.id,
      });
      await until(
        () => privC.acks.some((a) => a.requestId === spectateReq),
        4000,
        "spectate.select ack",
      );

      // Alive fighter A gathers a node -> A sees item in private backpack immediately, while spectator C never sees private backpack items and sees 3s delayed world state
      const survNode = [...lobbyRoom.survival.nodes.values()].find(
        (n) => n.available,
      )!;
      assert.ok(survNode);
      lobbyRoom.survival.physics.teleport(userA.id, {
        x: survNode.def.x,
        y: survNode.def.y,
        z: survNode.def.z,
      });
      const survGatherReq = randomUUID();
      privA.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: survGatherReq,
        locationRevision: privA.rev(),
        entityId: survNode.def.id,
        expectedInventoryRevision: privA.world().inventory.revision,
      });
      await until(
        () =>
          privA.acks.some((a) => a.requestId === survGatherReq) &&
          (privA.world()?.inventory.items.length ?? 0) > 0,
        4000,
        "fighter A sees collected item immediately",
      );

      assert.equal(
        privC.world()?.inventory.items.length ?? 0,
        0,
        "spectator never receives private backpack contents",
      );
      assert.equal(
        privC.world()?.spectatorProjection?.delayedByMs,
        3000,
        "spectator projection enforces 3000ms delay",
      );
      // Teleport userA to x=18, z=18 and verify spectator's 3s delayed target transform does not reveal the new position until 3s elapses
      lobbyRoom.survival.physics.teleport(userA.id, { x: 18, y: 1.1, z: 18 });
      assert.notEqual(
        Math.round(privC.world()?.self.x ?? 0),
        18,
        "spectator delayed world view still shows pre-teleport position before 3s delay elapses",
      );
      await sleep(3150);
      await until(
        () => Math.round(privC.world()?.self.x ?? 0) === 18,
        4000,
        "spectator delayed world view reflects target transform after 3s delay",
      );

      // ---- 6. Graceful host drain drill ----
      const activeMatchId = lobbyRoom.survival.matchId!;
      assert.ok(activeMatchId);
      const drainSummary = await multiplayer.beginDrain({ deadlineMs: 200 });
      assert.equal(drainSummary.draining, true);
      assert.ok(drainSummary.privateMatchesAborted >= 1);

      const metricsDuringDrain = await request(userA, "/ops/metrics", "GET");
      assert.equal(metricsDuringDrain.statusCode, 200);
      assert.equal(metricsDuringDrain.json().data.draining, true);
      assert.ok(
        metricsDuringDrain.json().data.alerts.includes("host_draining"),
      );

      const admitWhileDraining = await request(
        userA,
        "/sessions/admit",
        "POST",
        {
          mode: "public",
          contentVersion: CONTENT_VERSION,
        },
      );
      assert.equal(admitWhileDraining.statusCode, 503);
      assert.equal(admitWhileDraining.json().error.retryable, true);
      await assert.rejects(
        () => multiplayer.admit(userA.id, "drain-check", "public"),
        (err: { code?: string }) => err.code === "HOST_DRAINING",
      );

      const ticketWhileDraining = await request(
        userA,
        "/matchmaking/tickets",
        "POST",
        {
          mode: "ranked_arena",
          region: "local",
          contentVersion: CONTENT_VERSION,
        },
      );
      assert.equal(ticketWhileDraining.statusCode, 503);
      assert.equal(ticketWhileDraining.json().error.retryable, true);

      // Private match that exceeded drain deadline was marked aborted (no-contest)
      const abortedMatch = await prisma.match.findUnique({
        where: { id: activeMatchId },
      });
      assert.equal(abortedMatch?.status.toUpperCase(), "ABORTED");

      await request(userA, "/sessions/leave", "POST");
      await request(userB, "/sessions/leave", "POST");
      await request(userC, "/sessions/leave", "POST");
      multiplayer.resumeAdmissions();

      // ---- 7. Backup/restore & startup pending-outcome reconciliation drill ----
      const containerA = await prisma.inventoryContainer.findFirst({
        where: { userId: userA.id, scope: "PUBLIC", scopeId: "public" },
      });
      assert.ok(containerA);

      const orphanMatchId = randomUUID();
      orphanMatchIds.push(orphanMatchId);
      await prisma.match.create({
        data: {
          id: orphanMatchId,
          roomId: "orphan-room-1",
          status: "ACTIVE",
          encounter: "accepted",
          zoneEnabled: false,
          capacity: 4,
          seedCommitment: "commit-1",
          seedSecret: "secret-1",
          deadlineAt: new Date(Date.now() + 60000),
        },
      });

      const stuckDuelId = randomUUID();
      orphanDuelIds.push(stuckDuelId);
      await prisma.duelTransfer.create({
        data: {
          duelId: stuckDuelId,
          parentId: "orphan-room-1",
          mode: "public",
          playerAId: userA.id,
          playerBId: userB.id,
          epoch: "1",
          loadoutSnapshot: {},
          loadoutVersion: CONTENT_VERSION,
          loadoutHash: "hash-1",
          returnPositions: {},
          returnVitals: {},
          seedCommitment: "commit-1",
          seedSecret: "secret-1",
          state: "TRANSFERRING",
          deadline: new Date(Date.now() + 60000),
        },
      });
      await prisma.inventoryContainer.update({
        where: { id: containerA.id },
        data: { locked: true },
      });

      const outboxEventId = randomUUID();
      orphanEventIds.push(outboxEventId);
      await prisma.outboxEvent.create({
        data: {
          eventId: outboxEventId,
          aggregateType: "DuelOutcome",
          aggregateId: randomUUID(),
          destination: "orphan-room-2",
          status: "pending",
          payload: { note: "backup-restore-drill" },
        },
      });

      const reconciliation = await multiplayer.reconcileStartupAndVerifyLedger();
      assert.ok(reconciliation.reconciledOutboxCount >= 1);
      assert.ok(reconciliation.abortedTransfersCount >= 1);
      assert.ok(reconciliation.abortedOrphanMatchesCount >= 1);
      assert.equal(
        reconciliation.totalRewardGrants,
        reconciliation.uniqueGrantKeys,
        "reward grant ledger has zero duplicate grant keys",
      );

      const unlockedContainer = await prisma.inventoryContainer.findUnique({
        where: { id: containerA.id },
      });
      assert.equal(unlockedContainer?.locked, false);

      const appliedOutbox = await prisma.outboxEvent.findUnique({
        where: { eventId: outboxEventId },
      });
      assert.equal(appliedOutbox?.status, "applied");

      // ---- 8. 10 -> 25 -> 50 -> 100 capacity ladder with simultaneous arenas ----
      const batchUsers = Array.from({ length: 100 }, (_, i) => {
        const uid = randomUUID();
        const sessionId = randomUUID();
        ids.push(uid);
        return {
          id: uid,
          sessionId,
          email: `cap_${i}_${uid.slice(0, 6)}@example.test`,
          username: `cap_${i}_${uid.slice(0, 6)}`,
          passwordHash: "capacity-test-hash",
        };
      });
      await prisma.user.createMany({
        data: batchUsers.map((u) => ({
          id: u.id,
          email: u.email,
          username: u.username,
          passwordHash: u.passwordHash,
        })),
      });
      await prisma.profile.createMany({
        data: batchUsers.map((u) => ({
          userId: u.id,
          appearance: DEFAULT_APPEARANCE,
          preferences: DEFAULT_PREFERENCES,
        })),
      });
      await prisma.authSession.createMany({
        data: batchUsers.map((u) => ({
          id: u.sessionId,
          userId: u.id,
          refreshHash: u.sessionId,
          csrfHash: u.sessionId,
          expiresAt: new Date(Date.now() + 3600_000),
        })),
      });

      const stages = [10, 25, 50, 100] as const;
      let admittedCount = 0;
      const connectedClients: Awaited<ReturnType<typeof attach>>[] = [];

      for (const stageTarget of stages) {
        const toAdmit = batchUsers.slice(admittedCount, stageTarget);
        const stageClients: Awaited<ReturnType<typeof attach>>[] = [];
        for (let offset = 0; offset < toAdmit.length; offset += 10) {
          const chunk = toAdmit.slice(offset, offset + 10);
          const chunkClients = await Promise.all(
            chunk.map(async (u) => {
              const admitted = await multiplayer.admit(
                u.id,
                u.sessionId,
                "public",
              );
              return attach(admitted.reservation);
            }),
          );
          stageClients.push(...chunkClients);
        }
        connectedClients.push(...stageClients);
        admittedCount = stageTarget;

        // Exercise movement across all connected sessions
        for (let i = 0; i < connectedClients.length; i += 1) {
          const c = connectedClients[i]!;
          c.room.send("world.input", {
            protocolVersion: PROTOCOL_VERSION,
            locationRevision: c.rev(),
            inputSeq: stageTarget,
            input: {
              ...NEUTRAL_INPUT,
              forward: i % 2 === 0 ? 1 : -1,
              sprint: i % 4 === 0,
            },
          });
        }

        // At stage 10, spin up a live 60 Hz arena alongside the 30 Hz world shards
        if (stageTarget === 10) {
          const firstShard = [...multiplayer.rooms.values()].find(
            (r): r is PublicWorldRoom => r instanceof PublicWorldRoom,
          )!;
          const u0 = batchUsers[0]!;
          const u1 = batchUsers[1]!;
          firstShard.physics.teleport(u0.id, { x: 4, y: 1.1, z: 4 });
          firstShard.physics.teleport(u1.id, { x: 5, y: 1.1, z: 4 });
          connectedClients[0]!.room.send("duel.challenge", {
            protocolVersion: PROTOCOL_VERSION,
            requestId: randomUUID(),
            locationRevision: connectedClients[0]!.rev(),
            targetUserId: u1.id,
          });
          await until(
            () =>
              Boolean(
                connectedClients[1]!.world()?.activeChallenge?.challengerId ===
                u0.id,
              ),
            4000,
            "capacity stage 10 challenge created",
          );
          const cid = connectedClients[1]!.world()!.activeChallenge!.challengeId;
          connectedClients[1]!.room.send("duel.respond", {
            protocolVersion: PROTOCOL_VERSION,
            requestId: randomUUID(),
            locationRevision: connectedClients[1]!.rev(),
            challengeId: cid,
            accept: true,
          });
          await until(
            () =>
              connectedClients[0]!.prepares.length > 0 &&
              connectedClients[1]!.prepares.length > 0,
            5000,
            "capacity stage 10 arena prepared",
          );
          const stageDuelId = connectedClients[0]!.prepares[0]!.duelId;
          connectedClients[0]!.room.send("arena.ready", {
            protocolVersion: PROTOCOL_VERSION,
            requestId: randomUUID(),
            locationRevision: connectedClients[0]!.rev(),
            duelId: stageDuelId,
            contentVersion: CONTENT_VERSION,
          });
          connectedClients[1]!.room.send("arena.ready", {
            protocolVersion: PROTOCOL_VERSION,
            requestId: randomUUID(),
            locationRevision: connectedClients[1]!.rev(),
            duelId: stageDuelId,
            contentVersion: CONTENT_VERSION,
          });
          await until(
            () => firstShard.duels.duels.get(stageDuelId)?.state === "ARENA",
            5000,
            "capacity stage 10 arena fighting",
          );
        }

        for (const r of multiplayer.rooms.values()) {
          if (r instanceof PublicWorldRoom) r.timings.length = 0;
        }
        await sleep(300);
        const stageMetricsRes = await request(userA, "/ops/metrics", "GET");
        assert.equal(stageMetricsRes.statusCode, 200);
        const m = stageMetricsRes.json().data;
        assert.equal(m.activeSessions, stageTarget);
        assert.equal(m.publicShards, Math.ceil(stageTarget / 25));
        assert.ok(m.activeArenas >= 1);
        assert.ok(
          m.worldTickP95Ms <= 120,
          `stage ${stageTarget} worldTickP95Ms ${m.worldTickP95Ms} exceeded 120ms`,
        );
        assert.ok(
          m.arenaTickP95Ms <= 50,
          `stage ${stageTarget} arenaTickP95Ms ${m.arenaTickP95Ms} exceeded 50ms`,
        );
      }

      // Verify 101st concurrent session is refused with 503 REALM_AT_CAPACITY
      const overflowUser = await createUser("p7overflow");
      const overflowAdmit = await request(
        overflowUser,
        "/sessions/admit",
        "POST",
        {
          mode: "public",
          contentVersion: CONTENT_VERSION,
        },
      );
      assert.equal(overflowAdmit.statusCode, 503);
      assert.equal(overflowAdmit.json().error.retryable, true);
      await assert.rejects(
        () => multiplayer.admit(overflowUser.id, "cap-check", "public"),
        (err: { code?: string }) => err.code === "REALM_AT_CAPACITY",
      );
    } finally {
      for (const s of sockets) {
        try {
          s.connection.close();
        } catch {
          // ignore
        }
      }
      await multiplayer.close();
      if (orphanEventIds.length > 0) {
        await prisma.appliedEvent
          .deleteMany({ where: { eventId: { in: orphanEventIds } } })
          .catch(() => { });
        await prisma.outboxEvent
          .deleteMany({ where: { eventId: { in: orphanEventIds } } })
          .catch(() => { });
      }
      if (orphanDuelIds.length > 0) {
        await prisma.duelTransfer
          .deleteMany({ where: { duelId: { in: orphanDuelIds } } })
          .catch(() => { });
      }
      if (orphanMatchIds.length > 0) {
        await prisma.match
          .deleteMany({ where: { id: { in: orphanMatchIds } } })
          .catch(() => { });
      }
      if (ids.length > 0) {
        await prisma.user
          .deleteMany({ where: { id: { in: ids } } })
          .catch(() => { });
      }
      await app.close();
    }
  },
);
