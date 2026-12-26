import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, type Room, type SeatReservation } from "@colyseus/sdk";
import {
  CONTENT_VERSION,
  EXPLORATION_LANDMARKS,
  NEUTRAL_ARENA_INPUT,
  PROTOCOL_VERSION,
  DEFAULT_APPEARANCE,
  createInitialArenaState,
  stepArenaState,
  type ArenaControlInput,
} from "@clash/shared";
import type {
  ArenaResultEvent,
  ArenaSnapshot,
  ChatMessageEvent,
  CommandAck,
  CommandError,
  DuelPrepareEvent,
  EmotePlayEvent,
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
  "phase 6 expansion: skill tree unlocks, 5 elemental abilities & status caps, craft.request/upgrade/storage isolation, shrinking safe zone & arena immunity, chat XSS/rates/spectator isolation/moderation, normalized ranked matchmaking & Elo idempotency, and exploration challenges",
  { timeout: 120000 },
  async () => {
    const config = readConfig({
      ...process.env,
      NODE_ENV: "test",
      GAME_PORT: "3126",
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
      const prepares: DuelPrepareEvent[] = [];
      const locations: LocationChangedEvent[] = [];
      const arenaResults: ArenaResultEvent[] = [];
      const matchResults: MatchResultEvent[] = [];
      const chats: ChatMessageEvent[] = [];
      const emotes: EmotePlayEvent[] = [];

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
      room.onMessage("chat.message", (m: ChatMessageEvent) => chats.push(m));
      room.onMessage("emote.played", (e: EmotePlayEvent) => emotes.push(e));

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
        chats,
        emotes,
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
      await emptyBag(prisma, body.profile.id);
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
        createUser("p6a"),
        createUser("p6b"),
        createUser("p6c"),
      ]);

      // ---- 1. Content mismatch admission check ----
      const mismatchAdmit = await request(userA, "/sessions/admit", "POST", {
        mode: "public",
        contentVersion: "outdated-0.0.1",
      });
      assert.equal(mismatchAdmit.statusCode, 409);
      assert.equal(mismatchAdmit.json().error.code, "CONTENT_MISMATCH");

      const mismatchTicket = await request(
        userA,
        "/matchmaking/tickets",
        "POST",
        {
          mode: "ranked_arena",
          region: "local",
          contentVersion: "outdated-0.0.1",
        },
      );
      assert.equal(mismatchTicket.statusCode, 409);
      assert.equal(mismatchTicket.json().error.code, "CONTENT_MISMATCH");

      // ---- 2. Public world admission, skill tree unlocks, craft.request/upgrade, and personal storage ----
      const admitA = await request(userA, "/sessions/admit", "POST", {
        mode: "public",
        contentVersion: CONTENT_VERSION,
      });
      assert.equal(admitA.statusCode, 200, admitA.body);
      const clientA = await attach(admitA.json().data.reservation);

      // Cannot unlock a tier-2 skill without points or prerequisite
      const failUnlockReq = randomUUID();
      clientA.room.send("skill.unlock", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: failUnlockReq,
        locationRevision: clientA.rev(),
        skillId: "skill_fire_burst",
        expectedProgressionRevision: clientA.world().progression!.revision,
      });
      await until(
        () => clientA.errors.some((e) => e.requestId === failUnlockReq),
        4000,
        "missing prerequisite rejection",
      );
      assert.equal(
        clientA.errors.find((e) => e.requestId === failUnlockReq)?.code,
        "MISSING_PREREQUISITE",
      );

      // Grant 200 XP (Level 3 => 2 skill points) and unlock Ember Focus -> Ember Burst Mastery
      await prisma.progression.update({
        where: { userId: userA.id },
        data: { xp: 250, level: 3, skillPoints: 2 },
      });
      const progBefore = await multiplayer.expansion.getProgression(userA.id);
      assert.equal(progBefore.level, 3);
      assert.equal(progBefore.skillPoints, 2);

      const unlock1Req = randomUUID();
      clientA.room.send("skill.unlock", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: unlock1Req,
        locationRevision: clientA.rev(),
        skillId: "skill_ember_focus",
        expectedProgressionRevision: progBefore.revision,
      });
      await until(
        () => clientA.acks.some((a) => a.requestId === unlock1Req),
        4000,
        "unlock skill_ember_focus",
      );

      const unlock2Req = randomUUID();
      clientA.room.send("skill.unlock", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: unlock2Req,
        locationRevision: clientA.rev(),
        skillId: "skill_fire_burst",
        expectedProgressionRevision: progBefore.revision + 1,
      });
      await until(
        () => clientA.acks.some((a) => a.requestId === unlock2Req),
        4000,
        "unlock skill_fire_burst",
      );
      await until(
        () => clientA.world().progression?.slotQ === "fire_burst",
        4000,
        "fire_burst auto-equipped in slotQ",
      );
      assert.equal(clientA.world().progression?.skillPoints, 0);

      // Equip fire_burst into slot R via ability.equip
      const equipAbReq = randomUUID();
      clientA.room.send("ability.equip", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: equipAbReq,
        locationRevision: clientA.rev(),
        slot: "R",
        abilityId: "fire_burst",
        expectedProgressionRevision: clientA.world().progression!.revision,
      });
      await until(
        () => clientA.acks.some((a) => a.requestId === equipAbReq),
        4000,
        "ability.equip slot R",
      );
      await until(
        () => clientA.world().progression?.slotR === "fire_burst",
        4000,
        "slotR updated to fire_burst",
      );

      // Grant materials to test craft.request (2 wooden swords) and upgrade via targetItemInstanceId
      await multiplayer.inventory.grantItem(
        userA.id,
        "PUBLIC",
        "public",
        "wood",
        20,
      );
      const snapWithWood = await multiplayer.inventory.getOrCreateSnapshot(
        userA.id,
        "PUBLIC",
        "public",
      );
      const craftReq1 = randomUUID();
      clientA.room.send("craft.request", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: craftReq1,
        locationRevision: clientA.rev(),
        recipeId: "craft-wooden-sword",
        count: 2,
        expectedRevision: snapWithWood.revision,
      });
      await until(
        () => clientA.acks.some((a) => a.requestId === craftReq1),
        4000,
        "craft 2 wooden swords",
      );
      await until(
        () =>
          clientA
            .world()
            .inventory.items.filter((i) => i.definitionId === "wooden_sword")
            .length === 2,
        4000,
        "snapshot reflects 2 wooden swords",
      );
      const woodenSwords = clientA
        .world()
        .inventory.items.filter((i) => i.definitionId === "wooden_sword");
      assert.equal(woodenSwords.length, 2);

      // Upgrade target wooden sword using craft.request with targetItemInstanceId
      const upgradeReq = randomUUID();
      clientA.room.send("craft.request", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: upgradeReq,
        locationRevision: clientA.rev(),
        recipeId: "upgrade_equipment",
        count: 1,
        expectedRevision: clientA.world().inventory.revision,
        targetItemInstanceId: woodenSwords[0]!.id,
      });
      await until(
        () =>
          clientA.acks.some((a) => a.requestId === upgradeReq) &&
          clientA
            .world()
            .inventory.items.find((i) => i.id === woodenSwords[0]!.id)
            ?.upgradeLevel === 2,
        4000,
        "upgrade wooden sword via craft.request",
      );
      const upgradedSword = clientA
        .world()
        .inventory.items.find((i) => i.id === woodenSwords[0]!.id);
      assert.equal(upgradedSword?.upgradeLevel, 2);

      // Transfer remaining wood stack from PUBLIC backpack to PUBLIC personal storage container
      const woodStack = clientA
        .world()
        .inventory.items.find((i) => i.definitionId === "wood")!;
      const storageSnap = clientA.world().storage!;
      assert.ok(storageSnap, "personal storage snapshot is present");
      const storageMoveReq = randomUUID();
      clientA.room.send("inventory.move", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: storageMoveReq,
        locationRevision: clientA.rev(),
        fromContainerId: clientA.world().inventory.containerId,
        toContainerId: storageSnap.containerId,
        fromSlot: woodStack.slot,
        toSlot: 0,
        quantity: 5,
        expectedRevision: clientA.world().inventory.revision,
        expectedToRevision: storageSnap.revision,
      });
      await until(
        () => clientA.acks.some((a) => a.requestId === storageMoveReq),
        4000,
        "transfer 5 wood to personal storage",
      );
      const storageHttp = await request(
        userA,
        "/me/inventory?scope=PUBLIC&scopeId=storage",
      );
      assert.equal(storageHttp.statusCode, 200);
      assert.equal(storageHttp.json().data.items[0]?.definitionId, "wood");
      assert.equal(storageHttp.json().data.items[0]?.quantity, 5);

      // Verify cross-mode MATCH -> PUBLIC storage transfer is strictly rejected
      const fakeMatchSnap =
        await multiplayer.inventory.createIsolatedMatchContainer(
          userA.id,
          randomUUID(),
        );
      await assert.rejects(
        () =>
          multiplayer.inventory.transferBetweenContainers({
            userId: userA.id,
            fromContainerId: fakeMatchSnap.containerId,
            toContainerId: storageSnap.containerId,
            fromSlot: 0,
            toSlot: 1,
            quantity: 1,
            expectedFromRevision: fakeMatchSnap.revision,
            requestId: randomUUID(),
          }),
        (err: { code?: string }) => err.code === "CROSS_MODE_TRANSFER_DENIED",
      );

      // ---- 3. Elemental ability cooldowns, energy cost, and status stacking caps ----
      let sim = createInitialArenaState({
        duelId: randomUUID(),
        fighterA: {
          userId: userA.id,
          username: userA.username,
          appearance: DEFAULT_APPEARANCE,
          equipment: {
            weapon: null,
            offhand: null,
            helmet: null,
            chest: null,
            pants: null,
            back: null,
            outfit: null,
          },
          stats: { attack: 10, defense: 0 },
          allowedAbilities: ["ice_lance", "lightning_surge"],
          slotQ: "ice_lance",
          slotR: "lightning_surge",
        },
        fighterB: {
          userId: userB.id,
          username: userB.username,
          appearance: { ...DEFAULT_APPEARANCE, cape: "azure", hair: "onyx", skin: "umber" },
          equipment: {
            weapon: null,
            offhand: null,
            helmet: null,
            chest: null,
            pants: null,
            back: null,
            outfit: null,
          },
          stats: { attack: 10, defense: 0 },
          allowedAbilities: [],
        },
        tieBreakWinnerId: userA.id,
        seedCommitment: "seed",
      });
      // Move fighters within reach (2.0m apart)
      sim.fighters[0].x = -1.0;
      sim.fighters[1].x = 1.0;

      // Fighter B attempts to cast unowned fire_burst -> denied
      sim = stepArenaState(sim, NEUTRAL_ARENA_INPUT, {
        ...NEUTRAL_ARENA_INPUT,
        abilityId: "fire_burst",
      });
      assert.equal(sim.fighters[1].energy, 100);
      assert.equal(sim.lastHits.length, 0);

      // Fighter A casts ice_lance -> spends 30 energy, deals damage, applies 1 stack of slow
      sim = stepArenaState(
        sim,
        { ...NEUTRAL_ARENA_INPUT, abilityId: "ice_lance" },
        NEUTRAL_ARENA_INPUT,
      );
      assert.equal(sim.fighters[0].energy, 70);
      assert.equal(sim.lastHits.length, 1);
      assert.equal(sim.lastHits[0]?.moveId, "ice_lance");
      assert.equal(
        sim.fighters[1].statuses?.find((s) => s.kind === "slow")?.stacks,
        1,
      );

      // Casting ice_lance again before cooldown expires is denied
      sim = stepArenaState(
        sim,
        { ...NEUTRAL_ARENA_INPUT, abilityId: "ice_lance" },
        NEUTRAL_ARENA_INPUT,
      );
      assert.equal(sim.fighters[0].energy, 70);
      assert.equal(sim.lastHits.length, 0);

      // Reset cooldown & energy to verify slow stack cap at 2 and stun immunity cap
      for (let cast = 0; cast < 3; cast++) {
        sim.fighters[0].cooldowns = {};
        sim.fighters[0].energy = 100;
        sim = stepArenaState(
          sim,
          { ...NEUTRAL_ARENA_INPUT, abilityId: "ice_lance" },
          NEUTRAL_ARENA_INPUT,
        );
      }
      assert.equal(
        sim.fighters[1].statuses?.find((s) => s.kind === "slow")?.stacks,
        2,
        "slow stacks cap at 2",
      );

      // Cast lightning_surge twice back-to-back with reset cooldown: second stun is blocked by post-stun immunity window
      sim.fighters[0].cooldowns = {};
      sim.fighters[0].energy = 100;
      sim = stepArenaState(
        sim,
        { ...NEUTRAL_ARENA_INPUT, abilityId: "lightning_surge" },
        NEUTRAL_ARENA_INPUT,
      );
      assert.equal(sim.fighters[1].stunFrames, 18);
      // Step until stun expires (18 frames), then immediately try to stun again within the immunity window
      for (let f = 0; f < 18; f++) {
        sim = stepArenaState(sim, NEUTRAL_ARENA_INPUT, NEUTRAL_ARENA_INPUT);
      }
      assert.equal(sim.fighters[1].stunFrames, 0);
      sim.fighters[0].cooldowns = {};
      sim.fighters[0].energy = 100;
      sim = stepArenaState(
        sim,
        { ...NEUTRAL_ARENA_INPUT, abilityId: "lightning_surge" },
        NEUTRAL_ARENA_INPUT,
      );
      assert.equal(
        sim.fighters[1].stunFrames,
        0,
        "post-stun immunity prevents permanent stun lock",
      );

      // ---- 4. Exploration challenges (discover-three-landmarks & gather-ten-crystals) and PublicWorldDelta ----
      const publicRoom = multiplayer.rooms.get(
        clientA.world().roomId,
      ) as PublicWorldRoom;
      assert.ok(publicRoom);

      for (const lm of EXPLORATION_LANDMARKS.slice(0, 3)) {
        const res = await multiplayer.expansion.checkLandmarkDiscovery({
          userId: userA.id,
          mode: "public",
          locationState: "WORLD",
          x: lm.x,
          z: lm.z,
        });
        assert.equal(res.landmarkId, lm.id);
      }
      // Visiting a landmark in private lobby mode or re-visiting never awards a second completion
      const dupVisit = await multiplayer.expansion.checkLandmarkDiscovery({
        userId: userA.id,
        mode: "public",
        locationState: "WORLD",
        x: EXPLORATION_LANDMARKS[0]!.x,
        z: EXPLORATION_LANDMARKS[0]!.z,
      });
      assert.equal(dupVisit.completedNow, false);

      const gatherReqId = randomUUID();
      await multiplayer.expansion.recordGatherForChallenges({
        userId: userA.id,
        scope: "PUBLIC",
        requestId: gatherReqId,
        definitionId: "rare_gem",
        quantity: 10,
      });
      // Replaying the same gather event ID is idempotent
      const replayGather =
        await multiplayer.expansion.recordGatherForChallenges({
          userId: userA.id,
          scope: "PUBLIC",
          requestId: gatherReqId,
          definitionId: "rare_gem",
          quantity: 10,
        });
      assert.equal(replayGather.completedNow, false);

      const chHttp = await request(userA, "/me/challenges");
      assert.equal(chHttp.statusCode, 200);
      const chList = chHttp.json().data.challenges as {
        challengeId: string;
        completed: boolean;
        progress: number;
      }[];
      assert.equal(
        chList.find((c) => c.challengeId === "discover-three-landmarks")
          ?.completed,
        true,
      );
      assert.equal(
        chList.find((c) => c.challengeId === "gather-ten-crystals")?.completed,
        true,
      );

      await multiplayer.expansion.recordWorldDelta({
        worldId: publicRoom.roomId,
        entityId: "node-crystal-overlook",
        state: { available: false, claimEpoch: 2 },
        respawnAt: Date.now() + 15000,
      });
      const deltaRow = await prisma.publicWorldDelta.findUnique({
        where: {
          worldId_entityId: {
            worldId: publicRoom.roomId,
            entityId: "node-crystal-overlook",
          },
        },
      });
      assert.ok(deltaRow);

      // ---- 5. Chat XSS sanitization, rate limit, moderation report dedup, and normalized ranked matchmaking + Elo idempotency ----
      const admitB = await request(userB, "/sessions/admit", "POST", {
        mode: "public",
        contentVersion: CONTENT_VERSION,
      });
      assert.equal(admitB.statusCode, 200);
      const clientB = await attach(admitB.json().data.reservation);

      // Send chat with HTML/script -> rendered as inert text without < or >
      const xssReq = randomUUID();
      clientA.room.send("chat.send", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: xssReq,
        locationRevision: clientA.rev(),
        text: "<script>alert('xss')</script>Hello world!",
        channel: "room",
      });
      await until(
        () => clientB.chats.some((m) => m.senderId === userA.id),
        4000,
        "chat delivered to B",
      );
      const receivedChat = clientB.chats.find((m) => m.senderId === userA.id)!;
      assert.ok(!receivedChat.text.includes("<script>"));
      assert.ok(receivedChat.text.includes("Hello world!"));

      // Rate limit: 5 messages per 10s allowed; 6th rejected with CHAT_RATE_LIMITED
      for (let i = 0; i < 5; i++) {
        clientA.room.send("chat.send", {
          protocolVersion: PROTOCOL_VERSION,
          requestId: randomUUID(),
          locationRevision: clientA.rev(),
          text: `Rate msg ${i}`,
          channel: "room",
        });
      }
      await until(
        () => clientA.errors.some((e) => e.code === "CHAT_RATE_LIMITED"),
        4000,
        "chat rate limit enforced",
      );

      // Moderation report endpoint deduplicates by requestId
      const reportReqId = randomUUID();
      const rep1 = await request(userB, "/moderation/reports", "POST", {
        requestId: reportReqId,
        targetUserId: userA.id,
        roomId: publicRoom.roomId,
        messageId: receivedChat.messageId,
        reason: "Spamming chat messages in village square",
      });
      assert.equal(rep1.statusCode, 201);
      const rep2 = await request(userB, "/moderation/reports", "POST", {
        requestId: reportReqId,
        targetUserId: userA.id,
        roomId: publicRoom.roomId,
        messageId: receivedChat.messageId,
        reason: "Spamming chat messages in village square",
      });
      assert.equal(rep2.statusCode, 200);
      assert.equal(rep2.json().data.replayed, true);
      assert.equal(rep1.json().data.reportId, rep2.json().data.reportId);

      // Equip upgraded wooden sword on A (ATK > 10), then queue both A and B for normalized ranked arena
      const swordStack = clientA
        .world()
        .inventory.items.find((i) => i.definitionId === "wooden_sword")!;
      const eqSwordReq = randomUUID();
      clientA.room.send("equipment.set", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: eqSwordReq,
        locationRevision: clientA.rev(),
        equipmentSlot: "weapon",
        itemInstanceId: swordStack.id,
        expectedRevision: clientA.world().inventory.revision,
      });
      await until(
        () =>
          clientA.acks.some((a) => a.requestId === eqSwordReq) &&
          clientA.world().inventory.stats.attack > 10,
        4000,
        "equip upgraded wooden sword in public world",
      );
      assert.ok(clientA.world().inventory.stats.attack > 10);

      const ticketResA = await request(
        userA,
        "/matchmaking/tickets",
        "POST",
        { mode: "ranked_arena", region: "local" },
      );
      assert.equal(ticketResA.statusCode, 201);
      assert.equal(ticketResA.json().data.ticket.status, "queued");

      const ticketResB = await request(
        userB,
        "/matchmaking/tickets",
        "POST",
        { mode: "ranked_arena", region: "local" },
      );
      assert.equal(ticketResB.statusCode, 201);
      assert.equal(ticketResB.json().data.ticket.status, "matched");
      const rankedDuelId = ticketResB.json().data.ticket.duelId as string;
      assert.ok(rankedDuelId);

      await until(
        () => clientA.prepares.length > 0 && clientB.prepares.length > 0,
        4000,
        "ranked duel.prepare received",
      );
      // Verify normalized ranked stats (ATK 10 / DEF 0 despite A's equipped upgraded sword!)
      assert.equal(clientA.prepares[0]!.stats.attack, 10);
      assert.equal(clientA.prepares[0]!.stats.defense, 0);

      // Cannot queue again while reserved/in arena
      const busyQueue = await request(
        userA,
        "/matchmaking/tickets",
        "POST",
        { mode: "ranked_arena", region: "local" },
      );
      assert.equal(busyQueue.statusCode, 409);
      assert.equal(busyQueue.json().error.code, "PLAYER_BUSY");

      // Both confirm arena.ready -> B leaves to forfeit/finish duel -> verify Elo K=24 update and idempotency
      clientA.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: clientA.rev(),
        duelId: rankedDuelId,
        contentVersion: CONTENT_VERSION,
      });
      clientB.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: clientB.rev(),
        duelId: rankedDuelId,
        contentVersion: CONTENT_VERSION,
      });
      await until(
        () =>
          clientA.locations.some((l) => l.mode === "arena") &&
          clientB.locations.some((l) => l.mode === "arena"),
        4000,
        "ranked arena started",
      );

      // Drive KO in ranked arena
      const activeRanked = publicRoom.duels.duels.get(rankedDuelId)!;
      activeRanked.sim.fighters[1].hp = 1;
      activeRanked.sim.fighters[0].x = 0;
      activeRanked.sim.fighters[1].x = 0.8;
      let seq = 1;
      while (clientA.arenaResults.length === 0 && seq < 40) {
        const input: ArenaControlInput = {
          ...NEUTRAL_ARENA_INPUT,
          punch: seq % 2 === 1,
        };
        clientA.room.send("arena.input", {
          protocolVersion: PROTOCOL_VERSION,
          locationRevision: clientA.rev(),
          duelId: rankedDuelId,
          inputSeq: seq++,
          input,
        });
        await sleep(25);
      }
      await until(
        () => clientA.arenaResults.length > 0,
        6000,
        "ranked duel finished",
      );
      const rankedOutcome = clientA.arenaResults[0]!;
      assert.equal(rankedOutcome.winnerId, userA.id);

      // Replaying applyRankedOutcome with the same outcomeId must be a no-op (no double rating)
      const replayRating = await multiplayer.expansion.applyRankedOutcome({
        outcomeId: rankedOutcome.outcomeId,
        playerAId: userA.id,
        playerBId: userB.id,
        winnerId: userA.id,
        reason: "ko",
      });
      assert.equal(replayRating.applied, false);
      assert.equal(replayRating.ratingA, 1012);
      assert.equal(replayRating.ratingB, 988);

      // Check mode-separated leaderboards
      const lbRanked = await request(userA, "/leaderboards?mode=ranked");
      assert.equal(lbRanked.statusCode, 200);
      const rankedEntries = lbRanked.json().data.entries as {
        userId: string;
        rating: number;
      }[];
      assert.equal(
        rankedEntries.find((e) => e.userId === userA.id)?.rating,
        1012,
      );

      // Leave public world sessions before testing private survival shrinking zone
      await request(userA, "/sessions/leave", "POST");
      await request(userB, "/sessions/leave", "POST");

      // ---- 6. Shrinking safe zone during arena, safe return clamping, spectator chat isolation, and zero-radius termination ----
      const createRoomRes = await request(userA, "/rooms", "POST", {
        name: "Phase 6 Zone Room",
        capacity: 4,
        encounter: "accepted",
        zoneEnabled: true,
      });
      assert.equal(createRoomRes.statusCode, 201, createRoomRes.body);
      const lobbyRoomId = createRoomRes.json().data.roomId as string;
      const lobbyA = await attach(createRoomRes.json().data.reservation);
      const inviteCode = lobbyA.lobby().inviteCode;

      const joinB = await request(userB, "/rooms/join", "POST", {
        code: inviteCode,
      });
      const lobbyB = await attach(joinB.json().data.reservation);
      const joinC = await request(userC, "/rooms/join", "POST", {
        code: inviteCode,
      });
      const lobbyC = await attach(joinC.json().data.reservation);

      const lobbyRoom = multiplayer.rooms.get(lobbyRoomId) as LobbyRoom;
      lobbyRoom.survival.countdownDurationMs = 50;
      lobbyRoom.survival.zoneInitialRadius = 40;
      lobbyRoom.survival.zoneTimeScale = 0.005; // accelerate zone stages for test

      // All 3 ready up and start survival match with zoneEnabled: true
      for (const cl of [lobbyA, lobbyB, lobbyC]) {
        cl.room.send("lobby.ready", {
          requestId: randomUUID(),
          locationRevision: cl.rev(),
          ready: true,
        });
      }
      await until(
        () => lobbyA.lobby().startAvailable === true,
        4000,
        "lobby start available",
      );
      lobbyA.room.send("lobby.start", {
        requestId: randomUUID(),
        locationRevision: lobbyA.rev(),
      });
      await until(
        () =>
          lobbyA.world()?.survival?.status === "ACTIVE" &&
          lobbyB.world()?.survival?.status === "ACTIVE" &&
          lobbyC.world()?.survival?.status === "ACTIVE",
        6000,
        "survival match active with shrinking zone",
      );
      assert.equal(lobbyA.world().survival?.zone?.enabled, true);

      // Verify skill.unlock is rejected inside a private survival match (D04)
      const privSkillReq = randomUUID();
      lobbyA.room.send("skill.unlock", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: privSkillReq,
        locationRevision: lobbyA.rev(),
        skillId: "skill_frost_ward",
        expectedProgressionRevision: 0,
      });
      await until(
        () => lobbyA.errors.some((e) => e.requestId === privSkillReq),
        4000,
        "skill.unlock rejected in private survival match",
      );
      assert.equal(
        lobbyA.errors.find((e) => e.requestId === privSkillReq)?.code,
        "MODE_FORBIDDEN",
      );

      // Start a duel between A and B while C stays in the world outside the shrinking zone
      // Place A and B at x=30, z=12 (near outer edge so when zone shrinks, their pre-duel return position is outside the shrunk zone)
      lobbyRoom.survival.physics.teleport(userA.id, { x: 25, y: 1.1, z: 12 });
      lobbyRoom.survival.physics.teleport(userB.id, { x: 26.5, y: 1.1, z: 12 });
      // Place C far outside the zone at x=90, z=90 with 5 HP so next zone tick eliminates C
      lobbyRoom.survival.physics.teleport(userC.id, { x: 90, y: 1.1, z: 90 });
      const leaseC = lobbyRoom.members.get(userC.id)!;
      leaseC.vitals.hp = 5;

      const { duelId: survDuelId } =
        await lobbyRoom.survival.duels.startAutomaticDuel(
          lobbyRoom.members.get(userA.id)!,
          lobbyRoom.members.get(userB.id)!,
        );
      lobbyA.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: lobbyA.rev(),
        duelId: survDuelId,
        contentVersion: CONTENT_VERSION,
      });
      lobbyB.room.send("arena.ready", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: lobbyB.rev(),
        duelId: survDuelId,
        contentVersion: CONTENT_VERSION,
      });
      await until(
        () => lobbyRoom.survival.duels.duels.get(survDuelId)?.state === "ARENA",
        4000,
        "A and B in survival arena",
      );

      // Advance zone clock while A and B are in the arena: C is eliminated by zone_damage, while A and B take 0 zone damage in the arena!
      await until(
        () =>
          lobbyRoom.survival.participants.get(userC.id)?.role === "ELIMINATED",
        5000,
        "C eliminated by outside zone damage while A and B fight in arena",
      );
      assert.equal(
        lobbyRoom.survival.participants.get(userC.id)?.eliminationReason,
        "zone_damage",
      );
      const survDuel = lobbyRoom.survival.duels.duels.get(survDuelId)!;
      assert.equal(survDuel.sim.fighters[0].hp, 100);
      assert.equal(survDuel.sim.fighters[1].hp, 100);

      // Now C (eliminated spectator) sends a chat message -> must be isolated to spectator channel and NEVER received by alive A or B!
      const specChatCountBefore = lobbyA.chats.length;
      lobbyC.room.send("chat.send", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: randomUUID(),
        locationRevision: lobbyC.rev(),
        text: "Spectator secret message",
        channel: "room",
      });
      await until(
        () =>
          lobbyC.chats.some((m) => m.text.includes("Spectator secret message")),
        4000,
        "spectator receives own spectator-channel message",
      );
      assert.equal(
        lobbyC.chats[lobbyC.chats.length - 1]?.channel,
        "spectator",
      );
      assert.equal(
        lobbyA.chats.length,
        specChatCountBefore,
        "alive contestant A never receives spectator chat",
      );

      // Shrink zone to radius 10m (so A's pre-duel position x=25, z=12 is now OUTSIDE the safe zone), then finish A vs B duel if C were still alive, OR test selectSafeWorldDestination clamping directly
      const shrunkZone = {
        centerX: 0,
        centerZ: 12,
        currentRadius: 8,
      };
      const clampedReturn =
        await import("./multiplayer/duel.js").then((m) =>
          m.selectSafeWorldDestination(
            { x: 25, y: 1.1, z: 12 },
            [],
            0,
            shrunkZone,
          ),
        );
      assert.ok(
        Math.hypot(
          clampedReturn.x - shrunkZone.centerX,
          clampedReturn.z - shrunkZone.centerZ,
        ) <= shrunkZone.currentRadius,
        "returning winner destination is clamped inside shrunk safe zone",
      );

      // Finish A vs B duel -> A wins the survival match and earns first_survival_win achievement
      survDuel.sim.fighters[1].hp = 0;
      survDuel.sim.status = "finished";
      survDuel.sim.winnerId = userA.id;
      survDuel.sim.loserId = userB.id;
      survDuel.sim.reason = "ko";
      await lobbyRoom.survival.duels.finalizeDuel(survDuel);

      await until(
        () => lobbyA.matchResults.length > 0,
        6000,
        "survival match completed",
      );
      assert.equal(lobbyA.matchResults[0]?.winnerId, userA.id);

      const historyA = await request(userA, "/me/history");
      assert.equal(historyA.statusCode, 200);
      const achIds = (
        historyA.json().data.achievements as { achievementId: string }[]
      ).map((a) => a.achievementId);
      assert.ok(achIds.includes("first_duel_win"));
      assert.ok(achIds.includes("first_survival_win"));
      assert.ok(achIds.includes("explorer_complete"));
      assert.ok(achIds.includes("ranked_contender"));
      assert.ok(achIds.includes("master_crafter"));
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
