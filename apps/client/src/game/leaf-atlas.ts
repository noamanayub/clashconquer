import { DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from "three";
import { LEAF_CELL, PINE_PICTURE, pineGeometry } from "./tree-geometry";

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const CELL = 256, W = CELL * 4, H = CELL * 2;
type G = CanvasRenderingContext2D;

/** one leaf lying along +x, folded at its midrib so one half takes the light and the other does not */
function leaf(g: G, x: number, y: number, turn: number, length: number, lobed: boolean, light: number, seed: number) {
  const l = length, w = l * (lobed ? 0.3 : 0.33), warm = (hash(seed) - 0.5) * 26;
  g.save(); g.translate(x, y); g.rotate(turn); g.scale(1, 0.72 + hash(seed + 1) * 0.4);
  for (const s of [-1, 1]) {
    const v = light * (s < 0 ? 1 : 0.8);
    g.fillStyle = `rgb(${v + warm},${v + 4},${v * 0.86 - warm})`;
    g.beginPath(); g.moveTo(0, 0);
    if (lobed) {
      g.quadraticCurveTo(l * 0.16, s * w * 0.95, l * 0.27, s * w * 0.55); g.quadraticCurveTo(l * 0.36, s * w * 1.5, l * 0.52, s * w * 0.68);
      g.quadraticCurveTo(l * 0.62, s * w * 1.55, l * 0.78, s * w * 0.6); g.quadraticCurveTo(l * 0.9, s * w * 0.95, l, 0);
    } else g.bezierCurveTo(l * 0.15, s * w * 1.5, l * 0.65, s * w * 1.35, l, 0);
    g.closePath(); g.fill();
  }
  g.strokeStyle = `rgba(${light + 34},${light + 38},${light * 0.95},0.7)`; g.lineWidth = 0.7;
  g.beginPath(); g.moveTo(-l * 0.14, 0); g.lineTo(l * 0.92, 0); g.stroke();
  g.restore();
}
/** a twig with side twigs and their leaves, growing up from the foot of the cell */
function broadSpray(g: G, seed: number, lobed: boolean) {
  const twigs: [number, number, number, number][] = [[128, 252, -Math.PI / 2, 178]];
  for (let i = 0; i < 9; i++) twigs.push([128 + (hash(seed + i) - 0.5) * 12, 226 - i * 17, -Math.PI / 2 + (i % 2 ? 1 : -1) * (0.62 + hash(seed + i + 40) * 0.5), 108 - Math.abs(i - 3.4) * 9]);
  const leaves: [number, number, number, number][] = [];
  twigs.forEach(([x, y, a, len], t) => {
    g.strokeStyle = "rgb(120,104,78)"; g.lineWidth = t ? 1.6 : 3; g.beginPath(); g.moveTo(x, y);
    const n = Math.round(len / 7.8);
    for (let i = 1; i <= n; i++) {
      const k = i / n, bend = a + Math.sin(k * 2.2 + t) * 0.18, px = x + Math.cos(bend) * len * k, py = y + Math.sin(bend) * len * k + k * k * 9;
      g.lineTo(px, py);
      if (t || k > 0.35) leaves.push([px, py, i === n ? bend : bend + (i % 2 ? 1 : -1) * (0.5 + hash(seed + t * 31 + i) * 0.9), seed + t * 57 + i * 3]);
    }
    g.stroke();
  });
  // those behind first and darker
  leaves.sort((p, q) => hash(p[3]) - hash(q[3]));
  leaves.forEach(([x, y, a, s], i) => {
    const l = 16 + hash(s + 9) * 9, px = Math.max(l, Math.min(256 - l, x)), py = Math.max(l + 1, y);
    leaf(g, px, py, a, l, lobed, 118 + (i / leaves.length) * 82 + hash(s + 5) * 26, s);
  });
}
function denseSpray(g: G) {
  // seven tufts with sky between them, so a far crown has a broken edge; the outer ones (up) stand in the light
  const tufts = [[128, 176, 62], [78, 142, 50], [180, 146, 50], [128, 104, 54], [66, 82, 42], [190, 86, 42], [126, 48, 40]];
  for (let i = 0; i < 460; i++) {
    const [x, y, r] = tufts[Math.floor((i / 460) * 7)], a = hash(i * 3 + 1) * 6.283, d = Math.sqrt(hash(i * 5 + 2)) * r * (1 + 0.16 * Math.sin(a * 5 + x)), py = y + Math.sin(a) * d * 0.86;
    leaf(g, x + Math.cos(a) * d, py, a + (hash(i * 11) - 0.5) * 3, 11 + hash(i * 7) * 7, i % 2 > 0, 104 + (1 - py / 256) * 74 - (Math.sin(a) * d) / r * 22 + hash(i * 13) * 34, i * 9);
  }
}
/** the twigs of one pine bough, growing up from the foot of the cell: [x, y, direction, length] */
const PINE_TWIGS: [number, number, number, number][] = [[128, 254, -Math.PI / 2, 246]];
for (let i = 0; i < 22; i++) {
  const k = i / 22, turn = i % 2 ? 1 : -1, a = -Math.PI / 2 + turn * (0.98 - k * 0.3 + (hash(i + 3) - 0.5) * 0.3), len = (104 * (1 - k) ** 0.7 + 14) * (0.62 + hash(i) * 0.5), y = 243 - k * 224;
  PINE_TWIGS.push([128, y, a, len]);
  if (len > 42) PINE_TWIGS.push([128 + Math.cos(a) * len * 0.45, y + Math.sin(a) * len * 0.45, a - turn * 0.62, len * 0.42]);
}
const along = ([x, y, a, len]: [number, number, number, number], k: number): [number, number] => [x + Math.cos(a) * len * k, y + Math.sin(a) * len * k + (a === -Math.PI / 2 ? 0 : k * k * 10)];
function pineSpray(g: G) {
  PINE_TWIGS.forEach((twig, t) => {
    const [x, y, a, len] = twig, n = Math.round(len / 1.25);
    g.strokeStyle = "rgb(74,58,42)"; g.lineWidth = t ? 1.6 : 3.4; g.beginPath(); g.moveTo(x, y); g.lineTo(...along(twig, 1)); g.stroke();
    for (let i = 0; i < n; i++) {
      const k = i / n, [px, py] = along(twig, k), s = t * 211 + i, b = a + (i % 2 ? 1 : -1) * (0.5 + hash(s) * 0.45), l = (6 + hash(s + 4) * 4.5) * (1 - k * 0.7), v = hash(s + 7);
      // old needles near the wood are dark, this year's at the tips are light
      g.strokeStyle = `rgb(${34 + v * 30 + k * 48},${48 + v * 34 + k * 48},${42 + v * 24 + k * 30})`; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(b) * l, py + Math.sin(b) * l); g.stroke();
    }
  });
}
/** snow caught on a bough: heaps of unequal size with bare needles between them */
function snowClumps(g: G) {
  PINE_TWIGS.forEach((twig, t) => {
    for (let i = 0; i < twig[3] / 7; i++) {
      const k = i / (twig[3] / 7), s = t * 97 + i, heap = hash(Math.floor(k * (t ? 2 : 6)) + t * 13);
      if (heap < 0.4) continue;
      const [x, y] = along(twig, k), r = (3 + heap * 6) * (0.7 + hash(s) * 0.6) * (1 - k * 0.35);
      for (let j = 0; j < 3; j++) {
        const v = 188 + j * 12 + hash(s + j) * 14;
        g.fillStyle = `rgb(${v - 14},${v + 2},${Math.min(255, v + 32)})`;
        g.beginPath(); g.ellipse(x + (hash(s + j + 5) - 0.5) * r * 1.3, y + (hash(s + j + 9) - 0.5) * r * 1.1 - j, r * (1 - j * 0.2), r * (0.5 - j * 0.1), (hash(s + j) - 0.5) * 0.8, 0, 7); g.fill();
      }
    }
  });
}
/** The near pine seen from the side, written into the finished picture: this is what stands in the distance.
 *  Drawn twice as large with a depth buffer, then halved, so its outline stays soft. */
function farPine(data: Uint8Array, snow: boolean, left: number) {
  const [high, wide] = PINE_PICTURE, w = Math.floor(CELL * 0.42), ww = w * 2, hh = CELL * 2, depth = new Float32Array(ww * hh).fill(-99), color = new Float32Array(ww * hh * 3), { trunk, crown } = pineGeometry(snow);
  for (const g of [trunk, crown]) {
    const p = g.getAttribute("position"), uv = g.getAttribute("uv"), c = g.getAttribute("color"), index = g.index!.array;
    const X = (k: number) => (p.getX(k) / wide + 0.5) * ww, Y = (k: number) => (p.getY(k) / high) * hh;
    for (let t = 0; t < index.length; t += 3) {
      const [i, j, k] = [index[t]!, index[t + 1]!, index[t + 2]!], xi = X(i), yi = Y(i), xj = X(j) - xi, yj = Y(j) - yi, xk = X(k) - xi, yk = Y(k) - yi, area = xj * yk - xk * yj;
      if (Math.abs(area) < 0.01) continue;
      const mix = (get: (n: number) => number, b: number, d: number) => get(i) * (1 - b - d) + get(j) * b + get(k) * d;
      for (let y = Math.max(0, Math.ceil(yi + Math.min(0, yj, yk))); y <= Math.min(hh - 1, yi + Math.max(0, yj, yk)); y++) for (let x = Math.max(0, Math.ceil(xi + Math.min(0, xj, xk))); x <= Math.min(ww - 1, xi + Math.max(0, xj, xk)); x++) {
        const b = ((x - xi) * yk - xk * (y - yi)) / area, d = (xj * (y - yi) - (x - xi) * yj) / area, o = y * ww + x;
        if (b < 0 || d < 0 || b + d > 1) continue;
        const z = mix((n) => p.getZ(n), b, d);
        if (z <= depth[o]!) continue;
        const from = g === trunk ? -1 : (Math.floor(mix((n) => uv.getY(n), b, d) * H) * W + Math.floor(mix((n) => uv.getX(n), b, d) * W)) * 4;
        if (from >= 0 && data[from + 3]! < 110) continue;
        // boughs at the back stand in the shade of those in front; the square root turns light into picture values
        const lit = Math.sqrt(mix((n) => c.getX(n), b, d) * (0.72 + 0.28 * Math.max(-1, Math.min(1, z))));
        depth[o] = z;
        for (let n = 0; n < 3; n++) color[o * 3 + n] = (from < 0 ? 58 - n * 9 : data[from + n]!) * lit;
      }
    }
  }
  for (let y = 0; y < CELL; y++) for (let x = 0; x < w; x++) {
    const to = (y * W + 3 * CELL + left + x) * 4, sum = [0, 0, 0];
    let n = 0;
    for (const o of [0, 1, ww, ww + 1]) { const q = y * 2 * ww + x * 2 + o; if (depth[q]! > -99) { n++; for (let c = 0; c < 3; c++) sum[c]! += color[q * 3 + c]!; } }
    if (n) for (let c = 0; c < 3; c++) data[to + c] = Math.min(255, sum[c]! / n);
    data[to + 3] = n * 63.75;
  }
}
function barkCell(g: G) {
  g.save(); g.beginPath(); g.rect(CELL * 0.87, 0, CELL, CELL); g.clip(); g.fillStyle = "rgb(168,162,154)"; g.fillRect(0, 0, CELL, CELL);
  for (let i = 0; i < 420; i++) { const v = 40 + hash(i) * 190, x = 220 + hash(i + 7) * 36, y = hash(i + 13) * 256; g.strokeStyle = `rgba(${v},${v * 0.97},${v * 0.92},0.6)`; g.lineWidth = 1 + hash(i + 3) * 4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (hash(i + 5) - 0.5) * 12, y + 20 + hash(i + 9) * 60); g.stroke(); }
  g.restore();
}
let atlas: DataTexture | undefined;
/** every kind of foliage in one picture, so all trees share one material. Leaf cells are near grey: each tree tints them. */
export function leafAtlas() {
  if (atlas) return atlas;
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const g = canvas.getContext("2d", { willReadFrequently: true })!; g.lineCap = "round";
  const cell = (at: number, paint: () => void) => { g.save(); g.translate((at % 4) * CELL, Math.floor(at / 4) * CELL); g.beginPath(); g.rect(0, 0, CELL, CELL); g.clip(); paint(); g.restore(); };
  cell(LEAF_CELL.oak, () => broadSpray(g, 3, true)); cell(LEAF_CELL.oak2, () => broadSpray(g, 71, true));
  cell(LEAF_CELL.lime, () => broadSpray(g, 140, false)); cell(LEAF_CELL.lime2, () => broadSpray(g, 209, false));
  cell(LEAF_CELL.dense, () => denseSpray(g)); cell(LEAF_CELL.pine, () => pineSpray(g)); cell(LEAF_CELL.snow, () => snowClumps(g)); cell(LEAF_CELL.bark, () => barkCell(g));
  const from = g.getImageData(0, 0, W, H).data, data = new Uint8Array(from.length);
  // empty pixels take the colour of their cell, or the smaller copies of the picture get black rims
  const empty = [[142, 146, 122], [142, 146, 122], [142, 146, 122], [142, 146, 122], [60, 76, 44], [192, 206, 230], [142, 146, 122], [168, 162, 154]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, o = ((H - 1 - y) * W + x) * 4, a = from[i + 3], at = Math.floor(y / CELL) * 4 + Math.floor(x / CELL), fill = empty[at === LEAF_CELL.bark && x % CELL < CELL * 0.86 ? LEAF_CELL.pine : at];
    for (let c = 0; c < 3; c++) data[o + c] = a > 8 ? from[i + c] : fill[c];
    data[o + 3] = a;
  }
  farPine(data, false, 0); farPine(data, true, Math.floor(CELL * 0.43));
  atlas = new DataTexture(data, W, H);
  atlas.colorSpace = SRGBColorSpace; atlas.magFilter = LinearFilter; atlas.minFilter = LinearMipmapLinearFilter; atlas.generateMipmaps = true; atlas.anisotropy = 4; atlas.needsUpdate = true;
  return atlas;
}
