import { test } from "node:test";
import assert from "node:assert/strict";
import { lodRanges, lodRepresentation } from "./lod-policy.ts";

test("large source draw ranges are capped while retaining the object's footprint", () => {
  assert.deepEqual(lodRanges(130, 145, 4, "medium"), { detail: 30, distant: 149 });
  assert.deepEqual(lodRanges(85, 145, 25, "low"), { detail: 43, distant: 170 });
  assert.ok(lodRanges(60, 145, 0, "high").detail < 60);
  const shortRange = lodRanges(12, 15, 0, "medium");
  assert.equal(shortRange.detail, 12);
  assert.ok(shortRange.distant > shortRange.detail);
});

test("visible objects retain a 3D fallback while nearby detail mounts", () => {
  assert.equal(lodRepresentation(true, false, false, true), "proxy");
  assert.equal(lodRepresentation(true, true, false, true), "proxy");
  assert.equal(lodRepresentation(true, true, true, true), "model");
  assert.equal(lodRepresentation(true, false, true, true), "proxy");
  assert.equal(lodRepresentation(true, false, true, false), "model");
  assert.equal(lodRepresentation(false, true, true, true), "none");
});

test("long view coverage applies to all scenery without expanding nearby detail", () => {
  assert.deepEqual(lodRanges(60, 360, 4, "medium"), { detail: 30, distant: 274 });
  assert.deepEqual(lodRanges(60, 360, 4, "high"), { detail: 38, distant: 334 });
  assert.deepEqual(lodRanges(60, 360, 4, "low"), { detail: 22, distant: 204 });
});
