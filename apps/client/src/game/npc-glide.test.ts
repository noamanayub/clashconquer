import { test } from "node:test";
import assert from "node:assert/strict";
import { settle } from "./npc-glide.ts";

test("uneven server steps become an even walk, and a teleport jumps", () => {
  const at = { x: 0, z: 0 }, speed = { x: 0, z: 0 }, target = { x: 0, z: 0 };
  let slowest = Infinity, fastest = 0;
  for (let frame = 0; frame < 240; frame++) {
    if (frame % 6 === 0) target.x += 0.22; // ten steps a second
    const before = at.x;
    settle(at, speed, target, 0.12, 1 / 60);
    if (frame > 60) { slowest = Math.min(slowest, at.x - before); fastest = Math.max(fastest, at.x - before); }
  }
  assert.ok(slowest > 0 && fastest < slowest * 2.2, `${slowest} to ${fastest}`);
  for (let i = 0; i < 90; i++) settle(at, speed, target, 0.12, 1 / 60);
  assert.ok(Math.abs(at.x - target.x) < 1e-3, "it arrives and does not swing past");
  target.z = 40;
  settle(at, speed, target, 0.12, 1 / 60);
  assert.equal(at.z, 40);
});
