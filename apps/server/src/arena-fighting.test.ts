import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, type Room, type SeatReservation } from "@colyseus/sdk";
import {
  CONTENT_VERSION,
  DUEL_WIN_XP,
  INITIAL_VITALS,
  NEUTRAL_ARENA_INPUT,
  PROTOCOL_VERSION,
  RESOURCE_NODES,
  type ArenaControlInput,
} from "@clash/shared";
import type {
  ArenaResultEvent,
  ArenaSnapshot,
  CommandAck,
  CommandError,
  DuelOfferedEvent,
  DuelPrepareEvent,
  LocationChangedEvent,
  RoomSnapshot,
  WorldSnapshot,
} from "@clash/shared/multiplayer";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { PublicWorldRoom } from "./multiplayer/rooms.js";
import { emptyBag } from "./test-bag.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(
  predicate: () => boolean,
  timeout = 8000,
  label = "condition",
) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout)
      throw new Error(`Timed out waiting for ${label}`);
    await sleep(20);
  }
}

test(
  "phase 4 arena fighting: challenge race, readiness abort, world isolation, 60Hz combat/block/dodge/combo, concurrent arenas, disconnect forfeit/no-contest, outbox reconciliation & 3/day XP cap",
  { timeout: 120000 },
  async () => {
    const config = readConfig({
      ...process.env,
      NODE_ENV: "test",
      GAME_PORT: "3114",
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
      let latestWorld: WorldSnapshot | null = null;
      let latestArena: ArenaSnapshot | null = null;
      const errors: CommandError[] = [];
      const acks: CommandAck[] = [];
      const offers: DuelOfferedEvent[] = [];
      const prepares: DuelPrepareEvent[] = [];
      const aborted: { duelId: string; reason: string }[] = [];
      const locations: LocationChangedEvent[] = [];
      const results: ArenaResultEvent[] = [];

      room.onMessage("snapshot", (s: RoomSnapshot) => {
        if (s.kind === "world") latestWorld = s;
        if (s.kind === "arena") latestArena = s;
      });
      room.onMessage("command.error", (e: CommandError) => errors.push(e));
      room.onMessage("command.ack", (a: CommandAck) => acks.push(a));
      room.onMessage("duel.offered", (o: DuelOfferedEvent) => offers.push(o));
      room.onMessage("duel.declined", () => {});
      room.onMessage("duel.prepare", (p: DuelPrepareEvent) => prepares.push(p));
      room.onMessage("duel.aborted", (ab: { duelId: string; reason: string }) =>
        aborted.push(ab),
      );
      room.onMessage("location.changed", (loc: LocationChangedEvent) =>
        locations.push(loc),
      );
      room.onMessage("arena.result", (res: ArenaResultEvent) =>
        results.push(res),
      );
      room.onMessage("session.revoked", () => {});

      await until(() => latestWorld !== null, 6000, "initial world snapshot");
      return {
        room,
        errors,
        acks,
        offers,
        prepares,
        aborted,
        locations,
        results,
        world: () => latestWorld!,
        arena: () => latestArena,
        clearArena: () => {
          latestArena = null;
        },
        currentRevision: () =>
          locations.length > 0
            ? locations[locations.length - 1].locationRevision
            : latestWorld!.locationRevision,
      };
    }

    try {
      await app.ready();
      await multiplayer.start();

      for (let i = 0; i < 4; i++) {
        const username = `p4_${i}_${randomUUID().slice(0, 6)}`;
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
            password: "Phase-4-test-password!",
          },
        });
        assert.equal(response.statusCode, 201, response.body);
        for (const c of response.cookies) cookies[c.name] = c.value;
        const data = response.json().data;
        ids.push(data.profile.id);
        await emptyBag(prisma, data.profile.id);
        accounts.push({
          id: data.profile.id,
          username,
          cookies,
          csrf: data.csrf,
        });
      }

      const [accA, accB, accC, accD] = accounts;
      const admissions = await Promise.all(
        accounts.map((acc) =>
          request(acc, "/sessions/admit", "POST", {
            mode: "public",
            contentVersion: CONTENT_VERSION,
          }),
        ),
      );
      for (const adm of admissions) assert.equal(adm.statusCode, 200);

      const [clientA, clientB, clientC, clientD] = await Promise.all(
        admissions.map((adm) => attach(adm.json().data.reservation)),
      );
      const room = multiplayer.rooms.get(
        clientA.room.roomId,
      ) as PublicWorldRoom;
      const physics = (
        room as unknown as {
          physics: {
            teleport: (
              id: string,
              pos: { x: number; y: number; z: number },
            ) => void;
          };
        }
      ).physics;

      // Position all 4 players near village center (within 6.5m challenge range)
      const clusterPlayers = () => {
        physics.teleport(accA.id, { x: -1.2, y: 1.1, z: 12 });
        physics.teleport(accB.id, { x: 1.2, y: 1.1, z: 12 });
        physics.teleport(accC.id, { x: -1.2, y: 1.1, z: 14 });
        physics.teleport(accD.id, { x: 1.2, y: 1.1, z: 14 });
        for (const acc of accounts) {
          const lease = room.members.get(acc.id);
          if (lease) lease.returnImmuneUntil = null;
        }
      };
      clusterPlayers();
      room.sendSnapshots();

      // =========================================================================
      // 1. A->B versus C->A challenge race & pre-start readiness timeout abort
      // =========================================================================
      const chReqAB = randomUUID();
      const chReqCA = randomUUID();
      clientA.room.send("duel.challenge", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: chReqAB,
        locationRevision: clientA.currentRevision(),
        targetUserId: accB.id,
      });
      clientC.room.send("duel.challenge", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: chReqCA,
        locationRevision: clientC.currentRevision(),
        targetUserId: accA.id,
      });
      await until(
        () =>
          clientB.offers.some((o) => o.challengerId === accA.id) &&
          clientA.offers.some((o) => o.challengerId === accC.id),
        6000,
        "both challenge offers delivered",
      );

      const offerAB = clientB.offers.find((o) => o.challengerId === accA.id)!;
      const offerCA = clientA.offers.find((o) => o.challengerId === accC.id)!;

      // Configure a fast 300ms readiness timeout to test pre-start abort when one seat fails to load
      room.duels.prepareTimeoutMs = 300;

      // B accepts A->B and A accepts C->A concurrently
      const respReqB = randomUUID();
      const respReqA = randomUUID();
      clientB.room.send("duel.respond", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: respReqB,
        locationRevision: clientB.currentRevision(),
        challengeId: offerAB.challengeId,
        accept: true,
      });
      clientA.room.send("duel.respond", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: respReqA,
        locationRevision: clientA.currentRevision(),
        challengeId: offerCA.challengeId,
        accept: true,
      });

      await until(
        () =>
          (clientB.acks.some((a) => a.requestId === respReqB) ||
            clientB.errors.some((e) => e.requestId === respReqB)) &&
          (clientA.acks.some((a) => a.requestId === respReqA) ||
            clientA.errors.some((e) => e.requestId === respReqA)),
        6000,
        "serialized race resolution",
      );

      const abWonRace = clientB.acks.some((a) => a.requestId === respReqB);
      const caWonRace = clientA.acks.some((a) => a.requestId === respReqA);
      assert.notEqual(
        abWonRace,
        caWonRace,
        "Parent queue must serialize A->B vs C->A so exactly one reservation commits",
      );
      assert.equal(abWonRace, true);
      assert.ok(
        clientA.errors.some(
          (e) => e.requestId === respReqA && e.code === "PLAYER_BUSY",
        ),
        "Losing conflicting challenge acceptance must be rejected with PLAYER_BUSY",
      );

      await until(
        () => clientA.prepares.length === 1 && clientB.prepares.length === 1,
        6000,
        "duel.prepare events for A and B",
      );
      const firstDuelId = clientA.prepares[0].duelId;

      // Only A sends arena.ready; B never sends arena.ready before the 300ms deadline
      const readyReqA1 = randomUUID();
      clientA.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: readyReqA1,
        locationRevision: clientA.currentRevision(),
        duelId: firstDuelId,
        contentVersion: CONTENT_VERSION,
      });
      await until(
        () =>
          clientA.aborted.some((ab) => ab.duelId === firstDuelId) &&
          clientB.aborted.some((ab) => ab.duelId === firstDuelId),
        6000,
        "pre-start readiness timeout abort",
      );

      // Late readiness from B after abort must be rejected with TRANSFER_INACTIVE
      const lateReadyB = randomUUID();
      clientB.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: lateReadyB,
        locationRevision: clientB.currentRevision(),
        duelId: firstDuelId,
        contentVersion: CONTENT_VERSION,
      });
      await until(
        () =>
          clientB.errors.some(
            (e) => e.requestId === lateReadyB && e.code === "TRANSFER_INACTIVE",
          ),
        6000,
        "late readiness rejection",
      );

      const abortedTransfer = await prisma.duelTransfer.findUniqueOrThrow({
        where: { duelId: firstDuelId },
      });
      assert.equal(abortedTransfer.state, "ABORTED");
      assert.equal(room.members.get(accA.id)?.locationState, "WORLD");
      assert.equal(room.members.get(accB.id)?.locationState, "WORLD");
      assert.equal(room.members.get(accA.id)?.inventory.locked, false);

      // Restore normal 10s prepare timeout
      room.duels.prepareTimeoutMs = 10000;

      // =========================================================================
      // 2. Give B an item and damage A to 65 HP in the world before their duel
      // =========================================================================
      const woodNode = RESOURCE_NODES.find(
        (n) => n.id === "node-wood-village",
      )!;
      physics.teleport(accB.id, {
        x: woodNode.x + 0.5,
        y: 1.1,
        z: woodNode.z,
      });
      const gatherReqB = randomUUID();
      clientB.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: gatherReqB,
        locationRevision: clientB.currentRevision(),
        entityId: woodNode.id,
        expectedInventoryRevision: 0,
      });
      await until(
        () => clientB.acks.some((a) => a.requestId === gatherReqB),
        6000,
        "B gathers wood before duel",
      );
      await until(() => clientB.world().inventory.items.length === 1);

      // Damage A in the world to 65 HP so we can verify winner pre-duel vital restoration (D09)
      room.applyWorldDamage(accA.id, 35);
      await until(() => clientA.world().vitals.hp === 65);

      clusterPlayers();
      room.sendSnapshots();

      // =========================================================================
      // 3. Start two concurrent independent arenas: (A vs B) and (C vs D)
      //    Verify world absence, locked inventory rejection, block/dodge/3-hit combo
      // =========================================================================
      async function startDuelBetween(
        challengerClient: Awaited<ReturnType<typeof attach>>,
        challengerAcc: Account,
        targetClient: Awaited<ReturnType<typeof attach>>,
        targetAcc: Account,
      ): Promise<string> {
        await until(
          () => {
            const lA = room.members.get(challengerAcc.id);
            const lB = room.members.get(targetAcc.id);
            return (
              lA?.locationState === "WORLD" &&
              lB?.locationState === "WORLD" &&
              challengerClient.currentRevision() === lA.generation &&
              targetClient.currentRevision() === lB.generation
            );
          },
          6000,
          `both ${challengerAcc.username} and ${targetAcc.username} synced in WORLD`,
        );
        clusterPlayers();
        challengerClient.clearArena();
        targetClient.clearArena();
        const prevOffers = targetClient.offers.length;
        const prevPrepA = challengerClient.prepares.length;
        const prevPrepB = targetClient.prepares.length;

        const chReq = randomUUID();
        challengerClient.room.send("duel.challenge", {
          protocolVersion: PROTOCOL_VERSION,
          requestId: chReq,
          locationRevision: challengerClient.currentRevision(),
          targetUserId: targetAcc.id,
        });
        await until(
          () => targetClient.offers.length > prevOffers,
          6000,
          `challenge offer ${challengerAcc.username}->${targetAcc.username}`,
        );
        const offer = targetClient.offers[targetClient.offers.length - 1];

        const respReq = randomUUID();
        targetClient.room.send("duel.respond", {
          protocolVersion: PROTOCOL_VERSION,
          requestId: respReq,
          locationRevision: targetClient.currentRevision(),
          challengeId: offer.challengeId,
          accept: true,
        });
        await until(
          () =>
            challengerClient.prepares.length > prevPrepA &&
            targetClient.prepares.length > prevPrepB,
          6000,
          `duel.prepare ${challengerAcc.username} vs ${targetAcc.username}`,
        );
        const duelId =
          challengerClient.prepares[challengerClient.prepares.length - 1]
            .duelId;

        challengerClient.room.send("arena.ready", {
          protocolVersion: PROTOCOL_VERSION,
          requestId: randomUUID(),
          locationRevision: challengerClient.currentRevision(),
          duelId,
          contentVersion: CONTENT_VERSION,
        });
        targetClient.room.send("arena.ready", {
          protocolVersion: PROTOCOL_VERSION,
          requestId: randomUUID(),
          locationRevision: targetClient.currentRevision(),
          duelId,
          contentVersion: CONTENT_VERSION,
        });

        await until(
          () =>
            challengerClient.arena()?.duelId === duelId &&
            targetClient.arena()?.duelId === duelId,
          6000,
          `arena start ${challengerAcc.username} vs ${targetAcc.username}`,
        );
        return duelId;
      }

      const duelABId = await startDuelBetween(clientA, accA, clientB, accB);

      // Before C and D enter their own duel, verify bystander C cannot see A or B in world.players (D11)
      room.sendSnapshots();
      await sleep(75);
      const bystanderPeers = clientC.world().players.map((p) => p.id);
      assert.equal(
        bystanderPeers.includes(accA.id),
        false,
        "Dueling fighter A must be absent from interactive world players list",
      );
      assert.equal(
        bystanderPeers.includes(accB.id),
        false,
        "Dueling fighter B must be absent from interactive world players list",
      );

      // Verify inventory mutation while in arena is rejected with INVENTORY_LOCKED
      const lockedMoveReq = randomUUID();
      clientB.room.send("inventory.move", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: lockedMoveReq,
        locationRevision: clientB.currentRevision(),
        fromSlot: 0,
        toSlot: 5,
        quantity: 1,
        expectedRevision: clientB.world().inventory.revision,
      });
      await until(
        () =>
          clientB.errors.some(
            (e) =>
              e.requestId === lockedMoveReq && e.code === "INVENTORY_LOCKED",
          ),
        6000,
        "locked inventory rejection during arena fight",
      );

      // Now start a second concurrent arena (C vs D) while (A vs B) is fighting!
      const duelCDId = await startDuelBetween(clientC, accC, clientD, accD);
      assert.notEqual(duelABId, duelCDId);
      assert.equal(room.duels.duels.size, 2);

      // Helper to send arena inputs with incrementing sequence numbers
      const seqMap = new Map<string, number>();
      const sendArenaInput = (
        c: Awaited<ReturnType<typeof attach>>,
        duelId: string,
        input: Partial<ArenaControlInput>,
      ) => {
        const nextSeq = (seqMap.get(`${c.room.sessionId}:${duelId}`) ?? 0) + 1;
        seqMap.set(`${c.room.sessionId}:${duelId}`, nextSeq);
        c.room.send("arena.input", {
          protocolVersion: PROTOCOL_VERSION,
          locationRevision: c.currentRevision(),
          duelId,
          inputSeq: nextSeq,
          input: { ...NEUTRAL_ARENA_INPUT, ...input },
        });
      };

      // Move A and B together into melee range in Arena 1, and move C and D together in Arena 2
      sendArenaInput(clientA, duelABId, { horizontalAxis: 1 });
      sendArenaInput(clientB, duelABId, { horizontalAxis: -1 });
      sendArenaInput(clientC, duelCDId, { horizontalAxis: 1 });
      sendArenaInput(clientD, duelCDId, { horizontalAxis: -1 });

      await until(
        () => {
          const s1 = clientA.arena()?.state;
          const s2 = clientC.arena()?.state;
          return (
            !!s1 &&
            !!s2 &&
            Math.abs(s1.fighters[0].x - s1.fighters[1].x) <= 1.25 &&
            Math.abs(s2.fighters[0].x - s2.fighters[1].x) <= 1.25
          );
        },
        6000,
        "A/B and C/D in melee range",
      );

      sendArenaInput(clientA, duelABId, { horizontalAxis: 0 });
      sendArenaInput(clientB, duelABId, { horizontalAxis: 0 });
      sendArenaInput(clientC, duelCDId, { horizontalAxis: 0 });
      sendArenaInput(clientD, duelCDId, { horizontalAxis: 0 });

      // Test frontal block in Arena 1: B holds block while A punches -> 0 HP lost by B
      const hpBeforeBlock = clientA.arena()!.state.fighters[1].hp;
      sendArenaInput(clientB, duelABId, { block: true });
      await sleep(35);
      sendArenaInput(clientA, duelABId, { punch: true });
      await sleep(380);
      sendArenaInput(clientB, duelABId, { block: false });
      assert.equal(
        clientA.arena()!.state.fighters[1].hp,
        hpBeforeBlock,
        "Frontal block must mitigate 100% of starter melee HP damage",
      );

      // Test 3-hit combo chain (punch -> punch2 -> combo_kick) in Arena 1
      sendArenaInput(clientA, duelABId, { punch: true });
      await sleep(130);
      sendArenaInput(clientA, duelABId, { punch: true });
      await sleep(130);
      sendArenaInput(clientA, duelABId, { kick: true });
      await until(
        () => (clientA.arena()?.state.fighters[1].hp ?? 100) < hpBeforeBlock,
        6000,
        "combo damage applied to B",
      );

      // Finish both concurrent duels (A defeats B in Arena 1; C defeats D in Arena 2)
      const prevResultsA = clientA.results.length;
      const prevResultsC = clientC.results.length;
      while (
        clientA.results.length === prevResultsA ||
        clientC.results.length === prevResultsC
      ) {
        if (clientA.results.length === prevResultsA) {
          sendArenaInput(clientA, duelABId, { horizontalAxis: 1, punch: true });
          await sleep(110);
          sendArenaInput(clientA, duelABId, { horizontalAxis: 1, kick: true });
        }
        if (clientC.results.length === prevResultsC) {
          sendArenaInput(clientC, duelCDId, { horizontalAxis: 1, punch: true });
          await sleep(110);
          sendArenaInput(clientC, duelCDId, { horizontalAxis: 1, kick: true });
        }
        await sleep(90);
      }

      const resAB1 = clientA.results[clientA.results.length - 1]!;
      const resCD1 = clientC.results[clientC.results.length - 1]!;
      assert.equal(resAB1.winnerId, accA.id);
      assert.equal(resAB1.loserId, accB.id);
      assert.equal(resAB1.reason, "ko");
      assert.equal(resAB1.rewardStatus, "committed");
      assert.equal(resAB1.xpGranted, DUEL_WIN_XP);

      assert.equal(resCD1.winnerId, accC.id);
      assert.equal(resCD1.loserId, accD.id);
      assert.equal(resCD1.reason, "ko");
      assert.equal(resCD1.xpGranted, DUEL_WIN_XP);

      // Wait for world snapshots after return
      await until(
        () =>
          clientA.world().locationState === "WORLD" &&
          clientB.world().locationState === "WORLD" &&
          clientA.world().progression?.xp === DUEL_WIN_XP,
        6000,
        "A and B returned to WORLD",
      );

      // D09: Returning winner A restores pre-duel world HP (65 HP); public loser B respawns full (100 HP) with all items kept!
      assert.equal(
        clientA.world().vitals.hp,
        65,
        "Winner must restore pre-duel world vitals (65 HP)",
      );
      assert.equal(
        clientB.world().vitals.hp,
        INITIAL_VITALS.hp,
        "Public loser must respawn at full vitals (100 HP)",
      );
      assert.equal(
        clientB.world().inventory.items.length,
        1,
        "Public loser must retain all public inventory items",
      );
      assert.equal(clientB.world().inventory.locked, false);

      // =========================================================================
      // 4. 3/day repeat-pair XP cap verification (wins 2 and 3 grant 10 XP; win 4 grants 0 XP)
      // =========================================================================
      for (let winNum = 2; winNum <= 4; winNum++) {
        clusterPlayers();
        const duelId = await startDuelBetween(clientA, accA, clientB, accB);
        const duelSession = room.duels.duels.get(duelId)!;
        // Fast-forward to KO on next 60 Hz step
        duelSession.sim.fighters[0].x = -0.4;
        duelSession.sim.fighters[1].x = 0.4;
        duelSession.sim.fighters[1].hp = 4;
        const countBefore = clientA.results.length;
        sendArenaInput(clientA, duelId, { punch: true });
        await until(
          () => clientA.results.length > countBefore,
          6000,
          `pair win #${winNum}`,
        );
        const outcome = clientA.results[clientA.results.length - 1]!;
        if (winNum <= 3) {
          assert.equal(outcome.xpGranted, DUEL_WIN_XP);
        } else {
          assert.equal(
            outcome.xpGranted,
            0,
            "4th win against the same opponent within 24h must grant 0 XP (3/day cap)",
          );
        }
      }
      await until(() => clientA.world().progression?.xp === 30);

      // =========================================================================
      // 5. 10s Arena disconnect grace (reconnect vs forfeit vs double-disconnect no-contest)
      // =========================================================================
      clusterPlayers();
      const forfeitDuelId = await startDuelBetween(clientA, accA, clientB, accB);
      const leaseB = room.members.get(accB.id)!;

      // B drops briefly and reconnects within the grace window -> duel continues
      room.duels.handleMemberDropped(leaseB);
      assert.equal(
        room.duels.duels.get(forfeitDuelId)?.sim.fighters[1].connected,
        false,
      );
      room.duels.handleMemberReconnected(leaseB);
      assert.equal(
        room.duels.duels.get(forfeitDuelId)?.sim.fighters[1].connected,
        true,
      );

      // Now B drops and exceeds the arena grace window -> B forfeits, A wins with 0 XP
      room.duels.arenaReconnectSeconds = 0.15;
      const beforeForfeitCount = clientA.results.length;
      room.duels.handleMemberDropped(leaseB);
      await until(
        () => clientA.results.length > beforeForfeitCount,
        6000,
        "disconnect grace expiry forfeit",
      );
      const forfeitResult = clientA.results[clientA.results.length - 1]!;
      assert.equal(forfeitResult.reason, "forfeit");
      assert.equal(forfeitResult.winnerId, accA.id);
      assert.equal(forfeitResult.loserId, accB.id);
      assert.equal(forfeitResult.xpGranted, 0);

      // Double-disconnect expiry -> public no-contest (winnerId: null, loserId: null)
      clusterPlayers();
      await startDuelBetween(clientC, accC, clientD, accD);
      const beforeNoContestCount = clientC.results.length;
      room.duels.handleMemberDropped(room.members.get(accC.id)!);
      room.duels.handleMemberDropped(room.members.get(accD.id)!);
      await until(
        () => clientC.results.length > beforeNoContestCount,
        6000,
        "double-disconnect no-contest",
      );
      const noContestResult = clientC.results[clientC.results.length - 1]!;
      assert.equal(noContestResult.reason, "no_contest");
      assert.equal(noContestResult.winnerId, null);
      assert.equal(noContestResult.loserId, null);
      assert.equal(noContestResult.xpGranted, 0);
      room.duels.arenaReconnectSeconds = 10;

      // =========================================================================
      // 6. Simulated DB failure during outcome persistence & idempotent outbox reconciliation
      // =========================================================================
      clusterPlayers();
      const outboxDuelId = await startDuelBetween(clientA, accA, clientC, accC);
      room.duels.simulateOutcomeDbFailure = true;

      const outboxSession = room.duels.duels.get(outboxDuelId)!;
      outboxSession.sim.fighters[0].x = -0.4;
      outboxSession.sim.fighters[1].x = 0.4;
      outboxSession.sim.fighters[1].hp = 4;

      const resultsBeforePending = clientA.results.length;
      sendArenaInput(clientA, outboxDuelId, { punch: true });
      await until(
        () => clientA.results.length > resultsBeforePending,
        6000,
        "pending arena.result on DB outage",
      );
      const pendingEvt = clientA.results[clientA.results.length - 1]!;
      assert.equal(pendingEvt.rewardStatus, "pending");

      // Unsettled results must block new duels (OUTCOME_PENDING)
      const blockedChallengeReq = randomUUID();
      clientA.room.send("duel.challenge", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: blockedChallengeReq,
        locationRevision: clientA.currentRevision(),
        targetUserId: accD.id,
      });
      await until(
        () =>
          clientA.errors.some(
            (e) =>
              e.requestId === blockedChallengeReq &&
              (e.code === "PLAYER_BUSY" || e.code === "OUTCOME_PENDING"),
          ),
        6000,
        "new duel blocked while outcome is unsettled",
      );

      // Restore DB and run reconciliation twice -> outcome commits and grants XP once
      room.duels.simulateOutcomeDbFailure = false;
      await room.duels.reconcilePending();
      await room.duels.reconcilePending();

      await until(
        () =>
          clientA.results.some(
            (r) =>
              r.duelId === outboxDuelId && r.rewardStatus === "committed",
          ),
        6000,
        "reconciled committed arena.result",
      );
      const committedEvt = clientA.results.find(
        (r) => r.duelId === outboxDuelId && r.rewardStatus === "committed",
      )!;
      assert.equal(committedEvt.xpGranted, DUEL_WIN_XP);

      const grantRows = await prisma.rewardGrant.findMany({
        where: { outcomeId: committedEvt.outcomeId },
      });
      assert.equal(
        grantRows.length,
        1,
        "Reconciliation replay must grant XP exactly once",
      );
      assert.equal(grantRows[0]!.amount, DUEL_WIN_XP);

      // =========================================================================
      // 7. 50 / 100 / 150ms RTT cohort measurement & 60 Hz step budget
      // =========================================================================
      clusterPlayers();
      const rttDuelId = await startDuelBetween(clientB, accB, clientD, accD);
      const stepSamples: number[] = [];
      for (const rttMs of [50, 100, 150]) {
        await sleep(rttMs / 2);
        const t0 = performance.now();
        sendArenaInput(clientB, rttDuelId, { horizontalAxis: 1, punch: true });
        room.duels.stepArenas();
        stepSamples.push(performance.now() - t0);
        await sleep(rttMs / 2);
      }
      const maxStepMs = Math.max(...stepSamples);
      assert.ok(
        maxStepMs < 15,
        `60 Hz arena step must remain well within frame budget (measured max ${maxStepMs.toFixed(2)}ms)`,
      );

      for (const acc of accounts) {
        await request(acc, "/sessions/leave", "POST");
      }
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
