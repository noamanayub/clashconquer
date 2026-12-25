import { test } from "node:test";
import assert from "node:assert/strict";
import { lodRanges, lodRepresentation, nextRenderScale } from "./lod-policy.ts";

test("large source draw ranges are capped while retaining the object's footprint", () => {
  assert.deepEqual(lodRanges(130, 145, 4, "medium"), { detail: 42, distant: 149 });
  assert.deepEqual(lodRanges(85, 145, 25, "low"), { detail: 49, distant: 170 });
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
  assert.deepEqual(lodRanges(60, 520, 4, "medium"), { detail: 42, distant: 364 });
  assert.deepEqual(lodRanges(60, 520, 4, "high"), { detail: 59, distant: 474 });
  assert.deepEqual(lodRanges(60, 520, 4, "low"), { detail: 28, distant: 264 });
});

test("resolution eases down under load, recovers, and stays within its limits", () => {
  assert.equal(nextRenderScale(1, 50), 0.9);
  assert.equal(nextRenderScale(0.7, 50), 0.7);
  assert.equal(nextRenderScale(0.9, 27), 0.9);
  assert.equal(nextRenderScale(0.9, 17), 1);
  assert.equal(nextRenderScale(1, 17), 1);
});
