import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CIVIC_HOLD_MS, INITIAL_VITALS, JAIL_CHESTS, JAIL_ESCAPE, NPC_TRADE_COOLDOWN_MS, PRISON_KEY_IDS, freshCivicSave } from "@clash/shared";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { CivicController, civicState } from "./multiplayer/civic.js";
import type { Lease } from "./multiplayer/service.js";
import { initializePhysics, WorldPhysics } from "./multiplayer/physics.js";
import { emptyBag } from "./test-bag.js";

test("NPC jobs atomically consume the right supplies, grant rewards once, reduce wanted stars, and persist arrest/concealment", { timeout: 30000 }, async () => {
  const { app, prisma, multiplayer } = buildApp(readConfig({ ...process.env, NODE_ENV: "test", GAME_PORT: "3121" }));
  let id = "";
  let physics: WorldPhysics | undefined, civic: CivicController | undefined;
  try {
    await app.ready(); await initializePhysics();
    const unique = randomUUID();
    const user = await prisma.user.create({ data: { email: `civic-${unique}@example.test`, username: `civic_${unique.slice(0, 8)}`, passwordHash: "test-account-no-login" } });
    id = user.id;
    await emptyBag(prisma, id);
    const lease = { userId: id, generation: randomUUID(), mode: "public", locationState: "WORLD", connected: true, revoked: false, vitals: { ...INITIAL_VITALS }, civic: freshCivicSave(), inputs: [], mutationQueue: Promise.resolve() } as unknown as Lease;
    const position = await multiplayer.loadPosition(lease, 0);
    physics = new WorldPhysics(); physics.add(id, position); physics.teleport(id, { x: 0, y: 1.1, z: 12 });
    const world = physics;
    civic = new CivicController({ members: new Map([[id, lease]]), physics: () => world, eligible: () => true, challenge: async () => {} }, multiplayer);
    const farmer = civic.residents.get("farmer-ada")!; farmer.x = 0; farmer.z = 13;
    civicState(lease).stars = 3;
    await prisma.itemStack.create({ data: { containerId: lease.inventory.containerId, slot: 0, definitionId: "wood", quantity: 20 } });
    lease.inventory = await multiplayer.inventory.getOrCreateSnapshot(id);
    const start = Date.now();
    const command = (action: "trade" | "exchange", phase: "begin" | "pulse" | "complete", now: number, requestId = randomUUID()) => civic!.command(lease, { action, phase, targetId: farmer.def.id, locationRevision: lease.generation, requestId }, now);
    await command("trade", "begin", start);
    for (let elapsed = 200; elapsed <= CIVIC_HOLD_MS; elapsed += 200) await command("trade", elapsed === CIVIC_HOLD_MS ? "complete" : "pulse", start + elapsed);
    await command("exchange", "complete", start + 2000);
    assert.equal(lease.inventory.items.find((s) => s.definitionId === "wood")?.quantity, 10);
    assert.equal(lease.inventory.items.find((s) => s.definitionId === "healing_potion")?.quantity, 1);
    assert.equal(civicState(lease).stars, 2);
    await assert.rejects(command("exchange", "complete", start + 2100), /24 hours/);
    // A new connection cannot bypass the durable inventory job cooldown.
    const requestId = randomUUID();
    const exchange = { userId: id, scope: "PUBLIC" as const, scopeId: "public", requestId, npcId: "other-farmer", expectedRevision: lease.inventory.revision, item: "wood" as const, quantity: 10, reward: "healing_potion" as const, rewardQuantity: 1, now: start + 2200, cooldownMs: 300000 };
    const first = await multiplayer.inventory.civicExchange(exchange);
    const replay = await multiplayer.inventory.civicExchange(exchange);
    assert.equal(replay.replayed, true); assert.equal(replay.snapshot.revision, first.snapshot.revision);
    assert.equal(replay.snapshot.items.find((s) => s.definitionId === "healing_potion")?.quantity, 2);
    await assert.rejects(multiplayer.inventory.civicExchange({ ...exchange, requestId: randomUUID(), expectedRevision: first.snapshot.revision }), /24 hours/);
    await assert.rejects(multiplayer.inventory.civicExchange({ ...exchange, npcId: "smith-borin", item: "iron", requestId: randomUUID(), expectedRevision: first.snapshot.revision }), /Bring 10/);
    civicState(lease).jailed = true; civicState(lease).concealedUntil = start + 86400000;
    await multiplayer.savePosition(lease, { x: 0, y: 1.1, z: 22 }, lease.vitals);
    lease.civic = freshCivicSave(); await multiplayer.loadPosition(lease, 0);
    assert.equal(civicState(lease).jailed, true); assert.equal(civicState(lease).stars, 2);
    assert.equal(civicState(lease).concealedUntil, start + 86400000);
    // A prison trade must roll back all ingredient removals if there is no room for its reward.
    const matchInventory = await multiplayer.inventory.getOrCreateSnapshot(id, "MATCH", "civic-prison-test");
    await prisma.itemStack.createMany({ data: Array.from({ length: 10 }, (_, slot) => ({ containerId: matchInventory.containerId, slot, definitionId: slot === 0 ? "stone" : "wooden_sword", quantity: slot === 0 ? 20 : 1 })) });
    await assert.rejects(multiplayer.inventory.civicExchange({ ...exchange, scope: "MATCH", scopeId: "civic-prison-test", npcId: "prison-ash", item: "stone", requestId: randomUUID(), expectedRevision: 0 }), /Make room/);
    const after = await multiplayer.inventory.getOrCreateSnapshot(id, "MATCH", "civic-prison-test");
    assert.equal(after.items.find((s) => s.definitionId === "stone")?.quantity, 20); assert.equal(after.revision, 0);

    // A held weapon and occupied hand swap atomically, with one item instance per hand.
    let hands = await multiplayer.inventory.grantItem(id, "MATCH", "civic-hands-test", "sword", 1);
    hands = await multiplayer.inventory.grantItem(id, "MATCH", "civic-hands-test", "iron_shield", 1);
    const sword = hands.items.find((i) => i.definitionId === "sword")!, shield = hands.items.find((i) => i.definitionId === "iron_shield")!;
    const equip = async (slot: "weapon" | "offhand" | "helmet", itemInstanceId: string | null) => {
      const result = await multiplayer.inventory.setEquipment({ userId: id, scope: "MATCH", scopeId: "civic-hands-test", requestId: randomUUID(), equipmentSlot: slot, itemInstanceId, expectedRevision: hands.revision });
      hands = result.snapshot; return result;
    };
    await equip("weapon", sword.id); await equip("offhand", shield.id);
    await equip("offhand", sword.id);
    assert.equal(hands.equipment.weapon, null); assert.equal(hands.equipment.offhand, sword.id);
    assert.deepEqual(hands.stats, { attack: 22, defense: 0 }); assert.equal(hands.items.length, 2);
    await assert.rejects(equip("weapon", shield.id), /cannot be equipped/);
    await equip("weapon", null); await equip("weapon", sword.id);
    assert.equal(hands.equipment.weapon, sword.id); assert.equal(hands.equipment.offhand, null);
    await assert.rejects(equip("helmet", sword.id), /cannot be equipped/);
    hands = await multiplayer.inventory.grantItem(id, "MATCH", "civic-hands-test", "healing_potion", 1);
    const potion = hands.items.find((i) => i.definitionId === "healing_potion")!;
    await assert.rejects(equip("weapon", potion.id), /cannot be equipped/);
    await equip("offhand", potion.id);
    const drank = await multiplayer.inventory.consumeItem({ userId: id, scope: "MATCH", scopeId: "civic-hands-test", requestId: randomUUID(), stackId: potion.id, expectedRevision: hands.revision, currentHp: 40 });
    assert.equal(drank.hp, 70); assert.equal(drank.snapshot.equipment.offhand, null);
    assert.ok(!drank.snapshot.items.some((i) => i.id === potion.id));

    // Chest claims consume a treasure key once, including lost-ACK retries with a new request ID.
    const chestBag = await multiplayer.inventory.grantItem(id, "MATCH", "civic-chest-test", "treasure_key", 2);
    const claim = { ...exchange, scope: "MATCH" as const, scopeId: "civic-chest-test", npcId: "locked-chest", item: "treasure_key" as const, quantity: 1, expectedRevision: chestBag.revision, claimId: "visit-one.locked-chest", requestId: randomUUID(), now: Date.now() };
    const loot = await multiplayer.inventory.civicExchange(claim);
    assert.equal(loot.snapshot.items.find((i) => i.definitionId === "treasure_key")?.quantity, 1);
    const lootRetry = await multiplayer.inventory.civicExchange({ ...claim, requestId: randomUUID(), expectedRevision: loot.snapshot.revision });
    assert.equal(lootRetry.replayed, true); assert.equal(lootRetry.snapshot.revision, loot.snapshot.revision);
    assert.equal(lootRetry.snapshot.items.find((i) => i.definitionId === "treasure_key")?.quantity, 1);
    await prisma.itemStack.updateMany({ where: { containerId: matchInventory.containerId, slot: 0 }, data: { definitionId: "treasure_key", quantity: 2 } });
    await assert.rejects(multiplayer.inventory.civicExchange({ ...claim, scopeId: "civic-prison-test", expectedRevision: 0, requestId: randomUUID(), claimId: "full-bag.chest" }), /Make room/);
    const rollback = await multiplayer.inventory.getOrCreateSnapshot(id, "MATCH", "civic-prison-test");
    assert.equal(rollback.items.find((i) => i.definitionId === "treasure_key")?.quantity, 2);

    // Exercise the actual prison command, not just the inventory transaction.
    civic.restore(lease);
    const chest = JAIL_CHESTS.find((c) => c.keyId)!;
    civic.jail.teleport(id, { x: chest.x + 1, y: 1.1, z: chest.z });
    const prisonCommand = (action: "loot_jail" | "trade" | "exchange", targetId: string, offerId?: "healing_potion" | "treasure_key") => civic!.command(lease, { action, targetId, phase: "complete", requestId: randomUUID(), locationRevision: lease.generation, ...(offerId ? { offerId } : {}) });
    await assert.rejects(prisonCommand("loot_jail", chest.id), /Requires Footlocker Key/); // each box names its own key
    lease.inventory = await multiplayer.inventory.grantItem(id, "PUBLIC", "public", chest.keyId!, 1);
    await prisonCommand("loot_jail", chest.id);
    assert.ok(!lease.inventory.items.some((i) => i.definitionId === chest.keyId!));
    assert.ok(lease.inventory.items.some((i) => i.definitionId === chest.itemId));
    assert.ok(civicState(lease).lootedChests.includes(chest.id));
    await assert.rejects(prisonCommand("loot_jail", chest.id), /already empty/);
    lease.inventory = await multiplayer.inventory.grantItem(id, "PUBLIC", "public", "wood", 2);
    const inmate = civic.residents.get("prison-nora")!;
    civic.jail.teleport(id, { x: inmate.x - 1, y: 1.1, z: inmate.z });
    const potionCount = lease.inventory.items.filter((i) => i.definitionId === "healing_potion").reduce((n, i) => n + i.quantity, 0);
    await prisonCommand("trade", inmate.def.id); await prisonCommand("exchange", inmate.def.id, "healing_potion");
    assert.equal(lease.inventory.items.filter((i) => i.definitionId === "healing_potion").reduce((n, i) => n + i.quantity, 0), potionCount + 2);
    await assert.rejects(prisonCommand("exchange", inmate.def.id, "treasure_key"), /24 hours/);
    const dailyOffer = { ...exchange, scope: "MATCH" as const, scopeId: "another-prison", npcId: inmate.def.id, quantity: 0, expectedRevision: 0, requestId: randomUUID(), now: Date.now() };
    await assert.rejects(multiplayer.inventory.civicExchange(dailyOffer), /24 hours/);
    const nextDay = await multiplayer.inventory.civicExchange({ ...dailyOffer, requestId: randomUUID(), now: Date.now() + NPC_TRADE_COOLDOWN_MS + 5000 });
    assert.equal(nextDay.replayed, false);

    await multiplayer.inventory.grantItem(id, "PUBLIC", "public", "key_armory", 1);
    await multiplayer.inventory.grantItem(id, "PUBLIC", "public", "key_chest_coffer", 1);
    lease.inventory = await multiplayer.inventory.grantItem(id, "PUBLIC", "public", "treasure_key", 1);
    const beforeEscape = lease.inventory.revision;
    civicState(lease).unlockedDoors.push("door-exit");
    civic.jail.teleport(id, JAIL_ESCAPE);
    await civic.command(lease, { action: "escape", phase: "complete", targetId: "escape", requestId: randomUUID(), locationRevision: lease.generation });
    assert.equal(civic.zone(lease), "village");
    assert.equal(lease.inventory.revision, beforeEscape + 1);
    assert.ok(!lease.inventory.items.some((item) => PRISON_KEY_IDS.includes(item.definitionId)));
    assert.ok(lease.inventory.items.some((item) => item.definitionId === "treasure_key"));
    assert.ok(world.actors.has(id));
    await multiplayer.inventory.grantItem(id, "PUBLIC", "public", "key_exit", 1);
    await multiplayer.loadPosition(lease, 0);
    assert.equal(civic.zone(lease), "village");
    assert.ok(!lease.inventory.items.some((item) => PRISON_KEY_IDS.includes(item.definitionId)));
  } finally {
    civic?.close(); physics?.close();
    if (id) await prisma.user.delete({ where: { id } });
    await app.close();
  }
});

test("dropping a bag repacks items that still fit and spills the rest instead of hiding them", { timeout: 30000 }, async () => {
  const { app, prisma, multiplayer } = buildApp(readConfig({ ...process.env, NODE_ENV: "test", GAME_PORT: "3122" }));
  let id = "";
  try {
    await app.ready();
    const unique = randomUUID();
    id = (await prisma.user.create({ data: { email: `bag-${unique}@example.test`, username: `bag_${unique.slice(0, 8)}`, passwordHash: "test-account-no-login" } })).id;
    let snap = await multiplayer.inventory.getOrCreateSnapshot(id);
    assert.equal(snap.publicEquipment.weapon, "wooden_sword", "a new player starts with a wooden sword in hand");
    const sword = snap.items[0]!;
    snap = (await multiplayer.inventory.dropItem({ userId: id, requestId: randomUUID(), stackId: sword.id, quantity: 1, expectedRevision: snap.revision })).snapshot;
    assert.equal(snap.publicEquipment.weapon, null);
    snap = await multiplayer.inventory.grantItem(id, "PUBLIC", "public", "royal_pack", 1);
    const bag = snap.items.find((i) => i.definitionId === "royal_pack")!;
    snap = (await multiplayer.inventory.setEquipment({ userId: id, requestId: randomUUID(), equipmentSlot: "bag", itemInstanceId: bag.id, expectedRevision: snap.revision })).snapshot;
    // 14 stone stacks past slot 9; once the bag leaves slot 0 the 10 base slots are free, so 4 must spill
    await prisma.itemStack.createMany({ data: Array.from({ length: 14 }, (_, i) => ({ containerId: snap.containerId, slot: 10 + i, definitionId: "stone", quantity: 1 })) });
    snap = await multiplayer.inventory.getOrCreateSnapshot(id);
    const result = await multiplayer.inventory.dropItem({ userId: id, requestId: randomUUID(), stackId: bag.id, quantity: 1, expectedRevision: snap.revision });
    assert.equal(result.dropped.definitionId, "royal_pack");
    assert.equal(result.spilled.length, 4);
    assert.equal(result.snapshot.items.length, 10);
    assert.ok(result.snapshot.items.every((i) => i.slot < result.snapshot.capacity));
    assert.equal(await prisma.itemStack.count({ where: { containerId: snap.containerId } }), 10, "nothing is left hidden past capacity");
  } finally {
    if (id) await prisma.user.delete({ where: { id } }).catch(() => {});
    await app.close();
  }
});
