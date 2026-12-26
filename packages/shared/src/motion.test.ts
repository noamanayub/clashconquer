import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  DODGE_TIME,
  dodgesBlows,
  initialMotion,
  stepMotion,
  NEUTRAL_INPUT,
  WORLD_HZ,
} from "./motion.ts";
import { worldInputSchema } from "./multiplayer.ts";
import { PROTOCOL_VERSION } from "./index.ts";
test("fixed-step motion bounds speed, normalizes diagonals, and charges edge-triggered dodge", () => {
  const ground = (d: { x: number; y: number; z: number }) => ({
    ...d,
    y: 0,
    grounded: true,
  });
  let straight = initialMotion({ x: 0, y: 1, z: 0 }),
    diagonal = { ...straight };
  for (let n = 0; n < WORLD_HZ; n++) {
    straight = stepMotion(straight, { ...NEUTRAL_INPUT, forward: 1 }, ground);
    diagonal = stepMotion(
      diagonal,
      { ...NEUTRAL_INPUT, forward: 1, right: 1 },
      ground,
    );
  }
  assert.ok(
    Math.abs(Math.hypot(diagonal.x, diagonal.z) - Math.abs(straight.z)) < 0.001,
  );
  const dodged = stepMotion(
    straight,
    { ...NEUTRAL_INPUT, dodge: true },
    ground,
  );
  assert.equal(dodged.stamina, 80);
  const held = stepMotion(dodged, { ...NEUTRAL_INPUT, dodge: true }, ground);
  assert.equal(held.stamina, 80);
});

test("a roll covers about four metres, slows as the body gets up, and only its first half avoids blows", () => {
  const ground = ({ x, z }: { x: number; y: number; z: number }) => ({ x, y: 0, z, grounded: true });
  let s = { ...initialMotion({ x: 0, y: 1, z: 0 }), grounded: true }, ticks = 0, safe = 0, last = Infinity;
  const from = { x: s.x, z: s.z };
  do {
    const before = s;
    s = stepMotion(s, { ...NEUTRAL_INPUT, dodge: true }, ground);
    if (s.animation !== "Dodge") break;
    const step = Math.hypot(s.x - before.x, s.z - before.z);
    assert.ok(step < last);
    last = step; ticks++;
    if (dodgesBlows(s)) safe++;
  } while (ticks < 100);
  const distance = Math.hypot(s.x - from.x, s.z - from.z);
  assert.ok(Math.abs(ticks / WORLD_HZ - DODGE_TIME) < 0.05, `${ticks} ticks`);
  assert.ok(distance > 3.4 && distance < 4.6, `${distance} m`);
  assert.ok(Math.abs(safe - ticks / 2) <= 1);
});

test("raising a shield plants the player and clears an active dodge until released", () => {
  const ground = ({ x, z }: { x: number; y: number; z: number }) => ({ x, y: 0, z, grounded: true });
  const start = { ...initialMotion({ x: 0, y: 1, z: 0 }), grounded: true };
  const block = { ...NEUTRAL_INPUT, yaw: 0.5, block: true, forward: 1, sprint: true, jump: true, dodge: true };
  const guarded = stepMotion(start, block, ground, true);
  assert.deepEqual([guarded.x, guarded.y, guarded.z, guarded.animation, guarded.facing], [0, 1, 0, "Block", 0.5]);
  assert.equal(guarded.stamina, 100);

  const rolled = stepMotion(start, { ...NEUTRAL_INPUT, dodge: true }, ground, true);
  const braced = stepMotion(rolled, block, ground, true);
  assert.deepEqual([braced.x, braced.z, braced.animation], [rolled.x, rolled.z, "Block"]);
  assert.ok(braced.dodgeUntil <= braced.tick);

  const released = stepMotion(guarded, { ...block, block: false }, ground, true);
  assert.notEqual(released.z, guarded.z);
  assert.equal(released.animation, "Run");
  assert.equal(released.vertical, -0.1);

  const bareGuard = stepMotion(start, { ...NEUTRAL_INPUT, block: true, forward: 1 }, ground);
  assert.notEqual(bareGuard.z, start.z);
});

test("movement contract rejects positions, elapsed time and impersonation claims", () => {
  const base = {
    protocolVersion: PROTOCOL_VERSION,
    locationRevision: randomUUID(),
    inputSeq: 1,
    input: { ...NEUTRAL_INPUT, walk: false },
  };
  assert.equal(worldInputSchema.safeParse(base).success, true);
  for (const extra of [{ x: 999 }, { dt: 10 }, { userId: randomUUID() }])
    assert.equal(
      worldInputSchema.safeParse({ ...base, ...extra }).success,
      false,
    );
  assert.equal(
    worldInputSchema.safeParse({
      ...base,
      input: { ...base.input, forward: 99 },
    }).success,
    false,
  );
});
