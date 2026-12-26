import assert from "node:assert/strict";
import { test } from "node:test";
import { Vector3 } from "three";
import { bodyShape } from "../body-shape";
import { buildFolk } from "./folk-build";
import { BONE, folkBones, folkModel, type Build } from "./folk-model";
import { folkState, poseFolk, type Act, type Style } from "./folk-motion";
import { blob, carve } from "./sculpt";

const build: Build = { shape: bodyShape("slim"), leg: 0.7, trunk: 0.74, arm: 0.9, girth: 0.8, armGirth: 0.8, legGirth: 0.8, hunch: 0.3, tuck: [0, 0], hand: [1, 1, 1], foot: 1.2, head: 1.2, grip: [0, 0] };
const style: Style = { crouch: 0.08, stance: 0.12, lean: 0.1, hurry: 0.1, nod: 0, left: [0, 0.3, -0.5], right: [0, 0.3, -0.8], swing: 0.4, attack: "slash", windup: 0.28 };

test("a carved ball is closed and faces outward", () => {
  const net = carve((x, y, z) => blob(x, y, z, 0, 0, 0, 0.1, 0.1, 0.1), [-0.13, 0.13, -0.13, 0.13, -0.13, 0.13], 0.01), p = net.pos, at = (i: number) => new Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]), edges = new Map<string, number>();
  for (let t = 0; t < net.idx.length; t += 3) {
    const [a, b, c] = [net.idx[t]!, net.idx[t + 1]!, net.idx[t + 2]!], A = at(a), n = at(b).sub(A).cross(at(c).sub(A));
    if (n.lengthSq() > 1e-14) assert.ok(n.dot(A) > 0, "a triangle faces inward");
    for (const [i, j] of [[a, b], [b, c], [c, a]] as const) edges.set(`${i},${j}`, (edges.get(`${i},${j}`) ?? 0) + 1);
  }
  for (const key of edges.keys()) assert.ok(edges.has(key.split(",").reverse().join(",")), "a hole in the skin");
});

test("standing, walking and striking keep a sole on the ground", () => {
  const model = folkModel(build, () => [1, 1, 1], () => ({})), { bones } = folkBones(model), s = folkState(), foot = new Vector3();
  for (const speed of [0, 1.3, 3.5]) for (const attacking of [false, true]) {
    const act: Act = { moving: speed > 0, attacking, dead: 0, hit: 0, travel: speed / 60, dt: 1 / 60, time: 0, motion: 1 };
    let worst = 0, low = 0;
    for (let i = 0; i < 240; i++) {
      act.time += act.dt;
      poseFolk(bones, model, style, s, act);
      if (i < 90) continue;
      bones[0]!.updateMatrixWorld(true);
      const soles = [BONE.footL, BONE.footR].map((b) => Math.min(...[0.2, -0.078].map((z) => foot.set(0, -0.0635 * build.foot, z * build.foot).applyMatrix4(bones[b]!.matrixWorld).y)));
      worst = Math.max(worst, Math.min(...soles)); low = Math.min(low, ...soles);
    }
    assert.ok(low > -0.045, `a foot sinks ${low} at ${speed} m/s`);
    // a run has moments with both feet in the air
    if (speed < 2) assert.ok(worst < 0.045, `both feet float ${worst} at ${speed} m/s`);
  }
});

test("every vertex of a model hangs on bones that exist", () => {
  const { near, far } = folkModel(build, () => [1, 1, 1], () => ({}));
  for (const g of [...Object.values(near), ...Object.values(far)]) {
    const w = g.getAttribute("skinWeight"), b = g.getAttribute("skinIndex");
    for (let i = 0; i < w.count; i++) {
      assert.ok(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) < 0.02);
      assert.ok(Math.max(b.getX(i), b.getY(i), b.getZ(i), b.getW(i)) <= BONE.hair);
    }
  }
});

test("every goblin and orc can be built, with a normal on every vertex", () => {
  for (const key of ["orc-0", "orc-3", "raider-0", "shaman-0", "chief-0"] as const) for (const [slot, g] of Object.entries(buildFolk(key).near)) {
    const n = g.getAttribute("normal");
    // one missing normal is a black pixel that the bloom turns into a white flare
    for (let i = 0; i < n.count; i++) assert.ok(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 0.5, `${key} ${slot} ${i}`);
  }
});
