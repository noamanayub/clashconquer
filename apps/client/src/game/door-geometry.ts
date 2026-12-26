import { BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, SphereGeometry, TorusGeometry, Vector3 } from "three";
import { BUILDINGS, doorTop, type BuildingDef, type DoorDef } from "@clash/shared";
import { tube } from "./avatar-geo";

// Doors built the way a carpenter and a smith would: separate boards with worn edges, ledges and braces behind them,
// forged straps, nails, lock and handle. One mesh per leaf; the material reads `aDoor` to tell oak, paint and iron apart.
type P = readonly [number, number];
type RGB = readonly [number, number, number];
/** what the material paints: wood kept indoors, wood out in the weather, scraped workshop wood, iron */
const INSIDE = 0, WEATHERED = 1, SCRAPED = 2, IRON = 3;
export type DoorKind = "ledged" | "plank" | "split" | "panelled" | "workshop" | "gate" | "jail";
export interface DoorLook { kind: DoorKind; wood: string; paint?: string; variant: number }

const rnd = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const rgb = (hex: string): RGB => { const c = new Color(hex); return [c.r, c.g, c.b]; };
const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const IRON_DARK = rgb("#4a4845"), IRON_WORN = rgb("#5f5c57"), HOLE = rgb("#050505");

const defs = new Map<string, BuildingDef>(BUILDINGS.map((def) => [def.id, def]));
const OAK = ["#6a5742", "#5f4e3c", "#716250"], PAINT = ["#667059", "#74564a", "#707775"];
/** the kind of door a building would really have; neighbours differ in wood and paint */
export function doorLook(door: DoorDef): DoorLook {
  const def = defs.get(door.building)!, seed = [...door.building].reduce((n, c) => n * 31 + c.charCodeAt(0) | 0, 7);
  const variant = Math.abs(seed) % 3, wood = OAK[variant];
  if (door.archRise) return { kind: "gate", wood: "#625445", variant: door.w > 3 ? 0 : 1 };
  if (!door.exterior) return def.style === "manor" ? { kind: "panelled", wood: "#5d452f", variant: 0 } : { kind: "ledged", wood: "#7a6347", variant: door.index % 3 };
  if (def.style === "forge" || def.style === "barn" || door.building.includes("warehouse")) return { kind: "workshop", wood: "#5e5041", variant };
  if (def.style === "manor") return { kind: "panelled", wood: "#5b4a3a", variant };
  if (def.style === "tudor" || door.building.startsWith("blackglass")) return { kind: "plank", wood, variant };
  return { kind: def.style === "lodge" ? "panelled" : "split", wood, paint: PAINT[variant], variant };
}

const inset = (poly: readonly P[], by: number): P[] => poly.map(([x, y], i) => {
  const a = poly[(i + poly.length - 1) % poly.length], b = poly[(i + 1) % poly.length];
  const la = Math.hypot(x - a[0], y - a[1]), lb = Math.hypot(b[0] - x, b[1] - y);
  const ax = -(y - a[1]) / la, ay = (x - a[0]) / la, bx = -(b[1] - y) / lb, by_ = (b[0] - x) / lb, k = by / Math.max(0.35, 1 + ax * bx + ay * by_);
  return [x + (ax + bx) * k, y + (ay + by_) * k];
});

interface Slab { kind?: number; bevel?: number; rise?: number; angle?: number; paint?: number; knots?: boolean; back?: boolean }
class Parts {
  private p: number[] = []; private n: number[] = []; private uv: number[] = []; private c: number[] = []; private d: number[] = [];
  private seed: number;
  /** where hands touch the door */
  private readonly grip: P;
  readonly near: boolean;
  constructor(seed: number, grip: P, near: boolean) { this.seed = seed * 97 + 3; this.grip = grip; this.near = near; }
  roll() { return rnd(this.seed++); }
  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: RGB, paint: number, kind: number) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v); this.c.push(c[0], c[1], c[2]); this.d.push(x - this.grip[0], y - this.grip[1], paint, kind);
  }
  /** a flat piece with worn (bevelled) edges: `poly` is convex and counter-clockwise, seen from +z */
  slab(poly: readonly P[], z0: number, z1: number, colour: RGB, { kind = INSIDE, bevel = 0.005, rise = bevel, angle = 0, paint = 0, knots = false, back = true }: Slab = {}) {
    if (!this.near) { bevel = 0; back = false; }
    // each piece is cut from its own place in the photo, mostly from the clean strips between the knots
    const u0 = (knots ? 0.62 : [0.155, 0.345, 0.545][Math.floor(this.roll() * 3)]) + this.roll() * 0.02, v0 = this.roll() * 7, turn = this.roll() < 0.5 ? -1 : 1;
    const k = kind === IRON ? 0.92 + this.roll() * 0.16 : 0.8 + this.roll() * 0.4, warm = kind === IRON ? 0 : (this.roll() - 0.5) * 0.12;
    const c: RGB = paint ? colour : [colour[0] * k * (1 + warm), colour[1] * k, colour[2] * k * (1 - warm)];
    const sin = Math.sin(angle), cos = Math.cos(angle), across = poly.map(([x, y]) => x * cos - y * sin), left = Math.min(...across), scale = kind === IRON ? 2.1 : Math.min(0.7, 0.135 / (Math.max(...across) - left));
    const put = ([x, y]: P, z: number, n: readonly [number, number, number], dark = 1) =>
      this.vertex(x, y, z, ...n, u0 + (x * cos - y * sin - left + (z - z0) * 0.5) * scale, turn * (v0 + (x * sin + y * cos) * 0.7), dark === 1 ? c : shade(c, dark), paint, kind);
    const face = (at: readonly P[], z: number, dir: 1 | -1) => {
      for (let i = 1; i < at.length - 1; i++) for (const q of dir > 0 ? [at[0], at[i], at[i + 1]] : [at[0], at[i + 1], at[i]]) put(q, z, [0, 0, dir]);
    };
    const inner = bevel ? inset(poly, bevel) : poly;
    face(inner, z1, 1);
    if (back) face(inner, z0, -1);
    poly.forEach((a, i) => {
      const j = (i + 1) % poly.length, b = poly[j], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
      const low = back ? z0 + rise : z0, high = z1 - (bevel ? rise : 0);
      for (const [q, z] of [[a, low], [b, low], [b, high], [a, low], [b, high], [a, high]] as const) put(q, z, [nx, ny, 0], 0.72);
      if (!bevel) return;
      const f = 1 / Math.hypot(bevel, rise), n1 = [nx * rise * f, ny * rise * f, bevel * f] as const;
      for (const [q, z] of [[a, high], [b, high], [inner[j], z1], [a, high], [inner[j], z1], [inner[i], z1]] as const) put(q, z, n1, 0.9);
      if (back) for (const [q, z] of [[b, low], [a, low], [inner[i], z0], [b, low], [inner[i], z0], [inner[j], z0]] as const) put(q, z, [n1[0], n1[1], -n1[2]], 0.9);
    });
  }
  rect(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, colour: RGB, options?: Slab) {
    this.slab([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1, colour, options);
  }
  /** a round or bent part made elsewhere; it is used up */
  add(geometry: BufferGeometry, colour: RGB, kind = IRON) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry, p = g.getAttribute("position"), n = g.getAttribute("normal"), uv = g.getAttribute("uv");
    for (let i = 0; i < p.count; i++) this.vertex(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), uv.getX(i), uv.getY(i), colour, 0, kind);
    if (g !== geometry) g.dispose();
    geometry.dispose();
  }
  /** a hammered nail head on the face at `z` */
  dome(x: number, y: number, z: number, r: number) {
    const p = DOME.getAttribute("position"), n = DOME.getAttribute("normal"), s = Math.sign(z);
    // on the inside the head is turned half round, so it still faces out
    for (let i = 0; i < p.count; i++) this.vertex(x + p.getX(i) * r * s, y + p.getY(i) * r, z + p.getZ(i) * r * 0.6 * s, n.getX(i) * s, n.getY(i), n.getZ(i) * s, 0, 0, IRON_WORN, 0, IRON);
  }
  /** `flip` turns inside and outside round, for the leaf that hangs on the other side */
  build(flip = false) {
    const g = new BufferGeometry(), sets = [["position", this.p, 3], ["normal", this.n, 3], ["uv", this.uv, 2], ["color", this.c, 3], ["aDoor", this.d, 4]] as const;
    for (const [name, list, size] of sets) {
      if (flip) for (let i = 0; i < list.length; i += size * 3) for (let k = 0; k < size; k++) {
        const kept = list[i + size + k]; list[i + size + k] = list[i + size * 2 + k]; list[i + size * 2 + k] = kept;
      }
      if (flip && (name === "position" || name === "normal")) for (let i = 2; i < list.length; i += 3) list[i] = -list[i];
      g.setAttribute(name, new Float32BufferAttribute(list, size));
    }
    g.computeBoundingSphere();
    return g;
  }
}

/** upright boards side by side with a loose tongue in every gap */
function boards(k: Parts, x0: number, x1: number, y0: number, top: (x: number) => number, z0: number, z1: number, width: number, colour: RGB, o: Slab = {}, seen?: number[]) {
  const count = Math.max(1, Math.round((x1 - x0) / width)), cuts = [x0];
  for (let i = 1; i < count; i++) cuts.push(x0 + (x1 - x0) * (i + (k.roll() - 0.5) * 0.3) / count);
  cuts.push(x1);
  const odd = Math.floor(k.roll() * count), flat = Math.abs(top(x0) - top(x1)) + Math.abs(top((x0 + x1) / 2) - top(x0)) < 1e-6;
  for (let i = 0; i < count; i++) {
    const gap = 0.0022 + k.roll() * 0.0018, a = cuts[i] + (i ? gap : 0), b = cuts[i + 1] - (i < count - 1 ? gap : 0), steps = flat ? 1 : 5, drop = k.near ? k.roll() * 0.006 : 0;
    const poly: P[] = [[a, y0 + k.roll() * 0.008], [b, y0 + k.roll() * 0.008]];
    for (let j = 0; j <= steps; j++) { const x = b - (b - a) * j / steps; poly.push([x, top(x) - drop]); }
    k.slab(poly, z0, z1 - k.roll() * 0.002, colour, { ...o, knots: i === odd });
    if (i) k.rect(cuts[i] - 0.012, cuts[i] + 0.012, y0 + 0.012, Math.min(top(cuts[i] - 0.012), top(cuts[i] + 0.012)) - 0.012, z0 + 0.012, z0 + 0.016, shade(colour, 0.13), { bevel: 0, kind: o.kind });
    seen?.push((a + b) / 2);
  }
}
const DOME = new SphereGeometry(1, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).toNonIndexed();
const nail = (k: Parts, x: number, y: number, face: number, r: number) => { if (k.near) k.dome(x, y, face, r); };
/** forged strap hinge from the pin at x = 0, tapering to a leaf point or a pair of curls */
function strap(k: Parts, y: number, end: number, band: number, face: number, tip: "point" | "curl", nails: readonly number[]) {
  const s = Math.sign(face), z = (d: number): [number, number] => s > 0 ? [face - 0.002, face + d] : [face - d, face + 0.002], b = band / 2, neck = end - band * 1.7;
  k.slab([[0, -b], [neck, -b * 0.55], [neck, b * 0.55], [0, b]].map(([px, py]) => [px, py + y] as const), ...z(0.008), IRON_DARK, { kind: IRON, bevel: 0.0025 });
  if (tip === "point" || !k.near) k.slab([[neck - 0.004, -b * 0.5], [neck + band * 0.55, -b * 1.05], [end, 0], [neck + band * 0.55, b * 1.05], [neck - 0.004, b * 0.5]].map(([px, py]) => [px, py + y] as const), ...z(0.008), IRON_DARK, { kind: IRON, bevel: 0.0025 });
  else for (const up of [-1, 1]) {
    const path = Array.from({ length: 15 }, (_, i) => {
      const t = i / 14, turn = t * 5.1, r = band * 0.62 * (1 - t * 0.72);
      return new Vector3(neck - band * 0.1 + band * 0.5 * Math.min(1, t * 3) + Math.sin(turn) * r, y + up * (b * 0.2 + band * 0.62 - Math.cos(turn) * r), face + s * 0.004);
    });
    k.add(tube(path, { seg: 5, up: new Vector3(0, 0, 1), radius: (t) => [0.005, band * 0.13 * (1 - t * 0.35)] }), IRON_DARK);
  }
  for (const x of nails) if (x > 0.04 && x < neck) nail(k, x, y, face + s * 0.007, band * 0.15);
  if (k.near && s > 0) k.add(new CylinderGeometry(0.014, 0.014, band * 1.25, 8).translate(0, y, face), IRON_WORN);
}
function lockPlate(k: Parts, x: number, y: number, size: number, face: number) {
  if (!k.near) return;
  const s = Math.sign(face), z = (a: number, b: number): [number, number] => s > 0 ? [face + a, face + b] : [face - b, face - a], w = size * 0.5, h = size;
  const outline: P[] = [[x - w * 0.55, y - h], [x + w * 0.55, y - h], [x + w, y - h * 0.55], [x + w, y + h * 0.6], [x, y + h], [x - w, y + h * 0.6], [x - w, y - h * 0.55]];
  k.slab(outline, ...z(-0.002, 0.005), IRON_WORN, { kind: IRON, bevel: 0.0018 });
  const hole = y - h * 0.62, r = size * 0.085;
  k.slab(Array.from({ length: 8 }, (_, i) => [x + Math.cos(i * Math.PI / 4) * r, hole + Math.sin(i * Math.PI / 4) * r] as const), ...z(0, 0.0056), HOLE, { kind: IRON, bevel: 0 });
  k.slab([[x - r * 0.8, hole - r * 3], [x + r * 0.8, hole - r * 3], [x + r * 0.4, hole], [x - r * 0.4, hole]], ...z(0, 0.0056), HOLE, { kind: IRON, bevel: 0 });
  for (const [dx, dy] of [[-0.7, 0.5], [0.7, 0.5], [-0.4, -0.85], [0.4, -0.85]]) nail(k, x + w * dx, y + h * dy, face + s * 0.004, size * 0.05);
}

export interface Leaf { body: BufferGeometry; handle: BufferGeometry | null; grip: P }
const leaves = new Map<string, Leaf>();
/** one leaf, hinged at x = 0 and closed along +x, outside towards +z. `other` is the left leaf of a pair (inside towards +z). */
export function doorLeaf(look: DoorLook, width: number, height: number, top: (x: number) => number, near: boolean, other = false): Leaf {
  const key = `${look.kind}|${look.wood}|${look.paint}|${look.variant}|${width}|${height}|${near}|${other}`;
  const cached = leaves.get(key);
  if (cached) return cached;
  const { kind, variant } = look, big = kind === "gate" || kind === "jail";
  const grip: P = [width - (kind === "panelled" ? 0.075 : big ? 0.2 : 0.11), Math.min(1.12, height * 0.46)];
  const k = new Parts(variant + (other ? 40 : 0) + kind.length * 5, grip, near), wood = rgb(look.wood), paint = look.paint ? rgb(look.paint) : wood;
  const out: Slab = { kind: kind === "workshop" ? SCRAPED : kind === "ledged" ? INSIDE : WEATHERED, paint: look.paint ? 1 : 0 }, seen: number[] = [];
  const y0 = 0.055, y1 = top(width / 2), back = { ...out, paint: 0, kind: INSIDE }, inner = shade(wood, 0.92);
  /** a ledge across the inside, and a brace that carries the free corner down to the hinge */
  const ledge = (y: number, high: number, z0: number, z1: number, x1 = width - 0.05) => { if (near) k.rect(0.05, x1, y - high / 2, y + high / 2, z0, z1, inner, { ...back, angle: Math.PI / 2 }); };
  const brace = (from: P, to: P, wide: number, z0: number, z1: number, o: Slab = back) => {
    const a = Math.atan2(to[0] - from[0], to[1] - from[1]), e = wide / 2 / Math.sin(a);
    k.slab([[from[0], from[1] - e], [to[0], to[1] - e], [to[0], to[1] + e], [from[0], from[1] + e]], z0, z1, inner, { ...o, angle: a });
  };
  let front = 0.028, rear = -0.044;
  if (kind === "ledged" || kind === "plank") {
    boards(k, 0.028, width, y0, top, -0.012, front, 0.17 + variant * 0.02, wood, out, seen);
    const at = [0.3, 1.16, y1 - 0.28];
    for (const y of at) { ledge(y, 0.14, rear, -0.012); for (const x of seen) for (const s of [-0.035, 0.035]) nail(k, x + s, y + s * 0.6, rear, 0.0055); }
    if (near) for (const i of [0, 1]) brace([0.1, at[i] + 0.12], [width - 0.12, at[i + 1] - 0.12], 0.12, rear, -0.0125);
    for (const y of [at[0], at[2]]) strap(k, y, width * (kind === "plank" ? 0.8 : 0.62), kind === "plank" ? 0.052 : 0.036, front, kind === "plank" && variant !== 1 ? "curl" : "point", seen);
    if (kind === "plank") for (const x of seen) nail(k, x, at[1], front, 0.008);
  } else if (kind === "split") {
    const cut = 1.24;
    boards(k, 0.028, width, y0, () => cut, -0.012, front, 0.19, paint, out, seen);
    boards(k, 0.028, width, cut + 0.012, top, -0.012, front, 0.19, paint, out);
    // a weather ledge covers the cut
    k.rect(0.028, width, cut - 0.055, cut + 0.004, front - 0.002, front + 0.032, paint, { ...out, angle: Math.PI / 2, bevel: 0.008 });
    for (const [a, b] of [[0.24, cut - 0.16], [cut + 0.18, y1 - 0.2]]) {
      ledge(a, 0.13, rear, -0.012); ledge(b, 0.13, rear, -0.012);
      if (near) brace([0.1, a + 0.11], [width - 0.12, b - 0.11], 0.11, rear, -0.0125);
      strap(k, a, width * 0.62, 0.044, front, "point", seen);
      strap(k, b - (b > cut ? 0 : 0.05), width * 0.62, 0.044, front, "point", seen);
    }
  } else if (kind === "panelled") {
    front = 0.026; rear = -0.026;
    const stile = 0.125, cross = [[y0, y0 + 0.23], [0.98, 1.13], ...(variant === 1 ? [] : [[1.62, 1.72]]), [y1 - 0.13, y1]];
    for (const x of [0.028, width - stile]) k.rect(x, x + stile, y0, y1, rear, front, paint, { ...out, bevel: 0.006 });
    cross.forEach(([a, b], i) => k.rect(stile + 0.029, width - stile - 0.001, a, b, rear + 0.001, front - 0.001, paint, { ...out, angle: Math.PI / 2, knots: i === 1, bevel: 0.006 }));
    const mid = (stile + 0.03 + width - stile) / 2;
    for (let i = 0; i < cross.length - 1; i++) {
      const a = cross[i][1], b = cross[i + 1][0], half = i === cross.length - 2 && variant === 2 ? [[stile + 0.03, width - stile]] : [[stile + 0.03, mid - 0.045], [mid + 0.045, width - stile]];
      if (half.length > 1) k.rect(mid - 0.044, mid + 0.044, a, b, rear + 0.002, front - 0.002, paint, { ...out, bevel: 0.006 });
      for (const [l, r] of half) {
        k.rect(l, r, a, b, -0.007, 0.007, shade(paint, 0.8), { ...out, bevel: 0 });
        k.rect(l + 0.022, r - 0.022, a + 0.022, b - 0.022, -0.019, 0.019, paint, { ...out, bevel: 0.026, rise: 0.011 });
      }
    }
    if (near) for (const [a, b] of cross) for (const x of [0.028 + stile * 0.5, width - stile * 0.5]) for (const s of [0.3, 0.7])
      k.add(new CylinderGeometry(0.006, 0.006, front - rear + 0.003, 6).rotateX(Math.PI / 2).translate(x, a + (b - a) * s, 0), shade(paint, 0.6), out.kind);
    if (near) for (const y of [0.4, y1 - 0.32]) k.add(new CylinderGeometry(0.012, 0.012, 0.13, 8).translate(0.018, y, front), IRON_WORN);
  } else if (kind === "workshop") {
    front = 0.022;
    boards(k, 0.028, width, y0, top, -0.02, front, 0.27, wood, out, seen);
    const f1 = front + 0.03, w = 0.17, rails = [[y0, y0 + 0.24], [1.28, 1.47], [y1 - 0.18, y1]], frame = shade(wood, 0.86);
    for (const x of [0.028, width - w]) k.rect(x, x + w - 0.028 * +(x > 1), y0, y1, front, f1, frame, { ...out, bevel: 0.007 });
    for (const [a, b] of rails) k.rect(w + 0.029, width - w - 0.001, a, b, front, f1 - 0.002, frame, { ...out, angle: Math.PI / 2, bevel: 0.007, knots: a > 1 && a < 2 });
    brace([w + 0.03, rails[0][1] + 0.1], [width - w - 0.002, rails[1][0] - 0.1], 0.17, front, f1 - 0.004, { ...out, bevel: 0.007 });
    brace([w + 0.03, rails[1][1] + 0.1], [width - w - 0.002, rails[2][0] - 0.1], 0.17, front, f1 - 0.004, { ...out, bevel: 0.007 });
    front = f1;
    for (const [a, b] of rails) {
      ledge((a + b) / 2, 0.15, -0.05, -0.02);
      strap(k, (a + b) / 2, width * 0.55, 0.07, front, "point", [0.1, 0.32, 0.62, 0.9]);
      for (const x of [width - w * 0.35, width - w * 0.75]) nail(k, x, (a + b) / 2, front, 0.011);
    }
    // a scuffed iron kick plate along the foot
    k.rect(0.05, width - 0.03, y0 + 0.004, y0 + 0.1, front - 0.001, front + 0.004, IRON_DARK, { kind: IRON, bevel: 0.002 });
    rear = -0.05;
  } else {
    const jail = kind === "jail", x0 = jail ? 0.03 : -0.038, z1 = 0.05, plank = jail ? 0.36 : 0.225;
    front = z1; rear = -0.085;
    const bands = jail ? [0.3, 1.05, 1.8, height * 0.68, height - 0.45] : other || width > 2.2 ? [0.32, 2.22, 3.12] : [0.36, 1.45, 2.3];
    if (jail) {
      const l = width * 0.36, r = width * 0.64, a = 1.98, b = height * 0.64;
      boards(k, x0, width, y0, () => a, -0.03, z1, plank, wood, out, seen);
      boards(k, x0, l, a + 0.003, () => b, -0.03, z1, plank, wood, out); boards(k, r, width, a + 0.003, () => b, -0.03, z1, plank, wood, out);
      boards(k, x0, width, b + 0.003, top, -0.03, z1, plank, wood, out);
      for (let x = l + 0.12; x < r - 0.05; x += 0.15) k.add(new CylinderGeometry(0.02, 0.02, b - a, 8).translate(x, (a + b) / 2, 0), IRON_DARK);
      for (const [p, q, s, t] of [[x0, width, a - 0.07, a + 0.02], [x0, width, b - 0.02, b + 0.07], [l - 0.08, l + 0.02, a, b], [r - 0.02, r + 0.08, a, b]]) k.rect(p, q, s, t, z1, z1 + 0.012, IRON_DARK, { kind: IRON, bevel: 0.003 });
    } else boards(k, x0, width, y0, top, -0.03, z1, plank, wood, out, seen);
    // ledges behind, and long nails driven through both in rows
    for (const y of bands) {
      const reach = [...Array(12)].map((_, i) => width - 0.04 - i * 0.05).find((x) => top(x) > y + 0.16) ?? width - 0.3;
      ledge(y, 0.24, rear, -0.03, reach);
      strap(k, y, reach * (jail ? 0.97 : 0.93), jail ? 0.13 : 0.12, z1, jail || variant ? "point" : "curl", seen);
      if (near) for (const x of seen) nail(k, x, y, rear, 0.017);
    }
    if (near) for (let i = 0; i < (jail ? 2 : bands.length - 1); i++) brace([0.12, bands[i] + 0.2], [width - 0.2, bands[i + 1] - 0.2], 0.2, rear, -0.0305);
    const wicket = kind === "gate" && !other && width > 2.2;
    const inWicket = (x: number, y: number) => wicket && x > 0.62 && x < 1.72 && y > 0.4 && y < 2.12;
    for (const y of jail ? [0.68, 1.42, height - 0.9] : [0.7, 1.08, 1.46, 1.84, 2.66, 3.5]) for (const x of seen)
      if (top(x) > y + 0.12 && !inWicket(x, y) && Math.hypot(x - grip[0], y - grip[1]) > 0.24 && !bands.some((b) => Math.abs(b - y) < 0.12)) nail(k, x, y, z1, 0.026);
    if (wicket) {
      // the small door that is opened for one man at night
      const [a, b, c, d] = [0.74, 1.6, 0.46, 2.02];
      for (const [p, q, s, t] of [[a - 0.05, a, c - 0.05, d + 0.05], [b, b + 0.05, c - 0.05, d + 0.05], [a, b, d, d + 0.05], [a, b, c - 0.05, c]]) k.rect(p, q, s, t, z1 - 0.002, z1 + 0.02, shade(wood, 0.75), { ...out, angle: q - p > 0.5 ? Math.PI / 2 : 0 });
      for (const [p, q, s, t] of [[a + 0.001, a + 0.007, c, d], [b - 0.007, b - 0.001, c, d], [a, b, d - 0.007, d - 0.001], [a, b, c + 0.001, c + 0.007]]) k.rect(p, q, s, t, z1 - 0.002, z1 + 0.0012, HOLE, { bevel: 0 });
      for (const y of [c + 0.24, d - 0.24]) {
        k.rect(a + 0.01, a + 0.52, y - 0.026, y + 0.026, z1, z1 + 0.009, IRON_DARK, { kind: IRON, bevel: 0.003 });
        k.slab([[a + 0.515, y - 0.024], [a + 0.56, y - 0.05], [a + 0.65, y], [a + 0.56, y + 0.05], [a + 0.515, y + 0.024]], z1, z1 + 0.009, IRON_DARK, { kind: IRON, bevel: 0.003 });
        if (near) { k.add(new CylinderGeometry(0.016, 0.016, 0.09, 8).translate(a - 0.004, y, z1 + 0.008), IRON_WORN); for (const x of [0.09, 0.26, 0.43]) nail(k, a + x, y, z1 + 0.008, 0.011); }
      }
      lockPlate(k, b - 0.12, 1.2, 0.075, z1);
      if (near) k.add(new TorusGeometry(0.045, 0.007, 6, 16).translate(b - 0.12, 1.2, z1 + 0.018), IRON_WORN);
      // peephole with a grille
      k.rect(1.08, 1.27, 1.52, 1.68, z1, z1 + 0.006, IRON_DARK, { kind: IRON, bevel: 0.002 }); k.rect(1.1, 1.25, 1.54, 1.66, z1, z1 + 0.0066, HOLE, { kind: IRON, bevel: 0 });
      if (near) for (const x of [1.125, 1.15, 1.175, 1.2, 1.225]) k.add(new CylinderGeometry(0.004, 0.004, 0.12, 5).translate(x, 1.6, z1 + 0.008), IRON_WORN);
      // a cover strip closes the gap between the leaves
      k.slab([[width - 0.045, y0], [width + 0.055, y0], [width + 0.055, top(width) - 0.02], [width - 0.045, top(width) - 0.02]], z1, z1 + 0.03, shade(wood, 0.85), { ...out, bevel: 0.008 });
      for (let y = 0.5; y < top(width) - 0.2; y += 0.52) nail(k, width + 0.005, y, z1 + 0.029, 0.016);
    }
  }
  const size = big ? 0.16 : kind === "workshop" ? 0.11 : 0.085, slim = kind === "panelled";
  // the plate is always on the outermost surface under the hand
  lockPlate(k, ...grip, slim ? 0.09 : size, front);
  if (near) {
    lockPlate(k, ...grip, slim ? 0.09 : size, kind === "workshop" ? -0.02 : big ? -0.03 : slim ? rear : -0.012);
    // latch bar on the inside, running past the edge into its keep
    if (!slim) { const z = big ? -0.03 : -0.014, y = grip[1] + size * 1.25; k.rect(width - size * 2.6, width + (big ? 0 : 0.012), y - 0.012, y + 0.012, z - 0.012, z, IRON_WORN, { kind: IRON, bevel: 0.003 }); }
  }
  let handle: BufferGeometry | null = null;
  if (near) {
    const h = new Parts(1, [0, 0], true), hang = big ? 0.085 : kind === "workshop" ? 0.062 : 0.045, thick = hang * 0.17;
    for (const side of [1, -1]) {
      const face = side > 0 ? front : kind === "workshop" ? -0.02 : big ? -0.03 : slim ? rear : -0.012, z = face + side * (hang * 0.32 + 0.004);
      h.add(new CylinderGeometry(hang * 0.26, hang * 0.36, hang * 0.5 + 0.008, 10).rotateX(side * Math.PI / 2).translate(0, 0, face + side * (hang * 0.25 + 0.004)), IRON_WORN);
      if (slim) h.add(tube([new Vector3(0, 0, face + side * 0.03), new Vector3(-0.03, 0.004, face + side * 0.036), new Vector3(-0.07, -0.001, face + side * 0.037), new Vector3(-0.105, -0.012, face + side * 0.034), new Vector3(-0.118, -0.004, face + side * 0.032)], { seg: 8, radius: (t) => 0.0085 - t * 0.003 }), IRON_WORN);
      else h.add(tube(Array.from({ length: 21 }, (_, i) => { const a = i / 20 * Math.PI * 1.84 + Math.PI * 0.58; return new Vector3(Math.cos(a) * hang, Math.sin(a) * hang - hang * 0.86, z + side * 0.004); }), { seg: 7, radius: (t) => thick * (0.72 + 0.38 * Math.sin(t * Math.PI)) }), IRON_WORN);
    }
    handle = h.build(other);
  }
  const leaf = { body: k.build(other), handle, grip };
  leaves.set(key, leaf);
  return leaf;
}

const frames = new Map<string, BufferGeometry>();
/** what stays when the door moves: stops, sill, hinge pins and keep, inside the frame the house already has */
export function doorFrame(door: DoorDef, thick: number) {
  const key = `${door.w}|${door.h}|${door.archRise}|${door.exterior}|${thick}`;
  let g = frames.get(key);
  if (g) return g;
  const k = new Parts(door.w * 10, [0, 0], true), half = door.w / 2 - (door.archRise ? 0 : 0.07), wood = rgb("#5b4836"), o: Slab = { kind: door.exterior ? WEATHERED : INSIDE };
  if (door.archRise) {
    for (const s of door.w > 3 ? [-1, 1] : [-1]) for (const y of door.w > 3 ? [0.32, 2.22, 3.12] : [0.36, 1.45, 2.3]) k.rect(Math.min(s * half, s * (half - 0.07)), Math.max(s * half, s * (half - 0.07)), y - 0.11, y - 0.07, 0, 0.075, IRON_DARK, { kind: IRON, bevel: 0.004 });
  } else {
    for (const s of [-1, 1]) k.rect(Math.min(s * half, s * (half - 0.022)), Math.max(s * half, s * (half - 0.022)), 0.04, door.h - 0.075, 0.062, 0.094, wood, o);
    k.rect(-half, half, door.h - 0.1, door.h - 0.07, 0.062, 0.094, wood, { ...o, angle: Math.PI / 2 });
    k.rect(half - 0.004, half + 0.002, 1.02, 1.28, -0.05, 0.02, IRON_WORN, { kind: IRON, bevel: 0.001 });
  }
  // a hollow-worn oak or stone sill
  k.rect(-half, half, -0.02, 0.042, -thick / 2 - 0.02, door.exterior && !door.archRise ? 0.06 : thick / 2 + 0.02, door.archRise ? rgb("#77736a") : shade(wood, 0.9), { ...o, angle: Math.PI / 2, bevel: 0.012 });
  frames.set(key, (g = k.build()));
  return g;
}

const surrounds = new Map<string, BufferGeometry>();
/** dressed stone round an arched gate: long and short jamb stones, wedges and a keystone */
export function gateSurround(door: DoorDef, thick: number) {
  const key = `${door.w}|${door.h}|${door.archRise}|${thick}`;
  let g = surrounds.get(key);
  if (g) return g;
  const k = new Parts(door.w, [0, 0], true), radius = door.w / 2, rise = door.archRise ?? 0, spring = door.h - rise, wide = door.w > 3 ? 0.34 : 0.24, deep = thick / 2 + 0.075;
  const tones = ["#7f7a6f", "#8b8578", "#76716a", "#928c7c"].map((hex) => { const c = new Color(hex), m = new Color("#e1d6be"); return [c.r / m.r, c.g / m.g, c.b / m.b] as const; });
  const stone = (poly: P[], out = 0) => k.slab(poly, -deep - out, deep + out + k.roll() * 0.012, tones[Math.floor(k.roll() * 4)], { bevel: 0.016, kind: INSIDE });
  const courses = Math.ceil(spring / 0.42);
  for (const s of [-1, 1]) for (let i = 0; i < courses; i++) {
    const a = s * radius, b = s * (radius + wide * (i % 2 ? 0.78 : 1.2)), y = i * spring / courses;
    stone([[Math.min(a, b), y + 0.003], [Math.max(a, b), y + 0.003], [Math.max(a, b), y + spring / courses - 0.003], [Math.min(a, b), y + spring / courses - 0.003]]);
  }
  const count = door.w > 3 ? 15 : 9, at = (angle: number, more: number): P => [Math.cos(angle) * (radius + more), spring + Math.sin(angle) * (rise + more)];
  // every wedge is two convex halves, so the curve under it stays smooth
  for (let i = 0; i < count; i++) {
    const a = i * Math.PI / count + 0.002, b = (i + 1) * Math.PI / count - 0.002, key = i === count >> 1, more = wide * (key ? 1.35 : 1);
    stone([at(a, 0), at(a, more), at((a + b) / 2, more + 0.004), at(b, more), at(b, 0)], key ? 0.03 : 0);
  }
  surrounds.set(key, (g = k.build()));
  return g;
}

export const leafTop = (door: DoorDef) => (x: number) =>
  door.archRise ? doorTop(door.w, door.h, door.archRise, Math.min(door.w / 2, Math.abs(x + 0.045 - door.w / 2))) - 0.03 : door.h - 0.082;

/** how far a door is open (0 to 1), how fast it moves, and how far its handle is turned */
export interface DoorState { open: number; speed: number; turn: number }
/** the handle first, then the weight: slow to start, a little past the end, and back to rest. Returns false at rest. */
export function stepDoor(s: DoorState, target: 0 | 1, dt: number, heavy: boolean) {
  if (s.open === target && s.speed === 0 && s.turn === 0) return false;
  const pull = heavy ? 40 : 62, drag = heavy ? 8 : 10, most = heavy ? 9 : 14;
  // small steps keep it the same at every frame rate
  const steps = Math.max(1, Math.ceil(dt / 0.01)), h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const held = target === 1 && s.open < 0.12;
    s.turn += Math.max(-h * 5, Math.min(h * 9, (held ? 1 : 0) - s.turn));
    if (held && s.turn < 0.75 && s.open < 0.001) continue;
    s.speed += (Math.max(-most, Math.min(most, (target - s.open) * pull)) - s.speed * drag) * h;
    s.open += s.speed * h;
    // a closing leaf meets its stop
    if (s.open < 0) { s.open = 0; s.speed *= -0.18; }
  }
  if (Math.abs(target - s.open) < 0.0008 && Math.abs(s.speed) < 0.01) { s.open = target; s.speed = 0; if (s.turn < 0.001) s.turn = 0; }
  return true;
}
