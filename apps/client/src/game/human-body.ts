// The body under the clothes: an adult man or woman in linen undergarments, skinned to the avatar's bones.
// It is a sculpture made of a distance field (rounded profiles with muscles and bones blended in), modelled with
// the arms lifted a little so the armpits are open, turned into triangles once, then brought down to the rest pose.
// Everybody is this one man or woman passed through the warp of body-shape.ts.
import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, Uint16BufferAttribute } from "three";
// @ts-expect-error three ships this module without types
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";
import { bump, clamp, mix, ramp, sm, type RGB } from "./avatar-geo";
import { nrm, tex } from "./avatar-textures";
import { BODY_TYPES, bodyShape, fitted, type BodyShape } from "./body-shape";

await MeshoptSimplifier.ready;

/** neck, torso, arms and shins are skin; shorts and the woman's undershirt are linen */
export type HumanPart = "neck" | "torso" | "arms" | "shins" | "shorts" | "top";
export type HumanBody = Partial<Record<HumanPart, BufferGeometry>>;

// ---- profiles: [height, outer, inner, front, back, sideways centre, depth centre] ----
type Slice = [y: number, out: number, inn: number, front: number, back: number, cx?: number, cz?: number];
interface Column { y0: number; y1: number; rows: Float32Array }
const STEP = 0.004;
/** Math.hypot is many times slower */
const len = (a: number, b: number, c: number) => Math.sqrt(a * a + b * b + c * c);
/** the slices as a table of smooth curves through them */
function column(slices: Slice[]): Column {
  const y0 = slices[0]![0], y1 = slices[slices.length - 1]![0], n = Math.ceil((y1 - y0) / STEP) + 1, rows = new Float32Array(n * 6);
  for (let k = 0, i = 0; k < n; k++) {
    const y = Math.min(y1, y0 + k * STEP);
    while (i < slices.length - 2 && slices[i + 1]![0] < y) i++;
    const a = slices[i]!, b = slices[i + 1]!, p = slices[Math.max(0, i - 1)]!, q = slices[Math.min(slices.length - 1, i + 2)]!, w = b[0] - a[0], t = (y - a[0]) / w;
    for (let c = 1; c < 7; c++) {
      const v = (s: Slice) => s[c] ?? 0, ma = a === p ? v(b) - v(a) : ((v(b) - v(p)) / (b[0] - p[0])) * w, mb = b === q ? v(b) - v(a) : ((v(q) - v(a)) / (q[0] - a[0])) * w, t2 = t * t, t3 = t2 * t;
      rows[k * 6 + c - 1] = (2 * t3 - 3 * t2 + 1) * v(a) + (t3 - 2 * t2 + t) * ma + (3 * t2 - 2 * t3) * v(b) + (t3 - t2) * mb;
    }
  }
  return { y0, y1, rows };
}
function inColumn(c: Column, x: number, y: number, z: number) {
  const r = c.rows, at = clamp((y - c.y0) / STEP, 0, r.length / 6 - 1.001), i = Math.floor(at) * 6, t = at - Math.floor(at), s = 1 - t, dx = x - r[i + 4]! * s - r[i + 10]! * t, dz = z - r[i + 5]! * s - r[i + 11]! * t,
    p = dx > 0 ? i : i + 1, q = dz > 0 ? i + 2 : i + 3, rx = r[p]! * s + r[p + 6]! * t, rz = r[q]! * s + r[q + 6]! * t, a = dx / rx, b = dz / rz, k0 = Math.sqrt(a * a + b * b), d = k0 < 0.05 ? -Math.min(rx, rz) : (k0 * (k0 - 1)) / len(a / rx, b / rz, 0), end = Math.max(c.y0 - y, y - c.y1);
  return end > 0 ? Math.max(d, end) : d;
}
const TORSO = (f: boolean) => column([
    [0.84, 0.13, 0.13, 0.07, 0.075], [0.9, 0.163, 0.163, 0.098, 0.106], [0.95, 0.17, 0.17, 0.103, 0.108], [1, 0.163, 0.163, 0.103, 0.096], [1.06, 0.152, 0.152, 0.101, 0.086], [1.12, 0.148, 0.148, 0.102, 0.084], [1.2, 0.153, 0.153, 0.108, 0.092],
    [1.28, 0.16, 0.16, 0.112, 0.102], [1.34, 0.16, 0.16, f ? 0.1 : 0.106, 0.105], [1.4, 0.15, 0.15, 0.088, 0.098], [1.44, 0.124, 0.124, 0.07, 0.084], [1.465, 0.09, 0.09, 0.057, 0.072], [1.49, 0.062, 0.062, 0.048, 0.062], [1.53, 0.04, 0.04, 0.035, 0.05],
  ]),
  // the hanging arm: x is measured from the shoulder joint, outward
  ARM = column([
    [0.872, 0.0156, 0.0156, 0.0236, 0.0236], [0.888, 0.018, 0.018, 0.0267, 0.0267], [0.9, 0.0194, 0.0194, 0.028, 0.028], [0.92, 0.021, 0.021, 0.0291, 0.0287], [0.95, 0.025, 0.025, 0.0317, 0.0299], [1, 0.033, 0.0335, 0.0375, 0.0345], [1.05, 0.0395, 0.0395, 0.0415, 0.039], [1.09, 0.0395, 0.0395, 0.041, 0.04], [1.13, 0.0365, 0.037, 0.0385, 0.041],
    [1.17, 0.0378, 0.0385, 0.042, 0.042], [1.23, 0.042, 0.0425, 0.0475, 0.0465], [1.29, 0.046, 0.045, 0.051, 0.05], [1.35, 0.047, 0.046, 0.05, 0.05], [1.385, 0.041, 0.043, 0.045, 0.045], [1.415, 0.027, 0.032, 0.032, 0.032], [1.435, 0.01, 0.014, 0.012, 0.012],
  ]),
  LEG = column([
    [0.045, 0.029, 0.029, 0.034, 0.036, 0.088], [0.09, 0.0285, 0.0285, 0.033, 0.036, 0.088], [0.13, 0.03, 0.03, 0.0335, 0.036, 0.088], [0.19, 0.0365, 0.0355, 0.0375, 0.043, 0.088], [0.25, 0.045, 0.043, 0.043, 0.056, 0.088], [0.32, 0.052, 0.05, 0.047, 0.065, 0.088], [0.37, 0.053, 0.051, 0.048, 0.066, 0.088],
    [0.43, 0.051, 0.05, 0.049, 0.057, 0.088], [0.48, 0.053, 0.053, 0.054, 0.053, 0.088], [0.53, 0.056, 0.056, 0.06, 0.059, 0.088], [0.6, 0.064, 0.063, 0.071, 0.067, 0.088], [0.7, 0.075, 0.073, 0.082, 0.077, 0.088], [0.8, 0.083, 0.08, 0.087, 0.086, 0.088], [0.88, 0.085, 0.084, 0.088, 0.092, 0.088], [0.95, 0.082, 0.08, 0.085, 0.094, 0.088],
  ]),
  SHORTS = column([[0.505, 0.088, 0.07, 0.09, 0.088, 0.09], [0.6, 0.09, 0.073, 0.094, 0.092, 0.09], [0.72, 0.093, 0.079, 0.098, 0.097, 0.089], [0.8, 0.093, 0.086, 0.099, 0.102, 0.088], [0.85, 0.0915, 0.0915, 0.099, 0.103, 0.088], [0.9, 0.088, 0.088, 0.096, 0.103, 0.087], [0.95, 0.083, 0.083, 0.09, 0.1, 0.086]]);
const TORSOS = [TORSO(false), TORSO(true)] as const;
// The neck of the head mesh (head-mesh.ts), measured: millimetres from an axis at z = -0.0135, every 15 degrees from the
// front to the back, every 12 mm of height from 1.47 up. Under the jaw it goes on inside the head.
const NECK_ROWS = [
  [[62, 63, 64, 66, 72, 84, 90, 90, 84, 78, 66, 60, 57], [61, 62, 64, 66, 72, 84, 90, 90, 84, 78, 66, 58, 55], [61, 62, 64, 64, 68, 76, 84, 88, 84, 76, 62, 53, 50], [60, 60, 61, 60, 62, 67, 76, 82, 82, 71, 57, 49, 47], [59, 58, 59, 58, 57, 58, 65, 74, 75, 64, 53, 47, 44], [57, 56, 55, 55, 54, 54, 57, 62, 64, 58, 50, 46, 44], [55, 54, 51, 50, 51, 51, 52, 55, 59, 56, 52, 48, 45], [52, 51, 49, 48, 48, 49, 50, 53, 57, 57, 53, 49, 46], [46, 46, 46, 46, 47, 48, 50, 51, 56, 57, 53, 49, 47], [40, 40, 41, 43, 45, 48, 50, 52, 54, 55, 51, 47, 45], [32, 33, 36, 39, 43, 47, 50, 52, 54, 54, 51, 48, 46], [26, 27, 30, 35, 40, 45, 50, 53, 55, 55, 52, 49, 48], [20, 21, 25, 30, 37, 43, 49, 53, 56, 56, 54, 51, 50], [16, 17, 21, 27, 34, 41, 47, 52, 55, 56, 55, 53, 53]],
  [[57, 58, 60, 62, 68, 80, 88, 88, 86, 84, 74, 64, 61], [56, 57, 60, 61, 66, 76, 86, 88, 86, 82, 70, 61, 58], [55, 56, 58, 58, 60, 66, 78, 86, 86, 78, 64, 55, 51], [54, 54, 55, 54, 54, 56, 64, 76, 80, 70, 59, 51, 47], [52, 51, 51, 51, 50, 50, 54, 61, 68, 64, 55, 48, 45], [50, 49, 47, 47, 47, 47, 49, 53, 60, 59, 54, 49, 45], [47, 46, 45, 43, 45, 45, 46, 50, 57, 59, 55, 50, 45], [44, 44, 43, 42, 43, 44, 46, 49, 55, 59, 56, 51, 46], [39, 39, 40, 40, 42, 44, 46, 48, 54, 59, 56, 50, 47], [34, 35, 36, 38, 41, 44, 47, 50, 54, 58, 55, 50, 46], [28, 29, 32, 35, 40, 44, 48, 51, 54, 57, 55, 51, 49], [22, 23, 27, 32, 38, 43, 48, 52, 55, 57, 56, 53, 52], [18, 19, 23, 28, 35, 41, 47, 52, 56, 58, 58, 56, 55], [14, 15, 19, 25, 32, 39, 46, 51, 55, 57, 58, 58, 58]],
] as const, NECK_LOW = 1.47, NECK_STEP = 0.012, AXIS = -0.0135;
const through = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
/** the same as a fine table: 49 angles by 57 heights, in metres */
const NECKS = NECK_ROWS.map((rows) => {
  const fine = new Float32Array(49 * 57), last = rows.length - 1, at = (j: number, i: number) => rows[clamp(j, 0, last)]![i < 0 ? -i : i > 12 ? 24 - i : i]!;
  for (let y = 0; y < 57; y++) for (let k = 0; k < 49; k++) {
    const i = Math.min(11, Math.floor(k / 4)), j = Math.min(last, Math.floor(y / 4)), row = (q: number) => through(at(q, i - 1), at(q, i), at(q, i + 1), at(q, i + 2), k / 4 - i);
    fine[y * 49 + k] = through(row(j - 1), row(j), row(j + 1), row(j + 2), y / 4 - j) / 1000;
  }
  return fine;
});
function neckField(table: Float32Array, x: number, y: number, z: number) {
  const r = Math.sqrt(x * x + (z - AXIS) * (z - AXIS)), a = (Math.atan2(x, z - AXIS) / Math.PI) * 48, h = clamp((y - NECK_LOW) / NECK_STEP, 0, 13.99) * 4, i = Math.min(47, Math.floor(a)), j = Math.min(55, Math.floor(h)), u = a - i, v = h - j, o = j * 49 + i,
    R = (table[o]! * (1 - u) + table[o + 1]! * u) * (1 - v) + (table[o + 49]! * (1 - u) + table[o + 50]! * u) * v;
  return Math.max((r - R) * 0.93, NECK_LOW - 0.03 - y, y - 1.638);
}

// ---- blending ----
function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
function blob(x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number) {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k0 = len(a, b, c);
  return k0 < 0.05 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / len(a / rx, b / ry, c / rz);
}
function rod(x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number) {
  const ux = bx - ax, uy = by - ay, uz = bz - az, t = clamp(((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / (ux * ux + uy * uy + uz * uz));
  return len(x - ax - ux * t, y - ay - uy * t, z - az - uz * t) - mix(ra, rb, t);
}

// ---- the sculpture, arms lifted by LIFT; only x >= 0, the other half is its mirror ----
const LIFT = 0.62, COS = Math.cos(LIFT), SIN = Math.sin(LIFT), SX = 0.19, SY = 1.42;
/** f: a woman; soft: 0 hard muscle under thin skin, 1 none to be seen */
interface Make { f: boolean; soft: number }
const MAN: Make = { f: false, soft: 0 }, WOMAN: Make = { f: true, soft: 0.6 };
/** how much nearer the trunk is than the arm, of the last point asked */
let nearer = 0;
function skinField(x: number, y: number, z: number, { f, soft }: Make) {
  const sink = soft * 0.0075, cut = 1 - soft, k = mix(0.022, 0.034, soft);
  // ---- arm, in its own hanging frame ----
  let arm = 1;
  if (x > 0.1 && y > 0.8) {
    const dx = x - SX, dy = y - SY, u = dx * COS + dy * SIN, v = SY - dx * SIN + dy * COS;
    arm = inColumn(ARM, u, v, z);
    if (arm < 0.07) {
      arm = smin(arm, blob(u, v, z, 0.0085, 1.345, 0, 0.043, 0.079, 0.052) + sink * 0.5, 0.03); // deltoid
      arm = smin(arm, blob(u, v, z, -0.002, 1.262, 0.023, 0.031, 0.074, 0.031) + sink, k); // biceps
      arm = smin(arm, blob(u, v, z, 0.006, 1.29, -0.021, 0.035, 0.08, 0.033) + sink, k); // triceps
      arm = smin(arm, blob(u, v, z, 0.013, 1.088, 0.012, 0.027, 0.095, 0.028) + sink, 0.034); // outer forearm
      arm = smin(arm, blob(u, v, z, -0.012, 1.066, -0.002, 0.027, 0.085, 0.033) + sink, 0.034); // inner forearm
      arm = smin(arm, blob(u, v, z, 0.002, 1.136, -0.035, 0.013, 0.022, 0.011), 0.016); // point of the elbow
      arm = smin(arm, blob(u, v, z, 0.0122, 0.924, -0.019, 0.009, 0.012, 0.0092), 0.012); // wrist bone
      if (arm < 0.02) arm += 0.0028 * cut * bump(u - 0.034, 0.012) * bump(v - 1.295, 0.05) + 0.0014 * bump(z - 0.037, 0.02) * bump(v - 1.14, 0.018);
    }
  }
  // ---- trunk ----
  let d = inColumn(TORSOS[f ? 1 : 0], x, y, z);
  if (y > 0.98 && d < (y > 1.28 ? 0.3 : 0.1)) {
    if (f) d = smin(d, blob(x, y, z, 0.07, 1.298, 0.062, 0.062, 0.056, 0.05), 0.035);
    else d = smin(d, smin(blob(x, y - soft * 0.008, z, 0.078, 1.325, 0.062, 0.068, 0.054, 0.048), blob(x, y, z, 0.125, 1.358, 0.043, 0.05, 0.042, 0.042), 0.03) + sink * 0.3, mix(0.015, 0.032, soft)); // chest
    d = smin(d, blob(x, y, z, 0.116, 1.255, -0.03, 0.046, 0.115, 0.062) + sink, 0.03); // latissimus
    d = smin(d, blob(x, y, z, 0.03, 1.15, 0.078, 0.036, 0.125, 0.031) + sink, mix(0.02, 0.05, soft)); // belly muscles
    d = smin(d, rod(x, y, z, 0.034, 1, -0.07, 0.028, 1.3, -0.082, 0.025, 0.02) + sink * 0.7, 0.024); // along the spine
    d = smin(d, blob(x, y, z, 0.092 + (y - 1.33) * 0.12, 1.335, -0.08, 0.044, 0.072, 0.031) + sink * 0.5, mix(0.018, 0.03, soft)); // shoulder blade
    d = smin(d, rod(x, y, z, 0.06, 1.36, -0.09, 0.155, 1.412, -0.052, 0.008, 0.012) + sink * 0.5, 0.03); // its spine
    d = smin(d, rod(x, y, z, 0.05, f ? 1.482 : 1.494, -0.036, 0.165, 1.425, -0.012, f ? 0.014 : 0.018, 0.0145), 0.045); // trapezius, down to the tip of the shoulder
    d = smin(d, smin(rod(x, y, z, 0.02, 1.444, 0.046, 0.09, 1.449, 0.045, 0.0085, 0.0065), rod(x, y, z, 0.09, 1.449, 0.045, 0.165, 1.434, 0.012, 0.0065, 0.007), 0.01) + sink * 0.25, 0.022); // collar bone
    d = smin(d, blob(x, y, z, 0.158, 1.385, -0.04, 0.045, 0.045, 0.036), 0.035); // back of the shoulder
    d = smin(d, blob(x, y, z, 0.148, 1.39, 0.034, 0.048, 0.044, 0.036), 0.035); // and its front, down to the chest
    let neck = neckField(NECKS[f ? 1 : 0]!, x, y, z);
    if (!f) neck = smin(neck, blob(x, y, z, 0, 1.528, 0.0385, 0.0105, 0.015, 0.0095), 0.012); // larynx
    d = smin(d, neck, 0.03);
    if (x < 0.09 && d < 0.02) {
      if (z < 0) d += mix(0.0085, 0.0055, soft) * bump(x, 0.016) * ramp(0.97, 1.06, y) * ramp(1.47, 1.4, y); // furrow of the spine
      else d += 0.0045 * cut * bump(x, 0.009) * ramp(1.03, 1.1, y) * ramp(1.27, 1.22, y) + (f ? 0 : mix(0.006, 0.0035, soft)) * bump(x, 0.012) * ramp(1.27, 1.31, y) * ramp(1.41, 1.38, y) + // middle line and breastbone
        0.0022 * cut * bump(x - 0.036, 0.026) * (bump(y - 1.115, 0.008) + bump(y - 1.165, 0.008) + bump(y - 1.215, 0.008)) + // belly rows
        0.01 * bump(x, 0.009) * bump(y - 1.062, 0.009) + 0.009 * bump(x, 0.012) * bump(y - 1.456, 0.014) + (f ? 0.004 : 0.005) * bump(x - 0.052, 0.02) * bump(y - 1.47, 0.013); // navel, pit of the throat, hollow above the collar bone
    }
  }
  // ---- leg ----
  if (y < 1.05) {
    let leg = inColumn(LEG, x, y, z);
    if (leg < 0.06) {
      leg = smin(leg, blob(x, y, z, 0.063, 0.547, 0.034, 0.025, 0.042, 0.026) + sink, k); // inner quadriceps
      leg = smin(leg, blob(x, y, z, 0.114, 0.64, 0.03, 0.036, 0.1, 0.042) + sink, 0.03);
      leg = smin(leg, blob(x, y, z, 0.088, 0.487, 0.0435, 0.025, 0.031, 0.0185), 0.018); // knee cap
      leg = smin(leg, blob(x, y, z, 0.088, 0.435, 0.04, 0.012, 0.02, 0.011), 0.02);
      leg = smin(leg, blob(x, y, z, 0.066, 0.352, -0.034, 0.029, 0.072, 0.037) + sink * 0.5, 0.016); // calf, two heads
      leg = smin(leg, blob(x, y, z, 0.111, 0.367, -0.031, 0.027, 0.068, 0.034) + sink * 0.5, 0.016);
      leg = smin(leg, rod(x, y, z, 0.088, 0.24, -0.038, 0.088, 0.09, -0.032, 0.014, 0.0085), 0.016); // heel tendon
      leg = smin(leg, blob(x, y, z, 0.06, 0.088, 0.003, 0.0085, 0.013, 0.0115), 0.012); // ankle bones
      leg = smin(leg, blob(x, y, z, 0.117, 0.077, -0.007, 0.0085, 0.015, 0.0105), 0.012);
      if (leg < 0.02) leg += 0.003 * bump(z + 0.05, 0.02) * bump(y - 0.485, 0.012); // crease behind the knee
    }
    d = smin(d, leg, 0.035);
    d = smin(d, blob(x, y, z, 0.076, 0.9, -0.062, 0.068, 0.068, 0.058), 0.03); // seat
  }
  nearer = arm - d;
  // deep on top of the shoulder, tight in the armpit
  return smin(d, arm, mix(0.028, 0.038, ramp(1.37, 1.44, y)));
}
function shortsField(x: number, y: number, z: number, m: Make) {
  const a = Math.atan2(z, x - 0.088), low = ramp(0.92, 0.7, y) * mix(1, 0.4, ramp(0.56, 0.51, y)),
    folds = low * (0.0045 * Math.sin(a * 5 + y * 9) + 0.002 * Math.sin(a * 9 - y * 23)) + (1 - low) * 0.0022 * Math.sin(Math.atan2(z, x) * 22) * ramp(0.9, 0.96, y) * ramp(1.0, 0.985, y),
    waist = Math.max(inColumn(TORSOS[m.f ? 1 : 0], x, y, z) - 0.0065 - 0.0025 * ramp(0.99, 0.96, y), 0.86 - y);
  let d = smin(waist, inColumn(SHORTS, x, y, z), 0.03);
  d = smin(d, blob(x, y, z, 0.076, 0.9, -0.055, 0.074, 0.076, 0.062), 0.05);
  d = smin(d, blob(x, y, z, 0, 0.9, -0.05, 0.11, 0.085, 0.07), 0.05); // loose over the seat
  d = smin(d, blob(x, y, z, 0, 0.87, -0.012, 0.09, 0.07, 0.092), 0.06); // the gusset between the legs
  return smax(d - folds + 0.0025 * bump(y - 0.985, 0.004) + 0.0022 * bump(y - 0.522, 0.0035), y - 1.012, 0.006);
}
function topField(x: number, y: number, z: number) {
  let d = inColumn(TORSOS[1], x, y, z);
  d = smin(d, blob(x, y, z, 0.066, 1.298, 0.056, 0.068, 0.062, 0.05), 0.06);
  d = smin(d, blob(x, y, z, 0.118, 1.255, -0.03, 0.047, 0.115, 0.062) + 0.004, 0.04);
  d = smin(d, skinField(x, y, z, WOMAN), 0.012) - mix(0.001, 0.006, ramp(0.97, 1, y)) - 0.0012 * Math.sin(y * 85 + x * 30) * bump(y - 1.09, 0.06) - 0.0014 * Math.sin(x * 160 + y * 20) * ramp(1.24, 1.12, y);
  const neckline = 1 - len(x / 0.085, (y - 1.5) / (z > 0 ? 0.118 : 0.09), 0), armhole = 1 - len((x - 0.215) / 0.078, (y - 1.405) / 0.12, 0);
  return smax(smax(smax(d, neckline * 0.08, 0.004), armhole * 0.07, 0.004), Math.max(0.955 - y, x - 0.185, y - 1.52), 0.004);
}

// ---- field to triangles: one vertex per crossed cell (surface nets), half a body, then mirrored ----
type Field = (x: number, y: number, z: number) => number;
interface Net { pos: Float32Array; nor: Float32Array; idx: Uint32Array }
/** the normal at a point into `out`; returns the slope there */
const slope = (f: Field, x: number, y: number, z: number, out: number[], e = 0.0015) => {
  // four corners of a tetrahedron are enough
  const p = Math.abs(x + e), q = Math.abs(x - e), a = f(p, y - e, z - e), b = f(q, y - e, z + e), c = f(q, y + e, z - e), d = f(p, y + e, z + e),
    nx = x ? a - b - c + d : 0, ny = c + d - a - b, nz = b + d - a - c, l = len(nx, ny, nz) || 1;
  out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
  return l / (4 * e);
};
/** the normals of the vertices in use, straight from the field */
function polish({ pos, nor, idx }: Net, f: Field): Net {
  const done = new Uint8Array(pos.length / 3), n = [0, 0, 0];
  for (const v of idx) if (!done[v]) { done[v] = 1; slope(f, pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!, n); nor.set(n, v * 3); }
  return { pos, nor, idx };
}
function net(f: Field, [x1, y0, y1]: [number, number, number], h: number): Net {
  const nx = Math.ceil(x1 / h / 4) * 4 + 1, ny = Math.ceil((y1 - y0) / h / 4) * 4, z0 = -0.19, nz = Math.ceil(0.38 / h / 4) * 4, v = new Float32Array(nx * ny * nz), near: number[] = [],
    at = (i: number, j: number, k: number) => (i * ny + j) * nz + k, X = (i: number) => (i - 0.5) * h, reach = h * 4.4 + 0.016;
  // whole blocks far from the skin are skipped
  for (let i = 0; i < nx; i += 4) for (let j = 0; j < ny; j += 4) for (let k = 0; k < nz; k += 4) {
    const mid = f(Math.abs(X(i + 1.5)), y0 + (j + 1.5) * h, z0 + (k + 1.5) * h), far = Math.abs(mid) > reach;
    if (!far) near.push(i, j, k);
    for (let p = i; p < Math.min(nx, i + 4); p += 2) for (let q = j; q < j + 4; q += 2) for (let r = k; r < k + 4; r += 2) {
      const inner = far ? mid : f(Math.abs(X(p + 0.5)), y0 + (q + 0.5) * h, z0 + (r + 0.5) * h), skip = far || Math.abs(inner) > h * 1.6 + 0.01;
      for (let a = p; a < Math.min(nx, p + 2); a++) for (let b = q; b < q + 2; b++) for (let c = r; c < r + 2; c++) v[at(a, b, c)] = skip ? inner : f(Math.abs(X(a)), y0 + b * h, z0 + c * h);
    }
  }
  const cell = new Int32Array(nx * ny * nz).fill(-1), pos: number[] = [], nor: number[] = [], n = [0, 0, 0];
  const each = (visit: (i: number, j: number, k: number) => void) => {
    for (let b = 0; b < near.length; b += 3) for (let i = near[b]!; i < Math.min(nx - 1, near[b]! + 4); i++) for (let j = near[b + 1]!; j < Math.min(ny - 1, near[b + 1]! + 4); j++) for (let k = near[b + 2]!; k < Math.min(nz - 1, near[b + 2]! + 4); k++) visit(i, j, k);
  }, value = new Float32Array(8);
  each((i, j, k) => {
    let sx = 0, sy = 0, sz = 0, hits = 0;
    for (let c = 0; c < 8; c++) { value[c] = v[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!; if (value[c]! < 0) hits++; }
    if (!hits || hits === 8) return;
    hits = 0;
    for (let c = 0; c < 8; c++) for (let axis = 1; axis < 8; axis <<= 1) {
      if (c & axis) continue;
      const a = value[c]!, b = value[c | axis]!;
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += (c & 1) + (axis === 1 ? t : 0); sy += ((c >> 1) & 1) + (axis === 2 ? t : 0); sz += (c >> 2) + (axis === 4 ? t : 0);
      hits++;
    }
    cell[at(i, j, k)] = pos.length / 3;
    let x = i ? X(i + sx / hits) : 0, y = y0 + (j + sy / hits) * h, z = z0 + (k + sz / hits) * h;
    const g = slope(f, x, y, z, n), d = clamp(f(x, y, z) / Math.max(0.5, g), -h * 0.5, h * 0.5);
    x = i ? Math.max(1e-4, x - n[0]! * d) : 0; y -= n[1]! * d; z -= n[2]! * d;
    pos.push(x, y, z); nor.push(...n);
  });
  const idx: number[] = [], quad = (a: number, b: number, c: number, d: number, flip: boolean) => (flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d));
  each((i, j, k) => {
    if (!i || !j || !k) return;
    const a = v[at(i, j, k)]! < 0;
    if (a !== v[at(i + 1, j, k)]! < 0) quad(cell[at(i, j - 1, k - 1)]!, cell[at(i, j, k - 1)]!, cell[at(i, j, k)]!, cell[at(i, j - 1, k)]!, !a);
    if (a !== v[at(i, j + 1, k)]! < 0) quad(cell[at(i - 1, j, k - 1)]!, cell[at(i - 1, j, k)]!, cell[at(i, j, k)]!, cell[at(i, j, k - 1)]!, !a);
    if (a !== v[at(i, j, k + 1)]! < 0) quad(cell[at(i - 1, j - 1, k)]!, cell[at(i, j - 1, k)]!, cell[at(i, j, k)]!, cell[at(i - 1, j, k)]!, !a);
  });
  // the other half; the middle line is shared
  const count = pos.length / 3, twin = new Int32Array(count), half = idx.length;
  for (let i = 0; i < count; i++) {
    if (pos[i * 3] === 0) { twin[i] = i; continue; }
    twin[i] = pos.length / 3;
    pos.push(-pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
    nor.push(-nor[i * 3]!, nor[i * 3 + 1]!, nor[i * 3 + 2]!);
  }
  for (let i = 0; i < half; i += 3) idx.push(twin[idx[i]!]!, twin[idx[i + 2]!]!, twin[idx[i + 1]!]!);
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint32Array(idx) };
}
/** fewer triangles, kept where the form or the light turns */
function lighter({ pos, nor, idx }: Net, triangles: number, weight: number): Net {
  const [out] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, nor, 3, [weight, weight, weight], null, triangles * 3, 0.05) as [Uint32Array];
  return { pos, nor: nor.slice(), idx: new Uint32Array(out) };
}
/** bare skin between clothes, light enough for a crowd: `simplified` would crease it, so it is done here with an eye to the form */
export function eased(g: BufferGeometry) {
  const [out] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(g.index!.array), g.getAttribute("position").array as Float32Array, 3, g.getAttribute("normal").array as Float32Array, 3, [0.6, 0.6, 0.6], null, Math.floor(g.index!.count * 0.12) * 3, 0.05) as [Uint32Array];
  g.setIndex(Array.from(out));
  return g;
}

// ---- skinning, rest pose, colour ----
type Paint = (x: number, y: number, z: number, n: number[], open: number) => RGB;
interface Skinned extends Net { bone: Uint16Array; share: Float32Array; colour: Float32Array }
function toRest({ pos, nor, idx }: Net, m0: Make, field: Field, paint: Paint): Skinned {
  const count = pos.length / 3, used = new Uint8Array(count), bone = new Uint16Array(count * 4), share = new Float32Array(count * 4), colour = new Float32Array(count * 3), P = pos.slice(), N = nor.slice(), w = new Float32Array(15);
  for (const i of idx) used[i] = 1;
  for (let i = 0; i < count; i++) {
    if (!used[i]) continue;
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!, side = x < 0 ? -1 : 1, X = Math.abs(x), n = [nor[i * 3]! * side, nor[i * 3 + 1]!, nor[i * 3 + 2]!];
    skinField(X, y, z, m0);
    const close = y > 1.1 || X > 0.2 ? ramp(0.034, -0.03, nearer) : 0,
      // over the top of the shoulder the bend is spread wide, in the armpit it is sharp
      arm = mix(close, ramp(0.09, 0.27, X), ramp(1.37, 1.43, y));
    // take the lift out again: the exact opposite of what the skeleton does with these weights
    const c = 1 - arm + arm * COS, s = arm * SIN, m = c * c + s * s, dx = X - SX, dy = y - SY, rx = SX + (dx * c + dy * s) / m, ry = SY + (dy * c - dx * s) / m, l = Math.sqrt(m),
      rest = [n[0]! * (c / l) + n[1]! * (s / l), n[1]! * (c / l) - n[0]! * (s / l), n[2]!];
    P[i * 3] = side * (arm ? rx : X); P[i * 3 + 1] = arm ? ry : y;
    N.set([side * rest[0]!, rest[1]!, rest[2]!], i * 3);
    w.fill(0);
    const hang = P[i * 3 + 1]!, first = side < 0 ? 3 : 6, leg = ramp(0.98, 0.87, y), right = ramp(-0.03, 0.03, x), body = 1 - arm, upper = sm((y - 0.99) / 0.24 + 0.5), head = sm((y + 0.6 * Math.max(0, z) - 1.5) / 0.05), knee = sm((0.48 - y) / 0.2 + 0.5), foot = sm((0.06 - y) / 0.09 + 0.5),
      elbow = sm((1.13 - hang) / 0.19 + 0.5), hand = sm((0.87 - hang) / 0.09 + 0.5);
    w[0] = body * (1 - leg) * (1 - upper); w[1] = body * (1 - leg) * upper * (1 - head); w[2] = body * (1 - leg) * upper * head;
    w[first] = arm * (1 - elbow); w[first + 1] = arm * elbow * (1 - hand); w[first + 2] = arm * elbow * hand;
    for (const [b, k] of [[9, 1 - right], [12, right]] as const) { w[b] = leg * k * (1 - knee); w[b + 1] = leg * k * knee * (1 - foot); w[b + 2] = leg * k * knee * foot; }
    const top = Array.from(w.keys()).sort((a, b) => w[b]! - w[a]!).slice(0, 4), sum = top.reduce((t, b) => t + w[b]!, 0);
    top.forEach((b, k) => { bone[i * 4 + k] = b; share[i * 4 + k] = w[b]! / sum; });
    // light reaching the skin: how open the space in front of it is
    let open = clamp(0.2 + 0.8 * (field(Math.abs(X + n[0]! * 0.035), y + n[1]! * 0.035, z + n[2]! * 0.035) / 0.035));
    if (arm > 0.5 && hang < 0.95) open = 1; // under the cuff of the hand
    colour.set(paint(X, arm > 0.5 ? hang : y, z, n, arm > 0.5 ? -open : open), i * 3);
  }
  return { pos: P, nor: N, idx, bone, share, colour };
}
/** skin tint: warm where blood runs near the surface or the sun falls, pale where it never does. `open` < 0 on the arms */
const skinPaint = (f: boolean): Paint => (x, y, z, n, open) => {
  const arm = open < 0, light = 0.6 + 0.4 * Math.abs(open), r: RGB = [light, light, light];
  let red = 0, dark = 0;
  if (arm) {
    red = 0.55 * bump(y - 1.13, 0.03) * clamp(-n[2]! + 0.2) + 0.25 * bump(y - 0.9, 0.05) + 0.16 * ramp(1.33, 1.42, y);
    dark = 0.05 * ramp(1.2, 1.08, y) - 0.05 * clamp(-n[0]!); // brown forearms, pale inner arm
  } else {
    red = 0.55 * bump(y - 0.487, 0.035) * clamp(n[2]! + 0.1) + 0.3 * bump(y - 0.08, 0.04) + 0.25 * ramp(1.36, 1.46, y) * clamp(n[2]! + 0.4) + 0.12 * bump(y - 0.3, 0.1);
    // it darkens toward the face, which has seen more sun
    dark = 0.09 * ramp(1.4, 1.52, y) + 0.09 * ramp(1.51, 1.57, y) - 0.03 * bump(y - 1.12, 0.1);
    if (!f && z > 0) { const d = bump(x - 0.093, 0.0115) * bump(y - 1.314, 0.0115); red += 0.9 * d; dark += 0.2 * d; }
    // the jaw shades the top of the throat
    dark += 0.22 * ramp(1.55, 1.61, y) * clamp(n[2]! * 1.3);
  }
  const mottle = 0.03 * Math.sin(x * 71 + y * 43) * Math.sin(z * 61 - y * 37);
  r[0] *= 1 - dark * 0.8 + mottle + 0.03 * red; r[1] *= 1 - dark + mottle - 0.2 * red; r[2] *= 1 - dark * 1.1 + mottle - 0.25 * red;
  return r;
};
const linenPaint: Paint = (_x, y, _z, n, open) => {
  const l = (n[1]! < -0.8 && y < 0.52 ? 0.25 : 0.62 + 0.4 * Math.abs(open)) * (1 - 0.3 * bump(y - 0.985, 0.004) - 0.25 * bump(y - 0.522, 0.0035)) * (1 - 0.1 * ramp(0.62, 0.5, y));
  return [l, l * 0.985, l * 0.955];
};

// ---- triangles to geometries ----
/** cuts out some triangles; pores and threads are laid on from the side a triangle faces most */
function cut(m: Skinned, keep: (tri: number) => boolean, repeat: number) {
  const seen = new Map<number, number>(), from: number[] = [], face: number[] = [], index: number[] = [];
  for (let t = 0; t < m.idx.length; t += 3) {
    if (!keep(t)) continue;
    const sum = [0, 1, 2].map((c) => Math.abs(m.nor[m.idx[t]! * 3 + c]! + m.nor[m.idx[t + 1]! * 3 + c]! + m.nor[m.idx[t + 2]! * 3 + c]!)), axis = sum[1]! > 2.4 ? 1 : sum[0]! > sum[2]! ? 0 : 2;
    for (let k = 0; k < 3; k++) {
      const v = m.idx[t + k]!, key = v * 3 + axis;
      let i = seen.get(key);
      if (i === undefined) { seen.set(key, (i = from.length)); from.push(v); face.push(axis); }
      index.push(i);
    }
  }
  const pull = (a: ArrayLike<number>, size: number) => { const out = new Float32Array(from.length * size); from.forEach((v, i) => { for (let c = 0; c < size; c++) out[i * size + c] = a[v * size + c]!; }); return out; },
    g = new BufferGeometry(), p = pull(m.pos, 3), uv = new Float32Array(from.length * 2);
  face.forEach((axis, i) => { uv[i * 2] = p[i * 3 + (axis ? 0 : 2)]! * repeat; uv[i * 2 + 1] = p[i * 3 + (axis === 1 ? 2 : 1)]! * repeat; });
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new Float32BufferAttribute(pull(m.nor, 3), 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new Float32BufferAttribute(pull(m.colour, 3), 3));
  g.setAttribute("skinIndex", new Uint16BufferAttribute(Uint16Array.from(pull(m.bone, 4)), 4));
  g.setAttribute("skinWeight", new Float32BufferAttribute(pull(m.share, 4), 4));
  g.setIndex(index);
  g.userData.final = true; // already light: `simplified` would open the joins between the parts
  return g;
}

const CELL = 0.0125, models = new Map<string, HumanBody>(), nets = new Map<boolean, { skin: Net; shorts: Net; top?: Net }>(), skins = new Map<boolean, Net>();
function skinNet(f: boolean) {
  let n = skins.get(f);
  if (!n) { const m = f ? WOMAN : MAN; skins.set(f, (n = net((x, y, z) => skinField(x, y, z, m), [0.56, 0.04, 1.71], CELL))); }
  return n;
}
function sculpt(f: boolean) {
  let n = nets.get(f);
  if (!n) {
    const m = f ? WOMAN : MAN;
    nets.set(f, (n = { skin: skinNet(f), shorts: net((x, y, z) => shortsField(x, y, z, m), [0.22, 0.48, 1.04], 0.014), top: f ? net(topField, [0.22, 0.93, 1.54], 0.0125) : undefined }));
  }
  return n;
}
/** the same triangles on a softer or harder body */
function reshape({ pos, nor, idx }: Net, field: Field): Net {
  const P = pos.slice(), N = nor.slice(), n = [0, 0, 0], done = new Uint8Array(pos.length / 3);
  for (const v of idx) {
    if (done[v]) continue;
    done[v] = 1;
    let x = Math.abs(P[v * 3]!), y = P[v * 3 + 1]!, z = P[v * 3 + 2]!;
    const side = P[v * 3]! < 0 ? -1 : 1, middle = x < 1e-5;
    for (let s = 0; s < 2; s++) {
      const d = field(x, y, z) / Math.max(0.5, slope(field, x, y, z, n));
      x = middle ? 0 : Math.max(1e-4, x - n[0]! * d); y -= n[1]! * d; z -= n[2]! * d;
    }
    slope(field, x, y, z, n);
    P.set([x * side, y, z], v * 3); N.set([n[0]! * side, n[1]!, n[2]!], v * 3);
  }
  return { pos: P, nor: N, idx };
}
/** the average man or woman in the rest pose; `far` for people at a distance */
function model(f: boolean, soft: number, far: boolean): HumanBody {
  const key = `${f}|${soft}|${far}`, known = models.get(key);
  if (known) return known;
  const n = sculpt(f), made = f ? WOMAN : MAN, m: Make = { f, soft }, skinAt: Field = (x, y, z) => skinField(x, y, z, m), shortsAt: Field = (x, y, z) => shortsField(x, y, z, m), out: HumanBody = {};
  if (soft !== made.soft) {
    // the linen hangs the same on everybody
    const { shorts, top } = model(f, made.soft, far);
    out.shorts = shorts;
    if (top) out.top = top;
  } else {
    const linen = (cloth: Net, at: Field) => cut(toRest(polish(lighter(cloth, far ? 400 : 1400, 0.25), at), m, at, linenPaint), () => true, 15);
    out.shorts = linen(n.shorts, shortsAt);
    if (n.top) out.top = linen(n.top, topField);
  }
  let light = lighter(n.skin, far ? 1900 : 7600, 0.16);
  light = soft === made.soft ? polish(light, skinAt) : reshape(light, skinAt);
  const skin = toRest(light, m, skinAt, skinPaint(f)), hidden = new Uint8Array(light.pos.length / 3), raw = light.pos, idx = light.idx, count = idx.length;
  // skin well inside the linen is never seen
  for (const v of idx) if (!hidden[v]) { const x = Math.abs(raw[v * 3]!), y = raw[v * 3 + 1]!, z = raw[v * 3 + 2]!; hidden[v] = (y > 0.53 && shortsAt(x, y, z) < -0.004) || (f && topField(x, y, z) < -0.0045) ? 2 : 1; }
  const part = new Array<HumanPart | "">(count / 3);
  for (let t = 0; t < count; t += 3) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!, mean = (i: number) => (skin.pos[a * 3 + i]! + skin.pos[b * 3 + i]! + skin.pos[c * 3 + i]!) / 3,
      arms = [a, b, c].reduce((s, v) => s + [0, 1, 2, 3].reduce((q, k) => q + (skin.bone[v * 4 + k]! >= 3 && skin.bone[v * 4 + k]! <= 8 ? skin.share[v * 4 + k]! : 0), 0), 0) / 3, y = mean(1);
    part[t / 3] = hidden[a] === 2 && hidden[b] === 2 && hidden[c] === 2 ? "" : arms > 0.62 ? "arms" : y < 0.8 ? "shins" : y > 1.455 && Math.abs(mean(0)) < 0.1 ? "neck" : "torso";
  }
  for (const name of ["neck", "torso", "arms", "shins"] as const) out[name] = cut(skin, (t) => part[t / 3] === name, 32);
  models.set(key, out);
  return out;
}

const worn = new Map<number, Skinned>();
/** The average man's own skin where clothes leave it bare, to lie under them: `keep` gets the middle of a triangle in the rest pose. */
export function bareSkin(soft: number, keep: (x: number, y: number, z: number, arm: boolean) => boolean): BufferGeometry {
  const m: Make = { f: false, soft }, at: Field = (x, y, z) => skinField(x, y, z, m);
  let s = worn.get(soft);
  if (!s) worn.set(soft, (s = toRest(reshape(lighter(skinNet(false), 11000, 0.16), at), m, at, skinPaint(false))));
  const { idx, pos, bone, share } = s, mean = (t: number, c: number) => (pos[idx[t]! * 3 + c]! + pos[idx[t + 1]! * 3 + c]! + pos[idx[t + 2]! * 3 + c]!) / 3,
    onArm = (v: number) => [0, 1, 2, 3].reduce((sum, k) => (bone[v * 4 + k]! >= 3 && bone[v * 4 + k]! <= 8 ? sum + share[v * 4 + k]! : sum), 0);
  const g = cut(s, (t) => keep(mean(t, 0), mean(t, 1), mean(t, 2), onArm(idx[t]!) > 0.5), 32);
  delete g.userData.final;
  return g;
}

/** how little muscle shows: a heavy or old body is smooth, a fighter's is not */
const softness = ({ type, female }: BodyShape) => (female ? (type === "heavy" || type === "old" ? 1 : 0.6) : type === "heavy" || type === "old" ? 1 : type === "average" || type === "slim" ? 0.5 : 0);
const bodies = new Map<string, HumanBody>();
/** The bare body of one build. Shared by everybody of that build: never change it. */
export function humanBody(shape: BodyShape = bodyShape("average"), far = false): HumanBody {
  const key = `${shape.key}|${far}`, known = bodies.get(key);
  if (known) return known;
  const base = model(shape.female, softness(shape), far), out: HumanBody = {};
  // the woman of the sculpture has a medium bust already
  if (shape.female) shape = { ...shape, key: `${shape.key}|bare`, bust: shape.bust - 0.026 };
  for (const name of Object.keys(base) as HumanPart[]) out[name] = fitted(base[name]!, shape);
  bodies.set(key, out);
  return out;
}
/** Makes everything ahead of time, one step a call, so no frame carries two. True once all is ready. */
export function warmBodies() {
  for (const f of [false, true]) if (!nets.has(f)) { sculpt(f); return false; }
  for (const far of [false, true]) for (const f of [false, true]) for (const type of BODY_TYPES) {
    const shape = bodyShape(type, f);
    if (!bodies.has(`${shape.key}|${far}`)) { humanBody(shape, far); return false; }
  }
  return true;
}

let linen: MeshStandardMaterial | null = null;
/** plain undyed linen of the undergarments; skin parts use the avatar's own skin material */
export const linenMaterial = () => (linen ??= new MeshStandardMaterial({ color: "#d6c8ab", map: tex("linen"), normalMap: nrm("linen"), roughness: 0.92, vertexColors: true }));
