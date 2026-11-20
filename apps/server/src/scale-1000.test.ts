import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { Client, type Room, type SeatReservation } from "@colyseus/sdk";
import { DEFAULT_APPEARANCE, DEFAULT_PREFERENCES } from "@clash/shared";
import type { PublicWorldMotion, RoomSnapshot } from "@clash/shared/multiplayer";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { digest, hashPassword, token } from "./security.js";
import type { PublicWorldRoom } from "./multiplayer/rooms.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test(
  "public shard load: 1,060 reservations, sequential fill, and measured active WebSocket clients",
  { timeout: 120000 },
  async () => {
    const SHARD_CAPACITY = 25;
    const TOTAL_USERS = 1060; // 42 full lobbies of 25 (= 1,050) + 10 remaining in lobby #43
    const ACTIVE_USERS = Number(process.env.SCALE_CONNECTED_USERS ?? 25);
    assert.ok(Number.isInteger(ACTIVE_USERS) && ACTIVE_USERS >= 1 && ACTIVE_USERS <= TOTAL_USERS);
    const config = readConfig({
      ...process.env,
      NODE_ENV: "test",
      GAME_PORT: "3116",
      PUBLIC_SHARD_CAPACITY: String(SHARD_CAPACITY),
      REALM_MAX_SESSIONS: String(TOTAL_USERS),
    });
    const { app, prisma, multiplayer } = buildApp(config);
    const createdUserIds: string[] = [];
    const sockets: Room<unknown, unknown>[] = [];
    const wsClient = new Client(`ws://127.0.0.1:${config.GAME_PORT}`, {
      headers: { Origin: config.APP_ORIGIN },
    });

    try {
      await app.ready();
      await multiplayer.start();

      // Pre-create 1,060 authenticated users + active sessions in PostgreSQL in batches
      const batchId = randomUUID().slice(0, 6);
      const pwHash = await hashPassword("Scale-1000-test-password!");
      const expiresAt = new Date(Date.now() + 3600_000);

      const userRows = Array.from({ length: TOTAL_USERS }, (_, i) => {
        const id = randomUUID();
        createdUserIds.push(id);
        return {
          id,
          email: `s1k_${batchId}_${i}@example.test`,
          username: `s1k_${batchId}_${i}`,
          passwordHash: pwHash,
        };
      });
      await prisma.user.createMany({ data: userRows });
      await prisma.profile.createMany({
        data: userRows.map((u) => ({
          userId: u.id,
          appearance: DEFAULT_APPEARANCE,
          preferences: DEFAULT_PREFERENCES,
        })),
      });

      const sessionRows = userRows.map((u) => ({
        id: randomUUID(),
        userId: u.id,
        refreshHash: digest(token()),
        csrfHash: digest(token()),
        expiresAt,
      }));
      await prisma.authSession.createMany({ data: sessionRows });

      // 1. Admit first 24 users: ALL 24 must enter Lobby #1; Lobby #2 must NOT be created yet
      const admissions: {
        userId: string;
        sessionId: string;
        roomId: string;
        reservation: SeatReservation;
      }[] = [];

      for (let i = 0; i < SHARD_CAPACITY - 1; i++) {
        const adm = await multiplayer.admit(
          userRows[i]!.id,
          sessionRows[i]!.id,
          "public",
        );
        admissions.push({
          userId: userRows[i]!.id,
          sessionId: sessionRows[i]!.id,
          roomId: adm.roomId,
          reservation: adm.reservation,
        });
      }
      assert.equal(
        multiplayer.publicShardIds.length,
        1,
        "While Lobby #1 has < 25 users, no second lobby may be created",
      );
      const shard1Id = multiplayer.publicShardIds[0]!;
      assert.equal(multiplayer.occupancy(shard1Id), SHARD_CAPACITY - 1);
      assert.ok(admissions.every((a) => a.roomId === shard1Id));

      // 2. Admit user #25: Lobby #1 reaches full capacity (25/25), still only 1 lobby
      const adm25 = await multiplayer.admit(
        userRows[SHARD_CAPACITY - 1]!.id,
        sessionRows[SHARD_CAPACITY - 1]!.id,
        "public",
      );
      admissions.push({
        userId: userRows[SHARD_CAPACITY - 1]!.id,
        sessionId: sessionRows[SHARD_CAPACITY - 1]!.id,
        roomId: adm25.roomId,
        reservation: adm25.reservation,
      });
      assert.equal(adm25.roomId, shard1Id);
      assert.equal(multiplayer.occupancy(shard1Id), SHARD_CAPACITY);
      assert.equal(multiplayer.publicShardIds.length, 1);

      // 3. Admit user #26: Lobby #1 is full, so remaining user spills into newly created Lobby #2
      const adm26 = await multiplayer.admit(
        userRows[SHARD_CAPACITY]!.id,
        sessionRows[SHARD_CAPACITY]!.id,
        "public",
      );
      admissions.push({
        userId: userRows[SHARD_CAPACITY]!.id,
        sessionId: sessionRows[SHARD_CAPACITY]!.id,
        roomId: adm26.roomId,
        reservation: adm26.reservation,
      });
      assert.equal(multiplayer.publicShardIds.length, 2);
      assert.notEqual(adm26.roomId, shard1Id);
      assert.equal(multiplayer.occupancy(adm26.roomId), 1);

      // 3b. Leave 2 users from Lobby #1 (now 23/25) and admit 2 new users -> must refill Lobby #1 first!
      const vacateA = admissions[1]!;
      const vacateB = admissions[2]!;
      await multiplayer.leave(vacateA.userId);
      await multiplayer.leave(vacateB.userId);
      assert.equal(multiplayer.occupancy(shard1Id), SHARD_CAPACITY - 2);

      const refillA = await multiplayer.admit(
        vacateA.userId,
        vacateA.sessionId,
        "public",
      );
      const refillB = await multiplayer.admit(
        vacateB.userId,
        vacateB.sessionId,
        "public",
      );
      assert.equal(
        refillA.roomId,
        shard1Id,
        "Vacated slot in Lobby #1 must be filled before sending users to Lobby #2",
      );
      assert.equal(refillB.roomId, shard1Id);
      assert.equal(multiplayer.occupancy(shard1Id), SHARD_CAPACITY);
      assert.equal(multiplayer.occupancy(adm26.roomId), 1);

      // 4. Admit users 27..1060 in parallel chunks -> 42 full lobbies (1,050) + 10 in Lobby #43
      for (let start = SHARD_CAPACITY + 1; start < TOTAL_USERS; start += 50) {
        const end = Math.min(TOTAL_USERS, start + 50);
        const batch = await Promise.all(
          Array.from({ length: end - start }, (_, offset) => {
            const idx = start + offset;
            return multiplayer
              .admit(userRows[idx]!.id, sessionRows[idx]!.id, "public")
              .then((adm) => ({
                userId: userRows[idx]!.id,
                sessionId: sessionRows[idx]!.id,
                roomId: adm.roomId,
                reservation: adm.reservation,
              }));
          }),
        );
        admissions.push(...batch);
      }

      assert.equal(admissions.length, TOTAL_USERS);
      assert.equal(
        multiplayer.publicShardIds.length,
        43,
        "1,060 users at 25/lobby must create exactly 43 identical lobbies",
      );
      for (let s = 0; s < 42; s++) {
        const id = multiplayer.publicShardIds[s]!;
        assert.equal(
          multiplayer.occupancy(id),
          SHARD_CAPACITY,
          `Lobby #${s + 1} must be completely full (${SHARD_CAPACITY}/${SHARD_CAPACITY})`,
        );
      }
      const shard43Id = multiplayer.publicShardIds[42]!;
      assert.equal(
        multiplayer.occupancy(shard43Id),
        10,
        "Last partial lobby #43 must hold the remaining 10 users",
      );

      // The process cap counts reserved reconnect seats as well as active sockets.
      await assert.rejects(
        multiplayer.admit(randomUUID(), randomUUID(), "public"),
        /This realm is full/,
      );
      const targets = admissions.slice(-ACTIVE_USERS);
      const fullByUser = new Map<string, number>(), motionByUser = new Map<string, number>();
      const revisionByUser = new Map<string, string>();
      for (let start = 0; start < targets.length; start += 20) {
        await Promise.all(targets.slice(start, start + 20).map(async (target) => {
          // The allocation phase intentionally held old tickets. Connect on a fresh
          // admission so ramp time cannot use up the client's join window.
          await multiplayer.leave(target.userId);
          const admission = await multiplayer.admit(target.userId, target.sessionId, "public");
          target.roomId = admission.roomId;
          const room = await wsClient.consumeSeatReservation<unknown>(admission.reservation);
          room.reconnection.enabled = false;
          sockets.push(room);
          room.onMessage("snapshot", (snap: RoomSnapshot) => {
            if (snap.kind !== "world") return;
            const received = fullByUser.get(target.userId) ?? 0;
            revisionByUser.set(target.userId, snap.locationRevision);
            if (!received) room.send("net.public-motion", snap.locationRevision);
            fullByUser.set(target.userId, received + 1);
          });
          room.onMessage("world.motion", (motion: PublicWorldMotion) => {
            assert.equal(motion.locationRevision, revisionByUser.get(target.userId));
            motionByUser.set(target.userId, (motionByUser.get(target.userId) ?? 0) + 1);
          });
        }));
      }
      const connectedAt = Date.now();
      while (motionByUser.size < ACTIVE_USERS && Date.now() - connectedAt < 12000) await sleep(25);
      assert.equal(motionByUser.size, ACTIVE_USERS, `expected motion after full state on each socket (${fullByUser.size} received full state)`);
      const activeRooms = [...new Set(targets.map((target) => target.roomId))]
        .map((id) => multiplayer.rooms.get(id) as PublicWorldRoom);
      for (const room of activeRooms) room.timings.length = 0;
      const initialFull = new Map(fullByUser), initialMotion = new Map(motionByUser);
      const eventLoop = monitorEventLoopDelay({ resolution: 10 });
      eventLoop.enable();
      const sampledAt = performance.now();
      await sleep(3000);
      const sampledMs = performance.now() - sampledAt;
      eventLoop.disable();
      const samples = activeRooms.flatMap((room) => room.timings).sort((a, b) => a - b);
      const p95TickMs = samples[Math.floor(samples.length * 0.95)] ?? Infinity;
      const fullFrames = targets.reduce((sum, target) => sum + (fullByUser.get(target.userId) ?? 0) - (initialFull.get(target.userId) ?? 0), 0);
      const motionFrames = targets.reduce((sum, target) => sum + (motionByUser.get(target.userId) ?? 0) - (initialMotion.get(target.userId) ?? 0), 0);
      console.log(
        JSON.stringify({
          measurement: "public lobby steady state (idle sockets)",
          reservedUsers: TOTAL_USERS,
          connectedSockets: ACTIVE_USERS,
          activeShards: activeRooms.length,
          capacityPerLobby: SHARD_CAPACITY,
          sampledMs: Math.round(sampledMs),
          p95TickMs,
          p95EventLoopMs: eventLoop.percentile(95) / 1e6,
          rssMiB: Math.round(process.memoryUsage().rss / 2 ** 20),
          fullFrames,
          motionFrames,
        }),
      );
      assert.ok(
        p95TickMs < 25,
        `Active room p95 tick time must stay below 25ms (got ${p95TickMs.toFixed(2)}ms)`,
      );
      assert.ok(fullFrames > ACTIVE_USERS && motionFrames > fullFrames, "live motion is frequent and full snapshots are less frequent");
    } finally {
      for (const room of sockets) {
        room.reconnection.enabled = false;
        if (room.connection.isOpen) room.connection.close(1000);
      }
      await multiplayer.close();
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      await app.close();
    }
  },
);
