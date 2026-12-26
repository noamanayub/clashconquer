// Who has which build, and the warp that gives it to them.
//
// CONTRACT for everything worn on a body (clothes, armour, straps):
// - Model it once, on the average man, in the rest pose: root space, metres, arms and legs straight down
//   (joints: shoulder +-0.19/1.42, elbow 1.13, wrist 0.87, hip +-0.088/0.91, knee 0.48, ankle 0.06, neck 1.54).
// - Then pass it through `fitted(geometry, shape)`. Skin, cloth and armour all go through the same warp.
// - At every height the warp is a one-to-one map of the horizontal plane; heights never change. So a point
//   outside another layer stays outside it, as long as both belong to the same part.
// - There are two parts: arms, and all the rest. In the rest pose the arms overlap the waist, so a position
//   alone cannot tell them apart: `fitted` reads the arm bones (3 to 8) of the skin weights. For a rigid piece
//   say it yourself (arm = 1) and give the rest position of the bone it hangs on.
// - Nothing moves at or below the wrist (y 0.9) and the ankle (y 0.11), nor from the neck ring (y 1.54) up: hands,
//   shoes and head always fit. Arms shift sideways as a whole by `shape.shoulder`, and so must the shoulder bone.
import { BufferGeometry, Float32BufferAttribute } from "three";
import { bump, mix, ramp, sm, type V3 } from "./avatar-geo";
import { random, seedOf } from "./face-looks";

export const BODY_TYPES = ["slim", "average", "athletic", "strong", "heavy", "old"] as const;
export type BodyType = (typeof BODY_TYPES)[number];

/** width, depth in front, depth at the back; 1 is the average man */
type Girth = readonly [x: number, front: number, back: number];
interface Build {
  neck: number; chest: Girth; ribs: Girth; waist: Girth; hips: Girth;
  arm: number; forearm: number; thigh: number; knee: number; calf: number;
  /** metres each shoulder joint moves outward */
  shoulder: number;
  height: number;
  /** radians the chest leans forward; the head looks up by most of it */
  stoop: number;
}
export interface BodyShape extends Build {
  type: BodyType;
  female: boolean;
  key: string;
}

const MEN: Record<BodyType, Build> = {
    slim: { neck: 0.93, chest: [0.93, 0.91, 0.94], ribs: [0.91, 0.89, 0.94], waist: [0.89, 0.86, 0.95], hips: [0.94, 0.93, 0.94], arm: 0.85, forearm: 0.9, thigh: 0.88, knee: 0.95, calf: 0.9, shoulder: -0.006, height: 1.012, stoop: 0 },
    average: { neck: 1, chest: [1, 1, 1], ribs: [1, 1, 1], waist: [1, 1, 1], hips: [1, 1, 1], arm: 1, forearm: 1, thigh: 1, knee: 1, calf: 1, shoulder: 0, height: 1, stoop: 0 },
    athletic: { neck: 1.05, chest: [1.05, 1.05, 1.05], ribs: [1.02, 1, 1.02], waist: [0.96, 0.93, 1], hips: [0.99, 0.98, 1.02], arm: 1.1, forearm: 1.07, thigh: 1.05, knee: 1, calf: 1.05, shoulder: 0.005, height: 1.01, stoop: 0 },
    strong: { neck: 1.16, chest: [1.11, 1.12, 1.12], ribs: [1.1, 1.08, 1.1], waist: [1.08, 1.1, 1.06], hips: [1.05, 1.05, 1.06], arm: 1.25, forearm: 1.16, thigh: 1.14, knee: 1.05, calf: 1.12, shoulder: 0.015, height: 1.02, stoop: 0 },
    heavy: { neck: 1.16, chest: [1.12, 1.16, 1.1], ribs: [1.2, 1.32, 1.13], waist: [1.29, 1.56, 1.15], hips: [1.17, 1.28, 1.14], arm: 1.2, forearm: 1.1, thigh: 1.17, knee: 1.1, calf: 1.12, shoulder: 0.008, height: 0.99, stoop: 0 },
    old: { neck: 0.92, chest: [0.95, 0.9, 1.1], ribs: [0.96, 0.98, 1.05], waist: [1.02, 1.14, 0.98], hips: [0.99, 1.04, 0.94], arm: 0.84, forearm: 0.88, thigh: 0.86, knee: 0.98, calf: 0.87, shoulder: -0.009, height: 0.972, stoop: 0.15 },
  },
  // a woman's frame against a man's of the same type
  WOMAN: Build = { neck: 0.93, chest: [0.89, 0.92, 0.9], ribs: [0.86, 0.9, 0.9], waist: [0.88, 0.92, 0.93], hips: [1.01, 0.98, 1.02], arm: 0.83, forearm: 0.88, thigh: 1.01, knee: 0.93, calf: 0.93, shoulder: -0.017, height: 0.935, stoop: 0 };

const shapes = new Map<string, BodyShape>();
/** one of the twelve builds; the same object every time */
export function bodyShape(type: BodyType, female = false): BodyShape {
  const key = `${female ? "f" : "m"}-${type}`, known = shapes.get(key);
  if (known) return known;
  const man = MEN[type], out = { ...man, type, female, key };
  if (female)
    for (const k of Object.keys(WOMAN) as (keyof Build)[]) {
      const a = man[k], b = WOMAN[k];
      // lengths and angles add up, proportions multiply
      Object.assign(out, { [k]: typeof a === "object" ? a.map((v, i) => v * (b as Girth)[i]!) : k === "shoulder" || k === "stoop" ? a + (b as number) : a * (b as number) });
    }
  shapes.set(key, out);
  return out;
}

const BY_JOB: Record<string, readonly BodyType[]> = {
  smith: ["strong"], warrior: ["strong", "athletic", "strong"], stonebreaker: ["strong", "athletic"], miner: ["strong", "athletic", "average"], woodcutter: ["strong", "athletic"],
  jail_guard: ["strong", "heavy", "athletic"], builder: ["athletic", "strong", "heavy", "average"], farmer: ["athletic", "average", "strong", "average"],
  merchant: ["heavy", "average", "heavy", "slim"], innkeeper: ["heavy", "heavy", "average"], magician: ["slim"], teacher: ["slim", "average"], healer: ["average", "slim"],
  criminal: ["athletic", "slim", "average", "strong"], player: ["athletic"],
};
const HARD_WORK = new Set(["smith", "warrior", "jail_guard"]);
export interface Person { id: string; job?: string; female?: boolean; age?: number }
/** The build of a person: the same on every client. `height` is the uniform scale of the whole person. */
export function personBody({ id, job = "player", female = false, age = 30 }: Person): { shape: BodyShape; height: number } {
  const r = random(seedOf(`${id}:body`)), list = BY_JOB[job] ?? ["average", "slim", "athletic", "heavy"],
    type = age >= (HARD_WORK.has(job) ? 66 : 60) ? "old" : list[Math.floor(r() * list.length)]!, shape = bodyShape(type, female);
  return { shape, height: job === "player" ? shape.height : shape.height * mix(0.97, 1.03, r()) };
}

// ---- the warp ----
const SHOULDER = 0.19, HIP = 0.088;
/** smooth steps between [height, value] pairs, heights rising */
function along(y: number, ys: readonly number[], at: (i: number) => number) {
  if (y <= ys[0]!) return at(0);
  for (let i = 1; i < ys.length; i++) if (y < ys[i]!) return mix(at(i - 1), at(i), sm((y - ys[i - 1]!) / (ys[i]! - ys[i - 1]!)));
  return at(ys.length - 1);
}
const TRUNK = [0.95, 1.075, 1.2, 1.32, 1.42, 1.48, 1.54], ARM = [0.9, 1.05, 1.13, 1.24, 1.36], LEG = [0.11, 0.35, 0.48, 0.62, 0.84];
function girth(s: BodyShape, axis: 0 | 1 | 2, i: number) {
  if (i === 6) return 1;
  if (i === 5) return s.neck;
  if (i === 4) return axis ? mix(s.chest[axis], 1, 0.4) : 1 + s.shoulder / SHOULDER;
  return [s.hips, s.waist, s.ribs, s.chest][i]![axis];
}

/** moves one point of the average man onto `s`; `arm` is how far the point belongs to an arm */
export function warpPoint(px: number, y: number, z: number, arm: number, s: BodyShape, out: V3): V3 {
  const side = px < 0 ? -1 : 1, x = Math.abs(px), depth = z < 0 ? 2 : 1,
    a = arm * ramp(1.44, 1.36, y), leg = ramp(0.94, 0.85, y);
  let ox = 0, oz = 0;
  if (a < 1) {
    let tx = x * along(y, TRUNK, (i) => girth(s, 0, i)), tz = z * along(y, TRUNK, (i) => girth(s, depth, i));
    // the cloth of a woman's shirt bridges the chest, so it is one soft form
    if (s.female && z > 0) tz *= 1 + 0.2 * bump(y - 1.3, 0.062) * Math.exp(-((x / 0.115) ** 4));
    if (leg > 0) {
      const k = along(y, LEG, (i) => [1, s.calf, s.knee, mix(s.knee, s.thigh, 0.7), s.thigh][i]!);
      // the inner side stays, so knees never cross and a long skirt has no crease in the middle
      tx = mix(tx, x < HIP ? x : HIP + (x - HIP) * k, leg);
      tz = mix(tz, z * k, leg);
    }
    ox = tx * (1 - a);
    oz = tz * (1 - a);
  }
  if (a > 0) {
    const k = along(y, ARM, (i) => [1, s.forearm, mix(s.forearm, 1, 0.35), s.arm, s.arm][i]!);
    ox += (SHOULDER + s.shoulder + (x - SHOULDER) * k) * a;
    oz += z * k * a;
  }
  out[0] = side * ox;
  out[1] = y;
  out[2] = oz;
  return out;
}

const _o: V3 = [0, 0, 0], _x: V3 = [0, 0, 0], _y: V3 = [0, 0, 0], _z: V3 = [0, 0, 0];
/** Warps rest-pose positions and normals in place. `arm`: belonging to an arm, one value for all or one per vertex. */
export function warpBody(positions: Float32Array, normals: Float32Array, s: BodyShape, arm: number | ArrayLike<number> = 0) {
  const e = 1e-3;
  for (let i = 0, v = 0; i < positions.length; i += 3, v++) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!, a = typeof arm === "number" ? arm : arm[v]!,
      nx = normals[i]!, ny = normals[i + 1]!, nz = normals[i + 2]!, sx = x < 0 ? -e : e, sz = z < 0 ? -e : e;
    warpPoint(x, y, z, a, s, _o);
    // the steps go away from the middle planes, where the warp changes its slope
    warpPoint(x + sx, y, z, a, s, _x);
    warpPoint(x, y + e, z, a, s, _y);
    warpPoint(x, y, z + sz, a, s, _z);
    const xx = (_x[0] - _o[0]) / sx, xz = (_x[2] - _o[2]) / sx, yx = (_y[0] - _o[0]) / e, yz = (_y[2] - _o[2]) / e, zz = (_z[2] - _o[2]) / sz,
      // a normal turns with the inverse transpose of the map
      mz = nz / zz, mx = (nx - xz * mz) / xx, my = ny - yx * mx - yz * mz, l = Math.hypot(mx, my, mz) || 1;
    positions[i] = _o[0]; positions[i + 2] = _o[2];
    normals[i] = mx / l; normals[i + 1] = my / l; normals[i + 2] = mz / l;
  }
}

/** how far each vertex belongs to an arm, from its skin weights */
function armShare(geo: BufferGeometry) {
  const index = geo.getAttribute("skinIndex"), weight = geo.getAttribute("skinWeight");
  if (!index) return 0;
  return Float32Array.from({ length: index.count }, (_, i) => {
    let sum = 0;
    for (let k = 0; k < 4; k++) if (index.getComponent(i, k) >= 3 && index.getComponent(i, k) <= 8) sum += weight.getComponent(i, k);
    return Math.min(1, sum);
  });
}

const fits = new WeakMap<BufferGeometry, Map<string, BufferGeometry>>();
/**
 * A copy of a rest-pose geometry fitted to a build, made once per build. Skinned pieces need nothing else. For a rigid
 * piece on a bone, `at` is the rest position of that bone (chest 0,0.99,0) and `arm` is 1 on arm bones.
 */
export function fitted(geo: BufferGeometry, s: BodyShape, at: V3 = [0, 0, 0], arm = 0): BufferGeometry {
  if (s.key === "m-average") return geo;
  let mine = fits.get(geo);
  if (!mine) fits.set(geo, (mine = new Map()));
  const key = `${s.key}|${at}|${arm}`, known = mine.get(key);
  if (known) return known;
  const p = geo.getAttribute("position"), n = geo.getAttribute("normal"), pos = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3),
    move = arm ? Math.sign(at[0]) * s.shoulder : 0;
  for (let i = 0; i < p.count; i++) {
    pos.set([p.getX(i) + at[0], p.getY(i) + at[1], p.getZ(i) + at[2]], i * 3);
    nor.set([n.getX(i), n.getY(i), n.getZ(i)], i * 3);
  }
  warpBody(pos, nor, s, arm || armShare(geo));
  for (let i = 0; i < pos.length; i += 3) { pos[i]! -= at[0] + move; pos[i + 1]! -= at[1]; pos[i + 2]! -= at[2]; }
  const out = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geo.attributes)) out.setAttribute(name, attribute);
  out.setAttribute("position", new Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  out.setIndex(geo.index);
  out.userData = { ...geo.userData };
  mine.set(key, out);
  return out;
}
