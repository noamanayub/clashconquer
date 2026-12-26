import assert from "node:assert/strict";
import test from "node:test";
import { Bone, Group, Quaternion, Vector3 } from "three";
import type { PoseName } from "./actors.tsx";
import { SHEATH } from "../avatar-parts.ts";
import { applyPose, giveBack, keep, rigOf } from "./poses.ts";

/** the Avatar's skeleton, without the Avatar */
function person() {
  const root = new Group(), bone = (parent: Bone | Group, x: number, y: number) => { const b = new Bone(); b.position.set(x, y, 0); parent.add(b); return b; };
  const pivot = bone(root, 0, 0.93), hips = bone(pivot, 0, 0), chest = bone(hips, 0, 0.06), head = bone(chest, 0, 0.55), bones = [hips, chest, head];
  for (const side of [-1, 1]) { const shoulder = bone(chest, side * 0.19, 0.43), elbow = bone(shoulder, 0, -0.29); bones.push(shoulder, elbow, bone(elbow, 0, -0.26)); }
  for (const side of [-1, 1]) { const thigh = bone(hips, side * 0.088, -0.02), knee = bone(thigh, 0, -0.43); bones.push(thigh, knee, bone(knee, 0, -0.42)); }
  const sheath = bone(chest, SHEATH.at[0], SHEATH.at[1] - 0.99);
  sheath.position.z = SHEATH.at[2]; sheath.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), SHEATH.dir); sheath.add(new Group());
  const rig = rigOf(bones);
  return (pose: PoseName, t: number, side = 1) => {
    giveBack(rig); keep(rig);
    applyPose(rig, pose, t, side, 1);
    root.updateMatrixWorld(true);
    return { at: bones.map((b) => b.getWorldPosition(new Vector3())), up: new Vector3(0, 1, 0).applyQuaternion(hips.getWorldQuaternion(new Quaternion())), chestUp: new Vector3(0, 1, 0).applyQuaternion(chest.getWorldQuaternion(new Quaternion())), rig };
  };
}
const HEAD = 2, ELBOW = [4, 7], WRIST = [5, 8], KNEE = [10, 13], ANKLE = [11, 14], LENGTH: Record<PoseName, number> = { slide: 1, getup: 1, flight: 4, sidejump: 1, gather: 1, carry: 1, take: 1, sheathe: 1 };

test("no pose ever breaks a bone, sinks into the ground or jumps between frames", () => {
  const pose = person();
  for (const name of Object.keys(LENGTH) as PoseName[]) for (const side of [1, -1]) {
    let last: Vector3[] | undefined;
    for (let i = 0; i <= 240; i++) {
      const { at } = pose(name, i / 240 * LENGTH[name], side), where = `${name} at ${(i / 240 * LENGTH[name]).toFixed(3)}`;
      for (const p of at) assert.ok(Number.isFinite(p.x + p.y + p.z), where);
      for (const j of ANKLE) assert.ok(at[j]!.y > 0.05, `${where}: foot ${j} at ${at[j]!.y.toFixed(3)}`);
      for (const j of [...WRIST, ...KNEE]) assert.ok(at[j]!.y > 0.03, `${where}: joint ${j} at ${at[j]!.y.toFixed(3)}`);
      for (const j of ELBOW) assert.ok(at[j]!.y > 0.035, `${where}: elbow ${j} at ${at[j]!.y.toFixed(3)}`);
      if (last) at.forEach((p, j) => assert.ok(p.distanceTo(last![j]!) < 0.075, `${where}: joint ${j} moved ${p.distanceTo(last![j]!).toFixed(3)}`));
      last = at;
    }
  }
});
test("a slide ends lying exactly as getup begins", () => {
  const pose = person(), end = pose("slide", 1).at.map((p) => p.clone()), next = pose("getup", 0).at;
  end.forEach((p, i) => assert.ok(p.distanceTo(next[i]!) < 1e-6));
});
test("getup starts on the back, props on hand and knee, and ends standing", () => {
  const pose = person(), lying = pose("getup", 0);
  assert.ok(Math.abs(lying.up.y) < 0.2 && lying.at[HEAD]!.y < 0.3);
  assert.ok(pose("getup", 0.54).at[WRIST[1]!]!.y < 0.06, "the hand carries him");
  assert.ok(pose("getup", 0.72).at[KNEE[1]!]!.y < 0.1, "the knee is down");
  const standing = pose("getup", 1);
  assert.ok(standing.up.y > 0.99 && standing.at[HEAD]!.y > 1.5);
});
test("sidejump never turns him over, leaves the ground, lands with a hand down, and mirrors", () => {
  const pose = person();
  let air = 0;
  for (let i = 0; i <= 100; i++) { const { up, chestUp, at } = pose("sidejump", i / 100); assert.ok(up.y > 0.3 && chestUp.y > 0.2, `turned over at ${i / 100}`); air = Math.max(air, Math.min(...ANKLE.map((j) => at[j]!.y))); }
  assert.ok(air > 0.2, `only ${air.toFixed(2)} m off the ground`);
  const right = pose("sidejump", 0.75).at.map((p) => p.clone()), left = pose("sidejump", 0.75, -1).at;
  assert.ok(right[WRIST[1]!]!.y < 0.06 && left[WRIST[0]!]!.y < 0.06);
  assert.ok(Math.abs(right[HEAD]!.x + left[HEAD]!.x) < 1e-6);
});
test("the skeleton comes back exactly as the avatar left it", () => {
  const pose = person(), { rig } = pose("getup", 0.3);
  giveBack(rig);
  assert.equal(rig.pivot.position.y, 0.93);
  for (const b of rig.bones) assert.ok(b.quaternion.angleTo(new Quaternion()) < 1e-6);
});
