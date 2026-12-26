import { BufferGeometry, Color, Float32BufferAttribute, PlaneGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { THICK, wallBoxes, type BuildingDef } from "@clash/shared";

// The outside of a house: walls that know where rain and dirt reach them, roofs laid course by course,
// and the stone and timber that hold them. Everything of one kind is one mesh, built once per house type.
export type V = [number, number, number];
type Extra = readonly number[];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rnd = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** quads with their own normals, texture coordinates and one more attribute (`color` or `aWear`) */
export class Soup {
  private p: number[] = []; private n: number[] = []; private uv: number[] = []; private e: number[] = [];
  private seed = 1;
  private readonly extra: "color" | "aWear";
  constructor(extra: "color" | "aWear") { this.extra = extra; }
  roll() { return rnd(this.seed++); }
  /** corners counter-clockwise seen from outside; `e` and `n` are shared by all four, or one for each */
  quad(c: readonly [V, V, V, V], uv: readonly (readonly [number, number])[], e: Extra | readonly Extra[], n?: readonly V[]) {
    const flat = n ? null : unit(cross(add(c[2], c[0], -1), add(c[3], c[1], -1)));
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.p.push(...c[i]);
      this.n.push(...(flat ?? n![i]));
      this.uv.push(...uv[i]);
      this.e.push(...(typeof e[0] === "number" ? e as Extra : (e as readonly Extra[])[i]));
    }
  }
  /** a piece with its grain along `from` to `to`, `w` wide and `h` deep towards `up`; the back is left out when nobody sees it */
  beam(from: V, to: V, w: number, h: number, tint: Extra, up: V = [0, 1, 0], ends = true) {
    const dir = unit(add(to, from, -1)), side = unit(cross(dir, Math.abs(dot(dir, up)) > 0.95 ? [0, 0, 1] : up)), top = cross(side, dir);
    const len = Math.hypot(...add(to, from, -1)), u0 = this.roll() * 5, v0 = this.roll() * 5, k = 0.86 + this.roll() * 0.28, e = tint.map((c) => c * k);
    const at = (end: V, s: number, t: number) => add(add(end, side, s * w / 2), top, t * h / 2);
    const ring: [number, number][] = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
    ring.forEach(([s, t], i) => {
      const [s2, t2] = ring[(i + 1) % 4], wide = i % 2 ? w : h;
      this.quad([at(from, s, t), at(from, s2, t2), at(to, s2, t2), at(to, s, t)].reverse() as [V, V, V, V],
        [[u0 + i, v0 + len], [u0 + i + wide * 2.4, v0 + len], [u0 + i + wide * 2.4, v0], [u0 + i, v0]], e);
    });
    if (ends) for (const [end, order] of [[from, [0, 1, 2, 3]], [to, [3, 2, 1, 0]]] as const)
      this.quad(order.map((i) => at(end, ...ring[i])) as [V, V, V, V], [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], e.map((c) => c * 0.7));
  }
  /** upright box from its centre and size, grain along the longest side */
  box(x: number, y: number, z: number, w: number, h: number, d: number, tint: Extra) {
    if (h >= w && h >= d) this.beam([x, y - h / 2, z], [x, y + h / 2, z], w, d, tint, [0, 0, 1]);
    else if (w >= d) this.beam([x - w / 2, y, z], [x + w / 2, y, z], d, h, tint);
    else this.beam([x, y, z - d / 2], [x, y, z + d / 2], w, h, tint);
  }
  build() {
    if (!this.p.length) return null;
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    g.setAttribute(this.extra, new Float32BufferAttribute(this.e, this.extra === "color" ? 3 : 4));
    g.computeBoundingSphere();
    return g;
  }
}

/** vertex tint that brings a texture of average colour `mean` to `hex` */
const tintFor = (mean: string) => {
  const m = new Color(mean);
  return (hex: string): Extra => { const c = new Color(hex); return [c.r / m.r, c.g / m.g, c.b / m.b]; };
};
export const wood = tintFor("#c4a57b"), rubble = tintFor("#e1d6be");

export const COURSE = 4 / 11; // the tile photo covers 4 m with 11 courses of 19 tiles
const TILE = 4 / 19, LIP = 0.645;
export type RoofKind = "pantile" | "slate" | "shingle";
interface Kit { roof: Soup; timber: Soup; stone: Soup; walls: Soup; near: boolean; kind: RoofKind; beam: Extra }

/** one roof face from the eave line a-b up to d-c. Courses overlap, with a raised lower edge, and nothing lies quite level. */
function roofFace(k: Kit, a: V, b: V, c: V, d: V, rafters = true) {
  let along = unit(add(b, a, -1)), up = unit(cross(along, add(d, a, -1)));
  if (up[1] < 0) { [a, b, c, d] = [b, a, d, c]; along = unit(add(b, a, -1)); up = unit(cross(along, add(d, a, -1))); }
  const width = Math.hypot(...add(b, a, -1)), left = dot(add(d, a, -1), along), right = width - dot(add(c, a, -1), along);
  const slope = unit(cross(up, along)), len = dot(add(d, a, -1), slope), rows = Math.max(1, Math.round(len / COURSE)), seed = a[0] * 7 + a[2] * 13 + a[1];
  const at = (s: number, t: number, lift: number) => add(add(add(a, along, s), slope, t * len), up, lift);
  const uv = (s: number, row: number): [number, number] => [s / 4, (row + LIP) / 11];
  const none: Extra = [0, 0, 1, 0];
  for (let row = 0; row < rows; row++) {
    const t0 = row / rows, t1 = (row + 1) / rows, eave = row === 0 && k.near;
    const steps = !k.near ? 1 : Math.max(1, Math.round(width / (eave ? TILE / 4 : 1.6)));
    const lip = (i: number) => {
      if (!k.near) return 0.03;
      const sag = 0.03 + (rnd(seed + row * 31 + Math.floor(i / (eave ? 20 : 1)) * 7) - 0.5) * 0.02;
      if (!eave) return sag;
      const f = width * i / steps / TILE, tile = Math.floor(f);
      return k.kind === "pantile" ? 0.012 + 0.05 * Math.sin(Math.PI * (f - tile)) : sag + rnd(tile + seed) * 0.018;
    };
    for (let i = 0; i < steps; i++) {
      const lo0 = left * t0, hi0 = width - right * t0, lo1 = left * t1, hi1 = width - right * t1;
      const s0 = lo0 + (hi0 - lo0) * i / steps, s1 = lo0 + (hi0 - lo0) * (i + 1) / steps, r0 = lo1 + (hi1 - lo1) * i / steps, r1 = lo1 + (hi1 - lo1) * (i + 1) / steps;
      const p0 = at(s0, t0, lip(i)), p1 = at(s1, t0, lip(i + 1));
      k.roof.quad([p0, p1, at(r1, t1, 0), at(r0, t1, 0)], [uv(s0, row), uv(s1, row), uv(r1, row + 1), uv(r0, row + 1)], none);
      if (k.near || !row) k.roof.quad([at(s0, t0, row ? -0.01 : -0.06), at(s1, t0, row ? -0.01 : -0.06), p1, p0], [uv(s0, row), uv(s1, row), uv(s1, row), uv(s0, row)], none);
    }
  }
  // boards under the tiles, and the rafters whose ends show below the eave
  const under = (s: number, t: number, drop: number) => at(s, t, -drop), board = k.beam.map((v) => v * 1.25);
  k.timber.quad([under(0, 0, 0.06), under(left, 1, 0.06), under(width - right, 1, 0.06), under(width, 0, 0.06)], [[0, 0], [0, len], [width * 1.6, len], [width * 1.6, 0]], board);
  if (!k.near || !rafters) return;
  const count = Math.max(2, Math.round(width / 0.72));
  for (let i = 0; i <= count; i++) {
    const s = 0.1 + (width - 0.2) * i / count, reach = Math.min(1, left > 0.05 ? s / left : 1, right > 0.05 ? (width - s) / right : 1);
    if (reach > 0.12) k.timber.beam(under(s, 0.012, 0.125), under(s, reach - 0.02, 0.125), 0.085, 0.13, k.beam, up);
  }
}
/** half-round tiles overlapping along a ridge, hip or verge */
function caps(k: Kit, from: V, to: V, radius = 0.115) {
  if (from[1] > to[1]) [from, to] = [to, from];
  const dir = unit(add(to, from, -1)), side = unit(cross(dir, [0, 1, 0])), up = cross(side, dir), len = Math.hypot(...add(to, from, -1));
  const count = k.near ? Math.max(1, Math.round(len / 0.4)) : 1, arc = k.near ? 5 : 3, none: Extra = [0, 0, 0, 0];
  for (let i = 0; i < count; i++) {
    const j = k.near ? rnd(i + from[0] * 3 + from[2]) - 0.5 : 0, p = add(mix(from, to, i / count), side, j * 0.018), q = mix(from, to, Math.min(1, (i + 1.12) / count));
    const tile: [number, number] = [(Math.floor(rnd(i * 3 + from[2]) * 19) + 0.5) / 19, (i + LIP + 0.4) / 11];
    const ring = (o: V, r: number, lift: number) => Array.from({ length: arc + 1 }, (_, s) => {
      const an = (s / arc - 0.5) * 3.5, n = add([side[0] * Math.sin(an), side[1] * Math.sin(an), side[2] * Math.sin(an)], up, Math.cos(an));
      return { p: add(add(o, n, r), up, lift), n };
    });
    const lo = ring(p, radius, 0.022), hi = ring(q, radius * 0.84, 0);
    for (let s = 0; s < arc; s++) {
      k.roof.quad([lo[s].p, lo[s + 1].p, hi[s + 1].p, hi[s].p], [tile, tile, tile, tile], none, [lo[s].n, lo[s + 1].n, hi[s + 1].n, hi[s].n]);
      if (k.near) k.roof.quad([p, p, lo[s + 1].p, lo[s].p], [tile, tile, tile, tile], none, Array(4).fill(add([0, 0, 0], dir, -1)));
    }
  }
}

/** how far each gable roof reaches past the walls and how steep it is; `rot` turns the ridge to run along x */
const GABLES: Record<string, { over: number; pitch: number; rot?: boolean }> = {
  forge: { over: 0.5, pitch: 0.69, rot: true },
  lodge: { over: 0.7, pitch: 0.58 },
  barn: { over: 0.7, pitch: 0.63 },
  tudor: { over: 0.5, pitch: 0.9 },
  "blackglass-lodging": { over: 0.5, pitch: 0.545 },
  snow_lodge: { over: 0.6, pitch: 0.62 },
  desert_adobe: { over: 0.45, pitch: 0.48 },
  forest_cabin: { over: 0.6, pitch: 0.58 },
  highland_croft: { over: 0.5, pitch: 0.55 },
};
interface Gable { y: number; z?: number; w: number; d: number; over: number; pitch: number; rot?: boolean; wall: (c: [V, V, V, V], drop: number[], out: boolean) => void }
function gable(k: Kit, { y, z = 0, w, d, pitch, over, rot, wall }: Gable) {
  const half = w / 2 + over, rh = half * pitch, end = d / 2 + over, T = (px: number, py: number, pz: number): V => rot ? [pz, y + py, z - px] : [px, y + py, z + pz];
  const lift = 0.1;
  for (const s of [-1, 1]) {
    roofFace(k, T(s * half, lift, -end), T(s * half, lift, end), T(0, rh + lift, end), T(0, rh + lift, -end));
    for (const e of [-1, 1]) {
      caps(k, T(s * half, lift + 0.005, e * (end - 0.03)), T(s * 0.06, rh + lift + 0.005, e * (end - 0.03)), 0.09);
      // bargeboard
      k.timber.beam(T(s * half, lift - 0.075, e * (end + 0.005)), T(0, rh + lift - 0.075, e * (end + 0.005)), 0.045, 0.2, k.beam);
      // gable wall, flush with the wall below it
      const X = s * (w / 2 + THICK / 2), rise = (px: number) => Math.max(0.02, (half - Math.abs(px)) * pitch + 0.03);
      for (const out of [true, false]) {
        const pz = e * (d / 2 + (out ? 1 : -1) * THICK / 2), c: [V, V, V, V] = [T(0, 0, pz), T(X, 0, pz), T(X, rise(X), pz), T(0, rise(0), pz)];
        const drop = [rise(0), rise(X), 0, 0];
        if ((s * e > 0) === out) wall(c, drop, out); else wall([c[3], c[2], c[1], c[0]], drop.reverse(), out);
      }
    }
  }
  caps(k, T(0, rh + lift - 0.015, -end), T(0, rh + lift - 0.014, end));
}
/** hipped roof over a rectangle; the ridge runs along its longer side */
function hip(k: Kit, x: number, y: number, z: number, w: number, d: number, rh: number, rafters = true) {
  const rx = Math.max(0, (w - d) / 2), rz = Math.max(0, (d - w) / 2), lift = 0.1;
  const corner = (sx: number, sz: number): V => [x + sx * w / 2, y + lift, z + sz * d / 2], top = (sx: number, sz: number): V => [x + sx * rx, y + rh + lift, z + sz * rz];
  const ring: [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  ring.forEach(([sx, sz], i) => {
    const [tx, tz] = ring[(i + 1) % 4];
    roofFace(k, corner(sx, sz), corner(tx, tz), top(tx, tz), top(sx, sz), rafters);
    caps(k, corner(sx, sz), top(sx, sz), 0.1);
  });
  if (rx + rz > 0.05) caps(k, top(-1, -1), add(top(1, 1), [0, 0.001, 0]));
}
function spire(k: Kit, x: number, y: number, z: number, r: number, h: number, sides = 8) {
  const at = (i: number): V => [x + Math.sin((i / sides) * Math.PI * 2) * r, y, z + Math.cos((i / sides) * Math.PI * 2) * r], top: V = [x, y + h, z];
  for (let i = 0; i < sides; i++) {
    roofFace(k, at(i), at(i + 1), top, top, false);
    caps(k, at(i), top, 0.07);
  }
}

/** a small pointed roof with real courses, eave at y = 0 */
export function coneRoof(radius: number, height: number, sides: number, kind: RoofKind) {
  const k: Kit = { roof: new Soup("aWear"), timber: new Soup("color"), stone: new Soup("color"), walls: new Soup("aWear"), near: true, kind, beam: wood("#54402d") };
  spire(k, 0, 0, 0, radius, height, sides);
  return { roof: k.roof.build()!, timber: k.timber.build()! };
}

export interface HouseShell { walls: BufferGeometry | null; roof: BufferGeometry; stone: BufferGeometry; timber: BufferGeometry; glass: BufferGeometry | null; drift: BufferGeometry | null }
const shells = new Map<string, HouseShell>();
interface Look { roof: RoofKind; beam: string; trim: string; stone: string[]; plinth?: number; quoins?: boolean; shutters?: string }
const FIELD = ["#8f8878", "#a09684", "#7d776b", "#99907f", "#8a7f6c", "#aaa08c"];
function lookOf(def: BuildingDef): Look {
  if (def.id.startsWith("blackglass-home")) return { roof: "pantile", beam: "#5d432e", trim: "#5b4230", stone: ["#a98f6c", "#b79e7a", "#94795a", "#a58763", "#bda988", "#8d7860"], plinth: 0.42, quoins: true, shutters: "#5f6f66" };
  switch (def.style) {
    case "forge": return { roof: "slate", beam: "#443427", trim: "#3a2d23", stone: ["#77736b", "#85817a", "#66625c", "#8f897e"], plinth: 0.5, quoins: true };
    case "lodge": return { roof: "shingle", beam: "#4f3826", trim: "#5f452e", stone: FIELD, plinth: 0.45 };
    case "manor": return { roof: "slate", beam: "#4a382a", trim: "#cfc3aa", stone: ["#c9bfa9", "#d4cab4", "#bfb49c", "#cbbfa5"], plinth: 0.5, quoins: true };
    case "tudor": return { roof: "pantile", beam: "#42301f", trim: "#42301f", stone: FIELD, plinth: 0.5 };
    case "castle": return { roof: "slate", beam: "#4a3a2b", trim: "#4a3a2b", stone: ["#7f7a6f", "#857f73", "#76716a", "#8d8778"] };
    case "barn": return { roof: "shingle", beam: "#55402e", trim: "#c9bda6", stone: FIELD, plinth: 0.45 };
    default: return { roof: "pantile", beam: "#54402d", trim: "#57402c", stone: FIELD, plinth: 0.45, quoins: true, shutters: "#4d6470" };
  }
}

/** Everything seen from outside, in the house's own space. `near` adds single stones, courses, rafters and tile ends; the outline stays the same. */
export function houseShell(def: BuildingDef, near: boolean): HouseShell {
  const key = `${def.id.startsWith("blackglass-home") ? "blackglass-home" : def.template ?? def.id}|${near}`;
  let shell = shells.get(key);
  if (shell) return shell;
  const look = lookOf(def), roof = GABLES[def.template ?? def.id], th = def.thick ?? THICK, top = def.floors * def.floorH, f = def.foot, beam = wood(look.beam), trim = wood(look.trim), stones = look.stone.map(rubble);
  const k: Kit = { roof: new Soup("aWear"), timber: new Soup("color"), stone: new Soup("color"), walls: new Soup("aWear"), near: near && def.style !== "castle", kind: look.roof, beam }; // castle roofs are too high to show single tiles
  // the distant house wears the average of its stones, or it would change colour on the way in
  const plainStone = [0, 1, 2].map((c) => stones.reduce((sum, s) => sum + s[c], 0) / stones.length * 0.94), pick = (roll: number) => near ? stones[Math.floor(roll * 97) % stones.length] : plainStone;
  const { timber, stone, walls } = k, logs = def.style === "lodge", uv0 = [[0, 0], [0, 0], [0, 0], [0, 0]] as const;
  const outline = def.walls.filter((w) => !w.inner && !w.floor);
  const inside = (x: number, z: number) => outline.reduce((odd, { a: [ax, az], b: [bx, bz] }) =>
    (az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az) ? !odd : odd, false);
  /** a wall's own directions: `at(t, out, y)` is a point t along it, `out` metres outside its middle */
  const frame = (w: BuildingDef["walls"][number]) => {
    const dx = Math.sign(w.b[0] - w.a[0]), dz = Math.sign(w.b[1] - w.a[1]), length = Math.abs(w.b[0] - w.a[0]) + Math.abs(w.b[1] - w.a[1]);
    const mx = (w.a[0] + w.b[0]) / 2, mz = (w.a[1] + w.b[1]) / 2, s = inside(mx - dz * 0.4, mz + dx * 0.4) ? -1 : 1, base = (w.floor ?? 0) * def.floorH;
    return { length, base, dir: [dx, 0, dz] as V, out: [-dz * s, 0, dx * s] as V, at: (t: number, o: number, y: number): V => [w.a[0] + dx * t - dz * s * o, base + y, w.a[1] + dz * t + dx * s * o] };
  };
  type Frame = ReturnType<typeof frame>;
  const block = (soup: Soup, w: Frame, t: number, o: number, y: number, long: number, deep: number, high: number, tint: Extra) => {
    const [x, py, z] = w.at(t, o, y), alongX = w.dir[0] !== 0;
    soup.box(x, py, z, alongX ? long : deep, high, alongX ? deep : long, tint);
  };
  // ---- walls ----
  /** round logs outside, flat hewn ones inside */
  const logFace = (w: Frame, t0: number, t1: number, y0: number, y1: number, outside: boolean) => {
    const LOG = 0.32, seg = outside ? (near ? 4 : 2) : 1, face = (outside ? 1 : -1) * th / 2;
    for (let r = Math.floor((w.base + y0) / LOG); r * LOG < w.base + y1 - 0.001; r++) {
      const tone = 0.8 + rnd(r * 5 + w.dir[0] + w.out[2] * 3 + w.out[0]) * 0.35, body = wood("#7a5a3d").map((c) => c * tone);
      const pt = (s: number) => { const an = (s / seg) * Math.PI, bulge = outside ? Math.sin(an) : 0; return { y: Math.min(y1, Math.max(y0, (r + s / seg) * LOG - w.base)), o: face + (outside ? bulge * 0.09 - 0.05 : 0), n: outside && seg > 1 ? unit(add([0, -Math.cos(an) * 0.9, 0], w.out, Math.max(0.35, bulge))) : w.out, k: seg > 1 ? 0.35 + bulge * 0.65 : 0.8 }; };
      for (let s = 0; s < seg; s++) {
        const p = pt(s), q = pt(s + 1);
        if (q.y - p.y < 0.001) continue;
        const flip = dot(cross(w.dir, [0, 1, 0]), w.out) > 0 === outside, c: [V, V, V, V] = [w.at(t0, p.o, p.y), w.at(t1, p.o, p.y), w.at(t1, q.o, q.y), w.at(t0, q.o, q.y)];
        const u = r * 0.7, uv: [number, number][] = [[u + p.y * 2.4, t0], [u + p.y * 2.4, t1], [u + q.y * 2.4, t1], [u + q.y * 2.4, t0]];
        const e = [p.k, p.k, q.k, q.k].map((v) => body.map((c2) => c2 * v)), n = [p.n, p.n, q.n, q.n].map((v) => outside ? v : add([0, 0, 0], w.out, -1));
        if (flip) timber.quad(c, uv, e, n); else timber.quad([c[3], c[2], c[1], c[0]], [uv[3], uv[2], uv[1], uv[0]], [e[3], e[2], e[1], e[0]], [n[3], n[2], n[1], n[0]]);
      }
    }
  };
  for (const { box, wall, inner, lintel } of wallBoxes(def, { windowOpenings: true })) {
    if (inner) continue;
    const w = frame(def.walls[wall]), long = w.dir[0] ? box.w : box.d, mid = Math.abs((w.dir[0] ? box.x - def.walls[wall].a[0] : box.z - def.walls[wall].a[1])), t0 = mid - long / 2, t1 = mid + long / 2;
    const y0 = box.y - box.h / 2 - w.base, y1 = box.y + box.h / 2 - w.base, sill = !lintel && y1 < def.floorH - 0.01, eave = (t: number, y: number) => def.style === "castle" ? 9 : top - w.base - y + (roof && (w.dir[0] !== 0) !== !!roof.rot ? (w.length / 2 + roof.over - Math.abs(t - w.length / 2)) * roof.pitch : 0);
    const right = dot(cross(w.dir, [0, 1, 0]), w.out) > 0;
    const face = (c: [V, V, V, V], e: Extra[], outward: boolean) => outward ? walls.quad(c, uv0, e) : walls.quad([c[3], c[2], c[1], c[0]], uv0, [e[3], e[2], e[1], e[0]]);
    for (const outside of [true, false]) {
      if (logs) { logFace(w, t0, t1, y0, y1, outside); continue; }
      const o = (outside ? 1 : -1) * th / 2, on = outside ? 1 : 0, low = (t: number): Extra => [0, eave(t, y0), on, 0], high = (t: number): Extra => [sill ? 1 : 0, eave(t, y1), on, 0];
      face([w.at(t0, o, y0), w.at(t1, o, y0), w.at(t1, o, y1), w.at(t0, o, y1)], [low(t0), low(t1), high(t1), high(t0)], right === outside);
    }
    // the cut faces round an opening
    const h = th / 2, soup = (c: [V, V, V, V], flip: boolean, t: number) => {
      // only the cheeks of a window catch the lamplight from inside
      const lit = (def.walls[wall].open ?? []).some((p) => !p.door && Math.abs(p.t - t) < p.w / 2 + 0.02), cut: Extra = [0, 9, 1, lit ? 1 : 0.6];
      const q = flip ? [c[3], c[2], c[1], c[0]] as [V, V, V, V] : c;
      if (logs) timber.quad(q, [[0, 0], [0.7, 0], [0.7, 2], [0, 2]], wood("#5c432d")); else walls.quad(q, uv0, cut);
    };
    if (sill && y1 > 0.01) soup([w.at(t0, h, y1), w.at(t1, h, y1), w.at(t1, -h, y1), w.at(t0, -h, y1)], !right, mid);
    if (lintel) soup([w.at(t0, -h, y0), w.at(t1, -h, y0), w.at(t1, h, y0), w.at(t0, h, y0)], !right, mid);
    if (t0 > 0.01) soup([w.at(t0, -h, y0), w.at(t0, h, y0), w.at(t0, h, y1), w.at(t0, -h, y1)], !right, t0);
    if (t1 < w.length - 0.01) soup([w.at(t1, h, y0), w.at(t1, -h, y0), w.at(t1, -h, y1), w.at(t1, h, y1)], !right, t1);
  }
  // ---- openings: frames, sills, lintels, shutters ----
  const glass: PlaneGeometry[] = [], pane = (w: number, h: number, x: number, y: number, z: number, alongX: boolean) => {
    const g = new PlaneGeometry(w, h);
    if (!alongX) g.rotateY(Math.PI / 2);
    glass.push(g.translate(x, y, z));
  };
  for (const wall of def.walls) {
    const w = frame(wall), alongX = w.dir[0] !== 0;
    for (const o of wall.open ?? []) {
      const h = o.h ?? (o.door ? 2.4 : 1.2), y = o.door ? h / 2 : (o.sill ?? 0.9) + h / 2;
      if (o.door) {
        if (o.archRise) continue;
        const frameTint = wall.inner ? wood("#8a6a48") : beam;
        for (const s of [-1, 1]) block(timber, w, o.t + s * o.w / 2, 0, h / 2, 0.14, th + 0.1, h, frameTint);
        block(timber, w, o.t, 0, h + 0.03, o.w + 0.3, th + 0.095, 0.2, frameTint);
        if (!wall.inner && !w.base) block(stone, w, o.t, th / 2 - 0.04, 0.05, o.w - 0.16, 0.22, 0.09, stones[0]);
        continue;
      }
      if (wall.inner) continue;
      const [px, py, pz] = w.at(o.t, 0, y);
      pane(o.w, h, px, py, pz, alongX);
      const sash = Math.min(0.145, th), bar = (dt: number, dy: number, long: number, high: number) => block(timber, w, o.t + dt, 0, y + dy, long, sash, high, trim);
      for (const s of [-1, 1]) bar(s * (o.w / 2 - 0.035), 0, 0.073, h);
      bar(0, h / 2 - 0.035, o.w, 0.073);
      bar(0, 0, 0.049, h);
      bar(0, 0, o.w, 0.049);
      const masonry = def.style === "forge" || def.style === "manor" || def.style === "castle";
      block(masonry || look.quoins ? stone : timber, w, o.t, 0.01, y - h / 2 - 0.02, o.w + 0.2, th + 0.13, 0.12, masonry || look.quoins ? stones[1] : trim);
      block(masonry ? stone : timber, w, o.t, th / 2 - 0.05, y + h / 2 + 0.085, o.w + 0.44, 0.18, 0.2, masonry ? stones[2 % stones.length] : beam);
      // a pair of shutters, folded back where the wall has room for them
      const half = o.w / 2, clear = (t: number) => t - half / 2 > 0.3 && t + half / 2 < w.length - 0.3 && !(wall.open ?? []).some((p) => p !== o && Math.abs(p.t - t) < p.w / 2 + half / 2 + 0.12);
      if (look.shutters) for (const s of [-1, 1]) {
        const t = o.t + s * (o.w / 2 + half / 2 + 0.03);
        if (!clear(t)) continue;
        const paint = wood(look.shutters);
        for (let i = 0; i < (near ? 3 : 1); i++) { const n = near ? 3 : 1; block(timber, w, t + (i - (n - 1) / 2) * (half - 0.02) / n, th / 2 + 0.022, y, (half - 0.02) / n - (near ? 0.008 : 0), 0.03, h, paint); }
        if (near) for (const e of [-0.32, 0.32]) block(timber, w, t, th / 2 + 0.048, y + e * h, half - 0.05, 0.024, 0.09, paint.map((c) => c * 0.85));
      }
    }
  }
  // ---- stone foot, corner stones and timber framing ----
  for (const wall of outline) {
    const w = frame(wall), doors = (wall.open ?? []).filter((o) => o.door);
    if (look.plinth) {
      const rows = near ? 2 : 1, high = look.plinth / rows;
      // from one door edge to the next, so a stone never crosses a doorway
      const edges = [-th / 2 - 0.05, ...doors.flatMap((o) => [o.t - o.w / 2 - 0.07, o.t + o.w / 2 + 0.07]).sort((p, q) => p - q), w.length + th / 2 + 0.05];
      for (let e = 0; e < edges.length; e += 2) for (let r = 0; r < rows; r++) {
        let t = edges[e];
        while (edges[e + 1] - t > 0.02) {
          const left = edges[e + 1] - t, roll = stone.roll(), step = near ? (left < 0.75 ? left : 0.3 + roll * 0.4) : left;
          const jut = 0.045 + (near ? stone.roll() * 0.03 : 0.015);
          block(stone, w, t + step / 2, th / 2 + jut / 2 - 0.06, (r + 0.5) * high - 0.03, step - (near ? 0.012 : 0), jut + 0.12, high + 0.05 + (near && r ? stone.roll() * 0.05 : 0), pick(roll));
          t += step;
        }
      }
    }
    if (def.style === "tudor") for (let floor = 0; floor < def.floors; floor++) {
      const level = def.walls.find((q) => !q.inner && (q.floor ?? 0) === floor && q.a.every((v, i) => v === wall.a[i]) && q.b.every((v, i) => v === wall.b[i]))!, l = frame(level), opens = level.open ?? [], o = th / 2 - 0.02, D = 0.1, F = def.floorH;
      const blocked = (t: number) => opens.some((p) => Math.abs(p.t - t) < p.w / 2 + 0.16);
      for (const t of [-0.05, l.length + 0.05]) block(timber, l, t, o, F / 2, 0.24, D, F, beam);
      const sole = floor ? 0.11 : 0.62;
      for (const y of [sole, F - 0.11]) {
        let t = -0.1;
        for (const p of [...opens.filter((q) => q.door && y < 2.4).sort((p, q) => p.t - q.t), null]) {
          const stop = p ? p.t - p.w / 2 - 0.07 : l.length + 0.1;
          block(timber, l, (t + stop) / 2, o, y, stop - t, D + 0.01, 0.2, beam);
          if (p) t = p.t + p.w / 2 + 0.07;
        }
      }
      for (const p of opens) if (!p.door) for (const s of [-1, 1]) block(timber, l, p.t + s * (p.w / 2 + 0.09), o, F / 2 + sole / 2, 0.16, D, F - sole, beam);
      for (let t = 1; t < l.length - 0.4; t += 0.95) if (!blocked(t)) block(timber, l, t, o, F / 2 + sole / 2, 0.15, D, F - sole, beam);
      for (const s of [0, 1]) {
        const t = s ? l.length - 0.15 : 0.15, t2 = s ? t - 0.75 : t + 0.75;
        if (!blocked(t2)) timber.beam(l.at(t, o - 0.005, sole + 0.1), l.at(t2, o - 0.005, F - 0.2), 0.15, D, beam, l.out, false);
      }
    }
  }
  const corners = new Map(outline.flatMap(({ a, b }) => [a, b]).map((p) => [p.join(), p]));
  for (const [x, z] of corners.values()) {
    // an outer corner has the house in one of its four quarters only
    const quarters = [[1, 1], [1, -1], [-1, 1], [-1, -1]].filter(([sx, sz]) => inside(x + sx * 0.4, z + sz * 0.4));
    if (quarters.length !== 1) continue;
    const [sx, sz] = [-quarters[0][0], -quarters[0][1]];
    const cornerBox = (soup: Soup, y: number, a: number, b: number, h: number, jut: number, tint: Extra) =>
      soup.box(x + sx * (th / 2 + jut - a / 2), y, z + sz * (th / 2 + jut - b / 2), a, h, b, tint);
    if (look.quoins) {
      const from = (look.plinth ?? 0) + 0.02, count = near ? Math.round((top - from) / 0.3) : 1, high = (top - from) / count;
      for (let i = 0; i < count; i++) {
        const long = near ? (i % 2 ? 0.27 : 0.46) + stone.roll() * 0.05 : 0.36, short = near ? (i % 2 ? 0.46 : 0.27) + stone.roll() * 0.05 : 0.36;
        cornerBox(stone, from + (i + 0.5) * high, long, short, high - (near ? 0.014 : 0), 0.03 + (near ? stone.roll() * 0.016 : 0), pick(stone.roll()));
      }
    } else if (def.style === "barn") cornerBox(timber, top / 2, 0.24, 0.24, top, 0.035, trim);
    // the crossed log ends of a notched corner
    else if (logs) for (let r = 1; r * 0.32 < top; r++) { const alongX = r % 2 > 0; cornerBox(timber, (r + 0.5) * 0.32, alongX ? 0.3 : 0.26, alongX ? 0.26 : 0.3, 0.25, alongX ? 0.07 : 0.05, wood("#6b4e35")); }
  }
  // ---- earth or sand heaped against the foot of the walls, to be drawn with the ground's own material ----
  const drift = new Soup("color");
  if (near) for (const wall of outline) {
    const w = frame(wall), doors = (wall.open ?? []).filter((o) => o.door), steps = Math.round(w.length / 0.45), ends = [-th / 2 - 0.12, w.length + th / 2 + 0.12];
    const heap = (i: number) => {
      const t = ends[0] + (ends[1] - ends[0]) * i / steps, n = rnd(i * 1.7 + wall.a[0] * 3 + wall.a[1] * 5), swell = 0.5 + 0.5 * Math.sin(i * 0.8 + wall.a[0] + wall.b[1]);
      const door = Math.min(1, ...doors.map((o) => Math.max(0, (Math.abs(o.t - t) - o.w / 2 - 0.05) / 0.5))), high = (0.03 + 0.13 * swell + 0.04 * n) * door, wide = 0.22 + 0.4 * swell + 0.2 * n;
      return [w.at(t, th / 2, high - 0.03), w.at(t, th / 2 + 0.06 + wide * 0.35, high * 0.55 - 0.03), w.at(t, th / 2 + 0.06 + wide, -0.03)];
    };
    const right = dot(cross(w.dir, [0, 1, 0]), w.out) > 0;
    for (let i = 0; i < steps; i++) { const p = heap(i), q = heap(i + 1); for (const r of [0, 1]) drift.quad(right ? [p[r + 1], q[r + 1], q[r], p[r]] : [q[r + 1], p[r + 1], p[r], q[r]], uv0, trim, Array(4).fill([0, 1, 0])); }
  }
  // ---- roofs ----
  const wallEnd: Gable["wall"] = (c, drop, out) => {
    if (!logs) return walls.quad(c, uv0, drop.map((v): Extra => [0, v, out ? 1 : 0, 0]));
    // upright boards over the logs, their joints covered with battens
    timber.quad(c, c.map((p) => [p[0] * 2.4, p[1]] as [number, number]), wood("#6a5038"));
    if (near && out) {
      const gRoof = roof ?? { over: 0.55, pitch: 0.58 };
      const halfSpan = (f.x1 - f.x0) / 2;
      for (let x = 0.2; x < Math.abs(c[1][0] - c[0][0]) - 0.1; x += 0.36) {
        const bx = Math.sign(c[0][0] + c[1][0]) * x, high = top + (gRoof.over + halfSpan - x) * gRoof.pitch;
        timber.box(bx, (top + high) / 2, c[0][2] + Math.sign(c[0][2]) * 0.012, 0.055, high - top, 0.03, beam);
      }
    }
  };
  // a wall plate closes the gap between the wall tops and a roof that starts further out
  const { over, pitch } = roof ?? { over: 0.55, pitch: 0.75 }, gap = over * pitch + 0.02;
  if (def.style !== "castle") for (const wall of outline) {
    const w = frame(wall);
    if (!roof || (w.dir[0] !== 0) === !!roof.rot) block(timber, w, w.length / 2, 0, top + gap / 2, w.length + th - 0.01, th - 0.02, gap, beam);
  }
  const chimney = (x: number, y: number, z: number, h: number) => {
    const rows = near ? Math.round(h / 0.27) : 1;
    for (let i = 0; i < rows; i++) { const j = near ? stone.roll() * 0.05 : 0.02; stone.box(x, y + (i + 0.5) * h / rows, z, 0.86 + j, h / rows - (near ? 0.012 : 0), 0.86 + j, pick(stone.roll()).map((c) => c * (near ? 1.05 - 0.45 * i / rows : 0.83))); }
    stone.box(x, y + h + 0.05, z, 1.04, 0.13, 1.04, stones[0]);
    for (const s of [-1, 1]) stone.box(x + s * 0.2, y + h + 0.24, z, 0.24, 0.26, 0.24, rubble(k.kind === "slate" ? "#5d5a56" : "#8d4f38"));
  };
  switch (def.template ?? def.id) {
    case "hearth":
      hip(k, 0, top, 0, 9.1, 7.1, 2.8);
      hip(k, -2, top, -5, 5.1, 5.1, 2.2);
      chimney(2.6, top + 0.8, -1.2, 2.6);
      block(timber, frame(outline[0]), 5.8, th / 2 + 0.07, 0.66, 1.2, 0.14, 0.2, trim);
      break;
    case "forge":
      gable(k, { y: top, w: 6, d: 10, ...roof, wall: wallEnd });
      chimney(-4.2, top - 0.2, -1.2, 4.4);
      break;
    case "lodge":
      gable(k, { y: top, w: 9, d: 7, ...roof, wall: wallEnd });
      chimney(-3.6, top - 0.2, -2.6, 3.8);
      // porch
      for (const x of [-3.1, 0.1]) timber.box(x, 1.6, 5.7, 0.2, 3.2, 0.2, beam);
      timber.box(-1.5, 3.06, 5.72, 3.6, 0.18, 0.16, beam);
      roofFace(k, [-3.35, 3.05, 6.1], [0.35, 3.05, 6.1], [0.35, 3.5, 3.62], [-3.35, 3.5, 3.62]);
      break;
    case "manor":
      hip(k, 0, top, 0, 13.1, 9.1, 3.3);
      gable(k, { y: top + 1.72, z: 2.55, w: 2.7, d: 1.6, pitch: 0.6, over: 0.35, wall: wallEnd });
      for (const s of [-1, 1]) {
        walls.quad(s > 0 ? [[1.5, top, 3.5], [1.5, top, 1.6], [1.5, top + 1.75, 1.6], [1.5, top + 1.75, 3.5]] : [[-1.5, top, 1.6], [-1.5, top, 3.5], [-1.5, top + 1.75, 3.5], [-1.5, top + 1.75, 1.6]], uv0, [0, 1, 1, 0]);
        chimney(s * 4.2, top + 0.6, -1.5, 3);
      }
      walls.quad([[-1.5, top, 3.5], [1.5, top, 3.5], [1.5, top + 1.75, 3.5], [-1.5, top + 1.75, 3.5]], uv0, [0, 1, 1, 0]);
      pane(1.1, 0.85, 0, top + 1.2, 3.52, true);
      for (const [x, y, w, h] of [[-0.58, 1.2, 0.09, 1], [0.58, 1.2, 0.09, 1], [0, 1.68, 1.25, 0.1], [0, 0.74, 1.35, 0.1], [0, 1.2, 0.05, 0.9]] as const) timber.box(x, top + y, 3.54, w, h, 0.07, trim);
      break;
    case "barn":
      gable(k, { y: top, w: 10, d: 14, ...roof, wall: wallEnd });
      timber.beam([0, top + 2.35, 6.6], [0, top + 2.35, 8.1], 0.16, 0.2, beam);
      break;
    case "castle": {
      const S = stones[1], batter = (x: number, y: number, z: number, w: number, h: number, d: number) => stone.box(x, y, z, w, h, d, S);
      for (const y of [def.floorH - 0.1, top - 0.35]) { for (const s of [-1, 1]) { batter(0, y, s * 10.4, 48.9, 0.28, 0.16); batter(s * 24.4, y, 0, 0.16, 0.28, 20.9); } }
      for (let i = -11; i <= 11; i++) for (const s of [-1, 1]) batter(i * 2.2, top + 0.85, s * 10.15, 1.2, 1.3, 0.8);
      for (let i = -4; i <= 4; i++) for (const s of [-1, 1]) batter(s * 24.15, top + 0.85, i * 2.2, 0.8, 1.3, 1.2);
      hip(k, 0, top + 9.75, -1, 14.9, 10.9, 4.4, false);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) spire(k, sx * 25.2, top + 5, sz * 11.2, 3.1, 5.4);
      break;
    }
    default:
      if (def.style === "tudor") {
        gable(k, { y: top, w: 7, d: 6, ...roof, wall: wallEnd });
        for (const e of [-1, 1]) {
          const z = e * (3 + th / 2 - 0.02);
          timber.box(0, top + 1.05, z, 5.3, 0.17, 0.1, beam);
          timber.box(0, top + 1.8, z, 0.17, 3.2, 0.1, beam);
          for (const s of [-1, 1]) timber.beam([s * 2, top + 1.1, z], [s * 0.15, top + 2.7, z], 0.1, 0.15, beam);
        }
        chimney(-2.6, top - 0.2, -1.6, 4.4);
      } else {
        const gRoof = roof ?? { over: 0.5, pitch: 0.55 };
        const spanW = f.x1 - f.x0, spanD = f.z1 - f.z0, halfW = spanW / 2, halfD = spanD / 2;
        gable(k, { y: top, w: spanW, d: spanD, ...gRoof, wall: wallEnd });
        // tie beams across the open room
        if (near) for (const z of [-halfD * 0.48, halfD * 0.14]) timber.box(0, top - 0.02, z, spanW, 0.2, 0.17, beam);
        // roof beams run through the gable wall and show their ends
        const ridgeH = (halfW + gRoof.over) * gRoof.pitch;
        for (const e of [-1, 1]) {
          for (const [x, y] of [[0, ridgeH * 0.86], [halfW * 0.54, ridgeH * 0.37], [-halfW * 0.54, ridgeH * 0.37]]) {
            timber.box(x, top + y, e * (halfD + th / 2), 0.16, 0.17, 0.5, beam);
          }
        }
      }
  }
  shell = { walls: walls.build(), roof: k.roof.build()!, stone: stone.build()!, timber: timber.build()!, glass: glass.length ? mergeGeometries(glass) : null, drift: drift.build() };
  glass.forEach((g) => g.dispose());
  shells.set(key, shell);
  return shell;
}
