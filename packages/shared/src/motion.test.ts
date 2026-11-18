import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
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
