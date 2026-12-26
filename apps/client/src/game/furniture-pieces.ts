import type { FurnitureKind } from "@clash/shared";
import { CARPET, CARPET_END, CHART, COVERS, PAGES, PARCHMENT, PLAIN, SPINES, spineCell } from "./furniture-atlas";
import type { BarLook, Kit, Look, Slot, Tint, V3 } from "./furniture-kit";

// Every piece is built inside its prop's box: width W along x, depth D along z, height H up from y=0, front
// facing +z. Only things nobody walks into (chair backs, bedheads, candles, a flue) rise above H.
export type PieceKind = FurnitureKind | "rug" | "banner" | "chandelier" | "brazier" | "globe" | "armour" | "forge" | "coals";
type Build = (k: Kit, W: number, H: number, D: number, seed: number) => void;

const TAU = Math.PI * 2;
const IRON: Tint = "#595550", RUST: Tint = "#5a4c42", BRASS: Tint = "#94784a", COPPER: Tint = "#87573f";
const WAX: Look = { cell: PLAIN, tint: "#d9c69c", rough: 0.5, vary: 0.05 }, CLAY: Look = { cell: PLAIN, tint: "#7b4a30", rough: 0.55 }, GLAZE: Look = { cell: PLAIN, tint: "#4d5a45", rough: 0.24 };
/** boards darken and dull toward the rim, where hands and sleeves rub them */
const handled = (W: number, D: number) => (x: number, _y: number, z: number) => 0.78 + 0.27 * Math.min(1, Math.min(W / 2 - Math.abs(x), D / 2 - Math.abs(z)) / 0.14) + 0.07 * Math.sin(x * 5.1 + z * 9.7);

const candle = (k: Kit, x: number, y: number, z: number, h: number, r = 0.016) => {
  k.lathe("books", [x, y, z], [0, 1, 0], [[r * 1.25, 0], [r, 0.008], [r * 0.97, h * 0.8], [r * 1.12, h * 0.9], [r * 0.9, h], [r * 0.3, h - 0.006]], 8, WAX);
  k.lathe("glow", [x, y + h - 0.004, z], [0, 1, 0], [[0, 0], [0.0075, 0.012], [0.0055, 0.026], [0, 0.05]], 6, { tint: "#ffb04a", vary: 0 });
};
const candlestick = (k: Kit, x: number, y: number, z: number, h: number, wax = 0.1) => {
  k.lathe("metal", [x, y, z], [0, 1, 0], [[0.052, 0], [0.05, 0.008], [0.02, 0.018], [0.009, 0.035], [0.014, h * 0.45], [0.009, h * 0.6], [0.026, h - 0.012], [0.028, h], [0.016, h]], 10, { tint: BRASS });
  candle(k, x, y + h - 0.002, z, wax);
};
/** the head of a wooden peg or an iron nail, turned toward `axis` */
const peg = (k: Kit, at: V3, axis: V3, r = 0.009, tint: Tint = 0.42, slot: Slot = "wood") => k.lathe(slot, at, axis, [[r, -0.002], [r * 0.85, 0.003], [0, 0.004]], 5, { tint, vary: 0 });
/** iron ring or part of one; `flat` lays it down, otherwise it hangs facing z */
const ring = (k: Kit, slot: Slot, x: number, y: number, z: number, r: number, t: number, o: Look = {}, n = 8, arc = TAU, from = 0, flat = false) =>
  k.sheet(slot, n, 4, (u, v) => { const a = from + u * arc, b = v * TAU, q = r + (Math.cos(b) * t) / 2, h = (Math.sin(b) * t) / 2, c = Math.cos(a) * q, s = Math.sin(a) * q; return flat ? [x + c, y - h, z + s] : [x + c, y + s, z + h]; }, { vary: 0, ...o });
const turnedLeg = (k: Kit, x: number, y: number, z: number, h: number, r: number, square = 0.14) => {
  k.box("wood", r * 2.05, square, r * 2.05, x, y + h - square, z);
  const t = h - square;
  k.lathe("wood", [x, y, z], [0, 1, 0], [[r * 0.6, 0], [r * 0.95, 0.018], [r * 0.95, 0.05], [r * 0.55, 0.075], [r * 0.72, 0.11], [r * 0.98, t * 0.62], [r * 0.7, t * 0.8], [r * 0.6, t * 0.86], [r * 1.0, t * 0.9], [r * 1.0, t * 0.95], [r * 0.7, t]], 9);
};
/** boards that make a flat top whose upper face reaches `top` */
const boardTop = (k: Kit, W: number, D: number, top: number, t: number, tint: Tint = 1, x0 = 0, z0 = 0) => {
  const shade = handled(W, D);
  for (const { c, w } of k.split(D, Math.max(2, Math.round(D / 0.18)), 0.005))
    k.box("wood", W - k.rnd() * 0.014, t - k.rnd() * 0.004, w, x0 + k.jit(0.003), top - t, z0 + c, { seg: Math.max(3, Math.ceil(W / 0.7)), bevel: 0.007, tint, vary: 0.13, shade: (x, y, z) => shade(x - x0, y, z - z0) });
};
/** frame with a sunk panel, front at z */
const panel = (k: Kit, x: number, y: number, z: number, w: number, h: number, tint: number = 1, rail = 0.06) => {
  for (const s of [-1, 1]) { k.box("wood", rail, h, 0.026, x + s * (w - rail) / 2, y, z - 0.013, { tint }); k.box("wood", w - 2 * rail, rail, 0.024, x, y + (s < 0 ? 0 : h - rail), z - 0.013, { tint }); }
  k.box("wood", w - 2 * rail + 0.01, h - 2 * rail + 0.01, 0.012, x, y + rail - 0.005, z - 0.02, { tint: tint * 0.82, bevel: 0.002 });
  k.box("wood", w - 2 * rail - 0.05, h - 2 * rail - 0.05, 0.014, x, y + rail + 0.025, z - 0.014, { tint: tint * 0.95, bevel: 0.006 });
};

function table(k: Kit, W: number, H: number, D: number) {
  const t = Math.min(0.045, H * 0.09), under = H - t;
  boardTop(k, W, D, H, t);
  if (W > 2.6) { // long hall table on trestles
    const n = Math.max(2, Math.round(W / 2.1));
    for (let i = 0; i < n; i++) {
      const x = -W / 2 + 0.45 + (i * (W - 0.9)) / (n - 1), s = D * 0.36;
      k.box("wood", 0.09, 0.075, D * 0.86, x, under - 0.075, 0);
      for (const z of [-1, 1]) k.bar("wood", [x, 0.05, z * s], [x, under - 0.07, z * s * 0.62], 0.075, 0.12, { up: [0, 0, 1], bevel: 0.01 });
      k.box("wood", 0.095, 0.06, D * 0.84, x, 0, 0, { bevel: 0.012 });
      k.box("wood", 0.05, 0.08, D * 0.5, x, H * 0.38, 0);
      for (const z of [-1, 1]) peg(k, [x + 0.026, H * 0.38 + 0.04, z * D * 0.2], [1, 0, 0]);
    }
    k.box("wood", W - 0.7, 0.09, 0.045, 0, H * 0.38, 0, { seg: 3 });
  } else {
    const r = H > 0.6 ? 0.036 : 0.03, x = W / 2 - 0.09, z = D / 2 - 0.09, a = Math.min(0.1, H * 0.16);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      turnedLeg(k, sx * x, 0, sz * z, under, r, Math.min(0.15, H * 0.24));
      peg(k, [sx * x, under - a * 0.5, sz * (z + r)], [0, 0, sz]); peg(k, [sx * (x + r), under - a * 0.35, sz * z], [sx, 0, 0]);
    }
    for (const s of [-1, 1]) { k.box("wood", 2 * x - 0.06, a, 0.026, 0, under - a, s * z, { shade: () => 0.85 }); k.box("wood", 0.026, a, 2 * z - 0.06, s * x, under - a, 0, { shade: () => 0.85 }); }
    if (H > 0.6) { for (const s of [-1, 1]) k.box("wood", 0.034, 0.045, 2 * z - 0.04, s * x, 0.13, 0); k.box("wood", 2 * x - 0.02, 0.045, 0.036, 0, 0.13, 0); }
  }
  k.ao((_x, y, z) => (y > under - 0.004 ? 1 : 0.55 + 0.4 * Math.min(1, Math.max(Math.abs(z) / (D / 2), 1 - y / H))) * (0.75 + 0.25 * Math.min(1, y / 0.12)));
}
/** an earthen bowl, a turned cup and a board with bread for a laid table */
const tableware = (k: Kit, H: number, x: number, z: number) => {
  k.lathe("wood", [x, H, z], [0, 1, 0], [[0.045, 0, 0.8], [0.1, 0.03, 0.9], [0.118, 0.062, 1.15], [0.112, 0.064, 1.15], [0.09, 0.034, 0.6], [0, 0.018, 0.5]], 14, { tint: 1.15, rough: 0.5 });
  k.lathe("wood", [x + 0.24, H, z - 0.1], [0, 1, 0], [[0.032, 0], [0.03, 0.012], [0.037, 0.09], [0.034, 0.091, 0.8], [0.028, 0.03, 0.3], [0, 0.028, 0.3]], 10, { tint: 0.8 });
};

function desk(k: Kit, W: number, H: number, D: number) {
  const pw = Math.min(0.42, W * 0.28), px = W / 2 - pw / 2 - 0.05, under = H - 0.042, front = D / 2 - 0.05;
  boardTop(k, W, D, H, 0.042);
  for (const s of [-1, 1]) { turnedLeg(k, -W / 2 + 0.09, 0, s * (D / 2 - 0.09), under, 0.034); k.box("wood", pw, under - 0.05, 0.02, px, 0.05, s * (front - 0.026), { tint: s > 0 ? 0.35 : 0.9 }); k.box("wood", 0.022, under - 0.05, 2 * front, px + s * (pw / 2 - 0.011), 0.05, 0); }
  k.box("wood", 0.034, 0.045, D - 0.2, -W / 2 + 0.09, 0.13, 0);
  k.box("wood", pw + 0.03, 0.05, D - 0.06, px, 0, 0, { tint: 0.7 });
  k.box("wood", W - pw - 0.2, 0.09, 0.024, -pw / 2, under - 0.09, front - 0.04); k.box("wood", W - pw - 0.2, 0.09, 0.024, -pw / 2, under - 0.09, -front + 0.04);
  const dh = (under - 0.07) / 3;
  for (let i = 0; i < 3; i++) {
    const y = 0.06 + i * dh;
    k.box("wood", pw - 0.05, dh - 0.014, 0.024, px, y, front - 0.006, { bevel: 0.008 }); k.box("wood", pw - 0.13, dh - 0.08, 0.01, px, y + 0.033, front + 0.008, { tint: 0.86, bevel: 0.004 });
    peg(k, [px, y + dh * 0.62, front + 0.013], [0, 0, 1], 0.016, BRASS, "metal"); ring(k, "metal", px, y + dh * 0.62 - 0.024, front + 0.022, 0.022, 0.006, { tint: BRASS }, 6);
  }
  k.ao((_x, y, z) => (y > under - 0.004 ? 1 : 0.72 + 0.28 * Math.min(1, Math.abs(z) / front)) * (0.75 + 0.25 * Math.min(1, y / 0.12)));
  openBook(k, -W * 0.12, H, D * 0.06, 0.36);
  paper(k, W * 0.16, H + 0.0015, D * 0.12, 0.2, 0.27, 0.3, CHART); paper(k, W * 0.2, H + 0.003, D * 0.02, 0.18, 0.25, -0.22, PARCHMENT);
  k.lathe("books", [W * 0.07, H, -D * 0.26], [0, 1, 0], [[0.03, 0], [0.036, 0.012], [0.034, 0.036], [0.014, 0.046], [0.018, 0.054], [0.01, 0.05]], 10, { cell: PLAIN, tint: "#1d2630", rough: 0.2 });
  k.bar("books", [W * 0.07, H + 0.04, -D * 0.26], [W * 0.07 + 0.09, H + 0.25, -D * 0.3], 0.028, 0.003, { cell: PLAIN, tint: "#cfc4ae", up: [0, 0, 1], bevel: 0.001, seg: 4, shape: (t) => [t < 0.3 ? 0.14 : Math.sin(Math.min(1, (t - 0.2) * 1.2) * 2.7) + 0.05, 1, 0, t * t * 0.03] });
  candlestick(k, -W * 0.39, H, -D * 0.24, 0.1, 0.075);
  let y = H;
  for (const [i, w] of [0.24, 0.21].entries()) y = lying(k, W * 0.34, y, -D * 0.12, w, 0.045 + i * 0.01, 0.16, 7 + i * 5);
}
/** two bowed leaves of a book lying open */
const openBook = (k: Kit, x: number, y: number, z: number, w: number) => {
  k.box("books", w + 0.02, 0.008, w * 0.72, x, y, z, { cell: COVERS[0], bevel: 0.003 });
  for (const s of [-1, 1]) k.sheet("books", 6, 1, (u, v) => { const t = s < 0 ? 1 - u : u; return [x + s * t * (w / 2), y + 0.01 + 0.026 * Math.sin(Math.min(1, t * 1.5) * Math.PI * 0.72) * (1 - t * 0.45), z + w * 0.34 * (1 - 2 * v)]; }, { cell: PARCHMENT, tint: 1.08, rough: 0.85, k: (u) => 0.66 + 0.34 * Math.min(1, (s < 0 ? 1 - u : u) * 3) });
  for (const s of [-1, 1]) k.box("books", w / 2, 0.011, 0.004, x + s * w / 4, y + 0.007, z + w * 0.34, { cell: PAGES, bevel: 0.001 });
};
const paper = (k: Kit, x: number, y: number, z: number, w: number, h: number, turn: number, cell: typeof CHART) => {
  const c = Math.cos(turn), s = Math.sin(turn);
  k.sheet("books", 4, 4, (u, v) => { const a = (u - 0.5) * w, b = (0.5 - v) * h, curl = Math.max(0, Math.hypot(u - 0.9, v - 0.95) < 0.45 ? 0.45 - Math.hypot(u - 0.9, v - 0.95) : 0); return [x + a * c + b * s, y + curl * curl * 0.12, z - a * s + b * c]; }, { cell, rough: 0.9 });
};
/** a book lying flat with its spine to the front; returns the height of its top */
const lying = (k: Kit, x: number, y: number, z: number, w: number, h: number, d: number, i: number) => {
  const c = COVERS[i % 4]!, wob = k.jit(0.012);
  const l = x + wob - w / 2, r = l + w, b = z - d / 2, f = z + d / 2, white: [number, number, number] = [1, 1, 1];
  k.quad("books", [[l, y + h, f], [r, y + h, f], [r, y + h, b], [l, y + h, b]], [0, 1, 0], c, white, 0.6);
  k.quad("books", [[r - 0.004, y, f], [r - 0.004, y, b], [r - 0.004, y + h, b], [r - 0.004, y + h, f]], [1, 0, 0], PAGES, white, 0.9); k.quad("books", [[l + 0.004, y, b], [l + 0.004, y, f], [l + 0.004, y + h, f], [l + 0.004, y + h, b]], [-1, 0, 0], PAGES, white, 0.9);
  const sp = spineCell(i % SPINES);
  k.quad("books", [[l, y + h, f], [l, y, f], [r, y, f], [r, y + h, f]], [0, 0, 1], sp, [1, 1, 1], 0.55);
  return y + h;
};

function chair(k: Kit, W: number, H: number, D: number) {
  const x = W / 2 - 0.03, front = D / 2 - 0.03, back = -D / 2 + 0.055, top = H + 0.5;
  // back posts bend away from the sitter
  const lean = (y: number) => back - 0.052 * Math.max(0, (y - H * 0.8) / (top - H * 0.8)) ** 1.3;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) { const y0 = (top * i) / 4, y1 = (top * (i + 1)) / 4; k.lathe("wood", [s * x, y0, lean(y0)], [0, y1 - y0, lean(y1) - lean(y0)], [[0.02 - i * 0.0012, 0], [0.0195 - i * 0.0012, (y1 - y0) * 1.002]], 7, { vary: 0.03 }); }
    k.lathe("wood", [s * x, top, lean(top)], [0, 1, -0.15], [[0.014, 0], [0.01, 0.01], [0.02, 0.026], [0.016, 0.042], [0, 0.052]], 7);
    k.lathe("wood", [s * x, 0, front], [0, 1, 0], [[0.013, 0], [0.018, 0.02], [0.013, 0.05], [0.021, H * 0.45], [0.017, H * 0.72], [0.022, H * 0.76], [0.022, H - 0.02], [0.016, H + 0.006], [0, H + 0.01]], 7);
    for (const y of [0.14, 0.27]) k.lathe("wood", [s * x, y, back], [0, 0, 1], [[0.008, 0], [0.0125, (front - back) / 2], [0.008, front - back]], 5);
  }
  for (const [y, z] of [[0.17, front], [0.3, front], [0.2, back]] as const) k.lathe("wood", [-x, y, z], [1, 0, 0], [[0.008, 0], [0.0135, x], [0.008, 2 * x]], 5);
  for (const [i, y] of [0.14, 0.26, 0.385].entries()) k.bar("wood", [-x, H + y, lean(H + y)], [x, H + y, lean(H + y)], 0.012, 0.055 + i * 0.012, { seg: 5, bevel: 0.003, shape: (t) => [1, 1 + 0.22 * Math.sin(t * Math.PI), Math.sin(t * Math.PI) * 0.02, 0] });
  // rush seat: cords wound corner to corner, dipping where people sit
  const r = 0.017, hx = x + 0.004, hz = (front - back) / 2 + 0.004, cz = (front + back) / 2, cords = 9, straw = { tint: [1.0, 0.88, 0.55] as [number, number, number], rough: 0.85, vary: 0.02 };
  for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) k.sheet("wood", 2, cords * 2, (u, v) => {
    const out = 1 - v * 0.985, side = (u - 0.5) * 2 * out, ridge = (Math.round(v * cords * 2) % 2) * 0.0045, y = H - 0.004 + ridge - 0.024 * (1 - out * out) - (v === 0 ? r * 1.6 : 0);
    return dz ? [side * hx * dz, y, cz + dz * out * hz] : [dx * out * hx, y, cz - side * hz * dx];
  }, { ...straw, metres: [0.42, 0.9], k: (_u, v) => (Math.round(v * cords * 2) % 2 ? 1.05 : 0.6) });
  k.ao((_x, y) => 0.7 + 0.3 * Math.min(1, y / 0.14));
}
function bench(k: Kit, W: number, H: number, D: number, back = false) {
  const n = Math.max(2, Math.round(W / 1.9) + 1), t = 0.045, x0 = W / 2 - Math.min(0.28, W * 0.14);
  const seatD = back ? D - 0.1 : D, z0 = back ? 0.05 : 0;
  boardTop(k, W, seatD, H, t, 1, 0, z0);
  for (let i = 0; i < n; i++) {
    const x = -x0 + (2 * x0 * i) / (n - 1);
    if (back) k.box("wood", 0.045, H - t, D - 0.03, x, 0, 0, { bevel: 0.008 });
    else for (const s of [-1, 1]) k.bar("wood", [x, 0, s * (D / 2 - 0.035)], [x, H - t, s * (D / 2 - 0.1)], 0.07, 0.05, { up: [0, 0, 1], bevel: 0.01, shape: (q) => [1 + q * 0.3, 1 + q * 0.2] });
    if (!back) { k.box("wood", 0.09, 0.05, D - 0.1, x, H - t - 0.05, 0); peg(k, [x, H - 0.001, D * 0.27], [0, 1, 0], 0.015); peg(k, [x, H - 0.001, -D * 0.27], [0, 1, 0], 0.015); }
  }
  k.box("wood", 2 * x0, 0.075, 0.035, 0, H * 0.4, z0, { seg: 2 });
  if (back) {
    const z = -D / 2 + 0.035, bays = Math.max(2, Math.round(W / 0.85)), bw = (W - 0.1) / bays;
    for (const s of [-1, 1]) { // shaped ends with an armrest
      k.box("wood", 0.05, H + 0.6, 0.07, s * (W / 2 - 0.025), 0, z + 0.005, { bevel: 0.01 }); k.box("wood", 0.05, 0.05, D - 0.05, s * (W / 2 - 0.025), H + 0.24, 0.02, { bevel: 0.014 });
      k.lathe("wood", [s * (W / 2 - 0.025), H, D / 2 - 0.05], [0, 1, 0], [[0.02, 0], [0.012, 0.05], [0.024, 0.13], [0.014, 0.2], [0.02, 0.245]], 8); k.lathe("wood", [s * (W / 2 - 0.025), H + 0.6, z + 0.005], [0, 1, 0], [[0.028, 0], [0.016, 0.014], [0.034, 0.05], [0.02, 0.085], [0, 0.1]], 8);
    }
    for (let i = 0; i < bays; i++) panel(k, -W / 2 + 0.05 + bw * (i + 0.5), H + 0.02, z + 0.018, bw - 0.004, 0.5);
    k.box("wood", W - 0.1, 0.045, 0.075, 0, H + 0.52, z + 0.015, { bevel: 0.012, seg: 3 });
  }
  k.ao((_x, y) => (y > H - t - 0.004 ? 1 : 0.62) * (0.75 + 0.25 * Math.min(1, y / 0.12)));
}

/** a shelf row: books of every height and thickness, some leaning, gaps, lying stacks, scrolls, jars and boxes */
function row(k: Kit, x0: number, x1: number, y: number, space: number, back: number, depth: number, grand: boolean) {
  const front = back + depth, tall = Math.min(0.36, space - 0.035), shade = (_x: number, py: number, pz: number) => (0.42 + 0.58 * Math.min(1, Math.max(0, (pz - back) / depth))) * (1 - 0.4 * Math.min(1, Math.max(0, (py - y) / space)) ** 2);
  type Book = { x: number; w: number; h: number; d: number; lean: number; i: number };
  let x = x0 + 0.006, lean = 0, books: Book[] = [];
  const flush = () => {
    books.forEach((b, q) => {
      const s = Math.sin(b.lean), c = Math.cos(b.lean), z1 = back + b.d, z0 = Math.max(back, z1 - 0.2), r = b.w * 0.22, warm = 0.8 + k.rnd() * 0.42, tint: [number, number, number] = [warm, warm * (0.94 + k.rnd() * 0.08), warm * (0.9 + k.rnd() * 0.12)], u = spineCell(b.i), cover = COVERS[b.i % 4]!;
      const at = (a: number, h: number, z: number): V3 => [b.x + a * c + h * s, y + h * c, z], near = grand ? z1 : z1 - r;
      const quad = (a: number, za: number, e: number, ze: number, u0: number, u1: number, na: V3, ne: V3) => k.quad("books", [at(a, 0, za), at(e, 0, ze), at(e, b.h, ze), at(a, b.h, za)], [na, ne, ne, na], [u[0] + u0 * u[2], u[1], (u1 - u0) * u[2], u[3]], tint, 0.58, shade);
      if (grand) k.quad("books", [at(0, 0, z1), at(b.w, 0, z1), at(b.w, b.h, z1), at(0, b.h, z1)], [[-0.6, 0, 0.8], [0.6, 0, 0.8], [0.6, 0, 0.8], [-0.6, 0, 0.8]], u, tint, 0.58, shade);
      else { quad(0, near, b.w * 0.25, z1, 0, 0.22, [-0.85, 0, 0.5], [-0.25, 0, 0.97]); quad(b.w * 0.25, z1, b.w * 0.75, z1, 0.22, 0.78, [-0.25, 0, 0.97], [0.25, 0, 0.97]); quad(b.w * 0.75, z1, b.w, near, 0.78, 1, [0.25, 0, 0.97], [0.85, 0, 0.5]); }
      if (y < 1.7) k.quad("books", [at(0, b.h, near), at(b.w, b.h, near), at(b.w, b.h, z0), at(0, b.h, z0)], [0, 1, 0], PAGES, [1, 1, 1], 0.9, shade);
      const prev = books[q - 1], next = books[q + 1];
      if (!prev || prev.h < b.h || prev.d < b.d || prev.lean !== b.lean) k.quad("books", [at(0, 0, z0), at(0, 0, near), at(0, b.h, near), at(0, b.h, z0)], [-1, 0, 0], cover, tint, 0.6, shade);
      if (!next || next.h < b.h || next.d < b.d || next.lean !== b.lean) k.quad("books", [at(b.w, 0, near), at(b.w, 0, z0), at(b.w, b.h, z0), at(b.w, b.h, near)], [1, 0, 0], cover, tint, 0.6, shade);
    });
    books = [];
  };
  while (x < x1 - 0.05) {
    const left = x1 - x, pick = k.rnd();
    if (pick < (grand ? 0.018 : 0.028) && left > 0.34) { // a stack lying down, sometimes with a jar beside it
      flush(); lean = 0;
      let top = y; const w = 0.22 + k.rnd() * 0.06, n = 2 + Math.floor(k.rnd() * 3);
      for (let i = 0; i < n && top < y + space - 0.1; i++) top = lying(k, x + 0.02 + w / 2, top, back + depth * 0.52, w - i * 0.015, 0.035 + k.rnd() * 0.03, Math.min(depth - 0.03, 0.19), Math.floor(k.rnd() * SPINES));
      x += w + 0.05;
    } else if (pick < (grand ? 0.024 : 0.05) && left > 0.3) { // scrolls, ends to the front
      flush(); lean = 0;
      for (const [sx, sy] of [[0.035, 0.03], [0.1, 0.032], [0.163, 0.029], [0.067, 0.086], [0.132, 0.088]] as const) if (sy < space - 0.05) k.lathe("books", [x + sx, y + sy, back + 0.02], [k.jit(0.05), 0, 1], [[0.03, 0], [0.029, depth - 0.05 - k.rnd() * 0.05], [0.02, depth - 0.046, 0.5], [0.006, depth - 0.06, 0.3]], 7, { cell: PLAIN, tint: "#bda577", rough: 0.9, vary: 0.12, shade });
      x += 0.21;
    } else if (pick < (grand ? 0.034 : 0.068) && left > 0.2 && depth > 0.2) {
      flush(); lean = 0;
      const h = Math.min(space - 0.06, 0.2);
      k.lathe("books", [x + 0.08, y, front - 0.1], [0, 1, 0], [[0.045, 0], [0.066, h * 0.3], [0.064, h * 0.55], [0.034, h * 0.8], [0.034, h * 0.9], [0.044, h], [0.03, h, 0.3], [0.02, h * 0.85, 0.1]], 12, { ...(k.rnd() < 0.5 ? CLAY : GLAZE), shade });
      x += 0.17;
    } else if (pick < 0.12) { flush(); x += 0.05 + k.rnd() * 0.1; lean = k.rnd() < 0.7 ? -(0.1 + k.rnd() * 0.16) : 0; if (lean) x += tall * 0.8 * Math.sin(-lean); }
    else {
      const w = Math.min(left - 0.012, (0.022 + k.rnd() ** 1.6 * 0.05) * (grand ? 1.7 : 1.15)), h = tall * (0.62 + k.rnd() * 0.38);
      if (w < 0.016) break;
      books.push({ x, w, h, d: Math.min(depth - 0.012, 0.15 + k.rnd() * 0.08), lean, i: Math.floor(k.rnd() * SPINES) });
      x += w / Math.cos(lean) + 0.0015;
      if (lean && k.rnd() < 0.45) { lean = 0; x += 0.012; flush(); }
    }
  }
  flush();
}
function bookshelf(k: Kit, W: number, H: number, D: number) {
  const bays = Math.max(1, Math.round(W / 1.25)), t = 0.04, foot = 0.11, crown = 0.09, inner = W - 0.06, bw = inner / bays, back = -D / 2 + 0.02, face = D / 2 - 0.03;
  const grand = W > 2.4, rows = Math.max(3, Math.round((H - foot - crown) / (grand ? 0.46 : 0.4))), gap = (H - foot - crown) / rows, dim = (_x: number, _y: number, z: number) => 0.45 + 0.55 * Math.min(1, Math.max(0, (z - back) / (face - back)));
  for (const { c, w } of k.split(inner, Math.max(3, Math.round(W / 0.3)), 0)) k.box("wood", w, H - 0.1, 0.014, c, 0.05, -D / 2 + 0.008, { tint: 0.45, bevel: 0.002 });
  for (let i = 0; i <= bays; i++) {
    const x = -inner / 2 + i * bw;
    k.box("wood", i % bays ? 0.03 : t, H - 0.05, D - 0.05, x + (i === 0 ? t / 2 : i === bays ? -t / 2 : 0), 0, -0.012, { shade: dim }); k.box("wood", i % bays ? 0.045 : 0.06, H - 0.1, 0.022, x + (i === 0 ? 0.03 : i === bays ? -0.03 : 0), 0.05, face, { bevel: 0.007 });
  }
  k.box("wood", W - 0.03, foot, D - 0.03, 0, 0, 0, { bevel: 0.012, seg: 2 }); k.box("wood", inner, 0.012, D - 0.07, 0, H - crown - 0.01, -0.01, { tint: 0.25 });
  k.box("wood", W - 0.04, crown * 0.55, D - 0.04, 0, H - crown, 0, { bevel: 0.01, seg: 2 }); k.box("wood", W, crown * 0.5, D, 0, H - crown * 0.5, 0, { bevel: 0.018, seg: 2 });
  for (let b = 0; b < bays; b++) for (let r = 0; r < rows; r++) {
    const x0 = -inner / 2 + b * bw + (b ? 0.018 : t), x1 = -inner / 2 + (b + 1) * bw - (b < bays - 1 ? 0.018 : t), y = foot + r * gap, sag = 0.007;
    if (r) k.bar("wood", [x0 - 0.004, y - 0.013, -0.01], [x1 + 0.004, y - 0.013, -0.01], D - 0.06, 0.026, { seg: grand ? 1 : 3, bevel: 0.005, shape: (q) => [1, 1, 0, -sag * Math.sin(q * Math.PI)], shade: (x, py, z) => dim(x, py, z) * (py < y - 0.018 ? 0.4 : 1) });
    row(k, x0, x1, y - (r ? sag * 0.5 : 0), gap - 0.026, back, D - 0.075, grand);
  }
}

/** wool or linen spread over a bed: falls down both sides, wrinkled, with a thick turned hem at the head */
const spread = (k: Kit, slot: Slot, z0: number, z1: number, halfW: number, y: number, drop: number, lift: number, o: { nu: number; nv: number; tint?: Tint; ruck: number; seed: number }) =>
  k.sheet(slot, o.nu, o.nv, (u, v) => {
    const a = (u - 0.5) * 2, reach = halfW + drop, s = Math.abs(a) * reach, over = Math.max(0, s - halfW + 0.045), z = z0 + (z1 - z0) * v, bend = Math.min(1, over / 0.09);
    const w = o.ruck * (Math.sin(a * 5 + z * 7.3 + o.seed) * 0.5 + Math.sin(a * 11 - z * 5.1 + o.seed * 2) * 0.32 + Math.sin(z * 15 + a * 3) * 0.2) * (1 - bend * 0.6), hem = Math.exp(-((v / 0.05) ** 2)) * 0.012;
    const hang = Math.max(0, over - 0.07), ripple = bend * Math.sin(z * 17 + o.seed + a * 2) * 0.007;
    return [Math.sign(a) * (Math.min(s, halfW - 0.045 + 0.05 * Math.sin(bend * 1.57)) + ripple), y + lift + w + hem - 0.022 * (1 - (Math.min(s, halfW) / halfW) ** 2) - 0.045 * (1 - Math.cos(bend * 1.57)) - hang, z + Math.sin(a * 4 + o.seed) * 0.012 * (1 - v)];
  }, { metres: [2 * (halfW + drop), z1 - z0], tint: o.tint, flip: true, k: (u, v) => { const a = Math.abs(u - 0.5) * 2, z = z0 + (z1 - z0) * v, dip = Math.sin((u - 0.5) * 10 + z * 7.3 + o.seed) * 0.5 + Math.sin((u - 0.5) * 22 - z * 5.1 + o.seed * 2) * 0.4; const band = o.nv > 20 && (Math.abs(v - 0.2) < 0.03 || Math.abs(v - 0.3) < 0.012) ? 0.55 : 1; return (0.88 + dip * 0.2) * (a > 0.86 ? 0.82 : 1) * band; } });
const pillow = (k: Kit, x: number, y: number, z: number, w: number, d: number, h: number, slot: Slot = "linen", tint: Tint = 1) => {
  const turn = k.jit(0.06), s0 = k.rnd() * 6;
  k.sheet(slot, 16, 10, (u, v) => {
    const a = u * TAU, b = (v - 0.5) * Math.PI, sq = (q: number, p: number) => Math.sign(q) * Math.abs(q) ** p, rad = Math.cos(b) ** 0.55, px = sq(Math.cos(a), 0.5) * rad * (w / 2), pz = sq(Math.sin(a), 0.5) * rad * (d / 2);
    const rim = Math.min(1, Math.hypot(px / (w / 2), pz / (d / 2)) / 1.3), dent = v > 0.5 ? 0.38 * Math.exp(-((px / (w * 0.24)) ** 2) - (pz / (d * 0.3)) ** 2) : 0;
    const tuck = 0.012 * Math.sin(a * 9 + s0) * rim;
    return [x + px + pz * turn, y + h * 0.5 + Math.sin(b) * h * 0.5 * (1 - dent) * (1 - rim ** 4 * 0.45) + tuck, z + pz - px * turn];
  }, { metres: [w * 2, d], flip: true, tint, k: (u, v) => 0.8 + 0.22 * v + 0.05 * Math.sin(u * 40 + s0) });
};
function bed(k: Kit, W: number, H: number, D: number) {
  const x = W / 2 - 0.05, head = -D / 2 + 0.05, foot = D / 2 - 0.05, rail = H - 0.2, top = H - 0.035;
  for (const s of [-1, 1]) {
    k.box("wood", 0.085, H + 0.4, 0.085, s * x, 0, head, { bevel: 0.012 }); k.box("wood", 0.085, H + 0.06, 0.085, s * x, 0, foot, { bevel: 0.012 });
    for (const [y, z] of [[H + 0.4, head], [H + 0.06, foot]] as const) k.lathe("wood", [s * x, y, z], [0, 1, 0], [[0.03, 0], [0.018, 0.012], [0.04, 0.045], [0.036, 0.065], [0.014, 0.088], [0, 0.098]], 9);
    k.box("wood", 0.045, 0.15, foot - head - 0.08, s * (x - 0.02), rail - 0.02, 0, { seg: 3 });
    peg(k, [s * x, rail + 0.05, head + 0.043], [0, 0, 1], 0.012); peg(k, [s * x, rail + 0.05, foot + 0.043], [0, 0, 1], 0.012);
  }
  const boards = Math.max(4, Math.round((2 * x - 0.08) / 0.22));
  for (const { c, w } of k.split(2 * x - 0.08, boards)) k.box("wood", w, 0.5, 0.026, c, H - 0.16, head, { bevel: 0.005 });
  // a curved top rail over the headboard, a plain one at the foot
  k.bar("wood", [-x + 0.04, H + 0.35, head], [x - 0.04, H + 0.35, head], 0.05, 0.07, { seg: 8, bevel: 0.014, shape: (t) => [1, 1 + 0.25 * Math.sin(t * Math.PI), 0, 0.075 * Math.sin(t * Math.PI) ** 1.5] });
  k.box("wood", 2 * x - 0.08, 0.05, 0.05, 0, H - 0.17, head + 0.004);
  for (const [y, h] of [[rail - 0.03, 0.17], [H - 0.02, 0.06]] as const) k.box("wood", 2 * x - 0.08, h, 0.035, 0, y, foot, { seg: 2, bevel: 0.01 });
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) k.box("wood", 0.05, 0.09, 0.02, s * (0.18 + i * 0.36) * W * 0.5, rail + 0.13, foot);
  k.ao((_x, y) => 0.68 + 0.32 * Math.min(1, y / 0.2));
  // straw tick with a sag down the middle, sheet, blanket, a folded wool cover and dented pillows
  const half = x - 0.05, z0 = head + 0.03, z1 = foot - 0.03;
  k.sheet("linen", 14, 8, (u, v) => { const a = u * 2 - 1, r = 1 - Math.abs(a) ** 5, q = 1 - Math.abs(v * 2 - 1) ** 9; return [a * half, rail + 0.03 + (top - 0.02 - rail) * Math.max(0, Math.min(r, q)) ** 0.5 - 0.02 * (1 - a * a), z0 + (z1 - z0) * v]; }, { flip: true, metres: [W, D], tint: 0.86 });
  const cover = z0 + Math.min(0.62, D * 0.3), fold = Math.min(0.5, D * 0.24);
  spread(k, "fabric", cover, z1 - 0.005, half - 0.005, top, 0.1, 0.046, { nu: 22, nv: 24, ruck: 0.019, seed: 1 });
  spread(k, "linen", cover - 0.05, cover + 0.15, half - 0.004, top, 0.085, 0.062, { nu: 22, nv: 5, ruck: 0.007, seed: 1.4 });
  for (let i = 0; i < 2; i++) spread(k, "linen", z1 - fold - 0.02 + i * 0.03, z1 - 0.03 - i * 0.02, half - 0.015 - i * 0.006, top, 0.05 - i * 0.02, 0.078 + i * 0.022, { nu: 14, nv: 5, ruck: 0.005, seed: 3 + i, tint: "#8b857b" });
  const n = W > 1.3 ? 2 : 1, pw = Math.min(0.72, (W - 0.24) / n);
  for (let i = 0; i < n; i++) pillow(k, (i - (n - 1) / 2) * (pw + 0.015) + k.jit(0.01), top - 0.03, z0 + 0.27, pw, Math.min(0.42, D * 0.26), 0.15);
}
function bunk(k: Kit, W: number, H: number, D: number) {
  // the long side runs along z like every bed; a caller may hand us the box either way round
  const long = W > D, L = long ? W : D, S = long ? D : W, at = (s: number, y: number, l: number): V3 => (long ? [l, y, -s] : [s, y, l]);
  const post = 0.075, ps = S / 2 - post / 2, pl = L / 2 - post / 2, tiers = [0.24, H * 0.58];
  for (const s of [-1, 1]) for (const l of [-1, 1]) { k.bar("wood", at(s * ps, 0, l * pl), at(s * ps, H - 0.03, l * pl), post, post, { bevel: 0.01 }); k.lathe("wood", at(s * ps, H - 0.03, l * pl), [0, 1, 0], [[0.036, 0], [0.03, 0.02], [0, 0.03]], 8); }
  for (const y of tiers) {
    for (const s of [-1, 1]) { k.bar("wood", at(s * ps, y + 0.055, -pl), at(s * ps, y + 0.055, pl), 0.035, 0.11, { seg: 2 }); k.bar("wood", at(-ps, y + 0.055, s * pl), at(ps, y + 0.055, s * pl), 0.035, 0.11); }
    k.bar("wood", at(-ps, y + 0.36, -pl), at(ps, y + 0.36, -pl), 0.025, 0.16);
    const half = S / 2 - 0.06, p = (a: number, h: number, l: number) => at(a, h, l), top = y + 0.21, i = y > 0.5 ? 1 : 0;
    const cloth = (slot: Slot, l0: number, l1: number, h: number, ruck: number, wide: number, nv: number, tint: Tint) => k.sheet(slot, 12, nv, (u, v) => { const a = u * 2 - 1, l = l0 + (l1 - l0) * v, e = Math.max(Math.abs(a) ** 6, Math.max(0, l / (L / 2)) ** 24); return p(a * wide, h - e * 0.15 - 0.02 * (1 - a * a) + ruck * (Math.sin(a * 6 + l * 8 + i) + Math.sin(l * 15 - a * 9) * 0.5) * (1 - e), l); }, { flip: !long, metres: [S, l1 - l0], tint, k: (u, v) => 0.9 + 0.12 * Math.sin((u * 2 - 1) * 6 + (l0 + (l1 - l0) * v) * 8 + i) });
    cloth("linen", -L / 2 + 0.05, L / 2 - 0.05, top, 0.002, half, 2, 0.86); cloth("fabric", -L * 0.14, L / 2 - 0.045, top + 0.022, 0.009, half + 0.012, 14, 1); cloth("linen", -L * 0.17, -L * 0.1, top + 0.032, 0.005, half + 0.014, 3, 1);
    if (long) k.box("linen", 0.3, 0.09, S - 0.24, -L / 2 + 0.25, top - 0.02, 0, { bevel: 0.035 }); else pillow(k, 0, top - 0.025, -L / 2 + 0.26, S - 0.24, 0.32, 0.11);
  }
  // ladder at the foot of the open side
  for (const l of [0.5, 0.8]) k.bar("wood", at(S / 2 - 0.02, 0.0, pl * l), at(S / 2 - 0.02, tiers[1]! + 0.3, pl * l), 0.032, 0.036, { up: [0, 0, 1] });
  for (let r = 1; r < 5; r++) k.bar("wood", at(S / 2 - 0.02, r * 0.27, pl * 0.5), at(S / 2 - 0.02, r * 0.27, pl * 0.8), 0.026, 0.026, { shade: () => 0.82 });
  k.ao((_x, y) => 0.7 + 0.3 * Math.min(1, y / 0.2) - (y > tiers[0]! + 0.2 && y < tiers[1]! ? 0.14 : 0));
}

const strap = (k: Kit, x: number, y: number, z: number, len: number, dir: number) => {
  k.bar("metal", [x, y, z], [x + dir * len, y, z], 0.005, 0.034, { tint: IRON, bevel: 0.0015, seg: 3, shape: (t) => [1, 1 - 0.45 * t] });
  k.lathe("metal", [x + dir * len, y, z - 0.002], [0, 0, 1], [[0.02, 0], [0.018, 0.005], [0, 0.006]], 7, { tint: IRON });
  for (const t of [0.15, 0.75]) peg(k, [x + dir * len * t, y, z + 0.002], [0, 0, 1], 0.007, RUST, "metal");
};
function wardrobe(k: Kit, W: number, H: number, D: number) {
  const front = D / 2 - 0.045, foot = 0.12, body = H - foot - 0.09, doors = W > 1.9 ? 3 : 2, inner = W - 0.14, dw = inner / doors;
  for (const s of [-1, 1]) { for (const { c, w } of k.split(D - 0.09, 3)) k.box("wood", 0.024, body, w, s * (W / 2 - 0.042), foot, c); for (const z of [-1, 1]) k.lathe("wood", [s * (W / 2 - 0.09), 0, z * (D / 2 - 0.09)], [0, 1, 0], [[0.03, 0], [0.052, 0.03], [0.05, 0.07], [0.034, foot]], 10); k.box("wood", 0.06, body, 0.03, s * (W / 2 - 0.05), foot, front - 0.012, { bevel: 0.008 }); }
  k.box("wood", W - 0.08, body, 0.02, 0, foot, -D / 2 + 0.03, { tint: 0.6 });
  k.box("wood", W - 0.03, 0.07, D - 0.04, 0, foot - 0.02, 0, { bevel: 0.016, seg: 2 }); k.box("wood", W - 0.05, 0.05, D - 0.05, 0, H - 0.1, 0, { bevel: 0.012, seg: 2 }); k.box("wood", W, 0.055, D, 0, H - 0.055, 0, { bevel: 0.022, seg: 2 });
  k.box("wood", inner, body, 0.012, 0, foot, front - 0.034, { tint: 0.18 });
  for (let i = 0; i < doors; i++) {
    const x = -inner / 2 + dw * (i + 0.5), low = (body - 0.14) * 0.4, y = foot + 0.06;
    panel(k, x, y, front, dw - 0.008, low); panel(k, x, y + low + 0.002, front, dw - 0.008, body - 0.14 - low);
    const dir = i === doors - 1 ? -1 : 1, hinge = x - dir * (dw / 2 - 0.006);
    for (const h of [0.14, 0.86]) strap(k, hinge, y + (body - 0.14) * h, front + 0.004, dw * 0.55, dir);
    const hx = x + dir * (dw / 2 - 0.035); peg(k, [hx, foot + body * 0.5, front + 0.002], [0, 0, 1], 0.018, IRON, "metal"); ring(k, "metal", hx, foot + body * 0.5 - 0.03, front + 0.012, 0.028, 0.007, { tint: IRON }, 7);
  }
  k.ao((_x, y) => 0.66 + 0.34 * Math.min(1, y / 0.3));
}
function nightstand(k: Kit, W: number, H: number, D: number) {
  const x = W / 2 - 0.04, z = D / 2 - 0.04, under = H - 0.03;
  boardTop(k, W, D, H, 0.03);
  for (const sx of [-1, 1]) { for (const sz of [-1, 1]) k.box("wood", 0.045, under, 0.045, sx * x, 0, sz * z, { bevel: 0.008 }); k.box("wood", 0.016, under - 0.12, 2 * z - 0.04, sx * x, 0.12, 0); }
  k.box("wood", 2 * x - 0.04, under - 0.12, 0.014, 0, 0.12, -z, { tint: 0.7 }); k.box("wood", 2 * x, 0.02, 2 * z, 0, 0.12, 0); k.box("wood", 2 * x - 0.03, under - 0.14, 0.01, 0, 0.13, z - 0.03, { tint: 0.22 });
  k.box("wood", 2 * x - 0.055, 0.12, 0.02, 0, under - 0.135, z + 0.012, { bevel: 0.008 }); panel(k, 0, 0.145, z + 0.018, 2 * x - 0.055, under - 0.3, 1, 0.045);
  for (const y of [under - 0.075, under - 0.24]) { peg(k, [y > under - 0.1 ? 0 : x - 0.09, y, z + 0.022], [0, 0, 1], 0.013, IRON, "metal"); ring(k, "metal", y > under - 0.1 ? 0 : x - 0.09, y - 0.02, z + 0.028, 0.017, 0.005, { tint: IRON }, 6); }
  k.ao((_x, y) => 0.7 + 0.3 * Math.min(1, y / 0.16));
  candlestick(k, -W * 0.16, H, -D * 0.12, 0.11, 0.09); lying(k, W * 0.16, H, 0.02, 0.17, 0.035, 0.12, 9);
}
function counter(k: Kit, W: number, H: number, D: number) {
  const front = D / 2 - 0.045, t = 0.05, body = H - t, doors = Math.max(1, Math.round(W / 0.62)), dw = (W - 0.12) / doors;
  boardTop(k, W, D, H, t, 1.12);
  k.box("wood", W - 0.1, body - 0.06, 0.02, 0, 0.05, front - 0.04, { tint: 0.2 }); k.box("wood", W - 0.12, 0.07, D - 0.14, 0, 0, -0.01, { tint: 0.4, seg: 2 });
  for (const s of [-1, 1]) for (const { c, w } of k.split(D - 0.09, 3)) k.box("wood", 0.03, body - 0.05, w, s * (W / 2 - 0.035), 0.05, c);
  for (const { c, w } of k.split(W - 0.1, Math.round(W / 0.4))) k.box("wood", w, body - 0.05, 0.018, c, 0.05, -D / 2 + 0.04, { tint: 0.85 });
  k.box("wood", W - 0.06, 0.07, 0.035, 0, body - 0.07, front - 0.01, { seg: 3 }); k.box("wood", W - 0.06, 0.05, 0.035, 0, 0.05, front - 0.01, { seg: 3 });
  for (let i = 0; i <= doors; i++) k.box("wood", 0.05, body - 0.12, 0.03, -W / 2 + 0.06 + i * dw - (i === doors ? 0.005 : i ? 0 : -0.005), 0.06, front - 0.01);
  for (let i = 0; i < doors; i++) {
    const x = -W / 2 + 0.06 + dw * (i + 0.5), dir = i % 2 ? -1 : 1;
    panel(k, x, 0.105, front + 0.012, dw - 0.055, body - 0.185);
    for (const h of [0.22, 0.78]) strap(k, x - dir * (dw / 2 - 0.028), 0.105 + (body - 0.185) * h, front + 0.016, dw * 0.45, dir);
    peg(k, [x + dir * (dw / 2 - 0.065), H * 0.55, front + 0.013], [0, 0, 1], 0.014, IRON, "metal"); ring(k, "metal", x + dir * (dw / 2 - 0.065), H * 0.55 - 0.022, front + 0.022, 0.021, 0.006, { tint: IRON }, 6);
  }
  k.ao((_x, y) => (y > body - 0.003 ? 1 : 0.68 + 0.32 * Math.min(1, y / 0.25)));
  // what the cook left out: copper pot, glazed jug, board with a loaf, bowls
  const pot = -W * 0.3, bz = -D * 0.06;
  k.lathe("metal", [pot, H, bz], [0, 1, 0], [[0.09, 0], [0.125, 0.02], [0.13, 0.11], [0.118, 0.14], [0.128, 0.15], [0.12, 0.15, 0.6], [0.11, 0.04, 0.25], [0, 0.03, 0.2]], 16, { tint: COPPER, rough: 0.38 });
  for (const s of [-1, 1]) ring(k, "metal", pot + s * 0.128, H + 0.115, bz, 0.028, 0.008, { tint: IRON }, 5, Math.PI * 1.1, s > 0 ? -1.7 : 1.45);
  k.lathe("books", [-W * 0.08, H, -D * 0.2], [0, 1, 0], [[0.05, 0], [0.078, 0.06], [0.08, 0.11], [0.045, 0.19], [0.042, 0.22], [0.054, 0.245], [0.046, 0.245, 0.5], [0.03, 0.2, 0.2]], 14, GLAZE);
  k.bar("books", [-W * 0.08 + 0.044, H + 0.22, -D * 0.2], [-W * 0.08 + 0.074, H + 0.09, -D * 0.2], 0.014, 0.011, { ...GLAZE, seg: 4, up: [1, 0, 0], shape: (q) => [1, 1, 0, Math.sin(q * Math.PI) * 0.032] });
  k.box("wood", 0.36, 0.022, 0.22, W * 0.24, H, 0.03, { tint: 1.35, seg: 3, shade: (x, _y, z) => 0.8 + 0.25 * Math.min(1, Math.hypot(x - W * 0.24, z) * 6) });
  k.lathe("books", [W * 0.24 - 0.13, H + 0.056, 0.02], [1, 0, 0.12], [[0, 0], [0.028, 0.012], [0.05, 0.06], [0.054, 0.12], [0.047, 0.17], [0.024, 0.205], [0, 0.212]], 12, { cell: PLAIN, tint: "#94683c", rough: 0.85, squash: 0.72, shade: (x, y) => 0.62 + (y - H - 0.02) * 6 + 0.14 * Math.sin(x * 130) });
  k.lathe("books", [W * 0.42, H, -D * 0.16], [0, 1, 0], [[0.04, 0], [0.082, 0.035], [0.095, 0.06], [0.088, 0.061], [0.07, 0.035, 0.7], [0, 0.02, 0.6]], 14, CLAY);
}

/** courses of single stones between x0..x1 and y0..y1; `size` sets it back */
const STONES = ["#cfc4b2", "#b4ab9d", "#a69c8c", "#c2b196", "#9b958c", "#bcb4a8", "#a8967e"];
const courses = (k: Kit, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, block: number, o: BarLook = {}, size: (t: number) => [number, number] = () => [1, 1]) => {
  const n = Math.max(1, Math.round((y1 - y0) / (block * 0.62))), h = (y1 - y0) / n, cx = (x0 + x1) / 2, mortar: BarLook = { tint: "#7d7466", shade: o.shade, bevel: 0.002, vary: 0 };
  for (let r = 0; r < n; r++) {
    const [sw, sd] = size((r + 0.5) / n), w = (x1 - x0) * sw, front = z0 + (z1 - z0) * sd, y = y0 + r * h;
    k.box("stone", w - 0.03, h, front - z0 - 0.02, cx, y, (z0 + front) / 2 - 0.006, mortar);
    const count = Math.max(1, Math.round(w / block)), shift = r % 2 && count > 1 ? 0.5 : 0;
    let x = -w / 2;
    for (let i = 0; i < count + (shift ? 1 : 0); i++) {
      const bw = shift && (i === 0 || i === count) ? w / count / 2 : w / count, dz = k.rnd() * 0.012;
      k.box("stone", bw - 0.012, h - 0.012, front - z0 - dz, cx + x + bw / 2, y + 0.006, z0 + (front - z0 - dz) / 2, { bevel: 0.014 + k.rnd() * 0.008, tint: STONES[Math.floor(k.rnd() * STONES.length)]!, ...o });
      x += bw;
    }
  }
};
const logs = (k: Kit, y: number, z: number, w: number, r: number) => {
  for (const [i, [dx, dy, dz, turn]] of ([[-0.02, 0, -1.1, 0.06], [0.03, 0, 1.0, -0.09], [0, 1.55, -0.1, 0.28], [0.12, 1.35, 1.1, -0.5]] as const).entries()) {
    const len = w * (i < 2 ? 0.92 : 0.7), rr = r * (0.82 + k.rnd() * 0.3), a: V3 = [dx * w - len / 2, y + rr + dy * r, z + dz * r - turn * len * 0.5], n = 5;
    // charred bark in the middle, pale sawn ends
    k.lathe("wood", a, [1, 0.02 * i, turn], [[0, -0.002, 1.5], [rr * 0.9, 0, 1.3], ...Array.from({ length: n - 1 }, (_, q): [number, number, number] => [rr * (0.92 + k.rnd() * 0.16), (len * (q + 1)) / n, 0.28 + Math.abs((q + 1) / n - 0.5) * 0.9]), [rr * 0.9, len, 1.3], [0, len + 0.002, 1.5]], 7, { tint: [0.2, 0.17, 0.155], rough: 0.95 });
  }
};
const embers = (k: Kit, y: number, z: number, w: number, d: number, n: number) => {
  for (let i = 0; i < n; i++) { const s = 0.014 + k.rnd() * 0.026; k.lathe("glow", [k.jit(w / 2), y + k.rnd() * 0.02, z + k.jit(d / 2)], [k.jit(1), 0.6, k.jit(1)], [[0, 0], [s, s * 0.5], [s * 0.7, s * 1.2], [0, s * 1.5]], 5, { tint: (["#ff4a0c", "#ff7a1c", "#c22b06", "#ff9a34"] as const)[Math.floor(k.rnd() * 4)]!, vary: 0.3 }); }
};
function fireplace(k: Kit, W: number, H: number, D: number) {
  const jamb = Math.min(0.34, W * 0.2), open = Math.min(H * 0.48, 1.15), iw = W - 2 * jamb, z0 = -D / 2, z1 = D / 2, block = Math.max(0.24, Math.min(0.55, W / 5)), beam = Math.min(0.16, H * 0.07), mantel = open + block * 0.62 + 0.02, sooty = "#5a5048";
  const soot = (x: number, y: number, z: number) => (Math.abs(x) < iw / 2 + 0.03 && y > open - 0.02 && y < mantel + 0.1 ? 0.45 + Math.min(0.5, (y - open) * 1.6) : 1) * (0.8 + 0.2 * Math.min(1, y / 0.25)) * (z > z1 - 0.1 ? 1 : 0.8);
  // hearth flags, then jambs, lintel and the stones that carry the chimney
  for (const { c, w } of k.split(W, Math.max(2, Math.round(W / 0.42)), 0.008)) k.box("stone", w, 0.055, D, c, 0, 0, { bevel: 0.012, tint: STONES[Math.floor(k.rnd() * STONES.length)]!, shade: (x, _y, z) => (Math.abs(x) < iw / 2 && z < z1 - 0.2 ? 0.45 : 0.85) });
  for (const s of [-1, 1]) courses(k, s < 0 ? -W / 2 + 0.02 : iw / 2, s < 0 ? -iw / 2 : W / 2 - 0.02, 0.05, open, z0, z1 - 0.07, block, { shade: soot });
  const wedge = Math.max(5, Math.round(W / 0.24) | 1), vw = (W - 0.04) / wedge; // flat arch of standing stones with a key in the middle
  for (let i = 0; i < wedge; i++) { const c = -W / 2 + 0.02 + vw * (i + 0.5), key = i === (wedge - 1) / 2; k.bar("stone", [c, open - (key ? 0.03 : 0), z0 + (D - 0.06) / 2], [c * 1.012, mantel, z0 + (D - 0.06) / 2], vw - 0.008, D - (key ? 0.06 : 0.075), { up: [0, 0, 1], bevel: 0.012, tint: STONES[(i * 3) % STONES.length]!, shade: soot }); }
  courses(k, -W / 2 + 0.03, W / 2 - 0.03, mantel + beam, H - 0.07, z0, z1 - 0.1, block, {}, () => [0.94, 0.92]);
  k.box("stone", W, 0.07, D, 0, H - 0.07, 0, { tint: STONES[0]!, bevel: 0.018 });
  // shortcut: the limewashed breast ends at the ceilings we have (3.2 m rooms, 5.5 m castle halls); pass the storey height in if a house gets another one
  const ceiling = W > 2 ? 5.28 : 3.0; k.box("stone", W * 0.86, ceiling - H, D * 0.8, 0, H, z0 + D * 0.4, { tint: "#d6cab2", bevel: 0.03, seg: 4, shade: (x, y) => 0.72 + 0.28 * Math.min(1, (y - H) / 0.9) - 0.1 * Math.max(0, 1 - Math.abs(x) / (W * 0.3)) });
  // oak beam, adzed and smoke-dark at the lower edge
  k.box("wood", W, beam, D - 0.005, 0, mantel, 0, { seg: 6, bevel: 0.02, tint: 0.72, shade: (x, y) => 0.7 + 0.35 * Math.min(1, (y - mantel) / beam) + 0.06 * Math.sin(x * 19) });
  // firebox: black at the back, ash and embers on the floor
  k.box("stone", iw + 0.02, open + 0.04, 0.05, 0, 0.04, z0 + 0.03, { tint: sooty, vary: 0, shade: (x, y) => 0.2 + 0.16 * Math.min(1, Math.abs(x) / (iw / 2)) + 0.1 * (1 - y / open) });
  k.box("stone", iw, 0.03, D - 0.1, 0, open + 0.02, -0.03, { tint: 0.05, vary: 0 });
  for (const s of [-1, 1]) k.box("stone", 0.012, open, D - 0.16, s * (iw / 2 - 0.004), 0.05, -0.05, { tint: sooty, vary: 0, shade: (_x, y, z) => 0.24 + 0.5 * Math.min(1, Math.max(0, (z - z0) / D)) ** 2 + 0.05 * (1 - y / open) });
  const fz = -D * 0.08, fw = iw * 0.72, r = Math.min(0.065, iw * 0.08);
  k.sheet("stone", 14, 8, (u, v) => { const a = u * 2 - 1, b = v * 2 - 1, q = Math.max(0, 1 - a * a) * Math.max(0, 1 - b * b); return [a * iw * 0.46, 0.057 + q ** 0.6 * 0.05 + (q > 0 ? k.rnd() * 0.012 : 0), fz + b * D * 0.32]; }, { tint: "#8f8982", flip: true, vary: 0, k: () => 0.55 + k.rnd() * 0.5 });
  const g = 0.13; // iron grate on fire dogs
  for (const s of [-1, 1]) { const x = s * fw * 0.42; k.bar("metal", [x, g, fz - r * 2.6], [x, g, fz + r * 3], 0.018, 0.018, { tint: IRON, bevel: 0.004 }); k.bar("metal", [x, 0.05, fz + r * 3], [x, g + 0.17, fz + r * 3], 0.02, 0.02, { tint: IRON, bevel: 0.004 }); k.lathe("metal", [x, g + 0.17, fz + r * 3], [0, 1, 0], [[0.012, 0], [0.024, 0.018], [0.018, 0.038], [0, 0.046]], 8, { tint: IRON }); k.bar("metal", [x, 0.05, fz - r * 2.6], [x, g, fz - r * 2.6], 0.018, 0.018, { tint: IRON, bevel: 0.004 }); }
  for (let i = -2; i <= 2; i++) k.bar("metal", [-fw * 0.46, g + 0.012, fz + i * r * 0.95], [fw * 0.46, g + 0.012, fz + i * r * 0.95], 0.012, 0.012, { tint: IRON, bevel: 0.003 });
  logs(k, g + 0.018, fz, fw, r); embers(k, 0.085, fz, fw * 0.85, r * 5, 12); embers(k, g + 0.03, fz, fw * 0.6, r * 2.4, 6);
  const shelf = mantel + beam, edge = z1 - 0.05;
  for (const s of [-1, 1]) candlestick(k, s * W * 0.4, shelf, edge, 0.13, s < 0 ? 0.11 : 0.07);
}
function stove(k: Kit, W: number, H: number, D: number) {
  // cooking hearth: stone body with an arched fire mouth, iron plate, pot, kettle and flue
  const body = Math.min(H, 0.88), z1 = D / 2 - 0.02, mw = W * 0.5, my = body * 0.2, mh = body * 0.42, plate = 0.03, z0 = -D / 2, side = (W - mw) / 2, dim = (x: number, y: number, z: number) => (Math.abs(x) < mw / 2 + 0.05 && z > z1 - 0.12 && y > my + mh * 0.7 ? 0.62 : 1) * (0.75 + 0.25 * Math.min(1, y / 0.2));
  courses(k, -W / 2, W / 2, 0, my, z0, z1, 0.24, { shade: dim }); courses(k, -W / 2, W / 2, my + mh, body - plate, z0, z1, 0.24, { shade: dim });
  for (const s of [-1, 1]) courses(k, s < 0 ? -W / 2 : W / 2 - side, s < 0 ? -W / 2 + side : W / 2, my, my + mh, z0, z1, 0.22, { shade: dim });
  k.box("stone", mw + 0.02, mh + 0.02, 0.05, 0, my - 0.01, -0.06, { tint: "#4a423b", vary: 0, shade: () => 0.22 }); for (const s of [-1, 1]) k.box("stone", 0.01, mh, z1 + 0.06, s * mw / 2, my, (z1 - 0.06) / 2, { tint: "#4a423b", vary: 0, shade: (_x, _y, z) => 0.2 + Math.max(0, z / z1) * 0.35 });
  k.sheet("stone", 8, 5, (u, v) => { const q = Math.sin(u * Math.PI) * Math.sin(v * Math.PI); return [(u - 0.5) * mw, my + 0.004 + q * 0.035 + k.rnd() * 0.008, -0.04 + v * (z1 - 0.0)]; }, { flip: true, tint: "#8f8982", vary: 0, k: () => 0.5 + k.rnd() * 0.45 });
  embers(k, my + 0.035, z1 * 0.42, mw * 0.72, z1 * 0.6, 16);
  // iron mouth frame with its door standing open against the stones
  for (const s of [-1, 1]) k.box("metal", 0.024, mh, 0.018, s * (mw / 2 - 0.006), my, z1 + 0.006, { tint: IRON, bevel: 0.003 });
  k.bar("metal", [-mw / 2, my + mh - 0.02, z1 + 0.006], [mw / 2, my + mh - 0.02, z1 + 0.006], 0.018, 0.028, { tint: IRON, bevel: 0.003, seg: 6, shape: (t) => [1, 1, 0, -0.03 * (1 - Math.sin(t * Math.PI))] });
  k.box("metal", W, plate, D, 0, body - plate, 0, { tint: IRON, bevel: 0.006, rough: 0.55, seg: 2 });
  k.lathe("metal", [W * 0.2, body, D * 0.14], [0, 1, 0], [[0.115, 0], [0.11, 0.006], [0.1, 0.006, 0.4], [0, 0.007, 0.5]], 16, { tint: IRON });
  k.lathe("metal", [0, body, -D * 0.26], [0, 1, 0], [[0.1, 0], [0.1, 0.02], [0.078, 0.035], [0.076, 0.5], [0.084, 0.505], [0.084, 0.53], [0.075, 0.535], [0.074, Math.max(0.3, H - body) + 1.4]], 14, { tint: "#3d3a37", rough: 0.62 });
  const px = -W * 0.2, pz = D * 0.13; // cauldron with a lid
  for (let i = 0; i < 3; i++) { const a = i * 2.09 + 0.5; k.bar("metal", [px + Math.cos(a) * 0.085, body, pz + Math.sin(a) * 0.085], [px + Math.cos(a) * 0.075, body + 0.04, pz + Math.sin(a) * 0.075], 0.018, 0.018, { tint: IRON }); }
  k.lathe("metal", [px, body + 0.022, pz], [0, 1, 0], [[0, 0], [0.06, 0.006], [0.115, 0.05], [0.122, 0.1], [0.105, 0.145], [0.112, 0.158], [0.108, 0.162], [0.05, 0.185], [0.012, 0.19], [0.02, 0.205], [0, 0.216]], 16, { tint: "#35322f", rough: 0.6 });
  k.lathe("metal", [W * 0.2, body + 0.007, D * 0.14], [0, 1, 0], [[0.06, 0], [0.074, 0.02], [0.07, 0.075], [0.03, 0.105], [0.03, 0.112], [0.008, 0.118], [0.012, 0.13], [0, 0.136]], 14, { tint: COPPER, rough: 0.36 });
  k.bar("metal", [W * 0.2 + 0.06, body + 0.05, D * 0.14], [W * 0.2 + 0.11, body + 0.1, D * 0.14], 0.016, 0.016, { tint: COPPER, rough: 0.36, bevel: 0.005, shape: (t) => [1 - t * 0.45, 1 - t * 0.45] });
  ring(k, "metal", W * 0.2, body + 0.09, D * 0.14, 0.066, 0.008, { tint: IRON }, 7, Math.PI, 0);
}

function sofa(k: Kit, W: number, H: number, D: number) {
  // oak settle with loose stuffed cushions
  const seat = Math.min(0.36, H * 0.5), z = -D / 2 + 0.05, inner = W - 0.18, n = Math.max(2, Math.round(inner / 0.75)), cw = inner / n;
  for (const s of [-1, 1]) {
    const x = s * (W / 2 - 0.045);
    k.box("wood", 0.075, H + 0.22, 0.075, x, 0, z, { bevel: 0.012 }); turnedLeg(k, x, 0, D / 2 - 0.06, seat + 0.24, 0.036, 0.16); k.box("wood", 0.075, 0.045, D - 0.04, x, seat + 0.24, 0.01, { bevel: 0.016, seg: 2 });
    k.lathe("wood", [x, H + 0.22, z], [0, 1, 0], [[0.03, 0], [0.018, 0.012], [0.038, 0.045], [0.018, 0.08], [0, 0.09]], 9); for (let i = 0; i < 3; i++) k.lathe("wood", [x, seat, -D * 0.22 + i * D * 0.2], [0, 1, 0], [[0.013, 0], [0.02, 0.1], [0.012, 0.24]], 6);
    k.box("wood", 0.04, 0.09, D - 0.14, x, seat - 0.09, 0);
  }
  for (const q of [-1, 1]) k.box("wood", inner + 0.04, 0.1, 0.035, 0, seat - 0.1, q * (D / 2 - 0.06), { seg: 3 });
  boardTop(k, inner + 0.03, D - 0.12, seat, 0.025);
  for (let i = 0; i < n; i++) panel(k, -inner / 2 + cw * (i + 0.5), seat + 0.04, z + 0.02, cw, H - seat + 0.1);
  k.bar("wood", [-inner / 2 - 0.02, H + 0.17, z], [inner / 2 + 0.02, H + 0.17, z], 0.055, 0.075, { seg: 8, bevel: 0.014, shape: (t) => [1, 1, 0, 0.035 * Math.sin(t * Math.PI)] });
  k.ao((_x, y) => 0.7 + 0.3 * Math.min(1, y / 0.18));
  for (let i = 0; i < n; i++) { const x = -inner / 2 + cw * (i + 0.5); pillow(k, x, seat - 0.015, 0.045, cw + 0.01, D - 0.15, 0.15, "fabric"); k.bar("fabric", [x, seat + 0.1, z + 0.13], [x, H + 0.14, z + 0.075], cw - 0.02, 0.12, { up: [0, 0, 1], bevel: 0.05, seg: 4, shape: (t) => [1, 0.8 + 0.4 * Math.sin(t * Math.PI)], shade: (_x, y) => 0.75 + 0.3 * Math.min(1, (y - seat) / 0.3) }); }
  pillow(k, -inner / 2 + 0.24, seat + 0.1, -0.02, 0.36, 0.3, 0.13, "linen", "#c9b58c");
}
function crate(k: Kit, W: number, H: number, D: number) {
  const t = 0.022, e = Math.min(0.09, W * 0.12), n = Math.max(3, Math.round(H / 0.17)), nail = (x: number, y: number, z: number, axis: V3) => peg(k, [x, y, z], axis, 0.0065, [0.16, 0.14, 0.13]);
  k.box("wood", W - 0.07, H - 0.05, D - 0.07, 0, 0.015, 0, { tint: 0.12, bevel: 0.002 });
  for (const s of [-1, 1]) {
    for (const { c, w } of k.split(H - 0.03, n, 0.009)) { k.box("wood", W - 0.05, w, t, k.jit(0.004), H / 2 + c - w / 2, s * (D / 2 - 0.032), { bevel: 0.004 }); k.box("wood", t, w, D - 0.09, s * (W / 2 - 0.032), H / 2 + c - w / 2, k.jit(0.004), { bevel: 0.004 }); }
    for (const q of [-1, 1]) { k.box("wood", e, H - 0.012, t, s * (W / 2 - e / 2 - 0.004), 0, q * (D / 2 - 0.011), { bevel: 0.005, tint: 0.88 }); k.box("wood", t, H - 0.012, e, q * (W / 2 - 0.011), 0, s * (D / 2 - e / 2 - 0.024), { bevel: 0.005, tint: 0.88 }); for (const y of [0.08, 0.36, 0.64, 0.92]) nail(s * (W / 2 - e / 2), y * H, q * (D / 2), [0, 0, q]); }
  }
  const bx = W / 2 - e - 0.02, z = D / 2 - 0.011;
  k.bar("wood", [-bx, 0.06, z], [bx, H - 0.06, z], t, e, { bevel: 0.005, tint: 0.88 }); k.bar("wood", [bx, 0.06, -z], [-bx, H - 0.06, -z], t, e, { bevel: 0.005, tint: 0.88 });
  for (const { c, w } of k.split(D - 0.02, Math.max(3, Math.round(D / 0.2)), 0.008)) { k.box("wood", W - 0.01, t, w, k.jit(0.004), H - t, c, { bevel: 0.005 }); for (const s of [-1, 1]) nail(s * (W / 2 - 0.05), H, c, [0, 1, 0]); }
  k.ao((_x, y) => 0.68 + 0.32 * Math.min(1, y / 0.22));
}
function barrel(k: Kit, W: number, H: number, D: number) {
  const r = Math.min(W, D) / 2 - 0.012, bulge = (t: number) => r * (0.82 + 0.18 * Math.sin(Math.PI * (0.06 + t * 0.88)) ** 0.9), staves = 15, lid = H - 0.045;
  k.lathe("wood", [0, 0, 0], [0, 1, 0], [[bulge(0) - 0.02, 0, 0.6], ...[0, 0.12, 0.27, 0.42, 0.58, 0.73, 0.88, 1].map((t): [number, number, number] => [bulge(t), t * H, 0.72 + 0.28 * Math.min(1, t * 5)]), [bulge(1) - 0.026, H, 1.15], [bulge(1) - 0.03, lid, 0.45]], 0, { staves, rough: 0.72 });
  for (const t of [0.045, 0.2, 0.31, 0.69, 0.8, 0.955]) { // iron hoops, a little proud
    const h = 0.034, a = bulge(t - h / 2 / H) + 0.001, b = bulge(t + h / 2 / H) + 0.001;
    k.lathe("metal", [0, t * H - h / 2, 0], [0, 1, 0], [[a, 0, 0.7], [a + 0.005, 0.002], [b + 0.005, h - 0.002], [b, h, 0.7]], 24, { tint: RUST, vary: 0.2, rough: 0.68 });
    peg(k, [0.12, t * H, Math.sqrt((a + 0.005) ** 2 - 0.0144)], [0.15, 0, 1], 0.009, IRON, "metal");
  }
  const R = bulge(1) - 0.028; // head of loose boards, worn pale
  for (const { c, w } of k.split(R * 1.94, 5, 0.005)) { const reach = Math.sqrt(Math.max(0.0004, R * R - (Math.abs(c) + w / 2) ** 2)) + 0.012; k.box("wood", w, 0.02, 2 * Math.min(reach + w * 0.25, Math.sqrt(R * R - c * c)), c, lid - 0.02, 0, { bevel: 0.004, shade: (x, _y, z) => 0.62 + 0.4 * (1 - Math.hypot(x, z) / R) }); }
  k.lathe("wood", [R * 0.45, lid - 0.002, 0.03], [0, 1, 0], [[0.024, 0], [0.02, 0.022], [0, 0.024]], 8, { tint: 0.55 });
}
function chest(k: Kit, W: number, H: number, D: number) {
  const rise = Math.min(H * 0.36, D * 0.42), body = H - rise, x1 = W / 2 - 0.02, z1 = D / 2 - 0.022, n = 9, R = (z1 * z1 + rise * rise) / (2 * rise), half = Math.asin(z1 / R), arc = (a: number, out = 0): [number, number] => [Math.sin(a) * (R + out), body + Math.cos(a) * (R + out) - (R - rise)];
  for (const { c, w } of k.split(body - 0.045, 3, 0.004)) { const y = 0.045 + (body - 0.045) / 2 + c - w / 2; for (const s of [-1, 1]) { k.box("wood", 2 * x1, w, 0.024, 0, y, s * (z1 - 0.012), { seg: 3 }); k.box("wood", 0.024, w, 2 * z1 - 0.05, s * (x1 - 0.012), y, 0); } }
  k.box("wood", W - 0.005, 0.055, D - 0.005, 0, 0, 0, { bevel: 0.014, tint: 0.85, seg: 2 });
  // lid of curved boards over rounded ends
  for (let i = 0; i < n; i++) { const a0 = -half + (2 * half * (i + 0.02)) / n, a1 = -half + (2 * half * (i + 0.98)) / n, [zm, ym] = arc((a0 + a1) / 2, -0.012), w = 2 * R * Math.sin((a1 - a0) / 2); k.bar("wood", [-x1, ym, zm], [x1, ym, zm], w + 0.003, 0.024, { up: [0, Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2)], bevel: 0.004, seg: 3 }); }
  for (const s of [-1, 1]) k.sheet("wood", 10, 1, (u, v) => { const a = -half + 2 * half * u, [z, y] = arc(a, -0.016); return [s * (x1 - 0.006), v ? y : body - 0.002, z]; }, { metres: [D, 0.2], tint: 0.8, flip: s > 0 });
  const bands = W > 0.85 ? [-1, -0.36, 0.36, 1] : [-1, 0, 1], iron = { tint: IRON, bevel: 0.0015, vary: 0.12 }, bw = 0.045;
  for (const q of bands) {
    const x = q * (x1 - bw / 2 - 0.004);
    k.sheet("metal", 3, n, (u, v) => { const edge = u === 0 || u === 1, [z, y] = arc(-half + 2 * half * v, edge ? -0.004 : 0.006); return [x + (Math.min(1, Math.max(0, u * 1.2 - 0.1)) - 0.5) * bw, y, z]; }, { tint: IRON, vary: 0.12, flip: true });
    for (const s of [-1, 1]) { k.box("metal", bw, body - 0.055, 0.006, x, 0.055, s * (z1 + 0.003), iron); for (const y of [0.12, 0.5, 0.88]) peg(k, [x, 0.055 + (body - 0.055) * y, s * (z1 + 0.006)], [0, 0, s], 0.008, RUST, "metal"); }
    for (const t of [-0.6, 0, 0.6]) { const [z, y] = arc(t * half, 0.005); peg(k, [x, y, z], [0, Math.cos(t * half), Math.sin(t * half)], 0.008, RUST, "metal"); }
  }
  // lock plate, hasp and side handles
  k.box("metal", 0.12, 0.13, 0.008, 0, body - 0.15, z1 + 0.006, iron); k.lathe("metal", [0, body - 0.1, z1 + 0.01], [0, 0, 1], [[0.022, 0], [0.018, 0.006], [0.008, 0.006, 0.2], [0, 0.004, 0.1]], 10, { tint: BRASS }); k.box("metal", 0.035, 0.12, 0.007, 0, body - 0.05, z1 + 0.012, { ...iron, tint: RUST });
  for (const s of [-1, 1]) { const y = body * 0.6; for (const q of [-1, 1]) k.bar("metal", [s * (x1 + 0.004), y, q * 0.055], [s * (x1 + 0.004), y + 0.035, q * 0.055], 0.012, 0.018, { ...iron, up: [1, 0, 0] }); k.bar("metal", [s * (x1 + 0.012), y, -0.062], [s * (x1 + 0.012), y, 0.062], 0.012, 0.012, { ...iron, seg: 4, shape: (t) => [1, 1, 0, -0.03 * Math.sin(t * Math.PI)] }); }
  k.ao((_x, y) => 0.7 + 0.3 * Math.min(1, y / 0.16));
}
function hay(k: Kit, W: number, H: number, D: number) {
  const lump = (x: number, y: number, z: number) => Math.sin(x * 21 + y * 13) * 0.4 + Math.sin(z * 25 - y * 17) * 0.35 + Math.sin(x * 47 + z * 41) * 0.25;
  const side = (nu: number, nv: number, at: (u: number, v: number) => V3, n: V3, m: [number, number]) => k.sheet("straw", nu, nv, (u, v) => { const p = at(u, v), e = Math.min(u, 1 - u, v, 1 - v), d = 0.012 * lump(...p) * Math.min(1, e * 8) - 0.028 + 0.012 * Math.min(1, e * 9); return [p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d]; }, { metres: m, k: (u, v) => 0.8 + 0.22 * lump(u * W, v * H, u) });
  const nx = Math.round(W / 0.13), nz = Math.round(D / 0.13), ny = Math.round(H / 0.14), x = W / 2, z = D / 2;
  side(nx, ny, (u, v) => [-x + u * W, v * H, z], [0, 0, 1], [W, H]); side(nx, ny, (u, v) => [x - u * W, v * H, -z], [0, 0, -1], [W, H]);
  side(nz, ny, (u, v) => [x, v * H, z - u * D], [1, 0, 0], [D, H]); side(nz, ny, (u, v) => [-x, v * H, -z + u * D], [-1, 0, 0], [D, H]); side(nx, nz, (u, v) => [-x + u * W, H, z - v * D], [0, 1, 0], [W, D]);
  // loose stalks standing out of the faces, and rope round the bale
  for (let i = 0; i < 300; i++) {
    const f = k.rnd(), a = k.jit(0.86), b = k.jit(0.86), n: V3 = f < 0.4 ? [0, 1, 0] : f < 0.72 ? [0, 0, f < 0.56 ? 1 : -1] : [f < 0.86 ? 1 : -1, 0, 0], c: V3 = n[1] ? [a * x, H - 0.03, b * z] : n[2] ? [a * x, (b * 0.45 + 0.52) * H, n[2] * (z - 0.03)] : [n[0] * (x - 0.03), (b * 0.45 + 0.52) * H, a * z];
    const l = 0.05 + k.rnd() * 0.09, d: V3 = [k.jit(1) * (n[0] ? 0 : 1), k.jit(0.7) * (n[1] ? 0 : 1), k.jit(1) * (n[2] ? 0 : 1)], g = 0.008 + k.rnd() * 0.026, e = 0.0036, t = 0.75 + k.rnd() * 0.6, side: V3 = n[1] ? [d[2] * e, 0, -d[0] * e] : [n[2] * d[1] * -e, n[2] ? n[2] * d[0] * e : -n[0] * d[2] * e, n[0] * d[1] * e];
    const p0 = c.map((q, j) => q - d[j]! * l) as V3, p1 = c.map((q, j) => q + d[j]! * l + n[j]! * g) as V3;
    k.quad("straw", [[p0[0] - side[0], p0[1] - side[1], p0[2] - side[2]], [p0[0] + side[0], p0[1] + side[1], p0[2] + side[2]], [p1[0] + side[0], p1[1] + side[1], p1[2] + side[2]], [p1[0] - side[0], p1[1] - side[1], p1[2] - side[2]]], n, [k.rnd(), k.rnd(), 0.02, 0.25], [t * 1.5, t * 1.45, t * 1.3], 0.8);
  }
  for (const s of [-0.29, 0.29]) for (const [a, b] of [[[s * W, 0.02, z - 0.014], [s * W, H - 0.02, z - 0.014]], [[s * W, H - 0.012, z - 0.02], [s * W, H - 0.012, -z + 0.02]], [[s * W, H - 0.02, -z + 0.014], [s * W, 0.02, -z + 0.014]]] as [V3, V3][]) k.bar("straw", a, b, 0.016, 0.016, { tint: 0.42, bevel: 0.005 });
  k.ao((_x, y) => 0.62 + 0.38 * Math.min(1, y / 0.3));
}
function anvil(k: Kit, W: number, H: number, D: number) {
  const stump = H * 0.56, r = Math.min(W, D) * 0.47, steel = { tint: "#6d6a66" as Tint, rough: 0.42, vary: 0.04 }, top = H, bodyH = H - stump;
  k.lathe("wood", [0, 0, 0], [0, 1, 0], [[r * 1.06, 0, 0.55], [r * 1.0, 0.08, 0.75], [r * 0.95, stump * 0.5, 0.9], [r * 0.97, stump - 0.01], [r * 0.93, stump, 1.4], [r * 0.6, stump + 0.001, 1.1], [r * 0.3, stump + 0.001, 1.5], [0, stump + 0.001, 0.9]], 18, { tint: [0.72, 0.62, 0.52], rough: 0.9 });
  for (const y of [0.16, 0.8]) k.lathe("metal", [0, stump * y, 0], [0, 1, 0], [[r * 0.97, 0], [r * 0.99, 0.003], [r * 0.99, 0.032], [r * 0.96, 0.035]], 18, { tint: RUST });
  // London pattern: spreading feet, narrow waist, flat face, stepped table, round horn
  k.bar("metal", [0, stump, 0], [0, top - bodyH * 0.3, 0], W * 0.42, D * 0.56, { ...steel, up: [0, 0, 1], seg: 7, bevel: 0.014, shape: (t) => { const s = 0.52 + 0.48 * Math.abs(1 - t * 1.75) ** 1.8; return [Math.min(1.15, s), Math.min(1, s * 0.95)]; }, tint: "#3f3c39", rough: 0.62 });
  k.box("metal", W * 0.56, bodyH * 0.34, D * 0.36, -W * 0.13, top - bodyH * 0.34, 0, { ...steel, bevel: 0.007, seg: 5, shade: (_x, y) => (y > top - 0.012 ? 1.5 : 0.65) }); k.box("metal", W * 0.1, bodyH * 0.24, D * 0.32, W * 0.2, top - bodyH * 0.34, 0, { ...steel, shade: () => 0.8 });
  k.lathe("metal", [W * 0.2, top - bodyH * 0.2, 0], [1, 0.12, 0], [[D * 0.16, 0], [D * 0.155, W * 0.05], [D * 0.125, W * 0.13], [D * 0.07, W * 0.22], [D * 0.02, W * 0.28], [0, W * 0.285]], 14, { ...steel, squash: 0.85 });
  k.box("metal", 0.026, 0.002, 0.026, -W * 0.34, top, 0, { tint: 0.02, vary: 0 }); // hardy hole
  k.bar("wood", [-W * 0.3, top + 0.018, D * 0.12], [W * 0.04, top + 0.024, -D * 0.02], 0.026, 0.03, { bevel: 0.009 }); k.bar("metal", [W * 0.0, top + 0.032, -D * 0.12], [W * 0.055, top + 0.032, D * 0.1], 0.05, 0.05, { ...steel, tint: "#4a4744", bevel: 0.008 });
}
function rack(k: Kit, W: number, H: number, D: number, seed: number) {
  const z0 = -D / 2 + 0.05, z1 = D / 2 - 0.06;
  for (const s of [-1, 1]) { const x = s * (W / 2 - 0.045); k.box("wood", 0.075, H - 0.06, 0.075, x, 0, z0 + 0.04, { bevel: 0.012 }); k.box("wood", 0.085, 0.07, D, x, 0, 0, { bevel: 0.016 }); k.bar("wood", [x, 0.06, z1], [x, H * 0.42, z0 + 0.09], 0.05, 0.055, { up: [0, 0, 1] }); k.lathe("wood", [x, H - 0.06, z0 + 0.04], [0, 1, 0], [[0.03, 0], [0.02, 0.01], [0.034, 0.035], [0, 0.06]], 9); }
  for (const [y, z] of [[H * 0.38, z0 + 0.04], [H * 0.8, z0 + 0.04]] as const) k.box("wood", W - 0.1, 0.075, 0.045, 0, y, z, { seg: 3 });
  k.box("wood", W - 0.06, 0.035, D * 0.5, 0, 0.09, 0.01, { seg: 3 });
  const n = Math.max(3, Math.floor((W - 0.2) / 0.21)), rest = z0 + 0.11, steel: Look = { tint: "#8d8c88", rough: 0.32, vary: 0.08 };
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + 0.17 + (i * (W - 0.34)) / (n - 1), kind = (i + seed) % 4, lean: V3 = [x + k.jit(0.012), H * 0.8 + 0.03, rest], foot: V3 = [x, 0.125, 0.07], up = (t: number): V3 => [foot[0] + (lean[0] - foot[0]) * t, foot[1] + (lean[1] - foot[1]) * t, foot[2] + (lean[2] - foot[2]) * t];
    peg(k, [x - 0.045, H * 0.8 + 0.04, z0 + 0.065], [0, 0, 1], 0.012);
    if (kind === 1) { // sword, point down
      k.bar("metal", up(0), up(0.68), 0.044, 0.007, { ...steel, up: [0, 0.1, 1], bevel: 0.003, seg: 4, shape: (t) => [t < 0.12 ? 0.2 + t * 5 : 0.82 + t * 0.18, 1] }); const g = up(0.69); k.bar("metal", [x - 0.085, g[1], g[2]], [x + 0.085, g[1], g[2]], 0.016, 0.02, { tint: BRASS, bevel: 0.005 });
      k.bar("wood", up(0.7), up(0.83), 0.024, 0.02, { tint: [0.4, 0.26, 0.2], bevel: 0.007 }); k.lathe("metal", up(0.83), [0, 1, 0], [[0.008, 0], [0.024, 0.012], [0.022, 0.03], [0, 0.038]], 9, { tint: BRASS });
    } else {
      const top = kind === 2 ? 0.95 : 1.06; k.bar("wood", up(0), up(top), 0.026, 0.03, { bevel: 0.009, seg: 2, tint: 1.1, shade: (_x, y) => (Math.abs(y - H * 0.45) < 0.25 ? 0.72 : 1) }); const h = up(top);
      if (kind === 0) { k.lathe("metal", [h[0], h[1] - 0.05, h[2]], [0, 1, -0.05], [[0.018, 0], [0.015, 0.07], [0.008, 0.08]], 8, { tint: IRON }); k.bar("metal", [h[0], h[1] + 0.02, h[2]], [h[0], Math.min(h[1] + 0.2, H + 0.16), h[2]], 0.05, 0.01, { ...steel, up: [0, 0, 1], bevel: 0.004, seg: 4, shape: (t) => [t < 0.3 ? 0.3 + t * 2.3 : (1 - t) * 1.42 + 0.02, 1] }); }
      else if (kind === 2) { k.bar("metal", [h[0] - 0.012, h[1] - 0.06, h[2]], [h[0] + 0.13, h[1] - 0.06, h[2]], 0.026, 0.07, { ...steel, bevel: 0.004, seg: 4, shape: (t) => [1 - t * 0.85, 0.75 + t * t * 1.5] }); k.box("metal", 0.05, 0.05, 0.036, h[0] - 0.02, h[1] - 0.085, h[2], { tint: IRON }); }
      else { k.box("metal", 0.14, 0.062, 0.062, h[0], h[1] - 0.05, h[2], { ...steel, tint: "#55524e", bevel: 0.01 }); k.bar("metal", [h[0] + 0.07, h[1] - 0.019, h[2]], [h[0] + 0.12, h[1] - 0.019, h[2]], 0.04, 0.05, { tint: IRON, shape: (t) => [1, 1 - t * 0.8] }); }
    }
  }
  k.ao((_x, y) => 0.72 + 0.28 * Math.min(1, y / 0.2));
}
function column(k: Kit, W: number, H: number, D: number) {
  const r = Math.min(W, D) / 2, base = 0.16, cap = 0.18, shaft = H - base - cap - 0.3, drums = Math.max(3, Math.round(shaft / 0.75)), s = shaft / drums;
  k.box("stone", W, base, D, 0, 0, 0, { bevel: 0.02, tint: STONES[1]! }); k.lathe("stone", [0, base, 0], [0, 1, 0], [[r * 0.97, 0], [r * 1.0, 0.03], [r * 0.97, 0.07], [r * 0.85, 0.08, 0.7], [r * 0.83, 0.1, 0.8], [r * 0.9, 0.13], [r * 0.78, 0.15]], 28, { tint: STONES[1]! });
  for (let i = 0; i < drums; i++) { const y = base + 0.15 + i * s, a = r * (0.78 - (0.07 * i) / drums), b = r * (0.78 - (0.07 * (i + 1)) / drums); k.lathe("stone", [0, y, 0], [0, 1, 0], [[a - 0.01, 0, 0.55], [a, 0.01], [b, s - 0.01], [b - 0.01, s, 0.55]], 24, { tint: STONES[Math.floor(k.rnd() * STONES.length)]!, vary: 0.07 }); }
  k.lathe("stone", [0, base + 0.15 + shaft, 0], [0, 1, 0], [[r * 0.71, 0], [r * 0.78, 0.015], [r * 0.72, 0.035, 0.7], [r * 0.8, 0.07], [r * 0.98, 0.15]], 28, { tint: STONES[1]! }); k.box("stone", W, cap, D, 0, H - cap, 0, { bevel: 0.022, tint: STONES[0]! });
  k.ao((_x, y) => 0.72 + 0.28 * Math.min(1, y / 0.5) - 0.14 * Math.max(0, 1 - (H - y) / 0.6));
}
function throne(k: Kit, W: number, H: number, D: number) {
  const x = W / 2 - 0.07, z = -D / 2 + 0.08, seat = 0.48, gilt: BarLook = { tint: BRASS, rough: 0.34 }, dark = 0.72;
  k.box("wood", W, 0.09, D, 0, 0, 0, { bevel: 0.02, tint: dark, seg: 2 }); k.box("metal", W - 0.03, 0.016, 0.01, 0, 0.09, D / 2 - 0.02, gilt);
  for (const s of [-1, 1]) {
    k.box("wood", 0.12, H - 0.34, 0.12, s * x, 0.09, z, { bevel: 0.016, tint: dark, seg: 3 }); k.box("wood", 0.12, seat + 0.18, 0.12, s * x, 0.09, D / 2 - 0.08, { bevel: 0.016, tint: dark });
    k.lathe("metal", [s * x, H - 0.25, z], [0, 1, 0], [[0.062, 0], [0.066, 0.016], [0.03, 0.03], [0.05, 0.075], [0.058, 0.11], [0.034, 0.16], [0.014, 0.21], [0, 0.25]], 14, gilt);
    k.box("wood", 0.13, 0.07, D - 0.1, s * x, seat + 0.27, 0.03, { bevel: 0.026, tint: dark, seg: 3, shade: (_x, _y, q) => 1 - 0.3 * Math.max(0, q / D) }); k.lathe("metal", [s * x - 0.066, seat + 0.29, D / 2 - 0.045], [1, 0, 0], [[0.02, 0], [0.052, 0.006], [0.055, 0.06], [0.052, 0.126], [0.02, 0.132]], 14, gilt);
    for (let i = 0; i < 3; i++) k.lathe("wood", [s * x, seat + 0.06, -D * 0.2 + i * D * 0.19], [0, 1, 0], [[0.02, 0], [0.034, 0.05], [0.018, 0.12], [0.03, 0.17], [0.02, 0.21]], 9, { tint: dark });
    k.box("wood", 0.06, seat - 0.1, D - 0.2, s * x, 0.1, 0, { tint: dark * 0.8 }); k.box("metal", 0.014, H - 0.9, 0.012, s * (x - 0.075), seat + 0.3, z + 0.062, gilt);
  }
  const bw = 2 * x - 0.12, top = H - 0.32;
  panel(k, 0, 0.1, D / 2 - 0.05, bw, seat - 0.1, dark, 0.07); boardTop(k, bw + 0.02, D - 0.14, seat + 0.02, 0.05, dark);
  k.box("wood", bw + 0.02, top - seat, 0.05, 0, seat, z, { tint: dark * 0.75 });
  // arched crest with a gilt sun
  for (const [h, w, l] of [[0.17, 0.09, { tint: dark }], [0.2, 0.02, { ...gilt }]] as const) k.bar(h > 0.18 ? "metal" : "wood", [-bw / 2 - 0.02, top + (h > 0.18 ? 0.09 : 0), z + (h > 0.18 ? 0.02 : 0)], [bw / 2 + 0.02, top + (h > 0.18 ? 0.09 : 0), z + (h > 0.18 ? 0.02 : 0)], w, h > 0.18 ? 0.02 : h, { ...l, seg: 12, bevel: 0.008, shape: (t) => [1, 1, 0, 0.2 * Math.sin(t * Math.PI)] });
  k.lathe("metal", [0, top + 0.19, z + 0.04], [0, 0, 1], [[0.075, 0], [0.07, 0.014], [0.045, 0.014, 0.7], [0.04, 0.03], [0, 0.04]], 16, gilt); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; k.bar("metal", [Math.cos(a) * 0.07, top + 0.19 + Math.sin(a) * 0.07, z + 0.045], [Math.cos(a) * 0.115, top + 0.19 + Math.sin(a) * 0.115, z + 0.045], 0.018, 0.008, { ...gilt, shape: (t) => [1 - t * 0.8, 1] }); }
  k.ao((_x, y) => 0.75 + 0.25 * Math.min(1, y / 0.3));
  // buttoned velvet back and a deep cushion
  k.sheet("fabric", 16, 24, (u, v) => { const a = u * 2 - 1, y = seat + 0.24 + v * (top - seat - 0.28), e = Math.min(1, Math.min(1 - Math.abs(a), v * 3, (1 - v) * 3) * 6), b = Math.abs(Math.sin(u * 4 * Math.PI) * Math.sin(v * 6 * Math.PI)); return [a * (bw / 2 - 0.05), y, z + 0.028 + e ** 0.5 * (0.022 + 0.026 * b ** 0.5)]; }, { metres: [bw, 1.4], k: (u, v) => 0.6 + 0.45 * Math.abs(Math.sin(u * 4 * Math.PI) * Math.sin(v * 6 * Math.PI)) ** 0.4 });
  pillow(k, 0, seat + 0.005, 0.04, bw - 0.01, D - 0.24, 0.17, "fabric");
}

// Things the layout still lists as plain blocks; pieceFor() in furniture.ts recognises them by shape.
function rug(k: Kit, W: number, H: number, D: number) {
  const long = D > W, L = long ? D : W, S = long ? W : D, end = Math.min(S * 0.3125, L * 0.2), y = Math.min(H, 0.012), n = Math.max(1, Math.round((L - 2 * end) / (S / 2))), look: Look = { rough: 0.97, vary: 0, shade: (x, _y, z) => 0.92 + 0.09 * Math.sin(x * 2.3 + z * 1.7) };
  const strip = (l0: number, l1: number, cell: typeof CARPET, turn: boolean, nv: number) => k.sheet("books", 8, nv, (u, v) => { const l = l0 + (l1 - l0) * v, s = (0.5 - u) * S * (turn ? -1 : 1), h = y + 0.002 * Math.sin(l * 3 + s * 2) + 0.001 * Math.sin(l * 7.7) - (Math.abs(u - 0.5) > 0.49 ? y * 0.5 : 0); return long ? [s, h, -l] : [l, h, s]; }, { ...look, cell });
  strip(-L / 2, -L / 2 + end, CARPET_END, true, 2); strip(L / 2, L / 2 - end, CARPET_END, false, 2);
  for (let i = 0; i < n; i++) strip(-L / 2 + end + (i * (L - 2 * end)) / n, -L / 2 + end + ((i + 1) * (L - 2 * end)) / n, CARPET, true, 4);
}
function banner(k: Kit, W: number, H: number, D: number) {
  // heavy cloth on an iron pole: soft folds, gold hem, swallowtail
  const fold = (u: number, v: number) => (Math.sin(u * 15 + v * 1.4) * 0.5 + Math.sin(u * 27 - v * 2) * 0.25) * (0.3 + 0.7 * v), depth = Math.max(0.03, D), tail = (u: number) => 0.3 - Math.abs(u - 0.5) * 0.6;
  for (const back of [false, true]) k.sheet("fabric", 24, 14, (u, v) => { const w = W * (0.94 - 0.02 * Math.sin(v * 4)), low = H - tail(u); return [(u - 0.5) * w * (back ? -1 : 1), H - 0.05 - v * (low - 0.06), fold(back ? 1 - u : u, v) * depth * 0.8 + (back ? -0.004 : 0.004)]; }, { metres: [W, H], flip: true, vary: 0, k: (u, v) => 0.82 + 0.3 * fold(back ? 1 - u : u, v) });
  const at = (u: number, v: number, off: number): V3 => [(u - 0.5) * W * (0.94 - 0.02 * Math.sin(v * 4)), H - 0.05 - v * (H - tail(u) - 0.06), fold(u, v) * depth * 0.8 + off], gold: Look = { tint: "#94794a", rough: 0.55, vary: 0 };
  const trim = (nu: number, nv: number, f: (u: number, v: number) => [number, number]) => k.sheet("metal", nu, nv, (u, v) => at(...f(u, v), 0.0075), { ...gold, flip: true, k: (u) => 0.8 + 0.25 * Math.sin(u * 90) });
  trim(24, 1, (u, v) => [u, 0.955 + v * 0.045]); for (const s of [0, 0.965]) trim(1, 14, (u, v) => [s + u * 0.035, v]);
  for (const [cx, cy, rx, ry] of [[0.5, 0.42, 0.045, 0.16], [0.5, 0.36, 0.2, 0.028]] as const) trim(6, 6, (u, v) => { const t = Math.abs((rx < ry ? v : u) - 0.5) * 2, q = 1 + 0.9 * t ** 3; return [cx + (u - 0.5) * 2 * rx * (rx < ry ? q : 1), cy + (v - 0.5) * 2 * ry * (rx < ry ? 1 : q)]; });
  k.lathe("metal", [-W / 2 - 0.01, H - 0.035, 0], [1, 0, 0], [[0, 0], [0.026, 0.015], [0.014, 0.04], [0.014, W - 0.02], [0.026, W + 0.005], [0, W + 0.02]], 9, { tint: IRON });
}
function chandelier(k: Kit, W: number, H: number, D: number) {
  // iron wheel on chains, candles round the rim
  const r = Math.min(W, D) / 2 - 0.05, n = 8, y = 0.06, seg = 20;
  for (let i = 0; i < seg; i++) { const a = (i / seg) * TAU, b = ((i + 1) / seg) * TAU; k.bar("metal", [Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(b) * r, y, Math.sin(b) * r], 0.014, 0.055, { tint: IRON, bevel: 0.003, vary: 0.04 }); }
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI; k.bar("metal", [-Math.cos(a) * r, y, -Math.sin(a) * r], [Math.cos(a) * r, y, Math.sin(a) * r], 0.02, 0.014, { tint: IRON, bevel: 0.003 }); const b = (i / 4) * TAU + 0.4; k.bar("metal", [Math.cos(b) * r, y + 0.02, Math.sin(b) * r], [0, H + 0.35, 0], 0.012, 0.012, { tint: IRON, bevel: 0.003 }); }
  k.lathe("metal", [0, y - 0.03, 0], [0, 1, 0], [[0, 0], [0.05, 0.015], [0.06, 0.035], [0.02, 0.06]], 12, { tint: IRON }); k.bar("metal", [0, H + 0.3, 0], [0, H + 0.6, 0], 0.02, 0.02, { tint: IRON, bevel: 0.005 });
  for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r; k.lathe("metal", [x, y + 0.026, z], [0, 1, 0], [[0.012, 0], [0.045, 0.012], [0.048, 0.02], [0.02, 0.016]], 9, { tint: IRON }); candle(k, x, y + 0.04, z, 0.09 + k.rnd() * 0.07, 0.019); }
}
function brazier(k: Kit, W: number, H: number, D: number) {
  // iron basket on three legs; the layout puts its own glowing coals on top of the box
  const r = Math.min(W, D) / 2 - 0.02, bowl = H * 0.62;
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5, c = Math.cos(a), s = Math.sin(a); k.bar("metal", [c * r * 0.95, 0, s * r * 0.95], [c * r * 0.62, H * 0.96, s * r * 0.62], 0.035, 0.035, { tint: IRON, bevel: 0.007, up: [-s, 0, c] }); }
  ring(k, "metal", 0, H * 0.22, 0, r * 0.76, 0.024, { tint: IRON }, 20, TAU, 0, true); ring(k, "metal", 0, H * 0.95, 0, r * 0.93, 0.036, { tint: IRON }, 20, TAU, 0, true);
  k.lathe("metal", [0, bowl, 0], [0, 1, 0], [[0, 0], [r * 0.35, 0.01], [r * 0.7, H * 0.12], [r * 0.9, H * 0.33], [r * 0.95, H * 0.38], [r * 0.9, H * 0.38, 0.5], [r * 0.6, H * 0.2, 0.3], [0, H * 0.14, 0.2]], 20, { tint: "#393633", rough: 0.65 });
}
function globe(k: Kit, W: number, H: number) {
  const r = Math.min(W, H) * 0.36, y = H - r - 0.05;
  k.lathe("wood", [0, 0, 0], [0, 1, 0], [[r * 0.8, 0], [r * 0.78, 0.025], [r * 0.3, 0.045], [r * 0.14, 0.08], [r * 0.2, Math.max(0.1, y - r - 0.02)], [r * 0.08, y - r]], 14, { tint: 0.7 });
  const ball: [number, number][] = Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * Math.PI; return [Math.sin(a) * r, (1 - Math.cos(a)) * r]; });
  k.lathe("books", [0, y - r, 0], [0.38, 1, 0], ball.map(([a, b]) => [a, b]), 24, { cell: CHART, tint: "#c6b083", rough: 0.45 }); ring(k, "metal", 0, y, 0, r + 0.02, 0.014, { tint: BRASS }, 22);
}
function armour(k: Kit, W: number, H: number, D: number) {
  // harness on a wooden stand
  const s = Math.min(1, H / 2), y = (v: number) => v * (H / 2), steel: Look = { tint: "#8a8a88", rough: 0.34, vary: 0.06 }, r = Math.min(W, D);
  k.box("wood", r * 0.86, 0.06, r * 0.86, 0, 0, 0, { bevel: 0.016, tint: 0.7 }); k.bar("wood", [0, 0.05, 0], [0, y(1.62), 0], 0.06, 0.06, { tint: 0.7 });
  const shell = (at: V3, axis: V3, p: [number, number, number?][], squash = 0.72, n = 16) => k.lathe("metal", at, axis, p, n, { ...steel, squash });
  shell([0, y(1.0), 0], [0, 1, 0], [[0.15 * s, -0.12], [0.2 * s, -0.11], [0.165 * s, 0], [0.16 * s, 0.05], [0.2 * s, 0.2 * s], [0.215 * s, 0.32 * s], [0.17 * s, 0.44 * s], [0.08 * s, 0.48 * s], [0.07 * s, 0.52 * s]]);
  for (let i = 0; i < 3; i++) shell([0, y(0.94) - i * 0.065, 0], [0, 1, 0], [[(0.23 + i * 0.012) * s, -0.045, 0.8], [(0.232 + i * 0.012) * s, -0.04], [(0.2 + i * 0.012) * s, 0.04]]);
  shell([0, y(1.5), 0.01], [0, 1, 0], [[0.075 * s, 0], [0.1 * s, 0.015], [0.095 * s, 0.05], [0.112 * s, 0.13], [0.108 * s, 0.2], [0.075 * s, 0.265], [0.02 * s, 0.295], [0, 0.297]], 1.12);
  k.box("metal", 0.14 * s, 0.012, 0.01, 0, y(1.5) + 0.145, 0.124 * s, { tint: 0.03, vary: 0 }); k.box("metal", 0.012, 0.17, 0.012, 0, y(1.5) + 0.03, 0.124 * s, { ...steel, tint: BRASS });
  for (const q of [-1, 1]) {
    const x = q * 0.235 * s; shell([x, y(1.3), 0], [q * 0.75, 0.66, 0], [[0.105 * s, -0.09], [0.11 * s, -0.04], [0.088 * s, 0.03], [0.04 * s, 0.065], [0, 0.072]], 0.95, 12); for (let i = 0; i < 2; i++) shell([x + q * 0.02, y(1.24) - i * 0.05, 0], [q * 0.3, 1, 0], [[0.088 * s, -0.04, 0.8], [0.09 * s, -0.035], [0.075 * s, 0.03]], 0.95, 12);
    shell([x + q * 0.03, y(0.86), 0.02], [0, 1, 0], [[0.036 * s, 0], [0.056 * s, 0.02], [0.05 * s, 0.13], [0.058 * s, 0.24], [0.045 * s, 0.26], [0.055 * s, 0.3], [0.048 * s, 0.4 * s]], 1, 10);
    shell([q * 0.1 * s, 0.1, 0], [0, 1, 0], [[0.05 * s, 0], [0.047 * s, 0.05], [0.066 * s, y(0.26)], [0.056 * s, y(0.38)], [0.07 * s, y(0.42)], [0.062 * s, y(0.48)], [0.085 * s, y(0.72)], [0.08 * s, y(0.75)]], 1, 12);
    k.bar("metal", [q * 0.1 * s, 0.09, -0.05], [q * 0.115 * s, 0.09, 0.15], 0.08 * s, 0.07, { ...steel, bevel: 0.02, seg: 4, shape: (t) => [1 - t * t * 0.7, 1 - t * 0.55, 0, -t * 0.014] });
  }
  k.ao((_x, h) => 0.6 + 0.4 * Math.min(1, h / (H * 0.5)));
}

function forge(k: Kit, W: number, H: number, D: number) {
  // smith's hearth: coursed stone with a raised rim; the layout lays its bed of coals on top
  courses(k, -W / 2 + 0.03, W / 2 - 0.03, 0, H - 0.1, -D / 2, D / 2 - 0.03, 0.44);
  for (const s of [-1, 1]) { for (const { c, w } of k.split(D, Math.round(D / 0.45), 0.01)) k.box("stone", 0.24, 0.12, w, s * (W / 2 - 0.12), H - 0.1, c, { bevel: 0.016, tint: STONES[Math.floor(k.rnd() * STONES.length)]!, shade: () => 0.85 }); k.box("stone", W - 0.5, 0.12, 0.24, 0, H - 0.1, s * (D / 2 - 0.12), { bevel: 0.016, tint: STONES[2]!, shade: () => 0.85 }); }
  k.box("stone", W - 0.4, 0.05, D - 0.4, 0, H - 0.1, 0, { tint: "#3a332e" });
  k.bar("metal", [-W * 0.46, H + 0.03, D * 0.18], [W * 0.05, H + 0.045, D * 0.02], 0.02, 0.014, { tint: IRON }); k.bar("metal", [-W * 0.46, H + 0.03, D * 0.14], [W * 0.05, H + 0.045, D * 0.035], 0.02, 0.014, { tint: IRON });
  k.ao((_x, y) => 0.68 + 0.32 * Math.min(1, y / 0.4));
}
function coals(k: Kit, W: number, H: number, D: number) {
  const heap = (x: number, z: number) => Math.max(0, 1 - (2 * x / W) ** 2) * Math.max(0, 1 - (2 * z / D) ** 2), n = Math.round(Math.min(90, 34 + W * D * 30)), size = 0.024 + Math.min(W, D) * 0.012;
  // glow seen between the coals, hottest in the middle
  k.sheet("glow", 8, 8, (u, v) => { const x = (u - 0.5) * W * 0.9, z = (v - 0.5) * D * 0.9; return [x, 0.004 + heap(x, z) * H * 0.5 + k.rnd() * 0.012, z]; }, { flip: true, vary: 0, tint: "#ff5a12", k: (u, v) => 0.12 + 0.8 * heap((u - 0.5) * W, (v - 0.5) * D) * (0.4 + k.rnd() * 0.6) });
  for (let i = 0; i < n * 2; i++) { const x = k.jit(W * 0.46), z = k.jit(D * 0.46), q = heap(x, z), hot = k.rnd() < 0.2 + q * 0.45, s = size * (0.6 + k.rnd() * 0.8); k.lathe(hot ? "glow" : "stone", [x, q * H * 0.6 - 0.006, z], [k.jit(1), 0.7, k.jit(1)], [[0, 0], [s, s * 0.5], [s * 0.75, s * 1.2], [0, s * 1.5]], 5, hot ? { tint: (["#ff4a0c", "#ff7a1c", "#b32806", "#ffa040"] as const)[i % 4]!, vary: 0.35 } : { tint: "#2b2725", vary: 0.3 }); }
}

export const BUILD: Record<PieceKind, Build> = {
  table: (k, W, H, D, seed) => { table(k, W, H, D); if (H > 0.7 && H < 0.86 && W < 2.6) tableware(k, H, (seed % 5) * 0.08 - 0.2, 0.08); },
  desk, chair, bench: (k, W, H, D) => bench(k, W, H, D), pew: (k, W, H, D) => bench(k, W, H, D, true), bookshelf, bed, bunk, wardrobe, nightstand, counter, stove, fireplace, sofa, crate, barrel, chest, hay, anvil, rack, column, throne,
  rug, banner, chandelier, brazier, globe, armour, forge, coals,
};
