import { test } from "node:test";
import assert from "node:assert/strict";
import { CRAFTING_RECIPES, ITEM_DEFINITIONS, LEGENDARY_CHESTS, LEGENDARY_LOOT, RESOURCE_NODES, buildPatternGrid, elementalDurationMs, itemEffect, matchCraftingGrid, effectiveItemStats, isShield, isPotion, equipmentVitalBonus, deriveLoadoutStats, EMPTY_EQUIPPED_ITEMS, loadoutVitalLimits } from "./index.ts";
test("element duration stays one second through level ten and grows each level afterwards", () => {
  assert.equal(elementalDurationMs(1), 1000); assert.equal(elementalDurationMs(10), 1000);
  assert.equal(elementalDurationMs(11), 2000); assert.equal(elementalDurationMs(14), 5000);
  assert.equal(itemEffect("fire_sword", 12)?.duration, 3000);
  assert.equal(itemEffect("fire_shield", 12)?.duration, 3000);
  assert.equal(itemEffect("poison_potion")?.duration, 5000);
  assert.ok(effectiveItemStats(ITEM_DEFINITIONS.lightning_sword, 11).attack > ITEM_DEFINITIONS.lightning_sword.stats.attack);
  assert.ok(isShield("fire_shield")); assert.ok(isPotion("poison_potion"));
});
test("all elemental recipes resolve and their stones come only from unique hidden legendary chests", () => {
  for (const recipe of CRAFTING_RECIPES) assert.equal(matchCraftingGrid(buildPatternGrid(recipe))?.id, recipe.id, recipe.id);
  assert.equal(new Set(LEGENDARY_CHESTS.map((c) => c.zone)).size, LEGENDARY_CHESTS.length);
  assert.ok(LEGENDARY_LOOT.every((loot) => ITEM_DEFINITIONS[loot.definitionId].rarity === "legendary" && !RESOURCE_NODES.some((n) => n.definitionId === loot.definitionId)));
});
test("weapons provide strength only while armor vitality scales with rarity and power", () => {
  assert.deepEqual(equipmentVitalBonus(ITEM_DEFINITIONS.fire_sword, 50), { health: 0, stamina: 0 });
  assert.deepEqual(equipmentVitalBonus(ITEM_DEFINITIONS.leather_tunic), { health: 15, stamina: 9 });
  assert.deepEqual(equipmentVitalBonus(ITEM_DEFINITIONS.fire_shield, 11), { health: 45, stamina: 27 });
  const items = ["iron_shield", "iron_helmet", "chest_armor", "iron_pants"].map((definitionId, slot) => ({ id: definitionId, definitionId: definitionId as "iron_shield" | "iron_helmet" | "chest_armor" | "iron_pants", quantity: 1, slot }));
  const loadout = deriveLoadoutStats(items, { ...EMPTY_EQUIPPED_ITEMS, offhand: "iron_shield", helmet: "iron_helmet", chest: "chest_armor", pants: "iron_pants" });
  assert.equal(loadout.stats.attack, 10);
  assert.deepEqual(loadoutVitalLimits(loadout.stats), { maxHp: 152, maxStamina: 132 });
});
