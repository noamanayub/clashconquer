import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { hue } from "./coat";
import { animalField, skylight } from "./field";
import { CLUMPS, clumpAt, clumpPixels } from "./fur-pixels";
import { HOMES } from "./homes";
import { acquaint, Roamer } from "./roam";
import { AnimalRig } from "./rig";
import { sculptAnimal } from "./sculpt-animal";
import { SHAPES } from "./shapes";
import { MUSCLE } from "./skeleton";

test("animals stay at home and out of walls, and get around", () => {
  const all = HOMES.map((home, i) => new Roamer(home, i + 1));
  acquaint(all);
  for (const r of all) {
    const { cx, cz, rx, rz } = r.home, { drive } = r, seen = new Set<string>();
    let walked = 0;
    for (let t = 0; t < 240; t += 0.05) {
      const { x, z } = drive;
      r.step(0.05, t, 9999, 9999, false);
      walked += Math.hypot(drive.x - x, drive.z - z); seen.add(drive.doing);
      assert.ok(r.free(drive.x, drive.z), `${r.home.kind} at ${cx},${cz} stands in a wall`);
      assert.ok(Math.hypot((drive.x - cx) / (rx + 1.5), (drive.z - cz) / (rz + 1.5)) < 1.05, `${r.home.kind} at ${cx},${cz} left home`);
    }
    assert.ok(walked > 5 && seen.size > 1, `${r.home.kind} at ${cx},${cz} walked ${walked.toFixed(1)} m`);
  }
});

test("a foot on the ground stays where it is", () => {
  for (const [kind, speed] of [["wolf", 1.1], ["wolf", 2.4], ["doe", 7], ["cat", 0.5], ["camel", 1.1]] as const) {
    const rig = new AnimalRig(kind), sole = new Vector3(), dt = 1 / 60;
    let z = 0, slid = 0, stood = 0;
    const before = rig.legs.map(() => new Vector3(0, 1, 0));
    for (let i = 0; i < 400; i++) {
      z += speed * dt;
      rig.update({ x: 0, z, yaw: 0, scale: 1, doing: "stand", gaze: 0, watching: false, dt, time: i * dt, motion: 1 });
      rig.bones[0]!.updateMatrixWorld(true);
      rig.legs.forEach((leg, n) => {
        leg.toes.getWorldPosition(sole).z += z;
        if (i > 120 && leg.air < 0 && before[n]!.y === 0) { slid += Math.abs(sole.z - before[n]!.z); stood++; }
        before[n]!.copy(sole).setY(leg.air < 0 ? 0 : 1);
      });
    }
    assert.ok(stood > 50 && slid / stood < speed * dt * 0.05, `${kind} at ${speed} m/s: feet slide at ${((slid / stood / dt / speed) * 100).toFixed(1)} percent of it`);
  }
});

test("a sculpted animal is whole", async () => {
  const mesh = await sculptAnimal("rabbit"), points = mesh.position.length / 3;
  assert.ok(mesh.position.every(Number.isFinite) && mesh.near.every((i) => i < points) && mesh.far.length < mesh.near.length / 3 && mesh.strands.length > 0 && mesh.strands.every((i) => i < points));
  for (let i = 0; i < points; i++) assert.ok(Math.abs(mesh.skinWeight[i * 4]! + mesh.skinWeight[i * 4 + 1]! + mesh.skinWeight[i * 4 + 2]! + mesh.skinWeight[i * 4 + 3]! - 255) <= 2);
});

test("two pigments give the colours of real coats", () => {
  const [pale, ginger, brown, black] = [hue([0.1, 0.1, 0]), hue([0, 1, 0]), hue([1.5, 0.8, 0]), hue([12, 1, 0])], light = (c: typeof pale) => c.r + c.g + c.b;
  assert.ok(light(pale) > light(ginger) && light(ginger) > light(brown) && light(brown) > light(black));
  assert.ok(ginger.r > 3 * brown.r && light(hue([12, 1, 0.5])) > light(brown));
});

test("shells and strands agree on the tufts, and the tile has no seam", () => {
  const { u, v, id } = clumpAt(0.31, 0.62), pixels = clumpPixels(), x = Math.floor(0.31 * CLUMPS), y = Math.floor(0.62 * CLUMPS), same = clumpAt((x + 0.5) / CLUMPS, (y + 0.5) / CLUMPS), next = clumpAt(-2.69, 5.62);
  assert.ok(Math.abs(next.u - u) + Math.abs(next.v - v) + Math.abs(next.id - id) < 1e-6);
  assert.ok(Math.abs(pixels[(y * CLUMPS + x) * 4]! / 255 - 0.5 - same.u) < 0.01);
});

test("the back lies in the light and the armpit does not", () => {
  const { f } = animalField(SHAPES.wolf), back = skylight(f, [0, 0.98, -0.1], [0, 1, 0]), armpit = skylight(f, [0.03, 0.52, 0.2], [0, -1, 0]);
  assert.ok(back > 0.95 && armpit < 0.6, `${back} ${armpit}`);
});

test("muscles swell as the leg folds, at once when motion is reduced", () => {
  const swell = (motion: number, frames: number) => { const rig = new AnimalRig("lion"), size: number[] = []; for (let i = 0; i < frames; i++) { rig.update({ x: 0, z: i * 0.04, yaw: 0, scale: 1, doing: "stand", gaze: 0, watching: false, dt: 1 / 60, time: i / 60, motion }); size.push(rig.bones[MUSCLE]!.scale.x); assert.ok(size[i]! > 0.9 && size[i]! < 1.25); } return size; };
  const calm = swell(0.15, 200), lively = swell(1, 200), jump = (a: number[]) => Math.max(...a.slice(60).map((v, i) => Math.abs(v - a[59 + i]!)));
  assert.ok(Math.max(...lively.slice(60)) - Math.min(...lively.slice(60)) > 0.02 && jump(lively) < jump(calm));
});
