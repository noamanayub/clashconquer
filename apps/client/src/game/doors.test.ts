import assert from "node:assert/strict";
import { test } from "node:test";
import type { ItemId } from "@clash/shared";
import { combat, nextBlow, nextHand } from "./doors";

const click = (weapon: ItemId | null, offhand: ItemId | null, now: number) => {
  const hand = nextHand({ weapon, offhand }, now), held = hand === "weapon" ? weapon : offhand, shield = held === "iron_shield";
  const blow = held && !shield ? held : nextBlow(hand, shield, now);
  if (!held || shield) combat.lastPunchAt = now;
  combat.attack = now; combat.attackHand = hand;
  return blow;
};
const clicks = (weapon: ItemId | null, offhand: ItemId | null, start: number) => [0, 1, 2, 3, 4].map((i) => click(weapon, offhand, start + i * 650));

test("the same click alternates the hands while the right one is empty", () => {
  assert.deepEqual(clicks(null, null, 10_000), ["jab", "cross", "hook", "uppercut", "jab"]);
  assert.deepEqual(clicks(null, "iron_shield", 20_000), ["cross", "bash", "uppercut", "bash", "cross"]);
  assert.deepEqual(clicks(null, "sword", 30_000), ["cross", "sword", "uppercut", "sword", "cross"]);
  assert.deepEqual(clicks("sword", "iron_shield", 40_000), Array(5).fill("sword"));
  assert.deepEqual(clicks(null, "healing_potion", 50_000), ["cross", "uppercut", "cross", "uppercut", "cross"]);
  // after a pause the combination starts over
  assert.equal(click(null, null, 60_000), "jab");
});
