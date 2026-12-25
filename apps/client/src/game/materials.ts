import { BLACKGLASS_STREETS, HUB_ROADS, HUB_CROSSROADS, biomeGlsl } from "@clash/shared";
import {
  CanvasTexture,
  DoubleSide,
  ImageLoader,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
} from "three";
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
    vec3 nx = texture2D(tNormal, vWP.zy / uScale).xyz * 2.0 - 1.0;
    nx.xy *= uNormalScale;
    bentN += vec3(abs(nx.z) * wn.x, nx.y + wn.y, nx.x + wn.z) * tw.x;
  }
  if (tw.y > 0.02) {
    vec3 ny = texture2D(tNormal, vWP.xz / uScale).xyz * 2.0 - 1.0;
    ny.xy *= uNormalScale;
    bentN += vec3(ny.x + wn.x, abs(ny.z) * wn.y, ny.y + wn.z) * tw.y;
  }
  if (tw.z > 0.02) {
    vec3 nz = texture2D(tNormal, vWP.xy / uScale).xyz * 2.0 - 1.0;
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
/** Triplanar world-space texture with shader bump lighting. `scale` = metres per texture tile. */
export function worldMaterial(name: TexName, scale: number, color = "#ffffff", bump = 0.3, roughness = 0.92) {
  const m = new MeshStandardMaterial({ map: getTexture(name), color, roughness });
  const normalMap = getNormal(name);
  m.onBeforeCompile = (s) => {
    s.uniforms.uScale = { value: scale };
    s.uniforms.uBump = { value: bump };
    // the old brightness-bump strength (0.1..0.55) maps onto a crisp normal-map strength
    s.uniforms.uNormalScale = { value: Math.min(1.65, 0.65 + bump * 2.1) };
    if (normalMap) s.uniforms.tNormal = { value: normalMap };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + WORLD_VARYINGS);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform float uScale;\nuniform float uBump;\nuniform float uNormalScale;${normalMap ? "\nuniform sampler2D tNormal;" : ""}`)
      .replace(
        "#include <map_fragment>",
        `vec3 tw = pow(abs(vWN), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
        vec4 tc = vec4(0.0);
        if (tw.x > 0.02) tc += texture2D(map, vWP.zy / uScale) * tw.x;
        if (tw.y > 0.02) tc += texture2D(map, vWP.xz / uScale) * tw.y;
        if (tw.z > 0.02) tc += texture2D(map, vWP.xy / uScale) * tw.z;
        // Organic macro weathering breakup eliminates visible brick/stone tiling on large walls
        float macro = sin(vWP.x * 0.21 + vWP.z * 0.17) * cos(vWP.y * 0.31 - vWP.x * 0.13) * 0.075
          + sin(vWP.x * 0.63 - vWP.z * 0.51 + vWP.y * 0.42) * 0.035;
        // Ground-contact moss/dampness ambient occlusion
        float groundAo = mix(0.76, 1.0, smoothstep(0.0, 0.55, vWP.y));
        diffuseColor *= tc;
        diffuseColor.rgb *= groundAo * (1.0 + macro);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.9, 0.96, 0.84), (1.0 - groundAo) * 0.55);
        float tH = dot(tc.rgb, vec3(0.3333));`,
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
  };
  m.customProgramCacheKey = () => `world-opt-v2-${normalMap ? "n" : "b"}`;
  return m;
}
/** terrain: grass with lush/dry colour drift, worn-earth patches and a soft-edged dirt road, blended in world space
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
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWP; uniform vec2 uFire;
        uniform sampler2D tDirt, tSand, tSnow, tForest, tRock, nGrass, nDirt, nSand, nSnow;
        vec3 groundN;
        ${biomeGlsl}
        float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(gh(i), gh(i+vec2(1,0)), f.x), mix(gh(i+vec2(0,1)), gh(i+vec2(1,1)), f.x), f.y); }
        float gfbm(vec2 p){ return 0.55*gn(p) + 0.3*gn(p*2.1+3.7) + 0.15*gn(p*4.3+9.1); }
        vec2 sandUV(vec2 p) {
          return p / 1.85 + vec2(sin(p.y * 0.29), cos(p.x * 0.21)) * 0.12;
        }
        float sandRipple(vec2 p) {
          return dot(p, vec2(4.2, 13.5)) + 1.5 * sin(p.x * 0.68 + p.y * 0.32)
            + 1.1 * sin(p.x * 0.34 - p.y * 0.58) + 0.38 * sin(p.x * 1.7 + p.y * 0.52);
        }
        float sandRippleStrength(vec2 p, float detail) {
          float exposure = 0.55 + 0.25 * sin(dot(p, vec2(0.43, 0.19))) + 0.20 * cos(dot(p, vec2(-0.24, 0.58)));
          return detail * mix(0.42, 1.0, smoothstep(0.14, 0.72, exposure));
        }
        float sandDune(vec2 p) {
          return sin(dot(p, vec2(0.082, 0.054)) + gfbm(p * 0.024) * 3.6);
        }
        vec3 shadeSand(vec3 photo, vec2 p, float drift, float phase, float rippleStrength) {
          float dune = sandDune(p) * 0.5 + 0.5;
          vec3 tone = mix(vec3(0.76, 0.65, 0.50), vec3(1.18, 1.09, 0.92), drift * 0.45 + dune * 0.55);
          float ripple = sin(phase) + 0.36 * sin(2.0 * phase + 0.45);
          float sparkle = smoothstep(0.95, 1.0, gh(floor(p * 14.0))) * rippleStrength * 0.18;
          return photo * tone * (1.0 + 0.15 * ripple * rippleStrength) + vec3(sparkle);
        }`,
      )
      .replace(
        "#include <map_fragment>",
        detailed ? `vec2 gp = vWP.xz;
        vec4 bw = biomeWeights(gp);
        float pixel = length(fwidth(gp));
        float sandDetail = 1.0 - smoothstep(0.18, 0.78, pixel);
        // where a pixel spans most of a tile the close-up maps average out to nothing: do not fetch them
        float close = 1.0 - smoothstep(0.45, 0.9, pixel);
        float meadowW = max(0.0, 1.0 - bw.x - bw.y - bw.z - bw.w);
        float macroDrift = gfbm(gp * 0.045);
        float edge = (gfbm(gp * 0.36 + 17.0) - 0.5) * 1.8;
        float roadDistance = 1000.0;
        ${roads}
        float road = 1.0 - smoothstep(2.2, 3.8, roadDistance + edge);
        float camp = 1.0 - smoothstep(1.8, 3.6, length(gp - uFire) + edge);
        float bare = smoothstep(0.67, 0.77, gfbm(gp * 0.085 + 40.0)) * 0.72;
        float worn = clamp(max(max(road, camp), bare * (1.0 - bw.x - bw.y)), 0.0, 1.0);
        vec3 grass = vec3(0.0);
        if (meadowW + bw.z + bw.w > 0.002 && worn < 0.998) {
          // the broad copy is turned against the fine one, so the two never repeat together
          grass = texture2D(map, mat2(0.819, 0.574, -0.574, 0.819) * gp / 12.7).rgb;
          if (close > 0.0) grass = mix(grass, texture2D(map, gp / 3.1).rgb, 0.62 * close);
          grass *= mix(vec3(0.84, 0.96, 0.74), vec3(1.06, 1.03, 0.84), macroDrift);
        }
        vec3 wild = grass * meadowW;
        float patchy = (bw.x + bw.z + bw.w > 0.002) ? gfbm(gp * 0.06 + 70.0) : 0.0;
        vec3 rock = (bw.x + bw.w > 0.002) ? texture2D(tRock, gp / 5.0).rgb * vec3(0.62, 0.62, 0.6) : vec3(0.0);
        if (bw.x > 0.002) {
          vec3 snow = mix(texture2D(tSnow, gp / 4.0).rgb, rock * 1.12, smoothstep(0.7, 0.8, patchy) * 0.7);
          wild += snow * bw.x;
        }
        vec3 sandNormal = vec3(0.5, 0.5, 1.0);
        if (bw.y > 0.002 && worn < 0.998) {
          vec2 uv = sandUV(gp);
          float phase = sandRipple(gp);
          float strength = sandRippleStrength(gp, sandDetail);
          vec3 sand = mix(texture2D(tSand, uv).rgb, texture2D(tSand, vec2(gp.y, -gp.x) / 7.4).rgb, 0.32);
          wild += shadeSand(sand, gp, macroDrift, phase, strength) * bw.y;
          sandNormal = mix(vec3(0.5, 0.5, 1.0), texture2D(nSand, uv).xyz, 1.35);
          float duneSlope = cos(dot(gp, vec2(0.082, 0.054)) + gfbm(gp * 0.024) * 3.6) * 0.16;
          sandNormal.xy -= vec2(0.11, 0.27) * (cos(phase) + 0.45 * cos(2.0 * phase + 0.45)) * strength;
          sandNormal.xy += vec2(0.082, 0.054) * duneSlope * 2.4;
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
          vec3 rawDirt = texture2D(tDirt, gp / 2.4).rgb;
          vec3 gravel = texture2D(tRock, gp / 2.9).rgb;
          // Twin wagon ruts + compacted sunlit center crown + gravel shoulders
          float center = 1.0 - smoothstep(0.0, 1.35, roadDistance);
          roadRut = exp(-pow((roadDistance - 0.95) / 0.36, 2.0)) * road;
          float shoulder = smoothstep(1.6, 3.2, roadDistance) * road;
          vec3 earthTone = mix(vec3(0.66, 0.57, 0.46), vec3(0.90, 0.79, 0.62), bw.y);
          earthTone = mix(earthTone, vec3(0.76, 0.78, 0.82), bw.x * 0.55);
          dirt = mix(rawDirt, gravel * 0.92, shoulder * 0.48 + gfbm(gp * 0.55) * 0.16) * earthTone;
          dirt *= mix(1.0, 1.1, center * road) * mix(1.0, 0.84, roadRut * 0.75);
        }
        // whichever stands taller wins the border: stones poke through grass, blades reach over the road
        float proud = dot(dirt - wild, vec3(0.3333)) * 5.0 * worn * (1.0 - worn) * 4.0 * close;
        vec3 baseTerrain = mix(wild, dirt, mix(worn, smoothstep(0.22, 0.78, worn + proud), close));
        // Natural damp dark-earth moisture darkening right along the riverbanks (z = -29)
        float riverDamp = 1.0 - smoothstep(4.2, 8.2, abs(gp.y + 29.0) + edge * 0.5);
        baseTerrain *= mix(vec3(1.0), vec3(0.72, 0.74, 0.66), riverDamp * 0.55);
        diffuseColor.rgb *= baseTerrain;
        vec3 tnRaw = vec3(0.0);
        float grassNormW = (1.0 - bw.x - bw.y) * (1.0 - worn);
        if (grassNormW > 0.002) tnRaw += (close > 0.0 ? mix(vec3(0.5, 0.5, 1.0), texture2D(nGrass, gp / 3.1).xyz, close) : vec3(0.5, 0.5, 1.0)) * grassNormW;
        if (bw.x * (1.0 - worn) > 0.002) tnRaw += texture2D(nSnow, gp / 4.0).xyz * (bw.x * (1.0 - worn));
        tnRaw += sandNormal * (bw.y * (1.0 - worn));
        if (worn > 0.002) {
          vec3 dNorm = texture2D(nDirt, gp / 2.4).xyz;
          dNorm.xy += vec2((roadDistance - 0.95) * roadRut * 0.38);
          tnRaw += dNorm * worn;
        }
        vec3 tn = tnRaw * 2.0 - 1.0;
        groundN = normalize(vec3(tn.x * (0.95 + worn * 0.25), max(0.2, tn.z), -tn.y * (0.95 + worn * 0.25)));` :
        `vec2 gp = vWP.xz;
        float sandDetail = 1.0 - smoothstep(0.18, 0.78, length(fwidth(gp)));
        float roadDistance = 1000.0;
        ${roads}
        float worn = 1.0 - smoothstep(2.2, 3.8, min(roadDistance, length(gp - uFire)));
        float macro = 0.5 + 0.5 * sin(gp.x * 0.08 + gp.y * 0.06) * cos(gp.y * 0.09 - gp.x * 0.05);
        vec3 grass = texture2D(map, gp / 3.1).rgb * mix(vec3(0.86, 0.96, 0.76), vec3(1.06, 1.02, 0.84), macro);
        vec4 bw = biomeWeights(gp);
        vec3 wild = grass * (1.0 - bw.x - bw.y - bw.z - bw.w) + vec3(0.68, 0.74, 0.76) * bw.x
          + grass * 0.65 * bw.z + grass * vec3(1.1, 0.88, 0.62) * bw.w;
        if (bw.y > 0.002 && worn < 0.998)
          wild += shadeSand(texture2D(tSand, sandUV(gp)).rgb, gp, macro, sandRipple(gp), sandRippleStrength(gp, sandDetail)) * bw.y;
        vec3 roadTone = mix(vec3(0.62, 0.54, 0.46), vec3(0.88, 0.78, 0.62), bw.y);
        diffuseColor.rgb *= mix(wild, texture2D(tDirt, gp / 2.4).rgb * roadTone, worn);`,
      );
    if (detailed) s.fragmentShader = s.fragmentShader
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(groundN, 0.0)).xyz);");
  };
  m.customProgramCacheKey = () => detailed ? "ground-biomes-v5" : "ground-biomes-low-v4";
  return m;
}
export const worldDaylightFactor = { value: 1 };
// leaf-card foliage: each quad shows a cluster of leaves cut out by alpha
function leafCardTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 150; i++) {
    const a = hash(i * 3 + 1) * 6.28, d = Math.sqrt(hash(i * 5 + 2)) * 104, l = 11 + hash(i * 7) * 9,
      v = 128 + Math.floor(hash(i * 13 + 4) * 127);
    g.save();
    g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
    g.rotate(hash(i * 11 + 3) * 6.28);
    g.fillStyle = `rgb(${v},${v},${Math.floor(v * 0.9)})`;
    g.beginPath();
    g.ellipse(0, 0, l, l * 0.42, 0, 0, 7);
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.28)"; // midrib
    g.beginPath();
    g.moveTo(-l, 0);
    g.lineTo(l, 0);
    g.stroke();
    g.restore();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
let leafTex: CanvasTexture | null = null;
const leafCache = new Map<string, MeshStandardMaterial>();
/** foliage material for leaf cards: GPU wind flutter + warm sunlit translucency */
export function leafMaterial(color: string) {
  let m = leafCache.get(color);
  if (!m) {
    m = new MeshStandardMaterial({ map: (leafTex ??= leafCardTexture()), color, alphaTest: 0.5, side: DoubleSide, vertexColors: true, roughness: 0.78 });
    applyFoliageWind(m, true, (s) => {
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vLeafSun;")
        .replace("#include <project_vertex>", "vLeafSun = clamp(objectNormal.y * 0.5 + 0.5, 0.0, 1.0);\n#include <project_vertex>");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vLeafSun;")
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
export const leafShadowMaterial = () => (leafDepth ??= leafDepthMaterial((leafTex ??= leafCardTexture())));
const cache = new Map<string, MeshStandardMaterial>();
/** shared, cached material (same args -> same instance) */
export function shared(name: TexName, scale: number, color = "#ffffff", bump = 0.3) {
  const k = `${name}|${scale}|${color}|${bump}`;
  let m = cache.get(k);
  if (!m) cache.set(k, (m = worldMaterial(name, scale, color, bump)));
  return m;
}
