// The hero's head, in head-bone space (metres, origin at the top of the neck, +z forward).
// The skull is lofted through horizontal slices (width, brow-to-nape depth, squareness per height) and
// the face is sculpted on top; eyes are real spheres seen through eyelids cut out of the face texture.
import { type BufferGeometry, Color, SphereGeometry, Vector3 } from "three";
import { G, PI, TAU, bump, clamp, colorize, grid, merged, mirrorX, mix, ramp, sm, type RGB, type V3 } from "./avatar-geo";
import { canvasTexture, hash, sharedTexture } from "./avatar-textures";

const DEG = PI / 180, TOP = 0.238, DOME = 0.15;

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
const WIDTH = curve([[0.003, 0.017], [0.008, 0.031], [0.018, 0.041], [0.03, 0.0495], [0.045, 0.0575], [0.06, 0.063], [0.08, 0.0685], [0.1, 0.073], [0.125, 0.0762], [0.15, 0.0775]]),
  FRONT = curve([[0.003, 0.074], [0.008, 0.087], [0.018, 0.094], [0.03, 0.0955], [0.047, 0.0975], [0.07, 0.0985], [0.1, 0.098], [0.122, 0.098], [0.135, 0.1003], [0.15, 0.1005]]),
  // behind the jaw the slices retreat into the neck, which leaves the jawline rising toward the ear
  BACK = curve([[0.003, 0.052], [0.008, 0.032], [0.018, 0.014], [0.03, 0], [0.045, -0.014], [0.06, -0.034], [0.07, -0.055], [0.082, -0.074], [0.1, -0.088], [0.125, -0.0935], [0.15, -0.094]]),
  MID = curve([[0.003, 0.062], [0.008, 0.057], [0.018, 0.048], [0.03, 0.037], [0.045, 0.024], [0.06, 0.014], [0.08, 0.004], [0.1, -0.003], [0.125, -0.007], [0.15, -0.008]]);

interface Slice { a: number; f: number; b: number; c: number; n: number }
function slice(Y: number): Slice {
  if (Y > DOME) {
    const t = Math.min(1, (Y - DOME) / (TOP - DOME)), e = Math.max(1e-5, 1 - t ** 2.3) ** (1 / 2.3);
    return { a: 0.0775 * e, f: 0.1085 * e, b: 0.086 * e, c: -0.008, n: 2.1 };
  }
  const c = MID(Y);
  return { a: WIDTH(Y), f: FRONT(Y) - c, b: c - BACK(Y), c, n: mix(1.9, 2.1, ramp(0.1, 0.15, Y)) };
}
/** outline of a slice: theta 0 = straight ahead, positive toward +x */
function slicePoint(theta: number, s: Slice): [number, number] {
  const cs = Math.cos(theta), sn = Math.sin(theta),
    n = mix(2, s.n, sm((cs + 0.35) / 0.7)), d = cs >= 0 ? s.f : s.b,
    r = (Math.abs(sn / s.a) ** n + Math.abs(cs / d) ** n) ** (-1 / n);
  return [r * sn, s.c + r * cs];
}

export const EYE = { x: 0.0315, y: 0.121, z: 0.0745, r: 0.0135, half: 0.0125 };
/** eyelid margins of the +x eye, eye-local metres, from t = -1 (nose side) to +1 (outer corner) */
function lids(t: number) {
  const arch = Math.max(0, 1 - t * t);
  // the upper lid rests over the top of the iris and peaks toward the nose; the lower lid sags outward
  return { x: EYE.half * t, up: 0.0045 * arch ** 0.7 * (1 - 0.18 * t) + 0.0007 * t, lo: -0.005 * arch ** 0.8 * (1 + 0.2 * t) + 0.0007 * t };
}

/** forward relief of the face at a frontal position (metres) */
function relief(X: number, Y: number) {
  const ax = Math.abs(X), down = clamp((0.127 - Y) / (0.127 - 0.0795));
  return (
    0.0042 * bump(Y - 0.1345, 0.008) * bump(ax - 0.03, 0.03) + // brow ridge
    0.0015 * bump(Y - 0.135, 0.01) * bump(X, 0.012) - // glabella
    0.008 * bump(ax - 0.034, 0.0175) * bump(Y - 0.1215, 0.0125) + // eye sockets
    // nose: bridge widening into the tip, cut back under the nostrils
    (0.001 + 0.0215 * down ** 1.15) * bump(X, 0.0058 + 0.0058 * down ** 2) * ramp(0.064, 0.0745, Y) * ramp(0.136, 0.124, Y) +
    0.003 * bump(X, 0.0085) * bump(Y - 0.079, 0.0075) +
    0.0085 * bump(ax - 0.0125, 0.0062) * bump(Y - 0.0745, 0.0068) - // nostril wings
    0.0025 * bump(ax - 0.0085, 0.0035) * bump(Y - 0.0685, 0.003) +
    0.0055 * bump(Y - 0.052, 0.023) * bump(X, 0.03) - // muzzle over the teeth
    0.0011 * bump(X, 0.0035) * bump(Y - 0.0605, 0.006) + // philtrum
    0.0036 * bump(Y - 0.0525, 0.0045) * bump(X, 0.021) * (1 - 0.25 * bump(X, 0.004)) + // upper lip
    0.0046 * bump(Y - 0.0415, 0.005) * bump(X, 0.0175) - // lower lip
    0.0032 * bump(Y - 0.0468, 0.0017) * bump(X, 0.027) - // mouth line
    0.002 * bump(ax - 0.0265, 0.005) * bump(Y - 0.0465, 0.005) - // mouth corners
    0.003 * bump(Y - 0.032, 0.005) * bump(X, 0.018) + // crease above the chin
    0.0055 * bump(Y - 0.018, 0.012) * bump(X, 0.019) + // chin
    0.004 * bump(ax - 0.052, 0.02) * bump(Y - 0.099, 0.014) - // cheekbones
    0.003 * bump(ax - 0.047, 0.016) * bump(Y - 0.062, 0.02) - // hollow of the cheek
    0.0012 * bump(ax - 0.022 - (0.075 - Y) * 0.25, 0.004) * bump(Y - 0.062, 0.014) // nasolabial fold
  );
}
const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};

/** the head surface at (angle around the head, height) */
export function headPoint(theta: number, Y: number): V3 {
  const s = slice(Y);
  let [x, z] = slicePoint(theta, s);
  const front = ramp(0, 0.4, Math.cos(theta));
  if (front > 0) {
    z += relief(x, Y) * front;
    // eyelids: the skin wraps the eyeball wherever the ball stands proud of the socket
    const dx = Math.abs(x) - EYE.x, dy = Y - EYE.y, q = (EYE.r + 0.0012) ** 2 - dx * dx - dy * dy;
    if (q > 0) z = smax(z, EYE.z + Math.sqrt(q), 0.002);
  }
  x *= 1 - 0.03 * bump(Y - 0.152, 0.028) * bump(Math.abs(theta) - 1.05, 0.4); // temples
  return [x, Y, z];
}
function headNormal(theta: number, Y: number) {
  const e = 1e-3, a = headPoint(theta + e, Y), b = headPoint(theta - e, Y), c = headPoint(theta, Y + e), d = headPoint(theta, Y - e),
    n = new Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2]).cross(new Vector3(c[0] - d[0], c[1] - d[1], c[2] - d[2]));
  return n.lengthSq() < 1e-14 ? n.set(0, 1, 0) : n.normalize();
}
/** angle at which the front of the head reaches lateral position X at height Y */
function frontTheta(X: number, Y: number) {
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
const AZ = 2.0, V0 = -0.004, V1 = 0.252;
function faceUV(theta: number, Y: number): [number, number] {
  const [x, z] = slicePoint(theta, slice(Y));
  return [0.5 + clamp(Math.atan2(x, z) / (2 * AZ), -0.5, 0.5), (Y - V0) / (V1 - V0)];
}

// vertex rows: balanced density preserving full facial sculpt while cutting head triangles & startup build ~4x
const ROWS = (() => {
  const ys = [TOP, 0.233, 0.224, 0.21, 0.194, 0.178, 0.164, 0.152],
    add = (from: number, to: number, step: number) => {
      for (let y = from; y > to + 1e-6; y -= step) ys.push(y);
    };
  add(0.146, 0.104, 0.0045);
  add(0.104, 0.084, 0.007);
  add(0.084, 0.034, 0.0045);
  add(0.034, 0.003, 0.007);
  ys.push(0.003, 0.0012);
  return ys;
})();
// vertex columns: ~3 degrees across the face, opening smoothly toward the back
const COLS = (() => {
  const half = [0];
  for (let d = 0; d < 180; ) half.push((d += mix(mix(3.2, 7.5, ramp(34, 52, d)), 16, ramp(92, 114, d))));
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
  const lean = 0.36, back = new Vector3(side * Math.sin(lean), 0, -Math.cos(lean)), out = new Vector3(side * Math.cos(lean), 0, Math.sin(lean)),
    up = new Vector3(0, 1, -0.16).normalize(), centre = new Vector3(side * 0.078, 0.1165, 0.001);
  back.addScaledVector(up, -back.dot(up)).normalize();
  return grid(
    28,
    9,
    (u, t) => {
      const phi = u * TAU, cs = Math.cos(phi), sn = Math.sin(phi),
        w = cs * (cs > 0 ? 0.019 : 0.012) * (sn < -0.5 ? mix(1, 0.72, ramp(-0.5, -1, sn)) : 1),
        h = sn * (sn > 0 ? 0.033 : 0.031),
        rim = ramp(-0.8, -0.4, sn),
        lift =
          0.0062 * t ** 1.4 * (cs > 0 ? 1 : 0.2) + // the back edge stands off the head
          0.0044 * bump(t - 0.93, 0.08) * rim - // rolled helix
          0.003 * bump(t - 0.74, 0.08) * rim + // scapha groove
          0.003 * bump(t - 0.52, 0.1) * ramp(-0.2, 0.4, cs + 0.5 * sn) - // antihelix
          0.0065 * bump(t, 0.33) + // concha bowl
          0.0042 * bump(t - 0.6, 0.14) * bump(Math.abs(phi - PI), 0.5) + // tragus
          0.0015 * bump(t - 0.7, 0.3) * ramp(-0.6, -1, sn), // lobe
        p = centre.clone().addScaledVector(back, w * t).addScaledVector(up, h * t).addScaledVector(out, lift),
        ao = 0.92 - 0.7 * bump(t, 0.36) - 0.34 * bump(t - 0.74, 0.08) * rim;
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
const browMid = (q: number) => [mix(0.0095, 0.0535, q), 0.1352 + 0.0042 * Math.sin(q * PI * 0.85) - 0.0022 * q * q] as const,
  browThick = (q: number) => mix(0.0058, 0.0016, q ** 1.15);
function browGeometry() {
  const hairs: BufferGeometry[] = [];
  let id = 0;
  for (const side of [-1, 1])
    for (const row of [-0.36, 0, 0.36])
      for (let i = 0; i < 16; i++) {
        const r = (k: number) => hash(++id * 5.3 + k * 13.1),
          q = clamp((i + r(1) * 0.9) / 16), [bx, by] = browMid(q),
          X = bx, Y = by + (row + (r(2) - 0.5) * 0.25) * browThick(q),
          ang = mix(1.05, 0.08, q ** 0.6) - row * 0.5 + (r(3) - 0.5) * 0.22, len = 0.0068 * (1 - 0.35 * q) * (0.8 + 0.4 * r(4)),
          dx = Math.cos(ang) * len, dy = Math.sin(ang) * len, nx = -Math.sin(ang) * 0.00042, ny = Math.cos(ang) * 0.00042,
          lift = (px: number, py: number): V3 => {
            const th = frontTheta(side * px, py), p = headPoint(th, py), n = headNormal(th, py);
            return [p[0] + n.x * 0.0005, p[1] + n.y * 0.0005, p[2] + n.z * 0.0005];
          },
          a = lift(X - dx * 0.4 + nx, Y - dy * 0.4 + ny), b = lift(X - dx * 0.4 - nx, Y - dy * 0.4 - ny), c = lift(X + dx * 0.6, Y + dy * 0.6),
          shade = 0.75 + 0.5 * r(5);
        hairs.push(grid(1, 1, (u, v) => ({ p: v ? c : u ? b : a, c: shade })));
      }
  return merged(hairs);
}

// ---- hair: a close scalp layer cut ragged at the hairline, shingled short layers, and swept locks on top ----
const hairline = curve([[0, 0.197], [20, 0.199], [38, 0.203], [50, 0.197], [58, 0.168], [64, 0.137], [72, 0.109], [80, 0.111], [86, 0.14], [96, 0.153], [106, 0.138], [114, 0.106], [126, 0.089], [180, 0.078]]);
function scalpGeometry() {
  return grid(
    44,
    6,
    (u, v) => {
      // no hairline is a clean arc: it wanders a couple of millimetres
      const th = (u * 2 - 1) * PI, low = hairline(Math.abs(th) / DEG) + 0.0022 * Math.sin(th * 11) + 0.0014 * Math.sin(th * 29 + 1),
        Y = mix(low, TOP - 0.0006, v ** 1.25),
        p = headPoint(th, Y), n = headNormal(th, Y), d = Y - low, off = 0.0012 + 0.0036 * sm(d / 0.012);
      return {
        p: [p[0] + n.x * off, p[1] + n.y * off, p[2] + n.z * off],
        // the first centimetre of the map is the ragged hairline; the rest covers the scalp
        uv: [u * 10, d < 0.012 ? (0.3 * d) / 0.012 : 0.3 + (0.7 * (d - 0.012)) / (TOP - low - 0.012)],
        c: 0.62 + 0.3 * sm(d / 0.03),
      };
    },
    { wrapU: true },
  );
}
/** three overlapping bands of short locks around the sides and back, tips pointing down */
function layerGeometry() {
  const bands: BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const f1 = Math.min(0.97, 1 - k / 3), f0 = 1 - (k + 1.3) / 3 - 0.04;
    bands.push(
      grid(
        36,
        3,
        (u, v) => {
          const th = (u * 2 - 1) * PI + k * 0.4, low = hairline(Math.abs(Math.atan2(Math.sin(th), Math.cos(th))) / DEG),
            f = mix(f1, f0, v), Y = mix(low, TOP - 0.0006, Math.max(-0.04, f) ** 1.0),
            // shingled: each band is rooted under the tips of the one above; the lowest lies down onto the skin
            p = headPoint(th, Y), n = headNormal(th, Y), off = 0.0022 + (k === 2 ? 0.0016 : 0.0042) * v;
          return { p: [p[0] + n.x * off, p[1] + n.y * off, p[2] + n.z * off], uv: [u * 15 + k * 0.37, v], c: 0.8 + 0.25 * v };
        },
        { wrapU: true, flip: true },
      ),
    );
  }
  return merged(bands);
}

const DOME_N = 2.1;
/** the crown of the head above a top-view position */
function domePoint(x: number, z: number) {
  const zz = z + 0.008, D = zz >= 0 ? 0.1085 : 0.086,
    e = (Math.abs(x / 0.0775) ** DOME_N + Math.abs(zz / D) ** DOME_N) ** (1 / DOME_N), k = e > 0.985 ? 0.985 / e : 1,
    t = Math.max(0, 1 - Math.min(e, 0.985) ** 2.3) ** (1 / 2.3);
  return new Vector3(x * k, DOME + t * (TOP - DOME), zz * k - 0.008);
}
function domeNormal(x: number, z: number) {
  const e = 2e-3;
  return domePoint(x, z + e).sub(domePoint(x, z - e)).cross(domePoint(x + e, z).sub(domePoint(x - e, z))).normalize();
}
function lock(x0: number, z0: number, fx: number, fz: number, L: number, H: number, w: number, rest: number, seed: number) {
  const SEG = 4, centre: Vector3[] = [], normal: Vector3[] = [], bend = (seed - 0.5) * 0.02;
  for (let k = 0; k <= SEG; k++) {
    const s = k / SEG, x = x0 + fx * L * s - fz * bend * s * s, z = z0 + fz * L * s + fx * bend * s * s, n = domeNormal(x, z);
    // rooted inside the scalp layer, lifted through the middle, tip resting on the hair behind
    centre.push(domePoint(x, z).addScaledVector(n, 0.004 + (rest - 0.004) * s + H * Math.sin(PI * s ** 0.75)));
    normal.push(n);
  }
  const flip = seed > 0.5,
    geo = grid(2, SEG, (u, _v, i, j) => {
      const t = centre[Math.min(SEG, j + 1)].clone().sub(centre[Math.max(0, j - 1)]).normalize(),
        side = new Vector3().crossVectors(t, normal[j]).normalize(), width = w * (0.8 + 0.2 * Math.sin((PI * j) / SEG)),
        p = centre[j].clone().addScaledVector(side, (i - 1) * width * 0.5).addScaledVector(normal[j], i === 1 ? width * 0.2 : 0);
      return { p: [p.x, p.y, p.z], uv: [flip ? 1 - u : u, j / SEG], c: 0.82 + 0.36 * seed };
    }),
    nr = geo.getAttribute("normal"), v = new Vector3();
  // shade the locks as one mass: lean every normal toward the scalp's
  for (let j = 0; j <= SEG; j++)
    for (let i = 0; i < 3; i++) {
      const at = j * 3 + i;
      v.set(nr.getX(at), nr.getY(at), nr.getZ(at)).lerp(normal[j], 0.55).normalize();
      nr.setXYZ(at, v.x, v.y, v.z);
    }
  return geo;
}
function lockGeometry() {
  const out: BufferGeometry[] = [];
  let id = 0;
  for (let row = 0; row < 8; row++) {
    const z0 = 0.088 - row * 0.0215, zz = z0 + 0.008, D = zz >= 0 ? 0.1085 : 0.086,
      span = 0.0775 * Math.sqrt(Math.max(0, 0.86 - (zz / D) ** 2)), count = Math.max(1, Math.round((span * 2) / 0.0175));
    for (let k = 0; k < count; k++) {
      const r = (n: number) => hash(++id * 3.7 + n * 17.3),
        x0 = count === 1 ? 0 : mix(-span, span, (k + 0.5 + (r(1) - 0.5) * 0.6) / count),
        side = clamp(Math.abs(x0) / 0.05), front = ramp(0, 0.085, z0),
        // swept back and across on top, falling outward over the short sides
        fx = 0.32 + Math.sign(x0) * side ** 2 * 1.1 + (r(2) - 0.5) * 0.25, fz = -1 + side * 0.5, fl = Math.hypot(fx, fz);
      out.push(
        lock(
          x0, z0, fx / fl, fz / fl,
          mix(0.056, 0.082, front) * (1 - 0.3 * side) * (0.85 + 0.3 * r(3)),
          mix(0.006, 0.02, front ** 1.5) * (1 - 0.6 * side) * (0.8 + 0.4 * r(4)),
          0.025 * (0.85 + 0.3 * r(5)),
          0.0095 + (id % 5) * 0.0008,
          r(6),
        ),
      );
    }
  }
  return merged(out);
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
}
let HEAD: HeadParts | null = null;
export function headParts(): HeadParts {
  if (HEAD) return HEAD;
  const lid = lidGeometry();
  return (HEAD = {
    face: headGeometry(),
    flesh: merged([
      earGeometry(-1),
      earGeometry(1),
      ...[-1, 1].map((s) => G(new SphereGeometry(0.0145, 14, 10), [s * (EYE.x - 0.004), EYE.y, EYE.z - 0.005], [0, 0, 0], [1, 1, 1], [0.3, 0.13, 0.12])),
    ]),
    eye: eyeGeometry(),
    lid: [mirrorX(lid), lid],
    brows: browGeometry(),
    scalp: scalpGeometry(),
    layers: layerGeometry(),
    locks: lockGeometry(),
  });
}

// ---- painted textures ----
// 1024x512 keeps razor-sharp facial detail while using 4x less VRAM & painting ~40x faster.
const FW = 1024, FH = 512, SY = FH / (V1 - V0), FS = FW / 2048;
const css = (c: Color, a = 1) => {
  const h = c.getHex();
  return `rgba(${h >> 16},${(h >> 8) & 255},${h & 255},${a})`;
};
type XY = [number, number];
/** round off a polyline given in face metres */
function rounded(pts: XY[], closed: boolean, per = 5) {
  const n = pts.length, out: XY[] = [], at = (i: number) => (closed ? pts[((i % n) + n) % n] : pts[clamp(i, 0, n - 1)]);
  for (let i = 0; i < (closed ? n : n - 1); i++)
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t, p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2),
        w = [-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1, -1.5 * t3 + 2 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2];
      out.push([p0[0] * w[0] + p1[0] * w[1] + p2[0] * w[2] + p3[0] * w[3], p0[1] * w[0] + p1[1] * w[1] + p2[1] * w[2] + p3[1] * w[3]]);
    }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/** the face map for one skin tone: tone zones, shading, lips, stubble, and the eye openings cut to alpha */
export function faceTexture(skinHex: string) {
  return sharedTexture(`face:${skinHex}`, () =>
    canvasTexture(
      FW,
      FH,
      (g) => {
        const skin = new Color(skinHex),
          luma = 0.2126 * skin.r + 0.7152 * skin.g + 0.0722 * skin.b,
          darkSkin = luma < 0.28,
          tone = (target: string, t: number) => skin.clone().lerp(new Color(target), t),
          flush = darkSkin ? tone("#8a2b24", 0.32) : tone("#b0322c", 0.4),
          shadow = darkSkin ? skin.clone().multiplyScalar(0.45) : tone("#3b1a12", 0.6),
          cool = darkSkin ? tone("#2b2936", 0.35) : tone("#4d5a60", 0.35),
          lip = darkSkin ? tone("#5e2422", 0.52) : tone("#9a3634", 0.64),
          dark = skin.clone().multiplyScalar(0.06),
          stubble = darkSkin ? tone("#120d0a", 0.72) : tone("#221a15", 0.8),
          scalp = tone("#1b1512", 0.72),
          px = (X: number, Y: number): XY => {
            const [u, v] = faceUV(frontTheta(X, Y), Y);
            return [u * FW, (1 - v) * FH];
          },
          polar = (thetaDeg: number, Y: number): XY => {
            const [u, v] = faceUV(thetaDeg * DEG, Y);
            return [u * FW, (1 - v) * FH];
          },
          scaleX = (X: number, Y: number) => Math.abs(px(X + 0.002, Y)[0] - px(X - 0.002, Y)[0]) / 0.004,
          blob = (X: number, Y: number, rx: number, ry: number, c: Color, a: number) => {
            const [x, y] = px(X, Y), w = rx * scaleX(X, Y), gr = g.createRadialGradient(0, 0, 0, 0, 0, w);
            gr.addColorStop(0, css(c, a));
            gr.addColorStop(0.5, css(c, a * 0.6));
            gr.addColorStop(1, css(c, 0));
            g.save();
            g.translate(x, y);
            g.scale(1, (ry * SY) / w);
            g.fillStyle = gr;
            g.beginPath();
            g.arc(0, 0, w, 0, TAU);
            g.fill();
            g.restore();
          },
          trace = (pts: XY[], close: boolean) => {
            g.beginPath();
            pts.forEach(([X, Y], i) => {
              const [x, y] = px(X, Y);
              if (i) g.lineTo(x, y);
              else g.moveTo(x, y);
            });
            if (close) g.closePath();
          },
          both = (fn: (s: number) => void) => {
            fn(-1);
            fn(1);
          };
        g.lineCap = g.lineJoin = "round";
        g.fillStyle = css(skin.clone().multiplyScalar(0.925));
        g.fillRect(0, 0, FW, FH);

        // ---- tone zones: warm blood in cheeks, nose and chin; cooler undertone on jaw ----
        blob(0, 0.176, 0.05, 0.026, new Color("#fff2df"), 0.09);
        both((s) => blob(s * 0.043, 0.086, 0.032, 0.025, flush, 0.34));
        blob(0, 0.083, 0.015, 0.015, flush, 0.28);
        blob(0, 0.02, 0.02, 0.013, flush, 0.12);
        blob(0, 0.036, 0.06, 0.04, cool, 0.08);
        both((s) => blob(s * 0.05, 0.045, 0.03, 0.035, cool, 0.08));

        // ---- form shading: where the sculpt turns away from the light ----
        both((s) => {
          blob(s * EYE.x, 0.1262, 0.021, 0.0105, shadow, 0.34); // under the brow
          blob(s * 0.0165, 0.119, 0.007, 0.012, shadow, 0.3); // beside the bridge
          blob(s * 0.033, 0.1105, 0.015, 0.0055, cool, 0.18); // under the eye
          blob(s * 0.0105, 0.098, 0.004, 0.02, shadow, 0.14); // nose wall
          blob(s * 0.0188, 0.0762, 0.004, 0.0062, shadow, 0.32); // crease of the nostril wing
          blob(s * 0.0272, 0.0462, 0.0042, 0.0042, shadow, 0.28); // mouth corner
          blob(s * 0.052, 0.068, 0.017, 0.02, shadow, 0.1); // under the cheekbone
          g.strokeStyle = css(shadow, 0.1);
          g.lineWidth = 12 * FS;
          trace(rounded([[s * 0.0195, 0.0745], [s * 0.0255, 0.062], [s * 0.031, 0.05]], false), false);
          g.stroke();
        });
        blob(0, 0.0672, 0.0085, 0.003, shadow, 0.26);
        blob(0, 0.0336, 0.015, 0.0038, shadow, 0.34);
        blob(0, 0.005, 0.05, 0.009, shadow, 0.38);
        both((s) => {
          // the crease curling round each nostril wing
          g.strokeStyle = css(shadow, 0.28);
          g.lineWidth = 6 * FS;
          trace(rounded([[s * 0.0128, 0.0838], [s * 0.0172, 0.0806], [s * 0.019, 0.0756], [s * 0.0172, 0.0706]], false), false);
          g.stroke();
          // nostrils
          const [x, y] = px(s * 0.0078, 0.0689);
          g.save();
          g.translate(x, y);
          g.rotate(s * 0.35);
          g.fillStyle = css(dark, 0.8);
          g.beginPath();
          g.ellipse(0, 0, 15 * FS, 6 * FS, 0, 0, TAU);
          g.fill();
          g.restore();
        });

        // ---- brows: a soft shadow that carries the brow at a distance (the hairs are modelled) ----
        both((s) => {
          const upper: XY[] = [], lower: XY[] = [];
          for (let i = 0; i <= 10; i++) {
            const q = i / 10, [bx, by] = browMid(q), th = browThick(q) * 0.5;
            upper.push([s * bx, by + th]);
            lower.unshift([s * bx, by - th]);
          }
          g.fillStyle = css(shadow, 0.44);
          g.strokeStyle = css(shadow, 0.22);
          g.lineWidth = 9 * FS;
          trace([...upper, ...lower], true);
          g.fill();
          g.stroke();
        });

        // ---- lips ----
        const line: XY[] = [[-0.0255, 0.0466], [-0.015, 0.0462], [-0.006, 0.0467], [0, 0.0461], [0.006, 0.0467], [0.015, 0.0462], [0.0255, 0.0466]],
          upper = rounded([...line, [0.018, 0.05], [0.01, 0.0529], [0.0045, 0.0541], [0, 0.0529], [-0.0045, 0.0541], [-0.01, 0.0529], [-0.018, 0.05]], true),
          lower = rounded([...line, [0.019, 0.0424], [0.011, 0.0387], [0, 0.0371], [-0.011, 0.0387], [-0.019, 0.0424]], true);
        for (const [shape, c] of [[lower, lip], [upper, lip.clone().multiplyScalar(0.84)]] as const) {
          g.fillStyle = css(c, 0.84);
          g.strokeStyle = css(c, 0.3);
          g.lineWidth = 7 * FS;
          trace(shape, true);
          g.fill();
          g.stroke();
        }
        blob(0, 0.0408, 0.01, 0.0028, new Color("#ffefe5"), 0.24);
        g.save();
        trace([...upper, ...lower], true);
        g.clip();
        g.beginPath();
        for (let i = 0; i < 32; i++) {
          const X = (hash(i * 3.1) - 0.5) * 0.048, [x, y] = px(X, 0.046);
          g.moveTo(x, y - 34 * FS);
          g.lineTo(x + (hash(i) - 0.5) * 6 * FS, y + 40 * FS);
        }
        g.strokeStyle = css(dark, 0.055);
        g.lineWidth = 1.5 * FS;
        g.stroke();
        g.restore();
        g.strokeStyle = css(tone("#3a1210", 0.8), 0.85);
        g.lineWidth = 3.2 * FS;
        trace(rounded(line, false), false);
        g.stroke();

        // ---- stubble: batched into 3 crisp canvas strokes instead of 26,000 individual draw calls ----
        for (let layer = 0; layer < 3; layer++) {
          g.strokeStyle = css(stubble, 0.16 + layer * 0.09);
          g.lineWidth = (1.0 + layer * 0.3) * FS;
          g.beginPath();
          const count = 900;
          for (let i = 0; i < count; i++) {
            const idx = layer * count + i;
            const r = (k: number) => hash(idx * 1.37 + k * 91.7), th = (r(1) * 2 - 1) * 94, Y = 0.002 + r(2) * 0.095, ath = Math.abs(th),
              frontal = ath < 62;
            if (frontal && Y > 0.0375 && Y < 0.0545 && ath < 22) continue; // lips
            const cheek = mix(0.037, 0.1, ramp(14, 82, ath)),
              density = Math.max(
                ramp(cheek + 0.012, cheek - 0.01, Y) * ramp(95, 82, ath),
                frontal ? bump(Y - 0.0605, 0.006) * ramp(26, 17, ath) * (1 - 0.45 * bump(th, 2.2)) : 0,
              );
            if (r(3) > density * 0.92) continue;
            const [x, y] = polar(th, Y);
            g.moveTo(x, y);
            g.lineTo(x + (r(6) - 0.5) * 2.5 * FS, y + (1.6 + r(7) * 2.4) * FS);
          }
          g.stroke();
        }

        // ---- subtle skin micro-variation (batched, no main-thread stall) ----
        for (const [style, start, count] of [
          [css(flush, 0.035), 0, 260],
          [css(shadow, 0.045), 260, 160],
          ["rgba(255,244,236,0.025)", 420, 180],
        ] as const) {
          g.fillStyle = style;
          g.beginPath();
          for (let i = start; i < start + count; i++) {
            const x = hash(i * 3.3) * FW, y = hash(i * 7.9) * FH, rad = (2 + hash(i * 5.1) * 5) * FS;
            g.moveTo(x + rad, y);
            g.arc(x, y, rad, 0, TAU);
          }
          g.fill();
        }
        for (const [X, Y, r] of [[0.041, 0.071, 2.6], [-0.03, 0.156, 2.1], [-0.047, 0.04, 2.2], [0.019, 0.108, 1.6]] as const) {
          const [x, y] = px(X, Y);
          g.fillStyle = css(tone("#3d2418", 0.75), 0.5);
          g.beginPath();
          g.arc(x, y, r * FS, 0, TAU);
          g.fill();
        }

        // ---- scalp: shadowed under the hair, feathered at the hairline ----
        for (let k = 0; k < 10; k++) {
          const grow = 0.011 - k * 0.0014;
          g.fillStyle = css(scalp, k < 8 ? 0.08 : 0.34);
          g.beginPath();
          g.moveTo(0, 0);
          for (let th = -115; th <= 115; th += 4) {
            const [x, y] = polar(th, hairline(Math.abs(th)) - grow);
            g.lineTo(th === -115 ? 0 : th === 115 ? FW : x, y);
          }
          g.lineTo(FW, 0);
          g.closePath();
          g.fill();
        }

        // ---- eyes: crease, lash lines, tear duct, then the opening itself ----
        both((s) => {
          const edge = (t: number, y: number): XY => [s * (EYE.x + lids(t).x), EYE.y + y],
            run = (from: number, to: number, fn: (t: number) => number, n = 20) =>
              Array.from({ length: n + 1 }, (_, i) => {
                const t = mix(from, to, i / n);
                return edge(t, fn(t));
              });
          g.strokeStyle = css(shadow, 0.5);
          g.lineWidth = 5 * FS;
          trace(run(-0.82, 0.96, (t) => lids(t).up + 0.0034 * (1 - 0.3 * t * t)), false); // fold of the upper lid
          g.stroke();
          g.strokeStyle = css(shadow, 0.2);
          g.lineWidth = 6 * FS;
          trace(run(-0.7, 0.8, (t) => lids(t).lo - 0.0036), false); // lower lid bag
          g.stroke();
          g.strokeStyle = css(dark, 0.94);
          g.lineWidth = 7 * FS;
          trace(run(-0.9, 1.06, (t) => lids(Math.min(1, t)).up + 0.0004 + 0.0012 * clamp(t - 1, 0, 1) * 12), false); // upper lash line
          g.stroke();
          g.strokeStyle = css(tone("#5a2a20", 0.8), 0.52);
          g.lineWidth = 3 * FS;
          trace(run(-0.6, 1, (t) => lids(t).lo - 0.0003), false); // lower lash line
          g.stroke();
          // short lower lashes
          g.strokeStyle = css(dark, 0.28);
          g.lineWidth = 1.2 * FS;
          g.beginPath();
          for (let i = 0; i < 12; i++) {
            const t = -0.3 + i * 0.105, [x, y] = px(...edge(t, lids(t).lo - 0.0003));
            g.moveTo(x, y);
            g.lineTo(x + s * (1 + t * 3) * FS, y + 4 * FS);
          }
          g.stroke();
          blob(s * (EYE.x - EYE.half * 0.93), EYE.y - 0.0005, 0.0034, 0.0026, new Color("#c9675f"), 0.9); // tear duct
          g.globalCompositeOperation = "destination-out";
          g.fillStyle = "#000";
          trace([...run(-0.84, 1, (t) => lids(t).up, 24), ...run(1, -0.84, (t) => lids(t).lo, 24)], true);
          g.fill();
          g.globalCompositeOperation = "source-over";
        });
      },
      false,
    ),
  );
}

/** an eyeball seen from the front: clean sclera, luminous fibrous iris, deep pupil, crisp catchlights */
export function eyeTexture(irisHex: string) {
  return sharedTexture(`eye:${irisHex}`, () =>
    canvasTexture(
      256,
      256,
      (g) => {
        const C = 128, R = (0.0058 / EYE.r) * 128, iris = new Color(irisHex),
          white = g.createRadialGradient(C, C, R, C, C, 128);
        white.addColorStop(0, "#f2ece8");
        white.addColorStop(0.45, "#dfd5ce");
        white.addColorStop(1, "#b4877d");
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
        const pupil = g.createRadialGradient(C, C, R * 0.28, C, C, R * 0.38);
        pupil.addColorStop(0, "#050406");
        pupil.addColorStop(1, "rgba(5,4,6,0)");
        g.fillStyle = pupil;
        g.beginPath();
        g.arc(C, C, R * 0.38, 0, TAU);
        g.fill();
        // Upper lid soft shadow
        const lid = g.createLinearGradient(0, 56, 0, 132);
        lid.addColorStop(0, "rgba(24,9,7,0.72)");
        lid.addColorStop(0.42, "rgba(24,9,7,0.42)");
        lid.addColorStop(0.75, "rgba(24,9,7,0.12)");
        lid.addColorStop(1, "rgba(24,9,7,0)");
        g.fillStyle = lid;
        g.fillRect(0, 0, 256, 132);
        // Dual expressive specular catchlights for lifelike sparkle
        g.fillStyle = "rgba(255,253,245,0.92)";
        g.beginPath();
        g.ellipse(C - R * 0.28, C - R * 0.28, R * 0.16, R * 0.12, -0.45, 0, TAU);
        g.fill();
        g.fillStyle = "rgba(255,245,230,0.45)";
        g.beginPath();
        g.arc(C + R * 0.25, C + R * 0.22, R * 0.075, 0, TAU);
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
