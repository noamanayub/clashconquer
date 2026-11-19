import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_EQUIPPED_ITEMS, ITEM_DEFINITIONS, canEquipInSlot, deriveLoadoutStats, prisonTradeOffers, resolvePrisonTradeForInventory } from "./index.ts";

test("prison trades omit owned and unlocked door keys, with potion and treasure-key alternatives", () => {
  const items = [{ definitionId: "key_exit" as const, quantity: 1 }, { definitionId: "stone" as const, quantity: 2 }];
  const offers = prisonTradeOffers(items, false, ["door-cell", "door-armory"]);
  assert.ok(!offers.some((o) => ["key_exit", "key_cell", "key_armory"].includes(o.reward)));
  assert.ok(offers.some((o) => o.reward === "healing_potion"));
  assert.ok(offers.some((o) => o.reward === "treasure_key"));
  assert.equal(resolvePrisonTradeForInventory(items, false, ["door-cell", "door-armory"]).reward, "healing_potion");
  assert.ok(prisonTradeOffers(items, true).every((o) => o.quantity === 0));
});
test("hand transfers preserve loadout stats and never double-count one item", () => {
  const items = [{ id: "sword", slot: 0, definitionId: "sword" as const, quantity: 1 }, { id: "shield", slot: 1, definitionId: "iron_shield" as const, quantity: 1 }];
  assert.ok(canEquipInSlot(ITEM_DEFINITIONS.sword, "offhand"));
  assert.ok(!canEquipInSlot(ITEM_DEFINITIONS.iron_shield, "weapon"));
  assert.ok(canEquipInSlot(ITEM_DEFINITIONS.healing_potion, "offhand"));
  assert.ok(!canEquipInSlot(ITEM_DEFINITIONS.healing_potion, "weapon"));
  assert.ok(!canEquipInSlot(ITEM_DEFINITIONS.sword, "helmet"));
  assert.deepEqual(deriveLoadoutStats(items, { ...EMPTY_EQUIPPED_ITEMS, weapon: "shield", offhand: "sword" }).stats, { attack: 22, defense: 0 });
  assert.equal(deriveLoadoutStats(items, { ...EMPTY_EQUIPPED_ITEMS, weapon: "sword", offhand: "sword" }).stats.attack, 22);
});
