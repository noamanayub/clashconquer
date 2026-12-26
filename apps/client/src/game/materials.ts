import { BLACKGLASS_STREETS, BUILDINGS, HUB_ROADS, HUB_CROSSROADS, THICK, WORLD_HALF, biomeGlsl, toWorld } from "@clash/shared";
import {
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  ImageLoader,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RedFormat,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector2,
} from "three";
import { leafAtlas } from "./leaf-atlas";
import { applyFoliageWind, leafDepthMaterial } from "./wind";

// Procedural, tileable PBR-ish textures (no downloads). Each is painted once on a canvas.
// worldMaterial() maps them in world space with axis-culled triplanar blending and crisp normal
// lighting, so mortar, grain and cracks catch the sun without redundant GPU texture taps.
const S = 256;
const hash = (n: number) => {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
};
const wrap = (v: number, p: number) => ((v % p) + p) % p;
// tileable value noise on an integer lattice of `per` cells
function tnoise(x: number, y: number, per: number, seed = 0) {
  const x0 = Math.floor(x),
    y0 = Math.floor(y),
    fx = x - x0,
    fy = y - y0,
    sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy),
    h = (a: number, b: number) => hash(wrap(a, per) * 57 + wrap(b, per) * 131 + seed * 17),
    t = h(x0, y0) * (1 - sx) + h(x0 + 1, y0) * sx,
    b = h(x0, y0 + 1) * (1 - sx) + h(x0 + 1, y0 + 1) * sx;
  return t * (1 - sy) + b * sy;
}
function fbm(x: number, y: number, per: number, oct = 4, seed = 0) {
  let v = 0,
    a = 0.5,
    p = per,
    f = 1;
  for (let i = 0; i < oct; i++) {
    v += a * tnoise(x * f, y * f, p, seed + i);
    f *= 2;
    p *= 2;
    a *= 0.5;
  }
  return v;
}
type Painter = (g: CanvasRenderingContext2D) => void;
type Shade = (x: number, y: number, r: number, g: number, b: number) => [number, number, number];
function make(paint: Painter, shade?: Shade) {
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  paint(g);
  if (shade) {
    const img = g.getImageData(0, 0, S, S),
      d = img.data;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4,
          [r, gg, b] = shade(x, y, d[i], d[i + 1], d[i + 2]);
        d[i] = Math.max(0, Math.min(255, r));
        d[i + 1] = Math.max(0, Math.min(255, gg));
        d[i + 2] = Math.max(0, Math.min(255, b));
      }
    g.putImageData(img, 0, 0);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
// multiply a pixel by a brightness factor (+ optional tint)
const mul = (k: number, r: number, g: number, b: number): [number, number, number] => [r * k, g * k, b * k];
// grain: fine fbm brightness variation
const grain = (x: number, y: number, amt: number, per = 64, seed = 1) =>
  1 - amt / 2 + amt * fbm((x / S) * per, (y / S) * per, per, 3, seed);

export type TexName = "grass" | "brick" | "stone" | "log" | "plaster" | "timber" | "wood" | "tiles" | "rock" | "bark" | "dirt" | "oak" | "canvas" | "pavers" | "sand" | "snow" | "forest";

const flat = (fill: string, amt: number, seed: number) => () => make((g) => { g.fillStyle = fill; g.fillRect(0, 0, S, S); }, (x, y, r, g, b) => mul(grain(x, y, amt, 32, seed), r, g, b));
const GEN: Record<TexName, () => CanvasTexture> = {
  sand: () => make(
    (g) => {
      g.fillStyle = "#d9c296";
      g.fillRect(0, 0, S, S);
      // Fine quartz/mica flecks
      for (let i = 0; i < 900; i++) {
        const x = hash(i * 3 + 7) * S, y = hash(i * 5 + 13) * S;
        g.fillStyle = i % 3 === 0 ? "rgba(255,246,222,0.22)" : "rgba(148,118,74,0.16)";
        g.fillRect(x, y, 1.5, 1.5);
      }
    },
    (x, y, r, g, b) => {
      const u = x / S, v = y / S;
      const ripple = Math.sin(v * Math.PI * 16 + Math.sin(u * Math.PI * 4) * 1.2) * 0.055;
      const drift = (fbm(u * 6, v * 6, 6, 3, 41) - 0.5) * 0.11;
      return mul((1 + ripple + drift) * grain(x, y, 0.09, 64, 41), r, g, b);
    },
  ),
  snow: flat("#e4e9f0", 0.06, 42),
  forest: flat("#705e42", 0.3, 43),
  oak: () => make((g) => {
    g.fillStyle = "#c4a47c";
    g.fillRect(0, 0, S, S);
  }, (x, y, r, g, b) => {
    const u = x / S * Math.PI * 2, v = y / S * Math.PI * 2;
    const phase = u * 18 + Math.sin(v) * 1.4 + Math.sin(v * 3 + u) * 0.35;
    const fibers = Math.sin(phase) * 0.035 + Math.sin(phase * 3) * 0.012;
    const broad = Math.sin(u * 4 + Math.sin(v) * 0.6) * 0.045;
    return mul(1 + fibers + broad + (hash(x + y * S) - 0.5) * 0.025, r, g, b);
  }),
  canvas: () => make((g) => {
    g.fillStyle = "#e5dfcf";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < S; i += 4) {
      g.fillStyle = i % 8 ? "rgba(89,80,62,0.045)" : "rgba(255,255,255,0.09)";
      g.fillRect(i, 0, 1, S);
      g.fillRect(0, i, S, 1);
    }
  }, (x, y, r, g, b) => mul(grain(x, y, 0.055, 12, 63), r, g, b)),
  pavers: () => make((g) => {
    g.fillStyle = "#77796f";
    g.fillRect(0, 0, S, S);
    const width = S / 6, height = S / 8;
    for (let row = 0; row < 8; row++) for (let col = -1; col <= 6; col++) {
      const x = col * width + (row % 2) * width / 2, y = row * height;
      const variation = hash(row * 17 + wrap(col, 6) * 31);
      g.fillStyle = `hsl(${38 + variation * 5}, ${5 + variation * 3}%, ${58 + variation * 7}%)`;
      g.beginPath(); g.roundRect(x + 1.3, y + 1.3, width - 2.6, height - 2.6, 4); g.fill();
      g.strokeStyle = "rgba(240,233,213,0.15)"; g.lineWidth = 1;
      g.stroke();
    }
  }, (x, y, r, g, b) => mul(grain(x, y, 0.065, 40, 22), r, g, b)),
  // meadow ground seen from above: short blade strokes over soft clumps (also the far-field look of the 3D grass)
  grass: () =>
    make(
      (g) => {
        g.fillStyle = "#64773d";
        g.fillRect(0, 0, S, S);
        const tones = ["#596e36", "#728348", "#536b34", "#819154", "#89935e"];
        g.globalAlpha = 0.38;
        for (let i = 0; i < 6000; i++) {
          const x = hash(i * 2 + 5) * S, y = hash(i * 3 + 11) * S, a = hash(i + 31) * 6.28, l = 3 + hash(i + 3) * 7;
          g.strokeStyle = tones[i % tones.length];
          g.lineWidth = 1 + hash(i + 17);
          for (const ox of [-S, 0, S])
            for (const oy of [-S, 0, S]) {
              g.beginPath();
              g.moveTo(x + ox, y + oy);
              g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
              g.stroke();
            }
        }
        g.globalAlpha = 1;
      },
      (x, y, r, g, b) => mul((0.91 + 0.18 * fbm((x / S) * 6, (y / S) * 6, 6, 4, 31)) * grain(x, y, 0.065, 64, 5), r, g, b),
    ),
  brick: () =>
    make(
      (g) => {
        g.fillStyle = "#b9a994";
        g.fillRect(0, 0, S, S);
        const bw = 64, bh = 24, rows = Math.ceil(S / bh);
        for (let r = 0; r < rows; r++)
          for (let k = -1; k < S / bw + 1; k++) {
            const x = k * bw + (r % 2 ? bw / 2 : 0),
              h = hash(r * 31 + wrap(k, 8) * 7 + 3),
              soot = hash(r * 13 + k * 5) > 0.93 ? 0.55 : 1;
            g.fillStyle = `hsl(${6 + h * 12}, ${42 + h * 18}%, ${(30 + h * 16) * soot}%)`;
            g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4);
            g.fillStyle = "rgba(255,230,200,0.22)"; // lit top edge
            g.fillRect(x + 2, r * bh + 2, bw - 4, 2);
            g.fillStyle = "rgba(0,0,0,0.3)"; // shaded bottom edge
            g.fillRect(x + 2, r * bh + bh - 4, bw - 4, 2);
          }
      },
      (x, y, r, g, b) => mul(grain(x, y, 0.16, 40) * 1.1, r, g, b),
    ),
  stone: () => {
    const pts = Array.from({ length: 36 }, (_, i) => [
      ((i % 6) + 0.15 + hash(i) * 0.7) * (S / 6),
      (Math.floor(i / 6) + 0.15 + hash(i + 50) * 0.7) * (S / 6),
      0.55 + hash(i + 9) * 0.45,
    ]);
    return make(
      (g) => {
        g.fillStyle = "#777";
        g.fillRect(0, 0, S, S);
      },
      (x, y) => {
        let d1 = 1e9, d2 = 1e9, id = 0;
        pts.forEach((p, i) => {
          for (const ox of [-S, 0, S])
            for (const oy of [-S, 0, S]) {
              const d = Math.hypot(x - (p[0] + ox), y - (p[1] + oy)) / p[2];
              if (d < d1) { d2 = d1; d1 = d; id = i; } else if (d < d2) d2 = d;
            }
        });
        const edge = Math.min(1, (d2 - d1) / 9),
          tone = 0.74 + hash(id + 3) * 0.26,
          warm = hash(id + 20),
          dome = 1 - Math.min(1, d1 / 70) * 0.35, // rounded stones, brighter in the middle
          k = (edge < 0.18 ? 0.28 + edge : 0.7 + edge * 0.3) * tone * dome * grain(x, y, 0.12, 36, 4);
        return [195 * k + warm * 22, 188 * k + warm * 10, 176 * k];
      },
    );
  },
  log: () =>
    make(
      (g) => {
        const rows = 8, h = S / rows;
        for (let r = 0; r < rows; r++) {
          const v = hash(r + 4);
          g.fillStyle = `hsl(${22 + v * 8}, ${40 + v * 8}%, ${30 + v * 8}%)`;
          g.fillRect(0, r * h, S, h);
        }
      },
      (x, y, r, g, b) => {
        const h = S / 8,
          t = (y % h) / h, // 0..1 across one log
          round = 0.55 + 0.6 * Math.sin(t * Math.PI), // cylindrical shading
          streak = fbm((x / S) * 6, (y / S) * 90, 6, 3, 8) * 0.5 + 0.75,
          seam = t < 0.04 || t > 0.96 ? 0.35 : 1;
        return mul(round * streak * seam, r, g, b);
      },
    ),
  plaster: () =>
    make(
      (g) => {
        g.fillStyle = "#e6d8bd";
        g.fillRect(0, 0, S, S);
        g.strokeStyle = "rgba(90,60,30,0.28)"; // hairline cracks
        g.lineWidth = 1;
        for (let i = 0; i < 6; i++) {
          let x = hash(i) * S, y = hash(i + 9) * S;
          g.beginPath();
          g.moveTo(x, y);
          for (let k = 0; k < 14; k++) { x += (hash(i * 30 + k) - 0.45) * 14; y += hash(i * 40 + k) * 12; g.lineTo(wrap(x, S), wrap(y, S)); }
          g.stroke();
        }
      },
      (x, y, r, g, b) => {
        const stain = fbm((x / S) * 4, (y / S) * 4, 4, 3, 2),
          streak = fbm((x / S) * 30, (y / S) * 3, 30, 2, 6),
          k = (0.78 + stain * 0.4) * (0.94 + streak * 0.1) * grain(x, y, 0.14, 40, 3);
        return mul(k * 1.1, r, g, b);
      },
    ),
  timber: () =>
    make(
      (g) => {
        g.fillStyle = "#e3d3b4";
        g.fillRect(0, 0, S, S);
        g.fillStyle = "#4a3020";
        const bm = Math.round(S * 0.055);
        g.fillRect(0, 0, S, bm);
        g.fillRect(0, S - bm, S, bm);
        g.fillRect(0, 0, bm, S);
        g.fillRect(S - bm, 0, bm, S);
        g.strokeStyle = "#4a3020";
        g.lineWidth = Math.round(S * 0.043);
        const pad = Math.round(S * 0.04);
        g.beginPath();
        g.moveTo(pad, S - pad); g.lineTo(S - pad, pad);
        g.moveTo(pad, pad); g.lineTo(S / 2, S / 2);
        g.stroke();
      },
      (x, y, r, g, b) => {
        const dark = r < 120;
        const grainK = dark
          ? 0.8 + 0.6 * fbm((x / S) * 4, (y / S) * 70, 4, 3, 5) // wood grain
          : (0.8 + fbm((x / S) * 4, (y / S) * 4, 4, 3, 2) * 0.4) * grain(x, y, 0.12, 40, 3);
        return mul(grainK, r, g, b);
      },
    ),
  wood: () =>
    make(
      (g) => {
        const n = 8, w = S / n;
        for (let i = 0; i < n; i++) {
          const v = hash(i + 11);
          g.fillStyle = `hsl(${28 + v * 6}, ${22 + v * 8}%, ${34 + v * 12}%)`;
          g.fillRect(i * w, 0, w, S);
          g.fillStyle = "rgba(0,0,0,0.5)";
          g.fillRect(i * w + w - 3, 0, 3, S);
        }
      },
      (x, y, r, g, b) => mul((0.7 + 0.6 * fbm((x / S) * 40, (y / S) * 3, 40, 3, 12)) * grain(x, y, 0.1, 48, 5) * 1.2, r, g, b),
    ),
  tiles: () =>
    make(
      (g) => {
        g.fillStyle = "#3a3a3a";
        g.fillRect(0, 0, S, S);
        const tw = 64, th = 42, rows = Math.ceil(S / th);
        for (let r = 0; r < rows; r++)
          for (let k = -1; k < S / tw + 1; k++) {
            const x = k * tw + (r % 2 ? tw / 2 : 0),
              v = 0.7 + hash(r * 17 + wrap(k, 8)) * 0.3,
              c = Math.floor(215 * v);
            g.fillStyle = `rgb(${c},${c},${c})`;
            g.beginPath();
            g.moveTo(x + 2, r * th);
            g.lineTo(x + tw - 2, r * th);
            g.lineTo(x + tw - 2, r * th + th * 0.62);
            g.quadraticCurveTo(x + tw / 2, r * th + th * 1.08, x + 2, r * th + th * 0.62);
            g.fill();
            g.fillStyle = "rgba(0,0,0,0.28)"; // overlap shadow at the tile's lower edge
            g.fillRect(x + 4, r * th + th * 0.55, tw - 8, 5);
          }
      },
      (x, y, r, g, b) => mul(grain(x, y, 0.1, 40, 7) * 1.25, r, g, b),
    ),
  rock: () =>
    make(
      (g) => {
        g.fillStyle = "#8a8a86";
        g.fillRect(0, 0, S, S);
        g.strokeStyle = "rgba(20,20,20,0.35)"; // cracks
        g.lineWidth = 1.5;
        for (let i = 0; i < 10; i++) {
          let x = hash(i + 2) * S, y = hash(i + 22) * S;
          g.beginPath();
          g.moveTo(x, y);
          for (let k = 0; k < 18; k++) { x += (hash(i * 50 + k) - 0.5) * 26; y += (hash(i * 70 + k) - 0.5) * 26; g.lineTo(wrap(x, S), wrap(y, S)); }
          g.stroke();
        }
      },
      (x, y, r, g, b) => {
        const big = fbm((x / S) * 5, (y / S) * 5, 5, 4, 3),
          strata = 0.97 + 0.03 * Math.sin((y / S) * 60 + big * 9),
          moss = fbm((x / S) * 7, (y / S) * 7, 7, 3, 9) > 0.62 ? 1 : 0;
        const k = (0.72 + big * 0.42) * strata * grain(x, y, 0.12, 40, 5) * 1.2;
        return [r * k * (1 - moss * 0.25), g * k * (1 + moss * 0.08), b * k * (1 - moss * 0.3)];
      },
    ),
  bark: () =>
    make(
      (g) => {
        g.fillStyle = "#5b4732";
        g.fillRect(0, 0, S, S);
      },
      (x, y, r, g, b) => {
        const ridge = fbm((x / S) * 16, (y / S) * 4, 16, 4, 14),
          k = 0.4 + ridge * 1.2;
        return mul(k, r, g, b);
      },
    ),
  dirt: () =>
    make(
      (g) => {
        g.fillStyle = "#a08a66";
        g.fillRect(0, 0, S, S);
        for (let i = 0; i < 380; i++) {
          const x = hash(i * 3) * S, y = hash(i * 5 + 1) * S, r = 2 + hash(i) * 6,
            l = 44 + hash(i + 7) * 18;
          for (const ox of [-S, 0, S])
            for (const oy of [-S, 0, S]) {
              g.fillStyle = "rgba(0,0,0,0.14)";
              g.beginPath(); g.ellipse(x + ox + 1.5, y + oy + 1.5, r, r * 0.75, 0, 0, 7); g.fill();
              g.fillStyle = `hsl(32, 14%, ${l}%)`;
              g.beginPath(); g.ellipse(x + ox, y + oy, r, r * 0.75, 0, 0, 7); g.fill();
            }
        }
      },
      (x, y, r, g, b) => mul((0.7 + fbm((x / S) * 8, (y / S) * 8, 8, 4, 21) * 0.6) * grain(x, y, 0.1, 48, 8) * 1.3, r, g, b),
    ),
};
// CC0 photo-scanned sets (ambientCG, see public/textures/CREDITS.md), colour-matched to the palette in Blender.
// Beam layouts of "timber" and "log" are part of the building designs, so those stay procedural.
const PHOTO: ReadonlySet<TexName> = new Set(["grass", "brick", "stone", "plaster", "wood", "tiles", "rock", "bark", "dirt", "oak", "canvas", "pavers", "sand", "snow", "forest"]);
const imageLoader = new ImageLoader();
/** Texture usable immediately (1px placeholder); its source is swapped for the photo once it loads. */
function photoTexture(file: string, fill: string, srgb: boolean, fallback?: () => CanvasTexture) {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const g = c.getContext("2d")!;
  g.fillStyle = fill;
  g.fillRect(0, 0, 1, 1);
  const t: Texture<TexImageSource> = new Texture<TexImageSource>(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  // clones (e.g. a rotated copy) must follow the swap too, so track them
  const followers = [t];
  t.clone = function () { const copy = Texture.prototype.clone.call(this); followers.push(copy); return copy; };
  // dispose() drops the immutable 1px GPU texture; the next use allocates one at the photo's size
  const swap = (image: TexImageSource) => {
    const source = new Texture<TexImageSource>(image).source;
    for (const f of followers) { f.dispose(); f.source = source; f.needsUpdate = true; }
  };
  imageLoader.load(`/textures/${file}.webp`, swap, undefined, () => { if (fallback) swap(fallback().image); });
  return t;
}
const texCache = new Map<TexName, Texture>();
export function getTexture(name: TexName) {
  let t = texCache.get(name);
  if (!t) texCache.set(name, (t = PHOTO.has(name) ? photoTexture(name, "#9a968c", true, GEN[name]) : GEN[name]()));
  return t;
}
const normalCache = new Map<TexName, Texture>();
/** OpenGL-convention normal map for a photo texture, or null for procedural ones */
export function getNormal(name: TexName) {
  if (!PHOTO.has(name)) return null;
  let t = normalCache.get(name);
  if (!t) normalCache.set(name, (t = photoTexture(`${name}_n`, "#8080ff", false)));
  return t;
}
export const worldDaylightFactor = { value: 1 };
/** 0 on the low setting: skips the second samples, the grain and the wear in every surface shader below */
export const surfaceDetail = { value: 1 };
let noise: DataTexture | undefined;
/** four tileable noises in one tap: r and g clouds of 8 cells, b clouds of 16, a fine grain. Far cheaper than hashing per pixel. */
function noiseTexture() {
  if (noise) return noise;
  const N = 256, data = new Uint8Array(N * N * 4);
  const layer = (channel: number, cells: number, octaves: number, contrast: number) => {
    const sum = new Float32Array(N * N);
    for (let o = 0, amp = 0.5, c = cells; o < octaves; o++, amp *= 0.55, c *= 2) {
      const grid = Float32Array.from({ length: c * c }, (_, i) => hash(i + channel * 5003 + o * 911) - 0.5), step = c / N;
      for (let y = 0; y < N; y++) {
        const v = y * step, y0 = Math.floor(v), y1 = (y0 + 1) % c, fy = v - y0, sy = fy * fy * (3 - 2 * fy);
        for (let x = 0; x < N; x++) {
          const u = x * step, x0 = Math.floor(u), x1 = (x0 + 1) % c, fx = u - x0, sx = fx * fx * (3 - 2 * fx);
          const top = grid[y0 * c + x0] * (1 - sx) + grid[y0 * c + x1] * sx, low = grid[y1 * c + x0] * (1 - sx) + grid[y1 * c + x1] * sx;
          sum[y * N + x] += amp * (top * (1 - sy) + low * sy);
        }
      }
    }
    for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = Math.max(0, Math.min(255, 127.5 + sum[i] * contrast * 255));
  };
  layer(0, 8, 5, 1.5); layer(1, 8, 5, 1.5); layer(2, 16, 4, 1.5); layer(3, 64, 2, 1.8);
  noise = new DataTexture(data, N, N);
  noise.wrapS = noise.wrapT = RepeatWrapping;
  noise.magFilter = LinearFilter;
  noise.minFilter = LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.anisotropy = 4;
  noise.needsUpdate = true;
  return noise;
}
// world position/normal varyings that also follow InstancedMesh transforms
const WORLD_VARYINGS = `#ifdef USE_INSTANCING
  mat4 wm = modelMatrix * instanceMatrix;
#else
  mat4 wm = modelMatrix;
#endif
vWP = (wm * vec4(transformed, 1.0)).xyz;
vWN = normalize(mat3(wm) * objectNormal);`;
// axis-culled triplanar whiteout-blended normal map (world space -> view space);
// skips texture taps for axes with negligible weight (cuts 6 taps down to 2 on walls/floors!)
const TRIPLANAR_NORMAL = `{
  vec3 wn = normalize(vWN);
  vec3 bentN = vec3(0.0);
  if (tw.x > 0.02) {
    vec3 nx = NORMAL_TAP(wuv.zy, wdx.zy, wdy.zy).xyz * 2.0 - 1.0;
    nx.xy *= uNormalScale;
    bentN += vec3(abs(nx.z) * wn.x, nx.y + wn.y, nx.x + wn.z) * tw.x;
  }
  if (tw.y > 0.02) {
    vec3 ny = NORMAL_TAP(wuv.xz, wdx.xz, wdy.xz).xyz * 2.0 - 1.0;
    ny.xy *= uNormalScale;
    bentN += vec3(ny.x + wn.x, abs(ny.z) * wn.y, ny.y + wn.z) * tw.y;
  }
  if (tw.z > 0.02) {
    vec3 nz = NORMAL_TAP(wuv.xy, wdx.xy, wdy.xy).xyz * 2.0 - 1.0;
    nz.xy *= uNormalScale;
    bentN += vec3(nz.x + wn.x, nz.y + wn.y, abs(nz.z) * wn.z) * tw.z;
  }
  bentN = normalize(bentN);
  normal = normalize((viewMatrix * vec4(bentN, 0.0)).xyz) * (gl_FrontFacing ? 1.0 : -1.0);
}`;
// perturbs the shading normal from the screen-space gradient of the texture brightness `tH`
const BUMP = `{
  vec2 dH = vec2(dFdx(tH), dFdy(tH)) * uBump;
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
  vec3 R1 = cross(q1, normal), R2 = cross(normal, q0);
  float fDet = dot(q0, R1);
  vec3 grad = sign(fDet) * (dH.x * R1 + dH.y * R2);
  normal = normalize(abs(fDet) * normal - grad);
}`;
// surfaces without joints: two shifted copies meet along cloudy borders, so the photo never repeats in rows
const LOOSE: ReadonlySet<TexName> = new Set(["plaster", "stone", "rock", "dirt", "sand", "snow", "forest", "bark", "grass"]);
export interface Weathering {
  /** masonry laid bare where the plaster has come off */
  under: TexName; underScale: number; underColor: string;
  /** 0 = whole, 0.3 = much of it gone */
  loss: number;
  /** colour of the dirt or sand that climbs up from the ground */
  grime: string;
  /** each house takes one of these from where it stands */
  tints: [string, string, string, string];
}
const HOUSE_WEAR = `
  vec3 seen = diffuseColor.rgb;
  float along = abs(vWN.x) > 0.5 ? vWP.z : vWP.x, outside = vWear.z;
  seen *= mix(vec3(1.0), vHouse.rgb, max(outside, 0.35));
  broken = 0.0;
  if (outside > 0.5) {
    vec2 wallP = vec2(along + vHouse.a * 37.0, vWP.y);
    vec4 cloud = texture2D(tNoise, wallP * 0.085 + vHouse.a);
    vec4 fine = texture2D(tNoise, wallP * 0.43);
    float low = 1.0 - smoothstep(0.2, 2.2, vWP.y + (cloud.g - 0.5) * 2.0);
    // plaster lets go near the ground first, in patches with a torn edge
    float hold = cloud.r + (fine.r - 0.5) * 0.24 + low * 0.1, torn = 1.0 - uLoss, soft = fwidth(hold) + 0.004;
    broken = smoothstep(torn, torn + soft, hold) * step(vWear.w, 0.3) * uFull;
    if (broken > 0.0) {
      vec2 up = (abs(vWN.x) > 0.5 ? wuv.zy : wuv.xy), ux = abs(vWN.x) > 0.5 ? wdx.zy : wdx.xy, uy = abs(vWN.x) > 0.5 ? wdy.zy : wdy.xy;
      vec3 bare = textureGrad(tUnder, up * uUnder, ux * uUnder, uy * uUnder).rgb * uUnderColor * 1.35;
      // the plaster's thickness throws a shadow along the rim
      seen = mix(seen, bare * mix(0.5, 1.0, smoothstep(0.0, 0.035, hold - torn)), broken);
    }
    float rim = smoothstep(torn - 0.03, torn, hold) * (1.0 - broken) * uFull;
    seen *= 1.0 - rim * 0.16;
    // rain runs: under sills and down from the eaves
    float run = texture2D(tNoise, vec2(wallP.x * 0.42, wallP.y * 0.018 + vHouse.a)).g;
    float wet = max(vWear.x * smoothstep(0.4, 0.68, run) * 0.8, exp(-vWear.y * 0.85) * smoothstep(0.42, 0.72, run));
    seen *= mix(vec3(1.0), vec3(0.6, 0.57, 0.5), wet * 0.75);
    seen *= mix(0.84, 1.1, smoothstep(0.32, 0.7, cloud.b)) * mix(0.95, 1.05, smoothstep(0.6, 3.0, vWP.y));
    // splashed dirt or blown sand
    float climb = 1.0 - smoothstep(0.0, 1.15, vWP.y + (cloud.g - 0.5) * 1.5 + (fine.g - 0.5) * 0.35);
    seen = mix(seen, uGrime * (0.55 + 0.45 * tH / max(meanH, 0.02)), climb * 0.72);
  }
  else seen = mix(seen, diffuse * textureLod(map, vec2(0.5), 12.0).rgb * vHouse.rgb, 0.45);
  // no light gets under the eaves or into the cheeks of an opening
  seen *= (1.0 - 0.5 * exp(-vWear.y * 2.6) * outside) * (1.0 - 0.3 * vWear.w);
  diffuseColor.rgb = seen;`;
/** Triplanar world-space texture with shader bump lighting. `scale` = metres per texture tile.
 *  `wear` is for house shells, whose geometry says where rain runs and lamplight falls (see house-geometry.ts). */
export function worldMaterial(name: TexName, scale: number, color = "#ffffff", bump = 0.3, roughness = 0.92, wear?: Weathering) {
  const m = new MeshStandardMaterial({ map: getTexture(name), color, roughness });
  const normalMap = getNormal(name);
  m.onBeforeCompile = (s) => {
    s.uniforms.uScale = { value: scale };
    s.uniforms.uBump = { value: bump };
    // the old brightness-bump strength (0.1..0.55) maps onto a crisp normal-map strength
    s.uniforms.uNormalScale = { value: Math.min(1.8, 0.8 + bump * 2.1) };
    s.uniforms.uLoose = { value: name === "stone" ? 0.45 : LOOSE.has(name) ? 1 : 0 };
    s.uniforms.uFull = surfaceDetail;
    s.uniforms.tNoise = { value: noiseTexture() };
    if (normalMap) s.uniforms.tNormal = { value: normalMap };
    if (wear) Object.assign(s.uniforms, {
      tUnder: { value: getTexture(wear.under) }, tUnderN: { value: getNormal(wear.under) }, uUnder: { value: scale / wear.underScale }, uUnderColor: { value: new Color(wear.underColor) },
      uLoss: { value: wear.loss }, uGrime: { value: new Color(wear.grime) }, uTints: { value: wear.tints.map((t) => new Color(t)) }, uDaylight: worldDaylightFactor,
    });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;${wear ? "\nattribute vec4 aWear;\nvarying vec4 vWear;\nvarying vec4 vHouse;\nuniform vec3 uTints[4];" : ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${WORLD_VARYINGS}${wear ? `
        vWear = aWear;
        float home = fract(sin(dot(modelMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        vHouse = vec4(uTints[int(home * 3.999)] * (0.93 + 0.14 * fract(home * 17.0)), home);` : ""}`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vWP;\nvarying vec3 vWN;
        uniform float uScale, uBump, uNormalScale, uLoose, uFull;
        uniform sampler2D tNoise;${normalMap ? "\nuniform sampler2D tNormal;" : ""}
        vec2 shiftA, shiftB; float shiftMix;
        vec4 looseTap(sampler2D t, vec2 uv, vec2 dx, vec2 dy) {
          vec4 c = vec4(0.0);
          if (shiftMix < 1.0) c += textureGrad(t, uv + shiftA, dx, dy) * (1.0 - shiftMix);
          if (shiftMix > 0.0) c += textureGrad(t, uv + shiftB, dx, dy) * shiftMix;
          return c;
        }
        ${wear ? `varying vec4 vWear, vHouse;
        uniform sampler2D tUnder, tUnderN; uniform float uUnder, uLoss, uDaylight; uniform vec3 uUnderColor, uGrime;
        float broken;
        #define NORMAL_TAP(p, dx, dy) (broken > 0.5 ? textureGrad(tUnderN, (p) * uUnder, (dx) * uUnder, (dy) * uUnder) : looseTap(tNormal, p, dx, dy))` : "#define NORMAL_TAP(p, dx, dy) looseTap(tNormal, p, dx, dy)"}`)
      .replace(
        "#include <map_fragment>",
        `vec3 tw = pow(abs(vWN), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
        vec3 wuv = vWP / uScale, wdx = dFdx(wuv), wdy = dFdy(wuv);
        // one slanted plane reaches every face without a seam
        vec2 np = vec2(vWP.x + vWP.z, vWP.y + (vWP.x - vWP.z) * 0.37);
        vec4 broad = texture2D(tNoise, np * 0.03);
        float patchId = broad.g * 9.0 * uLoose * uFull, here = floor(patchId);
        shiftA = fract(sin(here * vec2(12.9898, 78.233)) * 43758.5453);
        shiftB = fract(sin((here + 1.0) * vec2(12.9898, 78.233)) * 43758.5453);
        shiftMix = smoothstep(0.42, 0.58, patchId - here);
        vec4 tc = vec4(0.0);
        if (tw.x > 0.02) tc += looseTap(map, wuv.zy, wdx.zy, wdy.zy) * tw.x;
        if (tw.y > 0.02) tc += looseTap(map, wuv.xz, wdx.xz, wdy.xz) * tw.y;
        if (tw.z > 0.02) tc += looseTap(map, wuv.xy, wdx.xy, wdy.xy) * tw.z;
        float tH = dot(tc.rgb, vec3(0.3333)), meanH = dot(textureLod(map, vec2(0.5), 12.0).rgb, vec3(0.3333));
        // joints and pits hold shade, worn faces catch light: the photos are too even without this
        tc.rgb *= mix(1.0, clamp(tH / max(meanH, 0.02), 0.3, 1.35), clamp(uBump * 1.5, 0.1, 0.5));
        float closeUp = uFull * (1.0 - smoothstep(4.0, 16.0, length(vViewPosition)));
        if (closeUp > 0.0) tc.rgb *= 1.0 + (texture2D(tNoise, np * 1.9).a - 0.5) * 0.34 * closeUp;
        tc.rgb *= mix(vec3(0.83, 0.85, 0.86), vec3(1.13, 1.1, 1.04), smoothstep(0.3, 0.7, broad.r));
        // damp and shade where things meet the ground
        float groundAo = mix(0.7, 1.0, smoothstep(0.0, 0.3 + broad.b * 0.6, vWP.y));
        diffuseColor *= tc;
        diffuseColor.rgb *= groundAo;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.9, 0.96, 0.84), (1.0 - groundAo) * 0.55);${wear ? HOUSE_WEAR : ""}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        // Crevices/mortar stay matte while raised faces catch crisp sunlight specular
        roughnessFactor = clamp(roughnessFactor * mix(1.08, 0.78, smoothstep(0.28, 0.78, tH)), 0.42, 0.99);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\n" + (normalMap ? TRIPLANAR_NORMAL : BUMP),
      );
    if (wear) s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      // lamplight from the room on the cheeks of the windows after dark
      totalEmissiveRadiance += vec3(1.0, 0.5, 0.18) * step(0.9, vWear.w) * (1.0 - uDaylight) * 0.3 * tH;`);
  };
  m.customProgramCacheKey = () => `world-opt-v3-${normalMap ? "n" : "b"}${wear ? "-wear" : ""}`;
  return m;
}
const roofs = new Map<string, MeshStandardMaterial>();
/** Tiles, slates or shingles for roof faces that carry their own courses (uv: x in 4 m, y in 11 courses, see house-geometry.ts). */
export function roofMaterial(kind: "pantile" | "slate" | "shingle", color: string, growth: string, tints: [string, string, string, string]) {
  const key = `${kind}|${color}|${growth}|${tints}`;
  let m = roofs.get(key);
  if (m) return m;
  m = new MeshStandardMaterial({ map: getTexture(kind === "pantile" ? "tiles" : kind === "slate" ? "rock" : "oak"), normalMap: getNormal("tiles"), color, roughness: 0.86 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uFlat: { value: kind === "pantile" ? 0 : 1 }, uGrid: { value: new Vector2(kind === "pantile" ? 19 : kind === "slate" ? 14 : 24, kind === "pantile" ? 1 : 2) },
      uGrowth: { value: new Color(growth) }, uTints: { value: tints.map((t) => new Color(t)) }, tNoise: { value: noiseTexture() }, uFull: surfaceDetail,
    });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;\nvarying vec3 vRoof;\nuniform vec3 uTints[4];")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vRoof = uTints[int(fract(sin(dot(modelMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453) * 3.999)];`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vWP, vRoof; uniform float uFlat, uFull; uniform vec2 uGrid; uniform vec3 uGrowth; uniform sampler2D tNoise;
        vec2 cell; vec3 dice; float clear;`)
      .replace("#include <map_fragment>", `vec2 g = vec2(vMapUv.x * uGrid.x, (vMapUv.y * 11.0 - 0.645) * uGrid.y);
        vec2 spread = fwidth(g);
        clear = 1.0 - smoothstep(0.3, 0.85, max(spread.x, spread.y));
        g.x += uFlat * (0.5 * mod(floor(g.y), 2.0) + 0.23 * sin(floor(g.y) * 4.7));
        cell = fract(g);
        vec2 id = mod(floor(g), 61.0);
        dice = fract(sin(vec3(dot(id, vec2(127.1, 311.7)), dot(id, vec2(269.5, 183.3)), dot(id, vec2(419.2, 371.9)))) * 43758.5453);
        // flat tiles each show their own piece of the photo
        vec2 at = vMapUv + uFlat * dice.xy * uFull;
        vec3 face = textureGrad(map, uFlat > 0.5 ? at * 1.7 : at, dFdx(vMapUv) * 1.7, dFdy(vMapUv) * 1.7).rgb;
        float edge = min(cell.x, 1.0 - cell.x), trough = uFlat > 0.5 ? smoothstep(0.0, 0.05, edge) : smoothstep(0.02, 0.3, edge);
        // each tile lies in the shade of the one above it
        float shade = mix(0.45, 1.0, trough) * mix(1.0, 0.42, smoothstep(0.8, 0.98, cell.y));
        vec4 cloud = texture2D(tNoise, vec2(vWP.x + vWP.z, vWP.y * 1.3 + (vWP.x - vWP.z) * 0.37) * 0.075);
        vec3 fired = mix(0.62, 1.28, dice.x) * mix(vec3(1.12, 0.96, 0.88), vec3(0.88, 1.02, 1.08), dice.y);
        fired *= 1.0 - 0.45 * step(0.955, dice.z);
        diffuseColor.rgb *= face * vRoof * mix(vec3(0.95), fired, clear) * mix(0.78, shade, clear) * mix(0.78, 1.16, smoothstep(0.3, 0.7, cloud.g));
        // growth starts in the wet lower courses and in the troughs
        float rows = max(0.0, vMapUv.y * 11.0 - 0.645);
        float moss = smoothstep(0.5, 0.7, cloud.r + 0.2 * exp(-rows * 0.4) + (1.0 - trough) * 0.1 * clear + (dice.z - 0.5) * 0.16 * clear);
        diffuseColor.rgb = mix(diffuseColor.rgb, uGrowth * (0.55 + 0.6 * cloud.b) * mix(0.8, shade, clear), moss * 0.62);`)
      .replace("#include <normal_fragment_maps>", `vec3 mapN = vec3(0.0, 0.0, 1.0);
        if (uFlat < 0.5) { mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0; mapN.xy *= 1.25; }
        else mapN.xy = clear * vec2((dice.x - 0.5) * 0.3 + 0.5 * (smoothstep(0.06, 0.0, 1.0 - cell.x) - smoothstep(0.06, 0.0, cell.x)), (dice.y - 0.5) * 0.24 - 0.7 * smoothstep(0.09, 0.0, cell.y));
        normal = normalize(tbn * mapN);`);
  };
  m.customProgramCacheKey = () => "roof-v1";
  roofs.set(key, m);
  return m;
}
let timber: MeshStandardMaterial | undefined;
/** beams, frames and shutters: grain follows each piece, colour comes from its corners */
export const timberMaterial = () => (timber ??= new MeshStandardMaterial({ map: getTexture("oak"), normalMap: getNormal("bark"), normalScale: new Vector2(1.1, 1.1), vertexColors: true, roughness: 0.88 }));
let rubble: MeshStandardMaterial | undefined;
/** plinths, corner stones and chimneys, one tint per stone */
export function rubbleMaterial() {
  if (!rubble) { rubble = worldMaterial("plaster", 1.1, "#ffffff", 0.48); rubble.vertexColors = true; }
  return rubble;
}
let barkMat: MeshStandardMaterial | undefined;
/** trunks and limbs; the corners carry the damp at the roots */
export function barkMaterial() {
  if (!barkMat) { barkMat = worldMaterial("bark", 1.25, "#ffffff", 0.6); barkMat.vertexColors = true; barkMat.color.setRGB(1.05, 1.25, 1.5); }
  return barkMat;
}
let boulderMat: MeshStandardMaterial | undefined;
/** broken rock; lichen and dirt are in the corners (see rock-geometry.ts) */
export function boulderMaterial() {
  if (!boulderMat) { boulderMat = worldMaterial("rock", 2.1, "#ffffff", 0.6); boulderMat.vertexColors = true; }
  return boulderMat;
}
const MASK = 512, MASK_REACH = 8;
let houses: DataTexture | undefined;
/** how far every spot is from the nearest house, up to 8 m, so the ground can be trodden bare along the walls */
function houseMask() {
  if (houses) return houses;
  const data = new Uint8Array(MASK * MASK).fill(255), cell = (WORLD_HALF * 2) / MASK;
  for (const def of BUILDINGS) {
    const { x0, x1, z0, z1 } = def.foot, b = toWorld(def, { x: (x0 + x1) / 2, y: 0, z: (z0 + z1) / 2, w: x1 - x0 + THICK, h: 0, d: z1 - z0 + THICK });
    const reach = (centre: number, size: number) => [centre - size / 2 - MASK_REACH, centre + size / 2 + MASK_REACH].map((v) => Math.max(0, Math.min(MASK - 1, Math.round((v + WORLD_HALF) / cell))));
    const [cx0, cx1] = reach(b.x, b.w), [cz0, cz1] = reach(b.z, b.d);
    for (let row = cz0; row <= cz1; row++) for (let col = cx0; col <= cx1; col++) {
      const away = Math.max(Math.abs((col + 0.5) * cell - WORLD_HALF - b.x) - b.w / 2, Math.abs((row + 0.5) * cell - WORLD_HALF - b.z) - b.d / 2);
      const i = row * MASK + col;
      data[i] = Math.min(data[i], Math.max(0, Math.min(255, Math.round((away / MASK_REACH * 0.5 + 0.5) * 255))));
    }
  }
  houses = new DataTexture(data, MASK, MASK, RedFormat);
  houses.magFilter = houses.minFilter = LinearFilter;
  houses.needsUpdate = true;
  return houses;
}
/** terrain: grass with lush/dry colour drift, worn-earth patches and gravel roads with wheel tracks, blended in world space
 *  with the wilderness biomes (snow north, desert south, forest floor west, rocky highlands east).
 *  Uses dynamic biome branch-culling so inactive biomes never waste GPU texture fetches. */
export function groundMaterial(fire: [number, number], detailed = true) {
  const m = new MeshStandardMaterial({ map: getTexture("grass"), roughness: 0.96 });
  const roads = [
    ...HUB_ROADS.map((x) => `roadDistance = min(roadDistance, abs(gp.x - ${x.toFixed(1)}));`),
    ...HUB_CROSSROADS.map((z) => `roadDistance = min(roadDistance, abs(gp.y - ${z.toFixed(1)}));`),
    ...BLACKGLASS_STREETS.map(([x1, z1, x2, z2]) =>
      `roadDistance = min(roadDistance, distance(gp, clamp(gp, vec2(${x1}.0, ${z1}.0), vec2(${x2}.0, ${z2}.0))));`),
  ].join("\n");
  m.onBeforeCompile = (s) => {
    for (const name of ["dirt", "sand", "snow", "forest", "rock"] as const)
      if (detailed || name === "dirt" || name === "sand") s.uniforms[`t${name[0].toUpperCase()}${name.slice(1)}`] = { value: getTexture(name) };
    // 4 normal maps keep the ground under the 16-sampler limit (forest/rock borrow the dirt normal)
    for (const name of ["grass", "dirt", "sand", "snow"] as const)
      if (detailed) s.uniforms[`n${name[0].toUpperCase()}${name.slice(1)}`] = { value: getNormal(name) };
    s.uniforms.uFire = { value: fire };
    s.uniforms.tNoise = { value: noiseTexture() };
    s.uniforms.tHouses = { value: houseMask() };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWP; uniform vec2 uFire;
        uniform sampler2D tDirt, tSand, tSnow, tForest, tRock, nGrass, nDirt, nSand, nSnow, tNoise, tHouses;
        vec3 groundN;
        ${biomeGlsl}
        // clouds of about one unit, several sizes in one tap
        vec4 gfbm(vec2 p) { return texture2D(tNoise, p * 0.125); }
        // wind ripples lie in patches with their own direction and leave bare sand between; xy = their slope, z = height
        vec3 sandRipples(vec2 p, float where, float detail) {
          float a = smoothstep(0.53, 0.64, where) * detail, b = smoothstep(0.47, 0.36, where) * detail;
          if (a + b < 0.01) return vec3(0.0);
          vec2 k = a > b ? vec2(7.0, 24.0) : vec2(-11.0, 21.0);
          float bend = p.x * 0.13 + 1.7 * sin(p.y * 0.06 + (a > b ? 0.0 : 2.0)), wander = 1.6 * sin(p.x * 1.1 + p.y * 0.5) + 1.1 * sin(p.x * 2.3 - p.y * 1.3);
          float phase = dot(p, k) + 48.0 * sin(bend) + wander;
          // steep on the lee side, long on the windward one
          return vec3(k / 25.0 * (cos(phase) + 0.45 * cos(2.0 * phase + 0.6)), sin(phase) + 0.25 * sin(2.0 * phase + 0.6)) * max(a, b);
        }`,
      )
      .replace(
        "#include <map_fragment>",
        `vec2 gp = vWP.xz;
        vec4 bw = biomeWeights(gp);
        float pixel = length(fwidth(gp));
        float ripple = 1.0 - smoothstep(0.05, 0.2, pixel);
        vec4 wide = gfbm(gp * 0.045), clump = gfbm(gp * 0.36 + 17.0);
        float houseAway = (texture2D(tHouses, gp / ${(WORLD_HALF * 2).toFixed(1)} + 0.5).r - 0.5) * ${(MASK_REACH * 2).toFixed(1)};
        float edge = (clump.r - 0.5) * 1.7;
        float roadDistance = 1000.0;
        ${roads}
        float trodden = 1.0 - smoothstep(0.2, 1.9, houseAway + edge * 0.8);
        ` + (detailed ? `// where a pixel spans most of a tile the close-up maps average out to nothing: do not fetch them
        float close = 1.0 - smoothstep(0.45, 0.9, pixel);
        vec2 gx = dFdx(gp), gy = dFdy(gp);
        float meadowW = max(0.0, 1.0 - bw.x - bw.y - bw.z - bw.w);
        float macroDrift = wide.r;
        float ragged = edge + (gfbm(gp * 2.1).g - 0.5) * 0.7;
        float road = 1.0 - smoothstep(2.72, 3.02, roadDistance + ragged);
        float camp = 1.0 - smoothstep(2.4, 2.9, length(gp - uFire) + ragged);
        float bare = smoothstep(0.62, 0.7, gfbm(gp * 0.085 + 40.0).r) * 0.72;
        float worn = clamp(max(max(road, camp), max(bare, trodden * 0.8) * (1.0 - bw.x - bw.y)), 0.0, 1.0);
        // the road's own stones lie scattered beside it
        float verge = (1.0 - smoothstep(2.6, 4.9, roadDistance + ragged)) * close;
        vec3 rawDirt = vec3(0.0);
        if (worn > 0.002 || verge > 0.01) {
          float other = smoothstep(0.45, 0.55, clump.b);
          if (other < 1.0) rawDirt = textureGrad(tDirt, gp / 1.5, gx / 1.5, gy / 1.5).rgb * (1.0 - other);
          if (other > 0.0) { const mat2 turn = mat2(0.819, 0.574, -0.574, 0.819) / 2.7; rawDirt += textureGrad(tDirt, turn * gp, turn * gx, turn * gy).rgb * other; }
          float pebble = smoothstep(0.42, 0.56, dot(rawDirt, vec3(0.3333)) + (clump.g - 0.5) * 0.35);
          worn = max(worn, pebble * verge * 0.85);
        }
        // blown sand buries the road in places
        float buried = bw.y * smoothstep(0.54, 0.66, gfbm(gp * 0.21 + 5.0).g + smoothstep(1.2, 3.0, roadDistance) * 0.09);
        worn *= 1.0 - buried * 0.85;
        vec3 grass = vec3(0.0);
        if (meadowW + bw.z + bw.w > 0.002 && worn < 0.998) {
          // the broad copy is turned against the fine one, so the two never repeat together
          grass = texture2D(map, mat2(0.819, 0.574, -0.574, 0.819) * gp / 12.7).rgb;
          if (close > 0.0) grass = mix(grass, texture2D(map, gp / 3.1).rgb, 0.62 * close);
          // damp green hollows and dry olive rises, in the tones of the blades that stand on them
          grass *= mix(vec3(0.78, 0.68, 0.52), vec3(1.16, 0.88, 0.64), smoothstep(0.26, 0.74, macroDrift * 0.68 + clump.g * 0.32));
        }
        vec3 wild = grass * meadowW;
        float patchy = (bw.x + bw.z + bw.w > 0.002) ? gfbm(gp * 0.06 + 70.0).r : 0.0;
        vec3 rock = (bw.x + bw.w > 0.002) ? texture2D(tRock, gp / 5.0).rgb * vec3(0.62, 0.62, 0.6) : vec3(0.0);
        if (bw.x > 0.002) {
          vec3 snow = mix(texture2D(tSnow, gp / 4.0).rgb, rock * 1.12, smoothstep(0.7, 0.8, patchy) * 0.7);
          wild += snow * bw.x;
        }
        vec3 sandNormal = vec3(0.5, 0.5, 1.0);
        if (bw.y > 0.002 && worn < 0.998) {
          // feet have flattened the sand round the houses and along the road
          float calm = smoothstep(0.8, 3.4, houseAway + edge) * smoothstep(2.6, 4.4, roadDistance + ragged);
          vec3 waves = sandRipples(gp, gfbm(gp * 0.07 + 31.0).g, ripple * calm);
          vec3 sand = mix(texture2D(tSand, gp / 1.9).rgb, texture2D(tSand, vec2(gp.y, -gp.x) / 7.4).rgb, 0.4);
          // coarse grains gather where the wind strips the surface
          float coarse = smoothstep(0.52, 0.72, clump.g * 0.4 + wide.b * 0.6 + trodden * 0.14 + (1.0 - calm) * 0.05) * 0.5;
          if (coarse > 0.01) sand = mix(sand, texture2D(tDirt, gp / 1.15).rgb * vec3(1.32, 1.27, 1.2), coarse * close);
          sand *= mix(vec3(0.66, 0.58, 0.47), vec3(0.98, 0.91, 0.78), smoothstep(0.22, 0.74, wide.r * 0.7 + clump.b * 0.3));
          wild += sand * (1.0 + 0.085 * waves.z) * mix(1.0, 0.8, trodden) * bw.y;
          sandNormal = mix(vec3(0.5, 0.5, 1.0), texture2D(nSand, gp / 1.9).xyz, 1.0 * close);
          sandNormal.xy -= waves.xy * 0.2;
        }
        if (bw.z > 0.002) {
          vec3 forest = mix(texture2D(tForest, gp / 3.4).rgb, grass, smoothstep(0.62, 0.75, patchy) * 0.8);
          wild += forest * bw.z;
        }
        if (bw.w > 0.002) {
          vec3 high = mix(grass * vec3(1.12, 1.0, 0.72), rock, smoothstep(0.55, 0.68, patchy));
          wild += high * bw.w;
        }
        vec3 dirt = vec3(0.0);
        float roadRut = 0.0;
        if (worn > 0.002) {
          // two wheel tracks pressed smooth, loose gravel between them and on the shoulders
          roadRut = exp(-pow((roadDistance - 0.92 + (clump.b - 0.5) * 0.5) / 0.34, 2.0)) * road * (1.0 - step(900.0, roadDistance));
          vec3 earthTone = mix(vec3(0.72, 0.64, 0.54), vec3(1.0, 0.89, 0.72), bw.y);
          earthTone = mix(earthTone, vec3(0.76, 0.78, 0.82), bw.x * 0.55);
          vec3 packed = textureLod(tDirt, vec2(0.5), 12.0).rgb * (0.72 + 0.5 * clump.a);
          dirt = mix(rawDirt, packed, roadRut * 0.62 + (1.0 - road) * trodden * 0.35) * earthTone;
          dirt *= mix(0.84, 1.14, smoothstep(0.3, 0.7, wide.b)) * mix(1.0, 0.88, roadRut);
        }
        // whichever stands taller wins the border: stones poke through grass, blades reach over the road
        float proud = dot(dirt - wild, vec3(0.3333)) * 5.0 * worn * (1.0 - worn) * 4.0 * close;
        vec3 baseTerrain = mix(wild, dirt, mix(worn, smoothstep(0.22, 0.78, worn + proud), close));
        // Natural damp dark-earth moisture darkening right along the riverbanks (z = -29)
        float riverDamp = 1.0 - smoothstep(4.2, 8.2, abs(gp.y + 29.0) + edge * 0.5);
        baseTerrain *= mix(vec3(1.0), vec3(0.72, 0.74, 0.66), riverDamp * 0.55);
        // the house itself keeps light off the ground at its foot
        diffuseColor.rgb *= baseTerrain * mix(0.62, 1.0, smoothstep(-0.05, 0.75, houseAway));
        vec3 tnRaw = vec3(0.0);
        float grassNormW = (1.0 - bw.x - bw.y) * (1.0 - worn);
        if (grassNormW > 0.002) tnRaw += (close > 0.0 ? mix(vec3(0.5, 0.5, 1.0), texture2D(nGrass, gp / 3.1).xyz, close) : vec3(0.5, 0.5, 1.0)) * grassNormW;
        if (bw.x * (1.0 - worn) > 0.002) tnRaw += texture2D(nSnow, gp / 4.0).xyz * (bw.x * (1.0 - worn));
        tnRaw += sandNormal * (bw.y * (1.0 - worn));
        if (worn > 0.002) {
          vec3 dNorm = texture2D(nDirt, gp / 1.5).xyz;
          dNorm.xy = mix(dNorm.xy, vec2(0.5), roadRut * 0.7);
          tnRaw += dNorm * worn;
        }
        vec3 tn = tnRaw * 2.0 - 1.0;
        groundN = normalize(vec3(tn.x * (0.95 + worn * 0.25), max(0.2, tn.z), -tn.y * (0.95 + worn * 0.25)));` :
        `float worn = max(1.0 - smoothstep(2.6, 3.1, min(roadDistance, length(gp - uFire)) + edge), trodden * 0.6 * (1.0 - bw.y));
        vec3 grass = texture2D(map, gp / 3.1).rgb * mix(vec3(0.78, 0.68, 0.52), vec3(1.16, 0.88, 0.64), smoothstep(0.26, 0.74, wide.r));
        vec3 wild = grass * (1.0 - bw.x - bw.y - bw.z - bw.w) + vec3(0.68, 0.74, 0.76) * bw.x
          + grass * 0.65 * bw.z + grass * vec3(1.1, 0.88, 0.62) * bw.w;
        if (bw.y > 0.002 && worn < 0.998)
          wild += texture2D(tSand, gp / 1.9).rgb * mix(vec3(0.66, 0.58, 0.47), vec3(0.98, 0.91, 0.78), wide.r)
            * (1.0 + 0.14 * sandRipples(gp, wide.g, ripple * (1.0 - trodden)).z) * bw.y;
        vec3 roadTone = mix(vec3(0.68, 0.6, 0.51), vec3(0.95, 0.85, 0.69), bw.y);
        diffuseColor.rgb *= mix(wild, texture2D(tDirt, gp / 1.8).rgb * roadTone, worn) * mix(0.62, 1.0, smoothstep(-0.05, 0.75, houseAway));`),
      );
    if (detailed) s.fragmentShader = s.fragmentShader
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(groundN, 0.0)).xyz);");
  };
  m.customProgramCacheKey = () => detailed ? "ground-biomes-v7" : "ground-biomes-low-v6";
  return m;
}
const leafCache = new Map<string, MeshStandardMaterial>();
/** foliage material for leaf cards: GPU wind flutter + warm sunlit translucency */
export function leafMaterial(color: string) {
  let m = leafCache.get(color);
  if (!m) {
    m = new MeshStandardMaterial({ map: leafAtlas(), color, alphaTest: 0.5, side: DoubleSide, vertexColors: true, roughness: 0.78 });
    applyFoliageWind(m, true, (s) => {
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vLeafSun;")
        .replace("#include <project_vertex>", "vLeafSun = clamp(objectNormal.y * 0.5 + 0.5, 0.0, 1.0);\n#include <project_vertex>");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vLeafSun;")
        // smaller copies of the picture lose their thin leaves: hold on to them, or far trees go bald
        .replace("#include <map_fragment>", "#include <map_fragment>\nvec2 leafTexel = fwidth(vMapUv) * vec2(1024.0, 512.0);\ndiffuseColor.a *= 1.0 + 0.2 * max(0.0, log2(max(leafTexel.x, leafTexel.y)));")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          // cool sky bounce low in the canopy, warm sunlit crown
          diffuseColor.rgb *= mix(vec3(0.84, 0.94, 0.88), vec3(1.2, 1.12, 0.84), vLeafSun);`,
        )
        // the normals describe the whole crown, so the back of a card must not flip them
        .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);\n// and never let one face away from the eye, or grazing reflection turns the leaf white\nnormal = normalize(normal + normalize(vViewPosition) * max(0.0, 0.35 - dot(normal, normalize(vViewPosition))));")
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
            // leaves are matt: without this the lit side turns white
            reflectedLight.directSpecular *= 0.35; reflectedLight.indirectSpecular *= 0.4;
            // sunlight soaking through leaves seen from their shaded side
            float through = pow(max(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.0), 3.0);
            reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 1.1, 0.45) * directionalLights[0].color * (0.035 + 0.2 * through);
          #endif`,
        );
    });
    leafCache.set(color, m);
  }
  return m;
}
let leafDepth: ReturnType<typeof leafDepthMaterial> | null = null;
/** shadow pass for leafMaterial crowns */
export const leafShadowMaterial = () => (leafDepth ??= leafDepthMaterial(leafAtlas()));
const cache = new Map<string, MeshStandardMaterial>();
/** shared, cached material (same args -> same instance) */
export function shared(name: TexName, scale: number, color = "#ffffff", bump = 0.3, wear?: Weathering) {
  const k = `${name}|${scale}|${color}|${bump}|${wear ? JSON.stringify(wear) : ""}`;
  let m = cache.get(k);
  if (!m) cache.set(k, (m = worldMaterial(name, scale, color, bump, 0.92, wear)));
  return m;
}
