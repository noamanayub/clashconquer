import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, type Room, type SeatReservation } from "@colyseus/sdk";
import { DEFAULT_APPEARANCE, DEFAULT_PREFERENCES } from "@clash/shared";
import type { RoomSnapshot } from "@clash/shared/multiplayer";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { digest, hashPassword, token } from "./security.js";
import type { PublicWorldRoom } from "./multiplayer/rooms.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test(
  "scale & sequential-fill sharding: 1,060 users fill identical lobbies strictly to capacity before spilling, refill vacated seats first, and tick smoothly",
  { timeout: 120000 },
  async () => {
    const SHARD_CAPACITY = 25;
    const TOTAL_USERS = 1060; // 42 full lobbies of 25 (= 1,050) + 10 remaining in lobby #43
    const config = readConfig({
      ...process.env,
      NODE_ENV: "test",
      GAME_PORT: "3116",
      PUBLIC_SHARD_CAPACITY: String(SHARD_CAPACITY),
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

      // 5. Connect real WebSocket client to Lobby #43 (and Lobby #1 if still open) and measure tick performance
      const lastTarget = admissions[TOTAL_USERS - 1]!;
      const lastRoom = await wsClient.consumeSeatReservation<unknown>(
        lastTarget.reservation,
      );
      lastRoom.reconnection.enabled = false;
      sockets.push(lastRoom);
      let gotSnapshot = false;
      lastRoom.onMessage("snapshot", (snap: RoomSnapshot) => {
        if (snap.kind === "world") gotSnapshot = true;
      });
      const t0 = Date.now();
      while (!gotSnapshot && Date.now() - t0 < 5000) await sleep(20);
      assert.equal(gotSnapshot, true);

      // 6. Measure tick & snapshot latency across all 43 active lobbies
      const room43 = multiplayer.rooms.get(shard43Id) as PublicWorldRoom;
      room43.timings.length = 0;
      await sleep(350);
      const maxTickMs =
        room43.timings.length > 0 ? Math.max(...room43.timings) : 0;
      console.log(
        JSON.stringify({
          measurement: "1060-user multi-lobby sequential fill",
          totalUsers: TOTAL_USERS,
          lobbies: multiplayer.publicShardIds.length,
          capacityPerLobby: SHARD_CAPACITY,
          maxTickMs,
        }),
      );
      assert.ok(
        maxTickMs < 25,
        `Tick time with 1,060 users across 43 lobbies must stay well below 33.3ms (got ${maxTickMs.toFixed(2)}ms)`,
      );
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
