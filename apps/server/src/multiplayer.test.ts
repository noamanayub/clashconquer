import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, type Room, type SeatReservation } from "@colyseus/sdk";
import { CONTENT_VERSION, PROTOCOL_VERSION } from "@clash/shared";
import type {
  RoomSnapshot,
  WorldSnapshot,
  LobbySnapshot,
} from "@clash/shared/multiplayer";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { PublicWorldRoom } from "./multiplayer/rooms.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(predicate: () => boolean, timeout = 5000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout)
      throw new Error("Timed out waiting for authoritative state");
    await sleep(25);
  }
}

test(
  "real sockets: ten-player authority, isolation, last-seat race, friends and reconnect expiry",
  { timeout: 90000 },
  async () => {
    const config = readConfig({
      ...process.env,
      NODE_ENV: "test",
      GAME_PORT: "3112",
    });
    const { app, prisma, multiplayer } = buildApp(config);
    const ids: string[] = [],
      sockets: Room<unknown, unknown>[] = [];
    const clients = new Client(`ws://127.0.0.1:${config.GAME_PORT}`, {
      headers: { Origin: config.APP_ORIGIN },
    });
    type Account = {
      id: string;
      username: string;
      cookies: Record<string, string>;
      csrf: string;
    };
    const accounts: Account[] = [];
    async function request(
      account: Account,
      path: string,
      method: "GET" | "POST" | "DELETE" = "GET",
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
      let latest: RoomSnapshot | null = null;
      const errors: string[] = [];
      room.onMessage("snapshot", (s: RoomSnapshot) => {
        latest = s;
      });
      room.onMessage("command.error", (e: { code: string }) =>
        errors.push(e.code),
      );
      room.onMessage("command.ack", () => {});
      room.onMessage("session.revoked", () => {});
      await until(() => latest !== null);
      return { room, errors, snapshot: () => latest! };
    }
    try {
      await app.ready();
      await multiplayer.start();
      const raw = await fetch(
        `http://127.0.0.1:${config.GAME_PORT}/matchmake/joinOrCreate/public_world`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      );
      assert.equal(raw.status, 404);
      for (let i = 0; i < 10; i++) {
        const username = `p2_${randomUUID().slice(0, 8)}`;
        const initial = await app.inject({ url: "/api/v1/auth/csrf" });
        const cookies = Object.fromEntries(
          initial.cookies.map((c) => [c.name, c.value]),
        );
        const response = await app.inject({
          url: "/api/v1/auth/register",
          method: "POST",
          cookies,
          headers: {
            origin: config.APP_ORIGIN,
            "x-csrf-token": initial.json().data.csrf,
          },
          payload: {
            username,
            email: `${username}@example.test`,
            password: "Phase-2-test-password!",
          },
        });
        assert.equal(response.statusCode, 201, response.body);
        for (const c of response.cookies) cookies[c.name] = c.value;
        const data = response.json().data;
        ids.push(data.profile.id);
        accounts.push({
          id: data.profile.id,
          username,
          cookies,
          csrf: data.csrf,
        });
      }
      await prisma.worldSave.create({
        data: {
          userId: accounts[9].id,
          position: { x: 60, y: 1.1, z: 60 },
          contentVersion: CONTENT_VERSION,
          generation: randomUUID(),
        },
      });
      const worlds: Awaited<ReturnType<typeof attach>>[] = [];
      for (const account of accounts) {
        const response = await request(account, "/sessions/admit", "POST", {
          mode: "public",
          contentVersion: CONTENT_VERSION,
        });
        assert.equal(response.statusCode, 200, response.body);
        worlds.push(await attach(response.json().data.reservation));
        if (worlds.length === 2) {
          const room = multiplayer.rooms.get(
            worlds[0].room.roomId,
          ) as PublicWorldRoom;
          room.timings.length = 0;
          await sleep(600);
          const samples = [...room.timings].sort((a, b) => a - b);
          console.log(
            JSON.stringify({
              measurement: "local two-client server simulation",
              clients: 2,
              samples: samples.length,
              p95TickMs: samples[Math.floor(samples.length * 0.95)],
            }),
          );
        }
      }
      await until(() =>
        worlds.every((w) => (w.snapshot() as WorldSnapshot).population === 10),
      );
      const roomId = worlds[0].room.roomId;
      (multiplayer.rooms.get(roomId) as PublicWorldRoom).timings.length = 0;
      const consumed = multiplayer.leases.get(accounts[0].id)!;
      await assert.rejects(
        multiplayer.consumeTicket(consumed.ticket, roomId, consumed.clientId),
      );
      assert.equal(
        (worlds[0].snapshot() as WorldSnapshot).players.some(
          (p) => p.id === accounts[9].id,
        ),
        false,
      );

      assert.ok(worlds.every((w) => w.room.roomId === roomId));
      const first = worlds[0],
        start = first.snapshot() as WorldSnapshot,
        epoch = start.locationRevision;
      assert.equal(
        (
          await request(accounts[0], "/sessions/admit", "POST", {
            mode: "public",
            contentVersion: CONTENT_VERSION,
          })
        ).statusCode,
        409,
      );
      const input = {
        forward: 0,
        right: 1,
        yaw: Math.PI,
        sprint: false,
        jump: false,
        dodge: false,
        walk: false,
      };
      first.room.send("world.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: epoch,
        inputSeq: 1,
        input,
        x: 999,
      });
      await until(() => first.errors.includes("INVALID_INPUT"));
      for (let n = 1; n <= 30; n++) {
        first.room.send("world.input", {
          protocolVersion: PROTOCOL_VERSION,
          locationRevision: epoch,
          inputSeq: n,
          input,
        });
        await sleep(34);
      }
      await until(
        () => (first.snapshot() as WorldSnapshot).lastProcessedInputSeq === 30,
      );
      const moved = first.snapshot() as WorldSnapshot;
      assert.ok(Math.abs(moved.self.x - start.self.x) > 3);
      assert.ok(Math.abs(moved.self.x - start.self.x) < 6);
      const peer = (worlds[1].snapshot() as WorldSnapshot).players.find(
        (p) => p.id === accounts[0].id,
      )!;
      assert.ok(Math.abs(peer.x - moved.self.x) < 0.4);
      assert.equal("stamina" in peer, false);
      assert.equal("email" in peer, false);
      first.room.send("world.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: randomUUID(),
        inputSeq: 31,
        input,
      });
      await sleep(100);
      assert.equal(
        (first.snapshot() as WorldSnapshot).lastProcessedInputSeq,
        30,
      );
      const oldToken = first.room.reconnectionToken;
      first.room.connection.close(4001);
      await until(
        () => multiplayer.current(accounts[0].id)?.connected === false,
      );
      const resumed = await attachReconnect(oldToken);
      async function attachReconnect(token: string) {
        const room = await clients.reconnect<unknown>(token);
        room.reconnection.enabled = false;
        sockets.push(room);
        let latest: WorldSnapshot | null = null;
        room.onMessage("snapshot", (s: WorldSnapshot) => {
          latest = s;
        });
        room.onMessage("session.revoked", () => {});
        room.onMessage("command.error", () => {});
        await until(() => latest !== null);
        return { room, snapshot: () => latest! };
      }
      assert.notEqual(resumed.room.reconnectionToken, oldToken);
      assert.notEqual(resumed.snapshot().locationRevision, epoch);
      assert.ok(Math.abs(resumed.snapshot().self.x - moved.self.x) < 0.1);
      resumed.room.send("world.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: epoch,
        inputSeq: 31,
        input,
      });
      await sleep(100);
      assert.equal(resumed.snapshot().lastProcessedInputSeq, 30);
      const currentLease = multiplayer.leases.get(accounts[0].id)!;
      await multiplayer.savePosition(
        { ...currentLease, generation: epoch },
        { x: 60, y: 1, z: 60 },
      );
      const guarded = await prisma.worldSave.findUniqueOrThrow({
        where: { userId: accounts[0].id },
      });
      assert.notEqual((guarded.position as { x: number }).x, 60);
      const world = multiplayer.rooms.get(roomId) as PublicWorldRoom;
      const sorted = [...world.timings].sort((a, b) => a - b);
      console.log(
        JSON.stringify({
          measurement: "local ten-client server simulation",
          clients: 10,
          samples: sorted.length,
          p95TickMs: sorted[Math.floor(sorted.length * 0.95)],
          contentVersion: CONTENT_VERSION,
          protocolVersion: PROTOCOL_VERSION,
        }),
      );
      for (const account of accounts)
        assert.equal(
          (await request(account, "/sessions/leave", "POST")).statusCode,
          200,
        );
      const saved = await prisma.worldSave.findUniqueOrThrow({
        where: { userId: accounts[0].id },
      });
      assert.ok(
        Math.abs((saved.position as { x: number }).x - moved.self.x) < 0.1,
      );
      const created = await request(accounts[0], "/rooms", "POST", {
        name: "Phase two company",
        capacity: 2,
        encounter: "accepted",
        zoneEnabled: false,
      });
      assert.equal(created.statusCode, 201, created.body);
      const host = await attach(created.json().data.reservation),
        lobby = host.snapshot() as LobbySnapshot;
      const forbidden = await request(accounts[2], "/sessions/admit", "POST", {
        mode: "lobby",
        roomId: lobby.roomId,
        contentVersion: CONTENT_VERSION,
      });
      assert.equal(forbidden.statusCode, 403);
      const raced = await Promise.all(
        [accounts[1], accounts[2]].map((a) =>
          request(a, "/rooms/join", "POST", { code: lobby.inviteCode }),
        ),
      );
      assert.deepEqual(raced.map((r) => r.statusCode).sort(), [200, 409]);
      const winner = raced[0].statusCode === 200 ? accounts[1] : accounts[2],
        outsider = winner === accounts[1] ? accounts[2] : accounts[1];
      const guest = await attach(
        raced.find((r) => r.statusCode === 200)!.json().data.reservation,
      );
      const publicList = await request(outsider, "/rooms");
      assert.equal(
        publicList
          .json()
          .data.rooms.some(
            (r: { roomId: string }) => r.roomId === lobby.roomId,
          ),
        false,
      );
      assert.equal(publicList.body.includes(lobby.inviteCode), false);
      const separate = await request(outsider, "/rooms", "POST", {
        name: "Separate company",
        capacity: 2,
        encounter: "accepted",
        zoneEnabled: false,
      });
      assert.equal(separate.statusCode, 201, separate.body);
      const isolated = await attach(separate.json().data.reservation);
      assert.equal((isolated.snapshot() as LobbySnapshot).members.length, 1);
      assert.notEqual(
        (isolated.snapshot() as LobbySnapshot).inviteCode,
        lobby.inviteCode,
      );
      assert.equal(
        (isolated.snapshot() as LobbySnapshot).members.some(
          (m) => m.id === winner.id,
        ),
        false,
      );
      await request(outsider, "/sessions/leave", "POST");
      const privatePayload = guest.snapshot() as LobbySnapshot;
      assert.equal(privatePayload.members.length, 2);
      assert.equal(privatePayload.startAvailable, false);
      guest.room.send("lobby.configure", {
        requestId: randomUUID(),
        locationRevision: privatePayload.locationRevision,
        expectedRevision: 0,
        config: { ...lobby.config, name: "Stolen" },
      });
      await until(() => guest.errors.includes("HOST_ONLY"));
      guest.room.send("lobby.ready", {
        requestId: randomUUID(),
        locationRevision: privatePayload.locationRevision,
        ready: true,
      });
      await until(() =>
        (host.snapshot() as LobbySnapshot).members.some(
          (m) => m.id === winner.id && m.ready,
        ),
      );
      host.room.send("lobby.start", {
        requestId: randomUUID(),
        locationRevision: (host.snapshot() as LobbySnapshot).locationRevision,
      });
      await until(() => host.errors.includes("PLAYERS_NOT_READY"));
      assert.equal(
        (
          await request(accounts[0], "/friends/requests", "POST", {
            username: winner.username,
          })
        ).statusCode,
        200,
      );
      const incoming = (await request(winner, "/friends")).json().data.incoming;
      assert.equal(incoming.length, 1);
      assert.equal(
        (
          await request(
            outsider,
            `/friends/requests/${incoming[0].id}/respond`,
            "POST",
            { accept: true },
          )
        ).statusCode,
        404,
      );
      assert.equal(
        (
          await request(
            winner,
            `/friends/requests/${incoming[0].id}/respond`,
            "POST",
            { accept: true },
          )
        ).statusCode,
        200,
      );
      const friends = (await request(accounts[0], "/friends")).json().data;
      assert.equal(friends.friends[0].id, winner.id);
      assert.equal(friends.friends[0].online, true);
      assert.equal(JSON.stringify(friends).includes(lobby.inviteCode), false);
      host.room.connection.close(4001);
      await until(
        () => (guest.snapshot() as LobbySnapshot).ownerId === winner.id,
      );
      const expiring = guest.room.reconnectionToken;
      guest.room.connection.close(4001);
      await until(() => multiplayer.current(winner.id)?.connected === false);
      await until(() => multiplayer.current(winner.id) === null, 33000);
      await assert.rejects(clients.reconnect(expiring));
      await until(() => !multiplayer.rooms.has(lobby.roomId));
    } finally {
      for (const room of sockets) {
        room.reconnection.enabled = false;
        if (room.connection.isOpen) room.connection.close(1000);
      }
      await multiplayer.close();
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
      await app.close();
    }
  },
);
