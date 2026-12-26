// The hero's head, in head-bone space (metres, origin at the top of the neck, +z forward).
// The skull is lofted through horizontal slices (width, brow-to-nape depth, squareness per height) and
// the face is sculpted on top; eyes are real spheres seen through eyelids cut out of the face texture.
import { BufferGeometry, Color, Float32BufferAttribute, SphereGeometry, Vector3 } from "three";
import { G, PI, TAU, bump, clamp, colorize, grid, merged, mirrorX, mix, ramp, sm, type RGB, type V3 } from "./avatar-geo";
import { simplified } from "./avatar-lod";
import { canvasTexture, hash, sharedTexture } from "./avatar-textures";
import { EYE_AT, eyePlace, neckWidth, shapeOf, warpEar, warpHead, type FaceLook, type FaceShape } from "./face-looks";
import { buildHair, type HairParts } from "./head-hair";

export { faceSurface, faceTexture } from "./face-paint";

const TOP = 0.238, DOME = 0.15;

/** smooth, overshoot-free curve through [key, value] pairs (keys ascending) */
function curve(keys: [number, number][]) {
  const last = keys.length - 1;
  return (y: number) => {
    if (y <= keys[0][0]) return keys[0][1];
    if (y >= keys[last][0]) return keys[last][1];
    let i = 0;
    while (keys[i + 1][0] < y) i++;
    const t = (y - keys[i][0]) / (keys[i + 1][0] - keys[i][0]),
      v0 = keys[Math.max(0, i - 1)][1], v1 = keys[i][1], v2 = keys[i + 1][1], v3 = keys[Math.min(last, i + 2)][1],
      v = 0.5 * (2 * v1 + (v2 - v0) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t * t + (3 * v1 - v0 - 3 * v2 + v3) * t * t * t);
    return clamp(v, Math.min(v1, v2), Math.max(v1, v2));
  };
}

// ---- skull slices below the cranial dome: chin (0.003) up to the brow line (0.15) ----
const WIDTH = curve([[0.003, 0.016], [0.008, 0.028], [0.018, 0.0405], [0.03, 0.0515], [0.045, 0.0588], [0.06, 0.0625], [0.08, 0.0675], [0.1, 0.0722], [0.125, 0.0755], [0.15, 0.0775]]),
  FRONT = curve([[0.003, 0.074], [0.008, 0.087], [0.018, 0.094], [0.03, 0.0955], [0.047, 0.0975], [0.07, 0.0985], [0.1, 0.098], [0.122, 0.098], [0.135, 0.1003], [0.15, 0.1005]]),
  // behind the jaw the slices retreat into the neck, which leaves the jawline rising toward the ear
  BACK = curve([[0.003, 0.052], [0.008, 0.032], [0.018, 0.014], [0.03, 0], [0.045, -0.014], [0.06, -0.034], [0.07, -0.055], [0.082, -0.074], [0.1, -0.088], [0.125, -0.0935], [0.15, -0.094]]),
  MID = curve([[0.003, 0.062], [0.008, 0.057], [0.018, 0.048], [0.03, 0.037], [0.045, 0.024], [0.06, 0.014], [0.08, 0.004], [0.1, -0.003], [0.125, -0.007], [0.15, -0.008]]);

interface Slice { a: number; f: number; b: number; c: number; n: number }
export function slice(Y: number): Slice {
  if (Y > DOME) {
    const t = Math.min(1, (Y - DOME) / (TOP - DOME)), e = Math.max(1e-5, 1 - t ** 2.3) ** (1 / 2.3);
    return { a: 0.0775 * e, f: 0.1085 * e, b: 0.086 * e, c: -0.008, n: 2.1 };
  }
  const c = MID(Y);
  return { a: WIDTH(Y), f: FRONT(Y) - c, b: c - BACK(Y), c, n: mix(1.9, 2.1, ramp(0.1, 0.15, Y)) };
}
/** outline of a slice: theta 0 = straight ahead, positive toward +x */
export function slicePoint(theta: number, s: Slice): [number, number] {
  const cs = Math.cos(theta), sn = Math.sin(theta),
    n = mix(2, s.n, sm((cs + 0.35) / 0.7)), d = cs >= 0 ? s.f : s.b,
    r = (Math.abs(sn / s.a) ** n + Math.abs(cs / d) ** n) ** (-1 / n);
  return [r * sn, s.c + r * cs];
}

export const EYE = { x: EYE_AT[0], y: EYE_AT[1], z: EYE_AT[2], r: 0.016, half: 0.0149 };
/** eyelid margins of the +x eye, eye-local metres, from t = -1 (nose side) to +1 (outer corner) */
export function lids(t: number) {
  const arch = Math.max(0, 1 - t * t);
  // the upper lid rests over the top of the iris and peaks toward the nose; the lower lid sags outward
  return { x: EYE.half * t, up: 0.0051 * arch ** 0.7 * (1 - 0.18 * t) + 0.0007 * t, lo: -0.0053 * arch ** 0.8 * (1 + 0.2 * t) + 0.0007 * t };
}

/** forward relief of the face at a frontal position (metres) */
export function relief(X: number, Y: number) {
  const ax = Math.abs(X), down = clamp((0.129 - Y) / (0.129 - 0.0795)), wide = 0.0046 + 0.0034 * down ** 1.4;
  return (
    0.0042 * bump(Y - 0.1345, 0.008) * bump(ax - 0.03, 0.03) + // brow ridge
    0.0015 * bump(Y - 0.135, 0.01) * bump(X, 0.012) - // glabella
    0.008 * bump(ax - 0.034, 0.0175) * bump(Y - 0.1215, 0.0125) + // eye sockets
    0.0026 * bump(ax - 0.037, 0.014) * bump(Y - 0.1312, 0.0042) - // the fold that hangs over the lid
    0.0035 * ramp(0.022, 0.062, ax) * ramp(0.138, 0.162, Y) + // the forehead turns away to the sides
    // nose: a narrow root widening into the tip, its foot running out into the cheeks, cut back under the nostrils
    (0.0014 + 0.0174 * down ** 1.2) * (0.62 * bump(X, wide) + 0.38 * bump(X, 2 * wide)) * ramp(0.0635, 0.0765, Y) * ramp(0.142, 0.122, Y) +
    0.0072 * bump(X, 0.0074) * bump(Y - 0.0785, 0.008) + // the ball of the tip
    0.006 * bump(ax - 0.0138, 0.005) * bump(Y - 0.0745, 0.0056) - // nostril wings
    0.003 * bump(ax - 0.0085, 0.0038) * bump(Y - 0.0695, 0.0034) +
    0.006 * bump(Y - 0.052, 0.023) * bump(X, 0.031) - // muzzle over the teeth
    0.002 * bump(X, 0.0034) * bump(Y - 0.0605, 0.0055) + 0.0009 * bump(ax - 0.0062, 0.003) * bump(Y - 0.0595, 0.006) + // philtrum between its ridges
    0.0046 * bump(Y - 0.0518, 0.0042) * bump(X, 0.02) * (1 - 0.18 * bump(X, 0.004)) + // upper lip
    0.0058 * bump(Y - 0.0412, 0.0048) * bump(X, 0.0165) - // lower lip
    0.0042 * bump(Y - 0.0467, 0.0019) * bump(X, 0.027) - // mouth line
    0.0028 * bump(ax - 0.0275, 0.005) * bump(Y - 0.0462, 0.0055) - // mouth corners
    0.0036 * bump(Y - 0.0325, 0.005) * bump(X, 0.019) + // crease above the chin
    0.0062 * bump(Y - 0.018, 0.0115) * bump(X, 0.017) - // chin
    0.0022 * bump(ax - 0.029, 0.008) * bump(Y - 0.02, 0.012) + // where the chin leaves the jaw
    0.0058 * bump(ax - 0.05, 0.018) * bump(Y - 0.1, 0.0125) - // cheekbones
    0.0046 * bump(ax - 0.048, 0.014) * bump(Y - 0.066, 0.017) - // hollow of the cheek
    0.0012 * bump(ax - 0.022 - (0.075 - Y) * 0.25, 0.004) * bump(Y - 0.062, 0.014) // nasolabial fold
  );
}
const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};

/** how far the temples draw in behind the corner of the brow, as a share of the width */
export const temple = (theta: number, Y: number) => 0.125 * bump(Math.abs(theta) - 1.02, 0.34) * ramp(0.108, 0.142, Y) * ramp(0.232, 0.185, Y);
/** the head surface at (angle around the head, height) */
export function headPoint(theta: number, Y: number): V3 {
  const s = slice(Y);
  let [x, z] = slicePoint(theta, s);
  const front = ramp(0, 0.4, Math.cos(theta));
  if (front > 0) {
    z += relief(x, Y) * front;
    // eyelids: the skin wraps the eyeball wherever the ball stands proud of the socket
    const dx = Math.abs(x) - EYE.x, dy = Y - EYE.y, q = (EYE.r + 0.0014) ** 2 - dx * dx - dy * dy;
    if (q > 0) z = smax(z, EYE.z + Math.sqrt(q), 0.0028);
  }
  x *= (1 - temple(theta, Y)) * (1 + 0.035 * bump(Y - 0.101, 0.013) * bump(Math.abs(theta) - 1, 0.35)); // temples and cheekbones
  return [x, Y, z];
}
function headNormal(theta: number, Y: number) {
  const e = 1e-3, a = headPoint(theta + e, Y), b = headPoint(theta - e, Y), c = headPoint(theta, Y + e), d = headPoint(theta, Y - e),
    n = new Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2]).cross(new Vector3(c[0] - d[0], c[1] - d[1], c[2] - d[2]));
  return n.lengthSq() < 1e-14 ? n.set(0, 1, 0) : n.normalize();
}
/** angle at which the front of the head reaches lateral position X at height Y */
export function frontTheta(X: number, Y: number) {
  const s = slice(Y), ax = Math.min(Math.abs(X), s.a * 0.999);
  let lo = 0, hi = PI / 2;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (slicePoint(mid, s)[0] < ax) lo = mid;
    else hi = mid;
  }
  return Math.sign(X) * (lo + hi) * 0.5;
}

// ---- texture layout: the face wraps +-AZ around the head; anything behind clamps to the edge ----
export const AZ = 2.0, V0 = -0.004, V1 = 0.252;
export function faceUV(theta: number, Y: number): [number, number] {
  const [x, z] = slicePoint(theta, slice(Y));
  return [0.5 + clamp(Math.atan2(x, z) / (2 * AZ), -0.5, 0.5), (Y - V0) / (V1 - V0)];
}

// vertex rows: close together where the features are
const ROWS = (() => {
  const ys = [TOP, 0.233, 0.224, 0.21, 0.194, 0.178, 0.164, 0.152],
    add = (from: number, to: number, step: number) => {
      for (let y = from; y > to + 1e-6; y -= step) ys.push(y);
    };
  add(0.148, 0.134, 0.0028);
  add(0.134, 0.108, 0.0024);
  add(0.108, 0.0865, 0.0043);
  add(0.0865, 0.0635, 0.0026);
  add(0.0635, 0.0335, 0.0021); // one row lies in the line of the mouth
  add(0.0335, 0.003, 0.005);
  ys.push(0.003, 0.0012);
  return ys;
})();
// vertex columns: ~2 degrees across the face, opening smoothly toward the back
const COLS = (() => {
  const half = [0];
  for (let d = 0; d < 180; ) half.push((d += mix(mix(mix(1.5, 2.2, ramp(9, 15, d)), 6, ramp(34, 56, d)), 14, ramp(92, 114, d))));
  const k = PI / half[half.length - 1], pos = half.map((v) => v * k);
  return [...pos.slice(1).reverse().map((v) => -v), ...pos];
})();

function headGeometry() {
  const R = ROWS.length, C = COLS.length;
  return grid(
    C - 1,
    R - 1,
    (_u, _v, i, j) => ({
      p: j === 0 ? [0, TOP, -0.008] : j === R - 1 ? [0, ROWS[j], 0.063] : headPoint(COLS[i], ROWS[j]),
      uv: faceUV(COLS[i], ROWS[j]),
    }),
    { flip: true, wrapU: true },
  );
}

// ---- ears: a dished shell with helix, antihelix, concha, tragus and lobe ----
function earGeometry(side: number) {
  const lean = 0.2, back = new Vector3(side * Math.sin(lean), 0, -Math.cos(lean)), out = new Vector3(side * Math.cos(lean), 0, Math.sin(lean)),
    up = new Vector3(0, 1, -0.16).normalize(), centre = new Vector3(side * 0.0768, 0.1165, 0.001);
  back.addScaledVector(up, -back.dot(up)).normalize();
  return grid(
    24,
    8,
    (u, t) => {
      const phi = u * TAU, cs = Math.cos(phi), sn = Math.sin(phi),
        w = cs * (cs > 0 ? 0.019 : 0.012) * (sn < -0.3 ? mix(1, 0.5, ramp(-0.3, -1, sn)) : 1),
        h = sn * (sn > 0 ? 0.033 : 0.031),
        rim = ramp(-0.8, -0.4, sn),
        lift =
          0.0058 * t ** 1.4 * (cs > 0 ? 1 : 0.15) + // the back edge stands off the head
          0.005 * bump(t - 0.92, 0.09) * rim - // rolled helix
          0.003 * bump(t - 0.74, 0.08) * rim + // scapha groove
          0.003 * bump(t - 0.52, 0.1) * ramp(-0.2, 0.4, cs + 0.5 * sn) - // antihelix
          0.0065 * bump(t, 0.33) + // concha bowl
          0.0042 * bump(t - 0.6, 0.14) * bump(Math.abs(phi - PI), 0.5) + // tragus
          0.0028 * bump(t - 0.6, 0.35) * ramp(-0.55, -1, sn), // lobe
        p = centre.clone().addScaledVector(back, w * t).addScaledVector(up, h * t).addScaledVector(out, lift),
        ao = 0.94 - 0.72 * bump(t, 0.36) - 0.5 * bump(t - 0.74, 0.09) * rim;
      // blood shows through the thin skin of the ear
      return { p: [p.x, p.y, p.z], uv: [u * 2, t], c: [ao, ao * 0.87, ao * 0.84] as RGB };
    },
    { wrapU: true, flip: side > 0 },
  );
}

// ---- eyes ----
function eyeGeometry() {
  const g = new SphereGeometry(EYE.r, 24, 18), p = g.getAttribute("position"), uv = g.getAttribute("uv");
  // the texture is the eye seen from the front
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / (2 * EYE.r), 0.5 + p.getY(i) / (2 * EYE.r));
  return colorize(g);
}
/** upper eyelid of the +x eye: hidden under the brow until it rotates down over the eye */
function lidGeometry() {
  const rl = EYE.r + 0.0006,
    margin = (t: number) => {
      const l = lids(t);
      return new Vector3(l.x, l.up, Math.sqrt(Math.max(1e-8, rl * rl - l.x * l.x - l.up * l.up)));
    },
    shell = grid(14, 6, (u, v) => {
      const e = margin(u * 2 - 1), a = -v * 1.02;
      return {
        p: [e.x, e.y * Math.cos(a) - e.z * Math.sin(a), e.y * Math.sin(a) + e.z * Math.cos(a)],
        c: v === 0 ? [0.2, 0.14, 0.13] : v < 0.2 ? [0.78, 0.7, 0.7] : [0.95, 0.92, 0.92],
      };
    }),
    lashes: BufferGeometry[] = [];
  for (let i = 0; i < 13; i++) {
    const t = -0.72 + (i / 12) * 1.66, root = margin(t), n = root.clone().normalize(),
      len = 0.0046 * (0.55 + 0.45 * Math.max(0, 1 - t * t) + 0.25 * clamp(t)),
      mid = root.clone().addScaledVector(n, len * 0.55).add(new Vector3(t * 0.0005, -0.0005, 0)),
      tip = root.clone().addScaledVector(n, len).add(new Vector3(t * 0.0016, 0.0013, 0)),
      pts = [root, mid, tip], width = [0.0004, 0.00026, 0.00004];
    lashes.push(grid(1, 2, (u, _v, _i, j) => ({ p: [pts[j].x + (u - 0.5) * 2 * width[j], pts[j].y, pts[j].z], c: 0.03 })));
  }
  return merged([shell, ...lashes]);
}

// ---- eyebrows: individual hairs laid along the brow ridge ----
/** thickness, arch and tilt when nobody in particular is meant */
const PLAIN_BROW: V3 = [1, 0.4, 0];
export const browMid = (q: number, [, arch, tilt]: V3 = PLAIN_BROW) => [mix(0.0095, 0.0535, q), 0.1342 + (0.0026 + arch * 0.0034) * Math.sin(q * PI * 0.85) - 0.0022 * q * q + tilt * 0.0014 * (q - 0.4)] as const,
  browThick = (q: number, [thick]: V3 = PLAIN_BROW) => mix(0.0066, 0.003, q ** 1.3) * thick;
function browGeometry(brow: V3) {
  const hairs: BufferGeometry[] = [];
  let id = 0;
  for (const side of [-1, 1])
    for (const row of [-0.36, 0, 0.36])
      for (let i = 0; i < 20; i++) {
        const r = (k: number) => hash(++id * 5.3 + k * 13.1),
          q = clamp((i + r(1) * 0.9) / 20), [X, by] = browMid(q, brow), Y = by + (row + (r(2) - 0.5) * 0.3) * browThick(q, brow),
          ang = mix(1.05, 0.02, q ** 0.6) - row * 0.5 + (r(3) - 0.5) * 0.22, len = 0.0066 * (1 - 0.35 * q) * (0.8 + 0.4 * r(4)),
          dx = Math.cos(ang) * len, dy = Math.sin(ang) * len, nx = -Math.sin(ang) * 0.00026, ny = Math.cos(ang) * 0.00026,
          lift = (px: number, py: number, off: number): V3 => {
            const th = frontTheta(side * px, py), p = headPoint(th, py), n = headNormal(th, py);
            return [p[0] + n.x * off, p[1] + n.y * off, p[2] + n.z * off];
          },
          a = lift(X - dx * 0.4 + nx, Y - dy * 0.4 + ny, 0.0002), b = lift(X - dx * 0.4 - nx, Y - dy * 0.4 - ny, 0.0002), c = lift(X + dx * 0.6, Y + dy * 0.6, 0.0009),
          shade = 0.75 + 0.5 * r(5);
        hairs.push(grid(1, 1, (u, v) => ({ p: v ? c : u ? b : a, c: shade })));
      }
  return merged(hairs);
}

export interface HeadParts {
  face: BufferGeometry;
  /** ears and the dark flesh behind the eye corners */
  flesh: BufferGeometry;
  eye: BufferGeometry;
  lid: [BufferGeometry, BufferGeometry];
  brows: BufferGeometry;
  scalp: BufferGeometry;
  layers: BufferGeometry;
  locks: BufferGeometry;
  /** centre of the +x eye, and the scale of eye and lids */
  eyeAt: V3;
  eyeScale: number;
}
const once = <T,>(make: () => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};
const FACE = once(headGeometry), EYEBALL = once(eyeGeometry), LID = once(lidGeometry),
  FLESH = once(() => merged([
    earGeometry(-1),
    earGeometry(1),
    ...[-1, 1].map((s) => G(new SphereGeometry(EYE.r + 0.0006, 10, 6), [s * (EYE.x - 0.003), EYE.y, EYE.z - 0.005], [0, 0, 0], [1, 1, 1], [0.56, 0.3, 0.27])),
  ])),
  HAIR = new Map<string, HairParts>(), PARTS = new Map<string, HeadParts>();

/**
 * A copy of a head geometry bent into face `s`. Triangles, uvs and colours stay shared with the original;
 * normals turn with the surface (hair keeps its soft ones). Geometry marked `final` must not be simplified again.
 */
export function warpGeometry(source: BufferGeometry, s: FaceShape, kind: "skin" | "ears" | "hair" = "skin") {
  const p = source.getAttribute("position"), n = source.getAttribute("normal"), pos = new Float32Array(p.count * 3), nor = new Float32Array(kind === "hair" ? 0 : p.count * 3),
    a: V3 = [0, 0, 0], b: V3 = [0, 0, 0], t = new Vector3(), u = new Vector3(), v = new Vector3(), e = 4e-4;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), warp = kind === "ears" && Math.abs(x) > 0.062 ? warpEar : warpHead;
    warp(x, y, z, s, a);
    pos.set(a, i * 3);
    if (kind === "hair") continue;
    v.fromBufferAttribute(n, i);
    // two steps along the skin, before and after
    t.set(v.y, v.z, v.x).cross(v).normalize();
    u.crossVectors(v, t).normalize();
    warp(x + t.x * e, y + t.y * e, z + t.z * e, s, b);
    t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    warp(x + u.x * e, y + u.y * e, z + u.z * e, s, b);
    t.cross(u.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])).normalize();
    if (!(t.lengthSq() > 0.5)) t.copy(v);
    else if (t.dot(v) < 0) t.negate();
    nor.set([t.x, t.y, t.z], i * 3);
  }
  const out = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) out.setAttribute(name, attribute);
  out.setAttribute("position", new Float32BufferAttribute(pos, 3));
  if (kind !== "hair") out.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  out.setIndex(source.index);
  out.userData.final = true;
  return out;
}

const NECKS = new Map<string, BufferGeometry>();
/** the neck of the body, as thick as the face above it asks for */
export function neckGeometry(neck: BufferGeometry, look: FaceLook) {
  const key = `${neck.uuid}|${look.shape}`, k = neckWidth(shapeOf(look));
  let g = NECKS.get(key);
  if (!g) {
    NECKS.set(key, (g = neck.clone()));
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      // bare arms and shoulders can be part of the same piece: only the neck changes
      const w = mix(1, k, Math.max(0, Math.min(1, (p.getY(i) - 1.5) / 0.05)));
      p.setXYZ(i, p.getX(i) * w, p.getY(i), p.getZ(i) * w);
    }
  }
  return g;
}

/** the head of one person; without a look, the plain head. `far` drops the triangles nobody sees on villagers. */
export function headParts(look?: FaceLook, far = false): HeadParts {
  const style = look?.hair ?? "swept", beard = look?.beard ?? "none", brow = (look?.brow ?? PLAIN_BROW).map((b) => Math.round(b * 3) / 3) as V3,
    key = `${look?.shape ?? "plain"}|${style}|${beard}|${brow}|${far}`, known = PARTS.get(key);
  if (known) return known;
  const s = shapeOf(look), place = eyePlace(s), cut = `${style}|${beard === "stubble" ? "none" : beard}|${s.female}`;
  let hair = HAIR.get(cut);
  if (!hair) HAIR.set(cut, (hair = buildHair(style, beard, s.female, { point: headPoint, normal: headNormal, slice, temple, curve, top: TOP })));
  // people who share a skull share its geometry
  const skull = `${look?.shape ?? "plain"}|${far}`,
    bare = [...PARTS].find(([k]) => k.startsWith(skull.split("|")[0] + "|") && k.endsWith(`|${far}`))?.[1],
    lid = simplified(LID(), far);
  const parts: HeadParts = {
    face: bare?.face ?? warpGeometry(simplified(FACE(), false), s),
    flesh: bare?.flesh ?? warpGeometry(FLESH(), s, "ears"),
    eye: simplified(EYEBALL(), far),
    lid: bare?.lid ?? [mirrorX(lid), lid],
    brows: warpGeometry(browGeometry(brow), s, "hair"),
    scalp: warpGeometry(hair.scalp, s, "hair"),
    layers: warpGeometry(hair.layers, s, "hair"),
    locks: warpGeometry(hair.locks, s, "hair"),
    eyeAt: place.at,
    eyeScale: place.scale,
  };
  PARTS.set(key, parts);
  return parts;
}

// ---- painted textures ----
const FW = 1024, FH = 512, FS = FW / 2048;
const css = (c: Color, a = 1) => {
  const h = c.getHex();
  return `rgba(${h >> 16},${(h >> 8) & 255},${h & 255},${a})`;
};
type XY = [number, number];
/** an eyeball seen from the front: moist, slightly bloodshot white, fibrous iris, deep pupil */
export function eyeTexture(irisHex: string) {
  return sharedTexture(`eye:${irisHex}`, () =>
    canvasTexture(
      256,
      256,
      (g) => {
        const C = 128, R = (0.0061 / EYE.r) * 128, iris = new Color(irisHex),
          white = g.createRadialGradient(C, C, R, C, C, 128);
        white.addColorStop(0, "#aca098");
        white.addColorStop(0.4, "#95857b");
        white.addColorStop(0.75, "#76564d");
        white.addColorStop(1, "#6d443c");
        g.fillStyle = white;
        g.fillRect(0, 0, 256, 256);
        g.lineCap = "round";
        const disc = g.createRadialGradient(C, C, R * 0.28, C, C, R * 1.08);
        disc.addColorStop(0, css(iris.clone().lerp(new Color("#f4c474"), 0.28)));
        disc.addColorStop(0.46, css(iris.clone().multiplyScalar(1.02)));
        disc.addColorStop(0.84, css(iris.clone().multiplyScalar(0.38)));
        disc.addColorStop(0.95, css(iris.clone().multiplyScalar(0.1)));
        disc.addColorStop(1, css(iris.clone().multiplyScalar(0.1), 0));
        g.fillStyle = disc;
        g.beginPath();
        g.arc(C, C, R * 1.08, 0, TAU);
        g.fill();
        // Batched luminous iris fibres
        g.lineWidth = 1.0;
        for (const bright of [true, false]) {
          g.strokeStyle = bright
            ? css(iris.clone().lerp(new Color("#fff8e6"), 0.58), 0.34)
            : css(iris.clone().multiplyScalar(0.24), 0.3);
          g.beginPath();
          for (let i = 0; i < 120; i++) {
            if ((hash(i * 3.7) > 0.5) !== bright) continue;
            const a = (i / 120) * TAU + hash(i) * 0.03;
            g.moveTo(C + Math.cos(a) * R * 0.35, C + Math.sin(a) * R * 0.35);
            g.lineTo(C + Math.cos(a) * R * (0.72 + 0.22 * hash(i * 8.3)), C + Math.sin(a) * R * (0.72 + 0.22 * hash(i * 8.3)));
          }
          g.stroke();
        }
        // threads of blood run in from the corners
        g.strokeStyle = "rgba(150,40,34,0.2)";
        g.beginPath();
        for (let i = 0; i < 26; i++) {
          const a = (i & 1 ? PI : 0) + (hash(i * 2.3) - 0.5) * 1.3, far = 118 - hash(i) * 10, near = R * (1.2 + hash(i * 5.1) * 0.6), bend = (hash(i * 9.7) - 0.5) * 0.24;
          g.moveTo(C + Math.cos(a) * far, C + Math.sin(a) * far);
          g.quadraticCurveTo(C + Math.cos(a + bend) * (far + near) * 0.5, C + Math.sin(a + bend) * (far + near) * 0.5, C + Math.cos(a - bend * 0.4) * near, C + Math.sin(a - bend * 0.4) * near);
        }
        g.stroke();
        const pupil = g.createRadialGradient(C, C, R * 0.28, C, C, R * 0.38);
        pupil.addColorStop(0, "#050406");
        pupil.addColorStop(1, "rgba(5,4,6,0)");
        g.fillStyle = pupil;
        g.beginPath();
        g.arc(C, C, R * 0.38, 0, TAU);
        g.fill();
        // Upper lid soft shadow
        const lid = g.createLinearGradient(0, 76, 0, 136);
        lid.addColorStop(0, "rgba(20,8,6,0.85)");
        lid.addColorStop(0.4, "rgba(20,8,6,0.62)");
        lid.addColorStop(0.7, "rgba(20,8,6,0.22)");
        lid.addColorStop(1, "rgba(24,9,7,0)");
        g.fillStyle = lid;
        g.fillRect(0, 0, 256, 136);
        // a hint of light in the wet surface; the real highlight comes from the sky
        g.fillStyle = "rgba(255,253,245,0.35)";
        g.beginPath();
        g.ellipse(C - R * 0.28, C - R * 0.3, R * 0.13, R * 0.1, -0.45, 0, TAU);
        g.fill();
      },
      false,
    ),
  );
}

/** Skull face map for skeleton guardians: hollowed eye sockets, nasal cavity, bone sutures, and teeth */
export function skeletonFaceTexture(boneHex = "#dcd2b4") {
  return sharedTexture(`skeleton-face:${boneHex}`, () =>
    canvasTexture(
      FW,
      FH,
      (g) => {
        const bone = new Color(boneHex),
          hollow = new Color("#191412"),
          crease = new Color("#5e5344"),
          px = (X: number, Y: number): XY => {
            const [u, v] = faceUV(frontTheta(X, Y), Y);
            return [u * FW, (1 - v) * FH];
          },
          both = (fn: (s: number) => void) => {
            fn(-1);
            fn(1);
          };

        g.fillStyle = css(bone);
        g.fillRect(0, 0, FW, FH);

        // Weathered bone mottling and temple/cheek hollows
        for (let i = 0; i < 220; i++) {
          const x = hash(i * 4.7) * FW,
            y = hash(i * 9.1) * FH,
            r = (3 + hash(i * 2.3) * 8) * FS;
          g.fillStyle = css(i % 2 === 0 ? crease : bone.clone().multiplyScalar(0.86), 0.12);
          g.beginPath();
          g.arc(x, y, r, 0, TAU);
          g.fill();
        }
        both((s) => {
          const [cx, cy] = px(s * 0.044, 0.066);
          const gr = g.createRadialGradient(cx, cy, 2, cx, cy, 26 * FS);
          gr.addColorStop(0, css(hollow, 0.55));
          gr.addColorStop(1, css(hollow, 0));
          g.fillStyle = gr;
          g.beginPath();
          g.arc(cx, cy, 26 * FS, 0, TAU);
          g.fill();
        });

        // Deep dark eye sockets + cut-out eye openings so glowing red eyes sit inside sockets
        both((s) => {
          const [ex, ey] = px(s * EYE.x, EYE.y);
          const gr = g.createRadialGradient(ex, ey, 6 * FS, ex, ey, 24 * FS);
          gr.addColorStop(0, css(hollow, 0.98));
          gr.addColorStop(0.65, css(hollow, 0.85));
          gr.addColorStop(1, css(hollow, 0));
          g.fillStyle = gr;
          g.beginPath();
          g.arc(ex, ey, 24 * FS, 0, TAU);
          g.fill();

          g.globalCompositeOperation = "destination-out";
          g.fillStyle = "#000";
          g.beginPath();
          g.ellipse(ex, ey, 11 * FS, 9 * FS, 0, 0, TAU);
          g.fill();
          g.globalCompositeOperation = "source-over";
        });

        // Inverted-heart nasal cavity
        const [nx, ny] = px(0, 0.082);
        g.fillStyle = css(hollow, 0.94);
        g.beginPath();
        g.moveTo(nx, ny - 14 * FS);
        g.lineTo(nx + 9 * FS, ny + 8 * FS);
        g.lineTo(nx, ny + 5 * FS);
        g.lineTo(nx - 9 * FS, ny + 8 * FS);
        g.closePath();
        g.fill();

        // Exposed skeletal teeth grin
        const [mx, my] = px(0, 0.045);
        g.fillStyle = css(hollow, 0.92);
        g.fillRect(mx - 28 * FS, my - 5 * FS, 56 * FS, 12 * FS);
        g.fillStyle = css(bone.clone().lerp(new Color("#fff9ea"), 0.35));
        for (let t = -4; t <= 4; t++) {
          g.fillRect(mx + t * 5.8 * FS - 2.1 * FS, my - 4 * FS, 4.2 * FS, 10 * FS);
        }
      },
      false,
    ),
  );
}
