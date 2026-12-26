import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { isClothes, type ItemId } from "@clash/shared";
import { rubble, Soup, wood, type V } from "./house-geometry";

// Market stands, crates, the well and the scarecrow. Each is one mesh per material, however many boards it has.
const rnd = (n: number) => { const s = Math.sin(n * 53.7 + 9.1) * 43758.5453; return s - Math.floor(s); };
const lin = (hex: string): V => { const c = new Color(hex); return [c.r, c.g, c.b]; };
const OLD = wood("#74604a"), DARK = wood("#544233"), PALE = wood("#867258");
/** a soft closed or open skin: `at` gives the surface for u around and v along, `color` its paint */
function skin(around: number, along: number, at: (u: number, v: number) => V, color: (u: number, v: number) => V, grain = 0) {
  const p: number[] = [], uv: number[] = [], c: number[] = [], idx: number[] = [];
  for (let j = 0; j <= along; j++) for (let i = 0; i <= around; i++) {
    p.push(...at(i / around, j / along)); c.push(...color(i / around, j / along)); uv.push(grain * i / around, grain * j / along);
    if (i && j) { const k = j * (around + 1) + i, b = k - around - 1; idx.push(b - 1, b, k - 1, b, k, k - 1); }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(p, 3)); g.setAttribute("uv", new Float32BufferAttribute(uv, 2)); g.setAttribute("color", new Float32BufferAttribute(c, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g.toNonIndexed();
}
const TAU = Math.PI * 2;
const lathe = (x: number, y: number, z: number, profile: (v: number) => [r: number, h: number], color: (u: number, v: number) => V, around = 8, along = 5, wobble = 0) =>
  skin(around, along, (u, v) => { const [r, h] = profile(v), k = r * (1 + wobble * Math.sin(u * TAU * 3 + x * 9)); return [x + Math.cos(-u * TAU) * k, y + h, z + Math.sin(-u * TAU) * k]; }, color);
const flat = (c: V, k: number) => (_: number, v: number): V => { const s = k * (0.55 + 0.5 * v); return [c[0] * s, c[1] * s, c[2] * s]; };
const ball = (x: number, y: number, z: number, r: number, hex: string, squash = 0.9, ribs = 0) =>
  lathe(x, y, z, (v) => [Math.sin(v * Math.PI) * r + 0.001, (1 - Math.cos(v * Math.PI)) * r * squash], flat(lin(hex), 1.35), ribs ? 14 : 7, 5, ribs);

export type Trade = "produce" | "stone" | "arms" | "remedies" | "clothes";
export const tradeOf = (item: ItemId): Trade => isClothes(item) ? "clothes" : /stone$|iron$|gem$/.test(item) ? "stone" : /sword|shield|armor|tunic/.test(item) ? "arms" : /potion|satchel|key/.test(item) ? "remedies" : "produce";
/** what lies on a counter whose top is at `y`, between x -half and half */
function goods(s: Soup, trade: Trade, y: number, z: number, half: number) {
  const parts: BufferGeometry[] = [];
  const tray = (x: number, w: number) => {
    s.box(x, y + 0.02, z, w, 0.03, 0.5, OLD);
    for (const e of [-1, 1]) { s.box(x, y + 0.1, z + e * 0.25, w + 0.04, 0.15, 0.025, PALE); s.box(x + e * w / 2, y + 0.1, z, 0.025, 0.15, 0.5, PALE); }
  };
  const basket = (x: number, r: number) => parts.push(lathe(x, y, z, (v) => v < 0.8 ? [r * (0.72 + v * 0.35), v * 0.26] : [r * 0.8, 0.27 - (v - 0.8) * 0.5], (u, v) => { const k = 0.65 + 0.5 * ((Math.round(u * 16) + Math.round(v * 10)) % 2); return [0.36 * k, 0.24 * k, 0.12 * k]; }, 16, 10));
  const heap = (x: number, w: number, n: number, r: number, hex: string[]) => { for (let i = 0; i < n; i++) parts.push(ball(x + ((i % 4) / 3 - 0.5) * w + (rnd(i + x) - 0.5) * r, y + 0.03 + (i >= n - 3 ? r * 1.4 : 0), z + ((Math.floor(i / 4) % 3) - 1) * r * 1.9 * (i >= n - 3 ? 0.4 : 1), r * (0.88 + rnd(i * 3 + x) * 0.24), hex[i % hex.length], 0.92)); };
  if (trade === "produce") {
    tray(-half * 0.58, 0.72); heap(-half * 0.58, 0.5, 13, 0.066, ["#8a2f22", "#9a4a2a", "#a3622e"]);
    basket(half * 0.02, 0.25); for (let i = 0; i < 5; i++) parts.push(ball(half * 0.02 + Math.cos(i * 1.4) * 0.11, y + 0.13, z + Math.sin(i * 1.4) * 0.11, 0.07, i % 2 ? "#8f8a52" : "#7a7f45"));
    for (const [x, r] of [[0.46, 0.15], [0.7, 0.17], [0.92, 0.13]] as const) parts.push(ball(half * x, y, z + (x === 0.7 ? 0.12 : -0.08), r, x === 0.46 ? "#5f7440" : "#9c5a24", 0.78, x === 0.46 ? 0.02 : 0.06));
  } else if (trade === "stone") {
    tray(-half * 0.55, 0.8); heap(-half * 0.55, 0.55, 12, 0.08, ["#77736b", "#605d58", "#8a857a"]);
    for (let i = 0; i < 6; i++) s.box(half * 0.3 + (i % 3) * 0.24, y + 0.04 + Math.floor(i / 3) * 0.075, z, 0.2, 0.07, 0.4, wood("#4a4a4c"));
    basket(half * 0.86, 0.2);
  } else if (trade === "arms") {
    for (let i = 0; i < 4; i++) { const x = -half * 0.7 + i * 0.36; s.box(x, y + 0.03, z - 0.06, 0.055, 0.014, 0.6, wood("#8d9196")); s.box(x, y + 0.03, z + 0.25, 0.2, 0.03, 0.035, wood("#5b4a36")); s.box(x, y + 0.03, z + 0.34, 0.035, 0.035, 0.15, DARK); }
    parts.push(lathe(half * 0.5, y + 0.02, z, (v) => [0.3 * (1 - v) + 0.001, 0.07 * Math.sin(v * 1.57)], flat(lin("#6d5a44"), 1.3), 14, 4));
    parts.push(ball(half * 0.5, y + 0.05, z, 0.07, "#6f7174", 0.6));
  } else if (trade === "clothes") {
    // folded cloth in piles, and a few bolts standing on end
    const dyes = ["#8a3529", "#3d5675", "#59653a", "#b08f3c", "#cbbd9c", "#5b3a4c"];
    for (let pile = 0; pile < 4; pile++) for (let i = 0; i < 3 + pile % 2; i++) s.box(-half * 0.78 + pile * 0.52 + (rnd(i + pile * 7) - 0.5) * 0.03, y + 0.035 + i * 0.062, z, 0.36, 0.055, 0.4, wood(dyes[(pile * 2 + i) % 6]!));
    for (let i = 0; i < 3; i++) parts.push(lathe(half * 0.66 + i * 0.17, y, z + (i % 2 ? 0.1 : -0.08), (v) => [v > 0.97 ? 0.001 : 0.07, Math.min(v, 0.97) * (0.46 + rnd(i) * 0.12)], (u, v) => { const k = 0.8 + 0.2 * Math.sin(u * TAU * 5 + v * 2); return lin(dyes[i + 1]!).map((c) => c * k) as V; }, 12, 4));
  } else for (let i = 0; i < 9; i++) {
    const x = -half * 0.75 + i * half * 0.18, tone = ["#7b2f2a", "#3f6a4c", "#4b557f", "#8a6a2c"][i % 4], tall = 0.2 + rnd(i) * 0.1;
    parts.push(lathe(x, y, z + (i % 2 ? 0.12 : -0.1), (v) => v < 0.6 ? [0.065, v * tall] : v < 0.8 ? [0.03, v * tall] : [0.034 * (1 - (v - 0.8) * 5) + 0.001, tall], (_, v) => v > 0.75 ? [0.3, 0.2, 0.1] : lin(tone), 8, 5));
  }
  return parts;
}
/** boards on legs with room for baskets below; `front` is the side the customer stands on */
function counter(s: Soup, w: number, h: number, z: number, d: number, front: 1 | -1) {
  const x = w / 2 - 0.07;
  for (const e of [-1, 1]) for (const f of [-1, 1]) s.box(e * x, h / 2 - 0.03, z + f * (d / 2 - 0.09), 0.1, h - 0.04, 0.1, DARK);
  const boards = 5;
  for (let i = 0; i < boards; i++) s.box((rnd(i + w) - 0.5) * 0.04, h - 0.025 + (rnd(i * 3 + w) - 0.5) * 0.008, z + ((i + 0.5) / boards - 0.5) * d, w, 0.05, d / boards - 0.012, i % 2 ? PALE : OLD);
  // upright planks on the front, none quite the same length
  const planks = Math.round(w / 0.24), at = z + front * (d / 2 - 0.045);
  for (let i = 0; i < planks; i++) { const low = 0.05 + rnd(i * 5 + w) * 0.07; s.box(((i + 0.5) / planks - 0.5) * (w - 0.06), (h - 0.06 + low) / 2, at + (rnd(i + 2) - 0.5) * 0.012, w / planks - 0.016, h - 0.06 - low, 0.026, i % 3 ? OLD : PALE); }
  for (const e of [-1, 1]) { s.box(e * x, h * 0.72, z, 0.03, 0.2, d - 0.2, OLD); s.box(e * x, h * 0.3, z, 0.05, 0.08, d - 0.2, DARK); }
  s.box(0, h * 0.28, z - front * 0.06, w - 0.2, 0.03, d - 0.24, DARK);
  s.box(0, h - 0.1, z - front * (d / 2 - 0.07), w - 0.2, 0.09, 0.04, DARK);
}
const cache = new Map<string, BufferGeometry>();
const once = (key: string, make: () => BufferGeometry) => { let g = cache.get(key); if (!g) cache.set(key, (g = make())); return g; };
const join = (s: Soup, parts: BufferGeometry[] = []) => { const g = mergeGeometries([s.build()!, ...parts])!; g.computeBoundingSphere(); return g; };

/** the street stall: fits STALL_BOXES. The cloth is separate, the wind moves it. */
export const stallGeometry = (trade: Trade) => once(`stall-${trade}`, () => {
  const s = new Soup("color");
  for (const x of [-1.7, 1.7]) {
    for (const z of [-1, 1]) s.box(x, 1.18, z, 0.13, 2.36, 0.13, DARK);
    s.beam([x, 2.0, 1.2], [x, 2.92, -1.18], 0.09, 0.09, DARK); s.beam([x, 1.75, 1], [x, 2.24, 0.55], 0.07, 0.07, OLD);
    s.beam([x, 1.78, 1], [x - Math.sign(x) * 0.45, 2.12, 1], 0.07, 0.07, OLD);
  }
  s.box(0, 2.07, 1.02, 3.62, 0.1, 0.1, DARK); s.box(0, 2.84, -1.02, 3.62, 0.1, 0.1, DARK);
  counter(s, 3.18, 1.08, 0.7, 0.88, 1);
  return join(s, goods(s, trade, 1.08, 0.7, 1.5));
});
/** the shop stand: fits shopBoxes, two posts carry the whole cloth on braces */
export const shopGeometry = (trade: Trade, near: boolean) => once(`shop-${trade}-${near}`, () => {
  const s = new Soup("color"), roof = (z: number) => 2.67 + (z + 1.6) * 0.14;
  for (const x of [-1.95, 1.95]) {
    s.box(x, 1.31, -2.2, 0.15, 2.62, 0.15, DARK); s.beam([x, roof(-2.92), -2.92], [x, roof(-0.3), -0.3], 0.09, 0.11, DARK);
    if (near) { s.beam([x, 1.75, -2.14], [x, roof(-1.3) - 0.05, -1.3], 0.08, 0.08, OLD); s.beam([x, 2.3, -2.2], [x - Math.sign(x) * 0.42, 2.62, -2.2], 0.07, 0.07, OLD); }
  }
  for (const z of [-2.86, -2.2, -0.36]) s.box(0, roof(z) - 0.02, z, 4.1, 0.08, 0.08, DARK);
  counter(s, 3.76, 0.94, -1.7, 0.88, -1);
  if (!near) return join(s);
  // sacks and a crate kept under the counter's end
  const sack = (x: number, z: number, h: number) => lathe(x, 0, z, (v) => [(v < 0.8 ? 0.17 + 0.05 * Math.sin(v * 3.6) : v < 0.9 ? 0.06 : 0.1) * (v ? 1 : 0.85), v * h], (u, v) => { const k = 0.75 + 0.25 * Math.sin(u * TAU * 4 + v * 5); return [0.42 * k, 0.33 * k, 0.2 * k]; }, 10, 9, 0.05);
  return join(s, [...goods(s, trade, 0.94, -1.7, 1.75), sack(1.5, -1.62, 0.6), sack(1.12, -1.75, 0.52)]);
});
/** slatted crates merged where they stand: centre x, y, z, size, turn */
export function crateGeometry(crates: readonly (readonly [number, number, number, number, number])[]) {
  const parts = crates.map(([x, y, z, size, turn], c) => {
    const s = new Soup("color"), tone = c % 3 === 1 ? OLD : PALE, e = 0.47;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box(sx * 0.44, 0, sz * 0.44, 0.09, 0.98, 0.09, DARK);
    for (let i = 0; i < 4; i++) {
      const h = -0.375 + i * 0.25, w = 0.21 + rnd(i + c * 5) * 0.025;
      for (const f of [-1, 1]) { s.box(0, h, f * e, 0.985, w, 0.035, tone); s.box(f * e, h, 0, 0.035, w, 0.985, tone); }
      s.box(0, 0.482, h, 0.99, 0.034, w, tone);
    }
    for (const f of [-1, 1]) { s.beam([-0.4, -0.36, f * 0.49], [0.4, 0.36, f * 0.49], 0.09, 0.02, OLD, [0, 0, 1]); s.box(f * 0.3, 0.502, 0, 0.09, 0.02, 0.94, OLD); }
    return s.build()!.scale(size, size, size).rotateY(turn).translate(x, y, z);
  });
  return mergeGeometries(parts)!;
}

/** ring of rough blocks and the gallows over it */
export const wellGeometry = () => {
  const stone = new Soup("color"), s = new Soup("color"), tones = ["#a39c8d", "#8d877b", "#b3aa98", "#7e7a70"].map((h) => rubble(h));
  const at = (a: number, r: number, y: number): V => [Math.cos(a) * r, y, Math.sin(a) * r];
  for (let row = 0; row < 5; row++) {
    const cap = row === 4, n = cap ? 11 : 13, y0 = cap ? 0.84 : row * 0.21 - 0.02, y1 = cap ? 0.99 : y0 + 0.2;
    for (let i = 0; i < n; i++) {
      const a0 = ((i + (row % 2) / 2 + 0.03) / n) * TAU, a1 = ((i + (row % 2) / 2 + 0.97) / n) * TAU, k = row * 17 + i, r = (cap ? 1.02 : 0.95) + rnd(k) * 0.045, inner = 0.7, y = y1 - rnd(k + 3) * 0.018, t = tones[Math.floor(rnd(k + 9) * 4)], mid = (a0 + a1) / 2;
      // two outer faces, so the ring reads round and each block a little bulged
      for (const [p, q, rp, rq] of [[a0, mid, r - 0.035, r], [mid, a1, r, r - 0.035]] as const) {
        stone.quad([at(q, rq, y0), at(p, rp, y0), at(p, rp, y), at(q, rq, y)], [[0, 0], [0, 0], [0, 0], [0, 0]], t);
        stone.quad([at(p, inner, y), at(q, inner, y), at(q, rq, y), at(p, rp, y)], [[0, 0], [0, 0], [0, 0], [0, 0]], t);
      }
      if (cap || row === 3) stone.quad([at(a0, inner, y0), at(a1, inner, y0), at(a1, inner, y), at(a0, inner, y)], [[0, 0], [0, 0], [0, 0], [0, 0]], t.map((v) => v * 0.5));
      stone.quad([at(a0, r - 0.035, y0), at(a0, inner, y0), at(a0, inner, y), at(a0, r - 0.035, y)], [[0, 0], [0, 0], [0, 0], [0, 0]], t.map((v) => v * 0.6));
    }
  }
  for (const x of [-0.86, 0.86]) {
    s.box(x, 1.35, 0, 0.13, 2.3, 0.13, DARK);
    for (const z of [-1, 1]) { s.beam([x, 2.62, 0], [x, 1.98, z * 0.92], 0.09, 0.09, DARK); s.beam([x, 1.7, 0], [x, 2.12, z * 0.5], 0.06, 0.06, OLD); }
  }
  s.box(0, 1.72, 0, 1.95, 0.12, 0.12, OLD); s.box(1.03, 1.6, 0, 0.04, 0.3, 0.04, DARK); s.box(1.12, 1.46, 0, 0.2, 0.04, 0.04, DARK);
  // lapped boards, the upper over the lower
  for (const z of [-1, 1]) for (let i = 0; i < 5; i++) {
    const t = i / 5, y = 2.72 - t * 0.72, out = z * (0.05 + t * 0.98);
    for (let b = 0; b < 3; b++) { const x0 = -1.12 + b * 0.75, j = (rnd(i * 7 + b + z) - 0.5) * 0.03; s.beam([x0, y - 0.045 + j * 0.4, out + z * 0.09], [x0 + 0.735, y - 0.045, out + z * 0.09 + j], 0.24, 0.028, i % 2 ? OLD : DARK, [0, 0.82, z * 0.6]); }
  }
  s.box(0, 2.72, 0, 2.3, 0.07, 0.12, DARK);
  const rope: V = [0.4, 0.31, 0.18], stave = (u: number): V => { const k = 0.6 + 0.4 * (Math.round(u * 12) % 2); return [0.3 * k, 0.2 * k, 0.12 * k]; };
  const parts = [lathe(0.1, 1.24, 0, () => [0.014, 0], () => rope, 5, 1), lathe(0.1, 1.2, 0, (v) => [0.013, v * 0.5], () => rope, 5, 1), lathe(0.1, 0.92, 0, (v) => v < 0.75 ? [0.13 + v * 0.05, v * 0.4] : [0.15 - (v - 0.75) * 0.55, 0.3 - (v - 0.75) * 0.7], (u, v) => v > 0.2 && v < 0.35 ? [0.09, 0.09, 0.09] : stave(u), 12, 8)];
  for (let i = 0; i < 6; i++) parts.push(lathe(0, 0, 0, (v) => [0.085, v * 0.045], () => rope, 8, 1).rotateZ(Math.PI / 2).translate(0.16 - i * 0.045 + 0.1, 1.72, 0));
  return { stone: stone.build()!, timber: join(s, parts) };
};
/** an old shirt on a pole, stuffed with straw. `cloth` takes the canvas texture. */
export const scarecrowGeometry = () => {
  const s = new Soup("color");
  s.beam([0, 0, 0], [0.03, 2, -0.03], 0.08, 0.08, OLD, [0, 0, 1]); s.beam([-0.78, 1.5, 0], [0.8, 1.58, 0.02], 0.055, 0.055, OLD);
  const straw = (k: number): V => [0.62 * k, 0.45 * k, 0.17 * k], shirt = (u: number, v: number): V => { const k = (0.72 + 0.28 * Math.sin(u * TAU * 5 + v * 4)) * (0.8 + 0.2 * v), patch = Math.abs(u - 0.3) < 0.06 && Math.abs(v - 0.45) < 0.12; return patch ? [0.3 * k, 0.14 * k, 0.08 * k] : [0.17 * k, 0.2 * k, 0.24 * k]; };
  const parts = [
    // body with hanging folds and a ragged hem
    skin(20, 8, (u, v) => { const a = -u * TAU, w = 0.31 - v * 0.05 - (v > 0.85 ? (v - 0.85) * 1.1 : 0), f = 1 + (1 - v) * 0.13 * Math.sin(u * TAU * 5 + 1) + 0.05 * Math.sin(u * TAU * 9); return [Math.cos(a) * w * f, 0.78 + v * 0.84 - (v ? 0 : rnd(Math.round(u * 20) % 20) * 0.12), Math.sin(a) * w * 0.62 * f]; }, shirt, 1.4),
    ...[-1, 1].map((e) => skin(12, 6, (u, v) => { const a = -u * TAU * e, r = (0.15 - v * 0.025) * (1 + 0.1 * Math.sin(u * TAU * 3 + v * 8)), sag = 0.12 * v * v + 0.05 * Math.sin(v * 3.1); return [e * (0.16 + v * 0.5), 1.51 + (e > 0 ? v * 0.04 : -v * 0.02) - sag + Math.sin(a) * r * (Math.sin(a) < 0 ? 1.35 : 0.9), Math.cos(a) * r * 0.75]; }, (u, v) => shirt(u, v * 0.4), 1)),
    // sack head, tied at the neck
    skin(14, 8, (u, v) => { const a = -u * TAU, r = v < 0.18 ? 0.13 - v * 0.35 : 0.075 + 0.15 * Math.sin(Math.min(1, (v - 0.18) / 0.82) * Math.PI) ** 0.7 * (v > 0.99 ? 0 : 1), k = 1 + 0.07 * Math.sin(u * TAU * 4 + v * 6); return [0.02 + Math.cos(a) * r * k, 1.6 + v * 0.45, Math.sin(a) * r * k]; }, (u, v) => { const eye = Math.abs(v - 0.62) < 0.07 && (Math.abs(u - 0.68) < 0.04 || Math.abs(u - 0.82) < 0.04), k = 0.8 + 0.2 * Math.sin(u * TAU * 6 + v * 9); return eye ? [0.03, 0.025, 0.02] : [0.5 * k, 0.39 * k, 0.23 * k]; }, 0.8),
    // slouched felt hat
    skin(18, 7, (u, v) => { const a = -u * TAU, r = v < 0.4 ? 0.46 - v * 0.65 : 0.2 * (1 - ((v - 0.4) / 0.6) ** 3) + 0.001, y = v < 0.4 ? 0.035 * Math.sin(u * TAU * 2 + 0.6) * (1 - v * 2) - 0.05 * (1 - v * 2.5) : (v - 0.4) * 0.46; return [0.02 + Math.cos(a) * r + v * v * 0.07, 1.96 + y, Math.sin(a) * r - v * v * 0.05]; }, (u, v) => { const k = (0.7 + 0.3 * Math.sin(u * TAU * 3 + v * 7)) * (Math.abs(v - 0.45) < 0.05 ? 0.4 : 1); return [0.13 * k, 0.09 * k, 0.055 * k]; }, 1.2),
  ];
  const tuft = (x: number, y: number, z: number, dx: number, dy: number, n: number, l: number) => { for (let i = 0; i < n; i++) { const q = rnd(i * 3 + x * 7 + y), r = rnd(i * 5 + x + 2), k = l * (0.6 + 0.6 * r), sx = (q - 0.5) * 0.7, sz = (r - 0.5) * 0.7, px = x + (q - 0.5) * 0.12, pz = z + (r - 0.5) * 0.12; parts.push(skin(1, 1, (u, v) => [px + (dx + sx) * k * v + (u - 0.5) * 0.013 * (1 - v * 0.6), y + (dy + sx * 0.2) * k * v, pz + sz * k * v + (u - 0.5) * 0.012], (_, v) => straw(0.55 + 0.45 * v * q + 0.2 * r))); } };
  tuft(-0.7, 1.44, 0, -1, -0.5, 16, 0.24); tuft(0.7, 1.46, 0, 1, -0.5, 16, 0.24); tuft(0, 0.84, 0, 0, -1, 26, 0.26); tuft(0.02, 1.64, 0, 0, 0.1, 14, 0.18);
  const cloth = mergeGeometries(parts)!; cloth.computeBoundingSphere();
  return { timber: join(s), cloth };
};
