// Rigid pieces of the hero that ride on a single bone: hands (with a fist morph), boot feet, sword and scabbard.
import { BoxGeometry, type BufferGeometry, Matrix4, Quaternion, SphereGeometry, Vector3 } from "three";
import { G, PI, TAU, clamp, grid, merged, mirrorX, mix, sm, smoothPath, tube, type RGB, type V3 } from "./avatar-geo";

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
const pow = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;

// =============================================================================================
// Hands. Built for the +x arm hanging at rest: fingers point down, the palm faces the thigh (-x)
// and the thumb leads (+z). `curl` 0 is a relaxed hand, 1 a closed fist; both share one topology
// so the fist is a morph target.
// =============================================================================================
// [z across the knuckles, knuckle height, length, radius]
const FINGERS: [number, number, number, number][] = [[0.0278, -0.088, 0.071, 0.0092], [0.0093, -0.092, 0.079, 0.0095], [-0.0093, -0.089, 0.074, 0.009], [-0.0268, -0.081, 0.058, 0.0079]];
const SKIN: RGB = [1, 1, 1], BLUSH: RGB = [1, 0.88, 0.86], NAIL: RGB = [1.1, 0.96, 0.93], PALM: RGB = [1.04, 0.95, 0.93], BETWEEN: RGB = [0.8, 0.7, 0.67];

/** piecewise-linear lookup through [key, value] pairs (keys descending) */
const keyed = (keys: [number, number][]) => (y: number) => {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] > y) i++;
  const [y0, v0] = keys[i], [y1, v1] = keys[i + 1];
  return mix(v0, v1, sm((y - y0) / (y1 - y0)));
};

function digit(points: Vector3[], radius: number, up: Vector3, joints: number[], detailed: boolean, base = 0) {
  const path = smoothPath(points, 3);
  return tube(path, {
    seg: detailed ? 12 : 8,
    up,
    uRep: 2,
    vRep: 4,
    // slightly flat, knuckles a touch thicker, tapering to the fingertip; `base` swells the root (the ball of the thumb)
    radius: (t) => {
      const r = radius * mix(1.04, 0.8, t) * (1 + 0.07 * Math.max(...joints.map((j) => Math.exp(-(((t - j) / 0.05) ** 2))))) * (1 + base * clamp(1 - t / 0.42) ** 1.5);
      return [r * (t > 0.86 ? 0.84 : 0.93), r];
    },
    shade: (t, a) => {
      const dorsal = Math.cos(a);
      if (t > 0.83 && dorsal > 0.5) return NAIL;
      if (dorsal < -0.2) return PALM;
      if (dorsal < 0.35) return BETWEEN; // the sides, shaded by the neighbouring fingers
      return joints.some((j) => Math.abs(t - j) < 0.05) ? BLUSH : SKIN;
    },
  });
}

function handPose(curl: number, detailed: boolean) {
  const parts: BufferGeometry[] = [];
  // wrist and palm in one piece (the wrist runs up inside the cuff): round at the wrist, narrowest at
  // its crease, then broad and flat out to the knuckles
  const PALM_Y = [0.066, 0.05, 0.034, 0.02, 0.008, -0.004, -0.016, -0.028, -0.04, -0.052, -0.064, -0.074, -0.082],
    thickness = keyed([[0.07, 0.0205], [0.02, 0.02], [0, 0.0185], [-0.03, 0.0165], [-0.06, 0.013], [-0.074, 0.0118], [-0.082, 0.0106]]),
    halfWidth = keyed([[0.07, 0.0285], [0.03, 0.028], [0.01, 0.0272], [-0.012, 0.032], [-0.035, 0.038], [-0.06, 0.0402], [-0.074, 0.039], [-0.082, 0.0355]]),
    last = PALM_Y.length - 1,
    yAt = (t: number) => PALM_Y[Math.round(t * last)];
  parts.push(
    tube(PALM_Y.map((y) => v3(y < -0.03 ? 0.001 : 0, y, y < 0 && y > -0.07 ? 0.002 : 0)), {
      seg: 16,
      up: v3(1, 0, 0),
      uRep: 5,
      vRep: 6,
      radius: (t) => [thickness(yAt(t)), halfWidth(yAt(t))],
      shade: (_t, a) => (Math.cos(a) < -0.15 ? PALM : SKIN),
    }),
    // pads at the base of the thumb and along the outer edge
    G(new SphereGeometry(1, 12, 10), [-0.011, -0.032, 0.019], [0.25, 0, 0], [0.012, 0.026, 0.0125], PALM),
    G(new SphereGeometry(1, 10, 8), [-0.008, -0.042, -0.027], [0, 0, 0], [0.009, 0.029, 0.012], PALM),
  );
  FINGERS.forEach(([z, y, len, radius], i) => {
    // the outer fingers curl a little more than the index, as a resting hand does
    const bends = [mix(0.26 + i * 0.06, 1.38, curl), mix(0.4 + i * 0.07, 1.68, curl), mix(0.24 + i * 0.03, 0.95, curl)],
      splay = mix((1.5 - i) * 0.055, 0, curl), pts = [v3(0.001, y + 0.014, z), v3(0.001, y, z)];
    let angle = 0, at = pts[1];
    [0.44, 0.31, 0.25].forEach((share, k) => {
      angle += bends[k];
      const dir = v3(-Math.sin(angle), -Math.cos(angle), splay * (k === 0 ? 1 : 0.4)).normalize(), end = at.clone().addScaledVector(dir, len * share);
      pts.push(at.clone().lerp(end, 0.5), end);
      at = end;
    });
    const total = len + 0.014, j1 = 0.014 / total, j2 = (0.014 + len * 0.44) / total, j3 = (0.014 + len * 0.75) / total;
    parts.push(digit(pts, radius, v3(1, 0, 0), [j1, j2, j3], detailed));
  });
  // thumb: lies along the index finger at rest, wraps across the fingers in a fist
  const dirs: V3[][] = [
    [[-0.2, -0.72, 0.66], [-0.2, -0.93, 0.3], [-0.24, -0.96, 0.1]],
    detailed
      ? [[-0.52, -0.74, 0.42], [-0.62, -0.69, -0.39], [0.34, -0.76, -0.53]]
      : [[-0.55, -0.5, 0.67], [-0.92, -0.38, -0.05], [-0.55, -0.45, -0.7]],
  ],
    thumb = [v3(-0.006, -0.022, 0.02)];
  [0.037, 0.03, 0.025].forEach((len, k) => {
    const d = v3(...dirs[0][k]).normalize().lerp(v3(...dirs[1][k]).normalize(), curl).normalize(), from = thumb[thumb.length - 1], end = from.clone().addScaledVector(d, len);
    thumb.push(from.clone().lerp(end, 0.5), end);
  });
  parts.push(digit(thumb, 0.0098, v3(0.5, 0, 1).normalize(), [0.41, 0.73], detailed, 0.4));
  return merged(parts);
}

const handModels = new Map<boolean, [BufferGeometry, BufferGeometry]>();
/** [-x hand, +x hand]; morph target 0 closes each into a fist */
export function hands(detailed = false): [BufferGeometry, BufferGeometry] {
  const cached = handModels.get(detailed);
  if (cached) return cached;
  const open = handPose(0, detailed), fist = handPose(1, detailed);
  open.morphAttributes.position = [fist.getAttribute("position")];
  open.morphAttributes.normal = [fist.getAttribute("normal")];
  const models: [BufferGeometry, BufferGeometry] = [mirrorX(open), open];
  handModels.set(detailed, models);
  return models;
}

// =============================================================================================
// Boot feet, in foot-bone space: the ankle is the origin, the ground is GROUND below it. The
// skinned shaft of the boot (avatar-body) comes down over the collar.
// =============================================================================================
export const GROUND = -0.0635;
const HEEL = -0.078, TOE = 0.2;
const shoeZ = (s: number) => mix(HEEL, TOE, s),
  halfWidth = (s: number) =>
    s < 0.12 ? 0.034 * Math.sqrt(1 - (1 - s / 0.12) ** 2) : s < 0.7 ? mix(0.034, 0.047, sm((s - 0.38) / 0.3)) : 0.047 * Math.max(0, 1 - ((s - 0.7) / 0.3) ** 2.6) ** (1 / 2.2),
  // the ball of the foot swings outward
  centre = (s: number) => 0.0035 * sm((s - 0.3) / 0.4) * (1 - sm((s - 0.78) / 0.22)),
  // a stacked heel: the waist of the sole is cut away between the heel block and the ball of the foot
  arch = (s: number) => 0.01 * sm((s - 0.27) / 0.025) * (1 - sm((s - 0.44) / 0.16)),
  bottom = (s: number) => GROUND + arch(s) + 0.01 * clamp((s - 0.72) / 0.28) ** 2 + 0.004 * clamp((0.1 - s) / 0.1) ** 2,
  thick = (s: number) => mix(0.03, 0.021, sm(s * 1.15)) - arch(s),
  soleTop = (s: number) => bottom(s) + thick(s),
  STATIONS = [0, 0.006, 0.025, 0.06, 0.12, 0.18, 0.24, 0.27, 0.295, 0.33, 0.38, 0.44, 0.5, 0.56, 0.62, 0.68, 0.74, 0.8, 0.86, 0.91, 0.95, 0.98, 0.995, 1];
const TOP_KEYS: [number, number][] = [[0, 0.026], [0.06, 0.024], [0.2, 0.03], [0.32, 0.034], [0.45, 0.014], [0.6, -0.012], [0.8, -0.027], [0.93, -0.034], [1, -0.04]];
function upperTop(s: number) {
  let i = 0;
  while (i < TOP_KEYS.length - 2 && TOP_KEYS[i + 1][0] < s) i++;
  const [s0, y0] = TOP_KEYS[i], [s1, y1] = TOP_KEYS[i + 1];
  return mix(y0, y1, sm((s - s0) / (s1 - s0)));
}
/** a point on the upper: s along the shoe (heel 0 .. toe 1), a across it (0 = +x welt, PI/2 = top, PI = -x welt) */
function upperAt(s: number, a: number, lift = 0) {
  const base = soleTop(s) - 0.004, h = Math.max(0.002, upperTop(s) - base);
  return v3(centre(s) + Math.max(0, halfWidth(s) - 0.0015 + lift) * pow(Math.cos(a), 2 / 2.6), base + (h + lift) * Math.abs(Math.sin(a)) ** (2 / 2.2), shoeZ(s));
}

function shoe() {
  const N = STATIONS.length - 1;
  const upper = grid(14, N, (u, _v, _i, j) => {
    const s = STATIONS[j], a = u * PI, p = upperAt(s, a), high = Math.sin(a),
      c =
        s < 0.16 && high < 0.93 ? 0.8 // stiffened heel counter
        : s < 0.36 && high > 0.9 ? 0.45 // shadowed collar
        : s > 0.78 ? 0.84 + 0.2 * high // toe cap, scuffed pale on top
        : 0.92 + 0.14 * high * sm((s - 0.4) / 0.3); // the vamp creases and wears over the toes
    return { p: [p.x, p.y, p.z], uv: [u * 2, s * 5], c };
  });
  const sole = grid(18, N, (u, _v, _i, j) => {
    const s = STATIONS[j], a = u * TAU, sn = Math.sin(a), half = thick(s) / 2;
    return {
      // the rim closes to a point at the heel and toe
      p: [centre(s) + (halfWidth(s) + 0.003 * clamp(halfWidth(s) / 0.012)) * pow(Math.cos(a), 0.4), bottom(s) + half + half * pow(sn, 0.4), shoeZ(s)],
      uv: [u * 6, s * 8],
      // dark outsole under a paler leather welt
      c: sn < -0.5 ? 0.42 : 1,
    };
  });
  // panel lines: a raised strip lying on the upper between stations
  const detail: BufferGeometry[] = [];
  const strip = (from: [number, number], to: [number, number], width: number, shade: number | RGB, n = 6) => {
    const pts = Array.from({ length: n + 1 }, (_, i) => upperAt(mix(from[0], to[0], i / n), mix(from[1], to[1], i / n), 0.0006));
    detail.push(tube(smoothPath(pts, 2), { seg: 6, up: v3(pts[0].x - centre(from[0]), 0.02, 0).normalize(), radius: () => [0.0009, width], shade: () => shade, caps: false }));
  };
  for (const side of [-1, 1]) {
    const a = (v: number) => PI / 2 + side * v;
    strip([0.16, a(0.2)], [0.17, a(1.45)], 0.0014, 0.6); // heel counter seam
    strip([0.13, a(1.42)], [0.9, a(1.42)], 0.0011, 1.45, 14); // welt stitching
  }
  strip([0.775, 0.12], [0.775, PI - 0.12], 0.0014, 0.6, 12); // toe cap seam
  strip([0.5, 0.2], [0.5, PI - 0.2], 0.0075, 0.72, 12); // strap over the instep
  return { shoe: merged([upper, ...detail]), sole };
}

let SHOES: { shoe: [BufferGeometry, BufferGeometry]; sole: [BufferGeometry, BufferGeometry] } | null = null;
/** [-x foot, +x foot] */
export function shoes() {
  if (SHOES) return SHOES;
  const right = shoe();
  return (SHOES = { shoe: [mirrorX(right.shoe), right.shoe], sole: [mirrorX(right.sole), right.sole] });
}

// =============================================================================================
// Sword and scabbard, in sword space: +y runs from the grip to the tip, the flats face +-z.
// =============================================================================================
export interface SwordParts {
  blade: BufferGeometry;
  hilt: BufferGeometry;
  grip: BufferGeometry;
  scabbard: BufferGeometry;
  fittings: BufferGeometry;
}
let SWORD: SwordParts | null = null;
export function sword(): SwordParts {
  if (SWORD) return SWORD;
  const along = (from: number, to: number, n = 2) => Array.from({ length: n + 1 }, (_, i) => v3(0, mix(from, to, i / n), 0)), X = v3(1, 0, 0);
  const guard = [-0.058, -0.03, 0, 0.03, 0.058].map((x) => v3(x, 0.061 + 0.0035 * (x / 0.058) ** 2 * 4, 0));
  return (SWORD = {
    // lenticular blade with a darker fuller, drawing down to the point
    blade: tube(along(0.064, 0.675, 14), {
      seg: 10,
      up: X,
      radius: (t) => [0.0175 * (t < 0.82 ? mix(1, 0.86, t / 0.82) : 0.86 * Math.max(0.06, 1 - ((t - 0.82) / 0.18) ** 1.7)), 0.0032 * mix(1, 0.55, t)],
      shade: (t, a) => (Math.abs(Math.sin(a)) > 0.8 && t < 0.7 ? 0.55 : Math.abs(Math.cos(a)) > 0.9 ? 1.25 : 1),
    }),
    hilt: merged([
      tube(smoothPath(guard, 3), { seg: 8, up: v3(0, 1, 0), radius: (t) => [0.0052 * (1 - 0.35 * Math.abs(t * 2 - 1)), 0.0068 * (1 - 0.25 * Math.abs(t * 2 - 1))] }),
      ...[-1, 1].map((s) => G(new SphereGeometry(0.0062, 10, 8), [s * 0.06, 0.0648, 0])),
      G(new BoxGeometry(0.026, 0.014, 0.017), [0, 0.06, 0]),
      G(new SphereGeometry(0.016, 14, 10), [0, -0.068, 0], [0, 0, 0], [1, 0.72, 0.86]),
      G(new SphereGeometry(0.006, 8, 6), [0, -0.081, 0]),
    ]),
    grip: tube(along(-0.056, 0.054, 6), { seg: 12, up: X, radius: (t) => [0.0128 * (1 + 0.1 * Math.sin(PI * t)), 0.0108 * (1 + 0.1 * Math.sin(PI * t))], uRep: 3, vRep: 5, caps: false }),
    scabbard: merged([
      tube(along(0.069, 0.7, 8), { seg: 12, up: X, radius: (t) => [mix(0.0205, 0.015, t), mix(0.0088, 0.0072, t)], uRep: 2, vRep: 10 }),
      // the two bands the strap is sewn to
      ...[0.17, 0.33].map((y) => tube(along(y, y + 0.014, 1), { seg: 12, up: X, radius: () => [0.0222 - y * 0.008, 0.0105], caps: false, shade: () => 0.7 })),
    ]),
    fittings: merged([
      tube(along(0.067, 0.094, 1), { seg: 12, up: X, radius: () => [0.0218, 0.0102], caps: false }), // throat
      tube(along(0.655, 0.706, 2), { seg: 12, up: X, radius: (t) => [mix(0.0168, 0.011, t), 0.0084] }), // chape
    ]),
  });
}

/** where the sheathed sword sits, in root space: grip position and the direction the blade points */
export const SHEATH = { at: [0.2, 1.56, -0.146] as V3, dir: new Vector3(-0.36, -0.56, 0.008).normalize() };

const cant = 0.5;
export const SWORD_GRIP = {
  at: [-0.019, -0.068, 0.004] as V3,
  rotation: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
    v3(0, -Math.cos(cant), -Math.sin(cant)),
    v3(0, -Math.sin(cant), Math.cos(cant)),
    v3(-1, 0, 0),
  )),
};
