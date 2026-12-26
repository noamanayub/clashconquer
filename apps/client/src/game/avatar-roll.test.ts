import assert from "node:assert/strict";
import { test } from "node:test";
import { Object3D, Vector3 } from "three";
import { levelBlade, lowestPart, rollParts, rollPose } from "./avatar-roll.ts";

const joint = (parent: Object3D, x: number, y: number) => {
  const o = new Object3D();
  o.position.set(x, y, 0);
  parent.add(o);
  return o;
};
/** the bones of the avatar, without its meshes (they need a browser to paint their textures) */
function skeleton() {
  const root = new Object3D(), pivot = joint(root, 0, 0.93), hips = joint(pivot, 0, 0), chest = joint(hips, 0, 0.06), head = joint(chest, 0, 0.55);
  const arm = (s: number) => { const shoulder = joint(chest, s * 0.19, 0.43), elbow = joint(shoulder, 0, -0.29); return { shoulder, elbow, hand: joint(elbow, 0, -0.26) }; };
  const leg = (s: number) => { const thigh = joint(hips, s * 0.088, -0.02), knee = joint(thigh, 0, -0.43); return { thigh, knee, foot: joint(knee, 0, -0.42) }; };
  return { root, pivot, hips, chest, head, aL: arm(-1), aR: arm(1), lL: leg(-1), lR: leg(1) };
}
const NAMES = ["head", "back", "back", "back", "seat", "seat", "arm", "arm", "hand", "arm", "arm", "hand", "leg", "foot", "foot", "leg", "foot", "foot"];

test("the roll goes over hands, back, seat and feet, always on the ground and never jumping", () => {
  const rig = skeleton(), parts = rollParts(rig), order: string[] = [];
  assert.equal(parts.length, NAMES.length);
  let height = NaN;
  for (let i = 0; i <= 128; i++) {
    const q = rollPose(i / 128);
    rig.pivot.position.y = 0.93;
    rig.pivot.rotation.x = q.turn; rig.chest.rotation.x = q.chest; rig.head.rotation.x = q.head; rig.hips.rotation.y = q.twist;
    for (const a of [rig.aL, rig.aR]) { a.shoulder.rotation.x = q.shoulder; a.elbow.rotation.x = q.elbow; }
    for (const l of [rig.lL, rig.lR]) { l.thigh.rotation.x = q.thigh; l.knee.rotation.x = q.knee; l.foot.rotation.x = q.foot; }
    rig.root.updateMatrixWorld(true);
    rig.pivot.position.y -= lowestPart(rig.root, parts).y;
    rig.root.updateMatrixWorld(true);
    const { y, index } = lowestPart(rig.root, parts);
    assert.ok(Math.abs(y) < 0.03, `${y.toFixed(3)} m off the ground at ${i / 128}`);
    if (order.at(-1) !== NAMES[index]) order.push(NAMES[index]!);
    // one step is 5 ms: more than 3.5 cm would be seen as a jolt
    if (i) assert.ok(Math.abs(rig.pivot.position.y - height) < 0.035, `the hips jump ${(rig.pivot.position.y - height).toFixed(3)} m at ${i / 128}`);
    height = rig.pivot.position.y;
    levelBlade(rig.root, rig.aR, 1, 1);
    const blade = new Vector3(0, -Math.sin(0.5), Math.cos(0.5)).applyQuaternion(rig.aR.hand.getWorldQuaternion(rig.aR.hand.quaternion.clone()));
    assert.ok(blade.x > 0.95 && blade.y > -0.05, `the blade dips to ${blade.y.toFixed(2)} at ${i / 128}`);
  }
  const first = (name: string, from = 0) => order.indexOf(name, from);
  const hands = first("hand"), back = first("back", hands), seat = first("seat", back), feet = first("foot", seat);
  assert.ok(hands > 0 && back > hands && seat > back && feet > seat, order.join(", "));
});
