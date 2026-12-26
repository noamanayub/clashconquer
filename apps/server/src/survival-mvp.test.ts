import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, type Room, type SeatReservation } from "@colyseus/sdk";
import {
  CONTENT_VERSION,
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
  LobbySnapshot,
  LocationChangedEvent,
  MatchResultEvent,
  RoomSnapshot,
  WorldSnapshot,
} from "@clash/shared/multiplayer";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { LobbyRoom, PublicWorldRoom } from "./multiplayer/rooms.js";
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
  "phase 5 survival MVP: 2-10 players, concurrent private rooms, world-only survivor wait, simultaneous final batch/zero survivors, late-join & 3s delayed spectator, deadline settlement, loot cleanup & public inventory isolation",
  { timeout: 120000 },
  async () => {
    const config = readConfig({
      ...process.env,
      NODE_ENV: "test",
      GAME_PORT: "3115",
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
      let latestLobby: LobbySnapshot | null = null;
      let latestWorld: WorldSnapshot | null = null;
      let latestArena: ArenaSnapshot | null = null;
      let currentRevision = "";
      const errors: CommandError[] = [];
      const acks: CommandAck[] = [];
      const offers: DuelOfferedEvent[] = [];
      const prepares: DuelPrepareEvent[] = [];
      const locations: LocationChangedEvent[] = [];
      const arenaResults: ArenaResultEvent[] = [];
      const matchResults: MatchResultEvent[] = [];

      room.onMessage("snapshot", (s: RoomSnapshot) => {
        currentRevision = s.locationRevision;
        if (s.kind === "lobby") latestLobby = s;
        if (s.kind === "world") latestWorld = s;
        if (s.kind === "arena") latestArena = s;
      });
      room.onMessage("command.error", (e: CommandError) => errors.push(e));
      room.onMessage("command.ack", (a: CommandAck) => acks.push(a));
      room.onMessage("duel.offered", (o: DuelOfferedEvent) => offers.push(o));
      room.onMessage("duel.declined", () => {});
      room.onMessage("duel.prepare", (p: DuelPrepareEvent) => prepares.push(p));
      room.onMessage("duel.aborted", () => {});
      room.onMessage("location.changed", (loc: LocationChangedEvent) => {
        currentRevision = loc.locationRevision;
        locations.push(loc);
      });
      room.onMessage("arena.result", (res: ArenaResultEvent) =>
        arenaResults.push(res),
      );
      room.onMessage("match.result", (res: MatchResultEvent) =>
        matchResults.push(res),
      );
      room.onMessage("session.revoked", () => {});

      await until(
        () => latestLobby !== null || latestWorld !== null,
        6000,
        "initial room snapshot",
      );
      return {
        room,
        errors,
        acks,
        offers,
        prepares,
        locations,
        arenaResults,
        matchResults,
        lobby: () => latestLobby,
        world: () => latestWorld,
        arena: () => latestArena,
        rev: () => currentRevision,
      };
    }

    try {
      await app.ready();
      await multiplayer.start();

      // Register 6 accounts (A, B, C, D, E, F)
      for (let i = 0; i < 6; i++) {
        const username = `p5_${i}_${randomUUID().slice(0, 6)}`;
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
            password: "Phase-5-test-password!",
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

      const [accA, accB, accC, accD, accE, accF] = accounts as [
        Account,
        Account,
        Account,
        Account,
        Account,
        Account,
      ];

      // =========================================================================
      // 1. Seed Account A's PUBLIC inventory with a sword so we can prove
      //    private survival play never imports or modifies public inventory (D04)
      // =========================================================================
      const pubAdmitA = await request(accA, "/sessions/admit", "POST", {
        mode: "public",
        contentVersion: CONTENT_VERSION,
      });
      assert.equal(pubAdmitA.statusCode, 200);
      const pubClientA = await attach(pubAdmitA.json().data.reservation);
      const pubRoom = multiplayer.rooms.get(
        pubClientA.room.roomId,
      ) as PublicWorldRoom;
      const swordNode = RESOURCE_NODES.find(
        (n) => n.id === "node-sword-cache",
      )!;
      (
        pubRoom as unknown as {
          physics: {
            teleport: (
              id: string,
              pos: { x: number; y: number; z: number },
            ) => void;
          };
        }
      ).physics.teleport(accA.id, {
        x: swordNode.x + 0.5,
        y: 1.1,
        z: swordNode.z,
      });
      const gatherSwordReq = randomUUID();
      pubClientA.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: gatherSwordReq,
        locationRevision: pubClientA.rev(),
        entityId: swordNode.id,
        expectedInventoryRevision: 0,
      });
      await until(
        () => pubClientA.acks.some((a) => a.requestId === gatherSwordReq),
        6000,
        "A gathers public sword",
      );
      await until(() => pubClientA.world()?.inventory.items.length === 1);
      const pubSwordId = pubClientA.world()!.inventory.items[0]!.id;
      const equipSwordReq = randomUUID();
      pubClientA.room.send("equipment.set", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: equipSwordReq,
        locationRevision: pubClientA.rev(),
        equipmentSlot: "weapon",
        itemInstanceId: pubSwordId,
        expectedRevision: 1,
      });
      await until(
        () => pubClientA.acks.some((a) => a.requestId === equipSwordReq),
        6000,
        "A equips public sword",
      );
      await request(accA, "/sessions/leave", "POST");

      const publicInvBefore = (await request(accA, "/me/inventory")).json()
        .data;
      assert.equal(publicInvBefore.items.length, 1);
      assert.equal(publicInvBefore.publicEquipment.weapon, "sword");
      assert.equal(publicInvBefore.stats.attack, 22);

      // =========================================================================
      // 2. Create two independent concurrent private survival rooms:
      //    Room 1: A (host), B, C (3 active players, automatic encounters)
      //    Room 2: D (host), E (2 active players, accepted encounters)
      // =========================================================================
      const createR1 = await request(accA, "/rooms", "POST", {
        name: "Ember Survival One",
        capacity: 5,
        encounter: "automatic",
        zoneEnabled: false,
      });
      assert.equal(createR1.statusCode, 201);
      const cA = await attach(createR1.json().data.reservation);
      const codeR1 = cA.lobby()!.inviteCode;

      const joinB = await request(accB, "/rooms/join", "POST", {
        code: codeR1,
      });
      const joinC = await request(accC, "/rooms/join", "POST", {
        code: codeR1,
      });
      assert.equal(joinB.statusCode, 200);
      assert.equal(joinC.statusCode, 200);
      const cB = await attach(joinB.json().data.reservation);
      const cC = await attach(joinC.json().data.reservation);

      const createR2 = await request(accD, "/rooms", "POST", {
        name: "Ember Survival Two",
        capacity: 4,
        encounter: "accepted",
        zoneEnabled: false,
      });
      assert.equal(createR2.statusCode, 201);
      const cD = await attach(createR2.json().data.reservation);
      const codeR2 = cD.lobby()!.inviteCode;
      const joinE = await request(accE, "/rooms/join", "POST", {
        code: codeR2,
      });
      assert.equal(joinE.statusCode, 200);
      const cE = await attach(joinE.json().data.reservation);

      const room1 = multiplayer.rooms.get(cA.room.roomId) as LobbyRoom;
      const room2 = multiplayer.rooms.get(cD.room.roomId) as LobbyRoom;
      room1.survival.countdownDurationMs = 80;
      room1.survival.finalDuelWarningMs = 150;
      room1.survival.spectatorDelayMs = 120;
      room2.survival.countdownDurationMs = 80;

      // Non-host B cannot start Room 1
      const nonHostStartReq = randomUUID();
      cB.room.send("lobby.start", {
        requestId: nonHostStartReq,
        locationRevision: cB.rev(),
      });
      await until(
        () =>
          cB.errors.some(
            (e) => e.requestId === nonHostStartReq && e.code === "HOST_ONLY",
          ),
        6000,
        "non-host start rejection",
      );

      // Ready all members in Room 1 (A, B, C) and Room 2 (D, E)
      for (const client of [cA, cB, cC, cD, cE]) {
        const rReq = randomUUID();
        client.room.send("lobby.ready", {
          requestId: rReq,
          locationRevision: client.rev(),
          ready: true,
        });
        await until(() => client.acks.some((a) => a.requestId === rReq));
      }

      // Start both Room 1 and Room 2 concurrently!
      cA.room.send("lobby.start", {
        requestId: randomUUID(),
        locationRevision: cA.rev(),
      });
      cD.room.send("lobby.start", {
        requestId: randomUUID(),
        locationRevision: cD.rev(),
      });

      await until(
        () =>
          cA.world()?.survival?.status === "ACTIVE" &&
          cB.world()?.survival?.status === "ACTIVE" &&
          cC.world()?.survival?.status === "ACTIVE" &&
          cD.world()?.survival?.status === "ACTIVE" &&
          cE.world()?.survival?.status === "ACTIVE",
        6000,
        "both concurrent survival matches ACTIVE",
      );

      const match1Id = cA.world()!.survival!.matchId;
      const match2Id = cD.world()!.survival!.matchId;
      assert.notEqual(match1Id, match2Id);

      // Rules must be frozen after match start (RULES_FROZEN)
      const frozenCfgReq = randomUUID();
      cA.room.send("lobby.configure", {
        requestId: frozenCfgReq,
        locationRevision: cA.rev(),
        expectedRevision: 0,
        config: {
          name: "Mutated During Match",
          capacity: 5,
          encounter: "accepted",
          zoneEnabled: false,
        },
      });
      await until(
        () => cA.errors.some((e) => e.code === "RULES_FROZEN"),
        6000,
        "frozen rules rejection",
      );

      // Verify Account A's private match inventory is fresh and empty (no imported public sword!)
      assert.equal(cA.world()!.inventory.scope, "MATCH");
      assert.equal(cA.world()!.inventory.scopeId, match1Id);
      assert.equal(cA.world()!.inventory.items.length, 0);
      assert.equal(cA.world()!.inventory.publicEquipment.weapon, null);
      assert.deepEqual(cA.world()!.inventory.stats, { attack: 10, defense: 0 });

      // =========================================================================
      // 3. Late joiner F joins Room 1 after countdown commit -> admitted as SPECTATOR (D19)
      // =========================================================================
      const joinLateF = await request(accF, "/rooms/join", "POST", {
        code: codeR1,
      });
      assert.equal(joinLateF.statusCode, 200);
      const cF = await attach(joinLateF.json().data.reservation);
      await until(
        () => cF.world()?.survival?.role === "SPECTATOR",
        6000,
        "late joiner F assigned SPECTATOR role",
      );
      assert.equal(
        cF.world()!.survival!.aliveCount,
        3,
        "Late-join spectator must not increment aliveCount",
      );

      // Spectator F cannot send world.interact or world.input
      const specInteractReq = randomUUID();
      cF.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: specInteractReq,
        locationRevision: cF.rev(),
        entityId: "node-wood-village",
        expectedInventoryRevision: 0,
      });
      await until(
        () =>
          cF.errors.some(
            (e) =>
              e.requestId === specInteractReq &&
              e.code === "SPECTATOR_READ_ONLY",
          ),
        6000,
        "spectator interact rejection",
      );

      // =========================================================================
      // 4. World-only visible survivor (C) cannot win while A and B duel (D11, D14)
      // =========================================================================
      // Pair A and B into an arena duel in Room 1
      await room1.survival.duels.startAutomaticDuel(
        room1.members.get(accA.id)!,
        room1.members.get(accB.id)!,
      );
      await until(
        () => cA.prepares.length > 0 && cB.prepares.length > 0,
        6000,
        "A vs B duel.prepare in Room 1",
      );
      const duelAB1 = cA.prepares[cA.prepares.length - 1]!.duelId;

      cA.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: cA.rev(),
        duelId: duelAB1,
        contentVersion: CONTENT_VERSION,
      });
      cB.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: cB.rev(),
        duelId: duelAB1,
        contentVersion: CONTENT_VERSION,
      });

      await until(
        () => cA.arena()?.duelId === duelAB1 && cB.arena()?.duelId === duelAB1,
        6000,
        "A vs B arena active in Room 1",
      );

      // While A and B are dueling, C is the only visible player in the world,
      // but aliveCount MUST remain 3 and match status MUST remain ACTIVE!
      room1.sendSnapshots();
      await sleep(80);
      assert.equal(cC.world()!.survival!.status, "ACTIVE");
      assert.equal(
        cC.world()!.survival!.aliveCount,
        3,
        "Contestants in child arena must still count as alive",
      );
      assert.equal(cC.world()!.survival!.activeArenaCount, 1);
      assert.equal(cC.matchResults.length, 0);

      // Spectator F selects A to spectate -> after spectatorDelayMs (120ms), receives delayed arena projection
      const specSelectReq = randomUUID();
      cF.room.send("spectate.select", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: specSelectReq,
        locationRevision: cF.rev(),
        participantId: accA.id,
      });
      await until(
        () =>
          cF.acks.some((a) => a.requestId === specSelectReq) &&
          cF.world()?.spectatorProjection?.mode === "arena",
        6000,
        "spectator F delayed arena view",
      );
      assert.equal(cF.world()!.inventory.items.length, 0);

      // Helper for arena input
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
          locationRevision: c.rev(),
          duelId,
          inputSeq: nextSeq,
          input: { ...NEUTRAL_ARENA_INPUT, ...input },
        });
      };

      // A defeats B in Room 1's first duel
      const sessionAB1 = room1.survival.duels.duels.get(duelAB1)!;
      sessionAB1.sim.fighters[0].x = -0.4;
      sessionAB1.sim.fighters[1].x = 0.4;
      sessionAB1.sim.fighters[1].hp = 4;
      sendArenaInput(cA, duelAB1, { punch: true });

      await until(
        () =>
          cA.arenaResults.length === 1 &&
          cB.world()?.survival?.role === "ELIMINATED" &&
          cA.world()?.survival?.aliveCount === 2,
        6000,
        "B eliminated and A returned to survival world",
      );

      // Eliminated B cannot perform gameplay actions
      const elimMoveReq = randomUUID();
      cB.room.send("inventory.move", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: elimMoveReq,
        locationRevision: cB.rev(),
        fromSlot: 0,
        toSlot: 1,
        quantity: 1,
        expectedRevision: 0,
      });
      await until(
        () =>
          cB.errors.some(
            (e) =>
              e.requestId === elimMoveReq && e.code === "SPECTATOR_READ_ONLY",
          ),
        6000,
        "eliminated player read-only enforcement",
      );

      // =========================================================================
      // 5. Last 2 survivors (A and C) in automatic mode auto-pair after final-duel warning (D17)
      // =========================================================================
      for (const uid of [accA.id, accC.id]) {
        const l = room1.members.get(uid);
        if (l) l.returnImmuneUntil = null;
      }
      await until(
        () => cA.prepares.length === 2 && cC.prepares.length === 1,
        6000,
        "automatic final duel pairing between last 2 survivors A and C",
      );
      const finalDuelAC = cA.prepares[cA.prepares.length - 1]!.duelId;
      cA.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: cA.rev(),
        duelId: finalDuelAC,
        contentVersion: CONTENT_VERSION,
      });
      cC.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: cC.rev(),
        duelId: finalDuelAC,
        contentVersion: CONTENT_VERSION,
      });
      await until(
        () =>
          cA.arena()?.duelId === finalDuelAC &&
          cC.arena()?.duelId === finalDuelAC,
        6000,
        "final arena A vs C started",
      );

      const sessionAC = room1.survival.duels.duels.get(finalDuelAC)!;
      sessionAC.sim.fighters[0].x = -0.4;
      sessionAC.sim.fighters[1].x = 0.4;
      const fighterC = sessionAC.sim.fighters.find(
        (f) => f.userId === accC.id,
      )!;
      fighterC.hp = 4;
      sendArenaInput(cA, finalDuelAC, { punch: true });

      await until(
        () => cA.matchResults.length === 1 && cB.matchResults.length === 1,
        6000,
        "Room 1 match.result delivered",
      );
      const r1Result = cA.matchResults[0]!;
      assert.equal(r1Result.matchId, match1Id);
      assert.equal(r1Result.status, "winner");
      assert.equal(r1Result.winnerId, accA.id);
      assert.equal(r1Result.reason, "last_survivor");
      assert.equal(
        r1Result.standings.find((s) => s.userId === accA.id)?.placement,
        1,
      );
      assert.equal(
        r1Result.standings.find((s) => s.userId === accC.id)?.placement,
        2,
      );
      assert.equal(
        r1Result.standings.find((s) => s.userId === accB.id)?.placement,
        3,
      );

      // =========================================================================
      // 6. Room 2: Both final fighters disconnect & expire -> zero survivors -> NO WINNER (D12, D14)
      // =========================================================================
      await room2.survival.duels.startAutomaticDuel(
        room2.members.get(accD.id)!,
        room2.members.get(accE.id)!,
      );
      await until(
        () => cD.prepares.length === 1 && cE.prepares.length === 1,
        6000,
        "D vs E prepare in Room 2",
      );
      const duelDE = cD.prepares[0]!.duelId;
      cD.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: cD.rev(),
        duelId: duelDE,
        contentVersion: CONTENT_VERSION,
      });
      cE.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: cE.rev(),
        duelId: duelDE,
        contentVersion: CONTENT_VERSION,
      });
      await until(
        () => cD.arena()?.duelId === duelDE && cE.arena()?.duelId === duelDE,
        6000,
        "D vs E arena started in Room 2",
      );

      room2.survival.duels.arenaReconnectSeconds = 0.12;
      room2.survival.duels.handleMemberDropped(room2.members.get(accD.id)!);
      room2.survival.duels.handleMemberDropped(room2.members.get(accE.id)!);

      await until(
        () => cD.matchResults.length === 1,
        6000,
        "Room 2 double-forfeit no_winner match.result",
      );
      const r2Result = cD.matchResults[0]!;
      assert.equal(r2Result.matchId, match2Id);
      assert.equal(r2Result.status, "no_winner");
      assert.equal(r2Result.reason, "all_eliminated");
      assert.equal(r2Result.winnerId, null);

      // =========================================================================
      // 7. Reset Room 1 to LOBBY, gather match loot, test 15-minute deadline settlement & loot cleanup
      // =========================================================================
      await request(accF, "/sessions/leave", "POST");
      const resetReq = randomUUID();
      cA.room.send("lobby.reset", {
        requestId: resetReq,
        locationRevision: cA.rev(),
      });
      await until(
        () =>
          cA.acks.some((a) => a.requestId === resetReq) &&
          cA.lobby()?.matchStatus === "LOBBY",
        6000,
        "Room 1 reset to LOBBY",
      );

      // Ready A, B, C for Match #2 in Room 1
      for (const client of [cA, cB, cC]) {
        const rReq = randomUUID();
        client.room.send("lobby.ready", {
          requestId: rReq,
          locationRevision: client.rev(),
          ready: true,
        });
        await until(() => client.acks.some((a) => a.requestId === rReq));
      }
      cA.room.send("lobby.start", {
        requestId: randomUUID(),
        locationRevision: cA.rev(),
      });
      await until(
        () =>
          cA.world()?.survival?.status === "ACTIVE" &&
          cA.world()?.survival?.matchId !== match1Id,
        6000,
        "Room 1 second match ACTIVE with fresh matchId",
      );
      const match1NextId = cA.world()!.survival!.matchId;

      // C gathers wood in Match #2 so we can verify match loot is erased on match end
      const woodNode = RESOURCE_NODES.find(
        (n) => n.id === "node-wood-village",
      )!;
      room1.survival.physics.teleport(accC.id, {
        x: woodNode.x + 0.5,
        y: 1.1,
        z: woodNode.z,
      });
      const gatherWoodC = randomUUID();
      cC.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: gatherWoodC,
        locationRevision: cC.rev(),
        entityId: woodNode.id,
        expectedInventoryRevision: 0,
      });
      await until(
        () => cC.acks.some((a) => a.requestId === gatherWoodC),
        6000,
        "C gathers match wood",
      );

      // Trigger 15-minute deadline settlement while A (100 HP), B (70 HP), C (85 HP) are alive
      room1.members.get(accB.id)!.vitals.hp = 70;
      room1.members.get(accC.id)!.vitals.hp = 85;
      await room1.survival.enterDeadlineSettlement();

      await until(
        () => cA.matchResults.length === 2,
        6000,
        "deadline settlement match.result",
      );
      const deadlineRes = cA.matchResults[1]!;
      assert.equal(deadlineRes.matchId, match1NextId);
      assert.equal(deadlineRes.status, "winner");
      assert.equal(deadlineRes.reason, "deadline_settlement");
      assert.equal(
        deadlineRes.winnerId,
        accA.id,
        "Highest HP survivor A must win deadline settlement",
      );

      // Verify match loot containers for match1Id and match1NextId were erased on match completion
      const remainingMatchContainers = await prisma.inventoryContainer.count({
        where: {
          scope: "MATCH",
          scopeId: { in: [match1Id, match1NextId, match2Id] },
        },
      });
      assert.equal(
        remainingMatchContainers,
        0,
        "Per-match inventory containers must be expired and erased when match finishes",
      );

      // =========================================================================
      // 8. Verify Account A's PUBLIC inventory is completely untouched & history endpoints work
      // =========================================================================
      const publicInvAfter = (await request(accA, "/me/inventory")).json().data;
      assert.equal(publicInvAfter.items.length, 1);
      assert.equal(publicInvAfter.items[0].id, pubSwordId);
      assert.equal(publicInvAfter.publicEquipment.weapon, "sword");
      assert.equal(publicInvAfter.stats.attack, 22);

      const matchResHttp = await request(
        accA,
        `/matches/${match1Id}/results`,
      );
      assert.equal(matchResHttp.statusCode, 200);
      assert.equal(matchResHttp.json().data.winnerId, accA.id);
      assert.equal(matchResHttp.json().data.standings.length, 4); // A, B, C + spectator F

      const historyHttp = await request(accA, "/me/history");
      assert.equal(historyHttp.statusCode, 200);
      assert.equal(historyHttp.json().data.summary.survivalPlayed, 2);
      assert.equal(historyHttp.json().data.summary.survivalWins, 2);
      assert.ok(historyHttp.json().data.matches.length >= 2);

      for (const acc of [accA, accB, accC, accD, accE]) {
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
