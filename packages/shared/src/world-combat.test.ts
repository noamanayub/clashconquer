import { test } from "node:test";
import assert from "node:assert/strict";
import { withinMeleeArc, shieldImpact } from "./world-combat.ts";
import { initialMotion, NEUTRAL_INPUT, stepMotion } from "./motion.ts";

test("melee checks reach and facing instead of hitting behind the attacker", () => {
  const origin = { x: 0, z: 0 };
  assert.ok(withinMeleeArc(origin, { x: 0, z: 2 }, 0));
  assert.ok(!withinMeleeArc(origin, { x: 0, z: -2 }, 0));
  assert.ok(!withinMeleeArc(origin, { x: 0, z: 3.1 }, 0));
  assert.ok(withinMeleeArc(origin, { x: 2, z: 0 }, Math.PI / 2));
});
test("shields absorb frontal hits, spend stamina and break when exhausted", () => {
  assert.deepEqual(shieldImpact(20, 100, true, true), { damage: 0, stamina: 82, blocked: true });
  assert.deepEqual(shieldImpact(20, 10, true, true), { damage: 20, stamina: 0, blocked: false });
  assert.deepEqual(shieldImpact(20, 100, false, true), { damage: 20, stamina: 100, blocked: false });
  assert.equal(shieldImpact(20, 100, true, false).damage, 20);
});
test("knockback goes through the movement collision resolver and decays", () => {
  const initial = { ...initialMotion(), knockbackX: 2.5 };
  let displacement = 0;
  const next = stepMotion(initial, NEUTRAL_INPUT, (desired) => {
    displacement = desired.x;
    return { x: initial.x, y: initial.y, z: initial.z, grounded: true };
  });
  assert.ok(displacement > 0);
  assert.equal(next.x, initial.x, "a blocking collider stops the push");
  assert.ok(next.knockbackX! < initial.knockbackX);
});
