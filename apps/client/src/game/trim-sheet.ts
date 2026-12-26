// Single 512x512 procedural PBR trim sheet (albedo + OpenGL normal map) shared across resource nodes and props.
// 4x2 grid of 128x256? No: 4 columns x 2 rows inside 512x512 -> 128x256 px per cell with 2 px padding to prevent mip bleed.
import {
  CanvasTexture,
  MeshStandardMaterial,
  NoColorSpace,
  SRGBColorSpace,
  type BufferGeometry,
} from "three";
import { hash } from "./avatar-textures";

const W = 512;
const H = 512;
const COLS = 4;
const ROWS = 2;
const CELL_W = W / COLS;
const CELL_H = H / ROWS;
const PAD = 3;

export type TrimCell =
  | "bark"
  | "woodCut"
  | "moss"
  | "stone"
  | "iron"
  | "chestWood"
  | "brass"
  | "gem";

const CELL_INDEX: Record<TrimCell, number> = {
  bark: 0,
  woodCut: 1,
  moss: 2,
  stone: 3,
  iron: 4,
  chestWood: 5,
  brass: 6,
  gem: 7,
};

export function trimBounds(cell: TrimCell): [u0: number, v0: number, u1: number, v1: number] {
  const idx = CELL_INDEX[cell];
  const col = idx % COLS;
  const row = Math.floor(idx / COLS);
  const x0 = col * CELL_W + PAD;
  const x1 = (col + 1) * CELL_W - PAD;
  const y0 = row * CELL_H + PAD;
  const y1 = (row + 1) * CELL_H - PAD;
  return [x0 / W, 1 - y1 / H, x1 / W, 1 - y0 / H];
}

/** Remaps a geometry's UVs into the chosen trim-sheet cell (creating UVs if absent). */
export function mapTrimUv<T extends BufferGeometry>(geo: T, cell: TrimCell): T {
  const uv = geo.getAttribute("uv");
  if (!uv) return geo;
  const [u0, v0, u1, v1] = trimBounds(cell);
  const du = u1 - u0;
  const dv = v1 - v0;
  for (let i = 0; i < uv.count; i++) {
    const u = Math.max(0, Math.min(1, uv.getX(i)));
    const v = Math.max(0, Math.min(1, uv.getY(i)));
    uv.setXY(i, u0 + u * du, v0 + v * dv);
  }
  uv.needsUpdate = true;
  return geo;
}

function buildTrimMaps(): { map: CanvasTexture; normalMap: CanvasTexture } | null {
  if (typeof document === "undefined") return null;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = W;
  colorCanvas.height = H;
  const g = colorCanvas.getContext("2d");
  const nCanvas = document.createElement("canvas");
  nCanvas.width = W;
  nCanvas.height = H;
  const ng = nCanvas.getContext("2d");
  if (!g || !ng) return null;

  const height = new Float32Array(W * H);
  const fillCell = (
    cell: TrimCell,
    paint: (lx: number, ly: number, cw: number, ch: number) => [number, number, number, number],
  ) => {
    const idx = CELL_INDEX[cell];
    const ox = (idx % COLS) * CELL_W;
    const oy = Math.floor(idx / COLS) * CELL_H;
    const img = g.createImageData(CELL_W, CELL_H);
    for (let ly = 0; ly < CELL_H; ly++) {
      for (let lx = 0; lx < CELL_W; lx++) {
        const [r, gr, b, h] = paint(lx, ly, CELL_W, CELL_H);
        const p = (ly * CELL_W + lx) * 4;
        img.data[p] = Math.max(0, Math.min(255, r));
        img.data[p + 1] = Math.max(0, Math.min(255, gr));
        img.data[p + 2] = Math.max(0, Math.min(255, b));
        img.data[p + 3] = 255;
        height[(oy + ly) * W + (ox + lx)] = h;
      }
    }
    g.putImageData(img, ox, oy);
  };

  fillCell("bark", (x, y) => {
    const furrow = 0.5 + 0.5 * Math.sin(x * 0.42 + Math.sin(y * 0.09) * 2.2);
    const grit = hash(x * 13 + y * 57) * 0.25;
    const k = 0.62 + furrow * 0.34 + grit * 0.18;
    return [112 * k, 80 * k, 54 * k, furrow * 0.8 + grit * 0.2];
  });
  fillCell("woodCut", (x, y, cw, ch) => {
    const dx = (x - cw * 0.5) / (cw * 0.5);
    const dy = (y - ch * 0.5) / (ch * 0.5);
    const d = Math.hypot(dx, dy);
    const ring = 0.5 + 0.5 * Math.sin(d * 34 + hash(x * 3 + y * 7) * 0.4);
    const k = 0.82 + ring * 0.24;
    return [212 * k, 178 * k, 132 * k, ring * 0.4];
  });
  fillCell("moss", (x, y) => {
    const n = hash(Math.floor(x / 3) * 19 + Math.floor(y / 3) * 97);
    const fine = hash(x * 7 + y * 31);
    const k = 0.72 + n * 0.32 + fine * 0.14;
    return [76 * k, 92 * k, 52 * k, n * 0.65 + fine * 0.35];
  });
  fillCell("stone", (x, y) => {
    const block = ((Math.floor(y / 24) % 2) * 18 + x) % 36 < 2 || y % 24 < 2 ? 0.58 : 1;
    const grit = hash(x * 17 + y * 43) * 0.26 + hash(Math.floor(x / 4) * 11 + Math.floor(y / 4) * 29) * 0.22;
    const k = (0.76 + grit) * block;
    return [154 * k, 158 * k, 150 * k, block * 0.7 + grit * 0.3];
  });
  fillCell("iron", (x, y) => {
    const vein = Math.sin(x * 0.16 + y * 0.11 + hash(Math.floor(x / 8) + Math.floor(y / 8) * 13) * 2.5);
    const ore = vein > 0.76 ? 1 : 0;
    const grit = hash(x * 23 + y * 61) * 0.25;
    if (ore) return [192 + grit * 35, 198 + grit * 30, 210 + grit * 30, 0.92];
    const k = 0.75 + grit * 0.4;
    return [84 * k, 89 * k, 98 * k, 0.45 + grit];
  });
  fillCell("chestWood", (x, y) => {
    const plank = y % 32 < 2 ? 0.48 : 1;
    const grain = 0.5 + 0.5 * Math.sin(y * 0.55 + Math.sin(x * 0.08) * 2.6);
    const k = (0.72 + grain * 0.32) * plank;
    return [130 * k, 88 * k, 54 * k, grain * 0.45 * plank];
  });
  fillCell("brass", (x, y) => {
    const brush = hash(y * 19 + Math.floor(x / 10) * 5) * 0.16;
    const sheen = 0.88 + brush;
    return [196 * sheen, 162 * sheen, 96 * sheen, 0.5 + brush];
  });
  fillCell("gem", (x, y) => {
    const facet = ((x + y * 2) % 36) / 36;
    const edge = Math.abs(Math.sin((x - y) * 0.14)) * 0.22;
    const k = 0.84 + facet * 0.24 + edge;
    return [74 * k, 224 * k, 186 * k, 0.5 + edge];
  });

  // Build OpenGL tangent-space normal map from the heightfield.
  const nImg = ng.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(W - 1, x + 1);
      const ym = Math.max(0, y - 1);
      const yp = Math.min(H - 1, y + 1);
      const dx = (height[y * W + xp]! - height[y * W + xm]!) * 2.2;
      const dy = (height[yp * W + x]! - height[ym * W + x]!) * 2.2;
      const len = Math.hypot(dx, dy, 1);
      const p = (y * W + x) * 4;
      nImg.data[p] = Math.round((-dx / len) * 127.5 + 127.5);
      nImg.data[p + 1] = Math.round((dy / len) * 127.5 + 127.5);
      nImg.data[p + 2] = Math.round((1 / len) * 127.5 + 127.5);
      nImg.data[p + 3] = 255;
    }
  }
  ng.putImageData(nImg, 0, 0);

  const map = new CanvasTexture(colorCanvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const normalMap = new CanvasTexture(nCanvas);
  normalMap.colorSpace = NoColorSpace;
  normalMap.anisotropy = 4;
  normalMap.needsUpdate = true;

  return { map, normalMap };
}

let cachedMaterial: MeshStandardMaterial | null = null;
/** Single shared PBR material backed by the 512x512 prop/resource trim sheet. */
export function trimSheetMaterial(): MeshStandardMaterial {
  if (cachedMaterial) return cachedMaterial;
  const maps = buildTrimMaps();
  cachedMaterial = new MeshStandardMaterial({
    map: maps?.map,
    normalMap: maps?.normalMap,
    vertexColors: false,
    roughness: 0.78,
    metalness: 0.14,
  });
  return cachedMaterial;
}
