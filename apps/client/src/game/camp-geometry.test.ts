import { test } from "node:test";
import assert from "node:assert/strict";
import { CAMP_LAYOUT, DISTRICTS } from "@clash/shared";
import { benchGeometry, tentCanopy, tentSurface } from "./camp-geometry.ts";
import { findSeat } from "./seats.ts";

test("bench geometry stays at a usable seat height and matches its shared dimensions", () => {
  for (const detailed of [false, true]) {
    const geometry = benchGeometry(detailed);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    assert.ok(Math.abs(bounds.max.y - CAMP_LAYOUT.bench.top) < 0.001);
    assert.ok(Math.abs(bounds.min.y - CAMP_LAYOUT.ground) < 0.001);
    assert.ok(Math.abs(bounds.max.z - bounds.min.z - CAMP_LAYOUT.bench.length) < 0.001);
    assert.ok(Math.abs(bounds.max.x - bounds.min.x - CAMP_LAYOUT.bench.width) < 0.001);
    geometry.dispose();
  }
});

test("near and distant tents keep the same footprint and curved canvas profile", () => {
  const near = tentCanopy(1, true), distant = tentCanopy(1, false);
  for (const geometry of [near, distant]) {
    assert.ok(Math.abs(geometry.boundingBox!.max.x - CAMP_LAYOUT.tent.width / 2) < 0.001);
    assert.ok(Math.abs(geometry.boundingBox!.max.y - CAMP_LAYOUT.tent.height - CAMP_LAYOUT.ground) < 0.001);
    assert.ok(Math.abs(geometry.boundingBox!.min.y - CAMP_LAYOUT.ground) < 0.001);
    for (const value of geometry.getAttribute("normal").array) assert.ok(Number.isFinite(value));
  }
  assert.ok(tentSurface(1, 0.5, 0.5).y < CAMP_LAYOUT.ground + CAMP_LAYOUT.tent.height / 2 - 0.07);
  assert.ok(near.getAttribute("position").count > distant.getAttribute("position").count);
  near.dispose(); distant.dispose();
});

test("E seating resolves both camp benches, faces the fire, and rejects nearby non-seats", () => {
  for (const district of DISTRICTS.filter((d) => d.kind === "camp")) {
    for (const bench of CAMP_LAYOUT.benches) for (const side of [-1, 1]) {
      const seat = findSeat(district.x + bench.x + side * 0.95, 0.93, district.z + bench.z);
      assert.ok(seat, district.name);
      assert.equal(seat.x, district.x + bench.x);
      assert.equal(seat.z, district.z + bench.z);
      assert.equal(seat.base, CAMP_LAYOUT.ground);
      assert.equal(seat.top, CAMP_LAYOUT.bench.top);
      assert.equal(seat.yaw, Math.atan2(district.x - seat.x, district.z - seat.z));
    }
    assert.equal(findSeat(district.x, 0.93, district.z), null);
    assert.equal(findSeat(district.x - 6, 3.93, district.z), null);
    assert.equal(findSeat(district.x - 9, 0.93, district.z - 7), null);
  }
});
