import { test } from "node:test";
import assert from "node:assert/strict";
import { JAIL_BOXES, JAIL_CELLS, JAIL_CHESTS, JAIL_SPAWN, civicLineOfSight } from "@clash/shared";
import { prisonBars, prisonGateGeometry, prisonGeometry } from "./jail-geometry.ts";

test("prison screens use spaced iron uprights rather than an opaque wall", () => {
  for (const size of [[17, 5, 1], [0.2, 4.4, 1.6]] as [number, number, number][]) {
    const parts = prisonBars([0, 2.5, 0], size);
    const uprights = parts.filter((p) => p.size[1] === size[1]);
    assert.ok(uprights.length >= 4);
    assert.ok(uprights.every((p) => p.size[0] <= 0.15 && p.size[2] <= 0.15));
    assert.ok(parts.every((p) => p.size[1] < 0.5 || Math.min(p.size[0], p.size[2]) < 0.2));
  }
});
test("all twelve furnished cells have reachable doorways and the intake stays clear", () => {
  assert.equal(JAIL_CELLS.length, 12);
  assert.equal(JAIL_BOXES.filter((b) => b.detail === "bed").length, 12);
  assert.ok(civicLineOfSight(JAIL_SPAWN, JAIL_SPAWN, JAIL_BOXES));
  for (const cell of JAIL_CELLS) {
    assert.ok(civicLineOfSight({ x: 0, z: cell.z }, { x: cell.side * 13, z: cell.z }, JAIL_BOXES), `${cell.id} doorway is blocked`);
  }
  for (const chest of JAIL_CHESTS) assert.ok(civicLineOfSight(chest, chest, JAIL_BOXES), `${chest.id} is buried in new furniture`);
});
test("medieval prison details merge into a bounded number of valid material meshes", () => {
  for (const parts of [prisonGeometry(), prisonGateGeometry(6)]) {
    try {
      assert.ok(parts.length <= 9);
      for (const { geometry } of parts) {
        assert.ok(geometry.getAttribute("position").count > 0);
        assert.ok(Number.isFinite(geometry.boundingSphere?.radius));
      }
    } finally { parts.forEach((p) => p.geometry.dispose()); }
  }
});
