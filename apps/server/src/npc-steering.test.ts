import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA_ENTRY, BUILDINGS, HUB_ROADS, MAP_COLLIDERS, civicLineOfSight } from "@clash/shared";
import { canWalk, crowds, overBridge, wayAround } from "./multiplayer/npc-steering.ts";

type Point = { x: number; z: number };
const wall = (x: number, z: number, w: number, d: number) => ({ position: [x, 1.5, z], size: [w, 3, d] });
function walk(from: Point, goal: Point, boxes: readonly { position: readonly number[]; size: readonly number[] }[], legs = 40) {
  let at = from;
  for (let i = 0; i < legs; i++) {
    if (civicLineOfSight(at, goal, boxes)) return i;
    const next = wayAround(at, goal, boxes);
    assert.ok(next, `stuck at ${at.x},${at.z}`);
    assert.ok(civicLineOfSight(at, next, boxes), "every leg is walkable");
    at = next;
  }
  return -1;
}

test("walkers find their way out of a dead end and round a house", () => {
  const pocket = [wall(0, 5, 10, 0.4), wall(-5, 0, 0.4, 10), wall(5, 0, 0.4, 10)];
  assert.ok(walk({ x: 0, z: 0 }, { x: 0, z: 12 }, pocket) > 0);
  const house = BUILDINGS.find((b) => b.id !== "castle")!;
  const from = { x: house.x + house.foot.x0 - 3, z: house.z }, goal = { x: house.x + house.foot.x1 + 3, z: house.z };
  assert.ok(walk(from, goal, MAP_COLLIDERS) >= 0);
});

test("the arena and the castle do not turn a walker to and fro", () => {
  for (const [from, goal] of [[{ x: 20.3, z: 166 }, ARENA_ENTRY], [{ x: 20.3, z: 176 }, ARENA_ENTRY], [{ x: 0.4, z: -73.1 }, { x: 1, z: -36 }], [{ x: -1.5, z: -73.1 }, { x: 1, z: -36 }]] as const)
    assert.ok(walk(from, goal, MAP_COLLIDERS, 8) >= 0, `${from.x},${from.z}`);
});

test("someone right against a thin fence is not sent through it", () => {
  const fence = [wall(0, 0, 0.12, 14)], from = { x: 0.28, z: 0 };
  const next = wayAround(from, { x: -30, z: 0 }, fence)!;
  assert.ok(canWalk(from, next, fence) && next.x > 0);
  assert.ok(walk(from, { x: -30, z: 0 }, fence, 8) > 0);
});

test("a sealed walker reports no way instead of a false one", () => {
  const cell = [wall(0, 1, 3, 0.4), wall(0, -1, 3, 0.4), wall(1, 0, 0.4, 3), wall(-1, 0, 0.4, 3)];
  const next = wayAround({ x: 0, z: 0 }, { x: 0, z: 9 }, cell);
  assert.ok(!next || Math.hypot(next.x, next.z) < 1);
});

test("crossing the river goes to a bridge, then over it", () => {
  const goal = { x: 30, z: -60 }, first = overBridge({ x: 22, z: 10 }, goal);
  assert.ok(HUB_ROADS.some((x) => Math.abs(x - first.x) <= 1) && first.z > -24);
  assert.ok(overBridge(first, goal).z < -34);
  assert.equal(overBridge({ x: 22, z: 10 }, { x: 0, z: 0 }).x, 0);
  const road = HUB_ROADS[0]!;
  assert.ok(overBridge({ x: road + 1, z: -28 }, { x: road - 90, z: 40 }).x > road - 2, "on the deck, straight on to the bank");
});

test("walkers avoid closing on others but may always step away", () => {
  const other = [{ x: 0, z: 1 }];
  assert.equal(crowds({ x: 0, z: 0 }, { x: 0, z: 0.4 }, other), true);
  assert.equal(crowds({ x: 0, z: 0.6 }, { x: 0, z: 0.5 }, other), false);
});
