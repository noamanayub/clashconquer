// The hero's skinned body and outfit: neck, linen shirt sleeves, a laced leather jerkin with a
// panelled skirt, belt and pouches, cowl and scarf, trousers tucked into tall boots, bracers, a
// layered pauldron and the sword strap. Everything is modelled in the rest pose (root space, metres)
// and skinned by height, so details (lacing, straps, seams) bend with the limbs instead of floating
// on rigid bones.
import { BoxGeometry, BufferAttribute, type BufferGeometry, CylinderGeometry, Matrix4, SphereGeometry, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  E, G, PI, TAU, bump, clamp, grid, loft, loftSurface, merged, mix, ramp, skinBy, smoothPath, tube,
  type Joint, type LoftOpts, type Ring, type Shade, type Skinning,
} from "./avatar-geo";

// bone order of the skeleton: hips chest head | shoulder elbow hand (L, R) | thigh knee foot (L, R)
export const SHOULDER_X = 0.19, HIP_X = 0.088;
const WAIST: Joint[] = [[1, 0.99, 0.12]];
export const TORSO: Skinning = { bone0: 0, joints: WAIST };
export const legSkin = (b: number): Skinning => ({ bone0: b, dir: -1, joints: [[b + 1, 0.48, 0.115], [b + 2, 0.06, 0.045]], top: [0, 0.9, 0.975, 0.55] });
export const armSkin = (b: number): Skinning => ({ bone0: b, dir: -1, joints: [[b + 1, 1.13, 0.095], [b + 2, 0.87, 0.045]], top: [1, 1.39, 1.462, 0.5] });
export const LIMBS = [[-1, 3, 9], [1, 6, 12]] as const; // side, shoulder bone, thigh bone

// The shoulder line slopes: garments around the neck sit lower in front than at the nape.
export const tilt = (y: number, s: number) => -0.022 * s * ramp(1.4, 1.48, y);
export const fold = (d: number, gain = 55) => 1 + clamp(d * gain, -0.32, 0.18);
export const FRONT = PI / 2;
/** how cloth buckles: broad round crests that meet in narrow valleys, 0.4 above the surface to 0.6 below it, once every PI */
export const buckle = (x: number) => Math.abs(Math.sin(x)) ** 0.8 - 0.6;
/** a sleeve around a bent arm: tight folds that fan out from the crook of the elbow, a twist round the upper arm and one below */
export const sleeveFolds = (y: number, a: number, s: number, side: number) =>
  0.012 * buckle((y - 1.135) / mix(0.0155, 0.026, 0.5 - 0.5 * s) + side) * bump(y - 1.135, 0.075) * (0.6 + 0.4 * s) +
  0.009 * buckle(a * 1.5 + y * 34 + side) * bump(y - 1.31, 0.085) +
  0.007 * buckle(a - y * 42 + side) * bump(y - 1.0, 0.07);
/** angle from the centre front of the torso: 0 at the navel, PI at the spine */
export const fromFront = (c: number, s: number) => Math.abs(Math.atan2(c, s));

// ---- rings: [height, half-width, half-depth, depth offset] ----
export const NECK: Ring[] = [[1.44, E, E], [1.45, 0.078, 0.07, -0.006], [1.49, 0.066, 0.062, -0.006], [1.52, 0.061, 0.057, -0.004], [1.56, 0.058, 0.053, -0.002], [1.6, 0.056, 0.051, 0], [1.625, 0.054, 0.05, 0.002], [1.635, E, E]],
  // trousers: fuller than the leg, gathered into the boot top
  LEG: Ring[] = [[0.985, E, E], [0.965, 0.066, 0.078], [0.91, 0.083, 0.098, 0], [0.84, 0.084, 0.098, 0.003], [0.74, 0.079, 0.09, 0.006], [0.62, 0.07, 0.078, 0.005], [0.53, 0.064, 0.07, 0.007], [0.48, 0.062, 0.066, 0.008], [0.45, 0.06, 0.064, 0.005], [0.42, 0.056, 0.06, 0], [0.405, E, E]],
  // tall boot: a turned-down cuff below the knee, then the shaft down to the ankle
  BOOT: Ring[] = [[0.453, E, E], [0.447, 0.069, 0.073, 0.003], [0.41, 0.068, 0.073, -0.002], [0.378, 0.067, 0.073, -0.006], [0.371, 0.062, 0.069, -0.007], [0.33, 0.061, 0.068, -0.008], [0.28, 0.057, 0.063, -0.008], [0.2, 0.052, 0.056, -0.004], [0.14, 0.048, 0.053, -0.001], [0.1, 0.044, 0.055, 0.004], [0.078, 0.041, 0.059, 0.008], [0.068, E, E]],
  PELVIS: Ring[] = [[0.857, E, E], [0.866, 0.03, 0.062], [0.884, 0.085, 0.08], [0.91, 0.15, 0.097], [0.95, 0.166, 0.11], [1.0, 0.158, 0.105], [1.035, 0.152, 0.1], [1.045, E, E]],
  // the jerkin's skirt hangs clear of the hips below the belt
  SKIRT: Ring[] = [[0.9, E, E], [0.908, 0.186, 0.124], [0.95, 0.185, 0.123], [1.0, 0.174, 0.116], [1.03, 0.168, 0.112], [1.04, E, E]],
  // fitted leather body; it widens above the armpits to carry the shoulders, then slopes up to the neck
  JERKIN: Ring[] = [[1.03, E, E], [1.038, 0.169, 0.114], [1.07, 0.169, 0.116], [1.12, 0.168, 0.118], [1.2, 0.172, 0.122, 0.003], [1.28, 0.18, 0.129, 0.005], [1.34, 0.186, 0.13, 0.006], [1.39, 0.194, 0.124, 0.004], [1.425, 0.196, 0.11, 0.002], [1.45, 0.178, 0.097], [1.47, 0.14, 0.088], [1.487, 0.105, 0.081], [1.499, 0.084, 0.078], [1.505, E, E]],
  BELT: Ring[] = [[1.02, E, E], [1.026, 0.175, 0.121], [1.05, 0.175, 0.122], [1.074, 0.174, 0.122], [1.08, E, E]],
  // cloth cowl over the shoulders; the cape hangs from under its back edge
  COWL: Ring[] = [[1.335, E, E], [1.345, 0.2, 0.148, 0.006], [1.38, 0.207, 0.144, 0.005], [1.41, 0.21, 0.135, 0.003], [1.44, 0.197, 0.119], [1.465, 0.162, 0.105], [1.485, 0.12, 0.095], [1.5, 0.097, 0.089], [1.508, E, E]],
  // loose linen sleeve, gathered into the bracer
  SLEEVE: Ring[] = [[1.462, E, E], [1.452, 0.034, 0.042], [1.43, 0.052, 0.058], [1.39, 0.059, 0.064], [1.31, 0.059, 0.063, 0.003], [1.22, 0.057, 0.06], [1.15, 0.056, 0.058], [1.105, 0.055, 0.057], [1.085, 0.046, 0.048], [1.072, E, E]],
  BRACER: Ring[] = [[1.098, E, E], [1.092, 0.056, 0.059], [1.066, 0.05, 0.053], [1.0, 0.044, 0.047], [0.94, 0.038, 0.041], [0.908, 0.0345, 0.038], [0.902, E, E]];

/** rings of a short band hugging a loft between two heights, `grow` proud of it */
export function band(rings: Ring[], y0: number, y1: number, grow: number, n = 2): Ring[] {
  const full = rings.filter((r) => r[1] > E * 2),
    at = (y: number): Ring => {
      let i = 0;
      while (i < full.length - 2 && (y - full[i + 1][0]) * (full[i + 1][0] - full[i][0]) > 0) i++;
      const a = full[i], b = full[i + 1], t = clamp((y - a[0]) / (b[0] - a[0]));
      return [y, mix(a[1], b[1], t) + grow, mix(a[2], b[2], t) + grow, mix(a[3] ?? 0, b[3] ?? 0, t)];
    },
    lip = Math.sign(y0 - y1) * 0.0025;
  return [[y0 + lip, E, E], ...Array.from({ length: n + 1 }, (_, k) => at(mix(y0, y1, k / n))), [y1 - lip, E, E]];
}

// ---- garment surfaces ----
export const trouserLeg = (side: number, bone: number): LoftOpts => ({
  ...legSkin(bone),
  x0: side * HIP_X,
  seg: 18,
  uRep: 5,
  vRep: 10,
  step: 0.02,
  shape: (y, c, s) => {
    const a = Math.atan2(s, c);
    return (
      0.0016 * (bump(1 - c, 0.02) + bump(1 + c, 0.02)) + // out- and in-seam
      0.013 * buckle((y - 0.5) * 72 + c * 0.8) * bump(y - 0.5, 0.075) * clamp(0.3 - s) + // folds behind the knee
      0.008 * buckle((y - 0.56) * 50 - Math.abs(c) * 1.5) * bump(y - 0.56, 0.085) * clamp(s) + // bagging at the knee cap
      0.006 * buckle(a * 1.5 + y * 17) * bump(y - 0.72, 0.12) + // hanging from the hip
      0.01 * buckle(y * 68 + 1.2 * Math.sin(a * 2)) * bump(y - 0.487, 0.04) + // piled up over the boot
      0.005 * bump(y - 0.478, 0.03) * (1 + 0.5 * Math.sin(a * 5 + 1)) + // bloused over the boot top
      0.01 * buckle((y + c * 0.09) * 58) * bump(y - 0.86, 0.055) * clamp(s + 0.2) + // whiskers at the hip crease
      0.002 * Math.sin(a * 3 + y * 11)
    );
  },
  shade: (y, c, s, d) => fold(d) + 0.1 * bump(y - 0.52, 0.06) * clamp(s) ** 1.5 + 0.1 * (bump(1 - c, 0.02) + bump(1 + c, 0.02)) - 0.3 * ramp(0.5, 0.45, y),
});
export const bootShaft = (side: number, bone: number): LoftOpts => ({
  ...legSkin(bone),
  x0: side * HIP_X,
  seg: 14,
  uRep: 4,
  vRep: 9,
  step: 0.022,
  shape: (y, c, s) => {
    const a = Math.atan2(s, c);
    return (
      0.0045 * Math.sin(y * 120 + 1.6 * Math.sin(a * 2 + 1)) * bump(y - 0.16, 0.07) + // slouch at the ankle
      0.002 * Math.sin(y * 95 + a) * bump(y - 0.31, 0.04) * clamp(s) + // creases on the shin
      0.0016 * bump(1 + s, 0.03) + // back seam
      0.002 * Math.sin(a * 6 + 2) * ramp(0.39, 0.44, y) // the cuff flares unevenly
    );
  },
  // the cuff shades the shaft under it; scuffed and dusty toward the sole
  shade: (y, _c, s, d) => fold(d, 50) - 0.34 * bump(y - 0.366, 0.012) + 0.16 * ramp(0.385, 0.44, y) - 0.2 * ramp(0.15, 0.07, y) + 0.1 * bump(y - 0.2, 0.06) * clamp(s),
});
export const pelvis: LoftOpts = {
  ...TORSO,
  seg: 20,
  sq: 2.3,
  uRep: 9,
  vRep: 10,
  step: 0.024,
  shape: (y, c, s) =>
    0.006 * bump(y - 0.915, 0.05) * clamp(-s) * (bump(Math.abs(c) - 0.5, 0.42) - 0.55 * bump(c, 0.12)) + // seat
    0.003 * Math.sin((y - Math.abs(c) * 0.07) * 125) * bump(y - 0.89, 0.04) * clamp(s),
  shade: (y, _c, _s, d) => fold(d) - 0.2 * ramp(0.88, 0.84, y) - 0.25 * ramp(0.9, 0.93, y),
};
// eight leather tabs: split at every quarter and eighth turn, each with a rounded lower edge
const tabs = (c: number, s: number) => Math.sin(Math.atan2(s, c) * 4);
const skirt: LoftOpts = {
  ...TORSO,
  seg: 44,
  sq: 2.3,
  uRep: 8,
  vRep: 9,
  step: 0.024,
  shape: (y, c, s) => (0.003 * Math.abs(tabs(c, s)) - 0.006 * bump(tabs(c, s), 0.14)) * ramp(1.02, 0.96, y),
  lift: (y, c, s) => 0.02 * bump(tabs(c, s), 0.3) * ramp(0.99, 0.91, y),
  shade: (y, c, s) => 1 - 0.5 * bump(tabs(c, s), 0.12) * ramp(1.02, 0.97, y) - 0.3 * ramp(1.0, 1.03, y) + 0.22 * ramp(0.93, 0.91, y) * (1 - bump(tabs(c, s), 0.3)),
};
export const jerkin: LoftOpts = {
  ...TORSO,
  seg: 28,
  sq: 2.25,
  uRep: 11,
  vRep: 12,
  step: 0.024,
  lift: (y, _c, s) => tilt(y, s),
  shape: (y, c, s) => {
    const a = Math.atan2(s, c);
    return (
      0.003 * Math.sin((y - 1.3 + Math.abs(c) * 0.13) * 115) * bump(y - 1.27, 0.07) * Math.abs(c) ** 1.5 + // pull from the armpits
      0.0025 * Math.sin(y * 95 + 2 * Math.sin(a * 2)) * bump(y - 1.125, 0.045) + // creases above the belt
      0.0035 * bump(fromFront(c, s) - 0.42, 0.3) * bump(y - 1.335, 0.07) * clamp(s) // moulded chest
    );
  },
  shade: (y, c, s, d) =>
    fold(d) -
    0.2 * ramp(1.47, 1.5, y) - // under the cowl
    0.16 * bump(y - 1.27, 0.09) * Math.abs(c) ** 4 + // tucked under the arms
    0.12 * bump(fromFront(c, s) - 0.42, 0.3) * bump(y - 1.335, 0.07) * clamp(s) - // worn where it stands proud
    0.14 * ramp(1.075, 1.045, y),
};
export const belt: LoftOpts = { ...TORSO, seg: 28, sq: 2.25, uRep: 10, vRep: 10, step: 0.016, shade: (y) => 1 - 0.32 * (bump(y - 1.034, 0.003) + bump(y - 1.066, 0.003)) };
const cowl: LoftOpts = {
  ...TORSO,
  seg: 28,
  sq: 2.2,
  uRep: 7,
  vRep: 8,
  step: 0.022,
  // the lower edge rides up over the shoulders and dips to a point on the chest
  lift: (y, c, s) => tilt(y, s) + ramp(1.46, 1.345, y) * (0.04 * (1 - Math.abs(s) ** 1.5) - 0.022 * bump(fromFront(c, s), 0.4)),
  shape: (y, c, s) => {
    const a = Math.atan2(s, c);
    return (0.0035 * Math.sin(a * 9 + 2 * Math.sin(y * 40)) + 0.0025 * Math.sin(a * 4 + 2)) * ramp(1.48, 1.4, y);
  },
  shade: (y, _c, _s, d) => fold(d, 45) - 0.28 * ramp(1.47, 1.5, y) - 0.12 * ramp(1.37, 1.345, y),
};
export const sleeve = (side: number, bone: number): LoftOpts => ({
  ...armSkin(bone),
  x0: side * SHOULDER_X,
  seg: 22,
  uRep: 4,
  vRep: 9,
  step: 0.018,
  shape: (y, c, s) => {
    const a = Math.atan2(s, c);
    return (
      sleeveFolds(y, a, s, side) +
      0.0022 * Math.sin(a * 8 + 1) * bump(y - 1.125, 0.03) + // pleats gathered into the bracer
      0.004 * bump(y - 1.115, 0.03) // the sleeve bags over the bracer's edge
    );
  },
  // shaded in the armhole and against the body
  shade: (y, c, _s, d) => fold(d, 45) - 0.2 * clamp(-c) ** 3 * ramp(1.05, 1.3, y) - 0.28 * ramp(1.4, 1.45, y) - 0.2 * ramp(1.1, 1.075, y),
});
export const bracer = (side: number, bone: number): LoftOpts => ({
  ...armSkin(bone),
  x0: side * SHOULDER_X,
  seg: 14,
  uRep: 3,
  vRep: 8,
  step: 0.022,
  // a stiffened plate along the outside of the forearm, laced shut along the inside
  shape: (y, c) => 0.0028 * clamp(c * 1.6) * bump(y - 0.995, 0.085) + 0.0014 * bump(1 + c, 0.06),
  shade: (y, c) => 0.94 + 0.16 * clamp(c * 1.6) * bump(y - 0.995, 0.085) - 0.4 * bump(1 + c, 0.06) * (0.5 + 0.5 * Math.sin(y * 330)),
});
export const neck: LoftOpts = {
  bone0: 1,
  joints: [[2, 1.54, 0.055]],
  seg: 16,
  uRep: 5,
  vRep: 12,
  step: 0.024,
  lift: (y, _c, s) => -0.02 * s * ramp(1.54, 1.47, y),
  shape: (y, c, s) => {
    const front = fromFront(c, s); // 0 at the throat, PI at the nape
    return (
      0.0038 * bump(y - 1.553, 0.013) * bump(front, 0.3) + // larynx
      0.003 * bump(front - mix(0.3, 1.45, ramp(1.47, 1.62, y)), 0.24) + // sternomastoid running from ear to collarbone
      0.002 * bump(front - PI, 0.5) * ramp(1.56, 1.48, y) // trapezius at the nape
    );
  },
  // the jaw shades the top of the throat, the scarf its base
  shade: (y, _c, s) => {
    const jaw = ramp(1.55, 1.61, y) * clamp(0.5 + s), wrap = 0.3 * ramp(1.56, 1.52, y);
    return [1 - 0.24 * jaw - wrap, 1 - 0.3 * jaw - wrap, 1 - 0.32 * jaw - wrap];
  },
};

// ---- details that lie on a garment surface ----
export type Surface = ReturnType<typeof loftSurface>;
/** a pillowed patch on a loft surface between two heights and two angles */
export function patch(
  surface: Surface,
  [y0, y1]: [number, number],
  [a0, a1]: [number, number],
  nu: number,
  nv: number,
  offset: number,
  shade: (u: number, v: number, i: number, j: number) => Shade = () => 1,
  skew = 0,
) {
  return grid(
    nu,
    nv,
    (u, v, i, j) => {
      const edge = Math.min(1, 6 * Math.min(u, 1 - u, v, 1 - v) + 0.25);
      return { p: surface(mix(y0, y1, v), mix(a0, a1, u) + skew * (v - 0.5), offset * edge), uv: [u * (a1 - a0) * 2, v * (y1 - y0) * 8], c: shade(u, v, i, j) };
    },
    { flip: true },
  );
}
/** a raised, stitched seam running up a surface */
const seam = (surface: Surface, ys: [number, number], a: number, width = 0.013, shade = 1.08) =>
  patch(surface, ys, [a - width, a + width], 2, 26, 0.0018, (_u, _v, i) => (i === 1 ? shade : 0.5));

export interface Frame {
  p: Vector3;
  n: Vector3;
  t: Vector3;
  side: Vector3;
}
/** a frame on a loft surface: n out of it, t around it, side up along it */
export function frameAt(surface: Surface, y: number, a: number, lift = 0): Frame {
  return { p: new Vector3(...surface(y, a, lift)), n: new Vector3(Math.cos(a), 0, Math.sin(a)), t: new Vector3(-Math.sin(a), 0, Math.cos(a)), side: new Vector3(0, 1, 0) };
}
export const shift = (f: Frame, across: number, along: number): Frame => ({ ...f, p: f.p.clone().addScaledVector(f.side, across).addScaledVector(f.t, along) });

/** a flat bevelled strap following surface points; returns the frames so hardware can be mounted on it */
export function strap(points: { p: Vector3; n: Vector3 }[], width: number, thick: number, shade: Shade) {
  const frames: Frame[] = points.map(({ p, n }, i) => {
    const t = points[Math.min(points.length - 1, i + 1)].p.clone().sub(points[Math.max(0, i - 1)].p).normalize(),
      side = new Vector3().crossVectors(t, n).normalize();
    return { p, n, t, side };
  });
  const across: [number, number][] = [[-0.5, 0], [-0.42, 1], [0.42, 1], [0.5, 0]];
  const geo = grid(
    3,
    frames.length - 1,
    (_u, v, i, j) => {
      const f = frames[j], [w, h] = across[i], p = f.p.clone().addScaledVector(f.side, w * width).addScaledVector(f.n, h * thick);
      return { p: [p.x, p.y, p.z], uv: [(w + 0.5) * 0.5, v * frames.length * 0.12], c: typeof shade === "number" ? shade * (h ? 1 : 0.6) : shade };
    },
  );
  return { geo, frames };
}

const _basis = new Matrix4();
/** move a primitive onto a frame: local x across (up the surface), y along, z out of the surface */
export function mount(geo: BufferGeometry, f: Frame, lift = 0, shade: Shade = 1) {
  _basis.makeBasis(f.side, f.t, f.n).setPosition(f.p.clone().addScaledVector(f.n, lift));
  return G(geo.applyMatrix4(_basis), [0, 0, 0], [0, 0, 0], [1, 1, 1], shade);
}
/** a rectangular buckle with its prong */
export const buckleOn = (f: Frame, across: number, along: number, bar = 0.004, lift = 0.005) => [
  ...[-1, 1].map((s) => mount(new BoxGeometry(bar, along + bar, bar * 1.25), shift(f, (s * across) / 2, 0), lift)),
  ...[-1, 1].map((s) => mount(new BoxGeometry(across, bar, bar * 1.25), shift(f, 0, (s * along) / 2), lift)),
  mount(new BoxGeometry(bar * 0.75, along, bar), f, lift + bar * 0.5),
];

function clothedArm(side: number, bone: number) {
  const arm = bracer(side, bone), armAt = loftSurface(BRACER, arm);
  const outer = side > 0 ? 0 : PI, turn = side > 0 ? 1 : -1;
  const bands = [[1.094, 1.082], [0.92, 0.906]].map(([top, bottom]) =>
    loft(band(BRACER, top, bottom, 0.0016), { ...arm, shade: () => 1.12 }));
  const fittings: BufferGeometry[] = [];
  for (const y of [1.04, 0.955]) {
    bands.push(loft(band(BRACER, y + 0.007, y - 0.007, 0.002), { ...arm, shade: () => 0.82 }));
    fittings.push(...buckleOn(frameAt(armAt, y, outer + turn * 0.75, 0.002), 0.017, 0.015, 0.003, 0.003));
  }
  for (const y of [1.018, 0.997, 0.976]) {
    fittings.push(G(new SphereGeometry(0.0036, 8, 6), armAt(y, outer + turn * 0.1, 0.0015)));
  }
  return {
    sleeve: loft(SLEEVE, sleeve(side, bone)),
    leather: loft(BRACER, arm),
    bands,
    fittings: fittings.map((geometry) => skinBy(geometry, armSkin(bone))),
  };
}

// ---- shalwar kameez: a plain long shirt with full sleeves and loose trousers gathered at the ankle ----
/** the cap of a sleeve or a bare shoulder carries on the slope of the neck instead of standing up from it */
export const capSlope = (y: number, c: number) => -(0.004 + 0.007 * c) * ramp(1.39, 1.44, y);
export const KAMEEZ_SLEEVE: Ring[] = [[1.449, E, E], [1.443, 0.036, 0.044], [1.43, 0.054, 0.06], [1.39, 0.061, 0.066], [1.31, 0.059, 0.063, 0.003], [1.22, 0.057, 0.061, 0.002], [1.13, 0.054, 0.058], [1.04, 0.052, 0.055], [0.95, 0.049, 0.052], [0.9, 0.047, 0.05], [0.893, E, E]],
  COLLAR: Ring[] = [[1.478, E, E], [1.482, 0.088, 0.082, -0.004], [1.505, 0.078, 0.073, -0.004], [1.53, 0.073, 0.068, -0.004], [1.534, E, E]],
  SHALWAR: Ring[] = [[0.985, E, E], [0.965, 0.07, 0.082], [0.9, 0.09, 0.108], [0.78, 0.095, 0.112, 0.003], [0.6, 0.092, 0.106, 0.004], [0.42, 0.086, 0.098], [0.26, 0.08, 0.09, -0.004], [0.15, 0.07, 0.078, -0.002], [0.1, 0.052, 0.062, 0], [0.078, 0.05, 0.06, 0.002], [0.07, E, E]];
let KAMEEZ: Partial<Record<BodyMat, BufferGeometry>> | null = null;
/** Replaces the armoured outfit; whatever body part is missing here is not worn at all. */
export function kameezBody() {
  if (KAMEEZ) return KAMEEZ;
  const drape = (shape: LoftOpts, folds: number): LoftOpts => ({ ...shape, seg: 20, shape: (y, c, s) => folds * Math.sin(Math.atan2(s, c) * 6 + y * 5) * ramp(0.95, 0.7, y) + 0.003 * Math.sin(y * 70 + c * 3), shade: (_y, _c, _s, d) => fold(d) });
  return (KAMEEZ = {
    jerkin: merged([loft(JERKIN, { ...jerkin, shade: (_y, c, s, d) => fold(d) - 0.4 * bump(fromFront(c, s), 0.035) * clamp(s) }), loft(COLLAR, { ...jerkin, shape: undefined, shade: () => 1.05 })]),
    shirt: merged(LIMBS.map(([side, arm]) => loft(KAMEEZ_SLEEVE, { ...sleeve(side, arm), lift: capSlope, shade: (_y, _c, _s, d) => fold(d) }))),
    trousers: merged([loft(PELVIS, pelvis), ...LIMBS.map(([side, , leg]) => loft(SHALWAR, drape(trouserLeg(side, leg), 0.006)))]),
    skin: body().skin,
  });
}

const viewSleeves = new Map<number, ReturnType<typeof wristSleeve>>();
function wristSleeve(side: -1 | 1) {
  const arm = clothedArm(side, side < 0 ? 3 : 6);
  const fromWrist = (geometry: BufferGeometry) => geometry.translate(-side * SHOULDER_X, -0.87, 0);
  return {
    sleeve: fromWrist(arm.sleeve),
    leather: fromWrist(arm.leather),
    bands: fromWrist(merged(arm.bands)),
    fittings: fromWrist(merged(arm.fittings)),
  };
}

export function firstPersonSleeve(side: -1 | 1) {
  const cached = viewSleeves.get(side);
  if (cached) return cached;
  const geometry = wristSleeve(side);
  viewSleeves.set(side, geometry);
  return geometry;
}

/** a belt pouch: a soft box with a flap and a button */
export function pouch(f: Frame, w: number, h: number, d: number) {
  return {
    leather: [
      mount(mergeVertices(new RoundedBoxGeometry(h, w, d, 1, d * 0.38)), f, d / 2 - 0.004, 0.74),
      mount(mergeVertices(new RoundedBoxGeometry(h * 0.52, w * 1.06, d, 1, d * 0.38)), shift(f, h * 0.27, 0), d / 2 - 0.001, 0.98),
      mount(new BoxGeometry(0.07, 0.014, 0.004), shift(f, h * 0.56, 0), 0.004, 0.85), // belt loop
    ],
    metal: [mount(new SphereGeometry(0.0055, 8, 6), shift(f, h * 0.06, 0), d + 0.0005)],
  };
}

/** layered leather pauldron for the -x shoulder: a dome and two lames, riveted at the ends */
export function pauldron() {
  // a dome seated on the shoulder and two lames wrapping the outside of the upper arm; `phi` runs
  // round the arm from the back, through the outside (0), to the front
  const CX = -SHOULDER_X - 0.012, SPAN = 3.4;
  type Plate = (u: number, v: number) => [number, number, number];
  const around = (r: number, y: number, phi: number): [number, number, number] => [CX - r * Math.cos(phi), y, r * 1.1 * Math.sin(phi)];
  const dome: Plate = (u, v) => {
    const th = mix(0.002, 1.42, v), span = mix(TAU, SPAN + 0.2, ramp(0.2, 0.65, v));
    return around(0.087 * Math.sin(th), 1.407 + 0.062 * Math.cos(th), (u - 0.5) * span);
  };
  // each lame starts tucked under the plate above, bellies out and droops to a rounded point
  const lame = (r0: number, r1: number, y0: number, y1: number): Plate => (u, v) => {
    const phi = (u - 0.5) * SPAN;
    return around(mix(r0, r1, v) + 0.006 * Math.sin(PI * v), mix(y0, y1, v) - 0.016 * v * Math.cos(phi), phi);
  };
  const shapes = [dome, lame(0.07, 0.085, 1.428, 1.352), lame(0.066, 0.08, 1.37, 1.292)];
  // every plate has an outer face and a dark lining, so a raised arm never shows through it
  const plates = shapes.flatMap((at, k) =>
    [true, false].map((flip) =>
      grid(
        14,
        5,
        (u, v) => ({
          p: at(u, v),
          uv: [u * 3, v * 1.2],
          // shaded where it tucks under the plate above, worn pale toward the lip
          c: flip ? (k && v < 0.3 ? 0.5 : 0.92) + 0.22 * ramp(0.7, 1, v) + 0.12 * bump(u - 0.5, 0.12) * (1 - v) : 0.4,
        }),
        { flip },
      ),
    ),
  );
  // rolled edge along every lip
  const edges = shapes.map((at) =>
    tube(Array.from({ length: 17 }, (_, i) => new Vector3(...at(i / 16, 1))), { seg: 5, up: new Vector3(0, 1, 0), radius: () => 0.0034, vRep: 6, shade: () => 1.15 }),
  );
  const rivets = shapes.flatMap((at, k) => (k ? [0.07, 0.93] : [0.2, 0.35, 0.5, 0.65, 0.8]).map((u) => G(new SphereGeometry(0.0046, 8, 6), at(u, k ? 0.62 : 0.86))));
  return { plates, edges, rivets };
}
/** the skirt's tabs are carried part of the way by the thigh under them, so a raised knee lifts them */
function tabsFollowThighs(geo: BufferGeometry) {
  const p = geo.getAttribute("position"), si = geo.getAttribute("skinIndex"), sw = geo.getAttribute("skinWeight");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), share = 0.6 * ramp(1.0, 0.92, p.getY(i)) * clamp(Math.abs(x) / 0.045);
    for (let k = 0; k < 3; k++) sw.setComponent(i, k, sw.getComponent(i, k) * (1 - share));
    si.setComponent(i, 3, x < 0 ? 9 : 12);
    sw.setComponent(i, 3, share);
  }
  return geo;
}

// ---- layers ----
// the hemisphere above a point: sideways, sideways, up, weight; four numbers a ray
const RAYS = Float64Array.from([[0, 0, 1], ...Array.from({ length: 4 }, (_, i) => [0.8, (i * TAU) / 4, 0.7]), ...Array.from({ length: 4 }, (_, i) => [1.2, ((i + 0.5) * TAU) / 4, 0.36])].flatMap(([t, a, w]) => [Math.sin(t!) * Math.cos(a!), Math.sin(t!) * Math.sin(a!), Math.cos(t!), w!])),
  WEIGHT = RAYS.reduce((sum, v, i) => sum + (i % 4 === 3 ? v : 0), 0), REACH = [0.007, 0.018, 0.036], NX = 76, NY = 176, NZ = 60;
let cells: [Uint8Array, Uint8Array] | null = null;
/**
 * What is worn over something else shades it: a baked contact shadow in the vertex colours under collars, vests and belts and
 * between the legs. Cloth of the trunk that lies buried under another layer is dropped, so it can never poke through.
 * Everything is counted into cells of a centimetre, two pieces to a cell; plain loops, because it runs when somebody new comes into sight.
 */
export function layered(pieces: readonly BufferGeometry[], keep: (piece: BufferGeometry) => boolean = () => false) {
  const [A, B] = (cells ??= [new Uint8Array(NX * NY * NZ), new Uint8Array(NX * NY * NZ)]);
  A.fill(0); B.fill(0);
  // 0 the trunk and legs, 1 and 2 the arms: they move, so they shade the trunk only at the armhole
  const limb = pieces.map((g) => { const b = g.getAttribute("skinIndex").getX(g.getAttribute("position").count >> 1); return b >= 3 && b <= 5 ? 1 : b >= 6 && b <= 8 ? 2 : 0; }),
    // buttons and cords are too small to shade what this grid can resolve
    small = pieces.map((g) => g.index!.count < 420);
  for (let n = 0; n < pieces.length; n++) {
    if (small[n]) continue;
    const p = pieces[n]!.getAttribute("position").array, index = pieces[n]!.index!.array, id = n + 1;
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t]! * 3, b = index[t + 1]! * 3, c = index[t + 2]! * 3, ax = p[a]! * 100 + NX / 2, ay = p[a + 1]! * 100, az = p[a + 2]! * 100 + NZ / 2,
        ux = p[b]! * 100 + NX / 2 - ax, uy = p[b + 1]! * 100 - ay, uz = p[b + 2]! * 100 + NZ / 2 - az, vx = p[c]! * 100 + NX / 2 - ax, vy = p[c + 1]! * 100 - ay, vz = p[c + 2]! * 100 + NZ / 2 - az,
        steps = Math.ceil(Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz))) || 1;
      for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
        const u = i / steps, v = j / steps, x = (ax + ux * u + vx * v) | 0, y = (ay + uy * u + vy * v) | 0, z = (az + uz * u + vz * v) | 0;
        if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ) continue;
        const at = (y * NZ + z) * NX + x;
        if (!A[at]) A[at] = id; else if (A[at] !== id) B[at] = id;
      }
    }
  }
  for (let n = 0; n < pieces.length; n++) {
    if (small[n]) continue;
    const g = pieces[n]!, p = g.getAttribute("position").array, nr = g.getAttribute("normal").array, c = g.getAttribute("color").array, count = p.length / 3, hidden = new Uint8Array(count), me = limb[n]!;
    let buried = false;
    for (let i = 0; i < count; i++) {
      const o = i * 3, x = p[o]! * 100 + NX / 2, y = p[o + 1]! * 100, z = p[o + 2]! * 100 + NZ / 2, nx = nr[o]!, ny = nr[o + 1]!, nz = nr[o + 2]!, near = y > 131,
        // any two directions across the normal
        flat = Math.sqrt(nx * nx + nz * nz) || 1, tx = -nz / flat, tz = nx / flat, bx = ny * tz, by = nz * tx - nx * tz, bz = -ny * tx;
      let dark = 0, blocked = 0;
      for (let r = 0; r < RAYS.length; r += 4) {
        const rx = RAYS[r]!, ry = RAYS[r + 1]!, rz = RAYS[r + 2]!, dx = (tx * rx + bx * ry + nx * rz) * 100, dy = (by * ry + ny * rz) * 100, dz = (tz * rx + bz * ry + nz * rz) * 100;
        for (let k = 0; k < 3; k++) {
          const d = REACH[k]!, cx = (x + dx * d) | 0, cy = (y + dy * d) | 0, cz = (z + dz * d) | 0;
          if (cx < 0 || cy < 0 || cz < 0 || cx >= NX || cy >= NY || cz >= NZ) break;
          const at = (cy * NZ + cz) * NX + cx, one = A[at]!, two = B[at]!;
          if (!((one && one !== n + 1 && (near || limb[one - 1] === me)) || (two && two !== n + 1 && (near || limb[two - 1] === me)))) continue;
          dark += RAYS[r + 3]! * (1 - k * 0.25);
          blocked++;
          break;
        }
      }
      if (!blocked) continue;
      const shade = 0.66 * (dark / WEIGHT);
      c[o] = c[o]! * (1 - shade); c[o + 1] = c[o + 1]! * (1 - shade * 1.05); c[o + 2] = c[o + 2]! * (1 - shade * 1.1);
      if (blocked * 4 === RAYS.length && !me && y > 103) { hidden[i] = 1; buried = true; }
    }
    if (!buried || keep(g)) continue;
    const index = g.index!.array, kept: number[] = [];
    for (let t = 0; t < index.length; t += 3) if (!(hidden[index[t]!] && hidden[index[t + 1]!] && hidden[index[t + 2]!])) kept.push(index[t]!, index[t + 1]!, index[t + 2]!);
    if (kept.length) g.setIndex(kept);
  }
}
/** geometries of one material in one piece; those without the hem distances of outfit-cuts get "no hem near" */
export function sewn(list: BufferGeometry[]) {
  for (const g of list) {
    // where a tube closes, both ends must be the very same point, or the simplifier tears a crack there
    const p = g.getAttribute("position").array;
    for (let i = 0; i < p.length; i++) p[i] = Math.round(p[i]! * 1e6) / 1e6;
    if (g.hasAttribute("seam")) continue;
    const none = new Uint16Array(g.getAttribute("position").count * 4);
    for (let i = 3; i < none.length; i += 4) none[i] = 65535;
    g.setAttribute("seam", new BufferAttribute(none, 4, true));
  }
  return merged(list);
}

export type BodyMat = "skin" | "trousers" | "shirt" | "jerkin" | "mantle" | "metal" | "strap" | "boot";
let BODY: Record<BodyMat, BufferGeometry> | null = null;

export function body() {
  if (BODY) return BODY;
  const jerkinAt = loftSurface(JERKIN, jerkin), skirtAt = loftSurface(SKIRT, skirt), beltAt = loftSurface(BELT, belt), cowlAt = loftSurface(COWL, cowl),
    torso = (g: BufferGeometry) => skinBy(g, TORSO),
    v3 = (p: [number, number, number]) => new Vector3(...p);
  // every list holds skinned pieces of one material
  const leather: BufferGeometry[] = [loft(JERKIN, jerkin), tabsFollowThighs(loft(SKIRT, skirt))],
    straps: BufferGeometry[] = [loft(BELT, belt)],
    metal: BufferGeometry[] = [],
    linen: BufferGeometry[] = [],
    cloth: BufferGeometry[] = [loft(COWL, cowl)],
    boots: BufferGeometry[] = [];

  // ---- jerkin: panel seams, and a front opening laced over the shirt ----
  for (const d of [0.6545, 2.487]) for (const side of [-1, 1]) leather.push(torso(seam(jerkinAt, [1.06, 1.38], FRONT + side * d)));
  for (const side of [-1, 1]) leather.push(torso(seam(jerkinAt, [1.08, 1.39], FRONT + side * 0.052, 0.012, 1.15)));
  linen.push(torso(patch(jerkinAt, [1.08, 1.39], [FRONT - 0.045, FRONT + 0.045], 2, 26, 0.0006, () => 0.7)));
  const rows = Array.from({ length: 7 }, (_, i) => 1.1 + i * 0.038), spread = 0.09;
  rows.forEach((y, i) => {
    for (const side of [-1, 1]) {
      metal.push(torso(G(new SphereGeometry(0.0042, 8, 6), jerkinAt(y, FRONT + side * spread, 0.0028), [0, 0, 0], [1, 1, 0.5])));
      if (i === rows.length - 1) continue;
      const pts = [jerkinAt(y, FRONT + side * spread, 0.0042), jerkinAt((y + rows[i + 1]) / 2, FRONT, side > 0 ? 0.0068 : 0.0046), jerkinAt(rows[i + 1], FRONT - side * spread, 0.0042)];
      straps.push(torso(tube(smoothPath(pts.map(v3), 3), { seg: 5, radius: () => 0.0017, caps: false, shade: () => 1.3 })));
    }
  });
  // a brass stud on every tab of the skirt
  for (let k = 0; k < 8; k++) metal.push(torso(G(new SphereGeometry(0.005, 8, 6), skirtAt(0.94, PI / 8 + (k * PI) / 4, 0.0035))));

  // ---- belt: buckle, keeper, the hanging tail and two pouches ----
  const buckleAt = frameAt(beltAt, 1.05, FRONT);
  metal.push(...buckleOn(buckleAt, 0.058, 0.05, 0.0045).map(torso));
  straps.push(torso(mount(new BoxGeometry(0.054, 0.009, 0.004), shift(buckleAt, 0, 0.05), 0.003, 0.8)));
  const tail = [beltAt(1.05, FRONT + 0.33, 0.004), beltAt(1.03, FRONT + 0.37, 0.007), skirtAt(0.995, FRONT + 0.39, 0.008), skirtAt(0.955, FRONT + 0.4, 0.006)];
  straps.push(torso(tube(smoothPath(tail.map(v3), 4), { seg: 6, up: new Vector3(Math.cos(FRONT + 0.37), 0, Math.sin(FRONT + 0.37)), radius: () => [0.0018, 0.0115], vRep: 2, shade: () => 0.95 })));
  for (const [a, w, h, d] of [[FRONT - 0.82, 0.072, 0.078, 0.036], [FRONT + 0.98, 0.054, 0.06, 0.03]]) {
    const bag = pouch(frameAt(skirtAt, 0.985, a), w, h, d);
    straps.push(...bag.leather.map(torso));
    metal.push(...bag.metal.map(torso));
  }

  // ---- sword strap: over one shoulder, across the chest, round the far side of the waist and up the back ----
  const keys: [number, number][] = [[1.489, 0.3], [1.44, 0.8], [1.36, 1.3], [1.27, 1.8], [1.18, 2.35], [1.11, 2.9], [1.095, 3.4], [1.12, 3.95], [1.21, 4.5], [1.31, 5.0], [1.4, 5.5], [1.458, 6.05], [1.489, TAU + 0.3]],
    loop = [keys[keys.length - 2], ...keys, keys[1]].map(([y, a], i, all) => new Vector3(y, a + (i === 0 ? -TAU : i === all.length - 1 ? TAU : 0), 0)),
    path = smoothPath(loop, 6).slice(6, -6),
    baldric = strap(
      path.map((k) => {
        const sink = mix(0.004, -0.012, ramp(1.33, 1.39, k.x)); // it passes under the cowl
        return { p: v3(jerkinAt(k.x, k.y, sink)), n: v3(jerkinAt(k.x, k.y, sink + 0.03)).sub(v3(jerkinAt(k.x, k.y, sink))).normalize() };
      }),
      0.034,
      0.0035,
      1,
    ),
    clasp = baldric.frames[Math.round(baldric.frames.length * 0.27)];
  straps.push(torso(baldric.geo), torso(mount(new BoxGeometry(0.04, 0.008, 0.004), baldric.frames[Math.round(baldric.frames.length * 0.33)], 0.004, 0.75)));
  metal.push(...buckleOn(clasp, 0.04, 0.032).map(torso));

  // ---- cowl and scarf: two rolls wound round the neck, knotted at the front with the ends hanging ----
  const roll = (y: number, rx: number, rz: number, ra: number, rb: number, seed: number) =>
    tube(
      Array.from({ length: 41 }, (_, i) => {
        const a = (i / 40) * TAU;
        return new Vector3(Math.cos(a) * rx, y + tilt(1.49, Math.sin(a)) + 0.004 * Math.sin(a * 3 + seed), Math.sin(a) * rz - 0.003);
      }),
      {
        seg: 10,
        up: new Vector3(0, 1, 0),
        caps: false,
        uRep: 3,
        vRep: 12,
        radius: (t) => {
          const k = 1 + 0.1 * Math.sin(t * TAU * 4 + seed);
          return [ra * k, rb * (2 - k)];
        },
        shade: (t, a) => 0.86 + 0.14 * Math.sin(a * 3 + t * TAU * 6 + seed),
      },
    );
  cloth.push(torso(roll(1.492, 0.087, 0.083, 0.018, 0.021, 0)), torso(roll(1.521, 0.078, 0.075, 0.014, 0.017, 2)));
  cloth.push(torso(G(new SphereGeometry(0.02, 12, 10), [-0.046, 1.466, 0.09], [0, 0, 0.3], [1.15, 0.9, 0.8], 0.92)));
  for (const [da, end, half] of [[0.3, 1.285, 0.019], [0.17, 1.3, 0.015]]) {
    const pts = [[-0.046, 1.462, 0.096] as [number, number, number], cowlAt(1.44, FRONT + da, 0.009), cowlAt(1.4, FRONT + da + 0.03, 0.008), cowlAt(1.365, FRONT + da + 0.05, 0.008), jerkinAt(end, FRONT + da + 0.06, 0.009)];
    cloth.push(torso(tube(smoothPath(pts.map(v3), 4), { seg: 6, up: new Vector3(-0.3, 0, 1).normalize(), radius: (t) => [0.0028, mix(0.011, half, ramp(0, 0.5, t))], vRep: 3, shade: (t) => 0.9 + 0.1 * Math.sin(t * 9) })));
  }
  // cape brooch: a brass disc set with a stone
  const brooch = frameAt(cowlAt, 1.4, FRONT - 0.4, 0.002);
  brooch.n = v3(cowlAt(1.4, FRONT - 0.4, 0.03)).sub(brooch.p).normalize(); // it lies on the slope of the shoulder
  brooch.side = new Vector3().crossVectors(brooch.t, brooch.n).normalize();
  metal.push(torso(mount(new CylinderGeometry(0.015, 0.017, 0.005, 20).rotateX(PI / 2), brooch, 0.005)), torso(mount(new SphereGeometry(0.0075, 12, 8), brooch, 0.008, [1.5, 0.22, 0.2])));

  // ---- limbs ----
  const armour = pauldron();
  leather.push(...armour.plates.map((g) => skinBy(g, armSkin(3))));
  straps.push(...armour.edges.map((g) => skinBy(g, armSkin(3))));
  metal.push(...armour.rivets.map((g) => skinBy(g, armSkin(3))));
  const legs: BufferGeometry[] = [loft(PELVIS, pelvis)];
  for (const [side, armBone, legBone] of LIMBS) {
    const arm = clothedArm(side, armBone);
    linen.push(arm.sleeve);
    leather.push(arm.leather);
    straps.push(...arm.bands);
    metal.push(...arm.fittings);

    const outer = side > 0 ? 0 : PI, turn = side > 0 ? 1 : -1;
    const shaft = bootShaft(side, legBone), shaftAt = loftSurface(BOOT, shaft), onLeg = (g: BufferGeometry) => skinBy(g, legSkin(legBone));
    legs.push(loft(LEG, trouserLeg(side, legBone)));
    boots.push(loft(BOOT, shaft));
    for (const y of [0.292, 0.128]) {
      straps.push(loft(band(BOOT, y + 0.009, y - 0.009, 0.0024), { ...shaft, shade: () => 0.9 }));
      metal.push(...buckleOn(frameAt(shaftAt, y, outer + turn * 0.8, 0.0024), 0.022, 0.019, 0.0035, 0.004).map(onLeg));
    }
  }

  const throat = loft(NECK, neck);
  layered([throat, ...legs, ...linen, ...leather, ...cloth, ...metal, ...straps, ...boots], (g) => g === throat);
  return (BODY = {
    skin: throat,
    trousers: sewn(legs),
    shirt: sewn(linen),
    jerkin: sewn(leather),
    mantle: sewn(cloth),
    metal: sewn(metal),
    strap: sewn(straps),
    boot: sewn(boots),
  });
}
