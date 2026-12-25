import assert from "node:assert/strict";
import { test } from "node:test";
import { BIRDS, birdPose, createBirdPose } from "./bird-flight.ts";
import { NOISE_SIZE, bakeNoise } from "./noise.ts";

test("the shared noise tiles without a seam and uses its range", () => {
  const n = NOISE_SIZE, data = bakeNoise();
  for (const channel of [0, 1]) {
    let seam = 0, inside = 0, low = 255, high = 0;
    for (let y = 0; y < n; y++) {
      const at = (x: number) => data[(y * n + x) * 4 + channel]!;
      seam += Math.abs(at(n - 1) - at(0));
      inside += Math.abs(at(n / 2) - at(n / 2 + 1));
      for (let x = 0; x < n; x += 4) { low = Math.min(low, at(x)); high = Math.max(high, at(x)); }
    }
    assert.ok(seam < inside * 2.5 + n, `channel ${channel} jumps at the edge (${seam} vs ${inside})`);
    assert.ok(high - low > 120, `channel ${channel} is flat (${low}..${high})`);
  }
});

test("birds fly forward, smoothly, and stay above the rooftops", () => {
  const a = createBirdPose(), b = createBirdPose();
  for (let i = 0; i < BIRDS; i++)
    for (let t = 0; t < 120; t += 1.7) {
      birdPose(i, t, a);
      birdPose(i, t + 0.05, b);
      const dx = b.x - a.x, dz = b.z - a.z, speed = Math.hypot(dx, dz) / 0.05;
      assert.ok(speed > 2 && speed < 22, `bird ${i} at ${speed.toFixed(1)} m/s`);
      assert.ok((dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw)) / 0.05 > speed * 0.95, `bird ${i} flies where it faces`);
      assert.ok(a.y > 8 && a.y < 60, `bird ${i} at ${a.y.toFixed(1)} m`);
      assert.ok(a.effort > 0 && a.effort <= 1);
    }
});
