// The Deo's body: slabs of basalt that have cracked over a molten inside. Every part hangs rigid on one bone, as stone does.
import { clamp, mix, ramp, TAU, type V3 } from "../avatar-geo";
import { melt, type Sdf } from "../sdf";
import { Clay, flesh, outward, pair, type Spot } from "./dragon-clay";

/** the giant himself and his two kin */
export type DeoKind = "lord" | "ember" | "cinder";
export const BODY = 0, CHEST = 1, RIBS = 2, SKULL = 3, JAW = 4, LIMB = 5, DEO_BONES = 17;
/** parent and place of each bone below it; limbs are right and left arm, then right and left leg, three bones each (index 0 is -x) */
export const DEO_JOINTS: { parent: number; at: V3 }[] = [
  { parent: -1, at: [0, 1.75, 0] }, { parent: BODY, at: [0, 0, 0] }, { parent: CHEST, at: [0, 0.9, 0] }, { parent: CHEST, at: [0, 1.62, 0.5] }, { parent: SKULL, at: [0, -0.08, 0.12] },
  ...[-1, 1].flatMap((side, i): { parent: number; at: V3 }[] => [{ parent: CHEST, at: [side * 0.98, 1.32, 0.08] }, { parent: LIMB + i * 3, at: [0, -0.92, 0] }, { parent: LIMB + i * 3 + 1, at: [0, -0.95, 0] }]),
  ...[-1, 1].flatMap((side, i): { parent: number; at: V3 }[] => [{ parent: BODY, at: [side * 0.36, -0.12, 0] }, { parent: LIMB + 6 + i * 3, at: [0, -0.78, 0.04] }, { parent: LIMB + 7 + i * 3, at: [0, -0.72, -0.04] }]),
];
const placeOf = (bone: number): V3 => { const { parent, at } = DEO_JOINTS[bone]!; if (parent < 0) return at; const p = placeOf(parent); return [p[0] + at[0], p[1] + at[1], p[2] + at[2]]; };
/** what a point is made of, kept in tone.w */
export const ROCK = 0, HORN = 1, BRONZE = 2, CLOTH = 3;

const hash = (x: number, y: number, z: number, s: number) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 43.3) * 43758.5453; return v - Math.floor(v); };
/** Breaks smooth stone into plates about `size` wide: moves a point onto the nearest crack, sinks it there, and lifts and tilts the plate it is on. Returns metres to the crack. */
function shatter(s: Spot, size: number, deep: number, grid: number, seed: number) {
  const { p, n } = s, bx = Math.floor(p[0] / size), by = Math.floor(p[1] / size), bz = Math.floor(p[2] / size);
  let d1 = 9, d2 = 9, ax = 0, ay = 0, az = 0, cx = 0, cy = 0, cz = 0, pick = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const u = bx + i, v = by + j, w = bz + k, x = (u + 0.5 + (hash(u, v, w, seed) - 0.5) * 0.86) * size, y = (v + 0.5 + (hash(v, w, u, seed + 1) - 0.5) * 0.86) * size, z = (w + 0.5 + (hash(w, u, v, seed + 2) - 0.5) * 0.86) * size, d = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2;
    if (d < d1) { d2 = d1; cx = ax; cy = ay; cz = az; d1 = d; ax = x; ay = y; az = z; pick = hash(u + 3, v, w, seed + 5); } else if (d < d2) { d2 = d; cx = x; cy = y; cz = z; }
  }
  let gx = cx - ax, gy = cy - ay, gz = cz - az;
  const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  gx /= l; gy /= l; gz /= l;
  let e = ((ax + cx) / 2 - p[0]) * gx + ((ay + cy) / 2 - p[1]) * gy + ((az + cz) / 2 - p[2]) * gz;
  // a crack that runs along under the surface instead of into it must not open a whole face of him
  const lean = gx * n[0] + gy * n[1] + gz * n[2], flat = Math.max(0.35, 1 - lean * lean);
  e += Math.max(0, lean * lean - 0.4) * 0.16;
  if (e < grid * 0.55) {
    p[0] += ((gx - n[0] * lean) * e) / flat; p[1] += ((gy - n[1] * lean) * e) / flat; p[2] += ((gz - n[2] * lean) * e) / flat;
    e = 0;
  }
  const on = ramp(0, deep * 0.7, e), tilt = (p[0] - ax) * (pick - 0.5) + (p[1] - ay) * (hash(pick, 1, 2, 3) - 0.5) + (p[2] - az) * (hash(pick, 4, 2, 3) - 0.5), up = on * ((pick - 0.35) * deep * 1.3 + tilt * 0.32) - (1 - on) * deep;
  p[0] += n[0] * up; p[1] += n[1] * up; p[2] += n[2] * up;
  return e;
}

export function sculptDeo(kind: DeoKind) {
  const clay = new Clay(), seed = kind === "lord" ? 1 : kind === "ember" ? 17 : 41;
  interface Part { bone: number; cols: number; per: number; size: number; deep: number; grid: number; top?: V3; even?: boolean; caps?: number; heat: (x: number, y: number, z: number) => number }
  /** one boulder of him, modelled at its joint; `spine` runs through the middle of it */
  const stone = (f: Sdf, spine: V3[], { bone, cols, per, size, deep, grid, top = [0, 0, -1], even, caps = 4, heat }: Part) => {
    const [mx, my, mz] = placeOf(bone), start = clay.mark();
    clay.husk(f, spine, { cols, per, top, even, caps }, (s) => {
      const [x, y, z] = s.p, reach = grid * 2.2, open = clamp(f(x + s.n[0] * reach, y + s.n[1] * reach, z + s.n[2] * reach) / reach), hot = heat(x, y, z),
        wide = shatter(s, size, deep, grid, seed + bone),
        // each plate has split again since: finer, shallower and long gone cold
        e = Math.min(wide, 0.03 + 0.8 * shatter(s, size * 0.47, deep * 0.4, grid * 0.8, seed + bone + 60));
      // soles are worn level
      if (bone >= LIMB + 6 && (bone - LIMB) % 3 === 2) s.p[1] = Math.max(s.p[1], -0.15);
      s.p[0] += mx; s.p[1] += my; s.p[2] += mz;
      s.tone = [clamp(e / 0.16), 0.3 + 0.7 * open, hot, ROCK];
      // the breastplate heaves with his breath
      const front = bone === CHEST ? ramp(-0.1, 0.3, z) : 0;
      s.hang(bone, 1 - front, RIBS, front);
    });
    clay.reshade(start, grid * 3.2);
  };
  const spike = (bone: number, points: V3[], r: number, { cols = 6, per = 4, rings = 0, flat = 1, end = 1, what = HORN, power = 0.8, hot = 0 } = {}) => {
    const at = placeOf(bone);
    clay.spike(points, { cols, per, flat, radius: (t, a) => (t > 0.999 ? (end < 1 ? r * 0.1 : 0.001) : r * (1 - t * end) ** power * (1 + rings * Math.sin(t * end * 66 + 0.5 * Math.sin(a)) * (1 - t * 0.6)) * (end < 1 && t > 0.92 ? 0.7 + 0.3 * Math.sin(a * 3) : 1)) }, (s, t) => {
      for (let c = 0; c < 3; c++) s.p[c]! += at[c]!;
      s.tone = [1, mix(0.45, 1, ramp(0, 0.3, t)), what === HORN ? t : hot, what]; s.hang(bone, 1);
    });
  };
  /** a hammered band round the y axis of a joint */
  const band = (bone: number, y: number, rx: number, rz: number, thick: number, tall: number, z = 0) => {
    const [mx, my, mz] = placeOf(bone);
    clay.sheet({ rows: 32, cols: 8, round: true, flip: true }, (j, i, s) => {
      const a = (j / 32) * TAU, b = (i / 8) * TAU, k = thick * Math.cos(b), dent = 1 + 0.025 * Math.sin(a * 7 + 1) + 0.02 * Math.sin(a * 13);
      s.p = [mx + Math.cos(a) * (rx * dent + k), my + y + Math.sin(b) * tall + 0.012 * Math.sin(a * 5), mz + z + Math.sin(a) * (rz * dent + k)];
      s.tone = [1, 0.75 + 0.25 * Math.cos(b), 0, BRONZE]; s.hang(bone, 1);
    });
  };
  /** the fire inside, seen where two boulders part */
  const core = (bone: number, r: number, at: V3 = [0, 0, 0]) => {
    const m = placeOf(bone);
    clay.husk((x, y, z) => Math.sqrt(x * x + y * y + z * z) - r, [[0, -r * 0.4, 0], [0, r * 0.4, 0]], { cols: 14, per: 3, top: [0, 0, 1], place: [m[0] + at[0], m[1] + at[1], m[2] + at[2], 1] }, (s) => { s.tone = [0, 1, 1, ROCK]; s.hang(bone, 1); });
  };

  // ---- trunk: a great wedge, shoulders hunched over the breastplate ----
  const trunk = flesh([
    [0, 0.12, 0, 0.4, 0, 0.5, 0.06, 0.5], [0, 0.5, 0.06, 0.5, 0, 1.15, 0.1, 0.6], ...pair(0.26, 0.5, 0.02, 0.3, 0.6, 1.1, 0.02, 0.4), ...pair(0.2, 1.02, 0.5, 0.25, 0.56, 1.16, 0.4, 0.25),
    ...pair(0.24, 1.5, -0.1, 0.3, 0.92, 1.4, 0.04, 0.35), [0, 1.42, -0.32, 0.42, 0, 0.95, -0.34, 0.4], ...pair(0.13, 0.36, 0.4, 0.14, 0.14, 0.7, 0.48, 0.15),
  ], 0.12);
  stone(trunk, [[0, -0.12, 0], [0, 0.3, 0.02], [0, 0.7, 0.04], [0, 1.1, 0.02], [0, 1.45, -0.05]], { bone: CHEST, cols: 112, per: 9, caps: 12, size: 0.5, deep: 0.05, grid: 0.055, heat: (x, y, z) => clamp(1.25 * Math.exp(-((x / 0.42) ** 2) - ((y - 0.85) / 0.45) ** 2) * ramp(0, 0.3, z) + 0.25 * ramp(0.3, -0.05, y)) });
  const hips = flesh([[0, -0.05, 0, 0.44, 0, 0.12, 0, 0.42], ...pair(0.1, -0.16, 0, 0.34, 0.32, -0.12, 0, 0.32)], 0.12);
  stone(hips, [[0, -0.34, 0], [0, -0.1, 0], [0, 0.14, 0]], { bone: BODY, cols: 64, per: 7, size: 0.4, deep: 0.045, grid: 0.055, heat: () => 0.25 });
  core(CHEST, 0.42, [0, 0.12, 0.02]);
  // columns of basalt stand out of his back and shoulders
  const row = kind === "cinder" ? 9 : 7;
  for (let i = 0; i < row; i++) for (const side of [-1, 1]) {
    const k = i / (row - 1), h = (0.3 + 0.34 * Math.sin(k * 2.4 + 0.3)) * (0.8 + 0.4 * hash(i, side, 1, seed)), x = side * (0.09 + 0.12 * hash(i, side, 2, seed) + 0.16 * k), y = 0.4 + k * 1.24, lean = 0.95 - k * 0.55, z = -outward(trunk, x, y, -0.1, 0, 0, -1) - 0.02;
    spike(CHEST, [[x, y - 0.1, z + 0.1], [x * 1.1, y + h * 0.4, z - h * 0.4 * lean], [x * 1.25, y + h * 0.95, z - h * lean]], 0.1 + 0.05 * hash(i, side, 3, seed), { cols: 6, per: 3, what: ROCK, power: 0.42, end: 0.94, flat: 0.8 });
  }

  // ---- head ----
  const face = flesh([
    [0, 0.12, -0.02, 0.27, 0, 0.1, 0.12, 0.25], ...pair(0.05, 0.19, 0.33, 0.085, 0.24, 0.24, 0.2, 0.085), ...pair(0.23, -0.0, 0.18, 0.1, 0.12, -0.03, 0.34, 0.075), [0, 0.13, 0.34, 0.055, 0, 0.0, 0.455, 0.07],
    ...pair(0.05, -0.02, 0.43, 0.05, 0.07, -0.01, 0.4, 0.045), ...pair(0.06, -0.1, 0.34, 0.085, 0.14, -0.1, 0.26, 0.09), ...pair(0.24, 0.1, 0.0, 0.13, 0.2, -0.08, 0.0, 0.12), [0, -0.05, -0.1, 0.24, 0, 0.0, -0.32, 0.2],
  ], 0.05);
  const EYE: V3 = [0.13, 0.075, 0.335];
  const skull: Sdf = (x, y, z) => {
    const w = Math.abs(x), cut = (a: number, b: number, k: number) => -melt(-a, -b, k);
    let d = cut(face(x, y, z), 0.072 - Math.sqrt((w - EYE[0]) ** 2 + ((y - EYE[1]) * 1.25) ** 2 + (z - EYE[2] - 0.03) ** 2), 0.025);
    d = cut(d, 0.028 - Math.hypot(w - 0.045, y + 0.045, z - 0.475), 0.012);
    return cut(d, -0.135 - 0.03 * Math.cos(w * 14) - y, 0.02);
  };
  const near = (x: number, y: number, z: number) => Math.exp(-(((Math.abs(x) - EYE[0]) / 0.1) ** 2) - ((y - EYE[1]) / 0.08) ** 2) * ramp(0.1, 0.3, z);
  stone(skull, [[0, -0.06, 0.06], [0, 0.04, 0.07], [0, 0.14, 0.06], [0, 0.24, 0.02]], { bone: SKULL, cols: 104, per: 10, size: 0.21, deep: 0.017, grid: 0.022, even: false, heat: (x, y, z) => clamp(0.5 * near(x, y, z) + 0.75 * ramp(-0.08, -0.14, y) * ramp(0.1, 0.3, z)) });
  const chin = flesh([...pair(0.19, -0.02, -0.05, 0.1, 0.09, -0.1, 0.26, 0.09), [0, -0.12, 0.26, 0.1, 0, -0.1, 0.3, 0.09]], 0.05);
  stone((x, y, z) => -melt(-chin(x, y, z), -(y + 0.015 - 0.03 * Math.cos(x * 14)), 0.02), [[0, -0.1, -0.02], [0, -0.11, 0.1], [0, -0.115, 0.24]], { bone: JAW, cols: 56, per: 9, size: 0.18, deep: 0.016, grid: 0.022, top: [0, 1, 0], heat: (_x, y) => 0.8 * ramp(-0.06, 0, y) });
  core(SKULL, 0.16, [0, -0.09, 0.17]);
  for (const side of [-1, 1]) {
    // tusks over the lip, smaller teeth between, a beard of splinters
    spike(JAW, [[side * 0.135, -0.05, 0.26], [side * 0.165, 0.06, 0.33], [side * 0.15, 0.19, 0.34]], 0.036, { cols: 8 });
    for (const [x, z, l] of [[0.03, 0.345, 0.07], [0.08, 0.325, 0.09]] as const) spike(JAW, [[side * x, -0.04, z], [side * x, 0.0, z + 0.008], [side * x, l - 0.02, z]], 0.017, { cols: 5, per: 2 });
    for (const [x, z, l] of [[0.045, 0.385, 0.075], [0.1, 0.36, 0.11], [0.155, 0.31, 0.07]] as const) spike(SKULL, [[side * x, -0.08, z], [side * x, -0.14, z + 0.01], [side * x * 0.97, -0.14 - l, z - 0.005]], 0.019, { cols: 5, per: 2 });
    for (let i = 0; i < 4; i++) spike(JAW, [[side * (0.03 + i * 0.045), -0.14, 0.3 - i * 0.06], [side * (0.035 + i * 0.05), -0.24, 0.32 - i * 0.06], [side * (0.03 + i * 0.05), -0.36 + i * 0.035, 0.27 - i * 0.06]], 0.045, { cols: 5, per: 2, what: ROCK, power: 0.6, flat: 0.8 });
    const horn = (points: V3[], r: number, end = 1) => { const n = points.length - 1, cutAt = points.map((_, i): V3 => { const s = (i / n) * end * n, a = Math.min(n - 1, Math.floor(s)); return [0, 1, 2].map((c) => mix(points[a]![c]!, points[a + 1]![c]!, s - a)) as V3; }); spike(SKULL, cutAt.map(([x, y, z]): V3 => [x * side, y, z]), r, { cols: 14, per: 9, rings: 0.06, end }); };
    if (kind === "lord") {
      // sweeping out, up and forward
      horn([[0.17, 0.24, 0.02], [0.5, 0.36, -0.1], [0.82, 0.68, -0.04], [0.78, 1.12, 0.22]], 0.15);
      horn([[0.12, 0.3, 0.14], [0.2, 0.46, 0.14], [0.22, 0.6, 0.06]], 0.055);
    } else if (kind === "ember") {
      // rolled down beside the jaw, like a ram
      horn([[0.17, 0.22, 0.04], [0.46, 0.42, -0.12], [0.62, 0.14, -0.26], [0.5, -0.14, -0.06], [0.48, -0.08, 0.24]], 0.14);
    } else {
      // straight up, one of them long gone
      horn([[0.14, 0.26, 0.06], [0.22, 0.6, 0.0], [0.3, 0.98, -0.16]], 0.1, side > 0 ? 0.42 : 1);
      horn([[0.22, 0.2, 0.02], [0.44, 0.36, -0.04], [0.56, 0.62, -0.14]], 0.075);
      horn([[0.25, 0.1, 0.0], [0.42, 0.1, -0.08], [0.56, 0.2, -0.22]], 0.055, side < 0 ? 0.5 : 1);
    }
  }

  // ---- limbs: each side breaks its own way ----
  const upperArm = flesh([[0, 0.1, 0, 0.42, 0.0, -0.22, 0.02, 0.35], [0, -0.3, 0.08, 0.24, 0, -0.62, 0.06, 0.21], [0, -0.3, -0.06, 0.24, 0, -0.82, 0, 0.19]], 0.1),
    foreArm = flesh([[0, 0.0, -0.02, 0.2, 0, -0.34, 0, 0.31], [0, -0.34, 0, 0.31, 0, -0.84, 0, 0.215], [0, -0.0, -0.14, 0.12, 0, -0.5, -0.14, 0.2]], 0.1),
    palm = flesh([[0, -0.02, 0, 0.17, 0, -0.22, 0.04, 0.19], ...pair(0.1, -0.12, 0.02, 0.13, 0.13, -0.26, 0.06, 0.11)], 0.07),
    thigh = flesh([[0, 0.02, 0, 0.36, 0, -0.42, 0.05, 0.33], [0, -0.42, 0.05, 0.32, 0, -0.76, 0.03, 0.23]], 0.1), shin = flesh([[0, 0.02, 0.04, 0.23, 0, -0.28, -0.05, 0.27], [0, -0.28, -0.03, 0.26, 0, -0.56, 0, 0.21]], 0.1),
    slab = flesh([[0, 0.0, -0.02, 0.2, 0, -0.04, 0.16, 0.19], ...pair(0.12, -0.06, 0.1, 0.12, 0.15, -0.08, 0.32, 0.105), [0, -0.05, 0.1, 0.15, 0, -0.07, 0.38, 0.115]], 0.05), foot: Sdf = (x, y, z) => -melt(-slab(x, y, z), y + 0.15, 0.02);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1, arm = LIMB + i * 3, leg = arm + 6, out: V3 = [side, 0, 0];
    stone(upperArm, [[0, 0.16, 0], [0, -0.2, 0.01], [0, -0.52, 0.01], [0, -0.84, 0]], { bone: arm, cols: 44, per: 7, size: 0.46, deep: 0.045, grid: 0.052, top: out, heat: (_x, y) => 0.15 + 0.35 * ramp(-0.6, -0.9, y) });
    core(arm + 1, 0.19);
    stone(foreArm, [[0, 0.06, -0.02], [0, -0.3, -0.01], [0, -0.6, 0], [0, -0.86, 0]], { bone: arm + 1, cols: 44, per: 7, size: 0.42, deep: 0.042, grid: 0.048, top: out, heat: (_x, y) => 0.12 + 0.5 * ramp(-0.35, -0.85, y) });
    stone(palm, [[0, 0.04, 0], [0, -0.1, 0.02], [0, -0.25, 0.05]], { bone: arm + 2, cols: 36, per: 5, size: 0.21, deep: 0.026, grid: 0.034, top: out, heat: () => 0.55 });
    // three thick fingers and a thumb, half closed
    for (const [path, r] of [[[[-0.15, -0.26, 0.08], [-0.19, -0.42, 0.14], [-0.18, -0.56, 0.12]], 0.075], [[[0, -0.28, 0.1], [0, -0.46, 0.18], [0, -0.62, 0.16]], 0.082], [[[0.15, -0.26, 0.08], [0.19, -0.42, 0.14], [0.18, -0.56, 0.12]], 0.075], [[[-side * 0.12, -0.12, 0.1], [-side * 0.2, -0.24, 0.22], [-side * 0.17, -0.36, 0.28]], 0.072]] as [V3[], number][]) {
      const [a, b, c] = path as [V3, V3, V3], bend = flesh([[...a, r, ...b, r * 1.02], [...b, r * 1.08, ...c, r * 0.8]], 0.03), way: V3 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]], l = Math.hypot(...way);
      stone(bend, [a, b, c], { bone: arm + 2, cols: 14, per: 5, size: 0.2, deep: 0.016, grid: 0.03, top: out, heat: (_x, y) => 0.4 + 0.3 * ramp(-0.3, -0.5, y) });
      const on = (k: number, drop: number): V3 => [c[0] + (way[0] / l) * k, c[1] + (way[1] / l) * k - drop, c[2] + (way[2] / l) * k + drop * 0.6];
      spike(arm + 2, [on(-0.02, 0), on(0.09, 0), on(0.2, 0.02)], r * 0.62, { cols: 7, per: 3 });
    }
    band(arm + 1, -0.8, 0.225, 0.225, 0.045, 0.075);
    // the shoulder carries its own crown of splinters
    for (let k = 0; k < 4; k++) {
      const r = (n: number) => hash(k, i, n, seed), a = -0.24 + k * 0.17 + r(1) * 0.08, h = 0.16 + 0.34 * r(2), x = side * (0.06 + 0.2 * r(3)), away = side * (0.1 + 0.3 * r(4));
      spike(arm, [[x, 0.24, a], [x + away * 0.5, 0.42 + h * 0.4, a * 1.2 - 0.05], [x + away, 0.42 + h, a * 1.5 - 0.16 * r(5)]], 0.07 + 0.07 * r(6), { cols: 6, per: 2, what: ROCK, power: 0.45, end: 0.92 });
    }

    stone(thigh, [[0, 0.06, 0], [0, -0.24, 0.03], [0, -0.5, 0.05], [0, -0.72, 0.03]], { bone: leg, cols: 44, per: 6, size: 0.45, deep: 0.042, grid: 0.052, top: out, heat: (_x, y) => 0.15 + 0.3 * ramp(-0.5, -0.8, y) });
    core(leg + 1, 0.2);
    stone(shin, [[0, 0.06, 0.03], [0, -0.22, -0.02], [0, -0.44, -0.02], [0, -0.58, 0]], { bone: leg + 1, cols: 40, per: 6, size: 0.4, deep: 0.04, grid: 0.048, top: out, heat: () => 0.18 });
    stone(foot, [[0, -0.02, -0.1], [0, -0.04, 0.06], [0, -0.07, 0.22], [0, -0.08, 0.4]], { bone: leg + 2, cols: 40, per: 5, size: 0.19, deep: 0.026, grid: 0.034, top: [0, 1, 0], heat: (_x, y) => 0.5 * ramp(-0.05, -0.14, y) });
    for (const x of [-0.16, 0, 0.16]) spike(leg + 2, [[x, -0.08, 0.38 + (x ? 0 : 0.06)], [x * 1.05, -0.07, 0.48 + (x ? 0 : 0.06)], [x * 1.05, -0.135, 0.58 + (x ? 0 : 0.06)]], 0.062, { cols: 7, per: 3 });
  }

  // ---- what he wears: a bronze girdle and the charred rags hung from it ----
  band(BODY, 0.04, 0.64, 0.56, 0.05, 0.085);
  const at = placeOf(BODY);
  for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU; spike(BODY, [[Math.cos(a) * 0.66, 0.04, Math.sin(a) * 0.58], [Math.cos(a) * 0.71, 0.04, Math.sin(a) * 0.63], [Math.cos(a) * 0.735, 0.04, Math.sin(a) * 0.655]], 0.035, { cols: 6, per: 1, what: BRONZE, power: 0.4 }); }
  for (const front of [1, -1]) for (const flip of [false, true]) clay.sheet({ rows: 14, cols: 18, flip }, (j, i, s) => {
    const u = i / 18 - 0.5, v = j / 14, torn = 1 - 0.2 * Math.abs(Math.sin(u * 17 + front)) - 0.14 * hash(i, front, 3, seed) - u * u * 0.6, fold = Math.sin(u * 22 + front * 2) * 0.03 * v, x = u * (0.82 - 0.12 * v), y = -0.04 - v * 0.98 * torn, z = front * (0.59 - u * u * 0.7 + fold + 0.05 * Math.sin(v * 2.4) + (flip ? -0.004 : 0.004));
    s.p = [at[0] + x, at[1] + y, at[2] + z];
    s.tone = [1 - v * torn, 0.7 + 0.3 * Math.cos(u * 22 + front * 2), 0, CLOTH]; s.hang(BODY, 1);
  });
  return clay.pack();
}
