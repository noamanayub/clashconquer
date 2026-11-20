import { test } from "node:test";
import assert from "node:assert/strict";
import { DISTRICTS, FARM, HOUSES, WORLD_HALF } from "@clash/shared";
import { grassTuftGeometry } from "./grass-geometry.ts";
import { DISTANT_GRASS_SETTINGS, GRASS_CELL, GRASS_SETTINGS, grassAllowed, grassCellSamples, grassPatchSlots } from "./grass-layout.ts";

test("grass blades are genuine folded geometry with stable normals and root heights", () => {
  const geometry = grassTuftGeometry(7), positions = geometry.getAttribute("position"), normals = geometry.getAttribute("normal");
  assert.equal(positions.count / 3, 7 * 6);
  let height = 0, root = Infinity;
  for (let i = 0; i < positions.count; i++) {
    root = Math.min(root, positions.getY(i)); height = Math.max(height, positions.getY(i));
    assert.ok(Number.isFinite(positions.getX(i)) && Number.isFinite(positions.getZ(i)));
    const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
    assert.ok(Math.abs(length - 1) < 0.001);
  }
  assert.equal(root, 0); assert.ok(height > 0.4 && height <= 0.55);
  geometry.dispose();
});

test("grass stays off paths, rivers, building floors, crop fields and district paving", () => {
  assert.equal(grassAllowed(0, 40), false);
  assert.equal(grassAllowed(40, -29), false);
  assert.equal(grassAllowed(-19.5, -11.1), false, "grass must not grow through the lodge porch");
  for (const house of HOUSES) assert.equal(grassAllowed(house.x, house.z), false);
  for (const field of FARM.fields) assert.equal(grassAllowed((field.x0 + field.x1) / 2, (field.z0 + field.z1) / 2), false);
  for (const district of DISTRICTS) assert.equal(grassAllowed(district.x, district.z), false);
  assert.equal(grassAllowed(WORLD_HALF + 10, 100), false);
  assert.equal(grassAllowed(30, 400), false, "no grass on desert sand");
  assert.equal(grassAllowed(30, -400), false, "no grass on tundra snow");
  assert.equal(grassAllowed(350, 150), true, "highland meadows keep their grass");
});

test("streamed patches reproduce identical dense grass when revisiting distant areas", () => {
  const candidates = [[8, 11], [-9, 9], [22, 11], [-22, 23]];
  let populated = 0;
  for (const [gx, gz] of candidates) {
    const samples = grassCellSamples(gx, gz, GRASS_SETTINGS.medium.perCell);
    assert.deepEqual(samples, grassCellSamples(gx, gz, GRASS_SETTINGS.medium.perCell));
    if (samples.length >= 100) populated++;
    for (const sample of samples) {
      assert.ok(sample.x >= gx * GRASS_CELL && sample.x < (gx + 1) * GRASS_CELL);
      assert.ok(sample.z >= gz * GRASS_CELL && sample.z < (gz + 1) * GRASS_CELL);
      assert.ok(grassAllowed(sample.x, sample.z));
    }
  }
  assert.ok(populated >= 2, "ordinary outer meadows should receive dense grass too");
});

test("the grass pool has a fixed budget and covers the fade radius at every map location", () => {
  for (const settings of Object.values(GRASS_SETTINGS)) {
    const size = settings.ring * 2 + 1;
    for (const [x, z] of [[0, 12], [-184, 64], [212, -180], [-0.01, -0.01], [7.99, 7.99]]) {
      const patches = grassPatchSlots(x, z, settings.ring);
      assert.equal(patches.length, size * size);
      assert.equal(new Set(patches.map((p) => p.slot)).size, size * size);
      assert.ok(patches.every((p) => p.slot >= 0 && p.slot < size * size));
      const x0 = Math.min(...patches.map((p) => p.gx)) * GRASS_CELL, x1 = (Math.max(...patches.map((p) => p.gx)) + 1) * GRASS_CELL;
      const z0 = Math.min(...patches.map((p) => p.gz)) * GRASS_CELL, z1 = (Math.max(...patches.map((p) => p.gz)) + 1) * GRASS_CELL;
      assert.ok(Math.min(x - x0, x1 - x, z - z0, z1 - z) > settings.fade);
    }
  }
  assert.ok((GRASS_SETTINGS.medium.ring * 2 + 1) ** 2 * GRASS_SETTINGS.medium.perCell < 16000);
  assert.ok((GRASS_SETTINGS.high.ring * 2 + 1) ** 2 * GRASS_SETTINGS.high.perCell < 33000);
});

 test("distant grass covers long views with single triangle blades and bounded pools", () => {
  const geometry = grassTuftGeometry(2, true);
  assert.equal(geometry.getAttribute("position").count / 3, 2);
  geometry.dispose();
  for (const [quality, settings] of Object.entries(DISTANT_GRASS_SETTINGS)) {
    assert.ok(settings.fade >= 110);
    assert.ok(settings.fade > GRASS_SETTINGS[quality as keyof typeof GRASS_SETTINGS].fade * 3);
    for (const [x, z] of [[0, 0], [-0.01, 47.99], [123, -154]]) {
      const patches = grassPatchSlots(x, z, settings.ring, settings.cell);
      assert.equal(new Set(patches.map(p => p.slot)).size, patches.length);
      const minX = Math.min(...patches.map(p => p.gx)) * settings.cell;
      const maxX = (Math.max(...patches.map(p => p.gx)) + 1) * settings.cell;
      const minZ = Math.min(...patches.map(p => p.gz)) * settings.cell;
      const maxZ = (Math.max(...patches.map(p => p.gz)) + 1) * settings.cell;
      assert.ok(Math.min(x - minX, maxX - x, z - minZ, maxZ - z) > settings.fade);
    }
    const samples = grassCellSamples(2, 2, settings.perCell, settings.cell);
    assert.deepEqual(samples, grassCellSamples(2, 2, settings.perCell, settings.cell));
    assert.ok(samples.every(p => p.x >= 2 * settings.cell && p.x < 3 * settings.cell));
    assert.ok((settings.ring * 2 + 1) ** 2 * settings.perCell < 100000);
  }
});
