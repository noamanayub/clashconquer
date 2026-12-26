import { Matrix4, Quaternion, Vector3, type Group } from "three";
import { BOTTLE, CORK_AT } from "./hand-model";
import { SWORD_GRIP } from "./avatar-parts";
import { BOWL, LOAF_TOP } from "./held-gear";
import { usingPose, type UsingKind } from "./using";

function wristRotation(side: number) {
  const forearm = new Vector3(side * 0.15, -0.37, 1).normalize();
  const thumb = new Vector3(-side * 0.20, 1, 0.3);
  thumb.addScaledVector(forearm, -thumb.dot(forearm)).normalize();
  const palm = new Vector3().crossVectors(forearm, thumb).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(palm, forearm, thumb));
}
/** how the hand on the left and the one on the right of the screen sit in their arm groups */
export const wristRotations = [wristRotation(-1), wristRotation(1)] as const;

/** how the fingers of the right hand hold a cork: its top points into the palm, and +x runs from the thumb to the fingers */
export const CORK_GRIP = {
  at: [-CORK_AT[0], CORK_AT[1], CORK_AT[2]] as const,
  rotation: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, -1, 0), new Vector3(-1, 0, 0), new Vector3(0, 0, -1))),
};
/** the middle of the part of the cork that stands out of the neck, up the bottle */
export const CORK_HEAD = 0.154;

const grip = (side: 0 | 1, at: readonly [number, number, number], rotation: Quaternion) => ({
  at: new Vector3(...at).applyQuaternion(wristRotations[side]),
  undo: wristRotations[side].clone().multiply(rotation).invert(),
});
const thick = grip(0, BOTTLE.at, SWORD_GRIP.rotation), thin = grip(0, SWORD_GRIP.at, SWORD_GRIP.rotation), pinch = grip(1, CORK_GRIP.at, CORK_GRIP.rotation);

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
// In front of the eyes: x right, y up, z back toward the viewer. `up` is where the top of the item points and `out`
// where the knuckles do, `lips` the part of it that meets the mouth.
const HOLDS = {
  drink: { grip: thick, chest: v(-0.03, -0.2, -0.43), up: v(0.32, 1, 0.12), out: v(0.55, 0, -0.83), upAtLips: v(0.5, 0.2, 0.85), upTipped: v(0.6, -0.42, 0.7), outAtLips: v(0.45, 0.85, 0.1), lips: v(0, 0.139, 0) },
  sup: { grip: thin, chest: v(-0.13, -0.21, -0.42), up: v(0, 1, 0.12), out: v(0.85, 0, -0.5), upAtLips: v(0, 1, 0.3), upTipped: v(0, 0.45, 0.9), outAtLips: v(0.95, 0, -0.3), lips: v(BOWL.out - 0.015, BOWL.rim, BOWL.radius) },
  eat: { grip: thick, chest: v(-0.05, -0.2, -0.42), up: v(0.12, 1, 0.3), out: v(0.55, 0, -0.83), upAtLips: v(0.55, -0.1, 0.8), upTipped: v(0.55, -0.1, 0.8), outAtLips: v(0.45, 0.85, 0.1), lips: v(0, 0, 0) },
} satisfies Record<UsingKind, object>;
const MOUTH = v(0, -0.08, -0.12), OUT_OF_SIGHT = 0.5;

const up = v(0, 0, 0), out = v(0, 0, 0), side = v(0, 0, 0), at = v(0, 0, 0), place = v(0, 0, 0), top = v(0, 0, 0), frame = new Matrix4(), turn = new Quaternion();
/** moves an arm so that what its hand holds stands at `at`, its top along `up` and its +x along `out` */
function hold(arm: Group, { at: offset, undo }: ReturnType<typeof grip>, blend: number) {
  turn.setFromRotationMatrix(frame.makeBasis(out, up, side.crossVectors(out, up))).multiply(undo);
  arm.quaternion.slerp(turn, blend);
  arm.position.lerp(place.copy(offset).applyQuaternion(turn).negate().add(at), blend);
}
const square = () => out.addScaledVector(up, -out.dot(up)).normalize();

/**
 * Moves the first-person arms, already in their usual place, through drinking or eating. `swapLeft` and `swapRight` say
 * whether that hand first has to put something else away.
 */
export function applyFirstPersonUsing(left: Group, right: Group, kind: UsingKind, u: number, swapLeft: boolean, swapRight: boolean, reducedMotion: boolean) {
  const pose = usingPose(kind, u), h = HOLDS[kind], calm = reducedMotion ? 0 : 1, gulp = pose.swallow * calm,
    // the cork comes free with a jerk: the bottle kicks down as the hand flies up
    kick = Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.24) / 0.07))) * calm;
  // the emptier it is, the further it has to be tipped
  up.copy(h.upAtLips).lerp(h.upTipped, pose.tip * (0.92 - 0.6 * pose.left) + gulp * 0.08);
  up.lerp(top.copy(h.up).normalize(), 1 - pose.mouth).normalize();
  out.copy(h.out).lerp(h.outAtLips, pose.mouth);
  square();
  top.copy(h.lips);
  // a loaf is eaten from its end, a little of it already behind the teeth
  if (kind === "eat") top.y = LOAF_TOP[0]! + (LOAF_TOP[3]! - LOAF_TOP[0]!) * (1 - pose.left) - 0.012 - 0.01 * gulp;
  at.copy(MOUTH).addScaledVector(out, -top.x).addScaledVector(up, -top.y).addScaledVector(side.crossVectors(out, up), -top.z);
  at.y -= 0.006 * gulp;
  at.lerp(h.chest, 1 - pose.mouth);
  at.y -= 0.014 * kick;
  hold(left, h.grip, pose.raise);
  if (swapLeft || u > 0.5) left.position.y -= OUT_OF_SIGHT * pose.stow;
  if (kind !== "drink") return;
  // the other hand comes down over the cork, works it round in three turns and pulls
  at.addScaledVector(up, CORK_HEAD + 0.05 * pose.cork + 0.02 * kick + 0.08 * (1 - pose.reach));
  out.set(-1, 0.1, -0.35);
  square();
  turn.setFromAxisAngle(up, 0.2 - 0.45 * pose.twist + 0.12 * Math.sin(pose.twist * 6 * Math.PI) * calm);
  out.applyQuaternion(turn);
  hold(right, pinch, pose.reach);
  if (swapRight || u > 0.2) right.position.y -= OUT_OF_SIGHT * pose.stowRight;
}
