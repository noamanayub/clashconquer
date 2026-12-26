import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  BASE_INVENTORY_SLOTS,
  ARTISAN_GEAR_IDS,
  CLOTHES_IDS,
  CONTENT_VERSION,
  CRAFTING_RECIPES,
  EMPTY_EQUIPPED_ITEMS,
  EMPTY_PUBLIC_EQUIPMENT,
  GATHER_RANGE,
  INVENTORY_SLOTS,
  ITEM_DEFINITIONS,
  ITEM_IDS,
  MOVE,
  OBSTACLES,
  PROTOCOL_VERSION,
  RESOURCE_NODES,
  buildPatternGrid,
  canGatherNode,
  computeResourceCooldownMs,
  deriveLoadoutStats,
  getRecipeIngredients,
  canEquipInSlot,
  instrumentAbility,
  weaponAbility,
  matchCraftingGrid,
  nearestResourceNode,
} from "./index.ts";
import {
  equipmentSetSchema,
  inventoryMoveSchema,
  itemConsumeSchema,
  worldInteractSchema,
} from "./multiplayer.ts";

test("item catalog defines all phase 3+ items with bounded stack limits and stats", () => {
  assert.deepEqual([...ITEM_IDS].sort(), [
    ...ARTISAN_GEAR_IDS,
    ...CLOTHES_IDS,
    "blackglass_bread",
    "blackglass_stew",
    "raw_meat",
    "leather",
    "wheat",
    "corn",
    "cabbage",
    "pumpkin",
    "wood",
    "stone",
    "iron",
    "rare_gem",
    "wooden_sword",
    "stone_sword",
    "sword",
    "gem_sword",
    "wooden_shield",
    "iron_shield",
    "leather_helmet",
    "iron_helmet",
    "leather_tunic",
    "chest_armor",
    "guard_uniform",
    "leather_pants",
    "iron_pants",
    "leather_satchel",
    "explorer_pack",
    "royal_pack",
    "infinite_bag",
    "healing_potion",
    "key_cell",
    "key_armory",
    "key_warden",
    "key_corridor",
    "key_exit",
    "key_chest_footlocker",
    "key_chest_armory",
    "key_chest_coffer",
    "key_chest_infirmary",
    "treasure_key",
    "fire_stone", "lightning_stone", "venom_stone", "fire_sword", "lightning_sword", "fire_shield", "lightning_shield", "strong_healing_potion", "poison_potion", "fire_potion", "lightning_potion",
  ].sort());
  assert.equal(ITEM_DEFINITIONS.wood.maxStack, 99);
  assert.equal(ITEM_DEFINITIONS.stone.maxStack, 99);
  assert.equal(ITEM_DEFINITIONS.iron.maxStack, 99);
  assert.equal(ITEM_DEFINITIONS.rare_gem.maxStack, 99);
  assert.equal(ITEM_DEFINITIONS.rare_gem.rarity, "rare");
  assert.equal(ITEM_DEFINITIONS.sword.maxStack, 1);
  assert.equal(ITEM_DEFINITIONS.sword.equipmentSlot, "weapon");
  assert.ok(ITEM_DEFINITIONS.sword.stats.attack > 0);
  assert.equal(ITEM_DEFINITIONS.chest_armor.maxStack, 1);
  assert.equal(ITEM_DEFINITIONS.chest_armor.equipmentSlot, "chest");
  assert.ok(ITEM_DEFINITIONS.chest_armor.stats.defense > 0);
  assert.equal(ITEM_DEFINITIONS.healing_potion.maxStack, 5);
  assert.equal(ITEM_DEFINITIONS.healing_potion.stats.healHp, 30);
});

test("artisan recipes match the published ingredients and each item equips for its world ability", () => {
  const ingredients = {
    quickstep_knife: { iron: 2, wood: 1 },
    reedsteel_glaive: { iron: 3, wood: 2 },
    hearthbreaker_maul: { stone: 3, iron: 2, wood: 1 },
    galeweave_bow: { wood: 4, wheat: 2, rare_gem: 1 },
    stormglass_scepter: { lightning_stone: 1, wood: 3, rare_gem: 1 },
    hearthsong_lute: { wood: 4, wheat: 2 },
    wayfarer_flute: { wood: 2, wheat: 1, rare_gem: 1 },
    ironbeat_drum: { wood: 3, iron: 2, stone: 1 },
  };
  for (const id of ARTISAN_GEAR_IDS) {
    const recipe = CRAFTING_RECIPES.find((entry) => entry.outputId === id)!;
    assert.deepEqual(getRecipeIngredients(recipe), ingredients[id]);
    assert.equal(matchCraftingGrid(buildPatternGrid(recipe))?.outputId, id);
    const def = ITEM_DEFINITIONS[id];
    if (def.category === "instrument") {
      assert.ok(instrumentAbility(id));
      assert.ok(canEquipInSlot(def, "offhand"));
      assert.ok(!canEquipInSlot(def, "weapon"));
    } else {
      assert.ok(weaponAbility(id));
      assert.ok(canEquipInSlot(def, "weapon"));
    }
  }
});

test("gear and potions only spawn in treasure boxes, while natural resources are infinite with escalating 5s->23s->5s cooldown", () => {
  for (const node of RESOURCE_NODES) {
    if (
      node.definitionId === "sword" ||
      node.definitionId === "chest_armor" ||
      node.definitionId === "healing_potion"
    ) {
      assert.equal(node.kind, "chest", `${node.id} must be inside a chest`);
      assert.ok(
        node.maxClaims === 1 || node.maxClaims === 5,
        `${node.id} maxClaims must be 1 or 5`,
      );
      assert.ok(!node.infinite, `${node.id} must not be infinite`);
    } else {
      assert.equal(node.infinite, true, `${node.id} must be infinite`);
    }
  }
  const expected = [5_000, 7_000, 9_000, 11_000, 13_000, 15_000, 17_000, 19_000, 21_000, 23_000];
  for (let i = 0; i < 10; i++) {
    assert.equal(computeResourceCooldownMs(i), expected[i]);
  }
  assert.equal(computeResourceCooldownMs(10), 5_000);
  assert.equal(computeResourceCooldownMs(11), 7_000);
});

test("resource nodes cover every base resource and treasure-box item and sit outside solid world obstacles", () => {
  const covered = new Set(RESOURCE_NODES.map((n) => n.definitionId));
  for (const id of [
    "wood",
    "stone",
    "iron",
    "rare_gem",
    "sword",
    "chest_armor",
    "healing_potion",
  ] as const)
    assert.ok(covered.has(id), `Missing resource node for ${id}`);
  for (const node of RESOURCE_NODES) {
    assert.ok(
      Math.abs(node.x) < MOVE.bounds && Math.abs(node.z) < MOVE.bounds,
      `${node.id} out of bounds`,
    );
    for (const obstacle of OBSTACLES) {
      const overlap =
        Math.abs(node.x - obstacle.position[0]) < obstacle.size[0] / 2 + 0.25 &&
        Math.abs(node.z - obstacle.position[2]) < obstacle.size[2] / 2 + 0.25 &&
        Math.abs(node.y - obstacle.position[1]) < obstacle.size[1] / 2 + 0.25;
      assert.ok(!overlap, `${node.id} overlaps obstacle ${obstacle.id}`);
    }
  }
});

test("canGatherNode enforces 2.5m range and rejects wall-obstructed collection", () => {
  const hearthNode = RESOURCE_NODES.find((n) => n.id === "node-potion-hearth")!;
  // Outside Hearth cottage east wall, 0.7m away with clear line of sight
  assert.equal(
    canGatherNode(hearthNode, hearthNode.x + 0.7, 1.1, hearthNode.z),
    true,
  );
  // Outside but beyond 2.5m range
  assert.equal(
    canGatherNode(
      hearthNode,
      hearthNode.x + GATHER_RANGE + 0.2,
      1.1,
      hearthNode.z,
    ),
    false,
  );
  // Inside Hearth cottage (-10.8, 1.1, 3.0) is only 1.7m from (-9.1, 0.45, 3.0) but separated by the solid east wall at x=-10
  assert.equal(canGatherNode(hearthNode, -10.8, 1.1, hearthNode.z), false);

  const states = RESOURCE_NODES.map((n) => ({
    ...n,
    available: true,
    respawnAt: null,
  }));
  assert.equal(
    nearestResourceNode(states, hearthNode.x + 0.5, 1.1, hearthNode.z)?.id,
    hearthNode.id,
  );
  assert.equal(nearestResourceNode(states, -10.8, 1.1, hearthNode.z), null);
});

test("deriveLoadoutStats computes attack and defense strictly from item definitions", () => {
  const swordStackId = randomUUID();
  const armorStackId = randomUUID();
  const items = [
    { id: swordStackId, slot: 0, definitionId: "sword" as const, quantity: 1 },
    {
      id: armorStackId,
      slot: 1,
      definitionId: "chest_armor" as const,
      quantity: 1,
    },
  ];
  const baseline = deriveLoadoutStats(items, EMPTY_EQUIPPED_ITEMS);
  assert.deepEqual(baseline.publicEquipment, { ...EMPTY_PUBLIC_EQUIPMENT, back: "sword" }); // unequipped sword goes on the back
  assert.deepEqual(baseline.stats, { attack: 10, defense: 0 });
  assert.equal(baseline.capacity, BASE_INVENTORY_SLOTS);

  const equipped = deriveLoadoutStats(items, {
    ...EMPTY_EQUIPPED_ITEMS,
    weapon: swordStackId,
    chest: armorStackId,
  });
  assert.deepEqual(equipped.publicEquipment, {
    ...EMPTY_PUBLIC_EQUIPMENT,
    weapon: "sword",
    chest: "chest_armor",
  });
  // an equipped bag takes the back over any spare weapon
  const bagged = deriveLoadoutStats([...items, { id: "bag-1", slot: 2, definitionId: "leather_satchel" as const, quantity: 1 }], { ...EMPTY_EQUIPPED_ITEMS, bag: "bag-1" });
  assert.equal(bagged.publicEquipment.back, "leather_satchel");
  assert.deepEqual(equipped.stats, {
    attack: 10 + ITEM_DEFINITIONS.sword.stats.attack,
    defense: ITEM_DEFINITIONS.chest_armor.stats.defense,
    healthBonus: 15,
    staminaBonus: 9,
  });

  // 8x8 crafting recipes all resolve unambiguously from their pattern
  for (const recipe of CRAFTING_RECIPES) {
    const grid = buildPatternGrid(recipe);
    const matched = matchCraftingGrid(grid);
    assert.equal(matched?.id, recipe.id, `Recipe ${recipe.id} must match its 8x8 grid`);
  }
});

test("phase 3 realtime schemas enforce strict envelopes, slot bounds and reject forged stats", () => {
  const requestId = randomUUID();
  const locationRevision = randomUUID();
  assert.equal(
    worldInteractSchema.safeParse({
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision,
      entityId: "node-wood-village",
      expectedInventoryRevision: 0,
    }).success,
    true,
  );
  assert.equal(
    worldInteractSchema.safeParse({
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision,
      entityId: "node-wood-village",
      expectedInventoryRevision: 0,
      quantity: 99,
    }).success,
    false,
  );
  assert.equal(
    inventoryMoveSchema.safeParse({
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision,
      fromSlot: 0,
      toSlot: INVENTORY_SLOTS - 1,
      quantity: 5,
      expectedRevision: 1,
    }).success,
    true,
  );
  assert.equal(
    inventoryMoveSchema.safeParse({
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision,
      fromSlot: 0,
      toSlot: INVENTORY_SLOTS,
      quantity: 1,
      expectedRevision: 1,
    }).success,
    false,
  );
  assert.equal(
    equipmentSetSchema.safeParse({
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision,
      equipmentSlot: "weapon",
      itemInstanceId: randomUUID(),
      expectedRevision: 2,
    }).success,
    true,
  );
  assert.equal(
    equipmentSetSchema.safeParse({
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision,
      equipmentSlot: "weapon",
      itemInstanceId: randomUUID(),
      expectedRevision: 2,
      attack: 999,
    }).success,
    false,
  );
  assert.equal(
    itemConsumeSchema.safeParse({
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision,
      stackId: randomUUID(),
      expectedRevision: 3,
    }).success,
    true,
  );
  assert.ok(CONTENT_VERSION.startsWith("greenvalley-"));
});
