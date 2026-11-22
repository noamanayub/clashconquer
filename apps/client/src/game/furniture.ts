import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, MeshStandardMaterial, PlaneGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { FurnitureKind } from "@clash/shared";
import { shared } from "./materials";

// Furniture is modelled inside its prop's collider box, so what players bump into matches what they see.
// Builders work in a local frame: width W along x, depth D along z, height H up from y=0, front facing +z.
export type Slot = "wood" | "dark" | "fabric" | "linen" | "stone" | "metal" | "gold" | "books" | "glow" | "straw";
type Parts = Partial<Record<Slot, BufferGeometry[]>>;

const BOOK_COLORS = ["#7d2a26", "#2c4a7e", "#3c6e45", "#a8823a", "#563a73", "#6e4526", "#2e5c5c", "#8a6a4a"].map((c) => new Color(c));
const rand = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

function builder() {
  const parts: Parts = {};
  const push = (slot: Slot, g: BufferGeometry) => (parts[slot] ??= []).push(g);
  const box = (slot: Slot, w: number, h: number, d: number, x: number, y: number, z: number, color?: Color) => {
    if (w <= 0.001 || h <= 0.001 || d <= 0.001) return;
    const g = new BoxGeometry(w, h, d).translate(x, y + h / 2, z);
    if (color) g.setAttribute("color", new Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [color.r, color.g, color.b]).flat(), 3));
    push(slot, g);
  };
  /** cylinder standing on y (axis "y") or lying along x/z */
  const cyl = (slot: Slot, r: number, len: number, x: number, y: number, z: number, axis: "x" | "y" | "z" = "y", seg = 14, r2 = r) => {
    const g = new CylinderGeometry(r, r2, len, seg);
    if (axis === "x") g.rotateZ(Math.PI / 2).translate(x, y, z);
    else if (axis === "z") g.rotateX(Math.PI / 2).translate(x, y, z);
    else g.translate(x, y + len / 2, z);
    push(slot, g);
  };
  const round = (slot: Slot, w: number, h: number, d: number, x: number, y: number, z: number, radius: number) =>
    push(slot, new RoundedBoxGeometry(w, h, d, 2, radius).translate(x, y + h / 2, z));
  return { parts, box, cyl, round, push };
}
type B = ReturnType<typeof builder>;

const legs = ({ box }: B, W: number, D: number, h: number, t = 0.07, inset = 0.05, slot: Slot = "wood") => {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(slot, t, h, t, sx * (W / 2 - inset - t / 2), 0, sz * (D / 2 - inset - t / 2));
};

function table(b: B, W: number, H: number, D: number) {
  const top = Math.min(0.06, H * 0.08);
  b.box("wood", W, top, D, 0, H - top, 0);
  legs(b, W, D, H - top, 0.08, 0.08);
  b.box("wood", W - 0.3, 0.1, 0.03, 0, H - top - 0.1, D / 2 - 0.12); // apron
  b.box("wood", W - 0.3, 0.1, 0.03, 0, H - top - 0.1, -D / 2 + 0.12);
  b.box("wood", 0.03, 0.1, D - 0.3, W / 2 - 0.12, H - top - 0.1, 0);
  b.box("wood", 0.03, 0.1, D - 0.3, -W / 2 + 0.12, H - top - 0.1, 0);
}
function desk(b: B, W: number, H: number, D: number) {
  table(b, W, H, D);
  const pw = Math.min(0.45, W * 0.3);
  b.box("wood", pw, H - 0.1, D - 0.1, W / 2 - pw / 2 - 0.05, 0, 0); // drawer pedestal
  for (let i = 0; i < 3; i++) {
    const dh = (H - 0.2) / 3;
    b.box("dark", pw - 0.08, dh - 0.05, 0.02, W / 2 - pw / 2 - 0.05, 0.05 + i * dh, D / 2 - 0.04);
    b.box("gold", 0.1, 0.02, 0.02, W / 2 - pw / 2 - 0.05, 0.05 + i * dh + dh / 2, D / 2 - 0.02);
  }
  // open book, inkwell and candle on top
  b.box("linen", 0.36, 0.02, 0.26, -W * 0.15, H, 0.02);
  b.box("dark", 0.06, 0.06, 0.06, W * 0.12, H, -D * 0.25);
  b.cyl("linen", 0.025, 0.14, -W * 0.38, H, -D * 0.28, "y", 8);
  b.box("glow", 0.02, 0.04, 0.02, -W * 0.38, H + 0.14, -D * 0.28);
}
function chair(b: B, W: number, H: number, D: number) {
  const seat = 0.05;
  b.box("wood", W, seat, D, 0, H - seat, 0);
  legs(b, W, D, H - seat, 0.05, 0.03);
  // backrest rises above the seat at the back edge
  for (const sx of [-1, 1]) b.box("wood", 0.05, 0.5, 0.05, sx * (W / 2 - 0.055), H, -D / 2 + 0.055);
  b.box("wood", W - 0.06, 0.12, 0.04, 0, H + 0.36, -D / 2 + 0.055);
  b.box("wood", W - 0.06, 0.06, 0.03, 0, H + 0.16, -D / 2 + 0.055);
}
function bench(b: B, W: number, H: number, D: number, back = false) {
  const seat = 0.06, long = W >= D;
  b.box("wood", W, seat, D, 0, H - seat, 0);
  const n = Math.max(2, Math.round((long ? W : D) / 1.6) + 1);
  for (let i = 0; i < n; i++) {
    const t = -0.5 + i / (n - 1);
    if (long) b.box("wood", 0.07, H - seat, D - 0.08, t * (W - 0.2), 0, 0);
    else b.box("wood", W - 0.08, H - seat, 0.07, 0, 0, t * (D - 0.2));
  }
  if (back) {
    b.box("wood", W, 0.55, 0.05, 0, H, -D / 2 + 0.03);
    b.box("wood", W + 0.04, 0.05, 0.1, 0, H + 0.55, -D / 2 + 0.05);
  }
}
function bookshelf(b: B, W: number, H: number, D: number, seed: number) {
  const t = 0.05;
  b.box("wood", t, H, D, -W / 2 + t / 2, 0, 0);
  b.box("wood", t, H, D, W / 2 - t / 2, 0, 0);
  b.box("wood", W, t, D, 0, H - t, 0);
  b.box("wood", W + 0.06, 0.06, D + 0.04, 0, H - 0.06, 0.01); // crown
  b.box("dark", W - 2 * t, H - t, 0.02, 0, 0, -D / 2 + 0.01); // back panel
  b.box("wood", W - 2 * t, 0.1, D, 0, 0, 0); // plinth
  const rows = Math.max(2, Math.floor((H - 0.15) / 0.42));
  const gap = (H - 0.1 - t) / rows;
  for (let r = 0; r < rows; r++) {
    const y = 0.1 + r * gap;
    if (r > 0) b.box("wood", W - 2 * t, 0.03, D - 0.02, 0, y - 0.03, 0);
    // books of varied width, height and colour; the odd one leans
    let x = -W / 2 + t + 0.02;
    let i = 0;
    while (x < W / 2 - t - 0.06) {
      const k = seed * 31 + r * 17 + i++;
      if (rand(k + 5) < 0.06) { x += 0.12; continue; } // small gap
      const bw = Math.min(0.03 + rand(k) * 0.05, W / 2 - t - 0.02 - x);
      const bh = Math.min(gap - 0.06, 0.2 + rand(k + 1) * 0.13);
      const bd = Math.min(D - 0.08, 0.17 + rand(k + 2) * 0.08);
      b.box("books", bw, bh, bd, x + bw / 2, y, -D / 2 + 0.04 + bd / 2, BOOK_COLORS[Math.floor(rand(k + 3) * BOOK_COLORS.length)]);
      x += bw + 0.004;
    }
  }
}
function bed(b: B, W: number, H: number, D: number) {
  const mattress = H - 0.16;
  const postX = W / 2 - 0.065;
  const end = D / 2 - 0.08;
  for (const side of [-1, 1]) {
    b.round("wood", 0.13, H + 0.37, 0.15, side * postX, 0, -end, 0.022);
    b.round("wood", 0.13, H - 0.04, 0.15, side * postX, 0, end, 0.022);
    b.round("wood", 0.105, 0.15, 2 * end, side * postX, mattress - 0.15, 0, 0.015);
  }
  b.box("dark", W - 0.19, 0.055, D - 0.2, 0, mattress - 0.055, 0);
  b.round("wood", W - 0.14, 0.17, 0.075, 0, mattress - 0.12, end, 0.014);
  for (let plank = 0; plank < 3; plank++) {
    b.round("wood", W - 0.12, 0.108, 0.075, 0, H - 0.08 + plank * 0.115, -end, 0.014);
  }
  b.round("wood", W, 0.052, 0.13, 0, H + 0.27, -end, 0.02);

  b.round("linen", W - 0.13, 0.16, D - 0.18, 0, mattress, 0, 0.065);
  b.round("linen", W - 0.125, 0.014, D - 0.175, 0, H - 0.11, 0, 0.007);
  const pillowWidth = Math.min(W * 0.68, 0.96);
  const pillowZ = -D / 2 + 0.51;
  b.round("linen", pillowWidth, 0.135, 0.46, 0, H - 0.004, pillowZ, 0.067);
  b.round("linen", pillowWidth + 0.016, 0.016, 0.476, 0, H + 0.047, pillowZ, 0.008);

  // A folded cover sits across the foot with shallow wrinkles and a hanging edge.
  const cover = (slot: Slot, from: number, to: number, lift: number) => {
    const cloth = new PlaneGeometry(2, 1, 48, slot === "linen" ? 1 : 18);
    const positions = cloth.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const u = positions.getX(i), t = from + (to - from) * (0.5 - positions.getY(i));
      const top = Math.min(t / 0.77, 1);
      const overhang = Math.max(0, (t - 0.77) / 0.23);
      const edge = Math.max(0, (Math.abs(u) - 0.97) / 0.03);
      const wrinkles = Math.cos(u * 10 + t * 8) * 0.013 + Math.sin(u * 17 - t * 9) * 0.006;
      const fold = 0.037 * Math.exp(-Math.pow((t - 0.12 - u * 0.023) / 0.09, 2));
      positions.setXYZ(i,
        u * (W / 2 - 0.018) + 0.012 * Math.sin(t * 6),
        H + 0.025 + wrinkles + fold - 0.045 * edge - 0.16 * overhang ** 2 + lift,
        D / 2 - 0.79 + 0.74 * top + 0.039 * overhang + 0.016 * Math.sin(u * 2.3 + t) * (1 - overhang));
    }
    cloth.computeVertexNormals();
    b.push(slot, cloth);
  };
  cover("fabric", 0, 1, 0);
  cover("linen", 0.073, 0.092, 0.006);
  cover("linen", 0.108, 0.119, 0.006);
}
function bunk(b: B, W: number, H: number, D: number) {
  // two narrow beds stacked; length runs along the longer axis (rotated by the caller)
  const post = 0.07;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box("wood", post, H, post, sx * (W / 2 - post / 2), 0, sz * (D / 2 - post / 2));
  for (const y of [0.25, H * 0.6]) {
    b.box("wood", W, 0.1, D, 0, y, 0);
    b.box("linen", W - 0.12, 0.12, D - 0.1, 0, y + 0.1, 0);
    b.box("fabric", W - 0.08, 0.05, D * 0.6, 0, y + 0.22, D * 0.18);
    b.box("linen", W - 0.3, 0.1, 0.3, 0, y + 0.22, -D / 2 + 0.25);
  }
}
function wardrobe(b: B, W: number, H: number, D: number) {
  b.box("wood", W, H - 0.1, D, 0, 0.1, 0);
  b.box("dark", W - 0.08, 0.1, D - 0.06, 0, 0, 0);
  b.box("wood", W + 0.08, 0.08, D + 0.06, 0, H - 0.08, 0.01);
  const dw = (W - 0.12) / 2;
  for (const sx of [-1, 1]) {
    b.box("dark", dw - 0.04, H - 0.4, 0.02, sx * (dw / 2 + 0.02), 0.2, D / 2);
    b.box("gold", 0.025, 0.14, 0.03, sx * 0.05, H * 0.5, D / 2 + 0.01);
  }
}
function nightstand(b: B, W: number, H: number, D: number) {
  b.box("wood", W, H - 0.05, D, 0, 0.05, 0);
  legs(b, W, D, 0.05, 0.05, 0.02);
  b.box("wood", W + 0.04, 0.03, D + 0.04, 0, H - 0.03, 0);
  b.box("dark", W - 0.08, H * 0.28, 0.02, 0, H * 0.55, D / 2);
  b.box("gold", 0.08, 0.02, 0.02, 0, H * 0.69, D / 2 + 0.015);
  b.cyl("metal", 0.06, 0.03, 0, H, 0, "y", 10);
  b.cyl("linen", 0.025, 0.12, 0, H + 0.03, 0, "y", 8);
  b.box("glow", 0.02, 0.035, 0.02, 0, H + 0.15, 0);
}
function counter(b: B, W: number, H: number, D: number) {
  b.box("wood", W, H - 0.06, D - 0.04, 0, 0, -0.02);
  b.box("dark", W - 0.04, 0.08, D - 0.1, 0, 0, 0.01); // toe kick
  b.box("stone", W + 0.04, 0.06, D + 0.02, 0, H - 0.06, 0); // worktop
  const doors = Math.max(1, Math.round(W / 0.6));
  const dw = (W - 0.08) / doors;
  for (let i = 0; i < doors; i++) {
    const x = -W / 2 + 0.04 + dw * (i + 0.5);
    b.box("wood", dw - 0.05, H - 0.32, 0.025, x, 0.12, D / 2 - 0.02);
    b.box("metal", 0.1, 0.02, 0.025, x, H - 0.32, D / 2 + 0.005);
  }
  // crockery: a pot, a jug and a cutting board
  b.cyl("metal", 0.13, 0.16, -W * 0.28, H, 0, "y", 14);
  b.cyl("stone", 0.07, 0.22, W * 0.05, H, -D * 0.15, "y", 10, 0.09);
  b.box("wood", 0.36, 0.025, 0.24, W * 0.3, H, 0.02);
}
function stove(b: B, W: number, H: number, D: number) {
  const body = Math.min(H, 0.9);
  b.box("metal", W, body - 0.08, D, 0, 0.08, 0);
  legs(b, W, D, 0.08, 0.07, 0.02, "metal");
  b.box("metal", W + 0.04, 0.04, D + 0.04, 0, body - 0.04, 0);
  b.box("dark", W * 0.5, body * 0.32, 0.02, 0, body * 0.25, D / 2 + 0.005); // firebox door
  b.box("glow", W * 0.36, 0.05, 0.02, 0, body * 0.3, D / 2 + 0.012);
  b.cyl("metal", 0.09, Math.max(0.3, H - body) + 1.4, 0, body, -D * 0.25, "y", 10); // flue pipe
  b.cyl("metal", 0.16, 0.12, -W * 0.2, body, D * 0.18, "y", 12); // kettle
}
function fireplace(b: B, W: number, H: number, D: number) {
  // stone surround with a dark firebox, logs, glowing embers and a wooden mantel
  const jamb = Math.min(0.3, W * 0.22), open = Math.min(H * 0.55, 1);
  b.box("stone", jamb, open, D, -W / 2 + jamb / 2, 0, 0);
  b.box("stone", jamb, open, D, W / 2 - jamb / 2, 0, 0);
  b.box("stone", W, H - open, D, 0, open, 0);
  b.box("dark", W - 2 * jamb, open, D * 0.5, 0, 0, -D * 0.25);
  b.box("stone", W + 0.2, 0.08, D + 0.3, 0, 0, 0.15); // hearth stone
  b.box("wood", W + 0.16, 0.08, D + 0.12, 0, open + 0.05, 0.06); // mantel
  for (const i of [-1, 1]) b.cyl("dark", 0.06, (W - 2 * jamb) * 0.8, 0, 0.14 + (i > 0 ? 0.1 : 0), i * 0.06, "x", 8);
  b.box("glow", (W - 2 * jamb) * 0.7, 0.06, D * 0.3, 0, 0.08, 0);
  b.cyl("metal", 0.05, 0.2, -W * 0.25, open + 0.13, 0.02, "y", 8); // mantel candlesticks
  b.cyl("metal", 0.05, 0.2, W * 0.25, open + 0.13, 0.02, "y", 8);
}
function sofa(b: B, W: number, H: number, D: number) {
  const seatH = Math.min(0.42, H * 0.8);
  b.box("wood", W, 0.1, D, 0, 0.05, 0);
  legs(b, W, D, 0.05, 0.06, 0.04);
  b.box("fabric", W - 0.3, seatH - 0.15, D - 0.2, 0, 0.15, 0.08);
  const cushions = Math.max(1, Math.round((W - 0.3) / 0.7));
  const cw = (W - 0.3) / cushions;
  for (let i = 0; i < cushions; i++) b.box("fabric", cw - 0.03, 0.08, D - 0.24, -W / 2 + 0.15 + cw * (i + 0.5), seatH, 0.1);
  b.box("fabric", W - 0.3, 0.5, 0.2, 0, 0.15, -D / 2 + 0.1); // backrest
  b.box("fabric", W - 0.3, H, 0.18, 0, 0.15, -D / 2 + 0.09);
  for (const sx of [-1, 1]) b.box("fabric", 0.15, seatH + 0.12, D, sx * (W / 2 - 0.075), 0.15, 0);
}
function crate(b: B, W: number, H: number, D: number) {
  b.box("wood", W - 0.02, H - 0.02, D - 0.02, 0, 0.01, 0);
  const e = 0.05;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box("dark", e, H, e, sx * (W / 2 - e / 2), 0, sz * (D / 2 - e / 2));
  for (const y of [0, H - e]) {
    for (const sz of [-1, 1]) b.box("dark", W, e, e, 0, y, sz * (D / 2 - e / 2));
    for (const sx of [-1, 1]) b.box("dark", e, e, D, sx * (W / 2 - e / 2), y, 0);
  }
  b.box("dark", Math.hypot(W, H) * 0.92, e, 0.02, 0, H / 2 - e / 2, D / 2); // diagonal brace (flattened)
}
function barrel(b: B, W: number, H: number, D: number) {
  const r = Math.min(W, D) / 2;
  b.cyl("wood", r * 0.86, H * 0.5, 0, 0, 0, "y", 16, r);
  b.cyl("wood", r, H * 0.5, 0, H * 0.5, 0, "y", 16, r * 0.86);
  for (const y of [0.08, 0.3, 0.66, 0.88]) b.cyl("metal", r * (y < 0.2 || y > 0.8 ? 0.9 : 0.99) + 0.012, 0.035, 0, H * y, 0, "y", 16);
  b.cyl("dark", r * 0.8, 0.01, 0, H, 0, "y", 16);
}
function chest(b: B, W: number, H: number, D: number) {
  const body = H * 0.68;
  b.box("wood", W, body, D, 0, 0, 0);
  b.cyl("wood", D / 2, W, 0, body, 0, "x", 12); // domed lid (lower half hidden in the body)
  for (const x of [-W / 2 + 0.1, 0, W / 2 - 0.1]) {
    b.box("gold", 0.05, body + 0.01, D + 0.02, x, 0, 0);
    b.cyl("gold", D / 2 + 0.012, 0.05, x, body, 0, "x", 12);
  }
  b.box("gold", 0.12, 0.14, 0.03, 0, body - 0.12, D / 2 + 0.01); // lock plate
}
function hay(b: B, W: number, H: number, D: number) {
  b.box("straw", W, H, D, 0, 0, 0);
  for (const t of [-0.28, 0.28]) {
    if (W >= D) b.box("dark", 0.025, H + 0.01, D + 0.01, t * W, -0.005, 0);
    else b.box("dark", W + 0.01, H + 0.01, 0.025, 0, -0.005, t * D);
  }
}
function anvil(b: B, W: number, H: number, D: number) {
  b.cyl("wood", Math.min(W, D) * 0.48, H * 0.55, 0, 0, 0, "y", 12); // stump
  b.box("metal", W * 0.4, H * 0.18, D * 0.5, 0, H * 0.55, 0);
  b.box("metal", W * 0.25, H * 0.12, D * 0.35, 0, H * 0.73, 0);
  b.box("metal", W * 0.75, H * 0.15, D * 0.62, -W * 0.05, H * 0.85, 0);
  b.cyl("metal", D * 0.22, W * 0.3, W * 0.45, H * 0.92, 0, "x", 10, D * 0.04); // horn
}
function rack(b: B, W: number, H: number, D: number) {
  for (const sx of [-1, 1]) b.box("wood", 0.08, H, D, sx * (W / 2 - 0.04), 0, 0);
  for (const y of [0.12, H * 0.5, H - 0.1]) b.box("wood", W, 0.06, 0.06, 0, y, -D / 2 + 0.08);
  const n = Math.max(2, Math.floor(W / 0.3));
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + 0.2 + (i * (W - 0.4)) / Math.max(1, n - 1);
    b.cyl("wood", 0.02, H * 0.75, x, 0.14, -D / 2 + 0.14, "y", 6); // hafts
    if (i % 2) b.box("metal", 0.03, 0.22, 0.18, x, H * 0.75, -D / 2 + 0.14); // axe / blade heads
    else b.box("metal", 0.12, 0.05, 0.05, x, H * 0.82, -D / 2 + 0.14); // hammer heads
  }
}
function column(b: B, W: number, H: number, D: number) {
  const r = Math.min(W, D) / 2;
  b.box("stone", W, 0.25, D, 0, 0, 0);
  b.cyl("stone", r * 0.78, H - 0.55, 0, 0.25, 0, "y", 16, r * 0.84);
  b.box("stone", W, 0.3, D, 0, H - 0.3, 0);
}
function throne(b: B, W: number, H: number, D: number) {
  b.box("gold", W, 0.5, D, 0, 0, 0);
  b.box("fabric", W - 0.2, 0.1, D - 0.15, 0, 0.5, 0.05);
  b.box("gold", W, H - 0.5, 0.15, 0, 0.5, -D / 2 + 0.075);
  b.box("fabric", W - 0.3, H - 0.9, 0.05, 0, 0.7, -D / 2 + 0.17);
  for (const sx of [-1, 1]) {
    b.box("gold", 0.14, 0.4, D, sx * (W / 2 - 0.07), 0.5, 0);
    b.cyl("gold", 0.08, 0.25, sx * (W / 2 - 0.07), H, -D / 2 + 0.075, "y", 8, 0.02);
  }
}

const BUILD: Record<FurnitureKind, (b: B, W: number, H: number, D: number, seed: number) => void> = {
  table, desk, chair, bench: (b, W, H, D) => bench(b, W, H, D), pew: (b, W, H, D) => bench(b, W, H, D, true),
  bookshelf, bed, bunk, wardrobe, nightstand, counter, stove, fireplace, sofa, crate, barrel, chest, hay, anvil, rack, column, throne,
};

export type Facing = "+x" | "-x" | "+z" | "-z";
const cache = new Map<string, Partial<Record<Slot, BufferGeometry>>>();
/** merged geometry per material slot for one furniture piece, in its prop box's local frame (base at y=0) */
export function furnitureGeometry(kind: FurnitureKind, w: number, h: number, d: number, face: Facing) {
  const key = `${kind}|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${face}`;
  let out = cache.get(key);
  if (out) return out;
  const sideways = face === "+x" || face === "-x";
  const b = builder();
  BUILD[kind](b, sideways ? d : w, h, sideways ? w : d, Math.round((w * 13 + d * 7 + h * 3) * 10));
  const angle = { "+z": 0, "+x": Math.PI / 2, "-z": Math.PI, "-x": -Math.PI / 2 }[face];
  out = {};
  for (const [slot, list] of Object.entries(b.parts) as [Slot, BufferGeometry[]][]) {
    const unindexed = list.some((geo) => !geo.index);
    const compatible = unindexed ? list.map((geo) => geo.index ? geo.toNonIndexed() : geo) : list;
    const merged = mergeGeometries(compatible);
    compatible.forEach((geo, i) => { if (geo !== list[i]) geo.dispose(); });
    list.forEach((g) => g.dispose());
    if (merged) out[slot] = merged.rotateY(angle);
  }
  cache.set(key, out);
  return out;
}

const metal = new MeshStandardMaterial({ color: "#3d3f44", metalness: 0.65, roughness: 0.42 });
const gold = new MeshStandardMaterial({ color: "#c9a24a", metalness: 0.8, roughness: 0.3 });
const dark = new MeshStandardMaterial({ color: "#2a1d14", roughness: 0.85 });
const books = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
const glow = new MeshStandardMaterial({ color: "#ff8a2a", emissive: "#ff6a10", emissiveIntensity: 1.8 });
const lighten = (color: string, k: number) => "#" + new Color(color).lerp(new Color("#ffffff"), k).getHexString();
/** materials for a piece: wood takes the prop colour as its stain, fabric takes it as its dye */
export function furnitureMaterial(slot: Slot, color: string, kind: FurnitureKind): MeshStandardMaterial {
  const fabricKind = kind === "bed" || kind === "bunk" || kind === "sofa" || kind === "throne";
  switch (slot) {
    case "wood": return shared("oak", 0.9, fabricKind || kind === "column" ? "#9a6a44" : lighten(color, 0.35), 0.35);
    case "fabric": return shared("canvas", 0.5, fabricKind ? color : "#7a2f2a", kind === "bed" ? 0.42 : 0.3);
    case "linen": return shared("canvas", 0.5, kind === "bed" ? "#e8ddc7" : "#efe6d2", kind === "bed" ? 0.38 : 0.25);
    case "stone": return shared("stone", 1.1, kind === "counter" ? "#cfc8bb" : "#b5ada0", 0.4);
    case "straw": return shared("canvas", 0.35, "#d9b35a", 0.6);
    case "metal": return metal;
    case "gold": return gold;
    case "dark": return dark;
    case "books": return books;
    case "glow": return glow;
  }
}
