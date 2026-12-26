import assert from "node:assert/strict";
import { test } from "node:test";
import { Color } from "three";
import { bakeCracks } from "./ValleyGround";
import { valleyHaze } from "./ValleySky";
import { SUN_DIR } from "./common";

test("the broken ground repeats without a seam and holds both cracks and whole plates", () => {
  const n = 256, map = bakeCracks(n), at = (x: number, y: number) => map[(y * n + x) * 4];
  let across = 0, inside = 0, cracked = 0, whole = 0;
  for (let i = 0; i < n; i++) {
    across = Math.max(across, Math.abs(at(n - 1, i) - at(0, i)), Math.abs(at(i, n - 1) - at(i, 0)));
    for (let x = 1; x < n; x++) inside = Math.max(inside, Math.abs(at(x, i) - at(x - 1, i)));
    for (let x = 0; x < n; x++) { if (at(x, i) < 12) cracked++; if (at(x, i) > 90) whole++; }
  }
  assert.ok(across <= inside, `step over the seam ${across}, elsewhere ${inside}`);
  assert.ok(cracked > n * n * 0.03 && whole > n * n * 0.3, `${cracked} cracked, ${whole} whole`);
});

test("distance is brightest and warmest under the sun", () => {
  const sun = valleyHaze(SUN_DIR.x, SUN_DIR.z, new Color()), back = valleyHaze(-SUN_DIR.x, -SUN_DIR.z, new Color());
  assert.ok(sun.r > back.r * 3 && sun.r / sun.b > 2 && back.b > back.r);
});
