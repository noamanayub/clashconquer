// Sculpting for heads, feet and ears of the valley folk: distance fields turned into light, painted, skinned meshes.
import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from "three";
// @ts-expect-error three ships this module without types
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";
import { TAU, clamp, grid, mix, type V3 } from "../avatar-geo";
import { fbm } from "../avatar-textures";
import { melt, type Sdf } from "../sdf";

await MeshoptSimplifier.ready;

export const carveOut = (a: number, b: number, k: number) => -melt(-a, -b, k);
const len = (a: number, b: number, c: number) => Math.sqrt(a * a + b * b + c * c);
export function blob(x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number) {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k = len(a, b, c);
  return k < 0.05 ? -Math.min(rx, ry, rz) : (k * (k - 1)) / len(a / rx, b / ry, c / rz);
}
export function rod(x: number, y: number, z: number, [ax, ay, az]: V3, [bx, by, bz]: V3, ra: number, rb: number) {
  const ux = bx - ax, uy = by - ay, uz = bz - az, t = clamp(((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / (ux * ux + uy * uy + uz * uz));
  return len(x - ax - ux * t, y - ay - uy * t, z - az - uz * t) - mix(ra, rb, t);
}
/** distance in the xy plane from the line a to b: for creases and scars drawn on a face */
export function line(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const ux = bx - ax, uy = by - ay, t = clamp(((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy));
  return Math.hypot(x - ax - ux * t, y - ay - uy * t);
}
/** blotches in space, about 0 to 1 */
export const blotch = (x: number, y: number, z: number, scale: number, seed = 0) => fbm((x + z * 0.73) * scale + 40, (y - z * 0.61) * scale + 40, 512, seed);

/** red, green, blue (they multiply the skin tone), how oily it shines, how much light comes through */
export type Tint = [r: number, g: number, b: number, oil: number, thin: number];
export type Paint = (x: number, y: number, z: number, n: V3, open: number) => Tint;

function slope(f: Sdf, x: number, y: number, z: number, out: V3) {
  const e = 0.0012, a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e),
    nx = a - b - c + d, ny = c + d - a - b, nz = b + d - a - c, l = len(nx, ny, nz) || 1;
  out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
  return l / (4 * e);
}

export interface Net { pos: Float32Array; nor: Float32Array; idx: Uint32Array }
/** field to triangles (surface nets): one vertex in every cell of size `h` the surface crosses */
export function carve(f: Sdf, [x0, x1, y0, y1, z0, z1]: readonly number[], h: number): Net {
  const size = (a: number, b: number) => Math.ceil((b! - a!) / h / 4) * 4 + 1, nx = size(x0!, x1!), ny = size(y0!, y1!), nz = size(z0!, z1!),
    v = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => (i * ny + j) * nz + k;
  // whole blocks away from the surface take the value of their middle
  for (let i = 0; i < nx; i += 4) for (let j = 0; j < ny; j += 4) for (let k = 0; k < nz; k += 4) {
    const mid = f(x0! + (i + 1.5) * h, y0! + (j + 1.5) * h, z0! + (k + 1.5) * h), far = Math.abs(mid) > h * 4.6 + 0.004;
    for (let a = i; a < Math.min(nx, i + 4); a++) for (let b = j; b < Math.min(ny, j + 4); b++) for (let c = k; c < Math.min(nz, k + 4); c++)
      v[at(a, b, c)] = far ? mid : f(x0! + a * h, y0! + b * h, z0! + c * h);
  }
  const cell = new Int32Array(v.length).fill(-1), pos: number[] = [], nor: number[] = [], idx: number[] = [], n: V3 = [0, 0, 0];
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) for (let k = 0; k < nz - 1; k++) {
    let sx = 0, sy = 0, sz = 0, hits = 0, inside = 0;
    for (let c = 0; c < 8; c++) if (v[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]! < 0) inside++;
    if (!inside || inside === 8) continue;
    for (let c = 0; c < 8; c++) for (let axis = 1; axis < 8; axis <<= 1) {
      if (c & axis) continue;
      const d = c | axis, a = v[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!, b = v[at(i + (d & 1), j + ((d >> 1) & 1), k + (d >> 2))]!;
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += (c & 1) + (axis === 1 ? t : 0); sy += ((c >> 1) & 1) + (axis === 2 ? t : 0); sz += (c >> 2) + (axis === 4 ? t : 0);
      hits++;
    }
    const x = x0! + (i + sx / hits) * h, y = y0! + (j + sy / hits) * h, z = z0! + (k + sz / hits) * h, d = clamp(f(x, y, z) / Math.max(0.5, slope(f, x, y, z, n)), -h * 0.5, h * 0.5);
    cell[at(i, j, k)] = pos.length / 3;
    pos.push(x - n[0] * d, y - n[1] * d, z - n[2] * d);
    nor.push(n[0], n[1], n[2]);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => (flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d));
  for (let i = 1; i < nx - 1; i++) for (let j = 1; j < ny - 1; j++) for (let k = 1; k < nz - 1; k++) {
    const a = v[at(i, j, k)]! < 0;
    if (a !== v[at(i + 1, j, k)]! < 0) quad(cell[at(i, j - 1, k - 1)]!, cell[at(i, j, k - 1)]!, cell[at(i, j, k)]!, cell[at(i, j - 1, k)]!, !a);
    if (a !== v[at(i, j + 1, k)]! < 0) quad(cell[at(i - 1, j, k - 1)]!, cell[at(i - 1, j, k)]!, cell[at(i, j, k)]!, cell[at(i, j, k - 1)]!, !a);
    if (a !== v[at(i, j, k + 1)]! < 0) quad(cell[at(i - 1, j - 1, k)]!, cell[at(i, j - 1, k)]!, cell[at(i, j, k)]!, cell[at(i - 1, j, k)]!, !a);
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint32Array(idx) };
}

/** Paints a net, drops the triangles nobody needs, and lays the skin texture on from the side each triangle faces. */
export function finish({ pos, nor, idx }: Net, f: Sdf, paint: Paint, triangles: number): BufferGeometry {
  const count = pos.length / 3, tint = new Float32Array(count * 5), detail = new Float32Array(count * 6), n: V3 = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
    slope(f, x, y, z, n);
    nor.set(n, i * 3);
    // how open the space before the skin is: folds, sockets and nostrils are dark
    const near = f(x + n[0] * 0.012, y + n[1] * 0.012, z + n[2] * 0.012) / 0.012, wide = f(x + n[0] * 0.035, y + n[1] * 0.035, z + n[2] * 0.035) / 0.035,
      open = clamp(0.5 * near + 0.5 * wide), t = paint(x, y, z, n, open), light = 0.34 + 0.66 * open;
    tint.set([t[0] * light, t[1] * light, t[2] * light, t[3], t[4]], i * 5);
    detail.set([n[0], n[1], n[2], tint[i * 5]!, tint[i * 5 + 1]!, tint[i * 5 + 2]!], i * 6);
  }
  const [out] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, detail, 6, [0.2, 0.2, 0.2, 0.25, 0.25, 0.25], null, triangles * 3, 0.04) as [Uint32Array];
  const seen = new Map<number, number>(), from: number[] = [], side: number[] = [], index: number[] = [];
  for (let t = 0; t < out.length; t += 3) {
    const s = [0, 1, 2].map((c) => Math.abs(nor[out[t]! * 3 + c]! + nor[out[t + 1]! * 3 + c]! + nor[out[t + 2]! * 3 + c]!)), axis = s[1]! > s[0]! && s[1]! > s[2]! ? 1 : s[0]! > s[2]! ? 0 : 2;
    for (let k = 0; k < 3; k++) {
      const key = out[t + k]! * 3 + axis;
      let i = seen.get(key);
      if (i === undefined) { seen.set(key, (i = from.length)); from.push(out[t + k]!); side.push(axis); }
      index.push(i);
    }
  }
  const pull = (a: ArrayLike<number>, size: number, at: number, stride: number) => { const r = new Float32Array(from.length * size); from.forEach((v, i) => { for (let c = 0; c < size; c++) r[i * size + c] = a[v * stride + at + c]!; }); return r; },
    g = new BufferGeometry(), uv = new Float32Array(from.length * 2);
  from.forEach((v, i) => { uv[i * 2] = pos[v * 3 + (side[i] ? 0 : 2)]! * 32; uv[i * 2 + 1] = pos[v * 3 + (side[i] === 1 ? 2 : 1)]! * 32; });
  g.setAttribute("position", new Float32BufferAttribute(pull(pos, 3, 0, 3), 3));
  g.setAttribute("normal", new Float32BufferAttribute(pull(nor, 3, 0, 3), 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new Float32BufferAttribute(pull(tint, 3, 0, 5), 3));
  g.setAttribute("aSkin", new Float32BufferAttribute(pull(tint, 2, 3, 5), 2));
  g.setIndex(index);
  return g;
}

/** where a ray coming straight at the face meets it */
export function faceAt(f: Sdf, x: number, y: number, from = 0.24) {
  let z = from;
  for (let i = 0; i < 60; i++) { const d = f(x, y, z); if (d < 0.0004) break; z -= Math.max(0.0008, d * 0.7); }
  return z;
}

/** hangs a geometry entirely on one bone */
export function onBone(g: BufferGeometry, bone: number) {
  const n = g.getAttribute("position").count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  g.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4));
  g.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
  return g;
}
/** gives a plain painted geometry the skin's oil and translucency */
export function skinTouch(g: BufferGeometry, oil = 0.1, thin: number | ((i: number) => number) = 0) {
  const n = g.getAttribute("position").count;
  g.setAttribute("aSkin", new BufferAttribute(Float32Array.from({ length: n * 2 }, (_, i) => (i % 2 ? (typeof thin === "number" ? thin : thin(i >> 1)) : oil)), 2));
  return g;
}

export interface Ear { at: V3; to: V3; width: number; droop: number; cup: number; torn?: readonly number[] }
/** A long pointed ear for the +x side (`side` -1 mirrors it): a cupped leaf of skin and gristle, thin enough for light. */
export function pointedEar({ at, to, width, droop, cup, torn = [] }: Ear, side: number) {
  const A = new Vector3(...at), D = new Vector3(...to), long = D.length(), dir = D.clone().normalize(),
    up = new Vector3(0, 1, 0).addScaledVector(dir, -dir.y).normalize(), front = new Vector3().crossVectors(dir, up).normalize();
  if (front.z < 0) front.negate();
  const nu = 22, nv = 20, p = new Vector3(), g = grid(nu, nv, (u, v) => {
    // once round: across the hollow, then back along the outside
    const a = u * TAU, s = -Math.cos(a), hollow = Math.sin(a) > 0, t = v ** 1.1;
    let w = width * 1.5 * (t + 0.1) ** 0.42 * (1 - t) ** 0.75;
    torn.forEach((k) => { const upper = k > 0 ? s : -s; w *= 1 - 0.42 * clamp(upper) * Math.exp(-(((t - Math.abs(k)) / 0.035) ** 2)); });
    const thick = mix(0.0075, 0.0018, Math.sqrt(t)) * Math.sin(a) ** 2, ridge = hollow ? 0.0045 * Math.cos(s * 7 + 0.6) * (1 - t) : 0;
    p.copy(A).addScaledVector(dir, long * t).addScaledVector(up, s * w + 0.12 * w * (1 - t)).addScaledVector(front, cup * width * s * s * (1 - 0.4 * t) + (hollow ? thick * 0.5 + ridge : -thick));
    p.y -= droop * long * t * t;
    const rim = Math.abs(s) ** 6, c = hollow ? [1.06 - 0.45 * (1 - rim) * (1 - t) ** 2, 0.74 - 0.3 * (1 - rim) * (1 - t) ** 2, 0.66 - 0.25 * (1 - rim) * (1 - t) ** 2] : [1.02 + 0.1 * t, 0.95 - 0.1 * t, 0.9 - 0.12 * t];
    // veins run out from the root
    const vein = hollow ? 0 : 0.16 * Math.max(0, Math.sin(s * 9 + t * 5 + Math.sin(t * 17))) ** 10;
    return { p: [side * p.x, p.y, p.z], uv: [s * width * 32, t * long * 32], c: [c[0]! - vein * 0.6, c[1]! - vein, c[2]! - vein * 0.6] };
  }, { wrapU: true, flip: side > 0 });
  return skinTouch(g, 0.18, (i) => 0.35 + 0.65 * (Math.floor(i / (nu + 1)) / nv));
}
