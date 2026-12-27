import assert from "node:assert/strict";
import { test } from "node:test";
import { Matrix4, MeshStandardMaterial, Object3D, Vector3 } from "three";
import { Cloth, type ClothCollider } from "./avatar-cloth.ts";
import { lowestPart, rollParts, rollPose } from "./avatar-roll.ts";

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

test("cape never stretches into a vertical pillar during a dodge roll at any world height or bad floor", () => {
  const joint = (p: Object3D, x: number, y: number, z = 0) => {
    const o = new Object3D();
    o.position.set(x, y, z);
    p.add(o);
    return o;
  };
  for (const [groundY, floorOffset] of [[0, 0.015], [-5, 0.015], [12, 0.015], [0, 8.0]] as const) {
    const out = new Object3D();
    out.scale.set(-1, 1, 1);
    const root = joint(out, 0, 0);
    const pivot = joint(root, 0, 0.925);
    const hips = joint(pivot, 0, 0);
    const chest = joint(hips, 0, 0.06);
    const head = joint(chest, 0, 0.55);
    const arm = (s: number) => {
      const shoulder = joint(chest, s * 0.19, 0.43), elbow = joint(shoulder, 0, -0.29);
      return { shoulder, elbow, hand: joint(elbow, 0, -0.26) };
    };
    const leg = (s: number) => {
      const thigh = joint(hips, s * 0.088, -0.02), knee = joint(thigh, 0, -0.43);
      return { thigh, knee, foot: joint(knee, 0, -0.42) };
    };
    const aL = arm(-1), aR = arm(1), lL = leg(-1), lR = leg(1);
    const parts = rollParts({ root, hips, chest, head, aL, aR, lL, lR });
    const c = cape();
    const capeA = Array.from({ length: N }, (_, i) => {
      const a = (i / (N - 1) - 0.5) * 1.6;
      return new Vector3(Math.sin(a) * 0.172, 0.41, 0.004 - Math.cos(a) * 0.138);
    });
    const inv = new Matrix4();
    const rollSurface = { point: new Vector3(), normal: new Vector3(), up: new Vector3() };
    for (let f = 0; f < 80; f++) {
      const rolling = f >= 20 && f < 60;
      const q = rolling ? rollPose((f - 20) / 40) : null;
      out.position.set(0, groundY, f * 0.05);
      pivot.position.set(0, 0.925, 0);
      pivot.rotation.x = q ? q.turn : 0;
      chest.rotation.x = q ? q.chest : 0;
      head.rotation.x = q ? q.head : 0;
      hips.rotation.y = q ? q.twist : 0;
      for (const a of [aL, aR]) { a.shoulder.rotation.x = q ? q.shoulder : 0; a.elbow.rotation.x = q ? q.elbow : -0.3; }
      for (const l of [lL, lR]) { l.thigh.rotation.x = q ? q.thigh : 0; l.knee.rotation.x = q ? q.knee : 0; l.foot.rotation.x = q ? q.foot : 0; }
      out.updateMatrixWorld(true);
      if (rolling) { pivot.position.y -= lowestPart(root, parts).y; out.updateMatrixWorld(true); }
      inv.copy(out.matrixWorld).invert();
      rollSurface.point.set(0, 0, -0.145).applyMatrix4(chest.matrixWorld);
      rollSurface.normal.set(0, 0, -1).transformDirection(chest.matrixWorld);
      rollSurface.up.set(0, 1, 0).transformDirection(chest.matrixWorld);
      const ca = capeA.map((p) => chest.localToWorld(p.clone()));
      c.update(
        1 / 60,
        inv,
        ca,
        [],
        f / 60,
        { gravity: -9.5, wind: 2, drag: 0.02, damp: 0.975, airflow: new Vector3(0, 0.5, -5), follow: 0.8, floor: rolling ? groundY + floorOffset : undefined },
        rollSurface,
        chest.matrixWorld,
      );
      for (let j = 1; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const k = (j * N + i) * 3;
          const dist = Math.hypot(c.pos[k]! - ca[i]!.x, c.pos[k + 1]! - ca[i]!.y, c.pos[k + 2]! - ca[i]!.z);
          assert.ok(dist <= 1.25, `cape stretched to ${dist.toFixed(2)}m at groundY=${groundY}, floorOffset=${floorOffset}, frame=${f}`);
        }
      }
    }
  }
});
