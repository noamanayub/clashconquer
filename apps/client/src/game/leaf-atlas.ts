import { DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from "three";
import { LEAF_CELL, PINE_PICTURE, pineBranches } from "./tree-geometry";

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
      const k = i / n, [px, py] = along(twig, k), s = t * 211 + i, b = a + (i % 2 ? 1 : -1) * (0.5 + hash(s) * 0.45), l = (6 + hash(s + 4) * 4.5) * (1 - k * 0.35), v = hash(s + 7);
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
/** the whole pine from the side, put together from the boughs of the near one; this is what stands in the distance */
function farPine(g: G, snow: boolean, left: number) {
  const [high, wide] = PINE_PICTURE, w = CELL * 0.42, sx = w / wide, sy = CELL / high, middle = left + w / 2;
  g.save(); g.beginPath(); g.rect(left, 0, w, CELL); g.clip();
  g.fillStyle = "rgb(58,48,40)"; g.beginPath(); g.moveTo(middle - 0.26 * sx, CELL); g.lineTo(middle + 0.26 * sx, CELL); g.lineTo(middle, CELL - 8.3 * sy); g.fill();
  const boughs = pineBranches(false).map((b) => ({ ...b, across: Math.cos(b.turn), front: Math.sin(b.turn) }));
  const draw = (b: (typeof boughs)[number], cell: number, thin = 1, up = 0) => {
    const reach = b.length * (0.35 + 0.65 * Math.abs(b.across)), half = (0.2 * b.length + 0.17) * 1.35 * thin;
    g.save(); g.translate(middle, CELL - (b.y + up) * sy); g.scale(sx, sy);
    g.rotate(Math.atan2(b.across, b.rise + (b.front > 0 ? -0.35 * b.front : 0)));
    g.drawImage(g.canvas, (cell % 4) * CELL, Math.floor(cell / 4) * CELL, CELL, CELL, -half, -reach, half * 2, reach); g.restore();
  };
  // the boughs behind the trunk first, in shade; then the front from the bottom up
  for (const b of boughs) if (b.front < 0) draw(b, LEAF_CELL.pine);
  g.globalCompositeOperation = "source-atop"; g.fillStyle = "rgba(14,22,16,0.5)"; g.fillRect(left, 0, w, CELL); g.globalCompositeOperation = "source-over";
  for (const b of boughs) if (b.front >= 0) {
    // each bough throws a shadow on the ones under it
    g.globalAlpha = 0.7; g.globalCompositeOperation = "source-atop"; g.fillStyle = "rgb(12,20,16)";
    g.beginPath(); g.ellipse(middle + b.across * b.length * 0.5 * sx, CELL - (b.y - 0.28) * sy, (0.25 + b.length * 0.3) * sx, 0.2 * sy, 0, 0, 7); g.fill();
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    draw(b, LEAF_CELL.pine); if (snow && hash(b.s) < 0.72) draw(b, LEAF_CELL.snow, 0.34, 0.1);
  }
  g.drawImage(g.canvas, 0, CELL, CELL, CELL, middle - 0.22 * sx, 0, 0.44 * sx, 1.4 * sy);
  g.restore();
}
function barkCell(g: G) {
  g.save(); g.beginPath(); g.rect(CELL * 0.87, 0, CELL, CELL); g.clip(); g.fillStyle = "rgb(168,162,154)"; g.fillRect(0, 0, CELL, CELL);
  for (let i = 0; i < 420; i++) { const v = 90 + hash(i) * 130, x = 220 + hash(i + 7) * 36, y = hash(i + 13) * 256; g.strokeStyle = `rgba(${v},${v * 0.97},${v * 0.92},0.6)`; g.lineWidth = 1 + hash(i + 3) * 4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (hash(i + 5) - 0.5) * 12, y + 20 + hash(i + 9) * 60); g.stroke(); }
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
  cell(LEAF_CELL.dense, () => denseSpray(g)); cell(LEAF_CELL.pine, () => pineSpray(g)); cell(LEAF_CELL.snow, () => snowClumps(g)); cell(LEAF_CELL.bark, () => { barkCell(g); farPine(g, false, 0); farPine(g, true, CELL * 0.43); });
  const from = g.getImageData(0, 0, W, H).data, data = new Uint8Array(from.length);
  // empty pixels take the colour of their cell, or the smaller copies of the picture get black rims
  const empty = [[142, 146, 122], [142, 146, 122], [142, 146, 122], [142, 146, 122], [60, 76, 44], [192, 206, 230], [142, 146, 122], [168, 162, 154]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, o = ((H - 1 - y) * W + x) * 4, a = from[i + 3], at = Math.floor(y / CELL) * 4 + Math.floor(x / CELL), fill = empty[at === LEAF_CELL.bark && x % CELL < CELL * 0.86 ? LEAF_CELL.pine : at];
    for (let c = 0; c < 3; c++) data[o + c] = a > 8 ? from[i + c] : fill[c];
    data[o + 3] = a;
  }
  atlas = new DataTexture(data, W, H);
  atlas.colorSpace = SRGBColorSpace; atlas.magFilter = LinearFilter; atlas.minFilter = LinearMipmapLinearFilter; atlas.generateMipmaps = true; atlas.anisotropy = 4; atlas.needsUpdate = true;
  return atlas;
}
