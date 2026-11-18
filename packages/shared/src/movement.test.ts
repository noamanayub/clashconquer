import { test } from "node:test";
import assert from "node:assert/strict";
import {
  movementVector,
  MOVE,
  DEFAULT_PREFERENCES,
  preferencesSchema,
  appearanceSchema,
  SPAWN,
  OBSTACLES,
} from "./index.ts";
test("diagonal movement has the same maximum speed as axial movement", () => {
  const input = {
    forward: 1,
    right: 0,
    sprint: false,
    jump: false,
    dodge: false,
    yaw: Math.PI,
  };
  const axial = movementVector(input, 100),
    diagonal = movementVector({ ...input, right: 1 }, 100);
  assert.ok(
    Math.abs(
      Math.hypot(axial.x, axial.z) - Math.hypot(diagonal.x, diagonal.z),
    ) < 1e-8,
  );
  assert.equal(Math.hypot(axial.x, axial.z), MOVE.run);
  assert.equal(
    Math.hypot(...Object.values(movementVector({ ...input, sprint: true }, 0))),
    MOVE.run,
  );
});
test("bindings reject conflicts and unsupported key identifiers", () => {
  assert.equal(
    preferencesSchema.safeParse({
      ...DEFAULT_PREFERENCES,
      bindings: { ...DEFAULT_PREFERENCES.bindings, jump: "KeyW" },
    }).success,
    false,
  );
  assert.equal(
    preferencesSchema.safeParse({
      ...DEFAULT_PREFERENCES,
      bindings: { ...DEFAULT_PREFERENCES.bindings, jump: "Escape" },
    }).success,
    false,
  );
});
test("strafe direction agrees with a camera looking north", () => {
  const input = {
    forward: 0,
    right: 1,
    sprint: false,
    jump: false,
    dodge: false,
    yaw: Math.PI,
  };
  assert.ok(movementVector(input, 100).x > 0);
  assert.ok(movementVector({ ...input, right: -1 }, 100).x < 0);
  assert.equal(
    Math.hypot(...Object.values(movementVector({ ...input, walk: true }, 100))),
    MOVE.walk,
  );
});
test("unapproved cosmetics are rejected and spawn is outside authored obstacles", () => {
  assert.equal(
    appearanceSchema.safeParse({
      cape: "legendary",
      hair: "ember",
      skin: "sunlit",
    }).success,
    false,
  );
  for (const obstacle of OBSTACLES)
    assert.ok(
      Math.abs(SPAWN[0] - obstacle.position[0]) > obstacle.size[0] / 2 + 0.3 ||
        Math.abs(SPAWN[2] - obstacle.position[2]) > obstacle.size[2] / 2 + 0.3,
      `${obstacle.id} obstructs spawn`,
    );
});
