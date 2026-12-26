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
/** how full the face is on each body */
export const FLESH: Record<BodyType, number> = { slim: -0.7, average: 0, athletic: -0.2, strong: 0.2, heavy: 1, old: -0.3 };
export type Bust = "small" | "medium" | "full";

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
  /** how far a round belly stands out over the belt, as a share of the depth there */
  belly?: number;
}
export interface BodyShape extends Build {
  /** metres the chest of a woman stands out, 0 for men */
  bust: number;
  type: BodyType;
  female: boolean;
  key: string;
}

const MEN: Record<BodyType, Build> = {
    slim: { neck: 0.89, chest: [0.88, 0.86, 0.9], ribs: [0.86, 0.84, 0.9], waist: [0.85, 0.82, 0.92], hips: [0.91, 0.9, 0.91], arm: 0.77, forearm: 0.84, thigh: 0.82, knee: 0.93, calf: 0.85, shoulder: -0.011, height: 1.012, stoop: 0 },
    // the man everything is modelled on
    average: { neck: 1, chest: [1, 1, 1], ribs: [1, 1, 1], waist: [1, 1, 1], hips: [1, 1, 1], arm: 1, forearm: 1, thigh: 1, knee: 1, calf: 1, shoulder: 0, height: 1, stoop: 0 },
    athletic: { neck: 1.08, chest: [1.09, 1.08, 1.08], ribs: [1.03, 1, 1.04], waist: [0.93, 0.91, 0.97], hips: [0.97, 0.97, 1.02], arm: 1.17, forearm: 1.1, thigh: 1.09, knee: 1, calf: 1.09, shoulder: 0.011, height: 1.01, stoop: 0 },
    strong: { neck: 1.27, chest: [1.2, 1.21, 1.18], ribs: [1.15, 1.12, 1.15], waist: [1.07, 1.08, 1.07], hips: [1.07, 1.06, 1.1], arm: 1.42, forearm: 1.25, thigh: 1.23, knee: 1.07, calf: 1.19, shoulder: 0.028, height: 1.02, stoop: 0 },
    heavy: { neck: 1.24, chest: [1.19, 1.27, 1.16], ribs: [1.32, 1.46, 1.2], waist: [1.42, 1.62, 1.24], hips: [1.27, 1.36, 1.2], arm: 1.33, forearm: 1.15, thigh: 1.28, knee: 1.13, calf: 1.18, shoulder: 0.012, height: 0.99, stoop: 0, belly: 0.26 },
    old: { neck: 0.9, chest: [0.93, 0.88, 1.1], ribs: [0.95, 0.96, 1.06], waist: [1.02, 1.1, 0.98], hips: [0.98, 1.02, 0.92], arm: 0.8, forearm: 0.85, thigh: 0.83, knee: 0.98, calf: 0.84, shoulder: -0.012, height: 0.972, stoop: 0.15, belly: 0.1 },
  },
  // against the same man: narrow shoulders, a clear waist over wide hips, slender arms and neck
  WOMEN: Record<BodyType, Build> = {
    slim: { neck: 0.77, chest: [0.79, 0.77, 0.82], ribs: [0.74, 0.74, 0.8], waist: [0.74, 0.76, 0.84], hips: [0.92, 0.9, 0.95], arm: 0.64, forearm: 0.72, thigh: 0.86, knee: 0.87, calf: 0.81, shoulder: -0.031, height: 0.945, stoop: 0 },
    average: { neck: 0.85, chest: [0.86, 0.85, 0.88], ribs: [0.81, 0.83, 0.87], waist: [0.82, 0.87, 0.92], hips: [1.04, 1, 1.08], arm: 0.78, forearm: 0.82, thigh: 1.03, knee: 0.92, calf: 0.93, shoulder: -0.023, height: 0.935, stoop: 0 },
    athletic: { neck: 0.9, chest: [0.93, 0.9, 0.94], ribs: [0.85, 0.85, 0.91], waist: [0.81, 0.81, 0.9], hips: [1, 0.96, 1.08], arm: 0.93, forearm: 0.9, thigh: 1.08, knee: 0.93, calf: 1.03, shoulder: -0.012, height: 0.945, stoop: 0 },
    strong: { neck: 1, chest: [1.03, 1, 1.05], ribs: [0.97, 0.96, 1.02], waist: [0.95, 0.96, 1], hips: [1.11, 1.04, 1.14], arm: 1.16, forearm: 1.03, thigh: 1.24, knee: 1, calf: 1.13, shoulder: 0, height: 0.955, stoop: 0 },
    heavy: { neck: 1.02, chest: [1.05, 1.06, 1.08], ribs: [1.15, 1.24, 1.12], waist: [1.25, 1.4, 1.16], hips: [1.37, 1.32, 1.34], arm: 1.18, forearm: 1.01, thigh: 1.34, knee: 1.1, calf: 1.16, shoulder: -0.012, height: 0.926, stoop: 0, belly: 0.15 },
    old: { neck: 0.82, chest: [0.87, 0.85, 1.02], ribs: [0.89, 0.92, 1.02], waist: [0.97, 1.04, 0.97], hips: [1.05, 1.03, 1], arm: 0.75, forearm: 0.78, thigh: 0.9, knee: 0.93, calf: 0.83, shoulder: -0.028, height: 0.909, stoop: 0.15, belly: 0.1 },
  },
  BUST: Record<Bust, number> = { small: 0.014, medium: 0.031, full: 0.052 };

const shapes = new Map<string, BodyShape>();
/** one of the builds; the same object every time */
export function bodyShape(type: BodyType, female = false, bust: Bust = "medium"): BodyShape {
  const key = female ? `f-${type}-${bust}` : `m-${type}`;
  let shape = shapes.get(key);
  // more flesh, more bust, whatever its size
  if (!shape) shapes.set(key, (shape = { ...(female ? WOMEN : MEN)[type], type, female, key, bust: female ? BUST[bust] * (type === "heavy" ? 1.2 : type === "slim" ? 0.85 : 1) : 0 }));
  return shape;
}

const BY_JOB: Record<string, readonly BodyType[]> = {
  smith: ["strong"], warrior: ["strong", "athletic", "strong"], stonebreaker: ["strong", "athletic"], miner: ["strong", "athletic", "average"], woodcutter: ["strong", "athletic"],
  jail_guard: ["strong", "heavy", "athletic"], builder: ["athletic", "strong", "heavy", "average"], farmer: ["athletic", "average", "heavy", "slim", "strong"],
  merchant: ["heavy", "average", "slim", "athletic"], innkeeper: ["heavy", "average"], magician: ["slim", "average"], teacher: ["slim", "average"], healer: ["average", "slim", "heavy"],
  criminal: ["athletic", "slim", "average", "strong"], player: ["athletic"],
};
const BUSTS: readonly Bust[] = ["medium", "small", "full"];
const HARD_WORK = new Set(["smith", "warrior", "jail_guard"]);
export interface Person { id: string; job?: string; female?: boolean; age?: number; /** place in a roster, so that neighbours differ */ nth?: number; /** chosen, not drawn */ type?: BodyType; bust?: Bust }
/** The build of a person: the same on every client. `height` is the uniform scale of the whole person. */
export function personBody({ id, job = "player", female = false, age = 30, nth, type, bust }: Person): { shape: BodyShape; height: number } {
  const r = random(seedOf(`${id}:body`)), list = BY_JOB[job] ?? ["average", "heavy", "slim", "athletic"], turn = nth ?? Math.floor(r() * 60),
    shape = bodyShape(type ?? (age >= (HARD_WORK.has(job) ? 66 : 60) ? "old" : list[turn % list.length]!), female, bust ?? BUSTS[(turn + Math.floor(turn / 3)) % 3]);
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
    if (z > 0) {
      // fullest at the navel, cut in by the belt under it
      if (s.belly) tz *= 1 + s.belly * bump(y - 1.135, y > 1.135 ? 0.1 : 0.058) * Math.exp(-((x / 0.17) ** 4));
      if (s.bust) {
        // weight rests low: a long slope above, a short turn below; cloth bridges the middle
        const mid = 1.292 - s.bust * 0.35;
        tz += s.bust * ramp(0, 0.07, z) * ramp(1.5, 1.42, y) * bump(y - mid, y > mid ? 0.088 : 0.047) * Math.min(1, bump(x - 0.07, 0.062) + 0.62 * bump(x, 0.05));
      }
    }
    if (leg > 0) {
      const k = along(y, LEG, (i) => [1, s.calf, s.knee, mix(s.knee, s.thigh, 0.7), s.thigh][i]!),
        // wide hips run on into the thigh instead of ending in a point at the belt
        wide = Math.max(k, mix(k, ((HIP + 0.0915) * s.hips[0] - HIP) / 0.0915, 0.75 * ramp(0.66, 0.84, y)));
      // the inner side stays, so knees never cross and a long skirt has no crease in the middle
      tx = mix(tx, x < HIP ? x : HIP + (x - HIP) * wide, leg);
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
