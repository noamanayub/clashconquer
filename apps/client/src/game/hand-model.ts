// Everybody's hands, and the first-person ones in full: one continuous skin meshed from a distance field, then bent into each grip.
// Hand space is that of avatar-parts: the +x arm hanging at rest, wrist at the origin, fingers toward -y,
// palm toward -x, thumb toward +z.
import { BufferGeometry, Color, Float32BufferAttribute, type MeshStandardMaterial, Quaternion, Uint16BufferAttribute, Vector3 } from "three";
import { clamp, mirrorX, mix, ramp, sm, type V3 } from "./avatar-geo";
import { SWORD_GRIP } from "./avatar-parts";
// @ts-expect-error three ships this module without types
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";

await MeshoptSimplifier.ready;

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** what a closed hand goes round: a cylinder through `at` along the sword grip */
export const GRIP_AXIS = v3(0, 1, 0).applyQuaternion(SWORD_GRIP.rotation);
export const BAR = { at: SWORD_GRIP.at, radius: 0.012 };
export const BOTTLE = { at: [-0.04, -0.062, 0.004] as V3, radius: 0.027 };

// ---- anatomy at rest: straight, spread digits, so that neighbours never fuse ----
interface Digit {
  at: V3;
  dir: Vector3;
  /** out of the back of the digit, and across it */
  back: Vector3;
  side: Vector3;
  /** distance of each joint and of the tip from the root */
  joints: V3;
  /** half width at the root and at the tip */
  width: [number, number];
}
function digit(at: V3, dir: Vector3, back: Vector3, bones: V3, width: [number, number]): Digit {
  dir.normalize();
  back.addScaledVector(dir, -back.dot(dir)).normalize();
  return { at, dir, back, side: new Vector3().crossVectors(back, dir), joints: [bones[0], bones[0] + bones[1], bones[0] + bones[1] + bones[2]], width };
}
const finger = (x: number, y: number, z: number, splay: number, bones: V3, width: [number, number]) =>
  digit([x, y, z], v3(0, -Math.cos(splay), Math.sin(splay)), v3(1, 0, 0), bones, width);
const DIGITS = [
  finger(0.0005, -0.086, 0.0276, 0.13, [0.0405, 0.0245, 0.0215], [0.0089, 0.0072]),
  finger(0.0018, -0.0895, 0.0093, 0, [0.044, 0.0275, 0.0225], [0.009, 0.0073]),
  finger(0.0006, -0.0865, -0.0089, -0.13, [0.0405, 0.026, 0.022], [0.0086, 0.0069]),
  finger(-0.0025, -0.08, -0.0258, -0.28, [0.0325, 0.0195, 0.0195], [0.0077, 0.0061]),
  digit([-0.005, -0.016, 0.017], v3(-0.26, -0.72, 0.64), v3(0.62, 0, 0.78), [0.044, 0.033, 0.0285], [0.0118, 0.0092]),
];
const THUMB = 4;

/** smooth minimum: joins two surfaces over about k metres */
const join = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

// called so often in one build that Math.hypot and Math.exp would take most of its time
const length = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
/** close to a Gaussian of radius r */
const bump = (d: number, r: number) => {
  const t = 1 - (d * d) / (4 * r * r);
  return t > 0 ? t * t * t * t : 0;
};

// where a point lies along, across and out of the digit it was last measured against
const spot = { along: 0.1, side: 0.1, back: 0.1 };
/** distance to one digit: bony and flat on the back, padded between the joints in front */
function digitField(d: Digit, x: number, y: number, z: number) {
  const px = x - d.at[0], py = y - d.at[1], pz = z - d.at[2], j1 = d.joints[0], j2 = d.joints[1], tip = d.joints[2],
    s = px * d.dir.x + py * d.dir.y + pz * d.dir.z,
    a = px * d.back.x + py * d.back.y + pz * d.back.z,
    b = px * d.side.x + py * d.side.y + pz * d.side.z,
    w = mix(d.width[0], d.width[1], clamp(s / tip)), end = tip - d.width[1], off = length(a, b, 0);
  spot.along = s;
  spot.side = b / w;
  spot.back = a / w;
  // too far for any joint, crease or web to matter
  const beyond = Math.max(off - w, s - tip, -0.045 - s);
  if (beyond > 0.018) return beyond;
  const knuckle = bump(s - j1, 0.0065), last = bump(s - j2, 0.005),
    across = w * (1 + 0.09 * knuckle + 0.05 * last + 0.07 * bump(s - (j2 + tip) / 2, 0.006) - 0.06 * bump(s - (j1 + j2) / 2, 0.007)),
    deep = a > 0
      ? w * (0.87 + 0.14 * knuckle + 0.07 * last + 0.16 * bump(s, 0.008) - 0.2 * ramp(j2 + 0.004, tip, s))
      : w * (0.95 - 0.13 * bump(s - j1, 0.0028) - 0.13 * bump(s - j2, 0.0026) + 0.07 * bump(s - (j2 + end) / 2 - 0.001, 0.006) + 0.03 * bump(s - (j1 + j2) / 2, 0.006)),
    over = (s < 0 ? Math.min(0, s + 0.03) : Math.max(0, s - end)) / (d.width[1] * 1.02),
    r = length(a / deep, b / across, over);
  // inside the palm a finger thins out where its metacarpal takes over
  return (r - 1) * (deep + across) * 0.5 + (s < 0 ? 0.01 * ramp(0, -0.042, s) : 0);
}

const ellipsoid = (x: number, y: number, z: number, rx: number, ry: number, rz: number) =>
  (length(x / rx, y / ry, z / rz) - 1) * Math.min(rx, rz);

/** from the wrist to each knuckle: where it starts across the wrist, its direction and 1 / length squared */
const METACARPALS = DIGITS.slice(0, 4).map(({ at: [ex, ey, ez] }) => {
  const x = ex - 0.001, y = ey + 0.008, w = ez * 0.45;
  return { z: ez * 0.55, x, y, w, inverse: 1 / (x * x + y * y + w * w) };
});
/** the palm without its digits: wrist, four metacarpals and the pad of the outer edge */
function palmField(x: number, y: number, z: number) {
  if (y < -0.12) return -0.1 - y;
  let d = 1;
  for (const { z: from, x: dx, y: dy, w: dz, inverse } of METACARPALS) {
    const px = x - 0.001, py = y + 0.008, pz = z - from, t = clamp((px * dx + py * dy + pz * dz) * inverse), out = px - dx * t, u = (py - dy * t) / 0.0098, v = (pz - dz * t) / 0.0098,
      // the tendon stands out along the back of each bone
      deep = out > 0 ? 0.0106 + 0.0012 * t : 0.0132 - 0.0016 * t;
    d = join(d, (length(out / deep, u, v) - 1) * 0.0108, 0.009);
  }
  // the wrist runs out into the palm, and stops inside the sleeve
  const thin = ramp(-0.05, 0.002, y), hx = mix(0.0165, 0.02, ramp(0, 0.05, y)) * mix(0.3, 1, thin), hz = mix(0.0255, 0.0285, ramp(0.004, 0.05, y)) * mix(0.6, 1, thin);
  d = join(d, Math.max((length(x / hx, z / hz, 0) - 1) * hx + 0.03 * ramp(-0.004, -0.06, y), y - 0.06), 0.016);
  d = join(d, ellipsoid(x + 0.0085, y + 0.041, z + 0.024, 0.0105, 0.036, 0.0125), 0.02);
  return join(d, ellipsoid(x + 0.007, y + 0.036, z - 0.015, 0.0125, 0.03, 0.014), 0.02);
}

function field(x: number, y: number, z: number) {
  let fingers = 1;
  if (y < -0.02) for (let i = 0; i < THUMB; i++) fingers = join(fingers, digitField(DIGITS[i], x, y, z), 0.0055);
  return join(join(palmField(x, y, z), digitField(DIGITS[THUMB], x, y, z), 0.016), fingers, 0.009);
}

// ---- skinning the field: surface nets over a grid that is only fine near the surface ----
/** grid step on the visible part of the hand */
const CELL = 0.003;
/** the field is sampled once per block, and at every line only near the surface */
const BLOCK = 3;
/** grid lines with a step that may change along the axis; the count is a whole number of blocks */
function lines(from: number, to: number, step: (at: number) => number) {
  const out = [from];
  while (out[out.length - 1] < to || (out.length - 1) % BLOCK) out.push(out[out.length - 1] + step(out[out.length - 1]));
  return Float32Array.from(out);
}

function skin() {
  const X = lines(-0.046, 0.023, () => CELL), Z = lines(-0.062, 0.099, () => CELL),
    // hidden in the sleeve above the wrist
    Y = lines(-0.192, 0.064, (y) => (y > 0.02 ? CELL * 3 : CELL)),
    nx = X.length, ny = Y.length, nz = Z.length, sx = 1, sy = nx, sz = nx * ny, values = new Float32Array(nx * ny * nz).fill(NaN);
  for (let k = 0; k < nz - 1; k += BLOCK) for (let j = 0; j < ny - 1; j += BLOCK) for (let i = 0; i < nx - 1; i += BLOCK) {
    const far = field((X[i] + X[i + BLOCK]) / 2, (Y[j] + Y[j + BLOCK]) / 2, (Z[k] + Z[k + BLOCK]) / 2),
      near = Math.abs(far) < length(X[i + BLOCK] - X[i], Y[j + BLOCK] - Y[j], Z[k + BLOCK] - Z[k]) * 0.53;
    for (let c = k; c <= k + BLOCK; c++) for (let b = j; b <= j + BLOCK; b++) for (let a = i; a <= i + BLOCK; a++) {
      const at = a + b * sy + c * sz;
      if (near && !(Math.abs(values[at]) < 1)) values[at] = field(X[a], Y[b], Z[c]);
      else if (Number.isNaN(values[at])) values[at] = Math.sign(far) * 2;
    }
  }
  const cells = new Int32Array(values.length).fill(-1), positions: number[] = [], index: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const at = i + j * sy + k * sz;
    if (Math.abs(values[at]) > (Y[j + 1] - Y[j]) * 2) continue;
    let x = 0, y = 0, z = 0, crossings = 0;
    for (let axis = 0; axis < 3; axis++) for (let edge = 0; edge < 4; edge++) {
      const u = edge & 1, v = edge >> 1, a = axis === 0 ? 0 : u, b = axis === 1 ? 0 : axis === 0 ? u : v, c = axis === 2 ? 0 : v,
        from = at + a * sx + b * sy + c * sz, p = values[from], q = values[from + (axis === 0 ? sx : axis === 1 ? sy : sz)];
      if (p < 0 === q < 0) continue;
      const t = p / (p - q);
      crossings++;
      x += mix(X[i], X[i + 1], axis === 0 ? t : a);
      y += mix(Y[j], Y[j + 1], axis === 1 ? t : b);
      z += mix(Z[k], Z[k + 1], axis === 2 ? t : c);
    }
    if (!crossings) continue;
    x /= crossings; y /= crossings; z /= crossings;
    // slide onto the true surface along the cell's own gradient
    let gx = 0, gy = 0, gz = 0;
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = (c >> 1) & 1, d = c >> 2, value = values[at + a * sx + b * sy + d * sz] / 4;
      gx += a ? value : -value; gy += b ? value : -value; gz += d ? value : -value;
    }
    gx /= X[i + 1] - X[i]; gy /= Y[j + 1] - Y[j]; gz /= Z[k + 1] - Z[k];
    const move = clamp(field(x, y, z) / Math.max(gx * gx + gy * gy + gz * gz, 0.3), -CELL / 2, CELL / 2);
    x -= gx * move; y -= gy * move; z -= gz * move;
    cells[at] = positions.length / 3;
    positions.push(x, y, z);
  }
  const gap = (a: number, b: number) => length(positions[a * 3] - positions[b * 3], positions[a * 3 + 1] - positions[b * 3 + 1], positions[a * 3 + 2] - positions[b * 3 + 2]);
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const at = i + j * sy + k * sz, inside = values[at] < 0;
    if (cells[at] < 0) continue;
    for (let axis = 0; axis < 3; axis++) {
      const along = axis === 0 ? sx : axis === 1 ? sy : sz, u = axis === 0 ? sy : axis === 1 ? sz : sx, v = axis === 0 ? sz : axis === 1 ? sx : sy;
      if (inside === values[at + along] < 0) continue;
      const a = cells[at - u - v], b = cells[at - v], c = cells[at], d = cells[at - u], quad = inside ? [a, b, c, d] : [a, d, c, b];
      if (gap(quad[0], quad[2]) < gap(quad[1], quad[3])) index.push(quad[0], quad[1], quad[2], quad[0], quad[2], quad[3]);
      else index.push(quad[0], quad[1], quad[3], quad[1], quad[2], quad[3]);
    }
  }
  return { positions: Float32Array.from(positions), index: new Uint16BufferAttribute(index, 1) };
}

// ---- poses ----
/** knuckle, middle and end joint, then how far the finger rolls and leans toward the thumb */
type FingerBend = [number, number, number, number, number];
interface Pose {
  fingers: FingerBend[];
  /** direction of the thumb's root bone, its twist, and the bend of its two joints */
  thumb: [V3, number, number, number];
  /** how far the flesh inside the bent fingers swells, as a share of its depth */
  swell?: number;
  /** what is held: the skin is pressed flat against it */
  held?: { at: V3; radius: number };
}
// the grips were fitted numerically: every pad touches what is held, the thumb closes over the fingers
const POSES: Pose[] = [
  // relaxed
  {
    fingers: [[0.3, 0.38, 0.2, 0.03, 0.05], [0.38, 0.46, 0.25, 0, 0.005], [0.46, 0.52, 0.28, 0, -0.04], [0.54, 0.52, 0.3, 0, -0.1]],
    thumb: [[-0.36, -0.8, 0.47], 0.15, 0.2, 0.22],
  },
  // fist
  {
    fingers: [[1.45, 2.1, 0.5, 0.16, 0], [1.45, 2.1, 0.5, 0.02, 0], [1.45, 2.1, 0.5, -0.08, 0], [1.45, 2.05, 0.5, -0.16, 0]],
    thumb: [[-0.76, -0.74, 0.18], 1.15, 0.26, 0.7],
    swell: 1.5,
  },
  // round a bar
  {
    fingers: [[0.98, 1.95, 0.73, -0.12, 0], [1.62, 1.85, 0.58, -0.2, 0], [1.62, 1.74, 0.39, -0.24, 0], [1.62, 1.59, 0.17, -0.28, 0]],
    thumb: [[-0.78, -0.76, 0.27], 1.15, 0.34, 0.64],
    swell: 0.5,
    held: BAR,
  },
  // round a bottle
  {
    fingers: [[0.8, 0.92, 0.58, -0.05, 0], [1.22, 0.84, 0.64, -0.12, 0], [1.4, 0.64, 0.58, -0.16, 0], [1.45, 0.5, 0.26, -0.2, 0]],
    thumb: [[-0.91, -0.44, 0.41], 0.94, 0.26, 0.91],
    held: BOTTLE,
  },
  // a cork between thumb and two fingers, taken from above
  {
    fingers: [[0.92, 0.4, 0.22, 0.11, 0.04], [0.82, 0.77, 0.19, -0.15, 0], [1.02, 0.95, 0.4, -0.12, 0], [1.12, 1, 0.45, -0.14, 0]],
    thumb: [[-0.752, -0.64, 0.158], 1.36, 0.13, -0.12],
  },
];
export const RELAXED = 0, FIST = 1, BAR_GRIP = 2, BOTTLE_GRIP = 3, PINCH = 4;
/** the middle of the cork in a pinching hand, whose axis runs along x with its top toward the palm */
export const CORK_AT: V3 = [-0.067, -0.0973, 0.0215];

const turn = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
/** half the length over which each joint bends */
const SOFT: V3 = [0.012, 0.0075, 0.0065], STEP = 0.001, LEAD = 0.024;

/** the bent centre line of a digit, one frame per millimetre: position and turn from rest */
function bend(d: Digit, turns: Quaternion[]) {
  const count = Math.ceil((d.joints[2] + LEAD) / STEP) + 6, frames = new Float32Array(count * 7), q = new Quaternion(), step = new Vector3(),
    p = v3(...d.at).addScaledVector(d.dir, -LEAD);
  for (let i = 0; i < count; i++) {
    const s = i * STEP - LEAD;
    q.identity();
    turns.forEach((next, j) => {
      const at = j ? d.joints[j - 1] : 0;
      if (s > at - SOFT[j]) q.slerp(next, sm((s - at + SOFT[j]) / (2 * SOFT[j])));
    });
    p.toArray(frames, i * 7);
    q.toArray(frames, i * 7 + 3);
    p.addScaledVector(step.copy(d.dir).applyQuaternion(q), STEP);
  }
  return frames;
}

function chains({ fingers, thumb: [aim, twist, middle, end] }: Pose) {
  const out = fingers.map(([knuckle, second, last, roll, lean], i) => {
    const d = DIGITS[i], splay = Math.atan2(d.dir.z, -d.dir.y),
      first = turn(v3(0, 0, 1), -knuckle).multiply(turn(v3(1, 0, 0), splay - lean)).multiply(turn(d.dir, roll)),
      mid = first.clone().multiply(turn(d.side, second));
    return bend(d, [first, mid, mid.clone().multiply(turn(d.side, last))]);
  });
  const d = DIGITS[THUMB],
    first = new Quaternion().setFromUnitVectors(d.dir, v3(...aim).normalize()).multiply(turn(d.dir, twist)),
    mid = first.clone().multiply(turn(d.side, middle));
  out.push(bend(d, [first, mid, mid.clone().multiply(turn(d.side, end))]));
  return out;
}

/** which digit carries each vertex, and where on that digit it lies */
function measure(positions: Float32Array) {
  const count = positions.length / 3, weights = new Float32Array(count * 5), along = new Float32Array(count * 5), place = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    let near = Infinity, sum = 0, rest = 0, loose = 0;
    for (let k = 0; k < 5; k++) {
      const d = Math.max(0, digitField(DIGITS[k], x, y, z)), { joints } = DIGITS[k], { along: s, side, back } = spot;
      along[i * 5 + k] = s;
      if (k < THUMB) {
        // above the knuckles a finger is only as near as its metacarpal
        const w = Math.exp(-mix(Math.abs(side) * 0.009, d, ramp(0, 0.014, s)) / 0.0012) + 1e-9;
        weights[i * 5 + k] = w;
        sum += w;
        rest = Math.max(rest, Math.exp(-d / 0.005));
      } else loose = Math.exp(-d / 0.005);
      // the ball of the thumb is drawn as palm
      if (d > near || (k === THUMB && s < joints[0] * 0.75)) continue;
      near = d;
      const from = s < joints[0] ? 0 : s < joints[1] ? 1 : 2;
      place.set([from + (s - (from ? joints[from - 1] : 0)) / (joints[from] - (from ? joints[from - 1] : 0)), side, back], i * 3);
    }
    const share = loose / (loose + Math.max(rest, Math.exp(-Math.max(0, palmField(x, y, z)) / 0.005)));
    for (let k = 0; k < THUMB; k++) weights[i * 5 + k] *= (1 - share) / sum;
    weights[i * 5 + THUMB] = share;
  }
  return { weights, along, place };
}

function posed(positions: Float32Array, { weights, along }: ReturnType<typeof measure>, frames: Float32Array[], { held, swell = 0 }: Pose) {
  const out = new Float32Array(positions.length), q = new Quaternion(), p = new Vector3(), sum = new Vector3(), to = new Vector3();
  for (let i = 0; i < positions.length / 3; i++) {
    sum.set(0, 0, 0);
    for (let k = 0; k < 5; k++) {
      const w = weights[i * 5 + k], d = DIGITS[k], f = frames[k], s = along[i * 5 + k];
      if (w < 0.002) continue;
      p.fromArray(positions, i * 3);
      if (s > -LEAD) {
        const at = Math.min((s + LEAD) / STEP, f.length / 7 - 1.001), j = Math.floor(at) * 7, t = at % 1, u = 1 - t;
        p.set(p.x - d.at[0] - d.dir.x * s, p.y - d.at[1] - d.dir.y * s, p.z - d.at[2] - d.dir.z * s);
        const inside = p.dot(d.back);
        if (inside < 0 && k < THUMB) p.addScaledVector(d.back, inside * swell * ramp(0, 0.014, s) * ramp(d.joints[2] - 0.006, d.joints[1] - 0.004, s) * (1 - 0.8 * bump(s - d.joints[0], 0.011)));
        q.set(f[j + 3] * u + f[j + 10] * t, f[j + 4] * u + f[j + 11] * t, f[j + 5] * u + f[j + 12] * t, f[j + 6] * u + f[j + 13] * t).normalize();
        p.applyQuaternion(q);
        p.x += f[j] * u + f[j + 7] * t; p.y += f[j + 1] * u + f[j + 8] * t; p.z += f[j + 2] * u + f[j + 9] * t;
      }
      sum.addScaledVector(p, w);
    }
    if (held) {
      to.set(sum.x - held.at[0], sum.y - held.at[1], sum.z - held.at[2]);
      to.addScaledVector(GRIP_AXIS, -to.dot(GRIP_AXIS));
      // a hair under the surface, so skin and handle never flicker through each other
      const r = to.length(), pressed = held.radius - 0.0006;
      if (r < pressed) sum.addScaledVector(to, pressed / Math.max(r, 1e-4) - 1);
    }
    sum.toArray(out, i * 3);
  }
  return out;
}

/** how open the skin is in one pose: 0 in a closed fold, 1 in the open. The hand is a cloud of balls here. */
function openness(positions: Float32Array, normals: ArrayLike<number>, frames: Float32Array[], held: Pose["held"]) {
  const balls: number[] = [];
  frames.forEach((f, k) => {
    const d = DIGITS[k];
    for (let s = 0; s < d.joints[2] - 0.003; s += 0.009) {
      const j = Math.round((s + LEAD) / STEP) * 7;
      balls.push(f[j], f[j + 1], f[j + 2], mix(d.width[0], d.width[1], s / d.joints[2]) * 0.93);
    }
  });
  for (let i = 0; i < 4; i++) for (let t = 0.2; t < 1; t += 0.2) balls.push(0, mix(-0.01, DIGITS[i].at[1], t), DIGITS[i].at[2] * mix(0.55, 1, t), 0.0115);
  const out = new Float32Array(positions.length / 3), near = 0.004, far = 0.011, [ax, ay, az] = GRIP_AXIS.toArray();
  for (let i = 0; i < out.length; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2], nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
    let gapNear = near, gapFar = far;
    for (let b = 0; b < balls.length; b += 4) {
      const dx = x - balls[b], dy = y - balls[b + 1], dz = z - balls[b + 2], r = balls[b + 3], sq = dx * dx + dy * dy + dz * dz;
      if (sq > (r + 2 * far) ** 2) continue;
      const out = 2 * (dx * nx + dy * ny + dz * nz);
      gapNear = Math.min(gapNear, Math.sqrt(Math.max(0, sq + near * out + near * near)) - r);
      gapFar = Math.min(gapFar, Math.sqrt(Math.max(0, sq + far * out + far * far)) - r);
    }
    if (held) {
      const dx = x + nx * near - held.at[0], dy = y + ny * near - held.at[1], dz = z + nz * near - held.at[2], t = dx * ax + dy * ay + dz * az;
      gapNear = Math.min(gapNear, length(dx - ax * t, dy - ay * t, dz - az * t) - held.radius);
    }
    out[i] = 1 - (clamp(1 - gapNear / near) + clamp(1 - gapFar / far)) / 2;
  }
  return out;
}

const waves = (x: number, y: number, z: number) => Math.sin(x * 310 + z * 170) * Math.sin(y * 230 + x * 120) * Math.sin(z * 260 - y * 90);

let HANDS: [BufferGeometry, BufferGeometry] | undefined;
/** [-x hand, +x hand], relaxed; the morph targets are the fist, the bar grip, the bottle grip and the pinch */
export function firstPersonHands(): [BufferGeometry, BufferGeometry] {
  if (HANDS) return HANDS;
  const { positions, index } = skin(), rest = measure(positions), count = positions.length / 3,
    colors = new Float32Array(count * 3), uv = new Float32Array(count * 2), open = new Float32Array(count * 4);
  const poses = POSES.map((pose, k) => {
    const frames = chains(pose), position = new Float32BufferAttribute(posed(positions, rest, frames, pose), 3),
      shape = new BufferGeometry().setAttribute("position", position).setIndex(index);
    shape.computeVertexNormals();
    const normal = shape.getAttribute("normal");
    // a pinch is as open as a relaxed hand, and shares its place
    if (k < PINCH) openness(position.array as Float32Array, normal.array, frames, pose.held).forEach((value, i) => { open[i * 4 + k] = value; });
    return { position, normal };
  });
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2], q = rest.place[i * 3], back = rest.place[i * 3 + 2],
      thumb = rest.weights[i * 5 + THUMB] > 0.5,
      palm = ramp(0.1, -0.7, back), dorsal = ramp(0, 0.6, back),
      joint = Math.max(thumb ? 0 : bump(q, 0.2), bump(q - 1, 0.17), bump(q - 2, 0.2)), end = ramp(2.2, 2.9, q),
      red = clamp(0.6 * palm + 0.8 * joint * dorsal + 0.9 * end + 0.3 * waves(x, y, z)),
      shade = (1 + 0.035 * waves(z, x, y)) * mix(1, 0.6, ramp(0.018, 0.034, y));
    colors.set([shade * (1 + 0.02 * red), shade * (1 - 0.24 * red), shade * (1 - 0.25 * red)], i * 3);
    // folded, not wrapped: pores never show a seam
    uv.set([(Math.abs(((z / 0.0186 + 100) % 1) - 0.5) * 0.0186 - Math.abs(x)) * 40, y * 40], i * 2);
  }
  const hand = new BufferGeometry().setAttribute("position", poses[RELAXED].position).setAttribute("normal", poses[RELAXED].normal).setIndex(index);
  hand.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  hand.setAttribute("color", new Float32BufferAttribute(colors, 3));
  hand.setAttribute("place", new Float32BufferAttribute(rest.place, 3));
  hand.setAttribute("open", new Float32BufferAttribute(open, 4));
  hand.morphAttributes.position = poses.slice(1).map((pose) => pose.position);
  hand.morphAttributes.normal = poses.slice(1).map((pose) => pose.normal as Float32BufferAttribute);
  return (HANDS = [mirrorX(hand), hand]);
}

const WORN = new Map<string, [BufferGeometry, BufferGeometry]>();
/** the same hands for people seen from outside, [-x, +x], relaxed; morph target 0 closes them, round whatever they hold. `far` for villagers; a `woman`'s are smaller from the wrist on. */
export function bodyHands(far: boolean, woman = false): [BufferGeometry, BufferGeometry] {
  const key = `${far}|${woman}`, known = WORN.get(key);
  if (known) return known;
  const full = firstPersonHands()[1], bar = BAR_GRIP - 1, positions = full.getAttribute("position"), count = positions.count, open = full.getAttribute("open"),
    closed = full.morphAttributes.position![bar]!, normals = [full.getAttribute("normal"), full.morphAttributes.normal![bar]!], place = full.getAttribute("place"),
    detail = new Float32Array(count * 10), shade = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    // it must look right open and closed, and keep its nails
    normals.forEach((n, k) => detail.set([n.getX(i), n.getY(i), n.getZ(i)], i * 10 + k * 3));
    detail.set([closed.getX(i) * 40, closed.getY(i) * 40, closed.getZ(i) * 40, place.getX(i)], i * 10 + 6);
    shade.set([open.getX(i), open.getComponent(i, BAR_GRIP), 1, 1], i * 4);
  }
  const [index] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(full.index!.array), positions.array, 3, detail, 10, [0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 0.12, 0.12, 0.12, 0.03], null, (far ? 700 : 2200) * 3, 1) as [Uint32Array],
    hand = new BufferGeometry();
  // only the points that are left
  const at = new Map<number, number>(), kept: number[] = [];
  const order = Array.from(index, (v) => { let n = at.get(v); if (n === undefined) { at.set(v, (n = kept.length)); kept.push(v); } return n; }),
    pick = (from: ArrayLike<number>, size: number) => new Float32BufferAttribute(kept.flatMap((v) => Array.from({ length: size }, (_, k) => from[v * size + k]!)), size);
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2], ["color", 3], ["place", 3]] as const) hand.setAttribute(name, pick(full.getAttribute(name).array, size));
  hand.setAttribute("open", pick(shade, 4));
  hand.setIndex(order);
  hand.morphAttributes.position = [pick(closed.array, 3)];
  hand.morphAttributes.normal = [pick(normals[1]!.array, 3)];
  const rest = hand.getAttribute("position"), bent = hand.morphAttributes.position[0]!, colour = hand.getAttribute("color");
  for (let i = 0; i < kept.length; i++) {
    const y = rest.getY(i), k = woman ? 1 - 0.09 * ramp(0.005, -0.035, y) : 1, lit = 1 / mix(1, 0.6, ramp(0.018, 0.034, y));
    rest.setXYZ(i, rest.getX(i) * k, y * k, rest.getZ(i) * k);
    // closed, it shrinks toward the bar it holds
    bent.setXYZ(i, mix(BAR.at[0], bent.getX(i), k), mix(BAR.at[1], bent.getY(i), k), mix(BAR.at[2], bent.getZ(i), k));
    // no sleeve lies over a bare forearm
    colour.setXYZ(i, colour.getX(i) * lit, colour.getY(i) * lit, colour.getZ(i) * lit);
  }
  const pair: [BufferGeometry, BufferGeometry] = [mirrorX(hand), hand];
  for (const g of pair) g.userData.final = true;
  WORN.set(key, pair);
  return pair;
}

// ---- the skin itself: what is finer than the mesh is drawn from each point's place on its digit ----
const VERTEX = `
attribute vec3 place;
attribute vec4 open;
varying vec3 vPlace;
varying vec3 vRest;
varying float vOpen;
varying float vClosed;`;
const DETAIL = `
varying vec3 vPlace;
varying vec3 vRest;
varying float vOpen;
varying float vClosed;
float line(float at, float width) { at /= width; return exp(-at * at); }
/** x: height in metres, y: crease (below 0: vein), z: nail, w: pale rim and moon of the nail */
vec4 handDetail() {
  float q = vPlace.x, across = vPlace.y, back = vPlace.z;
  float dorsal = smoothstep(0.1, 0.5, back), palmar = smoothstep(-0.05, -0.45, back);
  // folds over the joints, pulled smooth as the finger closes
  float folds = 0.0, seen = smoothstep(1.3, 0.5, fwidth(q) * 26.0);
  for (int j = 1; j < 3; j++) {
    float mm = (q - float(j)) * 26.0, arch = across * across * 1.6;
    folds += seen * (line(mm + 2.7 + arch, 0.42) * 0.7 + line(mm + 1.0 + arch * 0.4, 0.5) + line(mm - 0.9 - arch * 0.4, 0.45) * 0.9 + line(mm - 2.8 - arch, 0.4) * 0.6);
  }
  folds *= dorsal * (1.0 - 0.45 * vClosed) * smoothstep(0.95, 0.55, abs(across));
  // one clear crease inside each joint and one at the root of the finger
  float creases = (line((q - 1.0) * 26.0, 0.6) + line((q - 2.0) * 26.0, 0.6) + line((q - 0.52) * 38.0, 0.6) * 0.8) * palmar * seen;
  // the lines of the palm
  vec2 p = vRest.zy * 1000.0;
  float hollow = palmar * smoothstep(0.35, 0.15, q) * seen;
  float heart = line(p.y + 67.0 + 0.045 * pow(max(p.x + 36.0, 0.0), 1.5), 0.9) * smoothstep(14.0, 4.0, p.x);
  float head = line(p.y + 51.0 + 0.0045 * (p.x + 16.0) * (p.x + 16.0), 0.9) * smoothstep(-26.0, -10.0, p.x);
  float life = line(length(p - vec2(38.0, -27.0)) - 32.0, 0.9) * smoothstep(-6.0, -20.0, p.y);
  creases += (heart + head + life) * 0.7 * hollow;
  // the nail: a plate set into the skin
  vec2 n = vec2(across / 0.8, (q - 2.6) / 0.31);
  float edge = pow(abs(n.x), 3.0) + pow(abs(n.y), n.y < 0.0 ? 2.6 : 3.4);
  float soft = max(fwidth(edge), 0.1), nail = (1.0 - smoothstep(1.0 - soft, 1.0 + soft, edge)) * step(0.0, back);
  float groove = line(edge - 1.16, 0.26) * step(0.0, back) * smoothstep(1.0, 0.25, fwidth(edge));
  float pale = nail * max(smoothstep(0.66, 0.78, n.y), smoothstep(0.32, 0.2, length(vec2(n.x * 0.62, n.y + 0.92))) * 0.4);
  // veins cross the back of the hand
  float wander = 3.0 * sin(p.y * 0.09) + 1.5 * sin(p.y * 0.21 + 1.0), vein = line(p.x - 13.0 - wander + 0.18 * p.y, 2.0) + line(p.x + 14.0 + wander * 0.8 - 0.12 * p.y, 1.8) + line(p.x + 0.5 * p.y + 24.0 - wander, 1.7) * 0.7;
  vein *= dorsal * smoothstep(0.0, -0.3, q) * smoothstep(-6.0, -20.0, p.y);
  float height = -0.00026 * folds - 0.0004 * creases - 0.0003 * groove + 0.0001 * nail + 0.00026 * vein;
  return vec4(height, clamp(folds * 0.4 + creases * 0.7 + groove * 0.5, 0.0, 1.0) - 0.22 * min(vein, 1.0), nail, pale);
}`;

const skins = new WeakMap<MeshStandardMaterial, Map<string, MeshStandardMaterial>>();
/** the avatar's skin with nails, folds, optional dorsal arm/hand hair, and the shading of each grip */
export function handSkin(base: MeshStandardMaterial, bodyHairHex?: string) {
  const variant = bodyHairHex ?? "";
  let byVariant = skins.get(base);
  if (!byVariant) skins.set(base, (byVariant = new Map()));
  const known = byVariant.get(variant);
  if (known) return known;
  const material = base.clone();
  material.normalScale.setScalar(0.3);
  material.color = base.color; // the story lights both together
  const hairTint = bodyHairHex ? new Color(bodyHairHex).multiplyScalar(0.78) : null;
  material.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    if (hairTint) {
      shader.uniforms.uHandHairColor = { value: hairTint };
    }
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>${VERTEX}`).replace("#include <morphtarget_vertex>", `#include <morphtarget_vertex>
      vPlace = place;
      vRest = position;
      vOpen = open.x;
      vClosed = 0.0;
      #ifdef USE_MORPHTARGETS
        #if MORPHTARGETS_COUNT > 2
          vec3 closing = vec3(morphTargetInfluences[0], morphTargetInfluences[1], morphTargetInfluences[2]);
        #else
          vec3 closing = vec3(morphTargetInfluences[0], 0.0, 0.0);
        #endif
        vClosed = clamp(closing.x + closing.y + closing.z, 0.0, 1.0);
        vOpen = dot(open, vec4(1.0 - vClosed, closing));
      #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${hairTint ? "\nuniform vec3 uHandHairColor;" : ""}${DETAIL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec4 detail = handDetail();
        diffuseColor.rgb *= detail.y > 0.0 ? mix(vec3(1.0), vec3(0.62, 0.44, 0.4), detail.y) : 1.0 + detail.y * vec3(0.55, 0.2, 0.1);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.05, 1.0, 1.0) + 0.03, detail.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.4))) * vec3(1.12, 1.02, 0.94) + 0.12, detail.w * 0.6);
        ${hairTint ? `// Subtle dorsal wrist and back-of-hand fine hair (strictly excluded from palms, inner fingers, and nails)
        float dhZone = smoothstep(0.15, 0.55, vPlace.z) * smoothstep(0.35, -0.35, vPlace.x) * (1.0 - detail.z);
        if (dhZone > 0.01) {
          float dhAng = vRest.z * 260.0 + sin(vRest.y * 55.0) * 1.4;
          float dhRow = vRest.y * 110.0 + sin(vRest.z * 90.0) * 0.6;
          float dhStrand = pow(max(0.0, sin(dhAng) * sin(dhRow)), 6.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, uHandHairColor, dhZone * dhStrand * 0.24);
        }` : ""}
        // light that does reach into a fold has been through skin, so it is red
        diffuseColor.rgb *= mix(vec3(0.42, 0.2, 0.16), vec3(1.0), smoothstep(-0.05, 1.0, vOpen));`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.3, detail.z);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        {
          normal = normalize(mix(normal, nonPerturbedNormal, detail.z));
          vec3 across = dFdx(-vViewPosition), up = dFdy(-vViewPosition), a = cross(up, normal), b = cross(normal, across);
          float facing = dot(across, a);
          normal = normalize(abs(facing) * normal - sign(facing) * (dFdx(detail.x) * a + dFdy(detail.x) * b));
        }`);
  };
  material.customProgramCacheKey = () => `${base.customProgramCacheKey()}-hand${hairTint ? "-dh" : ""}`;
  byVariant.set(variant, material);
  return material;
}
