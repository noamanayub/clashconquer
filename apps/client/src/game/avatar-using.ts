// Drinking and eating on the avatar. Everything is in chest space, with the rig's sword arm on +x (see MIRROR in Avatar).
import { Matrix4, Mesh, Quaternion, Vector3, type Object3D } from "three";
import { gearMats } from "./avatar-gear";
import { SWORD_GRIP } from "./avatar-parts";
import { BOWL, LOAF_TOP, bottle } from "./held-gear";
import { UsedItem } from "./used-item";
import { usingPose, type UsingKind } from "./using";

interface Arm { shoulder: Object3D; elbow: Object3D; hand: Object3D }
/** what the avatar's fist holds stands along the thumb side of the hand (+z), with +x past the knuckles */
const FIST = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(-1, 0, 0)));
/** how far from the wrist, and into the palm, the fist holds something thick or thin */
const REACH = -SWORD_GRIP.at[1], THICK = 0.036, THIN = -SWORD_GRIP.at[0];
/** the cork as the other fist holds it: this far down from its middle, past the little finger */
const CORK_HEAD = 0.154, UNDER_FIST = 0.036;

/** the left hand's food and drink, and the cork in the right hand */
export function buildUsed(aL: Arm, aR: Arm, food: boolean) {
  const used = new UsedItem([THICK, -REACH, 0], [THIN, -REACH, 0], FIST, food), cork = new Mesh(bottle().cork, gearMats().cork);
  aL.hand.add(used.root);
  cork.quaternion.copy(FIST);
  cork.position.set(-THIN, -REACH, -CORK_HEAD - UNDER_FIST);
  cork.visible = false;
  aR.hand.add(cork);
  return { used, cork };
}

const UPPER = 0.29, LOWER = 0.26, DOWN = new Vector3(0, -1, 0);
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const wrist = v(), dir = v(), bend = v(), elbow = v(), upper = v(), lower = v(), local = v(), x = v(), y = v(), up = v(), at = v(), top = v(), basis = new Matrix4(),
  shoulderQ = new Quaternion(), elbowQ = new Quaternion(), handQ = new Quaternion(), parentQ = new Quaternion();
/** two-bone IK: what the fist holds, `palm` into it and `ahead` past the knuckles, comes to `at` with its top along `up`; `lift` raises the elbow to the side */
function carry(arm: Arm, side: 1 | -1, palm: number, ahead: number, blend: number, lift = 0) {
  const shoulder = arm.shoulder.position;
  lower.copy(at).sub(shoulder).normalize();
  // the hand hangs off the forearm, whose direction depends on where the hand is: a few rounds settle it
  for (let i = 0; i < 4; i++) {
    y.set(side, -0.35, 0.25).multiplyScalar(lift).addScaledVector(lower, lift - 1);
    y.addScaledVector(up, -y.dot(up)).normalize();
    x.crossVectors(y, up);
    wrist.copy(at).addScaledVector(x, side * palm).addScaledVector(y, REACH + ahead);
    dir.copy(wrist).sub(shoulder);
    const dist = Math.min(dir.length(), UPPER + LOWER - 0.004);
    dir.normalize();
    const along = (UPPER * UPPER - LOWER * LOWER + dist * dist) / (2 * dist);
    // the elbow hangs down and a little out
    bend.set(side * (0.5 + 0.5 * lift), 0.6 * lift - 1, 0);
    bend.addScaledVector(dir, -bend.dot(dir)).normalize();
    elbow.copy(shoulder).addScaledVector(dir, along).addScaledVector(bend, Math.sqrt(Math.max(0, UPPER * UPPER - along * along)));
    lower.copy(shoulder).addScaledVector(dir, dist).sub(elbow).normalize();
  }
  upper.copy(elbow).sub(shoulder).normalize();
  shoulderQ.setFromUnitVectors(DOWN, upper);
  local.copy(lower).applyQuaternion(parentQ.copy(shoulderQ).invert());
  elbowQ.setFromUnitVectors(DOWN, local);
  handQ.setFromRotationMatrix(basis.makeBasis(x, y, up)).premultiply(parentQ.copy(shoulderQ).multiply(elbowQ).invert());
  arm.shoulder.quaternion.slerp(shoulderQ, blend);
  arm.elbow.quaternion.slerp(elbowQ, blend);
  arm.hand.quaternion.slerp(handQ, blend);
}

const HOLDS = {
  drink: { chest: v(-0.04, 0.17, 0.27), up: v(0.08, 1, 0.1), upAtLips: v(0.05, 0.75, -0.65), upTipped: v(0.05, -0.3, -0.95) },
  sup: { chest: v(-0.02, 0.24, 0.3), up: v(0, 1, 0), upAtLips: v(0, 1, -0.15), upTipped: v(0, 0.7, -0.72) },
  eat: { chest: v(-0.06, 0.2, 0.27), up: v(0.15, 1, 0.1), upAtLips: v(0.3, 0.35, -0.9), upTipped: v(0.3, 0.35, -0.9) },
} satisfies Record<UsingKind, object>;
const LIPS = v(0, 0.047, 0.104);

/** moves the arms and the head, already posed for whatever else they do, through drinking or eating */
export function poseUsing(R: { aL: Arm; aR: Arm; head: Object3D }, kind: UsingKind, u: number, reducedMotion = false) {
  const pose = usingPose(kind, u), h = HOLDS[kind], calm = reducedMotion ? 0 : 1, gulp = pose.swallow * calm,
    kick = Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.24) / 0.07))) * calm;
  // the eyes go down to the cork, then the head tips back; every swallow nods it a little
  R.head.rotation.x += 0.22 * pose.reach - (kind === "eat" ? -0.06 : 0.1) * pose.mouth - 0.3 * pose.tip + 0.05 * gulp;
  up.copy(h.up).normalize();
  top.copy(h.upAtLips).lerp(h.upTipped, pose.tip * (0.94 - 0.4 * pose.left) + gulp * 0.06).normalize();
  up.lerp(top, pose.mouth).normalize();
  at.copy(LIPS).applyQuaternion(R.head.quaternion).add(R.head.position);
  if (kind === "sup") {
    // the rim nearest the face meets the lips
    top.set(0, 0, -1).addScaledVector(up, up.z).normalize();
    at.addScaledVector(up, -BOWL.rim).addScaledVector(top, -BOWL.radius);
  } else at.addScaledVector(up, kind === "eat" ? 0.014 - LOAF_TOP[0]! - (LOAF_TOP[3]! - LOAF_TOP[0]!) * (1 - pose.left) : -0.14);
  at.lerp(h.chest, 1 - pose.mouth);
  at.y -= 0.02 * kick;
  carry(R.aL, -1, kind === "sup" ? THIN : THICK, kind === "sup" ? BOWL.out : 0, pose.raise, kind === "sup" ? pose.mouth : 0);
  if (u > 0.2) {
    // empty, that arm hangs instead of keeping its guard
    R.aR.shoulder.rotation.x *= 1 - 0.8 * pose.stowRight;
    R.aR.elbow.rotation.x *= 1 - 0.7 * pose.stowRight;
  }
  if (pose.reach > 0) {
    // the other fist closes over the cork, works it round and pulls it up and away
    at.addScaledVector(up, CORK_HEAD + UNDER_FIST + 0.07 * pose.cork + 0.04 * kick);
    carry(R.aR, 1, THIN, 0, pose.reach);
    R.aR.hand.rotateZ((0.3 - 0.6 * pose.twist + 0.12 * Math.sin(pose.twist * 6 * Math.PI) * calm) * pose.reach);
  }
}
