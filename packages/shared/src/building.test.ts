import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILDINGS, DOORS, buildingAt, canReachDoor, propBox, slabBoxes, stairBoxes, toWorld, wallBoxes, type Box } from "./buildings.ts";

test("solid furniture never clips walls, stairs, floors or other furniture", () => {
  const hit = (a: Box, b: Box) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 0.01 &&
    Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 0.01 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 0.01;
  for (const def of BUILDINGS) {
    const fixed = [...wallBoxes(def).map((w) => w.box), ...stairBoxes(def), ...slabBoxes(def)];
    const props = def.props.filter((p) => !p.hidden && p.solid !== false).map((p) => ({ p, b: propBox(def, p) }));
    props.forEach(({ p, b }, i) => {
      assert.ok(!fixed.some((f) => hit(b, f)), `${def.id} prop at ${p.x},${p.z} clips the structure`);
      assert.ok(!props.slice(i + 1).some((q) => hit(b, q.b)), `${def.id} prop at ${p.x},${p.z} overlaps another prop`);
    });
  }
});

test("house camera detects enclosed rooms without treating the empty L-shaped corner as indoors", () => {
  const house = BUILDINGS.find((b) => b.id === "hearth")!;
  const point = (x: number, y: number, z: number) => toWorld(house, { x, y, z, w: 0, h: 0, d: 0 });
  const outside = point(2, 1, -5), wing = point(-2, 1, -5), main = point(2, 1, 1);
  assert.equal(buildingAt(outside.x, outside.y, outside.z), null);
  assert.equal(buildingAt(wing.x, wing.y, wing.z)?.id, house.id);
  assert.equal(buildingAt(main.x, main.y, main.z)?.id, house.id);
  assert.equal(buildingAt(main.x, house.floorH + 1, main.z), null);
  assert.equal(buildingAt(main.x, -1, main.z), null);
});

test("open door leaves have clearance from stair treads throughout their swing", () => {
  for (const door of DOORS) {
    const def = BUILDINGS.find((b) => b.id === door.building)!;
    const treads = stairBoxes(def), dir = door.local.alongX ? [door.local.sign, 0] : [0, door.local.sign];
    const width = door.w - 0.18;
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const angle = door.swing * fraction, c = Math.cos(angle), s = Math.sin(angle);
      const vx = dir[0] * (width / 2 + 0.09), vz = dir[1] * (width / 2 + 0.09);
      const x = door.local.x - dir[0] * door.w / 2 + vx * c + vz * s;
      const z = door.local.z - dir[1] * door.w / 2 - vx * s + vz * c;
      const localW = door.local.alongX ? width : 0.07, localD = door.local.alongX ? 0.07 : width;
      const halfW = (Math.abs(c) * localW + Math.abs(s) * localD) / 2;
      const halfD = (Math.abs(s) * localW + Math.abs(c) * localD) / 2;
      for (const tread of treads) {
        const overlap = Math.abs(x - tread.x) < halfW + tread.w / 2 &&
          Math.abs(z - tread.z) < halfD + tread.d / 2 &&
          Math.abs(door.y0 + door.h / 2 - tread.y) < door.h / 2 + tread.h / 2 - 0.001;
        assert.ok(!overlap, `${door.building} door ${door.index} intersects stairs at swing ${fraction}`);
      }
    }
  }
});

test("door interaction requires close alignment, the correct floor, and facing the doorway", () => {
  const door = DOORS.find((d) => d.building === "hearth" && d.local.z === 3)!;
  assert.equal(canReachDoor(door, door.x, 1, door.z + 1.2, Math.PI), true);
  assert.equal(canReachDoor(door, door.x, 1, door.z - 0.8, 0), true);
  assert.equal(canReachDoor(door, door.x, 1, door.z + 1.2, 0), false);
  assert.equal(canReachDoor(door, door.x + 1.2, 1, door.z + 0.2, Math.PI), false);
  assert.equal(canReachDoor(door, door.x, 1, door.z + 2.1, Math.PI), false);
  assert.equal(canReachDoor(door, door.x, 3, door.z + 1.2, Math.PI), false);
});

test("house walls block interaction with doors in another room or behind the house", () => {
  const door = DOORS.find((d) => d.building === "hearth" && d.local.alongX && d.local.z === 0)!;
  // This line points directly at a door but crosses the back exterior wall first.
  assert.equal(canReachDoor(door, door.x, 1, door.z - 3.5, 0, 4), false);
  assert.equal(canReachDoor(door, door.x, 1, door.z + 0.8, Math.PI), true);
});

test("indoor detection respects rotated houses and the current floor", () => {
  const house = BUILDINGS.find((b) => b.id === "tudor")!;
  const inside = toWorld(house, { x: -1, y: house.floorH + 1, z: -1, w: 0, h: 0, d: 0 });
  assert.deepEqual(buildingAt(inside.x, inside.y, inside.z), { id: house.id, floor: 1 });
  const outside = toWorld(house, { x: 5, y: 1, z: 0, w: 0, h: 0, d: 0 });
  assert.equal(buildingAt(outside.x, outside.y, outside.z), null);
});
