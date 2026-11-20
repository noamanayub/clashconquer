// Geometry toolkit for the procedural hero: transformed primitives, parametric grids, swept tubes and
// skinned lofts. Every geometry it returns is indexed and carries position / normal / uv / color, so
// pieces that share a material can be merged into a single draw call.
import {
  BufferGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type V3 = [number, number, number];
export type RGB = [number, number, number];
export type Shade = number | RGB;

export const PI = Math.PI, TAU = Math.PI * 2, E = 0.001;
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const sm = (x: number) => {
  x = clamp(x);
  return x * x * (3 - 2 * x);
};
/** smoothstep between two edges (works in either direction) */
export const ramp = (a: number, b: number, x: number) => sm((x - a) / (b - a));
export const bump = (d: number, r: number) => Math.exp(-((d / r) ** 2));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rgb = (s: Shade): RGB => (typeof s === "number" ? [s, s, s] : s);

const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3();

/** (re)paint the vertex colours of a geometry */
export function colorize(geo: BufferGeometry, shade: Shade | ((x: number, y: number, z: number) => Shade) = 1) {
  const p = geo.getAttribute("position"), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++)
    c.set(rgb(typeof shade === "function" ? shade(p.getX(i), p.getY(i), p.getZ(i)) : shade), i * 3);
  geo.setAttribute("color", new Float32BufferAttribute(c, 3));
  return geo;
}

/** place a primitive: translate / rotate / scale it and give it a flat vertex colour */
export function G(geo: BufferGeometry, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: V3 = [1, 1, 1], shade: Shade = 1) {
  _m.compose(_p.set(...p), _q.setFromEuler(_e.set(...r)), _s.set(...s));
  geo.applyMatrix4(_m);
  return colorize(geo, shade);
}

export function merged(list: BufferGeometry[]) {
  const out = mergeGeometries(list.filter((g) => g.getAttribute("position")?.count > 0));
  if (!out) throw new Error("avatar geometry could not be merged");
  return out;
}

/** mirror a geometry across the YZ plane (x -> -x), keeping it front-facing */
export function mirrorX(geo: BufferGeometry) {
  const g = geo.clone();
  for (const name of ["position", "normal"]) {
    const a = g.getAttribute(name);
    for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  }
  for (const list of [g.morphAttributes.position, g.morphAttributes.normal])
    for (const a of list ?? []) for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  const idx = g.getIndex()!;
  for (let i = 0; i < idx.count; i += 3) {
    const b = idx.getX(i + 1);
    idx.setX(i + 1, idx.getX(i + 2));
    idx.setX(i + 2, b);
  }
  return g;
}

export interface GridVertex {
  p: V3;
  uv?: [number, number];
  c?: Shade;
}
/** parametric surface: (nu x nv) quads; `wrapU` welds the shading across the u seam */
export function grid(
  nu: number,
  nv: number,
  fn: (u: number, v: number, i: number, j: number) => GridVertex,
  { flip = false, wrapU = false }: { flip?: boolean; wrapU?: boolean } = {},
) {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], w = nu + 1;
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const r = fn(i / nu, j / nv, i, j);
      pos.push(...r.p);
      uv.push(...(r.uv ?? [i / nu, j / nv]));
      col.push(...rgb(r.c ?? 1));
      if (i < nu && j < nv) {
        const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
        if (flip) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (wrapU) {
    const n = g.getAttribute("normal"), v = new Vector3();
    for (let j = 0; j <= nv; j++) {
      const a = j * w, b = a + nu;
      v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}

/** smooth a polyline with Catmull-Rom so swept shapes bend without corners */
export function smoothPath(pts: Vector3[], per = 4) {
  const out: Vector3[] = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push(
        new Vector3()
          .addScaledVector(p0, -0.5 * t3 + t2 - 0.5 * t)
          .addScaledVector(p1, 1.5 * t3 - 2.5 * t2 + 1)
          .addScaledVector(p2, -1.5 * t3 + 2 * t2 + 0.5 * t)
          .addScaledVector(p3, 0.5 * t3 - 0.5 * t2),
      );
    }
  }
  out.push(pts[n - 1].clone());
  return out;
}

export interface TubeOpts {
  seg?: number;
  /** half-size across the two cross-section axes at t (0..1 along the path) */
  radius: (t: number) => number | [number, number];
  /** direction the first cross-section axis should lean toward */
  up?: Vector3;
  caps?: boolean;
  shade?: (t: number, angle: number) => Shade;
  uRep?: number;
  vRep?: number;
}
/** sweep an elliptical cross-section along a path (parallel-transport frames, rounded end caps) */
export function tube(path: Vector3[], { seg = 8, radius, up, caps = true, shade, uRep = 1, vRep = 1 }: TubeOpts) {
  const n = path.length, T: Vector3[] = [], N: Vector3[] = [], B: Vector3[] = [];
  for (let i = 0; i < n; i++)
    T.push(path[Math.min(n - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize());
  const hint = up ?? (Math.abs(T[0].y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0));
  N.push(hint.clone().addScaledVector(T[0], -hint.dot(T[0])).normalize());
  for (let i = 1; i < n; i++) N.push(N[i - 1].clone().addScaledVector(T[i], -N[i - 1].dot(T[i])).normalize());
  for (let i = 0; i < n; i++) B.push(new Vector3().crossVectors(T[i], N[i]));
  // station list: [path index, radius scale, offset along tangent in radii]
  const stations: [number, number, number][] = [];
  if (caps) stations.push([0, 0.02, -1], [0, 0.55, -0.82], [0, 0.88, -0.45]);
  for (let i = 0; i < n; i++) stations.push([i, 1, 0]);
  if (caps) stations.push([n - 1, 0.88, 0.45], [n - 1, 0.55, 0.82], [n - 1, 0.02, 1]);
  return grid(
    seg,
    stations.length - 1,
    (u, _v, _i, j) => {
      const [i, k, off] = stations[j], t = i / (n - 1), r = radius(t),
        ra = typeof r === "number" ? r : r[0], rb = typeof r === "number" ? r : r[1],
        a = u * TAU,
        p = path[i].clone()
          .addScaledVector(N[i], Math.cos(a) * ra * k)
          .addScaledVector(B[i], Math.sin(a) * rb * k)
          .addScaledVector(T[i], off * Math.min(ra, rb));
      return { p: [p.x, p.y, p.z], uv: [u * uRep, t * vRep], c: shade?.(t, a) };
    },
    { wrapU: true },
  );
}

// ---- skinning: weights follow the height of a vertex in the rest pose (limbs hang straight down) ----
export type Joint = [bone: number, y: number, blend: number];
export interface Skinning {
  bone0: number;
  /** each joint takes over at its height, cross-fading over +-blend */
  joints?: Joint[];
  /** direction the chain runs in (legs and arms run downward) */
  dir?: 1 | -1;
  /** root of a limb: blend toward the parent bone above y0, reaching weight w at y1 */
  top?: [bone: number, y0: number, y1: number, w: number];
}
function weightsAt(y: number, { bone0, joints = [], dir = 1, top }: Skinning) {
  const w = [1, 0, 0, 0], b = [bone0, 0, 0, 0];
  joints.forEach(([bone, jy, blend], j) => {
    const t = sm((dir * (y - jy)) / (2 * blend) + 0.5);
    b[j + 1] = bone;
    w[j + 1] = w[j] * t;
    w[j] *= 1 - t;
  });
  if (top && (y - top[1]) * Math.sign(top[2] - top[1]) > 0) {
    const share = ramp(top[1], top[2], y) * top[3], rest = 1 - share, sum = w[0] + w[1] + w[2] || 1;
    for (let i = 0; i < 3; i++) w[i] = (w[i] / sum) * rest;
    b[3] = top[0];
    w[3] = share;
  }
  return { b, w };
}
/** skin any rest-pose geometry by vertex height */
export function skinBy(geo: BufferGeometry, sk: Skinning) {
  const p = geo.getAttribute("position"), si = new Uint16Array(p.count * 4), sw = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const { b, w } = weightsAt(p.getY(i), sk);
    si.set(b, i * 4);
    sw.set(w, i * 4);
  }
  geo.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4));
  geo.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
  return geo;
}

// ---- lofts: tubes through elliptical rings, the base of every limb and garment ----
export type Ring = [y: number, rx: number, rz: number, cz?: number];
export interface LoftOpts extends Skinning {
  x0?: number;
  /** extra radius on every ring (a garment worn over the same rings) */
  grow?: number;
  seg?: number;
  /** ring spacing after resampling */
  step?: number;
  /** texture repeats around the tube / per metre of height */
  uRep?: number;
  vRep?: number;
  /** superellipse exponent: 2 = ellipse, higher = boxier */
  sq?: number;
  /** extra radius in metres; c = lateral (+1 outer side of a limb), s = front (+1) / back (-1) */
  shape?: (y: number, c: number, s: number) => number;
  /** vertical offset, e.g. to tilt a neckline */
  lift?: (y: number, c: number, s: number) => number;
  /** vertex colour; d is the `shape` displacement so folds can be shaded */
  shade?: (y: number, c: number, s: number, d: number) => Shade;
}

const isCap = (r: Ring) => r[1] <= E * 2;
/** densify rings: monotone Catmull-Rom between body rings, quarter-round profiles into end caps */
export function resample(rings: Ring[], step: number): Ring[] {
  const out: Ring[] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    out.push(a);
    const capA = isCap(a), capB = isCap(b);
    if (capA || capB) {
      const full = capA ? b : a, tip = capA ? a : b, n = 4;
      for (let k = 1; k < n; k++) {
        const phi = ((capA ? k : n - k) / n) * (PI / 2), u = 1 - Math.cos(phi), e = Math.sin(phi);
        out.push([tip[0] + (full[0] - tip[0]) * u, Math.max(E, full[1] * e), Math.max(E, full[2] * e), full[3] ?? 0]);
      }
      continue;
    }
    const n = Math.max(1, Math.ceil(Math.abs(b[0] - a[0]) / step)),
      before = i > 0 && !isCap(rings[i - 1]) ? rings[i - 1] : a,
      after = i + 2 < rings.length && !isCap(rings[i + 2]) ? rings[i + 2] : b;
    for (let k = 1; k < n; k++) {
      const t = k / n,
        cr = (c: 1 | 2 | 3) => {
          const v0 = before[c] ?? 0, v1 = a[c] ?? 0, v2 = b[c] ?? 0, v3 = after[c] ?? 0,
            v = 0.5 * (2 * v1 + (v2 - v0) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t * t + (3 * v1 - v0 - 3 * v2 + v3) * t * t * t);
          return clamp(v, Math.min(v1, v2), Math.max(v1, v2));
        };
      out.push([a[0] + (b[0] - a[0]) * t, cr(1), cr(2), cr(3)]);
    }
  }
  out.push(rings[rings.length - 1]);
  return out;
}

function ringPoint(ring: Ring, a: number, o: LoftOpts, out: { p: V3; d: number; c: number; s: number }) {
  const [y, rx, rz, cz = 0] = ring, { x0 = 0, grow = 0, sq = 2 } = o,
    ca = Math.cos(a), sa = Math.sin(a), ex = 2 / sq,
    side = x0 < 0 ? -1 : 1, c = ca * side,
    solid = clamp((rx - E) / 0.02),
    d = (o.shape?.(y, c, sa) ?? 0) * solid;
  out.p = [
    x0 + Math.sign(ca) * Math.abs(ca) ** ex * (rx + grow) + ca * d,
    y + (o.lift?.(y, c, sa) ?? 0) * solid,
    cz + Math.sign(sa) * Math.abs(sa) ** ex * (rz + grow) + sa * d,
  ];
  out.d = d;
  out.c = c;
  out.s = sa;
  return out;
}

/** loft a skinned tube through the rings */
export function loft(rings: Ring[], o: LoftOpts) {
  const { seg = 24, step = 0.02, uRep = 4, vRep = 6 } = o,
    dense = resample(rings, step),
    dir = Math.sign(dense[dense.length - 1][0] - dense[0][0]) as 1 | -1,
    sk: Skinning = { ...o, dir },
    pos: number[] = [], uv: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [],
    n = seg + 1, tmp = { p: [0, 0, 0] as V3, d: 0, c: 0, s: 0 };
  dense.forEach((ring, i) => {
    const { b, w } = weightsAt(ring[0], sk);
    for (let k = 0; k < n; k++) {
      const a = (k / seg) * TAU - PI / 2, r = ringPoint(ring, a, o, tmp);
      pos.push(...r.p);
      uv.push((k / seg) * uRep, ring[0] * vRep);
      col.push(...rgb(o.shade?.(ring[0], r.c, r.s, r.d) ?? 1));
      si.push(...b);
      sw.push(...w);
      if (i && k < seg) {
        const p = (i - 1) * n + k, q = i * n + k;
        if (dir > 0) idx.push(p, q, p + 1, p + 1, q, q + 1);
        else idx.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4));
  g.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nr = g.getAttribute("normal"), v = new Vector3();
  for (let i = 0; i < dense.length; i++) {
    const a = i * n, b = a + seg;
    v.set(nr.getX(a) + nr.getX(b), nr.getY(a) + nr.getY(b), nr.getZ(a) + nr.getZ(b)).normalize();
    nr.setXYZ(a, v.x, v.y, v.z);
    nr.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

/** evaluate a loft's surface anywhere: returns the point and the outward direction at (height, angle) */
export function loftSurface(rings: Ring[], o: LoftOpts) {
  const dense = resample(rings, o.step ?? 0.02), dir = Math.sign(dense[dense.length - 1][0] - dense[0][0]),
    tmp = { p: [0, 0, 0] as V3, d: 0, c: 0, s: 0 };
  return (y: number, a: number, offset = 0): V3 => {
    let i = 0;
    while (i < dense.length - 2 && (dense[i + 1][0] - y) * dir < 0) i++;
    const r0 = dense[i], r1 = dense[i + 1], t = clamp((y - r0[0]) / (r1[0] - r0[0] || 1)),
      ring: Ring = [y, mix(r0[1], r1[1], t), mix(r0[2], r1[2], t), mix(r0[3] ?? 0, r1[3] ?? 0, t)],
      p = ringPoint(ring, a, o, tmp).p;
    return [p[0] + Math.cos(a) * offset, p[1], p[2] + Math.sin(a) * offset];
  };
}
