import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, type Room, type SeatReservation } from "@colyseus/sdk";
import {
  BASE_INVENTORY_SLOTS,
  CONTENT_VERSION,
  CRAFTING_RECIPES,
  EMPTY_PUBLIC_EQUIPMENT,
  ITEM_DEFINITIONS,
  PROTOCOL_VERSION,
  RESOURCE_NODES,
  buildPatternGrid,
} from "@clash/shared";
import type {
  CommandAck,
  CommandError,
  RoomSnapshot,
  WorldSnapshot,
} from "@clash/shared/multiplayer";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { PublicWorldRoom } from "./multiplayer/rooms.js";
import { emptyBag } from "./test-bag.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(predicate: () => boolean, timeout = 6000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout)
      throw new Error("Timed out waiting for authoritative core-systems state");
    await sleep(25);
  }
}

test(
  "phase 3 core systems: atomic node contention, idempotent replay, stack/split/equip, full/stale/scope isolation, vitals and persistence",
  { timeout: 90000 },
  async () => {
    const config = readConfig({
      ...process.env,
      NODE_ENV: "test",
      GAME_PORT: "3113",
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
      let latest: WorldSnapshot | null = null;
      const errors: CommandError[] = [];
      const acks: CommandAck[] = [];
      room.onMessage("snapshot", (s: RoomSnapshot) => {
        if (s.kind === "world") latest = s;
      });
      room.onMessage("command.error", (e: CommandError) => errors.push(e));
      room.onMessage("command.ack", (a: CommandAck) => acks.push(a));
      room.onMessage("session.revoked", () => {});
      await until(() => latest !== null);
      return {
        room,
        errors,
        acks,
        snapshot: () => latest!,
      };
    }

    try {
      await app.ready();
      await multiplayer.start();

      for (let i = 0; i < 2; i++) {
        const username = `p3_${randomUUID().slice(0, 8)}`;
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
            password: "Phase-3-test-password!",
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

      const [accountA, accountB] = accounts;
      const admitA = await request(accountA, "/sessions/admit", "POST", {
        mode: "public",
        contentVersion: CONTENT_VERSION,
      });
      const admitB = await request(accountB, "/sessions/admit", "POST", {
        mode: "public",
        contentVersion: CONTENT_VERSION,
      });
      assert.equal(admitA.statusCode, 200);
      assert.equal(admitB.statusCode, 200);

      const clientA = await attach(admitA.json().data.reservation);
      const clientB = await attach(admitB.json().data.reservation);
      const room = multiplayer.rooms.get(
        clientA.room.roomId,
      ) as PublicWorldRoom;

      // 1. Remote and wall-obstructed collection must fail
      const distantNode = RESOURCE_NODES.find(
        (n) => n.id === "node-iron-overlook",
      )!;
      const remoteReq = randomUUID();
      clientA.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: remoteReq,
        locationRevision: clientA.snapshot().locationRevision,
        entityId: distantNode.id,
        expectedInventoryRevision: 0,
      });
      await until(() =>
        clientA.errors.some(
          (e) => e.requestId === remoteReq && e.code === "OUT_OF_RANGE",
        ),
      );

      // Position clientA inside Hearth cottage behind the east wall (-10.8, 1.1, 3.0) within 1.7m of node-potion-hearth (-9.1, 0.45, 3.0)
      const hearthNode = RESOURCE_NODES.find(
        (n) => n.id === "node-potion-hearth",
      )!;
      (
        room as unknown as {
          physics: {
            teleport: (
              id: string,
              pos: { x: number; y: number; z: number },
            ) => void;
          };
        }
      ).physics.teleport(accountA.id, { x: -10.8, y: 1.1, z: hearthNode.z });
      const wallReq = randomUUID();
      clientA.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: wallReq,
        locationRevision: clientA.snapshot().locationRevision,
        entityId: hearthNode.id,
        expectedInventoryRevision: 0,
      });
      await until(() =>
        clientA.errors.some(
          (e) => e.requestId === wallReq && e.code === "OUT_OF_RANGE",
        ),
      );

      // 2. Two clients contest one single-claim treasure box concurrently; lost ACK replay grants once
      const castleChest = RESOURCE_NODES.find(
        (n) => n.id === "node-armor-castle",
      )!;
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
      physics.teleport(accountA.id, {
        x: castleChest.x + 0.6,
        y: 1.1,
        z: castleChest.z,
      });
      physics.teleport(accountB.id, {
        x: castleChest.x - 0.6,
        y: 1.1,
        z: castleChest.z,
      });

      const reqA = randomUUID();
      const reqB = randomUUID();
      clientA.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: reqA,
        locationRevision: clientA.snapshot().locationRevision,
        entityId: castleChest.id,
        expectedInventoryRevision: 0,
      });
      clientB.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: reqB,
        locationRevision: clientB.snapshot().locationRevision,
        entityId: castleChest.id,
        expectedInventoryRevision: 0,
      });

      await until(
        () =>
          (clientA.acks.some((a) => a.requestId === reqA) ||
            clientA.errors.some((e) => e.requestId === reqA)) &&
          (clientB.acks.some((a) => a.requestId === reqB) ||
            clientB.errors.some((e) => e.requestId === reqB)),
      );

      const aWon = clientA.acks.some((a) => a.requestId === reqA);
      const bWon = clientB.acks.some((a) => a.requestId === reqB);
      assert.notEqual(
        aWon,
        bWon,
        "Exactly one client must win the contested single-claim treasure box",
      );

      const winnerClient = aWon ? clientA : clientB;
      const loserClient = aWon ? clientB : clientA;
      const winnerAccount = aWon ? accountA : accountB;
      const loserAccount = aWon ? accountB : accountA;
      const winnerReq = aWon ? reqA : reqB;
      const loserReq = aWon ? reqB : reqA;

      assert.ok(
        loserClient.errors.some(
          (e) => e.requestId === loserReq && e.code === "NODE_UNAVAILABLE",
        ),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 1);
      assert.equal(winnerClient.snapshot().inventory.items.length, 1);
      assert.equal(
        winnerClient.snapshot().inventory.items[0].definitionId,
        "chest_armor",
      );
      assert.equal(
        winnerClient.snapshot().inventory.items[0].quantity,
        castleChest.quantity,
      );
      assert.equal(loserClient.snapshot().inventory.items.length, 0);
      // Both winner and loser see the 1-claim box as opened and empty
      for (const viewClient of [winnerClient, loserClient]) {
        const boxState = viewClient
          .snapshot()
          .nodes.find((n) => n.id === castleChest.id);
        assert.equal(boxState?.available, false);
        assert.equal(boxState?.opened, true);
        assert.equal(boxState?.remainingClaims, 0);
      }

      // Replay the exact same winner requestId (lost ACK simulation) -> must ACK once and not duplicate grant
      const ackCountBefore = winnerClient.acks.filter(
        (a) => a.requestId === winnerReq,
      ).length;
      winnerClient.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: winnerReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        entityId: castleChest.id,
        expectedInventoryRevision: 0,
      });
      await until(
        () =>
          winnerClient.acks.filter((a) => a.requestId === winnerReq).length >
          ackCountBefore,
      );
      assert.equal(winnerClient.snapshot().inventory.revision, 1);
      assert.equal(
        winnerClient.snapshot().inventory.items[0].quantity,
        castleChest.quantity,
      );

      // 2b. Infinite wood node near tree grants wood and triggers per-player 5s cooldown for winner only
      const woodNode = RESOURCE_NODES.find(
        (n) => n.id === "node-wood-village",
      )!;
      physics.teleport(winnerAccount.id, {
        x: woodNode.x + 0.6,
        y: 1.1,
        z: woodNode.z,
      });
      const woodReq = randomUUID();
      winnerClient.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: woodReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        entityId: woodNode.id,
        expectedInventoryRevision: 1,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === woodReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 2);
      // Winner immediately re-gathering gets NODE_COOLDOWN, while loser still sees node-wood-village available
      const woodCooldownReq = randomUUID();
      winnerClient.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: woodCooldownReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        entityId: woodNode.id,
        expectedInventoryRevision: 2,
      });
      await until(() =>
        winnerClient.errors.some(
          (e) => e.requestId === woodCooldownReq && e.code === "NODE_COOLDOWN",
        ),
      );
      assert.equal(
        loserClient
          .snapshot()
          .nodes.find((n) => n.id === woodNode.id)?.available,
        true,
      );

      // 3. Stack, split, equip and unequip preserve quantity and ownership
      // Split 1 wood from slot 1 into slot 4
      const splitReq = randomUUID();
      winnerClient.room.send("inventory.move", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: splitReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        fromSlot: 1,
        toSlot: 4,
        quantity: 1,
        expectedRevision: 2,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === splitReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 3);
      const afterSplit = winnerClient.snapshot().inventory.items;
      assert.equal(afterSplit.find((i) => i.slot === 1)?.quantity, 2);
      assert.equal(afterSplit.find((i) => i.slot === 4)?.quantity, 1);

      // Stack the 1 wood from slot 4 back onto slot 1
      const stackReq = randomUUID();
      winnerClient.room.send("inventory.move", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: stackReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        fromSlot: 4,
        toSlot: 1,
        quantity: 1,
        expectedRevision: 3,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === stackReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 4);
      assert.equal(winnerClient.snapshot().inventory.items.length, 2);
      assert.equal(
        winnerClient
          .snapshot()
          .inventory.items.find((i) => i.slot === 1)?.quantity,
        3,
      );

      // Gather sword and chest armor
      const swordNode = RESOURCE_NODES.find(
        (n) => n.id === "node-sword-cache",
      )!;
      physics.teleport(winnerAccount.id, {
        x: swordNode.x + 0.5,
        y: 1.1,
        z: swordNode.z,
      });
      const gatherSwordReq = randomUUID();
      winnerClient.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: gatherSwordReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        entityId: swordNode.id,
        expectedInventoryRevision: 4,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === gatherSwordReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 5);

      const armorNode = RESOURCE_NODES.find(
        (n) => n.id === "node-armor-cache",
      )!;
      physics.teleport(winnerAccount.id, {
        x: armorNode.x + 0.5,
        y: 1.1,
        z: armorNode.z,
      });
      const gatherArmorReq = randomUUID();
      winnerClient.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: gatherArmorReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        entityId: armorNode.id,
        expectedInventoryRevision: 5,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === gatherArmorReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 6);
      // 5-claim treasure box decrements remainingClaims to 4 for loserClient, rejects duplicate claim by winnerClient
      assert.equal(
        loserClient.snapshot().nodes.find((n) => n.id === armorNode.id)
          ?.remainingClaims,
        4,
      );
      assert.equal(
        loserClient.snapshot().nodes.find((n) => n.id === armorNode.id)?.opened,
        false,
      );

      const swordStack = winnerClient
        .snapshot()
        .inventory.items.find((i) => i.definitionId === "sword")!;
      const armorStack = winnerClient
        .snapshot()
        .inventory.items.find((i) => i.definitionId === "chest_armor")!;
      assert.ok(swordStack);
      assert.ok(armorStack);

      // Equip sword and chest armor
      const equipSwordReq = randomUUID();
      winnerClient.room.send("equipment.set", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: equipSwordReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        equipmentSlot: "weapon",
        itemInstanceId: swordStack.id,
        expectedRevision: 6,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === equipSwordReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 7);

      const equipArmorReq = randomUUID();
      winnerClient.room.send("equipment.set", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: equipArmorReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        equipmentSlot: "chest",
        itemInstanceId: armorStack.id,
        expectedRevision: 7,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === equipArmorReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 8);

      assert.deepEqual(winnerClient.snapshot().inventory.publicEquipment, {
        ...EMPTY_PUBLIC_EQUIPMENT,
        weapon: "sword",
        chest: "chest_armor",
      });
      assert.deepEqual(winnerClient.snapshot().inventory.stats, {
        attack: 10 + ITEM_DEFINITIONS.sword.stats.attack,
        defense: ITEM_DEFINITIONS.chest_armor.stats.defense,
        healthBonus: 15,
        staminaBonus: 9,
      });

      // Unequip and re-equip sword preserves exact item instance without duplication
      const unequipSwordReq = randomUUID();
      winnerClient.room.send("equipment.set", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: unequipSwordReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        equipmentSlot: "weapon",
        itemInstanceId: null,
        expectedRevision: 8,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === unequipSwordReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 9);
      assert.equal(winnerClient.snapshot().inventory.equipment.weapon, null);
      assert.equal(
        winnerClient
          .snapshot()
          .inventory.items.filter((i) => i.definitionId === "sword").length,
        1,
      );
      assert.equal(
        winnerClient
          .snapshot()
          .inventory.items.find((i) => i.definitionId === "sword")?.id,
        swordStack.id,
      );

      const reequipSwordReq = randomUUID();
      winnerClient.room.send("equipment.set", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: reequipSwordReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        equipmentSlot: "weapon",
        itemInstanceId: swordStack.id,
        expectedRevision: 9,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === reequipSwordReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 10);

      // Peer projection includes public equipment IDs and HP, never private inventory or stamina
      const peerView = loserClient
        .snapshot()
        .players.find((p) => p.id === winnerAccount.id)!;
      assert.ok(peerView);
      assert.deepEqual(peerView.equipment, {
        ...EMPTY_PUBLIC_EQUIPMENT,
        weapon: "sword",
        chest: "chest_armor",
      });
      assert.equal("inventory" in peerView, false);
      assert.equal("stamina" in peerView, false);

      // 4. Stale, invalid, locked, and full operations make no partial changes
      const staleMoveReq = randomUUID();
      winnerClient.room.send("inventory.move", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: staleMoveReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        fromSlot: 0,
        toSlot: 9,
        quantity: 1,
        expectedRevision: 2, // stale!
      });
      await until(() =>
        winnerClient.errors.some(
          (e) => e.requestId === staleMoveReq && e.code === "STALE_REVISION",
        ),
      );
      assert.equal(winnerClient.snapshot().inventory.revision, 10);

      // Full container test on loserClient: fill all 24 slots and verify gathering node-sword-forge fails with INVENTORY_FULL and leaves node available
      const loserContainer = await multiplayer.inventory.getOrCreateSnapshot(
        loserAccount.id,
        "PUBLIC",
        "public",
      );
      await prisma.itemStack.createMany({
        data: Array.from({ length: BASE_INVENTORY_SLOTS }, (_, slot) => ({
          containerId: loserContainer.containerId,
          slot,
          definitionId: "sword",
          quantity: 1,
        })),
      });
      const forgeSwordNode = RESOURCE_NODES.find(
        (n) => n.id === "node-sword-forge",
      )!;
      physics.teleport(loserAccount.id, {
        x: forgeSwordNode.x + 0.5,
        y: 1.1,
        z: forgeSwordNode.z,
      });
      const fullGatherReq = randomUUID();
      loserClient.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: fullGatherReq,
        locationRevision: loserClient.snapshot().locationRevision,
        entityId: forgeSwordNode.id,
        expectedInventoryRevision: 0,
      });
      await until(() =>
        loserClient.errors.some(
          (e) => e.requestId === fullGatherReq && e.code === "INVENTORY_FULL",
        ),
      );
      assert.equal(
        room.nodes.get(forgeSwordNode.id)?.available,
        true,
        "Full inventory must leave the resource node available",
      );
      await prisma.itemStack.deleteMany({
        where: { containerId: loserContainer.containerId },
      });

      // 5. Another account or private match scope cannot access saved public gear
      const foreignRead = await request(
        loserAccount,
        `/me/inventory?userId=${winnerAccount.id}`,
      );
      assert.equal(foreignRead.statusCode, 403);

      const unjoinedMatchRead = await request(
        winnerAccount,
        "/me/inventory?scope=MATCH&scopeId=match-unjoined",
      );
      assert.equal(unjoinedMatchRead.statusCode, 403);

      const stealEquipReq = randomUUID();
      loserClient.room.send("equipment.set", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: stealEquipReq,
        locationRevision: loserClient.snapshot().locationRevision,
        equipmentSlot: "weapon",
        itemInstanceId: swordStack.id,
        expectedRevision: 0,
      });
      await until(() =>
        loserClient.errors.some(
          (e) => e.requestId === stealEquipReq && e.code === "ITEM_NOT_OWNED",
        ),
      );

      const isolatedMatch =
        await multiplayer.inventory.createIsolatedMatchContainer(
          winnerAccount.id,
          "survival-match-1",
        );
      assert.equal(isolatedMatch.scope, "MATCH");
      assert.equal(isolatedMatch.items.length, 0);
      assert.deepEqual(isolatedMatch.stats, { attack: 10, defense: 0 });
      await assert.rejects(
        multiplayer.inventory.setEquipment({
          userId: winnerAccount.id,
          scope: "MATCH",
          scopeId: "survival-match-1",
          requestId: randomUUID(),
          equipmentSlot: "weapon",
          itemInstanceId: swordStack.id,
          expectedRevision: 0,
        }),
      );

      // 6. Vitals, potion healing (+30 HP), double-use deduplication, cooldown, and persistence across refresh & safe leave
      const potionNode = RESOURCE_NODES.find(
        (n) => n.id === "node-potion-cache",
      )!;
      physics.teleport(winnerAccount.id, {
        x: potionNode.x + 0.5,
        y: 1.1,
        z: potionNode.z,
      });
      const gatherPotionReq = randomUUID();
      winnerClient.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: gatherPotionReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        entityId: potionNode.id,
        expectedInventoryRevision: 10,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === gatherPotionReq),
      );
      await until(() => winnerClient.snapshot().inventory.revision === 11);

      const potionStack = winnerClient
        .snapshot()
        .inventory.items.find((i) => i.definitionId === "healing_potion")!;
      assert.equal(potionStack.quantity, 2);

      // Apply 45 authoritative world damage: HP drops 100 -> 55
      room.applyWorldDamage(winnerAccount.id, 45);
      await until(() => winnerClient.snapshot().vitals.hp === 55);

      const consumeReq = randomUUID();
      winnerClient.room.send("item.consume", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: consumeReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        stackId: potionStack.id,
        expectedRevision: 11,
      });
      await until(() =>
        winnerClient.acks.some((a) => a.requestId === consumeReq),
      );
      await until(() => winnerClient.snapshot().vitals.hp === 85);
      assert.equal(winnerClient.snapshot().inventory.revision, 12);
      assert.equal(
        winnerClient
          .snapshot()
          .inventory.items.find((i) => i.id === potionStack.id)?.quantity,
        1,
      );

      // Replay the same consume requestId -> consumes only once, HP stays 85
      const consumeAckCount = winnerClient.acks.filter(
        (a) => a.requestId === consumeReq,
      ).length;
      winnerClient.room.send("item.consume", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: consumeReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        stackId: potionStack.id,
        expectedRevision: 11,
      });
      await until(
        () =>
          winnerClient.acks.filter((a) => a.requestId === consumeReq).length >
          consumeAckCount,
      );
      assert.equal(winnerClient.snapshot().vitals.hp, 85);
      assert.equal(
        winnerClient
          .snapshot()
          .inventory.items.find((i) => i.id === potionStack.id)?.quantity,
        1,
      );

      // Immediate second consume with a new requestId hits cooldown
      const cooldownReq = randomUUID();
      winnerClient.room.send("item.consume", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: cooldownReq,
        locationRevision: winnerClient.snapshot().locationRevision,
        stackId: potionStack.id,
        expectedRevision: 12,
      });
      await until(() =>
        winnerClient.errors.some(
          (e) => e.requestId === cooldownReq && e.code === "ITEM_COOLDOWN",
        ),
      );

      // Leave safely and rejoin from a fresh admission: verify items, equipment, and vitals persist
      await request(winnerAccount, "/sessions/leave", "POST");
      await request(loserAccount, "/sessions/leave", "POST");

      const savedHttp = await request(winnerAccount, "/me/inventory");
      assert.equal(savedHttp.statusCode, 200);
      assert.equal(savedHttp.json().data.revision, 12);
      assert.deepEqual(savedHttp.json().data.publicEquipment, {
        ...EMPTY_PUBLIC_EQUIPMENT,
        weapon: "sword",
        chest: "chest_armor",
      });

      const readmit = await request(winnerAccount, "/sessions/admit", "POST", {
        mode: "public",
        contentVersion: CONTENT_VERSION,
      });
      assert.equal(readmit.statusCode, 200);
      const rejoined = await attach(readmit.json().data.reservation);
      assert.equal(rejoined.snapshot().vitals.hp, 85);
      assert.equal(rejoined.snapshot().inventory.revision, 12);
      assert.deepEqual(rejoined.snapshot().inventory.publicEquipment, {
        ...EMPTY_PUBLIC_EQUIPMENT,
        weapon: "sword",
        chest: "chest_armor",
      });
      assert.equal(rejoined.snapshot().inventory.capacity, BASE_INVENTORY_SLOTS);
      assert.equal(rejoined.snapshot().inventory.items.length, 5);

      // 8x8 Crafting test: craft a wooden_sword from gathered wood (give 4 more wood via second wood node)
      const woodLodge = RESOURCE_NODES.find((n) => n.id === "node-wood-lodge")!;
      const rejoinRoom = multiplayer.rooms.get(
        rejoined.room.roomId,
      ) as PublicWorldRoom;
      (
        rejoinRoom as unknown as {
          physics: {
            teleport: (
              id: string,
              pos: { x: number; y: number; z: number },
            ) => void;
          };
        }
      ).physics.teleport(winnerAccount.id, {
        x: woodLodge.x + 0.5,
        y: 1.1,
        z: woodLodge.z,
      });
      const woodLodgeReq = randomUUID();
      rejoined.room.send("world.interact", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: woodLodgeReq,
        locationRevision: rejoined.snapshot().locationRevision,
        entityId: woodLodge.id,
        expectedInventoryRevision: 12,
      });
      await until(() =>
        rejoined.acks.some((a) => a.requestId === woodLodgeReq),
      );
      await until(() => rejoined.snapshot().inventory.revision === 13);

      const woodenSwordRecipe = CRAFTING_RECIPES.find(
        (r) => r.outputId === "wooden_sword",
      )!;
      const craftReq = randomUUID();
      rejoined.room.send("inventory.craft", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: craftReq,
        locationRevision: rejoined.snapshot().locationRevision,
        cells: buildPatternGrid(woodenSwordRecipe),
        expectedRevision: 13,
      });
      await until(() => rejoined.acks.some((a) => a.requestId === craftReq));
      await until(() => rejoined.snapshot().inventory.revision === 14);
      assert.ok(
        rejoined
          .snapshot()
          .inventory.items.some((i) => i.definitionId === "wooden_sword"),
      );
      await request(winnerAccount, "/sessions/leave", "POST");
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
