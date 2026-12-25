import assert from "node:assert/strict";
import { test } from "node:test";
import { Matrix4, MeshStandardMaterial, Vector3 } from "three";
import { Cloth, type ClothCollider } from "./avatar-cloth.ts";

const N = 13, HEM = (N - 1) * N;
const anchors = Array.from({ length: N }, (_, i) => new Vector3((i / (N - 1) - 0.5) * 0.26, 1.4, -0.13));
const options = { gravity: -9.5, wind: 3, drag: 0.02, damp: 0.975, airflow: new Vector3(0, 0.5, -4) };
const surface = { point: new Vector3(0, 1, -0.145), normal: new Vector3(0, 0, -1), up: new Vector3(0, 1, 0) };
const depth = ({ p, q, r }: ClothCollider, x: Vector3) => {
  const d = q!.clone().sub(p), t = Math.max(0, Math.min(1, x.clone().sub(p).dot(d) / d.lengthSq()));
  return r - x.distanceTo(p.clone().addScaledVector(d, t));
};
const particles = (c: Cloth, from: number) => Array.from({ length: N * N - from }, (_, i) => new Vector3().fromArray(c.pos, (from + i) * 3));
const cape = () => new Cloth(N, N, (j) => 0.32 + j * 0.014, 0.9, 1, new MeshStandardMaterial());

test("a leg swinging through the cape never ends up on the wrong side of it, at any frame rate", () => {
  for (const dt of [1 / 144, 1 / 60, 1 / 25]) {
    const c = cape(), leg: ClothCollider = { p: new Vector3(0.08, 0.95, 0), q: new Vector3(), r: 0.09 };
    for (let t = 0; t < 3; t += dt) {
      const a = Math.sin(t * 9) * 0.9;
      leg.q!.set(0.08, 0.95 - 0.45 * Math.cos(a), -0.45 * Math.sin(a));
      c.update(dt, new Matrix4(), anchors, [leg], t, options, surface);
      for (const x of particles(c, N)) {
        assert.ok(depth(leg, x) < 0.002, `${(depth(leg, x) * 100).toFixed(1)} cm inside the leg at ${dt}`);
        assert.ok(x.z < -0.144, "in front of the back");
      }
    }
  }
});

test("a pack holds the cape flat beneath it and leaves the hem free to blow", () => {
  const c = cape(), cover = { bottom: 0.04, half: 0.145, gap: 0.008 };
  let lift = 0;
  for (let t = 0; t < 3; t += 1 / 60) {
    c.update(1 / 60, new Matrix4(), anchors, [], t, options, { ...surface, cover });
    for (const x of particles(c, N)) if (x.y > 1.041 && Math.abs(x.x) < 0.14) assert.ok(x.z > -0.1535, `${x.z} pokes into the pack`);
    lift = Math.max(lift, ...particles(c, HEM).map((x) => -x.z));
  }
  assert.ok(lift > 0.2, `hem only reached ${lift}`);
});
