import assert from "node:assert/strict";
import { test } from "node:test";
import { skeletonParts } from "./skeleton-body.ts";

test("a skeleton is four meshes tied to the fifteen bones of the rig, light enough for a guard post", () => {
  const parts = skeletonParts();
  let triangles = 0;
  for (const [name, geo] of Object.entries(parts)) {
    const bones = geo.getAttribute("skinIndex"), weights = geo.getAttribute("skinWeight"), p = geo.getAttribute("position");
    triangles += geo.index!.count / 3;
    for (let i = 0; i < p.count; i++) {
      assert.ok(bones.getX(i) < 15 && bones.getY(i) < 15, name);
      assert.ok(Math.abs(weights.getX(i) + weights.getY(i) - 1) < 1e-6, name);
      assert.ok(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i)), name);
      assert.ok(p.getY(i) > -0.01 && p.getY(i) < 1.85, `${name} at ${p.getY(i)}`);
    }
  }
  assert.equal(Object.keys(parts).length, 4);
  assert.ok(triangles < 24000, `${triangles}`);
});
