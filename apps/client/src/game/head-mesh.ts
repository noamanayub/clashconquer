// The head under every face: the MakeHuman base mesh (CC0) and its shapes, blended into one person after another.
// Paint, hair, beards and brows do not know this mesh. They live on a plain map of a head: an angle around it and a
// height, or a frontal position (X, Y), in metres. `chart` takes a point of the mesh to that map, `spot` goes back.
import { BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute } from "three";
import { clamp, mix, ramp, sm, type V3 } from "./avatar-geo";
import type { FaceShape } from "./face-looks";

const PI = Math.PI;
async function load(): Promise<ArrayBuffer> {
  const file = "models/human.bin";
  if (typeof document === "undefined") {
    const fs = "node:fs/promises", { readFile } = (await import(/* @vite-ignore */ fs)) as typeof import("node:fs/promises"), raw = await readFile(new URL(["..", "..", "public", file].join("/"), import.meta.url));
    return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  }
  for (let tries = 0; ; tries++) {
    try {
      const answer = await fetch(`/${file}`);
      if (answer.ok) return await answer.arrayBuffer();
      throw new Error(`${file}: ${answer.status}`);
    } catch (error) {
      if (tries === 4) throw error;
      await new Promise((wait) => setTimeout(wait, 400 * 2 ** tries));
    }
  }
}
type Run = [at: number, size: number];
interface File { head: { unit: number; points: Run; quads: Run; open: Run; ear: number[]; rims: number[][][]; lips: number[] }; shapes: [string, number, Run, Run][] }
const bytes = await load(), text = new Uint32Array(bytes, 0, 1)[0]!, file = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, text))) as File, from = 4 + text;

const packed = new Int16Array(bytes, from + file.head.points[0], file.head.points[1]), quads = new Uint16Array(bytes, from + file.head.quads[0], file.head.quads[1]), open = new Uint8Array(bytes, from + file.head.open[0], file.head.open[1]);
/** the base, neither man nor woman yet */
const BASE = Float32Array.from(packed, (v) => v * file.head.unit), COUNT = BASE.length / 3;
interface Shape { index: Uint32Array; move: Float32Array }
const SHAPES = new Map<string, Shape>(file.shapes.map(([name, unit, at, by]) => {
  const index = new Uint32Array(new Uint16Array(bytes, from + at[0], at[1])), raw = new Int8Array(bytes, from + by[0], by[1]);
  for (let i = 1; i < index.length; i++) index[i]! += index[i - 1]!;
  return [name, { index, move: Float32Array.from(raw, (v) => v * unit) }];
}));
// its neck leans forward from a bent back; ours stands on an upright one
const UPRIGHT = curve([[-0.033, 0.0195], [-0.021, 0.0165], [-0.0097, 0.0117], [0.002, 0.005], [0.0136, 0]]);
for (let i = 0; i < COUNT; i++) BASE[i * 3 + 2]! += UPRIGHT(BASE[i * 3 + 1]!) * ramp(0.07, 0.045, BASE[i * 3 + 2]!);
const isEar = new Uint8Array(COUNT);
for (const v of file.head.ear) isEar[v] = 1;
/** how far above the end of the head each point lies, along the neck */
const RIM = Float32Array.from({ length: COUNT }, (_, i) => BASE[i * 3 + 1]! + 0.6 * Math.max(0, BASE[i * 3 + 2]! + 0.005));
/** rings of the +x eye opening, from the ball outward */
const RIMS = file.head.rims[0]!;

// ---- the plain map: slices of a skull, by height ----
export const TOP = 0.238, DOME = 0.15;
/** smooth, overshoot-free curve through [key, value] pairs (keys ascending) */
export function curve(keys: [number, number][]) {
  const last = keys.length - 1;
  return (y: number) => {
    if (y <= keys[0]![0]) return keys[0]![1];
    if (y >= keys[last]![0]) return keys[last]![1];
    let i = 0;
    while (keys[i + 1]![0] < y) i++;
    const t = (y - keys[i]![0]) / (keys[i + 1]![0] - keys[i]![0]), v0 = keys[Math.max(0, i - 1)]![1], v1 = keys[i]![1], v2 = keys[i + 1]![1], v3 = keys[Math.min(last, i + 2)]![1],
      v = 0.5 * (2 * v1 + (v2 - v0) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t * t + (3 * v1 - v0 - 3 * v2 + v3) * t * t * t);
    return clamp(v, Math.min(v1, v2), Math.max(v1, v2));
  };
}
const WIDTH = curve([[0.003, 0.016], [0.008, 0.028], [0.018, 0.042], [0.03, 0.0535], [0.045, 0.0592], [0.06, 0.0625], [0.08, 0.0675], [0.1, 0.0722], [0.125, 0.0755], [0.15, 0.0775]]),
  FRONT = curve([[0.003, 0.074], [0.008, 0.087], [0.018, 0.094], [0.03, 0.0955], [0.047, 0.0975], [0.07, 0.0985], [0.1, 0.098], [0.122, 0.098], [0.135, 0.1003], [0.15, 0.1005]]),
  BACK = curve([[0.003, 0.052], [0.008, 0.034], [0.018, 0.011], [0.026, -0.007], [0.036, -0.02], [0.045, -0.028], [0.056, -0.05], [0.066, -0.0685], [0.08, -0.0805], [0.1, -0.0895], [0.125, -0.0935], [0.15, -0.094]]),
  MID = curve([[0.003, 0.062], [0.008, 0.057], [0.018, 0.044], [0.03, 0.028], [0.045, 0.016], [0.06, 0.01], [0.08, 0.004], [0.1, -0.003], [0.125, -0.007], [0.15, -0.008]]);
export interface Slice { a: number; f: number; b: number; c: number; n: number }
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
  const cs = Math.cos(theta), sn = Math.sin(theta), n = mix(2, s.n, sm((cs + 0.35) / 0.7)), d = cs >= 0 ? s.f : s.b,
    r = (Math.abs(sn / s.a) ** n + Math.abs(cs / d) ** n) ** (-1 / n);
  return [r * sn, s.c + r * cs];
}
/** angle at which the front of the plain head reaches lateral position X at height Y */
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

// ---- from the mesh to the map ----
/** heights of chin, lips, base and tip of the nose, eyes and brow: on the mesh, and where the map has them */
const LEVEL = curve([[-0.09, -0.09], [0.0031, 0.003], [0.037, 0.0365], [0.0499, 0.0466], [0.06, 0.0545], [0.067, 0.0672], [0.08, 0.081], [0.1166, 0.121], [0.134, 0.1365], [0.158, 0.158], [0.24, 0.24]]);
const LOW = -0.07;
/** angle and height on the map of a point near the mesh */
export function chart(x: number, y: number, z: number, out: [number, number]) {
  const mid = ramp(0.066, 0.05, Math.abs(x)) * ramp(0, 0.03, z);
  let Y = mid ? mix(y, LEVEL(y), mid) : y;
  const s = slice(clamp(Y, 0.02, 0.2375)), polar = Math.atan2(x, z - s.c), r = Math.hypot(x, z - s.c), [ox, oz] = slicePoint(polar, s), inner = 1 - r / Math.hypot(ox, oz - s.c);
  // what lies under the jaw follows after the chin
  if (Y < 0.05 && inner > 0) Y -= inner * 0.05 * ramp(0.05, 0.02, Y);
  const side = ramp(0.62, 0.9, Math.abs(x) / s.a);
  out[0] = z > s.c && side < 1 && Y > 0.004 ? mix(frontTheta(x, clamp(Y, 0.02, 0.2375)), polar, side) : polar;
  out[1] = clamp(Y, LOW, TOP);
  return out;
}
const CHART = new Float32Array(COUNT * 2);
for (let i = 0; i < COUNT; i++) CHART.set(chart(BASE[i * 3]!, BASE[i * 3 + 1]!, BASE[i * 3 + 2]!, [0, 0]), i * 2);

const TRIS = new Uint32Array((quads.length / 4) * 6);
for (let q = 0, t = 0; q < quads.length; q += 4, t += 6) TRIS.set([quads[q]!, quads[q + 1]!, quads[q + 2]!, quads[q]!, quads[q + 2]!, quads[q + 3]!], t);

// ---- and back: for every cell of the map, the triangle that lies there ----
const NT = 192, NY = 150, CELL = new Int32Array(NT * NY).fill(-1), BARY = new Float32Array(NT * NY * 2), HOLES: [cell: number, a: number, b: number, t: number][] = [];
{
  const depth = new Float32Array(NT * NY).fill(-1), S = (TOP - LOW) / (NY - 1);
  for (let t = 0; t < TRIS.length; t += 3) {
    const v = [TRIS[t]!, TRIS[t + 1]!, TRIS[t + 2]!];
    if (v.some((k) => isEar[k])) continue;
    const a = v.map((k) => (CHART[k * 2]! / (2 * PI) + 0.5) * NT), h = v.map((k) => (CHART[k * 2 + 1]! - LOW) / S);
    if (Math.max(...a) - Math.min(...a) > NT / 2) for (let k = 0; k < 3; k++) if (a[k]! < NT / 2) a[k]! += NT;
    const area = (a[1]! - a[0]!) * (h[2]! - h[0]!) - (a[2]! - a[0]!) * (h[1]! - h[0]!);
    if (Math.abs(area) < 1e-9) continue;
    const far = Math.max(...v.map((k) => Math.hypot(BASE[k * 3]!, BASE[k * 3 + 2]!)));
    for (let j = Math.max(0, Math.ceil(Math.min(...h) - 1e-6)); j <= Math.min(NY - 1, Math.max(...h) + 1e-6); j++) for (let i = Math.ceil(Math.min(...a) - 1e-6); i <= Math.max(...a) + 1e-6; i++) {
      const u = ((i - a[0]!) * (h[2]! - h[0]!) - (a[2]! - a[0]!) * (j - h[0]!)) / area, w = ((a[1]! - a[0]!) * (j - h[0]!) - (i - a[0]!) * (h[1]! - h[0]!)) / area, c = j * NT + (((i % NT) + NT) % NT);
      if (u < -1e-4 || w < -1e-4 || u + w > 1.0001 || depth[c]! > far) continue;
      depth[c] = far; CELL[c] = t; BARY[c * 2] = u; BARY[c * 2 + 1] = w;
    }
  }
  // behind the ears and at the crown nothing lies there: go straight from one side of the gap to the other
  for (let j = 0; j < NY; j++) for (let i = 0; i < NT; i++) {
    const c = j * NT + i;
    if (CELL[c]! >= 0) continue;
    let l = 1, r = 1;
    while (l < NT && CELL[j * NT + ((i - l + NT) % NT)]! < 0) l++;
    while (r < NT && CELL[j * NT + ((i + r) % NT)]! < 0) r++;
    if (l < NT) HOLES.push([c, j * NT + ((i - l + NT) % NT), j * NT + ((i + r) % NT), l / (l + r)]);
    else { let k = j; while (k > 0 && CELL[k * NT + i]! < 0) k--; HOLES.push([c, k * NT + i, k * NT + i, 0]); }
  }
}
/** a field given at the points of the mesh, laid out on the map */
function lay(field: Float32Array) {
  const out = new Float32Array(NT * NY * 3);
  for (let c = 0; c < NT * NY; c++) {
    const t = CELL[c]!;
    if (t < 0) continue;
    const u = BARY[c * 2]!, w = BARY[c * 2 + 1]!, a = TRIS[t]! * 3, b = TRIS[t + 1]! * 3, d = TRIS[t + 2]! * 3;
    for (let k = 0; k < 3; k++) out[c * 3 + k] = field[a + k]! * (1 - u - w) + field[b + k]! * u + field[d + k]! * w;
  }
  for (const [c, a, b, t] of HOLES) for (let k = 0; k < 3; k++) out[c * 3 + k] = mix(out[a * 3 + k]!, out[b * 3 + k]!, t);
  return out;
}
function read(map: Float32Array, theta: number, Y: number, out: V3) {
  const a = (theta / (2 * PI) + 0.5) * NT, h = clamp((Y - LOW) / (TOP - LOW)) * (NY - 1), i = Math.floor(a), j = Math.min(NY - 2, Math.floor(h)), u = a - i, v = h - j,
    i0 = ((i % NT) + NT) % NT, i1 = (i0 + 1) % NT, p = (j * NT + i0) * 3, q = (j * NT + i1) * 3, up = NT * 3;
  for (let k = 0; k < 3; k++) out[k] = (map[p + k]! * (1 - u) + map[q + k]! * u) * (1 - v) + (map[p + up + k]! * (1 - u) + map[q + up + k]! * u) * v;
  return out;
}

const PLAIN = lay(BASE);
/** the base head at an angle and a height of the map */
export const headPoint = (theta: number, Y: number): V3 => read(PLAIN, theta, Y, [0, 0, 0]);

// ---- one person ----
export type Weights = [name: string, weight: number][];
/** below 0 the first shape, above 0 the second */
const pair = (less: string, more: string, w: number): Weights => [[w < 0 ? less : more, Math.abs(w)]], both = (name: string, w: number) => pair(`${name}-decr`, `${name}-incr`, w);
/** what makes a base head this person. A trait of 1 is the edge of what is common, so no shape goes all the way. */
export function weightsOf(s: FaceShape): Weights {
  const man = s.female ? 0 : 1, old = clamp((s.age - 35) / 35), flesh = s.flesh ?? 0, plus = Math.max(0, flesh), less = Math.max(0, -flesh), { jaw, cheek, faceLen, chin, tip, bridge, noseW, noseL, brow, eyeX, eyeZ, lips } = s;
  return [
    // the build of the skull
    ["bold", man * 0.42 + Math.max(0, brow) * 0.14],
    ["head-square", man * 0.2 + 0.22 * Math.max(0, jaw)], ["head-oval", (1 - man) * 0.16 + 0.3 * Math.max(0, -jaw)], ["head-rectangular", 0.3 * Math.max(0, faceLen) * (0.6 + 0.4 * man)], ["head-round", 0.28 * Math.max(0, -faceLen) + 0.18 * plus],
    ["head-triangular", 0.16 * Math.max(0, -s.cheekbone)], ["head-diamond", 0.16 * Math.max(0, s.cheekbone)],
    ...both("head-scale-horiz", s.skullW * 0.3 + man * 0.12), ...both("head-scale-depth", s.skullL * 0.35), ...both("head-back-scale-depth", s.skullL * -0.2), ...both("head-scale-vert", faceLen * 0.12 + man * 0.08),
    ...pair("forehead-trans-forward", "forehead-trans-backward", s.slope * 0.3 + man * 0.12), ...both("forehead-temple", -0.2 * old - 0.15 * less + 0.2 * plus), ...both("forehead-scale-vert", s.slope * 0.2), ["forehead-nubian-incr", 0.3 * Math.max(0, -s.slope)],
    // brow and eyes
    ...pair("eyebrows-trans-backward", "eyebrows-trans-forward", brow * 0.3 + man * 0.3 - 0.1), ...pair("eyebrows-trans-up", "eyebrows-trans-down", man * 0.35 + brow * 0.2 + old * 0.15 - 0.1), ...pair("eyebrows-angle-down", "eyebrows-angle-up", eyeZ * 0.3),
    ...pair("eye-trans-in", "eye-trans-out", eyeX * 0.35 - 0.12), ...both("eye-scale", s.eyeSize * 0.3 - man * 0.18 + (1 - man) * 0.12), ...both("eye-height2", s.eyeSize * 0.25 - old * 0.25 - man * 0.1), ...pair("eye-corner2-down", "eye-corner2-up", eyeZ * 0.4 - old * 0.25 + (1 - man) * 0.1),
    ["eye-epicanthus-in", 0.4 * Math.max(0, -bridge) * Math.max(0, eyeZ)], ...pair("eye-eyefold-up", "eye-eyefold-down", old * 0.5 + s.eyeSize * -0.3), ["eye-bag-incr", 0.15 * man + 0.55 * old], ["eye-bag-out", 0.25 * old], ...pair("eye-push2-out", "eye-push2-in", s.slope * 0.2),
    // nose
    ...both("nose-scale-horiz", noseW * 0.42 + man * 0.12), ...both("nose-nostrils-width", noseW * 0.4), ...both("nose-flaring", noseW * 0.4 + 0.05), ...both("nose-point-width", noseW * 0.35 + old * 0.15), ...both("nose-width1", noseW * 0.3 - bridge * 0.1), ...both("nose-width2", noseW * 0.35),
    ...both("nose-scale-depth", noseL * 0.35 + man * 0.2 - 0.05), ...both("nose-scale-vert", noseL * 0.25 + man * 0.12 + old * 0.12), ...both("nose-hump", bridge * 0.45), ...pair("nose-curve-concave", "nose-curve-convex", bridge * 0.35 - (1 - man) * 0.12), ...both("nose-greek", bridge * 0.25),
    ...pair("nose-point-down", "nose-point-up", tip * 0.35 + (1 - man) * 0.12 - old * 0.3), ...pair("nose-base-down", "nose-base-up", tip * 0.3), ...both("nose-volume", noseW * 0.2 + old * 0.15),
    // cheeks, jaw and chin
    ...both("cheek-bones", s.cheekbone * 0.4 + (1 - man) * 0.1 + less * 0.25 - plus * 0.2), ...both("cheek-volume", cheek * 0.45 - old * 0.3 - less * 0.35 + plus * 0.2), ...both("cheek-inner", cheek * 0.25 - less * 0.2), ...pair("cheek-trans-up", "cheek-trans-down", old * 0.5),
    ...both("chin-bones", jaw * 0.35 + man * 0.3), ...both("chin-width", s.chinW * 0.4 + man * 0.25), ...both("chin-height", chin * 0.25 + faceLen * 0.25 + man * 0.15), ...both("chin-prominent", chin * 0.35 + man * 0.1), ...both("chin-prognathism", chin * 0.15), ["chin-cleft-incr", 0.5 * man * Math.max(0, s.chinW)], ...both("chin-jaw-drop", old * 0.35 + plus * 0.55 - 0.1 * less),
    ...both("head-fat", flesh * 0.55 + cheek * 0.12), ["chin-triangle", 0.2 * (1 - man) + 0.2 * Math.max(0, -s.chinW)],
    // mouth
    ...both("mouth-upperlip-volume", lips * 0.4 - old * 0.35 - man * 0.12), ...both("mouth-lowerlip-volume", lips * 0.4 - old * 0.25), ...both("mouth-upperlip-height", lips * 0.3 - old * 0.3 - man * 0.15), ...both("mouth-lowerlip-height", lips * 0.3 - old * 0.2 - man * 0.05), ...both("mouth-scale-horiz", s.mouthW * 0.35 + man * 0.12),
    ...both("mouth-cupidsbow", lips * 0.3), ...pair("mouth-angles-down", "mouth-angles-up", 0.18 - old * 0.35 + s.mouthW * 0.12), ...both("mouth-philtrum-volume", cheek * 0.2),
    // the neck under a heavy head
    ...both("neck-scale-horiz", man * 0.35 + flesh * 0.4 + jaw * 0.1), ...both("neck-scale-depth", man * 0.3 + flesh * 0.4),
  ];
}

/** the +x eyeball of the base head */
export const EYE = { x: 0.0322, y: 0.1165, z: 0.0688, r: 0.0175 };
const rimMean = (p: Float32Array, out: V3) => { out.fill(0); for (const v of RIMS[1]!) for (let k = 0; k < 3; k++) out[k]! += p[v * 3 + k]! / RIMS[1]!.length; return out; },
  rimWidth = (p: Float32Array) => { let lo = 9, hi = -9; for (const v of RIMS[1]!) { const x = p[v * 3]!; if (x < lo) lo = x; if (x > hi) hi = x; } return hi - lo; },
  RIM0 = rimMean(BASE, [0, 0, 0]), RIMW = rimWidth(BASE);

export interface Head { points: Float32Array; normals: Float32Array; /** how far each part of the map moved from the base */ moved: Float32Array; eye: { at: V3; scale: number } }
function blend(s: FaceShape): Head {
  const p = BASE.slice(), old = clamp((s.age - 35) / 35);
  for (const [name, w] of weightsOf(s)) {
    const shape = SHAPES.get(name);
    if (!shape || w < 0.004) continue;
    for (let i = 0; i < shape.index.length; i++) { const v = shape.index[i]! * 3; for (let k = 0; k < 3; k++) p[v + k]! += shape.move[i * 3 + k]! * w; }
  }
  // hats are made for one skull: above the brow nobody's stands further out of it than hair would
  for (let v = 0; v < p.length; v += 3) {
    const x = p[v]!, y = p[v + 1]! - 0.15, z = p[v + 2]! + 0.008, high = ramp(-0.002, 0.035, y);
    if (!high) continue;
    const r = (Math.abs(x / 0.0775) ** 2.2 + Math.max(0, y / 0.088) ** 2.2 + Math.abs(z / (z > 0 ? 0.1065 : 0.086)) ** 2.2) ** (1 / 2.2), out = (r - 1) * 0.09;
    if (out <= 0) continue;
    const k = mix(1, (1 + (0.0025 * (1 - Math.exp(-out / 0.0025))) / 0.09) / r, high);
    p[v] = x * k; p[v + 1] = 0.15 + y * k; p[v + 2] = z * k - 0.008;
  }
  // ears have no shapes of their own: they grow and stand out from where they are rooted
  const size = 0.06 + s.ears * 0.09 + old * 0.08 - (s.female ? 0.05 : 0), out = 0.13 * s.ears - 0.16;
  for (const side of [1, -1]) {
    let rx = 9, ry = 0, rz = 0, n = 0;
    for (const v of file.head.ear) { const x = p[v * 3]! * side; if (x > 0) { rx = Math.min(rx, x); ry += p[v * 3 + 1]!; rz += p[v * 3 + 2]!; n++; } }
    ry /= n; rz /= n;
    for (const v of file.head.ear) {
      const x = p[v * 3]! * side;
      if (x <= 0) continue;
      const w = ramp(0, 0.006, x - rx);
      p[v * 3] = side * (rx + (x - rx) * (1 + out * w)); p[v * 3 + 1]! += (p[v * 3 + 1]! - ry) * size * w; p[v * 3 + 2]! += (p[v * 3 + 2]! - rz) * size * w;
    }
  }
  // the ball follows its opening, and the lids lie on the ball
  const c = rimMean(p, [0, 0, 0]), scale = clamp(rimWidth(p) / RIMW, 0.86, 1.14), at: V3 = [c[0] + (EYE.x - RIM0[0]) * scale, c[1] + (EYE.y - RIM0[1]) * scale, c[2] + (EYE.z - RIM0[2]) * scale], r = EYE.r * scale + 0.0002;
  for (let v = 0; v < COUNT; v++) {
    const x = Math.abs(p[v * 3]!) - at[0], y = p[v * 3 + 1]! - at[1], z = p[v * 3 + 2]! - at[2], d = Math.sqrt(x * x + y * y + z * z);
    if (d < r && z > 0) { const k = r / d; p[v * 3] = Math.sign(p[v * 3]!) * (at[0] + x * k); p[v * 3 + 1] = at[1] + y * k; p[v * 3 + 2] = at[2] + z * k; }
  }
  const shift = new Float32Array(p.length), normals = normalsOf(p);
  for (let i = 0; i < p.length; i++) shift[i] = p[i]! - BASE[i]!;
  for (let v = 0; v < COUNT; v++) { const sink = mix(0.0022, 0.005, ramp(-0.03, -0.055, p[v * 3 + 2]!)) * ramp(0.03, 0.006, RIM[v]!); if (sink) for (let k = 0; k < 3; k++) p[v * 3 + k]! -= normals[v * 3 + k]! * sink; }
  return { points: p, normals, moved: lay(shift), eye: { at, scale } };
}
function normalsOf(p: Float32Array) {
  const n = new Float32Array(p.length);
  for (let t = 0; t < TRIS.length; t += 3) {
    const a = TRIS[t]! * 3, b = TRIS[t + 1]! * 3, c = TRIS[t + 2]! * 3, ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!,
      x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k]! += x; n[k + 1]! += y; n[k + 2]! += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1; n[i]! /= l; n[i + 1]! /= l; n[i + 2]! /= l; }
  return n;
}
const HEADS = new WeakMap<FaceShape, Head>();
export function headOf(s: FaceShape) {
  let h = HEADS.get(s);
  if (!h) HEADS.set(s, (h = blend(s)));
  return h;
}

const _at: [number, number] = [0, 0], _move: V3 = [0, 0, 0];
/** moves a point on or near the base head with the face of `s`; writes the result into `out` */
export function warpHead(x: number, y: number, z: number, s: FaceShape, out: V3): V3 {
  chart(x, y, z, _at);
  read(headOf(s).moved, _at[0], _at[1], _move);
  out[0] = x + _move[0]; out[1] = y + _move[1]; out[2] = z + _move[2];
  return out;
}
/** where the +x eye of this face sits, and its size */
export const eyePlace = (s: FaceShape) => headOf(s).eye;

/** the opening of the +x eye on the map, from the inner corner over the upper lid and back along the lower one */
export const eyeRim = (ring: 0 | 1 | 2): [number, number][] => RIMS[ring]!.map((v) => {
  const Y = CHART[v * 2 + 1]!;
  return [slicePoint(CHART[v * 2]!, slice(Y))[0], Y];
});
/** points of the edge of the +x upper lid on the base head, from the nose outward */
export const upperLid = (): V3[] => {
  const ring = RIMS[1]!.map((v): V3 => [BASE[v * 3]!, BASE[v * 3 + 1]!, BASE[v * 3 + 2]!]), inner = ring.reduce((a, b) => (b[0] < a[0] ? b : a)), outer = ring.reduce((a, b) => (b[0] > a[0] ? b : a));
  return ring.filter((q) => q[1] >= mix(inner[1], outer[1], (q[0] - inner[0]) / (outer[0] - inner[0])) - 1e-6).sort((a, b) => a[0] - b[0]);
};

const earTriangle = (t: number) => isEar[TRIS[t]!] && isEar[TRIS[t + 1]!] && isEar[TRIS[t + 2]!];
/** points on the line down the back of the head: the texture ends there, so the -x side has its own */
const BACKLINE = Array.from({ length: COUNT }, (_, v) => v).filter((v) => Math.abs(CHART[v * 2]!) > PI - 1e-3), BACKCOPY = new Map(BACKLINE.map((v, i) => [v, COUNT + i]));
/** Every point, then the copies. The points where ears meet the head come three times: the simplifier leaves such points alone, so no slit opens. */
const COPIES = [...BACKLINE];
{
  const uses = new Uint8Array(COUNT);
  for (let t = 0; t < TRIS.length; t += 3) for (let k = 0; k < 3; k++) uses[TRIS[t + k]!]! |= earTriangle(t) ? 1 : 2;
  for (let v = 0; v < COUNT; v++) if (uses[v] === 3) COPIES.push(v, v);
}
const copied = (field: Float32Array) => {
  const out = new Float32Array(field.length + COPIES.length * 3);
  out.set(field);
  COPIES.forEach((v, i) => out.set(field.subarray(v * 3, v * 3 + 3), field.length + i * 3));
  return out;
};

/** the base head as two geometries, face with neck and ears, laid out by `uvOf` on the map */
export function baseGeometry(uvOf: (theta: number, Y: number) => [number, number], ears: boolean) {
  const g = new BufferGeometry(), uv = new Float32Array((COUNT + COPIES.length) * 2), colour = new Float32Array(COUNT * 3), index: number[] = [];
  for (let i = 0; i < COUNT; i++) {
    uv.set(uvOf(BACKCOPY.has(i) ? PI - 1e-4 : CHART[i * 2]!, CHART[i * 2 + 1]!), i * 2);
    // where little light gets in, it has gone through skin and is red
    const o = open[i]! / 255, k = mix(1, 0.22 + 0.78 * Math.min(1, o * 1.12) ** 0.8, ramp(0.004, 0.03, RIM[i]!));
    colour.set([k ** 0.8, k, k * mix(1, mix(0.94, 1, o), ramp(0.004, 0.03, RIM[i]!))], i * 3);
  }
  // the head ends in the neck of the body (human-body.ts), a little way under its skin
  for (let t = 0; t < TRIS.length; t += 3) {
    const v = [TRIS[t]!, TRIS[t + 1]!, TRIS[t + 2]!], left = v.some((k) => BASE[k * 3]! < -1e-5);
    if (!!earTriangle(t) === ears && v.every((k) => RIM[k]! > 0.004)) index.push(...v.map((k) => (left && BACKCOPY.get(k)) || k));
  }
  // under each ear the head is closed, so that an ear drawn out to a point uncovers no hole
  if (!ears) for (const side of [1, -1]) {
    const rim = new Map<number, number>();
    for (let t = 0; t < TRIS.length; t += 3) if (earTriangle(t) && BASE[TRIS[t]! * 3]! * side > 0) for (let k = 0; k < 3; k++) {
      const a = TRIS[t + k]!, b = TRIS[t + ((k + 1) % 3)]!;
      if (rim.get(b) === a) rim.delete(b);
      else rim.set(a, b);
    }
    const hub = rim.keys().next().value!;
    for (const [a, b] of rim) if (a !== hub && b !== hub) index.push(a, b, hub);
  }
  COPIES.forEach((v, i) => uv.set(uvOf(i < BACKLINE.length ? 1e-4 - PI : CHART[v * 2]!, CHART[v * 2 + 1]!), (COUNT + i) * 2));
  g.setAttribute("position", new Float32BufferAttribute(copied(BASE), 3));
  g.setAttribute("normal", new Float32BufferAttribute(copied(normalsOf(BASE)), 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new Float32BufferAttribute(copied(colour), 3));
  g.setIndex(new Uint32BufferAttribute(index, 1));
  return g;
}
/** only the points its triangles still use, each with the number it has on the head */
export function compact(base: BufferGeometry) {
  const g = new BufferGeometry(), at = new Map<number, number>(), index = Array.from(base.index!.array, (v) => { let n = at.get(v); if (n === undefined) at.set(v, (n = at.size)); return n; }), kept = [...at.keys()];
  for (const [name, { array, itemSize }] of Object.entries(base.attributes)) g.setAttribute(name, new Float32BufferAttribute(kept.flatMap((v) => Array.from(array.subarray(v * itemSize, (v + 1) * itemSize) as Float32Array)), itemSize));
  g.setIndex(index);
  g.userData = { final: true, points: kept.map((v) => (v < COUNT ? v : COPIES[v - COUNT]!)) };
  return g;
}
/** the same triangles, of a compact base, on the head of `s` */
export function personGeometry(base: BufferGeometry, s: FaceShape) {
  const g = new BufferGeometry(), h = headOf(s), points = base.userData.points as number[], pick = (from: Float32Array) => { const out = new Float32Array(points.length * 3); points.forEach((v, i) => { for (let k = 0; k < 3; k++) out[i * 3 + k] = from[v * 3 + k]!; }); return out; };
  for (const name of ["uv", "color"]) g.setAttribute(name, base.getAttribute(name));
  g.setAttribute("position", new Float32BufferAttribute(pick(h.points), 3));
  g.setAttribute("normal", new Float32BufferAttribute(pick(h.normals), 3));
  g.setIndex(base.index);
  g.userData.final = true;
  return g;
}

