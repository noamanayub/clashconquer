// Where the first-person arms are: at rest, guarding, punching, bashing with a shield and cutting with a sword.
import { CubicBezierCurve3, MathUtils, Vector3, type Object3D } from "three";
import { isShield, STRIKE_CONTACT_MS, type PublicEquippedItems } from "@clash/shared";
import { isSword } from "./avatar-gear";
import { ATTACK_TIME, BOXING_STANCE_TIMEOUT_MS, combat } from "./doors";

const contact = STRIKE_CONTACT_MS / 1000, windupEnd = contact - 0.075, cutEnd = contact + 0.11;
const idle = new Vector3(), vector = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** the grip travels from the wind-up through the cut and back underneath it; the angles turn the blade
 * with it, mostly about the forearm, so the sleeve stays below the hand */
const cut = (windup: Vector3, over: Vector3, through: Vector3, end: Vector3, windupAngles: Vector3, endAngles: Vector3) => [
  { start: 0, end: windupEnd, path: new CubicBezierCurve3(idle, windup.clone().multiplyScalar(0.2), windup.clone().multiplyScalar(0.85), windup), from: idle, to: windupAngles },
  { start: windupEnd, end: cutEnd, path: new CubicBezierCurve3(windup, over, through, end), from: windupAngles, to: endAngles },
  { start: cutEnd, end: ATTACK_TIME, path: new CubicBezierCurve3(end, end.clone().multiplyScalar(0.8).add(vector(0, -0.09, 0.05)), vector(end.x * 0.15, -0.055, 0.08), idle), from: endAngles, to: idle },
];
const forehand = cut(vector(0.1, 0.23, 0.08), vector(0.085, 0.22, -0.24), vector(-0.22, -0.03, -0.31), vector(-0.3, -0.08, -0.12), vector(0.28, -0.16, -0.98), vector(0.35, 0.3, 1.45)),
  backhand = cut(vector(-0.34, 0.2, 0), vector(-0.3, 0.2, -0.26), vector(-0.02, -0.02, -0.33), vector(0.14, -0.1, -0.16), vector(0.2, 0.3, 1.05), vector(-0.05, -0.12, -1.5));
const offset = new Vector3(), angles = new Vector3();

const stroke = { at: -10000, back: false };
/** clicked again and again, cuts go from one side and then the other, in both views */
export function isBackhand() {
  if (combat.attack !== stroke.at) {
    stroke.back = combat.attack - stroke.at < 1600 && !stroke.back;
    stroke.at = combat.attack;
  }
  return stroke.back;
}

function applySwordSwing(arm: Object3D, side: -1 | 1, elapsed: number, reducedMotion: boolean) {
  const back = isBackhand(), phase = (back ? backhand : forehand).find(({ end }) => elapsed < end);
  if (!phase || elapsed < 0) return;
  // the hand leads and the blade lags behind it through the cut
  const lag = phase.from === idle ? 0 : phase.to === idle ? 0 : 0.03;
  const range = reducedMotion ? 0.56 : 1;
  phase.path.getPoint(MathUtils.smootherstep(elapsed, phase.start, phase.end), offset).multiplyScalar(range);
  angles.lerpVectors(phase.from, phase.to, MathUtils.smootherstep(elapsed, phase.start + lag, phase.end)).multiplyScalar(range);
  arm.position.x += side * offset.x;
  arm.position.y += offset.y;
  arm.position.z += offset.z;
  arm.rotation.x += angles.x;
  arm.rotation.y += side * angles.y;
  arm.rotation.z += side * angles.z;
}

/** drawn back a little (below 0), out by the moment of contact, held, and back more slowly */
export function strikeReach(elapsed: number, reducedMotion: boolean) {
  if (elapsed < 0 || elapsed >= 0.47) return 0;
  const load = reducedMotion ? 0 : -0.14;
  if (elapsed < 0.065) return load * MathUtils.smoothstep(elapsed, 0, 0.065);
  if (elapsed < contact) return load + (1 - load) * (1 - (1 - (elapsed - 0.065) / (contact - 0.065)) ** 3);
  return 1 - MathUtils.smoothstep(elapsed, contact + 0.05, 0.47);
}

/** sets both arms in camera space */
export function poseFirstPersonArms(right: Object3D, left: Object3D, held: PublicEquippedItems | undefined, moving: boolean, now: number, reducedMotion: boolean) {
  const weapon = held?.weapon ?? null, offhand = held?.offhand ?? null, shield = isShield(offhand);
  const elapsed = (now - combat.attack) / 1000, attacking = elapsed >= 0 && elapsed < ATTACK_TIME, withRight = combat.attackHand === "weapon", kind = combat.punchKind;
  const bob = moving ? Math.sin(now * 0.012) * 0.018 : Math.sin(now * 0.003) * 0.005;
  const jab = attacking ? strikeReach(elapsed, reducedMotion) : 0, swing = attacking ? Math.sin((elapsed / ATTACK_TIME) * Math.PI) : 0;
  const fighting = !weapon && (combat.boxingStance || shield) && now - combat.lastPunchAt < BOXING_STANCE_TIMEOUT_MS ? 1 : 0;

  if (!weapon) {
    const j = withRight ? jab : 0, upper = kind === "uppercut" ? j : 0, cross = j - upper,
      // while the shield is driven out the fist comes up beside the jaw
      guard = !withRight && shield ? Math.max(0, jab) : 0;
    right.position.set(
      0.24 - cross * 0.18 - upper * 0.15,
      -0.235 + fighting * 0.06 + bob + cross * 0.09 + (upper < 0 ? upper * 0.45 : upper * 0.22) + guard * 0.03,
      -0.58 + fighting * 0.04 - cross * 0.34 - Math.max(0, upper) * 0.22 + guard * 0.04,
    );
    right.rotation.set(-0.1 + cross * 0.15 + upper * 0.5, 0.2 - cross * 0.25, 0.15 - cross * 0.65);
  } else {
    const sword = isSword(weapon), thrust = withRight && !sword ? swing : 0;
    right.position.set(0.26, -0.22 + bob, -0.62 - thrust * 0.14);
    right.rotation.set(-0.22 - thrust * 1.15, 0.19 + thrust * 0.5, 0.15);
    if (withRight && sword) applySwordSwing(right, 1, elapsed, reducedMotion);
  }

  if (!offhand && !combat.defend) {
    const j = withRight ? 0 : jab, hook = kind === "hook" ? j : 0, straight = j - hook;
    left.position.set(
      -0.24 + straight * 0.18 + (hook < 0 ? hook * 0.55 : hook * 0.36),
      -0.235 + fighting * 0.06 + bob + straight * 0.08 + Math.max(0, hook) * 0.07,
      -0.58 + fighting * 0.04 - straight * 0.34 - Math.sin(Math.max(0, hook) * Math.PI) * 0.18,
    );
    left.rotation.set(-0.1 + straight * 0.15, -0.2 + straight * 0.25 + hook * 0.7, -0.15 + straight * 0.65 + hook * 0.35);
    return;
  }
  const sword = isSword(offhand), bash = shield && !withRight ? jab : 0, thrust = !withRight && !sword && !shield ? swing : 0;
  // a bash turns the shield square to the front, pulls it in and drives it out flat
  const guard = Math.max(combat.defend ? 1 : 0, bash === 0 ? 0 : MathUtils.smoothstep(elapsed, 0, 0.07) * (1 - MathUtils.smoothstep(elapsed, 0.3, 0.52)));
  left.position.set(
    -0.26 + guard * 0.05 + Math.max(0, bash) * 0.12,
    -0.23 + bob + guard * 0.09 + Math.max(0, bash) * 0.05,
    -0.62 - guard * 0.025 - bash * 0.3 - thrust * 0.14,
  );
  left.rotation.set(-0.31 + guard * 0.23 - thrust * 1.15, -0.22 + guard * 0.46 - thrust * 0.5, -0.15);
  if (!withRight && sword) applySwordSwing(left, -1, elapsed, reducedMotion);
}
