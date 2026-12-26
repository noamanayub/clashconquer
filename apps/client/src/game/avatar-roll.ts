// The dodge roll, timed from film: hands down, over one shoulder and the round of the back, seat, then up off both feet.
import { Euler, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { GROUND } from "./avatar-parts";

/** one row for each tenth of the roll. Degrees: `turn` tips the whole body forward, the rest are joints as in Avatar */
const COLUMNS = ["turn", "chest", "head", "thigh", "knee", "foot", "shoulder", "elbow", "twist"] as const;
const ROWS = [
  [0, 18, 0, -35, 55, -20, -50, -55, 0],
  [34, 48, 16, -88, 100, 0, -108, -34, 5],
  [86, 56, 52, -70, 74, 30, -104, -96, 18],
  [150, 60, 58, -106, 114, 30, -84, -138, 24],
  [200, 54, 54, -120, 124, 22, -78, -100, 16],
  [236, 48, 44, -118, 124, 10, -72, -78, 6],
  [280, 44, 28, -108, 122, -4, -70, -66, 0],
  [318, 48, 6, -98, 142, -14, -92, -44, 0],
  [344, 52, -18, -96, 146, -35, -112, -30, 0],
  [354, 42, -26, -76, 110, -28, -84, -42, 0],
  [360, 20, -12, -44, 66, -22, -40, -62, 0],
] as const;
export type RollPose = Record<(typeof COLUMNS)[number], number>;
const pose = Object.fromEntries(COLUMNS.map((name) => [name, 0])) as RollPose;
const row = (i: number) => ROWS[Math.max(0, Math.min(ROWS.length - 1, i))]!;

/** the pose at `u` (0 to 1) in radians; the same object every time */
export function rollPose(u: number) {
  const at = Math.max(0, Math.min(1, u)) * (ROWS.length - 1), i = Math.min(ROWS.length - 2, Math.floor(at)), f = at - i;
  for (let c = 0; c < COLUMNS.length; c++) {
    const a = row(i)[c]!, b = row(i + 1)[c]!, before = i ? row(i - 1)[c]! : a, after = i + 2 < ROWS.length ? row(i + 2)[c]! : b;
    // a smooth curve through the rows (Catmull-Rom)
    pose[COLUMNS[c]!] = (0.5 * (2 * a + (b - before) * f + (2 * before - 5 * a + 4 * b - after) * f * f + (3 * a - before - 3 * b + after) * f ** 3) * Math.PI) / 180;
  }
  return pose;
}

interface Limb { shoulder: Object3D; elbow: Object3D; hand: Object3D }
interface Leg { knee: Object3D; foot: Object3D }
export interface RollRig { root: Object3D; hips: Object3D; chest: Object3D; head: Object3D; aL: Limb; aR: Limb; lL: Leg; lR: Leg }
export type RollPart = [joint: Object3D, x: number, y: number, z: number, radius: number];
/** what of the body can meet the ground, as balls */
export const rollParts = ({ hips, chest, head, aL, aR, lL, lR }: RollRig): RollPart[] => [
  [head, 0, 0.12, -0.005, 0.125],
  [chest, -0.09, 0.34, -0.02, 0.115], [chest, 0.09, 0.34, -0.02, 0.115], [chest, 0, 0.14, -0.01, 0.125],
  [hips, -0.07, -0.045, -0.03, 0.105], [hips, 0.07, -0.045, -0.03, 0.105],
  ...[aL, aR].flatMap(({ shoulder, elbow, hand }): RollPart[] => [[shoulder, 0, 0, 0, 0.075], [elbow, 0, 0, 0, 0.05], [hand, 0, -0.07, 0, 0.045]]),
  ...[lL, lR].flatMap(({ knee, foot }): RollPart[] => [[knee, 0, 0, 0.005, 0.065], [foot, 0, GROUND + 0.02, -0.055, 0.02], [foot, 0, GROUND + 0.02, 0.17, 0.02]]),
];
const inverse = new Matrix4(), relative = new Matrix4(), joined = new Matrix4(), point = new Vector3(), lowest = { y: 0, index: 0 };
/** how high the lowest part is above the ground, and which one it is; world matrices must be fresh */
export function lowestPart(root: Object3D, parts: RollPart[], count = parts.length) {
  inverse.copy(root.matrixWorld).invert();
  lowest.y = Infinity;
  for (let i = 0; i < count; i++) {
    const [joint, x, y, z, radius] = parts[i]!, height = point.set(x, y, z).applyMatrix4(relative.multiplyMatrices(inverse, joint.matrixWorld)).y - radius;
    if (height < lowest.y) { lowest.y = height; lowest.index = i; }
  }
  return lowest;
}

const CANT = 0.5; // of the hilt in the fist, see SWORD_GRIP
const outward = [-1, 1].map((side) => new Quaternion().setFromEuler(new Euler(0, (side * Math.PI) / 2, 0))),
  forearm = new Quaternion(), correction = new Quaternion(), blade = new Vector3(), across = new Vector3();
/** the blade points straight out to the side, along the axis the body turns on, so it never sweeps through the ground */
export function levelBlade(root: Object3D, { elbow, hand }: Limb, side: -1 | 1, blend: number) {
  forearm.setFromRotationMatrix(relative.extractRotation(joined.multiplyMatrices(inverse.copy(root.matrixWorld).invert(), elbow.matrixWorld)));
  const turned = outward[side < 0 ? 0 : 1]!;
  blade.set(0, -Math.sin(CANT), Math.cos(CANT)).applyQuaternion(turned).applyQuaternion(forearm);
  correction.setFromUnitVectors(blade, across.set(side, 0.06, 0).normalize());
  hand.quaternion.slerp(correction.multiply(forearm).multiply(turned).premultiply(forearm.invert()), blend);
}
