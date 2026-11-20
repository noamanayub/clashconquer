// Procedural surface detail for the hero: tileable fabric / skin albedo + normal maps and hair strand maps.
import { CanvasTexture, ClampToEdgeWrapping, NoColorSpace, RepeatWrapping, SRGBColorSpace } from "three";

export const hash = (n: number) => {
  const s = Math.sin(n * 12.9898 + 4.321) * 43758.5453;
  return s - Math.floor(s);
};
const wrap = (v: number, p: number) => ((v % p) + p) % p;
/** value noise that tiles after (perX, perY) lattice cells */
export function tnoise2(x: number, y: number, perX: number, perY: number, seed = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0,
    sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy),
    h = (a: number, b: number) => hash(wrap(a, perX) * 57 + wrap(b, perY) * 131 + seed * 17);
  return (h(x0, y0) * (1 - sx) + h(x0 + 1, y0) * sx) * (1 - sy) + (h(x0, y0 + 1) * (1 - sx) + h(x0 + 1, y0 + 1) * sx) * sy;
}
export const tnoise = (x: number, y: number, per: number, seed = 0) => tnoise2(x, y, per, per, seed);
export const fbm = (x: number, y: number, per: number, seed = 0) =>
  0.55 * tnoise(x, y, per, seed) + 0.3 * tnoise(x * 2, y * 2, per * 2, seed + 1) + 0.15 * tnoise(x * 4, y * 4, per * 4, seed + 2);

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/** grayscale detail texture painted per pixel; the material colour supplies the hue */
export function grayTexture(w: number, h: number, fn: (x: number, y: number) => number) {
  return canvasTexture(w, h, (g) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = Math.max(0, Math.min(255, fn(x, y) * 255)), i = (y * w + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    g.putImageData(img, 0, 0);
  });
}

const N = 256;
type Field = Float32Array;
const field = (fn: (x: number, y: number) => number) => {
  const f = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) f[y * N + x] = fn(x, y);
  return f;
};
const albedo = (f: Field, lo: number, hi: number) => grayTexture(N, N, (x, y) => lo + (hi - lo) * f[y * N + x]);
/** tangent-space normal map from a tiling height field */
function normals(f: Field, strength: number) {
  return canvasTexture(
    N,
    N,
    (g) => {
      const img = g.createImageData(N, N), at = (x: number, y: number) => f[wrap(y, N) * N + wrap(x, N)];
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength,
            l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
          img.data[i] = (-dx / l) * 127.5 + 127.5;
          img.data[i + 1] = (dy / l) * 127.5 + 127.5;
          img.data[i + 2] = (1 / l) * 127.5 + 127.5;
          img.data[i + 3] = 255;
        }
      g.putImageData(img, 0, 0);
    },
    true,
    false,
  );
}

const wave = (v: number, period: number) => 0.5 + 0.5 * Math.sin((v * Math.PI * 2) / period);
// height fields (0..1) every surface is derived from
const FIELDS = {
  // cape and cowl: coarse woollen weave under a felted nap
  wool: () => field((x, y) => 0.3 * Math.max(wave(x, 8), wave(y, 8)) + 0.3 * tnoise(x / 2, y / 2, 128, 5) + 0.4 * fbm(x / 12, y / 12, 16, 7)),
  // trousers: steep diagonal twill, slubby threads
  twill: () =>
    field((x, y) => 0.5 * wave(x * 2 - y, 8) * (0.7 + 0.3 * tnoise2(x / 2, y / 32, 128, 8, 3)) + 0.3 * tnoise2(x / 2, y / 16, 128, 16, 5) + 0.2 * fbm(x / 16, y / 16, 16, 9)),
  // shirt linen: plain weave of uneven threads
  linen: () =>
    field((x, y) => 0.28 * wave(x, 4) * (0.6 + 0.4 * tnoise2(x / 4, y / 48, 64, 5, 3)) + 0.28 * wave(y, 4) * (0.6 + 0.4 * tnoise2(x / 48, y / 4, 5, 64, 4)) + 0.44 * fbm(x / 32, y / 32, 8, 11)),
  // fine pebbled leather
  leather: () => field((x, y) => 0.7 * fbm(x / 4, y / 4, 64, 17) + 0.3 * fbm(x / 16, y / 16, 16, 19)),
  // skin: pores, with only a trace of the criss-cross of fine lines
  skin: () =>
    field(
      (x, y) =>
        0.55 * fbm(x / 3.2, y / 3.2, 80, 3) + 0.25 * tnoise(x / 1.6, y / 1.6, 160, 4) +
        0.1 * Math.abs(Math.sin(((x + 2 * y) * Math.PI) / 32 + 3 * tnoise(x / 16, y / 16, 16, 5))) +
        0.1 * Math.abs(Math.sin(((2 * x - y) * Math.PI) / 32 + 3 * tnoise(x / 16, y / 16, 16, 6))),
    ),
  // moulded rubber
  rubber: () => field((x, y) => 0.6 * tnoise(x / 2, y / 2, 128, 23) + 0.4 * fbm(x / 8, y / 8, 32, 29)),
  // brushed metal
  metal: () => field((x, y) => 0.6 * tnoise2(x / 32, y / 2, 8, 128, 11) + 0.25 * fbm(x / 8, y / 8, 32, 19) + 0.15 * hash(x * 17 + y * 23)),
  // braided grip wrap: crossing diagonal cords
  wrap: () => field((x, y) => Math.max(wave(x + y, 32), wave(x - y, 32)) ** 1.5),
};
type Surface = keyof typeof FIELDS;
const fields = new Map<Surface, Field>();
const getField = (k: Surface) => {
  let f = fields.get(k);
  if (!f) fields.set(k, (f = FIELDS[k]()));
  return f;
};
// [albedo low, albedo high, normal strength]
const LOOK: Record<Surface, [number, number, number]> = {
  wool: [0.78, 1, 2.2],
  twill: [0.62, 1, 2.4],
  linen: [0.84, 1, 1.8],
  leather: [0.86, 1, 1.7],
  skin: [0.95, 1, 1.1],
  rubber: [0.9, 1, 1.2],
  metal: [0.7, 1, 0.8],
  wrap: [0.45, 1, 4],
};

const cache = new Map<string, CanvasTexture>();
function cached(key: string, make: () => CanvasTexture) {
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
}
/** tiling grayscale albedo of a surface */
export const tex = (k: Surface) => cached(k, () => albedo(getField(k), LOOK[k][0], LOOK[k][1]));
/** tiling normal map of a surface */
export const nrm = (k: Surface) => cached(k + ":n", () => normals(getField(k), LOOK[k][2]));
export const sharedTexture = cached;

/**
 * Cape cloth in the wearer's colour: woven and weathered, bordered with gold braid and frayed along
 * the hem (cut out with alphaTest). u runs across the cloth, v from the hem (0) up to the shoulders (1).
 */
export function capeTexture(hex: string) {
  const W = 256, H = 512, GOLD = "#c8a052";
  return cached(`cape:${hex}`, () =>
    canvasTexture(
      W,
      H,
      (g) => {
        g.fillStyle = hex;
        g.fillRect(0, 0, W, H);
        // weave, soft fold shadows running down the cloth, and dirt gathering toward the hem
        const img = g.getImageData(0, 0, W, H);
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4,
              k = (0.84 + 0.1 * Math.max(wave(x, 4), wave(y, 4)) + 0.14 * fbm(x / 20, y / 20, 64, 3)) * (0.86 + 0.14 * tnoise2(x / 18, y / 160, 16, 4, 9)) * (1 - 0.28 * (y / H) ** 3);
            for (let c = 0; c < 3; c++) img.data[i + c] = Math.min(255, img.data[i + c] * k);
          }
        g.putImageData(img, 0, 0);
        // braid: a broad band inside a fine line, round the sides and along the hem
        const frame = (inset: number, width: number) => {
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(inset, 0);
          g.lineTo(inset, H - inset - 34);
          g.lineTo(W - inset, H - inset - 34);
          g.lineTo(W - inset, 0);
          g.stroke();
        };
        g.strokeStyle = GOLD;
        g.lineJoin = "miter";
        frame(13, 6);
        frame(23, 2);
        // a chain of lozenges above the hem braid
        g.fillStyle = GOLD;
        for (let x = 40; x < W - 30; x += 22) {
          g.beginPath();
          g.moveTo(x, H - 78);
          g.lineTo(x + 7, H - 68);
          g.lineTo(x, H - 58);
          g.lineTo(x - 7, H - 68);
          g.fill();
        }
        // wear: dark flecks over cloth and braid alike, so the gold reads as worn thread, not paint
        g.globalCompositeOperation = "source-atop";
        for (let i = 0; i < 260; i++) {
          g.fillStyle = `rgba(40,22,10,${0.1 + 0.25 * hash(i * 3.1)})`;
          g.fillRect(hash(i) * W, hash(i * 7.7 + 1) * H, 2 + hash(i * 1.3) * 9, 1 + hash(i * 5.9) * 3);
        }
        // frayed hem: bites and a few long tears cut out of the bottom edge
        g.globalCompositeOperation = "destination-out";
        g.fillStyle = "#000";
        for (let i = 0; i < 26; i++) {
          const x = (i + hash(i * 2.3) * 0.8) * (W / 25), tear = hash(i * 9.1) > 0.82, rise = tear ? 44 + hash(i * 4.7) * 50 : 8 + hash(i * 4.7) * 24, half = tear ? 5 + hash(i) * 4 : 5 + hash(i * 6.3) * 9;
          g.beginPath();
          g.moveTo(x - half, H);
          g.lineTo(x + (hash(i * 8.9) - 0.5) * half, H - rise);
          g.lineTo(x + half, H);
          g.fill();
        }
        g.globalCompositeOperation = "source-over";
      },
      false,
    ),
  );
}

/**
 * Hair strand map: bright opaque strands on a transparent ground, cut out with alphaTest.
 * v runs root (0) to tip (1). `card` tapers the strands into a pointed lock; otherwise the strands
 * run the full length and only the root edge is ragged (the hairline of the scalp layer).
 */
export function strandTexture(card: boolean, seed: number) {
  const W = 256, H = 512;
  return cached(`strands:${card}:${seed}`, () => {
    const t = canvasTexture(W, H, (g) => {
      g.clearRect(0, 0, W, H);
      g.lineCap = "round";
      const count = card ? 420 : 620;
      for (let i = 0; i < count; i++) {
        const r = (k: number) => hash(i * 7.13 + k * 31.7 + seed * 101),
          x = r(1) * W, u = x / W,
          // locks narrow to a tip; scalp strands start raggedly at the hairline
          taper = card ? 1 - 0.9 * Math.abs(u * 2 - 1) ** 1.6 : 1,
          // a few fine hairs lead the hairline before the full density sets in
          v0 = card ? -0.02 : i < 70 ? 0.12 * r(2) : 0.3 * (0.4 + 0.6 * r(2)),
          v1 = card ? (0.3 + 0.7 * r(3)) * taper : 1.02,
          shade = 135 + r(4) * 110, sway = (r(5) - 0.5) * 16, width = !card && i < 70 ? 1.6 : 1.6 + r(6) * 2.4;
        // v = 1 - y / H, so the root sits at the bottom of the canvas
        const Y = (v: number) => (1 - v) * H;
        for (const dx of [-W, 0, W]) {
          g.strokeStyle = `rgb(${shade},${shade},${shade})`;
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(x + dx, Y(v0));
          g.bezierCurveTo(x + dx + sway * 0.3, Y(mixv(v0, v1, 0.35)), x + dx + sway, Y(mixv(v0, v1, 0.7)), x + dx + sway * 0.6, Y(v1));
          g.stroke();
        }
      }
      // roots sit in shadow, tips catch a little more light
      const grad = g.createLinearGradient(0, H, 0, 0);
      grad.addColorStop(0, "rgba(0,0,0,0.42)");
      grad.addColorStop(0.3, "rgba(0,0,0,0.08)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.globalCompositeOperation = "source-atop";
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = "source-over";
    });
    t.wrapT = ClampToEdgeWrapping;
    return t;
  });
}
const mixv = (a: number, b: number, t: number) => a + (b - a) * t;
