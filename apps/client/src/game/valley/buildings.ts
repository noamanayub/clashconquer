import { BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Matrix4, PlaneGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { MonsterStructureKind } from "@clash/shared";
import { kit, type Kit, type RGB, type Slot, type V3 } from "../furniture-kit";
import { coneRoof, rubble } from "../house-geometry";
import { boulderGeometry } from "../rock-geometry";
import { basaltGeometry, hewnStone, rnd, rock } from "./rocks";

// Every building of Monster Valley, built from boards, poles, hides and hewn stone in the workshop of furniture-kit.ts.
// One mesh per material, standing on y = 0 with its front to +z. `near` = false leaves out what cannot be seen from afar.
export type Skin = Slot | "roof" | "flame";
export type Model = Partial<Record<Skin, BufferGeometry>>;

const TAU = Math.PI * 2;
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const on = (radius: number, angle: number, y: number): V3 => [Math.sin(angle) * radius, y, Math.cos(angle) * radius];
const rgb = (c: Color | readonly number[], k = 1): RGB => c instanceof Color ? [c.r * k, c.g * k, c.b * k] : [c[0]! * k, c[1]! * k, c[2]! * k];
const cold = { rough: 0 };

/** a bent round piece through `path`: poles, tusks, arches, ropes */
function tube(k: Kit, slot: Slot, path: V3[], radius: (t: number) => number, sides: number, steps: number, tint: string | RGB, rough?: number, shade?: (t: number) => number) {
  const at = (t: number) => {
    const f = Math.min(path.length - 1.0001, Math.max(0, t * (path.length - 1))), i = Math.floor(f), u = f - i, p = [path[Math.max(0, i - 1)]!, path[i]!, path[i + 1]!, path[Math.min(path.length - 1, i + 2)]!];
    return [0, 1, 2].map((a) => 0.5 * (2 * p[1]![a]! + (p[2]![a]! - p[0]![a]!) * u + (2 * p[0]![a]! - 5 * p[1]![a]! + 4 * p[2]![a]! - p[3]![a]!) * u * u + (3 * p[1]![a]! - p[0]![a]! - 3 * p[2]![a]! + p[3]![a]!) * u ** 3)) as V3;
  };
  const rings = Array.from({ length: steps + 1 }, (_, s) => {
    const t = s / steps, d = new Vector3(...at(Math.min(1, t + 0.01))).sub(new Vector3(...at(Math.max(0, t - 0.01)))).normalize();
    const side = new Vector3(...(Math.abs(d.y) > 0.95 ? [0, 0, 1] as const : [0, 1, 0] as const)).cross(d).normalize();
    return { p: at(t), side, up: d.clone().cross(side), r: radius(t) };
  });
  const length = path.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0] - path[i]![0], q[1] - path[i]![1], q[2] - path[i]![2]), 0);
  k.sheet(slot, sides, steps, (u, v) => {
    const ring = rings[Math.round(v * steps)]!, c = Math.cos(u * TAU) * ring.r, s = Math.sin(u * TAU) * ring.r;
    return [ring.p[0] + ring.side.x * c + ring.up.x * s, ring.p[1] + ring.side.y * c + ring.up.y * s, ring.p[2] + ring.side.z * c + ring.up.z * s];
  }, { tint, rough, metres: [TAU * radius(0.3), length], vary: 0.14, k: shade && ((_, v) => shade(v)) });
}
/** a pole that grew the way it liked */
const crooked = (k: Kit, slot: Slot, a: V3, b: V3, radius: number, tint: string | RGB, bend = 0.12, near = true) =>
  tube(k, slot, [a, ...[0.35, 0.7].map((t): V3 => { const p = mix(a, b, t); return [p[0] + k.jit(bend), p[1], p[2] + k.jit(bend)]; }), b], (t) => radius * (1 - 0.35 * t), near ? 6 : 4, near ? 6 : 2, tint);
/** rope wound round a joint */
const lashing = (k: Kit, at: V3, radius: number, turns = 3) => {
  for (let i = 0; i < turns; i++) k.lathe("fabric", [at[0], at[1] + (i - turns / 2) * 0.045, at[2]], [k.jit(0.12), 1, k.jit(0.12)], [[radius, -0.022], [radius + 0.024, 0], [radius, 0.022]], 8, { tint: "#a08a5e", rough: 0.95 });
};
const tusk = (k: Kit, slot: Slot, path: V3[], radius: number, near: boolean) =>
  tube(k, slot, path, (t) => radius * Math.pow(1 - t * 0.98, 0.7), near ? 9 : 5, near ? 9 : 4, "#e4d8ba", 0.5, (t) => 0.62 + 0.42 * Math.min(1, t * 2.4) - 0.12 * Math.sin(t * 40) * (1 - t));
/** the skull of some beast, looking along +z */
function skull(k: Kit, x: number, y: number, z: number, s: number, turn = 0, horns = true) {
  const c = Math.cos(turn), n = Math.sin(turn), put = (px: number, py: number, pz: number): V3 => [x + (px * c + pz * n) * s, y + py * s, z + (pz * c - px * n) * s];
  // brow, long nose and jaw hang down in front of whatever it is nailed to
  tube(k, "fabric", [put(0, 0.36, -0.18), put(0, 0.24, 0.12), put(0, -0.12, 0.3), put(0, -0.55, 0.36), put(0, -0.8, 0.3)], (t) => s * (0.02 + 0.33 * Math.sin(Math.PI * Math.min(1, t * 1.02 + 0.03)) ** 0.7 * (1.1 - 0.62 * t)), 9, 9, "#d8ccae", 0.6);
  for (const side of [-1, 1]) {
    k.bar("fabric", put(side * 0.17, 0.04, 0.4), put(side * 0.26, 0.0, 0.52), 0.15 * s, 0.15 * s, { tint: "#17120d", rough: 1, bevel: 0.05 * s });
    if (horns) tube(k, "fabric", [put(side * 0.3, 0.2, -0.05), put(side * 0.75, 0.36, -0.1), put(side * 0.95, 0.8, 0)], (t) => 0.11 * s * (1 - t * 0.9), 6, 5, "#6d5c45", 0.6);
  }
}
/** loose shape from elsewhere, brought to the corners the kit writes: uv and a colour with alpha */
function dress(g: BufferGeometry, color?: (y: number, up: number) => RGB, alpha = 0, move?: Matrix4) {
  const p = g.getAttribute("position"), out: number[] = [], own = g.getAttribute("color");
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  const n = g.getAttribute("normal");
  for (let i = 0; i < p.count; i++) out.push(...(color ? color(p.getY(i), n.getY(i)) : [own.getX(i), own.getY(i), own.getZ(i)]), own?.itemSize === 4 ? own.getW(i) : alpha);
  g.setAttribute("color", new Float32BufferAttribute(out, 4));
  if (!g.getAttribute("uv")) g.setAttribute("uv", new Float32BufferAttribute(new Float32Array(p.count * 2), 2));
  if (!g.index) g.setIndex(Array.from({ length: p.count }, (_, i) => i));
  return move ? g.applyMatrix4(move) : g;
}
function join(model: Model, skin: Skin, ...extra: BufferGeometry[]) {
  const all = [...(model[skin] ? [model[skin]!] : []), ...extra];
  model[skin] = all.length > 1 ? mergeGeometries(all)! : all[0];
  return model;
}
const place = (x: number, y: number, z: number, turn = 0, sx = 1, sy = sx, sz = sx) => new Matrix4().makeRotationY(turn).scale(new Vector3(sx, sy, sz)).setPosition(x, y, z);
/** three crossed ribbons for flameMaterial */
function flames(...at: [x: number, y: number, z: number, w: number, h: number][]) {
  return mergeGeometries(at.flatMap(([x, y, z, w, h]) => [0, 1, 2].map((i) => new PlaneGeometry(w, h).rotateY((i * Math.PI) / 3 + 0.3).translate(x, y + h / 2, z))))!;
}

// ---------------------------------------------------------------- elves
const PALE = "#fffaf0", CARVED = "#e9dcc4", STONE = rubble("#c9cec2") as unknown as RGB, STONE_DARK = rubble("#8f978c") as unknown as RGB, GILT = "#ffffff";
/** the same faces and shingle courses without their thickness, for the far view */
function plainRoof(radius: number, height: number, sides: number) {
  const p: number[] = [], uv: number[] = [], rows = 5, slope = Math.hypot(radius, height), wide = 2 * radius * Math.sin(Math.PI / sides);
  for (let i = 0; i < sides; i++) for (let j = 0; j < rows; j++) {
    const at = (side: number, t: number) => { p.push(...mix(on(radius * (1 - t), (i / sides) * TAU, height * t), on(radius * (1 - t), ((i + 1) / sides) * TAU, height * t), side)); uv.push(((side - 0.5) * wide * (1 - t)) / 4, (slope * t) / 4 + 0.06); };
    for (const s of [0, 0.5]) { const t0 = j / rows, t1 = (j + 1) / rows; at(s, t0); at(s + 0.5, t0); at(s + 0.5, t1); at(s, t0); at(s + 0.5, t1); at(s, t1); }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(p, 3)); g.setAttribute("uv", new Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  return g;
}
/** Shingles on an eight-sided roof that sweeps up from a level eave to a point, with its corners turned up. */
function sweptRoof(radius: number, height: number, sides: number, y: number, near: boolean) {
  const g = near ? coneRoof(radius, height, sides, "shingle").roof : plainRoof(radius, height, sides), p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    // off = 0 in the middle of a face and 1 on its corners; q = 0 at the point and 1 at the eave
    const x = p.getX(i), z = p.getZ(i), wedge = TAU / sides, off = Math.abs(((Math.atan2(x, z) / wedge) % 1 + 1) % 1 - 0.5) * 2;
    const q = Math.min(1.02, Math.hypot(x, z) * Math.cos((off * wedge) / 2) / (radius * Math.cos(wedge / 2))), lip = p.getY(i) - height * (1 - q);
    p.setY(i, y + swept(q, height, off) + Math.min(0.1, Math.max(-0.1, lip)));
  }
  g.deleteAttribute("aWear");
  g.rotateY(Math.PI / sides);
  g.computeVertexNormals();
  return g;
}
const swept = (q: number, height: number, off = 0) => height * Math.pow(Math.max(0, 1 - q), 1.5) + 0.32 * Math.max(0, (q - 0.72) / 0.28) ** 2 * off ** 3;
/** corner of a regular footprint whose flat side looks to +z */
const corner = (radius: number, sides: number, i: number, y: number) => on(radius, ((i + 0.5) / sides) * TAU, y);

function soffit(k: Kit, radius: number, height: number, sides: number, y: number, inner: number, near: boolean) {
  // boards under the shingles, following the same sweep a hand below them
  const each = near ? 6 : 2;
  k.sheet("wood", sides * each, near ? 9 : 5, (u, v) => {
    const q = inner + (0.985 - inner) * v, f = (Math.round(u * sides * each) % each) / each, off = Math.abs(f - 0.5) * 2;
    return on((radius * q * Math.cos(Math.PI / sides)) / Math.cos((off * Math.PI) / sides), ((u * sides + 0.5) / sides) * TAU, y + swept(q, height, off) - 0.17);
  }, { tint: "#a99878", metres: [6, 2], k: (_, v) => 0.45 + 0.5 * v });
  for (let i = 0; i < sides * (near ? 3 : 1); i++) {
    const a = ((i / (near ? 3 : 1) + 0.5) / sides) * TAU, main = !near || i % 3 === 0, r = main ? radius : radius * Math.cos(Math.PI / sides) / Math.cos(Math.PI / sides - ((i % 3) / 3) * TAU / sides);
    k.bar("wood", on(r * 0.52, a, y + swept(0.52, height) - 0.3), on(r * 1.0, a, y - 0.16 + (main ? 0.3 : 0.02)), main ? 0.17 : 0.09, main ? 0.2 : 0.12, { tint: CARVED, seg: 3 });
  }
  // fascia along the eave
  for (let i = 0; i < sides; i++) {
    const a = corner(radius * 0.985, sides, i, y - 0.03 + 0.27), b = corner(radius * 0.985, sides, i + 1, y - 0.03 + 0.27), mid = mix(a, b, 0.5); mid[1] = y - 0.05;
    tube(k, "gold", [a, [a[0] * 0.75 + b[0] * 0.25, y + 0.0, a[2] * 0.75 + b[2] * 0.25], mid, [a[0] * 0.25 + b[0] * 0.75, y + 0.0, a[2] * 0.25 + b[2] * 0.75], b], () => 0.045, 5, near ? 10 : 4, GILT);
  }
}
/** turned column with a leafy capital, and pointed arches to its neighbours */
function colonnade(k: Kit, radius: number, sides: number, y0: number, y1: number, near: boolean, open: (i: number) => boolean) {
  const h = y1 - y0, r = near ? 1 : 1.1;
  for (let i = 0; i < sides; i++) {
    const c = corner(radius, sides, i, y0), next = corner(radius, sides, i + 1, y0);
    k.lathe("wood", c, [0, 1, 0], near
      ? [[0.24, 0], [0.24, 0.14], [0.17, 0.2], [0.2, 0.27], [0.135, 0.36], [0.15, h * 0.4], [0.12, h * 0.74], [0.175, h * 0.755], [0.175, h * 0.785], [0.12, h * 0.8], [0.13, h * 0.86], [0.25, h * 0.985], [0.27, h]]
      : [[0.2, 0], [0.14, 0.3], [0.13, h * 0.85], [0.26, h]], near ? 10 : 6, { tint: PALE, rough: 0.6 });
    if (near) for (let l = 0; l < 6; l++) {
      const a = (l / 6) * TAU, o = (d: number, y: number): V3 => [c[0] + Math.sin(a) * d, y0 + y, c[2] + Math.cos(a) * d];
      tube(k, "gold", [o(0.13, h * 0.8), o(0.17, h * 0.88), o(0.3, h * 0.95), o(0.33, h * 0.9)], (t) => 0.026 * (1 - t * 0.6), 4, 5, GILT);
    }
    const at = (t: number, y: number, inward = 0): V3 => { const p = mix(c, next, t); return [p[0] * (1 - inward), y0 + y, p[2] * (1 - inward)]; };
    k.bar("wood", at(0, h + 0.09), at(1, h + 0.09), 0.2, 0.2, { tint: CARVED });
    for (const s of [0, 1]) {
      const q = (t: number, y: number) => at(s ? 1 - t : t, y);
      tube(k, "wood", [q(0.03, h * 0.7), q(0.09, h * 0.84), q(0.24, h * 0.95), q(0.5, h * 1.02)], () => 0.062 * r, near ? 6 : 4, near ? 8 : 3, PALE);
      if (near) tube(k, "wood", [q(0.08, h * 0.83), q(0.2, h * 0.86), q(0.27, h * 0.93), q(0.21, h * 0.955), q(0.17, h * 0.92)], (t) => 0.034 * (1 - t * 0.5), 5, 8, CARVED);
    }
    if (open(i)) continue;
    // balustrade
    k.bar("wood", at(0.04, 0.86), at(0.96, 0.86), 0.13, 0.08, { tint: PALE }); k.bar("wood", at(0.04, 0.14), at(0.96, 0.14), 0.1, 0.08, { tint: CARVED });
    if (near) for (let b = 1; b < 9; b += 1) {
      const t = 0.04 + (b / 9) * 0.92, w = 0.04;
      tube(k, "wood", [at(t - w, 0.16), at(t + w, 0.5), at(t - w, 0.84)], () => 0.02, 4, 4, PALE); tube(k, "wood", [at(t + w, 0.16), at(t - w, 0.5), at(t + w, 0.84)], () => 0.02, 4, 4, PALE);
    }
  }
}
/** stepped stone base, paved, with two steps at the front */
function plinth(k: Kit, radius: number, sides: number, height: number, near: boolean) {
  const tiers = 2, each = height / tiers;
  for (let tier = 0; tier < tiers; tier++) {
    const r = radius - tier * 0.28, y = tier * each;
    for (let i = 0; i < sides; i++) {
      const a = corner(r - 0.22, sides, i, y + each / 2 - 0.02), b = corner(r - 0.22, sides, i + 1, y + each / 2 - 0.02), blocks = near ? 4 : 1;
      for (let j = 0; j < blocks; j++) k.bar("stone", mix(a, b, (j - (j ? 0 : 0.03)) / blocks), mix(a, b, (j + 0.985) / blocks), 0.46 + k.jit(0.02), each + 0.04, { tint: tier ? STONE : STONE_DARK, bevel: 0.03 });
    }
    k.sheet("stone", sides, 1, (u, v) => on((r - 0.1) * v, ((u * sides + 0.5) / sides) * TAU, y + each - 0.012), { tint: STONE, flip: true });
  }
  for (let s = 0; s < 2; s++) k.box("stone", 2.3 - s * 0.3, height * 0.33 * (2 - s), 0.42, 0, 0, radius * Math.cos(Math.PI / sides) + 0.42 - s * 0.36, { tint: STONE, bevel: 0.03 });
}
/** pointed window or door opening filled with light, on the flat side `i` of a hall */
function lancet(k: Kit, side: (x: number, y: number, out: number) => V3, w: number, y0: number, y1: number, near: boolean, light: boolean) {
  const top = (u: number) => { const e = Math.abs(u * 2 - 1); return y1 - (y1 - y0) * 0.34 * Math.pow(e, 1.7); };
  if (light) k.sheet("glow", near ? 8 : 4, near ? 5 : 1, (u, v) => side((u - 0.5) * w, y0 + (top(u) - y0) * v, 0.03), { tint: "#ffb566", vary: 0, k: (u, v) => (0.42 + 0.75 * Math.exp(-(((u - 0.5) * 2.2) ** 2) - ((v - 0.36) * 2.1) ** 2)) * 0.9 });
  const arch = (d: number) => [0, 1].map((s) => [side((s - 0.5) * (w + d), y0, 0.05), side((s - 0.5) * (w + d), top(0), 0.05), side((s - 0.5) * (w + d) * 0.72, y0 + (top(0.14) - y0) * 1.02, 0.05), side(0, y1 + d * 0.6, 0.05)] as V3[]);
  for (const path of arch(0.08)) tube(k, "wood", path, () => 0.075, near ? 6 : 4, near ? 10 : 4, PALE);
  if (!near) return;
  for (const path of arch(0.3)) tube(k, "gold", path, () => 0.022, 4, 10, GILT);
  k.bar("wood", side(-w / 2 - 0.16, y0 - 0.05, 0.1), side(w / 2 + 0.16, y0 - 0.05, 0.1), 0.26, 0.11, { tint: CARVED });
  if (!light) return;
  // tracery: a slim mullion that forks into two small arches
  k.bar("wood", side(0, y0, 0.06), side(0, y1 - 0.04, 0.06), 0.045, 0.05, { tint: PALE });
  for (const s of [-1, 1]) {
    tube(k, "wood", [side(0, y0 + (y1 - y0) * 0.5, 0.06), side(s * w * 0.13, y0 + (y1 - y0) * 0.68, 0.06), side(s * w * 0.3, y0 + (y1 - y0) * 0.74, 0.06), side(s * w * 0.47, y0 + (y1 - y0) * 0.56, 0.06)], () => 0.021, 4, 7, PALE);
    for (const y of [0.2, 0.4]) k.bar("wood", side(0, y0 + (y1 - y0) * y, 0.055), side(s * w * 0.5, y0 + (y1 - y0) * y, 0.055), 0.022, 0.024, { tint: PALE });
  }
}
/** hanging lamp with warm glass */
function lamp(k: Kit, x: number, y: number, z: number, s: number, tint: string) {
  k.lathe("gold", [x, y, z], [0, 1, 0], [[0.02, 0.62 * s], [0.03, 0.4 * s], [0.2 * s, 0.24 * s], [0.17 * s, 0.2 * s]], 6, { tint: GILT });
  k.lathe("glow", [x, y, z], [0, 1, 0], [[0.02, -0.24 * s], [0.13 * s, -0.12 * s], [0.155 * s, 0.05 * s], [0.12 * s, 0.21 * s]], 6, { tint });
  k.lathe("gold", [x, y, z], [0, 1, 0], [[0.01, -0.42 * s], [0.04 * s, -0.3 * s], [0.12 * s, -0.17 * s], [0.13 * s, -0.12 * s]], 6, { tint: GILT });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU, o = (r: number, h: number): V3 => [x + Math.sin(a) * r * s, y + h * s, z + Math.cos(a) * r * s]; k.bar("gold", o(0.14, -0.13), o(0.17, 0.22), 0.018 * s, 0.018 * s, { tint: GILT }); }
}

function elvenLodge(near: boolean): Model {
  const k = kit(11), sides = 8, floor = 0.7, hall = 3.45, eave = 4.4, wall = 4.35;
  plinth(k, 5.1, sides, floor, near);
  colonnade(k, 4.62, sides, floor, eave - 0.35, near, (i) => i === 7);
  for (let i = 0; i < sides; i++) {
    const turn = ((i + 1) / sides) * TAU, flat = hall * Math.cos(Math.PI / sides), half = hall * Math.sin(Math.PI / sides);
    const side = (x: number, y: number, out: number): V3 => [Math.sin(turn) * (flat + out) + Math.cos(turn) * x, y, Math.cos(turn) * (flat + out) - Math.sin(turn) * x];
    const door = i === 7, tall = i % 2 === 1;
    // stone foot, pale boards above it
    k.bar("stone", side(-half, floor + 0.4, -0.08), side(half, floor + 0.4, -0.08), 0.34, 0.82, { tint: STONE, bevel: 0.03 });
    const boards = k.split(half * 2, near ? 9 : 1, 0.008);
    for (const b of boards) k.bar("wood", side(b.c, floor + 0.75, -0.1), side(b.c, wall + 0.9, -0.1), b.w, 0.16, { tint: "#d9cbb0", up: [Math.sin(turn), 0, Math.cos(turn)], bevel: 0.012 });
    const post = side(half, 0, 0);
    k.lathe("wood", [post[0], floor, post[2]], [0, 1, 0], [[0.2, 0], [0.2, 0.86], [0.14, 0.95], [0.14, wall - 1.25], [0.19, wall - 1.15], [0.19, wall - floor]], near ? 8 : 5, { tint: PALE });
    k.bar("wood", side(-half, floor + 0.86, 0.03), side(half, floor + 0.86, 0.03), 0.16, 0.12, { tint: CARVED });
    k.bar("wood", side(-half, wall, 0.03), side(half, wall, 0.03), 0.18, 0.3, { tint: PALE });
    if (door) {
      for (const s of [-1, 1]) {
        for (let b = 0; b < (near ? 4 : 1); b++) { const w = near ? 0.17 : 0.68, x = s * (near ? 0.1 + b * 0.175 : 0.35); k.bar("wood", side(x, floor + 0.02, 0.02), side(x, floor + 2.55 - Math.abs(x) ** 1.7 * 0.7, 0.02), w, 0.09, { tint: "#8f7a58", up: [Math.sin(turn), 0, Math.cos(turn)] }); }
        if (near) {
          for (const y of [0.55, 1.25, 1.95]) tube(k, "gold", [side(s * 0.72, floor + y, 0.09), side(s * 0.4, floor + y + 0.03, 0.09), side(s * 0.2, floor + y + 0.14, 0.09), side(s * 0.26, floor + y + 0.22, 0.09)], (t) => 0.024 * (1 - t * 0.6), 4, 8, GILT);
          k.lathe("gold", side(s * 0.07, floor + 1.15, 0.08), [Math.sin(turn), 0, Math.cos(turn)], [[0.035, 0], [0.02, 0.05], [0.045, 0.09], [0.01, 0.12]], 8, { tint: GILT });
        }
      }
      lancet(k, (x, y, out) => side(x, y, out + 0.06), 1.45, floor + 0.05, floor + 2.75, near, false);
    } else lancet(k, side, tall ? 1.25 : 0.8, floor + (tall ? 1.1 : 1.5), wall - (tall ? 0.35 : 0.6), near, true);
  }
  soffit(k, 6, 3.7, sides, eave, 0.3, near);
  // the lantern room between the two roofs
  for (let i = 0; i < sides; i++) {
    const turn = ((i + 1) / sides) * TAU, r = 1.95, flat = r * Math.cos(Math.PI / sides), half = r * Math.sin(Math.PI / sides);
    const side = (x: number, y: number, out: number): V3 => [Math.sin(turn) * (flat + out) + Math.cos(turn) * x, y, Math.cos(turn) * (flat + out) - Math.sin(turn) * x];
    k.bar("wood", side(0, 5.4, -0.1), side(0, 7.6, -0.1), half * 2.1, 0.16, { tint: "#d9cbb0", up: [Math.sin(turn), 0, Math.cos(turn)] });
    const p = side(half, 0, 0); k.lathe("wood", [p[0], 5.4, p[2]], [0, 1, 0], [[0.1, 0], [0.1, 2.2]], 6, { tint: PALE });
    lancet(k, side, 0.62, 6.45, 7.4, false, true);
  }
  soffit(k, 3.05, 2.7, sides, 7.5, 0.3, near);
  k.lathe("gold", [0, 9.95, 0], [0, 1, 0], [[0.16, 0], [0.09, 0.2], [0.2, 0.34], [0.07, 0.5], [0.12, 0.62], [0.045, 0.75], [0.005, 1.35]], 8, { tint: GILT });
  if (near) for (const x of [-1.05, 1.05]) lamp(k, x, 3.05, 4.3, 0.9, "#ffc27a");
  const model: Model = k.finish(0);
  return join(model, "roof", sweptRoof(6, 3.7, sides, eave, near), sweptRoof(3.05, 2.7, sides, 7.5, near));
}

function elvenPavilion(near: boolean): Model {
  const k = kit(23), sides = 6, floor = 0.48;
  plinth(k, 3.3, sides, floor, near);
  colonnade(k, 2.72, sides, floor, 3.7, near, (i) => i === 5 || i === 2);
  soffit(k, 3.75, 2.9, sides, 3.95, 0.02, near);
  k.lathe("gold", [0, 6.7, 0], [0, 1, 0], [[0.12, 0], [0.06, 0.18], [0.14, 0.28], [0.04, 0.42], [0.005, 0.95]], 8, { tint: GILT });
  k.bar("gold", [0, 3.6, 0], [0, 6, 0], 0.03, 0.03, { tint: GILT });
  lamp(k, 0, 3, 0, 1.7, "#bff0e0");
  // a carved bench on either side
  if (near) for (const s of [-1, 1]) {
    k.box("wood", 0.42, 0.07, 1.7, s * 1.95, floor + 0.42, 0, { tint: PALE });
    for (const z of [-0.65, 0.65]) k.box("wood", 0.34, 0.42, 0.09, s * 1.95, floor, z, { tint: CARVED });
  }
  return join(k.finish(0) as Model, "roof", sweptRoof(3.75, 2.9, sides, 3.95, near));
}

// ---------------------------------------------------------------- goblins
const POLE = ["#8a7355", "#75614a", "#97805f"], HIDES = ["#8c7350", "#6e5a3e", "#7c6a4c", "#5b4c38", "#94805d", "#6a6446"];
/** one shaggy ring of thatch from radius r0 at y0 up to r1 at y1 */
function thatch(k: Kit, r0: number, y0: number, r1: number, y1: number, near: boolean, middle: V3 = [0, 0, 0]) {
  const nu = near ? 44 : 14, seed = Math.floor(k.rnd() * 1000), tone = ["#c2ab74", "#a8925f", "#b8a06c"][seed % 3]!;
  k.sheet("straw", nu, 3, (u, v) => {
    const i = Math.round(u * nu) % nu, a = u * TAU, ragged = (1 - v) ** 3 * (0.05 + 0.3 * rnd(seed + i)), t = v - ragged * 0.5, sag = 0.1 * Math.sin(v * Math.PI);
    const r = r0 + (r1 - r0) * t + 0.05 * Math.sin(a * 3 + seed) + (near ? 0.03 * (rnd(seed + i * 3) - 0.5) : 0);
    return [middle[0] + Math.sin(a) * r, y0 + (y1 - y0) * t - sag - ragged * 0.18, middle[2] + Math.cos(a) * r];
  }, { tint: tone, metres: [r0 * 3, 1], vary: 0.14, k: (u, v) => (0.55 + 0.45 * v) * (0.72 + 0.5 * rnd(seed + Math.round(u * nu) * 5)) });
  if (near) for (let i = 0; i < 46; i++) {
    const a = k.rnd() * TAU, v = k.rnd() * 0.45, o = (t: number, out: number): V3 => [middle[0] + Math.sin(a + k.jit(0.03)) * (r0 + (r1 - r0) * t + out), y0 + (y1 - y0) * t + out * 0.3, middle[2] + Math.cos(a) * (r0 + (r1 - r0) * t + out)];
    k.bar("straw", o(v + 0.24, 0.05), o(v - 0.22 - k.rnd() * 0.12, 0.09), 0.03, 0.012, { tint: tone, vary: 0.3 });
  }
}
/** a hide stretched between two poles, pulled in along its edges */
function hide(k: Kit, a: V3, b: V3, y0: number, y1: number, bulge: number, tint: string, near: boolean) {
  const seed = k.rnd() * 100, n = near ? 7 : 2;
  k.sheet("fabric", n, n, (u, v) => {
    const edge = 0.09 * Math.sin(u * Math.PI) * (v < 0.5 ? 1 : -1) * Math.abs(v - 0.5) * 2, tug = 0.07 * Math.sin(v * Math.PI) * (u < 0.5 ? 1 : -1) * Math.abs(u - 0.5) * 2;
    const p = mix(a, b, u + tug), out = 1 + bulge * Math.sin(u * Math.PI) * Math.sin(v * Math.PI) / 3 + 0.008 * Math.sin(u * 13 + v * 9 + seed);
    return [p[0] * out, y0 + (y1 - y0) * v + edge, p[2] * out];
  }, { tint, rough: 0.86, metres: [0.5, 0.5], vary: 0.2, k: (u, v) => 0.62 + 0.4 * Math.sin(Math.PI * Math.min(1, v * 0.9 + 0.12)) * (0.8 + 0.2 * Math.sin(u * Math.PI)) });
}
const BONE = "#d9cdb0";
function bone(k: Kit, a: V3, b: V3, r: number) {
  k.lathe("fabric", a, [b[0] - a[0], b[1] - a[1], b[2] - a[2]], [[0.01, 0], [r * 1.9, r], [r * 1.5, r * 2.4], [r, r * 5], [r * 0.9, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) - r * 4], [r * 1.7, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) - r], [0.01, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])]], 6, { tint: BONE, rough: 0.6 });
}
function goblinHut(near: boolean): Model {
  const k = kit(37), posts = 11, R = 2.85, wall = 2.05, foot = (i: number, y: number, r = R) => on(r, ((i + 0.5) / posts) * TAU, y);
  for (let i = 0; i < posts; i++) {
    crooked(k, "wood", foot(i, -0.15), foot(i, wall + 0.25, R - 0.12), 0.115, POLE[i % 3]!, 0.09, near);
    if (i === posts - 1) continue; // the way in
    hide(k, foot(i, 0, R - 0.03), foot(i + 1, 0, R - 0.03), 0.02, wall + 0.12, 0.16, HIDES[(i * 5) % 6]!, near);
    if (near && i % 2 === 0) {
      // a patch sewn on with sinew
      const t0 = 0.2 + k.rnd() * 0.2, t1 = t0 + 0.42, y = 0.5 + k.rnd() * 0.5, a = mix(foot(i, 0, R + 0.09), foot(i + 1, 0, R + 0.09), t0), b = mix(foot(i, 0, R + 0.09), foot(i + 1, 0, R + 0.09), t1);
      hide(k, a, b, y, y + 0.62, 0.05, HIDES[(i * 3 + 1) % 6]!, true);
      for (let s = 0; s < 6; s++) { const p = mix(a, b, 0.1 + s * 0.16), yy = y + (s % 2 ? 0.6 : 0.02); k.bar("fabric", [p[0] * 1.015, yy - 0.07, p[2] * 1.015], [p[0] * 1.015, yy + 0.07, p[2] * 1.015], 0.018, 0.014, { tint: "#d2c29a" }); }
    }
    if (near) k.bar("wood", foot(i, wall - 0.05, R + 0.08), foot(i + 1, wall - 0.1 + k.jit(0.08), R + 0.08), 0.09, 0.09, { tint: POLE[(i + 1) % 3]!, seg: 2 });
  }
  // doorway: leaning posts, a lintel with a skull, a curtain half drawn
  const L = foot(posts - 1, 0, R + 0.3), Rr = foot(posts, 0, R + 0.3);
  crooked(k, "wood", [L[0] - 0.15, -0.15, L[2] + 0.35], [L[0] + 0.12, 2.35, L[2]], 0.13, POLE[0]!, 0.06, near); crooked(k, "wood", [Rr[0] + 0.15, -0.15, Rr[2] + 0.35], [Rr[0] - 0.1, 2.4, Rr[2]], 0.13, POLE[1]!, 0.06, near);
  crooked(k, "wood", [L[0] - 0.4, 2.2, L[2] + 0.12], [Rr[0] + 0.45, 2.3, Rr[2] + 0.12], 0.11, POLE[2]!, 0.05, near);
  k.sheet("fabric", 2, 2, (u, v) => [-0.8 + u * 1.6, v * 2.1, R - 0.5], { tint: "#17130e", rough: 1 });
  k.sheet("fabric", near ? 12 : 3, near ? 5 : 1, (u, v) => [-0.78 + u * 0.85 * (0.62 + 0.38 * v), 0.12 + v * 2.05 + 0.05 * Math.sin(u * 9) * (1 - v), R - 0.02 + 0.06 * Math.sin(u * 21) * (1.2 - v * 0.7)], { tint: "#7a4a33", rough: 0.9, metres: [0.9, 2], k: (u) => 0.75 + 0.3 * Math.sin(u * 21) });
  // roof: poles meet and cross at the top, thatch hangs on them in layers
  for (let i = 0; i < 9; i++) { const a = ((i + 0.3) / 9) * TAU; crooked(k, "wood", on(3.75, a, 1.62 + k.jit(0.1)), on(-0.42 - k.rnd() * 0.25, a + k.jit(0.3), 4.75 + k.rnd() * 0.5), 0.09, POLE[i % 3]!, 0.1, near); }
  const ring: [number, number][] = [[3.72, 1.78], [2.95, 2.45], [2.12, 3.1], [1.22, 3.8], [0.3, 4.42]];
  for (let i = 0; i < 4; i++) thatch(k, ring[i]![0], ring[i]![1], ring[i + 1]![0] - 0.05, ring[i + 1]![1] + 0.12, near);
  k.lathe("fabric", [0, 4.28, 0], [0.08, 1, 0], [[0.33, 0], [0.38, 0.05], [0.36, 0.1], [0.39, 0.15], [0.35, 0.2], [0.37, 0.25], [0.3, 0.3]], near ? 10 : 6, { tint: "#a08a5e", rough: 0.95 });
  // hides thrown over leaks and roped down
  for (const [a0, w, c] of [[0.9, 0.62, 1], [3.6, 0.8, 3], [5.1, 0.5, 4]] as const) k.sheet("fabric", near ? 8 : 3, near ? 6 : 2, (u, v) => {
    const a = a0 + (u - 0.5) * w + 0.05 * Math.sin(v * 9 + a0), r = 3.35 - v * 1.9 + 0.09 * Math.sin(u * 10 + a0) * (1 - v), y = 2.23 + v * 1.62 + 0.03 * Math.sin(u * 17);
    return on(r, a, y);
  }, { tint: HIDES[c]!, rough: 0.85, metres: [1.6, 2] });
  if (near) {
    skull(k, 0, 2.42, L[2] + 0.3, 0.42);
    for (const [x, a] of [[-0.5, 0.3], [0.55, -0.25], [0.3, 0.1]] as const) bone(k, [x, 2.12, L[2] + 0.22], [x + a * 0.5, 1.6 + k.jit(0.1), L[2] + 0.24], 0.022);
    tube(k, "fabric", [on(3.5, 0.7, 2.05), on(1.9, 0.75, 3.38), on(0.35, 0.8, 4.4)], () => 0.022, 4, 8, "#a08a5e", 0.95); tube(k, "fabric", [on(3.6, 1.35, 2), on(1.95, 1.25, 3.36), on(0.35, 1.1, 4.4)], () => 0.022, 4, 8, "#a08a5e", 0.95);
    for (let i = 0; i < 5; i++) { const a = 2 + i * 0.32; bone(k, on(3.55, a, 1.72), on(3.7, a + 0.03, 1.28 - k.rnd() * 0.15), 0.02); }
    // firewood and a cracked pot by the wall
    for (let i = 0; i < 9; i++) { const a = 1.55 + (i % 3) * 0.09, y = 0.1 + Math.floor(i / 3) * 0.17; k.lathe("wood", on(3.2, a, y), [Math.cos(a) * 1, 0.02, -Math.sin(a)], [[0.01, 0], [0.085, 0.005], [0.08, 0.75], [0.01, 0.755]], 6, { tint: POLE[i % 3]! }); }
  }
  bone(k, [0.12, 4.5, 0.05], [0.34, 5.3, 0.16], 0.035); bone(k, [-0.12, 4.5, 0], [-0.4, 5.15, -0.1], 0.03);
  return k.finish(0) as Model;
}

function goblinTower(near: boolean): Model {
  const k = kit(41), deck = 6.2, leg = (x: number, z: number, y: number): V3 => { const s = 1.72 - 0.42 * (y / deck); return [x * s, y, z * s]; }, corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
  corners.forEach(([x, z], i) => {
    const [nx, nz] = corners[(i + 1) % 4]!;
    crooked(k, "wood", leg(x, z, -0.2), leg(x, z, deck + 0.4), 0.17, POLE[i % 3]!, 0.07, near);
    for (const [lo, hi] of [[0.4, 3.1], [3.2, 5.9]] as const) {
      crooked(k, "wood", leg(x, z, lo), leg(nx, nz, hi), 0.075, POLE[(i + 1) % 3]!, 0.05, near); crooked(k, "wood", leg(nx, nz, lo), leg(x, z, hi), 0.075, POLE[(i + 2) % 3]!, 0.05, near);
      if (near) { const m = mix(leg(x, z, (lo + hi) / 2), leg(nx, nz, (lo + hi) / 2), 0.5); lashing(k, m, 0.11, 2); }
    }
    crooked(k, "wood", leg(x, z, 3.15), leg(nx, nz, 3.15), 0.09, POLE[i % 3]!, 0.04, near);
    crooked(k, "wood", [x * 1.95, deck - 0.12, z * 1.95], [nx * 1.95, deck - 0.12, nz * 1.95], 0.11, POLE[i % 3]!, 0.04, near);
    if (near) { lashing(k, leg(x, z, 3.15), 0.19); lashing(k, leg(x, z, deck - 0.12), 0.18); }
    // lookout: posts, rail and a wall of hides or wattle
    crooked(k, "wood", [x * 1.62, deck, z * 1.62], [x * 1.5, deck + 2.6, z * 1.5], 0.1, POLE[(i + 1) % 3]!, 0.05, near);
    if (i) {
      crooked(k, "wood", [x * 1.66, deck + 1.05, z * 1.66], [nx * 1.66, deck + 1.05 + k.jit(0.06), nz * 1.66], 0.065, POLE[i % 3]!, 0.05, near);
      if (i === 2) hide(k, [x * 1.68, 0, z * 1.68], [nx * 1.68, 0, nz * 1.68], deck + 0.1, deck + 1.05, 0.05, HIDES[1]!, near);
      else for (let b = 0; b < (near ? 7 : 3); b++) { const p = mix([x * 1.66, 0, z * 1.66], [nx * 1.66, 0, nz * 1.66], (b + 0.6) / (near ? 7 : 3)); crooked(k, "wood", [p[0], deck, p[2]], [p[0] + k.jit(0.05), deck + 1.05 + k.rnd() * 0.25, p[2]], 0.045, POLE[b % 3]!, 0.04, near); }
    }
  });
  for (const b of k.split(3.9, near ? 13 : 3, 0.03)) k.box("wood", b.w, 0.07, 3.85 + k.jit(0.18), b.c, deck + k.jit(0.012), k.jit(0.05), { tint: POLE[Math.floor(k.rnd() * 3)]! });
  // ladder up the front
  for (const x of [-0.34, 0.34]) crooked(k, "wood", [x, -0.1, 2.75], [x, deck + 0.75, 1.78], 0.055, POLE[0]!, 0.03, near);
  for (let i = 0; i < (near ? 17 : 6); i++) { const t = (i + 0.7) / (near ? 18.5 : 7), y = t * (deck + 0.7), z = 2.75 - t * 0.97; crooked(k, "wood", [-0.44, y + k.jit(0.03), z + 0.04], [0.44, y + k.jit(0.03), z + 0.04], 0.034, POLE[i % 3]!, 0.02, false); }
  thatch(k, 2.75, deck + 2.15, 1.6, deck + 2.85, near); thatch(k, 1.8, deck + 2.68, 0.72, deck + 3.4, near); thatch(k, 0.9, deck + 3.2, 0.06, deck + 3.95, near);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; crooked(k, "wood", on(2.7, a, deck + 2.1), on(-0.2, a, deck + 3.98), 0.055, POLE[i % 3]!, 0.05, near); }
  if (near) { skull(k, 0, deck + 1.15, 1.8, 0.4); bone(k, [1.4, deck + 1.2, 1.7], [1.5, deck + 0.5, 1.8], 0.025); }
  // fire basket hung out over the ladder side
  crooked(k, "wood", [0.95, deck + 2.3, 1.3], [0.95, deck + 2.2, 2.25], 0.05, POLE[2]!, 0.03, near);
  k.bar("metal", [0.95, deck + 1.55, 2.15], [0.95, deck + 2.2, 2.15], 0.025, 0.025, { tint: "#5b5148" });
  k.lathe("metal", [0.95, deck + 1.1, 2.15], [0, 1, 0], [[0.05, 0], [0.18, 0.04], [0.26, 0.28], [0.24, 0.28], [0.15, 0.08], [0.02, 0.07]], 8, { tint: "#5b5148" });
  k.lathe("glow", [0.95, deck + 1.12, 2.15], [0, 1, 0], [[0.2, 0.16], [0.14, 0.24], [0.01, 0.27]], 7, { tint: "#ff7a26" });
  return join(k.finish(0) as Model, "flame", flames([0.95, deck + 1.25, 2.15, 0.55, 0.85]));
}

// ---------------------------------------------------------------- fires
function stones(count: number, radius: number, size: number, seed: number, near: boolean, tint: string) {
  const c = rock(tint), base = [1, 2, 3].map((s) => boulderGeometry(s + seed, near ? 1 : 0));
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * TAU + rnd(i + seed) * 0.12, s = size * (0.8 + rnd(i * 3 + seed) * 0.5), g = base[i % 3]!.clone(), own = g.getAttribute("color"), soot = 0.62 + rnd(i + 5) * 0.4;
    for (let v = 0; v < own.count; v++) own.setXYZ(v, own.getX(v) * c.r * soot, own.getY(v) * c.g * soot, own.getZ(v) * c.b * soot);
    return dress(g, undefined, 0, place(Math.sin(a) * radius, s * 0.42, Math.cos(a) * radius, rnd(i + 9) * 6, s, s * 0.8, s));
  });
}
function pyre(k: Kit, logs: number, length: number, radius: number, spread: number, near: boolean) {
  for (let i = 0; i < logs; i++) {
    const a = (i / logs) * TAU + k.jit(0.2), foot = on(spread, a, 0.08), top = on(-spread * 0.22, a + k.jit(0.3), length * 0.62);
    tube(k, "dark", [foot, mix(foot, top, 0.5), top], (t) => radius * (1 - 0.25 * t), near ? 7 : 4, near ? 5 : 1, "#4a3d34", undefined, (t) => 1 - 0.78 * Math.min(1, t * 1.7));
  }
}
function coals(k: Kit, radius: number, y: number, near: boolean) {
  k.sheet("glow", near ? 16 : 8, near ? 5 : 2, (u, v) => { const a = u * TAU, r = radius * v; return [Math.sin(a) * r, y * (1 - v * v * 0.8) + 0.05 * rnd(Math.round(u * 16) % 16 + Math.round(v * 5) * 31), Math.cos(a) * r]; },
    { tint: "#d9400c", vary: 0, flip: true, k: (u, v) => (v > 0.99 ? 0.04 : 0.12 + 0.95 * rnd(Math.round(u * 16) % 16 * 7 + Math.round(v * 5) * 13) ** 3) * (1.1 - v * 0.6) });
}
function goblinCampfire(near: boolean): Model {
  const k = kit(5);
  pyre(k, 7, 0.95, 0.075, 0.5, near); coals(k, 0.72, 0.16, near);
  if (near) {
    // a haunch on the spit
    for (const s of [-1, 1]) crooked(k, "wood", [s * 1.02, -0.1, 0], [s * 0.95, 1.12, 0], 0.045, POLE[0]!, 0.03);
    k.bar("wood", [-1.2, 1.08, 0], [1.2, 1.1, 0], 0.045, 0.045, { tint: POLE[1]! });
    k.lathe("fabric", [-0.36, 1.09, 0], [1, 0, 0], [[0.01, 0], [0.13, 0.05], [0.2, 0.26], [0.17, 0.5], [0.07, 0.68], [0.04, 0.78]], 9, { tint: "#6b3a20", rough: 0.45 });
  }
  return join(join(k.finish(0) as Model, "stone", ...stones(11, 0.86, 0.27, 4, near, "#a5a196")), "flame", flames([0, 0.1, 0, 1.25, 1.75]));
}
function orcFirepit(near: boolean): Model {
  const k = kit(6), blocks = 14;
  for (let row = 0; row < 2; row++) for (let i = 0; i < blocks; i++) {
    const a = ((i + row * 0.5) / blocks) * TAU, r = 2.12 - row * 0.05, w = (TAU * r) / blocks / 2 - 0.02;
    k.bar("stone", [Math.sin(a) * r - Math.cos(a) * w, row * 0.42 + 0.18 + k.jit(0.03), Math.cos(a) * r + Math.sin(a) * w], [Math.sin(a) * r + Math.cos(a) * w, row * 0.42 + 0.18 + k.jit(0.03), Math.cos(a) * r - Math.sin(a) * w], 0.55 + k.jit(0.06), 0.42, { tint: rgb(rock("#5a5355")), bevel: 0.05, ...cold });
  }
  pyre(k, 9, 2.5, 0.16, 1.25, near); coals(k, 1.8, 0.42, near);
  for (let i = 0; i < 4; i++) { const a = (i + 0.5) * Math.PI / 2; tusk(k, "fabric", [on(2.45, a, -0.2), on(2.75, a, 0.9), on(2.5, a, 1.9), on(1.95, a, 2.5)], 0.17, near); if (near) k.lathe("metal", on(2.66, a, 0.55), [Math.sin(a) * 0.25, 1, Math.cos(a) * 0.25], [[0.17, 0], [0.19, 0.03], [0.19, 0.16], [0.17, 0.19]], 9, { tint: "#6a6058" }); }
  return join(k.finish(0) as Model, "flame", flames([0, 0.35, 0, 2.9, 4], [0.45, 0.3, 0.35, 1.5, 2.3], [-0.5, 0.3, -0.2, 1.6, 2.5]));
}

// ---------------------------------------------------------------- orcs
const BASALT = rgb(rock("#5b5354")), LOG = "#b39a86", CUT = "#a98458", IRON = "#7d746c";
/** A log with its bark on, standing at (x, z) and cut to a point if `tip` is more than nothing. */
function log(k: Kit, a: V3, b: V3, radius: number, tip: number, near: boolean) {
  const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), length = d.length(), sides = near ? 9 : 5;
  k.lathe("dark", a, [d.x, d.y, d.z], near ? [[radius * 1.04, 0], [radius, length * 0.35], [radius * 1.03, length * 0.36], [radius * 0.95, length]] : [[radius, 0], [radius * 0.95, length]], sides, { tint: LOG, vary: 0.22 });
  const cap = tip || radius * 0.05;
  k.lathe("wood", b, [d.x, d.y, d.z], [[radius * 0.955, 0], [radius * (tip ? 0.5 : 0.9), cap * 0.5], [0.012, cap]], tip ? (near ? 6 : 4) : sides, { tint: CUT, vary: 0.25 });
}
function orcLonghouse(near: boolean): Model {
  const k = kit(61), W = 3.75, D = 4.35, base = 1.05, wall = 3.1, top = 7.2, eave = 4.55;
  const curve = (t: number): [number, number] => [eave * (1 - t) ** 0.72 * (1 + 0.1 * Math.sin(t * Math.PI)), 2.65 + (top - 2.65) * t ** 0.92];
  // footing of rough basalt
  for (let row = 0; row < 2; row++) for (const [ax, az, bx, bz] of [[-W, D, W, D], [W, D, W, -D], [W, -D, -W, -D], [-W, -D, -W, D]] as const) {
    const n = near ? 7 : 2, front = az === D && bz === D;
    for (let i = 0; i < n; i++) {
      const p = (t: number): V3 => [ax + (bx - ax) * t, 0.24 + row * 0.5 + k.jit(0.02), az + (bz - az) * t], t0 = (i + (row && i ? 0.35 : 0)) / n, t1 = Math.min(1, (i + 1 + (row ? 0.35 : 0)) / n);
      if (front && near && Math.abs((t0 + t1) / 2 - 0.5) < 0.13) continue;
      k.bar("stone", p(t0 + 0.004), p(t1 - 0.004), 0.78 + k.jit(0.08) - row * 0.08, 0.53, { tint: BASALT, bevel: 0.06, ...cold });
    }
  }
  // walls of whole logs
  const gable = (x: number) => { for (let t = 0; t < 1; t += 0.02) { const [cx, cy] = curve(t); if (cx < Math.abs(x) + 0.1) return cy - 0.25; } return top - 0.3; };
  const gap = near ? 0.5 : 1.25, r = near ? 0.27 : 0.62;
  for (let z = -D + 0.25; z <= D - 0.2; z += gap) for (const s of [-1, 1]) log(k, [s * W, base - 0.1, z], [s * W, wall, z], r, 0, near);
  for (let x = -W; x <= W + 0.01; x += gap * W / (Math.round(W / gap) * gap)) for (const s of [-1, 1]) log(k, [x, s === 1 && Math.abs(x) < 1.3 ? 3 : base - 0.1, s * D], [x, gable(x), s * D], r, 0, near);
  // the door and the fire behind it
  const door = 2.75, front = D + 0.12;
  for (const s of [-1, 1]) {
    log(k, [s * 1.28, -0.1, front + 0.1], [s * 1.2, 3.25, front + 0.1], 0.26, 0, near);
    if (near) for (const y of [0.5, 2.7]) k.lathe("metal", [s * 1.25, y, front + 0.1], [0, 1, 0], [[0.27, 0], [0.3, 0.03], [0.3, 0.2], [0.27, 0.23]], 10, { tint: IRON });
    const boards = near ? 4 : 1;
    for (let b = 0; b < boards; b++) k.box("wood", 1 / boards - 0.015, door - k.rnd() * 0.1, 0.11, s * (0.075 + (b + 0.5) / boards), 0.05, front, { tint: "#7d6a58" });
    for (const y of [0.55, 1.45, 2.3]) k.box("metal", 1.0, 0.15, 0.05, s * 0.58, y, front + 0.075, { tint: IRON });
    if (near) for (const y of [0.55, 1.45, 2.3]) for (let n = 0; n < 4; n++) k.lathe("metal", [s * (0.2 + n * 0.25), y + 0.075, front + 0.1], [0, 0, 1], [[0.035, 0], [0.028, 0.025], [0.005, 0.035]], 6, { tint: "#a29a90" });
    tusk(k, "fabric", [[s * 2.15, -0.2, front + 0.75], [s * 2.5, 1.5, front + 1], [s * 2.05, 3.2, front + 0.95], [s * 1.05, 4.3, front + 0.75]], 0.36, near);
    for (const [y, a] of [[0.5, 2.28], [1.15, 2.42]] as const) k.lathe("metal", [s * a, y, front + 0.83 + y * 0.09], [s * 0.18, 1, 0.12], [[0.33, 0], [0.38, 0.03], [0.38, 0.17], [0.32, 0.2]], near ? 11 : 6, { tint: IRON });
    if (near) {
      // shields of the dead on the wall
      const c: V3 = [s * 2.75, 2.35, D + 0.3];
      k.lathe("wood", c, [0, 0.08, 1], [[0.62, 0], [0.6, 0.06], [0.3, 0.13], [0.01, 0.15]], 16, { tint: s > 0 ? "#6d3425" : "#5a4a3a" }); k.lathe("metal", c, [0, 0.08, 1], [[0.6, 0.02], [0.66, 0.04], [0.65, 0.09], [0.58, 0.085]], 16, { tint: IRON }); k.lathe("metal", c, [0, 0.08, 1], [[0.17, 0.12], [0.13, 0.2], [0.03, 0.27], [0.005, 0.36]], 9, { tint: IRON });
    }
  }
  k.sheet("glow", 2, 6, (u, v) => [(u - 0.5) * 2.2, v * door, front - 0.09], { tint: "#ff7a2a", vary: 0, k: (_, v) => 1 - v * 0.6 });
  log(k, [-1.75, 3.3, front + 0.12], [1.75, 3.35, front + 0.12], 0.25, 0, near);
  // roof: hides laid like shingles from the eave to the ridge, held down by ribs
  const zEnd = D + 0.75, bands = near ? 3 : 1, along = near ? 5 : 1;
  for (const s of [-1, 1]) {
    k.sheet("fabric", 1, 6, (u, v) => { const [x, y] = curve(v); return [s * (x - 0.12), y - 0.14, (u - 0.5) * 2 * (zEnd - 0.1)]; }, { tint: "#2b221b", rough: 1, metres: [6, 5] });
    for (let b = 0; b < bands; b++) for (let i = 0; i < along; i++) {
      const z0 = -zEnd + (2 * zEnd * i) / along - 0.12, z1 = -zEnd + (2 * zEnd * (i + 1)) / along + 0.16, t0 = b / bands - (b ? 0.04 : 0), t1 = (b + 1) / bands + 0.02, seed = k.rnd() * 50, lift = 0.02 + 0.025 * ((i + b) % 2) + b * 0.012;
      k.sheet("fabric", near ? 7 : 2, near ? 6 : 6, (u, v) => {
        const ragged = near ? (1 - v) ** 4 * 0.05 * Math.sin(u * 14 + seed) + (1 - v) ** 4 * 0.03 * Math.sin(u * 31) : 0, [x, y] = curve(Math.max(0, Math.min(1, t0 + (t1 - t0) * v - ragged))), sag = 0.05 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
        return [s * (x + lift - sag), y + lift - sag * 0.6, z0 + (z1 - z0) * u + 0.06 * Math.sin(v * 7 + seed) * (u - 0.5)];
      }, { tint: ["#7a4f37", "#60402f", "#8a6246", "#4f382b", "#6d4a38"][Math.floor(seed) % 5]!, rough: 0.85, metres: [2, 2], vary: 0.2, flip: s < 0, k: (u, v) => 0.7 + 0.3 * Math.min(1, v * 3) * (0.8 + 0.2 * Math.sin(u * Math.PI)) });
    }
    for (let i = 0; i < 6; i++) {
      const z = -zEnd + 0.25 + (i / 5) * (2 * zEnd - 0.5), end = i === 0 || i === 5, path = [-0.04, 0.25, 0.5, 0.75, 1].map((t): V3 => { const [x, y] = curve(Math.max(0, t)); return [s * (x + 0.1) + (t < 0 ? s * 0.15 : 0), y + 0.1 + (t < 0 ? -0.18 : 0), z]; });
      path.push([-s * (end ? 0.75 : 0.35), top + (end ? 1.15 : 0.55), z + (end ? Math.sign(z) * 0.25 : 0)]);
      tube(k, "wood", path, (t) => (end ? 0.15 : 0.1) * (1 - 0.45 * t), near ? 7 : 4, near ? 14 : 6, "#6e5744");
    }
  }
  log(k, [0, top + 0.08, -zEnd - 0.2], [0, top + 0.08, zEnd + 0.2], 0.17, 0, near);
  if (near) {
    skull(k, 0, 3.95, front + 0.42, 0.85);
    for (let i = 0; i < 5; i++) lashing(k, [0, top + 0.3, -zEnd + 0.25 + ((i + (i > 2 ? 1 : 0)) / 5) * (2 * zEnd - 0.5)], 0.2, 2);
  }
  return k.finish(0) as Model;
}
function orcPalisade(near: boolean): Model {
  const k = kit(71), width = 14, height = 6.5, count = near ? 19 : 13, gap = width / count;
  for (let i = 0; i < count; i++) {
    const x = (i + 0.5) * gap - width / 2, h = height * (0.8 + rnd(i * 7 + 3) * 0.17), r = gap * (0.47 + rnd(i + 3) * 0.05), z = (rnd(i + 11) - 0.5) * 0.16;
    log(k, [x, -0.3, z], [x + (rnd(i + 20) - 0.5) * 0.18, h - 1.1, z + (rnd(i + 30) - 0.5) * 0.2], r, 1.1 + rnd(i + 5) * 0.35, near);
  }
  for (const y of [1.75, 4.1]) {
    for (const z of [-0.52, 0.52]) log(k, [-width / 2 - 0.1, y + k.jit(0.08), z], [width / 2 + 0.1, y + k.jit(0.08), z], 0.15, 0, near);
    if (near) for (let i = 1; i < count; i += 3) { const x = i * gap - width / 2; k.box("metal", 0.16, 0.42, 1.42, x, y - 0.21, 0, { tint: IRON }); }
  }
  // props behind, spikes in front
  for (const x of [-5, 0, 5]) log(k, [x, -0.1, -1.6], [x, 3.9, -0.4], 0.15, 0, near);
  for (let i = 0; i < 6; i++) log(k, [-5.6 + i * 2.25, 0.05, 0.35], [-5.6 + i * 2.25 + k.jit(0.3), 1.35, 1.25], 0.12, 0.6, near);
  if (near) { skull(k, -3.7, 5.1, 0.55, 0.7); skull(k, 4.4, 4.75, 0.55, 0.6, 0.2); }
  return k.finish(0) as Model;
}

// ---------------------------------------------------------------- dragons and the caldera
const crag = (seed: number) => (near: boolean): Model => {
  const g = dress(basaltGeometry(seed, 6.2, 23, 1.28, near, 1)), rubbleRing = near ? stones(15, 6.4, 0.9, seed, near, "#5b5558") : [];
  return { stone: rubbleRing.length ? mergeGeometries([g, ...rubbleRing])! : g };
};
/** angular signs of the caldera folk: strokes on a grid of 3 by 4 */
const RUNES = [[[0, 0, 0, 4], [0, 4, 2, 3], [2, 3, 0, 2]], [[1, 0, 1, 4], [1, 2, 3, 4], [1, 2, 3, 0]], [[0, 0, 3, 4], [0, 4, 3, 0]], [[0, 0, 0, 4], [3, 0, 3, 4], [0, 3, 3, 1]], [[1.5, 0, 1.5, 4], [0, 3, 1.5, 4], [1.5, 4, 3, 3], [0, 1.4, 3, 1.4]], [[0, 0, 3, 2], [3, 2, 0, 4]], [[1.5, 0, 0, 2], [0, 2, 1.5, 4], [1.5, 4, 3, 2], [3, 2, 1.5, 0]]] as const;
function rune(k: Kit, sign: number, at: (x: number, y: number) => V3, size: number, tint: string, width: number) {
  for (const [x0, y0, x1, y1] of RUNES[sign % RUNES.length]!) k.bar("glow", at((x0 / 3 - 0.5) * size * 0.75, (y0 / 4 - 0.5) * size), at((x1 / 3 - 0.5) * size * 0.75, (y1 / 4 - 0.5) * size), width, width * 0.6, { tint, bevel: 0.004 });
}
function monolith(near: boolean): Model {
  const k = kit(83), h = 14.6, w = 3.3, d = 2, foot = 1.05, tone = (y: number, up: number): RGB => rgb(rock("#57515a"), 0.75 + 0.3 * Math.min(1, y / 9) + 0.25 * Math.max(0, up));
  // front face of the tapering stone
  const face = (x: number, y: number, out: number): V3 => { const s = 1 - 0.3 * ((y - foot) / h); return [x * s, y, (d / 2) * s + out]; };
  for (const s of [-1, 1]) for (let i = 0; i < (near ? 7 : 1); i++) { const n = near ? 7 : 1, y0 = foot + 1.1 + (i * 10.6) / n, y1 = foot + 1.1 + ((i + 0.97) * 10.6) / n; k.bar("stone", face(s * 1.28, y0, 0), face(s * 1.28, y1, 0), 0.36, 0.3, { tint: rgb(rock("#6a6269")), bevel: 0.05, up: [0, 0, 1], ...cold }); }
  for (const y of [foot + 1, foot + 11.75]) k.bar("stone", face(-1.55, y, 0), face(1.55, y, 0), 0.36, 0.42, { tint: rgb(rock("#6a6269")), bevel: 0.06, ...cold });
  for (let i = 0; i < 7; i++) rune(k, i, (x, y) => face(x, foot + 2.05 + i * 1.42 + y, 0.035), 1.02, "#ff6a1c", near ? 0.1 : 0.15);
  // stepped base of fitted blocks
  for (let tier = 0; tier < 2; tier++) {
    const rx = 2.75 - tier * 0.45, rz = 2.2 - tier * 0.45, y = tier * 0.55;
    for (const [ax, az, bx, bz] of [[-rx, rz, rx, rz], [rx, rz, rx, -rz], [rx, -rz, -rx, -rz], [-rx, -rz, -rx, rz]] as const) for (let i = 0; i < (near ? 4 : 1); i++) {
      const n = near ? 4 : 1, p = (t: number): V3 => [ax + (bx - ax) * t, y + 0.26, az + (bz - az) * t]; k.bar("stone", p((i + 0.01) / n), p((i + 0.99) / n), 0.9 + k.jit(0.06), 0.58 + k.jit(0.04), { tint: BASALT, bevel: 0.07, ...cold });
    }
  }
  k.box("stone", 4.2, 0.5, 3.2, 0, 0.58, 0, { tint: BASALT, ...cold });
  const stone = hewnStone(w, h, d, 0.7, 5, near ? [8, 34, 5] : [2, 6, 2], 0.42).translate(0, foot - 0.1, 0);
  const shards = near ? [[2.4, 0.9, 2.1], [-2.7, -0.8, 1.7], [-1.9, 2.3, 1.2]].map(([x, z, s], i) => dress(basaltGeometry(i + 60, 0.9, 1.9 * s!, 0.5, near, 1), undefined, 0, place(x!, 0, z!))) : [];
  return join(k.finish(0) as Model, "stone", dress(stone, tone, 0.16), ...shards);
}
function dragonHoard(near: boolean): Model {
  const k = kit(97), mound = (x: number, z: number) => 0.32 + 1.35 * Math.exp(-((x * x + z * z) / 1.9)) + 0.5 * Math.exp(-(((x - 1.35) ** 2 + (z - 0.75) ** 2) / 0.6)) + 0.42 * Math.exp(-(((x + 1.3) ** 2 + (z + 0.85) ** 2) / 0.6)) + 0.03 * Math.sin(x * 9) * Math.sin(z * 8);
  const slab = stones(13, 2.95, 0.78, 8, near, "#5b5558");
  k.sheet("gold", near ? 40 : 14, near ? 14 : 5, (u, v) => { const a = u * TAU, r = 2.85 * v, x = Math.sin(a) * r, z = Math.cos(a) * r; return [x, mound(x, z) * (1 - v ** 7) + (near ? 0.05 * (rnd(Math.round(u * 40) % 40 + Math.round(v * 14) * 47) - 0.5) : 0), z]; }, { tint: "#a8742a", flip: true, k: (u, v) => 0.5 + 0.5 * rnd(Math.round(u * 40) % 40 * 3 + Math.round(v * 14) * 5) });
  const lay = (reach: number): [number, number, number] => { const a = k.rnd() * TAU, r = Math.sqrt(k.rnd()) * reach, x = Math.sin(a) * r, z = Math.cos(a) * r; return [x, mound(x, z), z]; };
  if (near) for (let i = 0; i < 620; i++) {
    const [x, y, z] = lay(2.75), e = 0.12, n = new Vector3(mound(x - e, z) - mound(x + e, z) + k.jit(0.18), e * 2, mound(x, z - e) - mound(x, z + e) + k.jit(0.18)).normalize(), r = 0.075 + k.rnd() * 0.045, silver = i % 9 === 0;
    k.lathe("gold", [x, y + 0.02 + k.rnd() * 0.03, z], [n.x, n.y, n.z], [[r, 0], [r, 0.022], [r * 0.82, 0.024], [0.004, 0.02]], 8, { tint: silver ? "#c9d3e6" : "#ffffff", vary: 0.24 });
  }
  const gem = (x: number, y: number, z: number, s: number, tint: string) => k.lathe("glow", [x, y, z], [k.jit(0.5), 1, k.jit(0.5)], [[0.01, -s * 0.7], [s * 0.62, 0], [s * 0.4, s * 0.32], [0.01, s * 0.34]], 6, { tint, vary: 0.05 });
  for (const [x, z, s, c] of [[-0.55, 0.75, 0.26, "#17704a"], [0.72, -0.35, 0.26, "#8f1830"], [0.1, 0.15, 0.32, "#1f5f6a"], [1.5, 1.05, 0.15, "#8f1830"], [-1.4, -0.3, 0.14, "#2c4f9a"], [0.4, 1.5, 0.13, "#17704a"], [-0.9, 1.6, 0.12, "#7a3f96"], [1.7, -0.6, 0.13, "#2c4f9a"]] as const) gem(x, mound(x, z) + s * 0.55, z, s, c);
  if (near) {
    const cup = (x: number, z: number, axis: V3, s: number) => k.lathe("gold", [x, mound(x, z) - 0.02, z], axis, [[0.12 * s, 0], [0.1 * s, 0.03 * s], [0.025 * s, 0.07 * s], [0.035 * s, 0.16 * s], [0.025 * s, 0.2 * s], [0.1 * s, 0.27 * s], [0.14 * s, 0.4 * s], [0.13 * s, 0.4 * s], [0.08 * s, 0.28 * s], [0.004, 0.25 * s]], 14, { tint: "#ffffff" });
    cup(-0.25, 1.35, [0.1, 1, 0.2], 1.1); cup(1.05, 1.5, [0.9, 0.35, 0.5], 1); cup(-1.55, 0.6, [-0.5, 0.6, 0.6], 1.15); cup(0.95, -1.2, [0.3, 1, -0.3], 1);
    // crown
    k.lathe("gold", [0.55, mound(0.55, 0.85) + 0.02, 0.85], [0.35, 1, 0.45], [[0.19, 0], [0.2, 0.02], [0.2, 0.1], [0.185, 0.1], [0.185, 0.01]], 16, { tint: "#ffffff" });
    // open chest spilling over
    const cx = -1.45, cz = -0.75, cy = mound(cx, cz) - 0.2, turn = 0.6, c = Math.cos(turn), s = Math.sin(turn), at = (x: number, y: number, z: number): V3 => [cx + x * c + z * s, cy + y, cz + z * c - x * s];
    for (const z of [-0.3, 0.3]) for (let b = 0; b < 3; b++) k.bar("wood", at(-0.52, 0.09 + b * 0.17, z), at(0.52, 0.09 + b * 0.17, z), 0.05, 0.165, { tint: "#7a4d2c" });
    for (const x of [-0.5, 0.5]) for (let b = 0; b < 3; b++) k.bar("wood", at(x, 0.09 + b * 0.17, -0.3), at(x, 0.09 + b * 0.17, 0.3), 0.05, 0.165, { tint: "#7a4d2c" });
    k.sheet("wood", 6, 8, (u, v) => { const a = v * Math.PI * 0.95; return at((u - 0.5) * 1.1, 0.55 + 0.34 * Math.sin(a) + 0.32 * v * 0.2, -0.32 - 0.3 + 0.3 * Math.cos(a)); }, { tint: "#7a4d2c", metres: [1, 1] });
    for (const x of [-0.42, 0, 0.42]) { k.bar("metal", at(x, 0, 0.335), at(x, 0.52, 0.335), 0.07, 0.02, { tint: IRON }); }
    k.bar("metal", at(-0.54, 0.5, 0.335), at(0.54, 0.5, 0.335), 0.03, 0.07, { tint: IRON });
    for (let i = 0; i < 40; i++) { const p = at(k.jit(0.42), 0.46 + k.rnd() * 0.12, k.jit(0.22)); k.lathe("gold", p, [k.jit(0.5), 1, k.jit(0.5)], [[0.09, 0], [0.09, 0.022], [0.075, 0.024], [0.004, 0.02]], 8, { tint: "#ffffff", vary: 0.24 }); }
    // a sword of some king who came too close
    const up: V3 = [0.18, 1, -0.12], hilt: V3 = [1.25, mound(1.25, -0.1) - 0.25, -0.1], along = (t: number): V3 => [hilt[0] + up[0] * t, hilt[1] + t, hilt[2] + up[2] * t];
    k.bar("metal", along(0), along(1.05), 0.085, 0.018, { tint: "#dfe5ec" }); k.bar("gold", [along(1.06)[0] - 0.2, along(1.06)[1], along(1.06)[2]], [along(1.06)[0] + 0.2, along(1.06)[1] + 0.02, along(1.06)[2]], 0.05, 0.05, { tint: "#ffffff" });
    k.bar("fabric", along(1.08), along(1.3), 0.04, 0.04, { tint: "#5a2a22", rough: 0.7 }); k.lathe("gold", along(1.3), up, [[0.02, 0], [0.05, 0.03], [0.04, 0.07], [0.005, 0.08]], 8, { tint: "#ffffff" });
  }
  return join(k.finish(0) as Model, "stone", ...slab, dress(new CylinderGeometry(3, 3.1, 0.3, 14).translate(0, 0.1, 0), () => BASALT));
}

// ---------------------------------------------------------------- the gate and the plaza
const WARD = rubble("#a9aca6") as unknown as RGB, WARD_DARK = rubble("#7f847f") as unknown as RGB;
/** the dais of the return gate with its six carved pillars; the turning rings and the great crystal are added by the scene */
export function gateModel(): Model {
  const k = kit(101);
  for (const [r, y, h, n, tint] of [[7.1, 0, 0.16, 28, WARD_DARK], [6.45, 0.14, 0.15, 24, WARD], [5.95, 0.27, 0.14, 22, WARD_DARK]] as const) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, b = ((i + 0.97) / n) * TAU, worn = k.jit(0.012);
      k.sheet("stone", 1, 1, (u, v) => on(r - v * 1.15, a + (b - a) * u, y + h + worn - (1 - v) * 0.012), { tint, vary: 0.2 });
      k.sheet("stone", 1, 1, (u, v) => on(r - 0.012 + v * 0.012, a + (b - a) * u, y + v * (h + worn - 0.012)), { tint, vary: 0.2, k: () => 0.8 });
    }
    k.sheet("stone", 24, 1, (u, v) => on(r * v, u * TAU, y + h - 0.02), { tint: WARD_DARK, flip: true, k: () => 0.6 });
  }
  // paving under the rings, in courses
  for (let ring = 0; ring < 4; ring++) { const r0 = 0.35 + ring * 1.15, n = 7 + ring * 6; for (let i = 0; i < n; i++) k.sheet("stone", 2, 1, (u, v) => on(r0 + v * 1.12, ((i + 0.012 + u * 0.976) / n) * TAU + ring * 0.2, 0.4 + rnd(i + ring * 40) * 0.008), { tint: WARD, vary: 0.24, flip: true }); }
  const shafts: BufferGeometry[] = [];
  for (let p = 0; p < 6; p++) {
    const a = (p / 6) * TAU + Math.PI / 6, x = Math.cos(a) * 5.3, z = Math.sin(a) * 5.3, turn = Math.atan2(-x, -z), y0 = 0.4, at = (px: number, y: number, pz: number): V3 => [x + px * Math.cos(turn) + pz * Math.sin(turn), y0 + y, z + pz * Math.cos(turn) - px * Math.sin(turn)];
    const slab = (w: number, y: number, h: number, tint: RGB, bevel = 0.04) => k.bar("stone", at(0, y, -w / 2), at(0, y, w / 2), w, h, { tint, bevel });
    slab(1.25, 0.12, 0.26, WARD_DARK); slab(1.05, 0.34, 0.2, WARD); slab(0.98, 2.86, 0.14, WARD_DARK); slab(1.14, 3.04, 0.22, WARD); slab(0.8, 3.2, 0.14, WARD_DARK);
    shafts.push(dress(hewnStone(0.82, 2.4, 0.82, 0.84, p * 9 + 2, [5, 14, 5]), (y, up) => rgb(WARD, 0.72 + 0.12 * Math.min(1, y) + 0.2 * Math.max(0, up)), 0.92, place(x, y0 + 0.42, z, turn)));
    // carved panels: a frame and three signs that still hold light
    for (const s of [-1, 1]) k.bar("stone", at(s * 0.27, 0.62, 0.4), at(s * 0.25, 2.62, 0.35), 0.07, 0.07, { tint: WARD, up: [Math.sin(turn), 0, Math.cos(turn)] });
    for (let i = 0; i < 3; i++) rune(k, p + i * 2, (px, y) => at(px, 0.98 + i * 0.64 + y, 0.41 - (0.58 + i * 0.64) * 0.026), 0.42, p % 2 ? "#6f58d8" : "#25a7b8", 0.035);
    // claws round the crystal
    for (let c = 0; c < 4; c++) { const q = (c / 4) * TAU + 0.78, o = (r: number, y: number) => at(Math.sin(q) * r, y, Math.cos(q) * r); tube(k, "stone", [o(0.34, 3.2), o(0.4, 3.45), o(0.24, 3.72)], (t) => 0.07 * (1 - t * 0.75), 5, 5, WARD_DARK); }
    // a glowing thing takes no shade, so every facet of the crystal gets its own brightness
    const cut = [[0.01, -0.42], [0.2, -0.1], [0.23, 0.08], [0.01, 0.62]] as const;
    for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) k.sheet("glow", 1, 1, (u, v) => { const q = ((f + u) / 6) * TAU, w = cut[r]![0] + (cut[r + 1]![0] - cut[r]![0]) * v; return at(Math.sin(q) * w, 3.62 + cut[r]![1] + (cut[r + 1]![1] - cut[r]![1]) * v, Math.cos(q) * w); }, { tint: p % 2 ? "#7a62e0" : "#36b9c9", k: () => 0.3 + 0.75 * rnd(p * 31 + f * 5 + r * 11) });
  }
  return join(k.finish(0) as Model, "stone", ...shafts);
}
/** pale mosaic floor of the elven plaza inside four low curved walls */
export function plazaModel(): Model {
  const k = kit(103), tones = ["#d5dad0", "#b9c4bb", "#a5b5ae", "#cfcdbd"].map((c) => rubble(c) as unknown as RGB);
  k.sheet("stone", 40, 1, (u, v) => on(7.5 * v, u * TAU, 0.045), { tint: STONE_DARK, flip: true, k: () => 0.7 });
  for (let ring = 0; ring < 8; ring++) {
    const r0 = 0.05 + ring * 0.92, n = 6 + ring * 7, star = ring === 2 || ring === 4;
    for (let i = 0; i < n; i++) k.sheet("stone", 2, 1, (u, v) => on(r0 + v * 0.89, ((i + 0.015 + u * 0.97) / n) * TAU + ring * 0.13, 0.075 + 0.006 * rnd(i + ring * 31)), { tint: tones[star ? (i % 2) * 2 : (i * 3 + ring) % 4]!, vary: 0.16, flip: true });
  }
  for (let q = 0; q < 4; q++) {
    // the old rims: an arc of 0.34 pi each
    const a0 = Math.PI / 2 + (q * Math.PI) / 2 + 0.25, n = 9, at = (t: number, r: number, y: number): V3 => { const a = a0 + t * Math.PI * 0.34; return [Math.cos(a) * r, y, -Math.sin(a) * r]; };
    for (let i = 0; i < n; i++) {
      k.bar("stone", at(i / n, 8.1, 0.16), at((i + 0.98) / n, 8.1, 0.16), 0.5, 0.36, { tint: STONE, bevel: 0.03 });
      k.bar("stone", at((i - 0.01) / n, 8.1, 0.39), at((i + 0.98) / n, 8.1, 0.39), 0.62, 0.1, { tint: tones[0]!, bevel: 0.035 });
    }
    for (const t of [0, 1]) { const p = at(t, 8.1, 0); k.lathe("stone", p, [0, 1, 0], [[0.42, 0], [0.42, 0.14], [0.3, 0.2], [0.27, 0.62], [0.38, 0.74], [0.38, 0.86], [0.2, 0.94], [0.26, 1.06], [0.17, 1.2], [0.01, 1.26]], 12, { tint: STONE }); }
  }
  return k.finish(0) as Model;
}

/** what stands for each kind of structure, and the radius it was drawn at; `tall` = its drawn height where that must follow the layout */
export const BUILDERS: Record<MonsterStructureKind, { radius: number; tall?: number; build: ((near: boolean) => Model)[]; range: number }> = {
  elven_lodge: { radius: 5.2, build: [elvenLodge], range: 38 },
  elven_pavilion: { radius: 3.4, build: [elvenPavilion], range: 34 },
  goblin_hut: { radius: 3.6, build: [goblinHut], range: 38 },
  goblin_watchtower: { radius: 2.8, build: [goblinTower], range: 40 },
  goblin_campfire: { radius: 1.1, build: [goblinCampfire], range: 40 },
  orc_longhouse: { radius: 5.5, build: [orcLonghouse], range: 40 },
  orc_palisade: { radius: 6.5, build: [orcPalisade], range: 48 },
  orc_firepit: { radius: 2, build: [orcFirepit], range: 50 },
  dragon_crag: { radius: 6.2, tall: 23, build: [crag(1), crag(2), crag(3)], range: 85 },
  dragon_hoard: { radius: 3, build: [dragonHoard], range: 42 },
  obsidian_monolith: { radius: 3.2, tall: 16, build: [monolith], range: 40 },
};
