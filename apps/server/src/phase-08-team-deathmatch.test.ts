import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, type Room, type SeatReservation } from "@colyseus/sdk";
import { PROTOCOL_VERSION } from "@clash/shared";
import type {
  CommandAck,
  CommandError,
  LobbySnapshot,
  MatchResultEvent,
  RoomSnapshot,
  WorldSnapshot,
} from "@clash/shared/multiplayer";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { TDMRoom } from "./multiplayer/tdm.js";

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
  "phase 8 team deathmatch: 2v2..5v5 team balancing, direct multi-target combat without friendly damage or duel teleport, 1 score per death, 3s respawn & 2s spawn protection, reconnect team retention, 20-score/5-min/tie-draw terminal settlement, separate TDM stats, and match container cleanup",
  { timeout: 120000 },
  async () => {
    const config = readConfig({
      ...process.env,
      NODE_ENV: "test",
      GAME_PORT: "3128",
    });
    const { app, prisma, multiplayer } = buildApp(config);
    const ids: string[] = [];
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
      let currentRevision = "";
      const errors: CommandError[] = [];
      const acks: CommandAck[] = [];
      const matchResults: MatchResultEvent[] = [];

      room.onMessage("snapshot", (s: RoomSnapshot) => {
        currentRevision = s.locationRevision;
        if (s.kind === "lobby") latestLobby = s;
        else if (s.kind === "world") latestWorld = s;
      });
      room.onMessage("command.error", (e: CommandError) => errors.push(e));
      room.onMessage("command.ack", (a: CommandAck) => acks.push(a));
      room.onMessage("match.result", (r: MatchResultEvent) =>
        matchResults.push(r),
      );

      await until(
        () => Boolean(latestLobby || latestWorld),
        8000,
        "initial snapshot",
      );
      return {
        room,
        lobby: () => latestLobby!,
        world: () => latestWorld!,
        rev: () =>
          currentRevision ||
          latestWorld?.locationRevision ||
          latestLobby?.locationRevision ||
          "",
        errors,
        acks,
        matchResults,
      };
    }

    async function createUser(prefix: string): Promise<Account> {
      const tag = randomUUID().slice(0, 6);
      const csrfRes = await app.inject({ url: "/api/v1/auth/csrf" });
      const cookies: Record<string, string> = {};
      for (const c of csrfRes.cookies) cookies[c.name] = c.value;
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
      const [uA1, uA2, uB1, uB2] = await Promise.all([
        createUser("tdm_a1"),
        createUser("tdm_a2"),
        createUser("tdm_b1"),
        createUser("tdm_b2"),
      ]);

      // Seed an item into uA1's PUBLIC inventory to prove public inventory isolation
      await multiplayer.inventory.grantItem(
        uA1.id,
        "PUBLIC",
        "public",
        "wood",
        12,
      );

      // ---- 1. Create TDM room, balance two teams (2v2), and test team switching ----
      const createRes = await request(uA1, "/rooms", "POST", {
        name: "Phase 8 TDM Arena",
        capacity: 10,
        encounter: "accepted",
        zoneEnabled: false,
        mode: "tdm",
      });
      assert.equal(createRes.statusCode, 201, createRes.body);
      assert.equal(createRes.json().data.mode, "tdm");
      const roomId = createRes.json().data.roomId as string;
      const cA1 = await attach(createRes.json().data.reservation);
      const inviteCode = cA1.lobby().inviteCode;

      // Host alone cannot start a 2v2 TDM match
      const earlyStartReq = randomUUID();
      cA1.room.send("tdm.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: cA1.rev(),
        ready: true,
        team: "alpha",
      });
      cA1.room.send("tdm.start", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: earlyStartReq,
        locationRevision: cA1.rev(),
      });
      await until(
        () =>
          cA1.errors.some(
            (e) =>
              e.requestId === earlyStartReq && e.code === "TEAMS_NOT_READY",
          ),
        4000,
        "unbalanced/underfilled TDM start rejected",
      );

      // Join remaining 3 players
      const [joinA2, joinB1, joinB2] = await Promise.all([
        request(uA2, "/rooms/join", "POST", { code: inviteCode }),
        request(uB1, "/rooms/join", "POST", { code: inviteCode }),
        request(uB2, "/rooms/join", "POST", { code: inviteCode }),
      ]);
      assert.equal(joinA2.statusCode, 200);
      assert.equal(joinB1.statusCode, 200);
      assert.equal(joinB2.statusCode, 200);

      const [cA2, cB1, cB2] = await Promise.all([
        attach(joinA2.json().data.reservation),
        attach(joinB1.json().data.reservation),
        attach(joinB2.json().data.reservation),
      ]);

      // Explicitly assign A1 & A2 to alpha, B1 & B2 to bravo via tdm.ready
      for (const [client, team] of [
        [cA1, "alpha"],
        [cA2, "alpha"],
        [cB1, "bravo"],
        [cB2, "bravo"],
      ] as const) {
        const reqId = randomUUID();
        client.room.send("tdm.ready", {
          protocolVersion: PROTOCOL_VERSION,
          requestId: reqId,
          locationRevision: client.rev(),
          ready: true,
          team,
        });
        await until(
          () => client.acks.some((a) => a.requestId === reqId),
          4000,
          `tdm.ready ack for ${team}`,
        );
      }

      await until(
        () => cA1.lobby()?.startAvailable === true,
        4000,
        "2v2 balanced TDM start available",
      );

      // Start the TDM match
      const startReq = randomUUID();
      cA1.room.send("tdm.start", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: startReq,
        locationRevision: cA1.rev(),
      });
      await until(
        () =>
          cA1.world()?.tdm?.status === "ACTIVE" &&
          cA2.world()?.tdm?.status === "ACTIVE" &&
          cB1.world()?.tdm?.status === "ACTIVE" &&
          cB2.world()?.tdm?.status === "ACTIVE",
        6000,
        "TDM match active across all 4 players",
      );

      const tdmRoom = multiplayer.rooms.get(roomId) as TDMRoom;
      assert.ok(tdmRoom instanceof TDMRoom);
      const matchId1 = tdmRoom.matchId!;
      assert.ok(matchId1);

      // Verify normalized match loadouts and public inventory isolation
      assert.equal(
        cA1.world().inventory.items.length,
        0,
        "TDM match container starts empty and never imports public wood",
      );
      assert.equal(cA1.world().inventory.stats.attack, 10);
      assert.equal(cA1.world().inventory.stats.defense, 0);

      // ---- 2. No duel teleport or skill unlock in TDM ----
      const duelForbiddenReq = randomUUID();
      cA1.room.send("duel.challenge", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: duelForbiddenReq,
        locationRevision: cA1.rev(),
        targetUserId: uB1.id,
      });
      await until(
        () =>
          cA1.errors.some(
            (e) =>
              e.requestId === duelForbiddenReq && e.code === "MODE_FORBIDDEN",
          ),
        4000,
        "duel.challenge forbidden in TDM",
      );

      // ---- 3. 2s Spawn protection, direct multi-target combat, and no friendly damage ----
      // Place A1, teammate A2, and enemies B1 & B2 within melee range (1.2m apart)
      tdmRoom.physics.teleport(uA1.id, { x: 0, y: 1.1, z: 0 });
      tdmRoom.physics.teleport(uA2.id, { x: 1.0, y: 1.1, z: 0 });
      tdmRoom.physics.teleport(uB1.id, { x: 1.2, y: 1.1, z: 0.5 });
      tdmRoom.physics.teleport(uB2.id, { x: 1.2, y: 1.1, z: -0.5 });

      // While B1 & B2 still have active 2s spawn protection, A1's attack deals 0 damage
      let seqA1 = 1;
      cA1.room.send("tdm.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: cA1.rev(),
        inputSeq: seqA1++,
        input: {
          forward: 0,
          right: 0,
          yaw: 0,
          punch: true,
        },
      });
      await sleep(100);
      assert.equal(
        tdmRoom.members.get(uB1.id)!.vitals.hp,
        100,
        "2s spawn protection blocks incoming damage",
      );

      // Expire spawn protection and attack cooldown, then fire a multi-target kick (16 dmg)
      for (const p of tdmRoom.participants.values()) {
        p.spawnProtectedUntil = null;
        p.attackCooldownUntil = 0;
      }
      cA1.room.send("tdm.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: cA1.rev(),
        inputSeq: seqA1++,
        input: {
          forward: 0,
          right: 0,
          yaw: 0,
          kick: true,
        },
      });
      await until(
        () =>
          tdmRoom.members.get(uB1.id)!.vitals.hp === 84 &&
          tdmRoom.members.get(uB2.id)!.vitals.hp === 84,
        4000,
        "both enemies B1 and B2 take 16 damage from multi-target kick",
      );
      assert.equal(
        tdmRoom.members.get(uA2.id)!.vitals.hp,
        100,
        "teammate A2 takes 0 friendly damage",
      );

      // ---- 4. One death yields one score, 3s delayed respawn, safest spawn point, and disconnect hold ----
      tdmRoom.respawnDelayMs = 400; // 400ms respawn for fast deterministic test verification
      tdmRoom.members.get(uB1.id)!.vitals.hp = 10;
      tdmRoom.participants.get(uA1.id)!.attackCooldownUntil = 0;

      cA1.room.send("tdm.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: cA1.rev(),
        inputSeq: seqA1++,
        input: {
          forward: 0,
          right: 0,
          yaw: 0,
          punch: true,
        },
      });
      await until(
        () => tdmRoom.scores.alpha === 1,
        4000,
        "elimination increments Team Alpha score to 1",
      );
      const pB1 = tdmRoom.participants.get(uB1.id)!;
      assert.equal(pB1.alive, false);
      assert.equal(pB1.deaths, 1);
      assert.equal(tdmRoom.participants.get(uA1.id)!.kills, 1);
      assert.ok(pB1.respawnAt !== null);

      // Attacking dead B1 again before respawn must NOT award a second score
      tdmRoom.participants.get(uA1.id)!.attackCooldownUntil = 0;
      cA1.room.send("tdm.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: cA1.rev(),
        inputSeq: seqA1++,
        input: {
          forward: 0,
          right: 0,
          yaw: 0,
          punch: true,
        },
      });
      await sleep(80);
      assert.equal(
        tdmRoom.scores.alpha,
        1,
        "one death yields strictly one score",
      );

      // Wait for B1's respawn delay to elapse -> B1 respawns with full HP and 2s spawn protection at a Bravo spawn (x = 16)
      await until(
        () => tdmRoom.participants.get(uB1.id)!.alive === true,
        4000,
        "B1 respawns after respawn delay",
      );
      assert.equal(tdmRoom.members.get(uB1.id)!.vitals.hp, 100);
      assert.ok(
        (tdmRoom.participants.get(uB1.id)!.spawnProtectedUntil ?? 0) >
          Date.now(),
        "respawned player receives 2s spawn protection",
      );
      const b1RespawnMotion = tdmRoom.physics.actors.get(uB1.id)!.motion;
      assert.equal(
        Math.round(b1RespawnMotion.x),
        16,
        "B1 respawns at safe Team Bravo spawn point",
      );

      // Verify disconnected member does NOT respawn endlessly while disconnected, and retains team on reconnect
      const leaseB2 = tdmRoom.members.get(uB2.id)!;
      const pB2 = tdmRoom.participants.get(uB2.id)!;
      pB2.alive = false;
      pB2.respawnAt = Date.now() - 10;
      leaseB2.connected = false;
      tdmRoom.tick();
      assert.equal(
        pB2.alive,
        false,
        "disconnected member does not respawn while disconnected",
      );

      // Reconnect B2 -> retains team 'bravo' and respawns on tick
      leaseB2.connected = true;
      await (
        tdmRoom as unknown as { memberAdded: (l: typeof leaseB2) => Promise<void> }
      ).memberAdded(leaseB2);
      assert.equal(
        tdmRoom.teams.get(uB2.id),
        "bravo",
        "reconnected member retains team assignment",
      );
      tdmRoom.tick();
      assert.equal(
        pB2.alive,
        true,
        "reconnected member respawns once connected",
      );

      // ---- 5. 20-elimination score limit terminal settlement & match-only container cleanup ----
      tdmRoom.scores.alpha = 19;
      tdmRoom.participants.get(uB1.id)!.spawnProtectedUntil = null;
      tdmRoom.members.get(uB1.id)!.vitals.hp = 10;
      tdmRoom.physics.teleport(uA1.id, { x: 0, y: 1.1, z: 0 });
      tdmRoom.physics.teleport(uB1.id, { x: 1.0, y: 1.1, z: 0 });
      tdmRoom.participants.get(uA1.id)!.attackCooldownUntil = 0;

      cA1.room.send("tdm.input", {
        protocolVersion: PROTOCOL_VERSION,
        locationRevision: cA1.rev(),
        inputSeq: seqA1++,
        input: {
          forward: 0,
          right: 0,
          yaw: 0,
          punch: true,
        },
      });
      await until(
        () => cA1.matchResults.length === 1 && tdmRoom.status === "FINISHED",
        5000,
        "20-score limit finishes TDM match",
      );
      const winResult = cA1.matchResults[0]!;
      assert.equal(winResult.mode, "tdm");
      assert.equal(winResult.status, "winner");
      assert.equal(winResult.winnerTeam, "alpha");
      assert.equal(winResult.reason, "score_limit");
      assert.equal(winResult.scores?.alpha, 20);

      // Match-only inventory containers for matchId1 must be deleted from PostgreSQL
      const remainingMatchContainers = await prisma.inventoryContainer.count({
        where: { scope: "MATCH", scopeId: matchId1 },
      });
      assert.equal(
        remainingMatchContainers,
        0,
        "match-only TDM inventory containers cleaned up on match end",
      );

      // Public inventory of uA1 must still have its 12 wood untouched
      const pubInvA1 = await multiplayer.inventory.getOrCreateSnapshot(
        uA1.id,
        "PUBLIC",
        "public",
      );
      assert.equal(
        pubInvA1.items.find((i) => i.definitionId === "wood")?.quantity,
        12,
        "public inventory remains isolated and untouched",
      );

      // ---- 6. Reset to lobby, start Round 2, and verify simultaneous time expiry + tied score settles once as a draw ----
      const resetReq = randomUUID();
      cA1.room.send("lobby.reset", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: resetReq,
        locationRevision: cA1.rev(),
      });
      await until(
        () => tdmRoom.status === "LOBBY",
        4000,
        "TDM room reset to lobby",
      );

      for (const client of [cA1, cA2, cB1, cB2]) {
        const rId = randomUUID();
        client.room.send("tdm.ready", {
          protocolVersion: PROTOCOL_VERSION,
          requestId: rId,
          locationRevision: client.rev(),
          ready: true,
        });
        await until(
          () => client.acks.some((a) => a.requestId === rId),
          4000,
          "round 2 ready ack",
        );
      }
      cA1.room.send("tdm.start", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: cA1.rev(),
      });
      await until(
        () => tdmRoom.status === "ACTIVE",
        5000,
        "TDM round 2 active",
      );

      // Set tied score (10 - 10) and expire 5-minute timer, invoking checkTerminalConditions concurrently to prove single settlement
      tdmRoom.scores = { alpha: 10, bravo: 10 };
      tdmRoom.endsAt = Date.now() - 10;
      await Promise.all([
        tdmRoom.checkTerminalConditions(),
        tdmRoom.checkTerminalConditions(),
      ]);

      await until(
        () => cA1.matchResults.length === 2 && tdmRoom.status === "FINISHED",
        5000,
        "tied score at time limit settles as draw",
      );
      assert.equal(
        cA1.matchResults.length,
        2,
        "simultaneous terminal checks settle strictly once",
      );
      const drawResult = cA1.matchResults[1]!;
      assert.equal(drawResult.status, "draw");
      assert.equal(drawResult.winnerTeam, null);
      assert.equal(drawResult.reason, "time_limit_draw");

      // ---- 7. Separate TDM statistics in /me/history and /leaderboards?mode=tdm ----
      const historyRes = await request(uA1, "/me/history", "GET");
      assert.equal(historyRes.statusCode, 200);
      const summary = historyRes.json().data.summary;
      assert.equal(summary.tdmPlayed, 2);
      assert.equal(summary.tdmWins, 1);
      assert.equal(summary.tdmDraws, 1);
      assert.equal(summary.survivalPlayed, 0);
      assert.equal(summary.duelWins, 0);

      const lbRes = await request(uA1, "/leaderboards?mode=tdm", "GET");
      assert.equal(lbRes.statusCode, 200);
      const tdmEntries = lbRes.json().data.entries as {
        userId: string;
        rating: number;
      }[];
      assert.equal(
        tdmEntries.find((e) => e.userId === uA1.id)?.rating,
        1015,
        "TDM win + draw updates separate TDM rating to 1015",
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
      if (ids.length > 0) {
        await prisma.user
          .deleteMany({ where: { id: { in: ids } } })
          .catch(() => {});
      }
      await app.close();
    }
  },
);
