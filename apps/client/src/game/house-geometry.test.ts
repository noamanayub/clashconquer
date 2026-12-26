import { test } from "node:test";
import assert from "node:assert/strict";
import type { BufferGeometry } from "three";
import { BUILDINGS, THICK, type BuildingDef } from "@clash/shared";
import { houseShell } from "./house-geometry.ts";

const kinds = [...new Map(BUILDINGS.map((def) => [def.template ?? def.id, def])).values()];
const points = (g: BufferGeometry) => { const p = g.getAttribute("position"); return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)] as const); };
/** for each ground floor wall: position along it, and distance out from its middle line */
const seenFrom = (def: BuildingDef, [x, , z]: readonly [number, number, number]) => def.walls.filter((w) => !w.floor).map((w) => {
  const alongX = w.a[1] === w.b[1], sign = Math.sign(alongX ? w.b[0] - w.a[0] : w.b[1] - w.a[1]), length = Math.abs(w.b[0] - w.a[0]) + Math.abs(w.b[1] - w.a[1]);
  const t = sign * (alongX ? x - w.a[0] : z - w.a[1]);
  return { w, t, length, off: Math.abs(alongX ? z - w.a[1] : x - w.a[0]) };
});

test("house shells are sound, keep doorways free and never stand out where people walk", () => {
  for (const def of kinds) for (const near of [true, false]) {
    const shell = houseShell(def, near), th = def.thick ?? THICK, name = `${def.id} ${near ? "near" : "far"}`;
    for (const g of [shell.walls, shell.roof, shell.stone, shell.timber, shell.glass]) if (g)
      for (const key of Object.keys(g.attributes)) assert.ok(g.getAttribute(key).array.every(Number.isFinite), `${name}: ${key}`);
    for (const g of [shell.stone, shell.timber]) for (const p of points(g)) {
      const walls = seenFrom(def, p);
      for (const { w, t, off } of walls) for (const o of w.open ?? [])
        if (o.door && off < th / 2 + 0.3 && p[1] > 0.12 && p[1] < (o.h ?? 2.4) - (o.archRise ?? 0) - 0.12)
          assert.ok(Math.abs(t - o.t) > o.w / 2 - 0.08, `${name}: trim in a doorway at ${p}`);
      // the lodge porch stands free, as it always did
      if (p[1] > 2 || (def.style === "lodge" && p[2] > 5)) continue;
      assert.ok(walls.some(({ t, length, off }) => t > -th / 2 - 0.15 && t < length + th / 2 + 0.15 && off < th / 2 + 0.15), `${name}: trim stands out at ${p}`);
    }
  }
});

test("the distant roof covers the same outline as the near one", () => {
  for (const def of kinds) {
    const [near, far] = [true, false].map((detail) => { const g = houseShell(def, detail).roof; g.computeBoundingBox(); return g.boundingBox!; });
    assert.ok(near.min.distanceTo(far.min) < 0.15 && near.max.distanceTo(far.max) < 0.15, def.id);
  }
});
