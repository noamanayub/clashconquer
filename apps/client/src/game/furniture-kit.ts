import { BufferGeometry, Color, Float32BufferAttribute, Matrix4, Vector3 } from "three";

// Workshop for furniture: every primitive writes straight into one mesh per material slot, so a piece of
// hundreds of boards still costs one draw per slot. Vertex colour = tint, vertex alpha = roughness.
export type Slot = "wood" | "dark" | "fabric" | "linen" | "stone" | "metal" | "gold" | "books" | "glow" | "straw";
export type V3 = [number, number, number];
export type RGB = [number, number, number];
export type Tint = string | number | RGB;
/** part of the painted atlas for small things (see furniture-atlas.ts): u, v, width, height */
export type Cell = readonly [number, number, number, number];
type Mesh = { p: number[]; n: number[]; uv: number[]; c: number[]; i: number[] };

/** metres one photo covers, across and along the grain */
const TILE: Partial<Record<Slot, [number, number]>> = { wood: [0.8, 1.25], dark: [0.8, 1.25], fabric: [0.42, 0.42], linen: [0.36, 0.36], straw: [0.55, 0.55], metal: [0.3, 0.3], gold: [0.3, 0.3] };
export const ROUGH: Record<Slot, number> = { wood: 0.66, dark: 0.7, fabric: 0.94, linen: 0.9, stone: 0.92, metal: 0.5, gold: 0.4, books: 0.62, glow: 1, straw: 0.95 };
/** strips of the oak photo without knots, for slim boards and turned legs */
const CLEAN = [0.17, 0.4, 0.93];

const colors = new Map<string, RGB>();
const rgb = (t: Tint): RGB => {
  if (typeof t === "number") return [t, t, t];
  if (typeof t !== "string") return t;
  let c = colors.get(t);
  if (!c) { const k = new Color(t); colors.set(t, (c = [k.r, k.g, k.b])); }
  return c;
};
export interface Look {
  tint?: Tint;
  rough?: number;
  /** extra brightness at a point, e.g. shade under a shelf or a place rubbed dark by hands */
  shade?: (x: number, y: number, z: number) => number;
  cell?: Cell;
  /** how much boards differ from each other (default 0.16) */
  vary?: number;
}
export interface BarLook extends Look {
  bevel?: number;
  seg?: number;
  up?: V3;
  /** along the bar (t 0..1): scale of width and height, then shift along the width and height axis */
  shape?: (t: number) => [number, number, number?, number?];
}
export interface LatheLook extends Look { staves?: number; squash?: number }

export function kit(seed: number) {
  const parts: Partial<Record<Slot, Mesh>> = {};
  let state = (seed * 7919 + 13) | 0;
  const rnd = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const jit = (amount: number) => (rnd() - 0.5) * 2 * amount;
  const mesh = (slot: Slot) => (parts[slot] ??= { p: [], n: [], uv: [], c: [], i: [] });
  const tone = (slot: Slot, o: Look): RGB => {
    const [r, g, b] = rgb(o.tint ?? 1), vary = o.vary ?? (slot === "wood" || slot === "stone" ? 0.16 : 0.05), k = 1 + jit(vary), warm = jit(vary * 0.3);
    return [r * k * (1 + warm), g * k, b * k * (1 - warm)];
  };
  const put = (m: Mesh, p: V3, n: V3, u: number, v: number, c: RGB, rough: number, shade?: Look["shade"], k = 1) => {
    if (shade) k *= shade(p[0], p[1], p[2]);
    m.p.push(...p); m.n.push(...n); m.uv.push(u, v); m.c.push(c[0] * k, c[1] * k, c[2] * k, rough);
    return m.p.length / 3 - 1;
  };

  /** Bevelled bar from a to b, w wide and h high. The grain, and the photo, run along it. */
  const bar = (slot: Slot, a: V3, b: V3, w: number, h: number, o: BarLook = {}) => {
    const T = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = T.length();
    if (L < 0.002 || w < 0.001 || h < 0.001) return;
    T.divideScalar(L);
    const U = o.up ? new Vector3(...o.up) : Math.abs(T.y) > 0.9 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
    U.addScaledVector(T, -U.dot(T)).normalize();
    const S = new Vector3().crossVectors(U, T), m = mesh(slot), c = tone(slot, o), rough = o.rough ?? ROUGH[slot], seg = o.seg ?? 1,
      e = Math.min(o.bevel ?? 0.006, w * 0.45, h * 0.45, L * 0.45), [tu, tv] = TILE[slot] ?? [0.5, 0.5],
      u0 = Math.max(w, h) < 0.13 ? CLEAN[Math.floor(rnd() * CLEAN.length)]! + jit(0.02) : rnd(), v0 = rnd();
    // long boards drift sideways through the photo, so its knots never come back in step
    const drift = L > 1.5 && !o.cell ? 0.05 / tu : 0;
    const uvAt = (across: number, along: number, face: number, size: number): [number, number] => o.cell
      ? [o.cell[0] + (across / size + 0.5) * o.cell[2], o.cell[1] + (along / L) * o.cell[3]]
      : [u0 + across / tu + along * drift + face * 0.013, v0 + along / tv];
    const at = (x: number, y: number, z: number, t: number): V3 => {
      const s = o.shape?.(t) ?? [1, 1], sx = x * s[0] + (s[2] ?? 0), sy = y * s[1] + (s[3] ?? 0);
      return [a[0] + S.x * sx + U.x * sy + T.x * z, a[1] + S.y * sx + U.y * sy + T.y * z, a[2] + S.z * sx + U.z * sy + T.z * z];
    };
    const N = [U, S, U, S].map((v, i): V3 => (i < 2 ? [v.x, v.y, v.z] : [-v.x, -v.y, -v.z])), x = w / 2, y = h / 2;
    const ring: [number, number, number][] = [[-x + e, y, 0], [x - e, y, 0], [x, y - e, 1], [x, -y + e, 1], [x - e, -y, 2], [-x + e, -y, 2], [-x, -y + e, 3], [-x, y - e, 3]];
    const start = m.p.length / 3;
    for (let i = 0; i <= seg; i++) {
      const z = e + ((L - 2 * e) * i) / seg, t = z / L;
      for (const [rx, ry, f] of ring) put(m, at(rx, ry, z, t), N[f]!, ...uvAt(f % 2 ? ry : rx, z, f, f % 2 ? h : w), c, rough, o.shade);
    }
    for (let i = 0; i < seg; i++) for (let k = 0; k < 8; k++) {
      const p = start + i * 8 + k, q = start + i * 8 + ((k + 1) % 8);
      m.i.push(p, p + 8, q, q, p + 8, q + 8);
    }
    // end grain drinks the finish and stays darker
    for (const [end, z, r] of [[1, L, start + seg * 8], [0, 0, start]] as const) {
      const n: V3 = end ? [T.x, T.y, T.z] : [-T.x, -T.y, -T.z], corner = [[-x + e, y - e], [x - e, y - e], [x - e, -y + e], [-x + e, -y + e]].map(([cx, cy]) =>
        put(m, at(cx!, cy!, z, end), n, ...(o.cell ? uvAt(cx!, z, 0, w) : [u0 + cx! / tu, v0 + cy! / tv] as [number, number]), c, Math.min(1, rough + 0.15), o.shade, slot === "wood" ? 0.72 : 1));
      const tri = (p: number, q: number, s: number) => (end ? m.i.push(p, q, s) : m.i.push(p, s, q));
      for (let k = 0; k < 4; k++) {
        const p = r + k * 2, q = p + 1, c0 = corner[k]!, c1 = corner[(k + 1) % 4]!;
        tri(p, c0, q); tri(q, c0, c1); tri(q, c1, r + ((k * 2 + 2) % 8));
      }
      tri(corner[0]!, corner[3]!, corner[2]!); tri(corner[0]!, corner[2]!, corner[1]!);
    }
  };
  /** bevelled block standing on y; the grain follows its longest side */
  const box = (slot: Slot, w: number, h: number, d: number, x: number, y: number, z: number, o: BarLook = {}) => {
    const c = y + h / 2;
    if (w >= h && w >= d) bar(slot, [x - w / 2, c, z], [x + w / 2, c, z], d, h, o);
    else if (d >= h) bar(slot, [x, c, z - d / 2], [x, c, z + d / 2], w, h, o);
    else bar(slot, [x, y, z], [x, y + h, z], w, d, o);
  };

  /** Turned shape: profile of [radius, distance along the axis, tint?] from the base outward. */
  const lathe = (slot: Slot, base: V3, axis: V3, profile: [number, number, number?][], seg = 10, o: LatheLook = {}) => {
    const T = new Vector3(...axis).normalize(), U = Math.abs(T.y) > 0.9 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
    U.addScaledVector(T, -U.dot(T)).normalize();
    const S = new Vector3().crossVectors(U, T), m = mesh(slot), rough = o.rough ?? ROUGH[slot], [tu, tv] = TILE[slot] ?? [0.5, 0.5], u0 = rnd(), v0 = rnd(), c = tone(slot, o),
      big = Math.max(...profile.map((q) => q[0]));
    // columns around: evenly spaced, or staves with a dark joint between them
    const cols: { a: number; r: number; k: number; u: number; c: RGB }[] = [];
    if (o.staves) for (let s = 0; s < o.staves; s++) {
      const own = tone(slot, o), us = rnd();
      for (const [f, r, k] of [[0.01, -0.012, 0.4], [0.09, 0, 1], [0.91, 0, 1], [0.99, -0.012, 0.4]] as const)
        cols.push({ a: ((s + f) / o.staves) * Math.PI * 2, r, k, u: us + (f * big * 6.28) / o.staves / tu, c: own });
      if (s === o.staves - 1) cols.push({ ...cols[0]!, a: cols[0]!.a + Math.PI * 2 });
    } else for (let s = 0; s <= seg; s++) cols.push({ a: (s / seg) * Math.PI * 2, r: 0, k: 1, u: u0 + (s / seg) * Math.max(0.12, Math.round((big * 6.28) / tu)), c });
    const normals = profile.slice(1).map((q, i): [number, number] => { const dr = q[0] - profile[i]![0], dy = q[1] - profile[i]![1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l]; });
    const smooth = (i: number, j: number) => { const p = normals[i]!, q = normals[j]; if (!q || p[0] * q[0] + p[1] * q[1] < 0.6) return p; const l = Math.hypot(p[0] + q[0], p[1] + q[1]); return [(p[0] + q[0]) / l, (p[1] + q[1]) / l] as const; };
    const total = profile[profile.length - 1]![1] - profile[0]![1] || 1;
    for (let i = 0; i + 1 < profile.length; i++) {
      const start = m.p.length / 3;
      for (const [at, nr] of [[i, smooth(i, i - 1)], [i + 1, smooth(i, i + 1)]] as const) {
        const [r, along, k = 1] = profile[at]!;
        for (const col of cols) {
          const ca = Math.cos(col.a), sa = Math.sin(col.a) * (o.squash ?? 1), rr = Math.max(0, r + (r > 0.02 ? col.r : 0));
          put(m, [base[0] + (S.x * ca + U.x * sa) * rr + T.x * along, base[1] + (S.y * ca + U.y * sa) * rr + T.y * along, base[2] + (S.z * ca + U.z * sa) * rr + T.z * along],
            [(S.x * ca + U.x * sa) * nr[0] + T.x * nr[1], (S.y * ca + U.y * sa) * nr[0] + T.y * nr[1], (S.z * ca + U.z * sa) * nr[0] + T.z * nr[1]],
            ...(o.cell ? [o.cell[0] + ((col.a / 6.2832) % 1.001) * o.cell[2], o.cell[1] + ((along - profile[0]![1]) / total) * o.cell[3]] as const : [col.u, v0 + along / tv] as const), col.c, rough, o.shade, k * col.k);
        }
      }
      const n = cols.length;
      for (let k = 0; k < n - 1; k++) m.i.push(start + k, start + k + 1, start + n + k, start + k + 1, start + n + k + 1, start + n + k);
    }
  };

  /** Soft surface: fn(u, v) gives the point; normals are smoothed. `metres` keeps the weave at its real size. */
  const sheet = (slot: Slot, nu: number, nv: number, fn: (u: number, v: number) => V3, o: Look & { metres?: [number, number]; flip?: boolean; k?: (u: number, v: number) => number; both?: boolean } = {}) => {
    const m = mesh(slot), start = m.p.length / 3, c = tone(slot, o), rough = o.rough ?? ROUGH[slot], [tu, tv] = TILE[slot] ?? [0.5, 0.5], [mu, mv] = o.metres ?? [1, 1], w = nu + 1;
    const pts: V3[] = [], nrm = Array.from({ length: w * (nv + 1) }, () => new Vector3()), idx: number[] = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pts.push(fn(i / nu, j / nv));
    const e1 = new Vector3(), e2 = new Vector3();
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const p = j * w + i;
      for (const t of o.flip ? [[p, p + w, p + 1], [p + 1, p + w, p + w + 1]] : [[p, p + 1, p + w], [p + 1, p + w + 1, p + w]]) {
        const [A, B, C] = t.map((q) => pts[q]!) as [V3, V3, V3];
        e1.set(B[0] - A[0], B[1] - A[1], B[2] - A[2]); e2.set(C[0] - A[0], C[1] - A[1], C[2] - A[2]); e1.cross(e2);
        for (const q of t) nrm[q]!.add(e1);
        idx.push(...t);
      }
    }
    pts.forEach((p, q) => {
      const u = (q % w) / nu, v = Math.floor(q / w) / nv, n = nrm[q]!.normalize();
      put(m, p, [n.x, n.y, n.z], ...(o.cell ? [o.cell[0] + u * o.cell[2], o.cell[1] + v * o.cell[3]] as const : [(u * mu) / tu, (v * mv) / tv] as const), c, rough, o.shade, o.k?.(u, v) ?? 1);
    });
    for (const q of idx) m.i.push(start + q);
  };
  /** one flat four-cornered face, corners counter-clockwise; n gives rounded shading per corner */
  const quad = (slot: Slot, q: [V3, V3, V3, V3], n: V3 | [V3, V3, V3, V3], cell: Cell, c: RGB, rough: number, shade?: Look["shade"]) => {
    const m = mesh(slot), each = Array.isArray(n[0]) ? (n as V3[]) : null, uv = [[0, 0], [1, 0], [1, 1], [0, 1]],
      s = q.map((p, k) => put(m, p, each ? each[k]! : (n as V3), cell[0] + uv[k]![0]! * cell[2], cell[1] + uv[k]![1]! * cell[3], c, rough, shade));
    m.i.push(s[0]!, s[1]!, s[2]!, s[0]!, s[2]!, s[3]!);
  };
  /** uneven boards side by side: centres and widths that fill `total` */
  const split = (total: number, n: number, gap = 0.004) => {
    const raw = Array.from({ length: n }, () => 0.8 + rnd() * 0.4), sum = raw.reduce((x, y) => x + y, 0);
    let at = -total / 2;
    return raw.map((r) => { const w = (r / sum) * total, c = at + w / 2; at += w; return { c, w: w - gap }; });
  };
  /** baked shade over everything built so far */
  const ao = (fn: (x: number, y: number, z: number) => number) => {
    for (const [slot, m] of Object.entries(parts)) if (slot !== "glow") for (let q = 0; q < m.p.length / 3; q++) {
      const k = fn(m.p[q * 3]!, m.p[q * 3 + 1]!, m.p[q * 3 + 2]!);
      for (let h = 0; h < 3; h++) m.c[q * 4 + h]! *= k;
    }
  };
  const finish = (turn: number) => {
    const out: Partial<Record<Slot, BufferGeometry>> = {}, spin = new Matrix4().makeRotationY(turn);
    for (const [slot, m] of Object.entries(parts) as [Slot, Mesh][]) {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(m.p, 3));
      g.setAttribute("normal", new Float32BufferAttribute(m.n, 3));
      g.setAttribute("uv", new Float32BufferAttribute(m.uv, 2));
      g.setAttribute("color", new Float32BufferAttribute(m.c, 4));
      g.setIndex(m.i);
      out[slot] = g.applyMatrix4(spin);
    }
    return out;
  };
  return { bar, box, lathe, sheet, quad, split, ao, finish, rnd, jit };
}
export type Kit = ReturnType<typeof kit>;
