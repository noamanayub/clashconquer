import assert from "node:assert/strict";
import { test } from "node:test";
import { SCALE, gait, gaitDimensions, gaitPhaseDistance } from "./gait.ts";

const TAU = Math.PI * 2;
const UPPER = 0.43, LOWER = 0.42;

// where the leg puts the ankle, relative to the hip joint (z forward, y up)
function ankle(thigh: number, knee: number) {
  return {
    z: -UPPER * Math.sin(thigh) - LOWER * Math.sin(thigh + knee),
    y: -UPPER * Math.cos(thigh) - LOWER * Math.cos(thigh + knee),
  };
}

test("a planted foot stays put on the ground while the body passes over it", () => {
  for (const speed of [3.6, 5, 8]) {
    const d = gaitDimensions(speed);
    const samples = 40;
    let first: number | null = null;
    // once it carries weight (just after landing it is still reaching for the ground)
    for (let i = 6; i < samples - 3; i++) {
      const cycle = (i / samples) * d.stance;
      const phase = cycle * TAU;
      const g = gait(phase, speed);
      const a = ankle(g.left.thigh, g.left.knee);
      // body has moved forward by stride * cycle; the foot's world position must not change
      const world = a.z * SCALE + d.stride * cycle;
      first ??= world;
      assert.ok(Math.abs(world - first) < 0.012, `foot skates ${(world - first).toFixed(3)} m at ${speed}`);
      // and the sole is on the ground (ankle height above the ground stays small)
      assert.ok(g.hip + a.y > 0.03 && g.hip + a.y < 0.2, `ankle height at ${speed}`);
    }
  }
});

test("a step rolls from the heel onto the toes and the swing knee folds", () => {
  for (const speed of [3.6, 5, 8]) {
    const { stance } = gaitDimensions(speed);
    const at = (cycle: number) => gait(cycle * TAU, speed).left;
    assert.ok(at(0.01).foot < -0.1, `heel lands toes-up at ${speed}`);
    assert.ok(at(stance * 0.97).foot > 0.3, `toes push off at ${speed}`);
    const swing = at(stance + (1 - stance) * 0.4), mid = at(stance * 0.5);
    assert.ok(swing.knee > mid.knee + 0.4, `swing knee folds at ${speed}`);
    assert.ok(at(0.01).contact < at(stance * 0.5).contact + 1e-9 && at(stance * 0.5).contact > 0.99);
    assert.equal(swing.contact, 0);
  }
});

test("the cycle is continuous, and running sinks and quickens the stride", () => {
  for (const speed of [3.6, 5, 8]) {
    const n = 400;
    for (let i = 0; i < n; i++) {
      const a = gait((i / n) * TAU, speed), b = gait(((i + 1) / n) * TAU, speed);
      assert.ok(Math.abs(a.hip - b.hip) < 0.02, `hip pops at ${speed}`);
      for (const leg of ["left", "right"] as const)
        for (const key of ["thigh", "knee", "foot"] as const)
          assert.ok(Math.abs(a[leg][key] - b[leg][key]) < 0.2, `${leg} ${key} pops at ${speed}`);
    }
  }
  const walk = gaitDimensions(3.6), sprint = gaitDimensions(8);
  assert.ok(sprint.stride > walk.stride * 1.5);
  assert.ok(sprint.stance < walk.stance);
  // cadence stays within what a person manages at these (brisk) speeds
  for (const speed of [3.6, 5, 8]) assert.ok((2 * speed) / gaitDimensions(speed).stride < 5.5);
  assert.ok(Math.abs(gaitPhaseDistance(walk.stride, 3.6) - TAU) < 1e-9);
});
