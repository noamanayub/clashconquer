import { CubicBezierCurve3, MathUtils, Vector3, type Group } from "three";
import { STRIKE_CONTACT_MS } from "@clash/shared";
import { ATTACK_TIME } from "./doors";

const idle = new Vector3();
const windup = new Vector3(0.13, 0.23, 0.08);
const followThrough = new Vector3(-0.36, -0.10, -0.17);
const idleAngles = new Vector3();
const windupAngles = new Vector3(0.28, -0.16, -0.98);
const followThroughAngles = new Vector3(-0.71, -0.41, 1.32);
const contact = STRIKE_CONTACT_MS / 1000;
const windupEnd = contact - 0.075;
const followThroughEnd = contact + 0.11;

// Track the grip from the weapon side, down across the body, and back underneath the cut.
const phases = [
  {
    start: 0, end: windupEnd,
    path: new CubicBezierCurve3(idle, new Vector3(0.018, 0.065, 0.015), new Vector3(0.135, 0.18, 0.085), windup),
    from: idleAngles, to: windupAngles,
  },
  {
    start: windupEnd, end: followThroughEnd,
    path: new CubicBezierCurve3(windup, new Vector3(0.085, 0.22, -0.24), new Vector3(-0.22, -0.03, -0.31), followThrough),
    from: windupAngles, to: followThroughAngles,
  },
  {
    start: followThroughEnd, end: ATTACK_TIME,
    path: new CubicBezierCurve3(followThrough, new Vector3(-0.29, -0.19, -0.095), new Vector3(-0.055, -0.055, 0.08), idle),
    from: followThroughAngles, to: idleAngles,
  },
];
const offset = new Vector3();
const angles = new Vector3();

export function applyFirstPersonSwordSwing(arm: Group, side: -1 | 1, elapsed: number, reducedMotion: boolean) {
  const phase = phases.find(({ end }) => elapsed < end);
  if (!phase || elapsed < 0) return;
  const progress = MathUtils.smootherstep(elapsed, phase.start, phase.end);
  const range = reducedMotion ? 0.56 : 1;
  phase.path.getPoint(progress, offset).multiplyScalar(range);
  angles.lerpVectors(phase.from, phase.to, progress).multiplyScalar(range);
  arm.position.x += side * offset.x;
  arm.position.y += offset.y;
  arm.position.z += offset.z;
  arm.rotation.x += angles.x;
  arm.rotation.y += side * angles.y;
  arm.rotation.z += side * angles.z;
}
