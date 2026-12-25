import { test } from "node:test";
import assert from "node:assert/strict";
import { roundedBox, slabGeometry } from "./sdf.ts";
import { startTopple, topple } from "./topple.ts";
import { VFX_CAPACITY, VfxPool } from "./vfx-pool.ts";

test("a falling body lands within a second, bounces, and comes to rest flat", () => {
  for (const fps of [20, 60, 144]) {
    const body = startTopple();
    let first = 0, blows = 0;
    for (let i = 0; i < fps * 3; i++) if (topple(body, 1 / fps)) { blows++; first ||= body.time; }
    assert.ok(first > 0.3 && first < 1, `${fps} fps landed at ${first}`);
    assert.ok(blows >= 1 && blows < 5);
    assert.ok(Math.abs(body.angle - Math.PI / 2) < 0.02 && Math.abs(body.spin) < 0.2);
  }
});

test("slabs keep the footprint and flat top their colliders promise", () => {
  const inside = roundedBox(0.5, 0.5, 0.5, 0.1);
  assert.ok(inside(0, 0, 0) < 0 && inside(1, 0, 0) > 0);
  const p = slabGeometry().getAttribute("position");
  let top = -1;
  for (let i = 0; i < p.count; i++) {
    assert.ok(Math.max(Math.abs(p.getX(i)), Math.abs(p.getZ(i))) < 0.68 && Number.isFinite(p.getY(i)));
    top = Math.max(top, p.getY(i));
  }
  assert.ok(Math.abs(top - 0.5) < 0.04, `top at ${top}`);
});

test("particles reuse the oldest slots and never outgrow the pool", () => {
  const pool = new VfxPool(() => 0.5);
  for (let i = 0; i < 400; i++) pool.emit("hit", i, 1, 2, 3);
  assert.ok(pool.data.every((list) => list.length === VFX_CAPACITY * 4 && list.every(Number.isFinite)));
  const births = Array.from({ length: VFX_CAPACITY }, (_, i) => pool.data[0]![i * 4 + 3]!);
  assert.ok(Math.min(...births) > 350 && pool.dirty);
});
