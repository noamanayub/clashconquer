// Procedural surface detail for the hero: tileable fabric / skin albedo + normal maps and hair strand maps.
import { noiseTexture } from "./wind";
import { CanvasTexture, ClampToEdgeWrapping, ImageLoader, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from "three";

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
  t.anisotropy = 4;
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

const N = 128;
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
  wool: [0.72, 1, 2.8],
  twill: [0.58, 1, 2.9],
  linen: [0.8, 1, 2.3],
  leather: [0.82, 1, 2.1],
  skin: [0.9, 1, 1.35],
  rubber: [0.9, 1, 1.2],
  metal: [0.7, 1, 0.9],
  wrap: [0.45, 1, 4],
};

const cache = new Map<string, CanvasTexture>();
function cached(key: string, make: () => CanvasTexture) {
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
}
const skinMapCache = new Map<string, Texture>();
let skinImageLoader: ImageLoader | null = null;
function photoAvatarTexture(
  url: string,
  fallback: () => CanvasTexture,
  srgb: boolean,
  repeatX = 2.4,
  repeatY = repeatX,
  clampT = false,
): Texture {
  const existing = skinMapCache.get(url);
  if (existing) return existing;
  const t: Texture = fallback();
  t.wrapS = RepeatWrapping;
  t.wrapT = clampT ? ClampToEdgeWrapping : RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  // Track clones (e.g. handSkin calling base.clone()) so they receive the loaded WebP image too.
  const followers: Texture[] = [t];
  t.clone = function () {
    const copy = Texture.prototype.clone.call(this);
    followers.push(copy);
    return copy;
  };
  if (typeof Image !== "undefined") {
    if (!skinImageLoader) skinImageLoader = new ImageLoader();
    skinImageLoader.load(
      url,
      (image) => {
        const loaded = new Texture(image);
        loaded.wrapS = RepeatWrapping;
        loaded.wrapT = clampT ? ClampToEdgeWrapping : RepeatWrapping;
        loaded.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
        const source = loaded.source;
        for (const f of followers) {
          f.dispose();
          f.source = source;
          f.needsUpdate = true;
        }
      },
      undefined,
      () => {
        // Keep the procedural canvas texture fallback if loading fails.
      },
    );
  }
  skinMapCache.set(url, t);
  return t;
}
/** tiling grayscale albedo of a surface */
export function tex(k: Exclude<Surface, "skin">): CanvasTexture;
export function tex(k: Surface): Texture;
export function tex(k: Surface): Texture {
  return k === "skin"
    ? photoAvatarTexture("/textures/skin/skin_albedo.webp", () => albedo(getField("skin"), LOOK.skin[0], LOOK.skin[1]), true)
    : cached(k, () => albedo(getField(k), LOOK[k][0], LOOK[k][1]));
}
/** tiling normal map of a surface */
export function nrm(k: Exclude<Surface, "skin">): CanvasTexture;
export function nrm(k: Surface): Texture;
export function nrm(k: Surface): Texture {
  return k === "skin"
    ? photoAvatarTexture("/textures/skin/skin_normal.webp", () => normals(getField("skin"), LOOK.skin[2]), false)
    : cached(k + ":n", () => normals(getField(k), LOOK[k][2]));
}
/** tiling skin roughness map (real CC0 micro-pore variation, procedural fallback) */
export const skinRoughness = (): Texture =>
  photoAvatarTexture(
    "/textures/skin/skin_roughness.webp",
    () => {
      const f = getField("skin");
      const t = grayTexture(N, N, (x, y) => 0.55 + 0.23 * (1 - f[y * N + x]));
      t.colorSpace = NoColorSpace;
      return t;
    },
    false,
  );
export const sharedTexture = cached;

// How worn each point of the cape is, the same for every colour: [brightness, dust] pairs. Read from the
// shared baked noise, because evaluating noise per texel froze the game for most of a second.
let CAPE_WEAR: Float32Array | null = null;
function capeWear(W: number, H: number) {
  if (CAPE_WEAR) return CAPE_WEAR;
  const { data: bytes, width: n } = noiseTexture().image, data = bytes as Uint8Array,
    noise = (x: number, y: number) => {
      const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0,
        at = (a: number, b: number) => data[(wrap(b, n) * n + wrap(a, n)) * 4]! / 255;
      return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    };
  CAPE_WEAR = new Float32Array(W * H * 2);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = y / H, i = (y * W + x) * 2,
        weave = wave(x + y, 4) * 0.1 + 0.07 * hash(x * 3.7) + 0.05 * hash(y * 5.3 + 90),
        nap = 0.16 * noise(x * 4, y * 4) + 0.1 * noise(x * 2, y * 0.25 + 60),
        stain = Math.max(0, noise(x * 1.1 + 90, y * 1.1) - 0.5) * (0.1 + 0.5 * v),
        fold = 0.13 * noise(x * 1.6 + 30, y * 0.14);
      CAPE_WEAR[i] = (0.58 + weave + nap + fold) * (1 - stain) * (1.05 - 0.17 * v);
      CAPE_WEAR[i + 1] = Math.max(0, v - 0.72) * (0.5 + noise(x * 2 + 11, y * 2 + 140)) * 0.75;
    }
  return CAPE_WEAR;
}

/**
 * Cape cloth in the wearer's colour: woven and weathered, bordered with gold braid and frayed along
 * the hem (cut out with alphaTest). u runs across the cloth, v from the hem (0) up to the shoulders (1).
 */
export function capeTexture(hex: string) {
  const W = 256, H = 512, GOLD = "#c89a48";
  return cached(`cape:${hex}`, () => {
    const t = canvasTexture(
      W,
      H,
      (g) => {
        g.fillStyle = hex;
        g.fillRect(0, 0, W, H);
        // braid: a broad band inside a fine line, round the sides and along the hem
        const frame = (inset: number, width: number) => {
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(inset, 0);
          g.lineTo(inset, H - inset - 26);
          g.lineTo(W - inset, H - inset - 26);
          g.lineTo(W - inset, 0);
          g.stroke();
        };
        g.strokeStyle = g.fillStyle = GOLD;
        g.lineJoin = "miter";
        frame(12, 5.5);
        frame(21, 2);
        // a chain of lozenges above the hem braid
        g.beginPath();
        for (let x = 39; x < W - 30; x += 22.25) {
          g.moveTo(x, H - 72);
          g.lineTo(x + 6, H - 63);
          g.lineTo(x, H - 54);
          g.lineTo(x - 6, H - 63);
          g.closePath();
        }
        g.fill();
        // over cloth and braid alike: threads of a twill weave, each dyed a little differently, felted
        // patches, sun-bleached shoulders, and soft stains and dust gathering toward the hem
        const img = g.getImageData(0, 0, W, H), wear = capeWear(W, H);
        for (let p = 0; p < W * H; p++) {
          const k = wear[p * 2]!, dust = wear[p * 2 + 1]!;
          for (let c = 0; c < 3; c++) img.data[p * 4 + c] = img.data[p * 4 + c]! * k * (1 - dust) + [92, 74, 54][c]! * dust;
        }
        g.putImageData(img, 0, 0);
        // the hem has worn through to loose threads, with a few short tears
        g.globalCompositeOperation = "destination-out";
        g.lineCap = "butt";
        for (let x = 0; x < W; x += 2) {
          const tear = Math.max(0, tnoise2(x / 9, 0, 29, 1, 41) - 0.72) * 90, rise = 3 + 9 * tnoise2(x / 20, 0, 13, 1, 43) + 9 * hash(x * 2.9) + tear;
          g.fillRect(x, H - rise, 2, rise);
        }
        g.globalCompositeOperation = "source-over";
      },
      false,
    );
    t.anisotropy = 8;
    return t;
  });
}

/**
 * Hair strand map: CC0 real hair strands cut out with alphaTest, with procedural canvas fallback.
 */
export function strandTexture(card: boolean, seed: number): Texture {
  const url = card ? "/textures/hair/hair_card_albedo.webp" : "/textures/hair/hair_scalp_albedo.webp";
  return photoAvatarTexture(
    url,
    () => {
      const W = 128, H = 256;
      const t = canvasTexture(W, H, (g) => {
        g.clearRect(0, 0, W, H);
        g.lineCap = "round";
        const count = card ? 200 : 340;
        for (let i = 0; i < count; i++) {
          const r = (k: number) => hash(i * 7.13 + k * 31.7 + seed * 101),
            x = r(1) * W, u = x / W,
            taper = card ? 1 - 0.9 * Math.abs(u * 2 - 1) ** 1.6 : 1,
            v0 = card ? 0.12 * r(2) ** 2 - 0.01 : i < 40 ? 0.12 * r(2) : 0.3 * (0.4 + 0.6 * r(2)),
            v1 = card ? (0.3 + 0.7 * r(3)) * taper : 1.02,
            shade = 142 + r(4) * 108, sway = (r(5) - 0.5) * 8, width = !card && i < 40 ? 1.0 : 0.9 + r(6) * 1.2;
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
        const grad = g.createLinearGradient(0, H, 0, 0);
        grad.addColorStop(0, "rgba(0,0,0,0.4)");
        grad.addColorStop(0.3, "rgba(0,0,0,0.08)");
        grad.addColorStop(1, "rgba(0,0,0,0)");
        g.globalCompositeOperation = "source-atop";
        g.fillStyle = grad;
        g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = "source-over";
      });
      t.wrapT = ClampToEdgeWrapping;
      return t;
    },
    true,
    1,
    1,
    true,
  );
}
/** OpenGL tangent-space normal map for hair cards and scalp coverage. */
export function strandNormalTexture(card: boolean): Texture {
  const url = card ? "/textures/hair/hair_card_normal.webp" : "/textures/hair/hair_scalp_normal.webp";
  return photoAvatarTexture(
    url,
    () =>
      canvasTexture(
        4,
        4,
        (g) => {
          g.fillStyle = "#8080ff";
          g.fillRect(0, 0, 4, 4);
        },
        true,
        false,
      ),
    false,
    1,
    1,
    true,
  );
}
/** Seamlessly tiling fine body-hair alpha mask (alpha stores strand density). */
export function bodyHairTexture(): Texture {
  return photoAvatarTexture(
    "/textures/hair/body_hair_detail.webp",
    () =>
      canvasTexture(
        64,
        64,
        (g) => {
          g.clearRect(0, 0, 64, 64);
          g.strokeStyle = "rgba(255,255,255,0.45)";
          g.lineWidth = 1;
          for (let i = 0; i < 48; i++) {
            const x = hash(i * 3.7) * 64;
            const y = hash(i * 7.1) * 64;
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x + (hash(i * 2.3) - 0.5) * 3, y + 4 + hash(i * 5.9) * 4);
            g.stroke();
          }
        },
        true,
        false,
      ),
    false,
    1,
    1,
    false,
  );
}
const mixv = (a: number, b: number, t: number) => a + (b - a) * t;
