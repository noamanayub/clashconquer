import assert from "node:assert/strict";
import { test } from "node:test";
import { CLOTHES_IDS, DEFAULT_APPEARANCE, EMPTY_PUBLIC_EQUIPMENT, ITEM_DEFINITIONS, WORLD_SHOPS, appearanceSchema, deriveLoadoutStats, drawsTeasing, EMPTY_EQUIPPED_ITEMS, isClothes } from "./index.ts";

test("looks saved before body, face and clothes could be chosen still load", () => {
  assert.deepEqual(appearanceSchema.parse({ cape: "azure", hair: "onyx", skin: "umber" }), { cape: "azure", hair: "onyx", skin: "umber", body: "man", build: "athletic", bust: "medium", face: 0, clothes: "farmer" });
});

test("clothes are worn by anybody, change only the look, and can be bought", () => {
  const item = { id: "a", slot: 0, definitionId: "clothes_kirtle" as const, quantity: 1 };
  const { publicEquipment, stats } = deriveLoadoutStats([item], { ...EMPTY_EQUIPPED_ITEMS, outfit: "a" });
  assert.equal(publicEquipment.outfit, "clothes_kirtle");
  assert.deepEqual(stats, { attack: 10, defense: 0 });
  assert.equal(deriveLoadoutStats([item], { ...EMPTY_EQUIPPED_ITEMS, chest: "a" }).publicEquipment.chest, null);
  const sold = new Set(WORLD_SHOPS.flatMap((shop) => shop.offers.map((offer) => offer.item)).filter(isClothes));
  assert.equal(sold.size, CLOTHES_IDS.length);
  assert.ok(CLOTHES_IDS.every((id) => ITEM_DEFINITIONS[id].equipmentSlot === "outfit"));
});

test("the village teases only about clothes that show", () => {
  const man = DEFAULT_APPEARANCE, woman = { ...man, body: "woman" as const, clothes: "kirtle" as const };
  assert.ok(!drawsTeasing(man, EMPTY_PUBLIC_EQUIPMENT) && !drawsTeasing(woman, EMPTY_PUBLIC_EQUIPMENT));
  assert.ok(drawsTeasing(man, { ...EMPTY_PUBLIC_EQUIPMENT, outfit: "clothes_kirtle" }));
  assert.ok(drawsTeasing(woman, { ...EMPTY_PUBLIC_EQUIPMENT, outfit: "clothes_braces" }));
  assert.ok(!drawsTeasing({ ...man, clothes: "kirtle" }, { ...EMPTY_PUBLIC_EQUIPMENT, chest: "chest_armor" }));
});
