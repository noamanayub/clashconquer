import { test } from "node:test";
import assert from "node:assert/strict";
import { ITEM_DEFINITIONS } from "@clash/shared";
import { arrowTarget, statRows, visibleSlots } from "./inventory-view.ts";

const item = (slot: number) => ({ id: `${slot}`, slot, definitionId: "wood" as const, quantity: 1 });

test("item stats show the difference to the worn piece, also for what would be lost", () => {
  assert.deepEqual(statRows(ITEM_DEFINITIONS.sword, 2, { def: ITEM_DEFINITIONS.fire_sword, level: 1 }), [
    { label: "Attack", value: 14, delta: -4 }, { label: "Per level", value: 2, delta: null },
  ]);
  const potion = statRows(ITEM_DEFINITIONS.strong_healing_potion, 1, { def: ITEM_DEFINITIONS.wooden_shield, level: 1 });
  assert.equal(potion.find((row) => row.label === "Defense")?.delta, -5);
  assert.deepEqual(statRows(ITEM_DEFINITIONS.wood), []);
});
test("the bag draws locked slots up to 24 and keeps free room below the last item", () => {
  assert.equal(visibleSlots({ capacity: 10, items: [] }), 24);
  assert.equal(visibleSlots({ capacity: 999, items: [] }), 24);
  assert.equal(visibleSlots({ capacity: 999, items: [item(23)] }), 48);
  assert.equal(visibleSlots({ capacity: 999, items: [item(24)] }), 72);
  assert.equal(visibleSlots({ capacity: 999, items: [item(998)] }), 999);
});
test("arrow keys stop at the edges of the grid", () => {
  assert.equal(arrowTarget("ArrowDown", 2, 6, 24), 8);
  assert.equal(arrowTarget("ArrowDown", 20, 6, 24), null);
  assert.equal(arrowTarget("ArrowLeft", 0, 6, 24), null);
  assert.equal(arrowTarget("Enter", 3, 6, 24), null);
});
