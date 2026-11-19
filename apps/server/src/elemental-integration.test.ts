import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { LEGENDARY_CHESTS, LEGENDARY_LOOT, CRAFTING_RECIPES, INITIAL_VITALS, freshCivicSave, loadoutVitalLimits, buildPatternGrid, type ResourceNodeDef } from "@clash/shared";
import type { Lease } from "./multiplayer/service.js";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { InventoryService } from "./multiplayer/inventory.js";

test("legendary claims are atomic across players, survive a fresh service, and roll back with a full bag", { timeout: 30000 }, async () => {
  const { app, prisma, multiplayer } = buildApp(readConfig({ ...process.env, NODE_ENV: "test", GAME_PORT: "3121" }));
  const ids: string[] = [];
  try {
    await app.ready();
    for (let i = 0; i < 2; i++) {
      const unique = randomUUID();
      const user = await prisma.user.create({ data: { email: `element-${unique}@example.test`, username: `el_${unique.slice(0, 8)}`, passwordHash: "test-only" } }); ids.push(user.id);
    }
    const inventory = multiplayer.inventory, scopeId = `legend-test-${randomUUID()}`;
    const node: ResourceNodeDef = { ...LEGENDARY_CHESTS[0], definitionId: "fire_stone", quantity: 6, kind: "chest", legendary: true, loot: LEGENDARY_LOOT };
    const snapshots = await Promise.all(ids.map((id) => inventory.getOrCreateSnapshot(id, "MATCH", scopeId)));
    const params = ids.map((userId, i) => ({ userId, scope: "MATCH" as const, scopeId, worldId: `legendary:${scopeId}`, node, claimEpoch: 1, requestId: randomUUID(), expectedInventoryRevision: snapshots[i].revision, respawnAt: Date.UTC(9999, 0, 1) }));
    const claims = await Promise.allSettled(params.map((p) => inventory.gatherNode(p)));
    assert.equal(claims.filter((r) => r.status === "fulfilled").length, 1);
    const winner = claims.findIndex((r) => r.status === "fulfilled");
    const won = await inventory.getOrCreateSnapshot(ids[winner], "MATCH", scopeId);
    assert.equal(won.items.length, 3); assert.ok(won.items.every((i) => i.quantity === 6));
    assert.equal((await inventory.gatherNode(params[winner])).replayed, true);
    const fresh = new InventoryService(prisma);
    assert.deepEqual(await fresh.legendaryClaims(scopeId), [node.id]);
    await assert.rejects(fresh.gatherNode({ ...params[1 - winner], requestId: randomUUID() }));
    const fullScope = `${scopeId}-full`;
    const full = await inventory.grantItem(ids[0], "MATCH", fullScope, "sword", 10);
    await assert.rejects(inventory.gatherNode({ ...params[0], scopeId: fullScope, worldId: `legendary:${fullScope}`, requestId: randomUUID(), expectedInventoryRevision: full.revision }), /full/);
    assert.deepEqual(await fresh.legendaryClaims(fullScope), []);
    assert.ok((await inventory.getOrCreateSnapshot(ids[0], "MATCH", fullScope)).items.every((i) => i.definitionId === "sword"));

    // New elemental recipes consume the catalog materials through the ordinary crafting transaction.
    let bag = await inventory.grantItem(ids[winner], "MATCH", scopeId, "iron", 20);
    bag = await inventory.grantItem(ids[winner], "MATCH", scopeId, "wood", 20);
    bag = await inventory.grantItem(ids[winner], "MATCH", scopeId, "stone", 20);
    for (const recipeId of ["craft-fire-sword", "craft-lightning-shield", "craft-poison-potion"]) {
      const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId)!;
      const crafted = await inventory.craftItem({ userId: ids[winner], scope: "MATCH", scopeId, requestId: randomUUID(), cells: buildPatternGrid(recipe), expectedRevision: bag.revision });
      bag = crafted.snapshot; assert.ok(bag.items.some((i) => i.definitionId === recipe.outputId));
    }
    const flask = bag.items.find((i) => i.definitionId === "poison_potion")!;
    await assert.rejects(inventory.spendThrownPotion(ids[winner], "MATCH", scopeId, flask.id, randomUUID(), bag.revision), /Hold a potion/);
    bag = (await inventory.setEquipment({ userId: ids[winner], scope: "MATCH", scopeId, requestId: randomUUID(), equipmentSlot: "offhand", itemInstanceId: flask.id, expectedRevision: bag.revision })).snapshot;
    const requestId = randomUUID();
    const spent = await inventory.spendThrownPotion(ids[winner], "MATCH", scopeId, flask.id, requestId, bag.revision);
    assert.equal(spent.snapshot.items.find((i) => i.id === flask.id)?.quantity, 1);
    assert.equal((await inventory.spendThrownPotion(ids[winner], "MATCH", scopeId, flask.id, requestId, bag.revision)).replayed, true);
    const last = await inventory.spendThrownPotion(ids[winner], "MATCH", scopeId, flask.id, randomUUID(), spent.snapshot.revision);
    assert.equal(last.snapshot.equipment.offhand, null); assert.ok(!last.snapshot.items.some((i) => i.id === flask.id));
    const lease = { userId: ids[winner], generation: randomUUID(), mode: "public", locationState: "WORLD", connected: true, revoked: false, vitals: { ...INITIAL_VITALS }, civic: freshCivicSave(), inputs: [], mutationQueue: Promise.resolve() } as unknown as Lease;
    await multiplayer.loadPosition(lease, 0);
    let publicBag = await inventory.grantItem(lease.userId, "PUBLIC", "public", "fire_shield", 1, 11);
    const armor = publicBag.items.find((i) => i.definitionId === "fire_shield")!;
    publicBag = (await inventory.setEquipment({ userId: lease.userId, requestId: randomUUID(), equipmentSlot: "offhand", itemInstanceId: armor.id, expectedRevision: publicBag.revision })).snapshot;
    publicBag = await inventory.grantItem(lease.userId, "PUBLIC", "public", "healing_potion", 1);
    const heal = publicBag.items.find((i) => i.definitionId === "healing_potion")!;
    const healed = await inventory.consumeItem({ userId: lease.userId, requestId: randomUUID(), stackId: heal.id, expectedRevision: publicBag.revision, currentHp: 135 });
    assert.equal(healed.hp, 145, "potions heal past 100 up to the equipped armor limit");
    lease.inventory = healed.snapshot;
    lease.vitals = { ...INITIAL_VITALS, ...loadoutVitalLimits(lease.inventory.stats), hp: healed.hp, stamina: 120 };
    await multiplayer.savePosition(lease, { x: 0, y: 1.1, z: 12 }, lease.vitals);
    const reconnected = { ...lease, generation: randomUUID(), vitals: { ...INITIAL_VITALS } };
    await multiplayer.loadPosition(reconnected, 0);
    assert.equal(reconnected.vitals.maxHp, 145); assert.equal(reconnected.vitals.hp, 145);
    assert.equal(reconnected.vitals.maxStamina, 127); assert.equal(reconnected.vitals.stamina, 120);
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: ids } } }); await app.close(); await prisma.$disconnect();
  }
});
