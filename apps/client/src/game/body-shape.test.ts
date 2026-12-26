import assert from "node:assert/strict";
import test from "node:test";
import { BODY_TYPES, bodyShape, personBody, warpBody, warpPoint } from "./body-shape.ts";
import { humanBody } from "./human-body.ts";

const all = BODY_TYPES.flatMap((type) => [bodyShape(type), bodyShape(type, true)]);
const at = (x: number, y: number, z: number, arm: number, s: (typeof all)[number]) => warpPoint(x, y, z, arm, s, [0, 0, 0]);
/** is the point inside the warped circle or skirt of radius r around cx? */
function inside(p: number[], loop: number[][]) {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, , az] = loop[i]!, [bx, , bz] = loop[j]!;
    if (az! > p[2]! !== bz! > p[2]! && p[0]! < ((bx! - ax!) * (p[2]! - az!)) / (bz! - az!) + ax!) hit = !hit;
  }
  return hit;
}
const ring = (cx: number, y: number, r: number, depth: number, arm: number, s: (typeof all)[number]) =>
  Array.from({ length: 40 }, (_, i) => at(cx + r * Math.cos((i / 40) * Math.PI * 2), y, r * depth * Math.sin((i / 40) * Math.PI * 2), arm, s));

test("a layer outside another stays outside, for every build", () => {
  for (const s of all)
    for (let y = 0.05; y < 1.6; y += 0.04) {
      const parts: [number, number, number, number][] = y > 0.86 ? [[0, 0.16, 0.7, 0], [0.19, 0.05, 1, 1]] : [[0.088, 0.07, 1, 0], [0, 0.25, 0.7, 0]];
      for (const [cx, r, depth, arm] of parts) {
        if (arm && y > 1.46) continue;
        const outer = ring(cx, y, r + 0.003, depth, arm, s);
        for (const p of ring(cx, y, r, depth, arm, s)) assert.ok(inside(p, outer), `${s.key} at ${y.toFixed(2)}`);
      }
    }
});
test("wrists, ankles and the neck ring stay in place", () => {
  for (const s of all) {
    const hand = at(0.21, 0.9, 0.02, 1, s);
    assert.ok(Math.hypot(hand[0] - 0.21 - s.shoulder, hand[1] - 0.9, hand[2] - 0.02) < 1e-6);
    for (const [x, y, z] of [[0.12, 0.11, 0.03], [-0.05, 0.08, -0.04], [0.05, 1.54, 0.03], [-0.03, 1.6, -0.05]] as const) {
      const p = at(x, y, z, 0, s);
      assert.ok(Math.hypot(p[0] - x, p[1] - y, p[2] - z) < 1e-6, s.key);
    }
  }
});
test("normals turn with the surface", () => {
  // a sphere's worth of planes: the warped normal stays square to the warped tangent
  for (const s of all) for (const [x, y, z, arm] of [[0.1, 1.1, 0.08, 0], [0.12, 0.6, -0.04, 0], [-0.22, 1.25, 0.03, 1], [0.05, 1.31, 0.1, 0]] as const) {
    const n = [0.6, 0.48, 0.64], t = [0.64, 0.24, -0.78], pos = Float32Array.of(x, y, z), nor = Float32Array.from(n), h = 2e-4;
    warpBody(pos, nor, s, arm);
    const a = at(x - t[0]! * h, y - t[1]! * h, z - t[2]! * h, arm, s), b = at(x + t[0]! * h, y + t[1]! * h, z + t[2]! * h, arm, s), d = b.map((v, i) => v - a[i]!);
    const dot = (d[0]! * nor[0]! + d[1]! * nor[1]! + d[2]! * nor[2]!) / Math.hypot(...d);
    assert.ok(Math.abs(dot - (0.6 * 0.64 + 0.48 * 0.24 - 0.64 * 0.78) / Math.hypot(...t)) < 0.03, `${s.key} ${dot}`);
  }
});
test("a person keeps one build, and trades differ", () => {
  assert.deepEqual(personBody({ id: "smith-borin", job: "smith" }), personBody({ id: "smith-borin", job: "smith" }));
  assert.equal(personBody({ id: "smith-borin", job: "smith" }).shape.type, "strong");
  assert.equal(personBody({ id: "x", job: "teacher", age: 67, female: true }).shape, bodyShape("old", true));
  assert.equal(personBody({ id: "a-player" }).shape.type, "athletic");
  assert.ok(new Set(Array.from({ length: 30 }, (_, i) => personBody({ id: `m${i}`, job: "merchant" }).shape.type)).size > 2);
});
test("a bare body is decent, light and skinned", () => {
  for (const s of all) for (const far of [false, true]) {
    const parts = humanBody(s, far), triangles = Object.values(parts).reduce((n, g) => n + g.index!.count / 3, 0);
    assert.ok(parts.shorts && (!s.female || parts.top), s.key);
    assert.ok(far ? triangles < 2500 : triangles > 6000 && triangles < 9000, `${s.key} ${triangles}`);
    for (const g of Object.values(parts)) {
      const w = g.getAttribute("skinWeight"), p = g.getAttribute("position");
      for (let i = 0; i < p.count; i += 7) {
        assert.ok(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i)));
        assert.ok(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) < 1e-4);
      }
    }
    assert.equal(humanBody(s, far), parts);
  }
});
