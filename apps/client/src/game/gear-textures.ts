// Steel, timber, flint and crystal for weapons and shields. Each surface is painted texel by texel into
// matching colour, relief, roughness and glow maps the first time something shows it on screen.
import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, MirroredRepeatWrapping, NoColorSpace, SRGBColorSpace,
  type MeshStandardMaterialParameters,
} from "three";
import { hash } from "./avatar-textures";
import { noiseTexture } from "./wind";
import { clamp, mix, ramp } from "./avatar-geo";

/** colours are 0..1 sRGB, `glow` 0..1 heat of the element, `h` height in texels */
interface Texel { r: number; g: number; b: number; a: number; h: number; rough: number; metal: number; glow: number }
type Paint = (x: number, y: number, t: Texel) => void;
type Ramp = (heat: number) => [number, number, number];

const EMBER: Ramp = (t) => [t ** 0.7, 0.62 * t ** 1.3, 0.3 * t ** 3.2], SPARK: Ramp = (t) => [0.62 * t ** 1.8, 0.86 * t, t ** 0.75], EMERALD: Ramp = (t) => [0.4 * t ** 2, t, 0.72 * t];

function paintAll(w: number, h: number, paint: Paint, glow?: Ramp) {
  const n = w * h, height = new Float32Array(n), maps = Array.from({ length: glow ? 4 : 3 }, () => new Uint8ClampedArray(n * 4).fill(255)),
    [color, normal, finish, light] = maps as [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray?], heat = Array.from({ length: glow ? 256 : 0 }, (_, i) => glow!(i / 255)),
    t: Texel = { r: 0, g: 0, b: 0, a: 1, h: 0, rough: 1, metal: 0, glow: 0 };
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    t.a = 1; t.h = t.glow = t.metal = 0;
    paint(x, y, t);
    color[i] = t.r * 255; color[i + 1] = t.g * 255; color[i + 2] = t.b * 255; color[i + 3] = t.a * 255;
    finish[i + 1] = t.rough * 255; finish[i + 2] = t.metal * 255;
    height[i / 4] = t.h;
    if (light) { const rgb = heat[Math.round(clamp(t.glow) * 255)]!; light[i] = rgb[0] * 255; light[i + 1] = rgb[1] * 255; light[i + 2] = rgb[2] * 255; }
  }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const dx = height[y * w + Math.min(w - 1, x + 1)]! - height[y * w + Math.max(0, x - 1)]!,
      dy = height[Math.min(h - 1, y + 1) * w + x]! - height[Math.max(0, y - 1) * w + x]!, k = 127.5 / Math.sqrt(dx * dx + dy * dy + 4);
    normal[i] = 127.5 - dx * k; normal[i + 1] = 127.5 - dy * k; normal[i + 2] = 127.5 + 2 * k;
  }
  return maps;
}

/** `make` returns the painter, so its own preparation waits as well */
function surface(w: number, h: number, make: () => Paint, glow?: Ramp, extra: MeshStandardMaterialParameters = {}) {
  let maps: Uint8ClampedArray[] | undefined;
  const texture = (i: number) => {
    const t = new DataTexture(null, w, h);
    // the renderer asks for the picture when it uploads it: a shield nobody carries is never painted
    Object.defineProperty(t.source, "data", { get: () => ({ data: (maps ??= paintAll(w, h, make(), glow))[i], width: w, height: h }) });
    t.colorSpace = i === 0 || i === 3 ? SRGBColorSpace : NoColorSpace;
    t.wrapS = t.wrapT = MirroredRepeatWrapping;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  const finish = texture(2);
  return new MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 1, map: texture(0), normalMap: texture(1), roughnessMap: finish, metalnessMap: finish,
    ...(glow ? { emissive: "#ffffff", emissiveMap: texture(3) } : {}), ...extra,
  });
}

let field: Float32Array | undefined;
/** the shared baked noise, read between its texels; 0..1, features of about 40 units down to 3 */
function noiseReader() {
  const { data, width: n } = noiseTexture().image as { data: Uint8Array; width: number }, m = n - 1;
  field ??= Float32Array.from({ length: n * n }, (_, i) => data[i * 4]! / 255);
  const f = field;
  return (x: number, y: number) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, a = (y0 & m) * n, b = ((y0 + 1) & m) * n, l = x0 & m, r = (x0 + 1) & m,
      top = f[a + l]! + (f[a + r]! - f[a + l]!) * fx, low = f[b + l]! + (f[b + r]! - f[b + l]!) * fx;
    return top + (low - top) * (y - y0);
  };
}

/** draws white on black and returns how much ink each texel got */
function ink(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.strokeStyle = g.fillStyle = g.shadowColor = "#fff";
  g.lineCap = g.lineJoin = "round";
  draw(g);
  const { data } = g.getImageData(0, 0, w, h);
  return (x: number, y: number) => data[(y * w + x) * 4 + 3]! / 255;
}

// angular letters cut with a chisel, on a 4 by 6 grid
const RUNES = ["0006 0644 0341", "0006 0533 3301", "0006 0642 4233 0333", "0600 0046", "0006 4046 0244", "1513 3533 2026", "0006 0624 2446 4640", "2026 0424 0444", "0044 4400 0246", "0600 0643 4300"];
function rune(g: CanvasRenderingContext2D, k: number, x: number, y: number, sx: number, sy: number) {
  for (const stroke of RUNES[k % RUNES.length]!.split(" ")) {
    g.beginPath();
    for (let i = 0; i < stroke.length; i += 2) g.lineTo(x + (Number(stroke[i]) - 2) * sx, y + (Number(stroke[i + 1]) - 3) * sy);
    g.stroke();
  }
}
/** a jagged line that forks: a crack in hot steel, or lightning */
function fork(g: CanvasRenderingContext2D, x: number, y: number, angle: number, length: number, width: number, seed: number, jag = 0.9) {
  const step = 7, r = (k: number) => hash(seed * 7.7 + k * 3.1);
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  const forks: [number, number, number, number][] = [];
  for (let i = 0; i * step < length; i++) {
    const a = angle + (r(i) - 0.5) * 2 * jag;
    x += Math.cos(a) * step; y += Math.sin(a) * step;
    g.lineTo(x, y);
    if (r(i + 40) > 0.62 && width > 0.8) forks.push([x, y, angle + (r(i + 80) > 0.5 ? 1 : -1) * (0.5 + 0.5 * r(i + 90)), (length - i * step) * 0.5]);
  }
  g.stroke();
  forks.forEach(([fx, fy, a, l], i) => fork(g, fx, fy, a, l, width * 0.6, seed + i + 13, jag));
}

/** timber in millimetres, x across the grain and y along it: [light 0..1, height] */
const timber = (noise: ReturnType<typeof noiseReader>) => (x: number, y: number, seed: number): [number, number] => {
  const flow = noise(x * 0.55 + seed * 37, y * 0.06 + seed * 91), rings = (x * 0.055 + flow * 7.5) % 1,
    late = rings * rings * rings, fibre = noise(x * 5 + seed * 11, y * 0.16 + seed * 5), pore = Math.max(0, noise(x * 9 + seed * 53, y * 0.45) - 0.6) * 2.4;
  return [clamp(0.98 - late * 0.5 - (0.55 - fibre) * 0.75 - pore), -late * 0.5 + fibre * 0.9 - pore * 1.8];
};
const wood = (t: Texel, light: number, tone: number) => {
  t.r = mix(0.2, 0.68, light) * tone; t.g = mix(0.115, 0.485, light) * tone; t.b = mix(0.06, 0.3, light) * tone;
  t.rough = 0.88 - light * 0.2;
};
const metal = (t: Texel, r: number, g: number, b: number, rough: number) => { t.r = r; t.g = g; t.b = b; t.rough = rough; t.metal = 0.88; };

// ---- blades: one tile is 0.2 m of blade, x along it and y from edge to edge ----
const W = 512, H = 64, FULLER = 0.3;
/** how far from the middle (0) to the edge (1) */
const across = (y: number) => Math.abs((y + 0.5) / H - 0.5) * 2;
/** the edge is lost where it once met another blade: `size` texels deep */
function notches(count: number, size: number) {
  const at = Array.from({ length: count }, (_, i) => [hash(i * 5.1 + size) * W, hash(i * 9.7) > 0.5 ? 1 : 0, 0.4 + 0.6 * hash(i * 3.3)] as const);
  return (x: number, y: number) => {
    let deep = 0;
    for (const [nx, side, s] of at) if (side === (y > H / 2 ? 1 : 0)) deep = Math.max(deep, s * size - Math.abs(x - nx) * 0.7);
    return deep - Math.min(y, H - 1 - y);
  };
}

/** polished steel; `forged` 1 leaves the hammer scale on everything but the ground edges */
function steel(noise: ReturnType<typeof noiseReader>, forged: number) {
  return (x: number, y: number, t: Texel) => {
    const d = across(y), polish = noise(x * 0.05, y * 6.1) - 0.5, hair = noise(x * 0.18 + 90, y * 11) - 0.5, stain = noise(x * 0.42 + 40, y * 0.8),
      ground = ramp(0.62, 0.7, d), scale = forged * (1 - ground), pit = scale * Math.max(0, noise(x * 1.6, y * 2.4 + 70) - 0.52) * 3,
      light = mix(0.76 + polish * 0.3 + hair * 0.16 - Math.max(0, stain - 0.55) * 0.55, 0.25 + (stain - 0.5) * 0.28 - pit * 0.14, scale) + ground * 0.08;
    metal(t, light, light * mix(1.005, 0.97, scale), light * mix(1.025, 0.95, scale), mix(0.3 + stain * 0.16 + polish * 0.22, 0.5 + stain * 0.2 + pit * 0.2, scale) - ground * 0.07);
    t.h = polish * 0.35 + hair * 0.45 - pit * 1.6;
  };
}
/** knapped or grown faces: each cell of a slanted scatter of points is one flat facet */
function facets(count: number, stretch: number, seed: number) {
  const cells = Array.from({ length: count }, (_, i) => ({ x: hash(i * 3.7 + seed) * W, y: hash(i * 8.9 + seed) * H, dx: hash(i * 5.3 + seed) - 0.5, dy: hash(i * 2.1 + seed) - 0.5, tone: hash(i * 6.1 + seed) }));
  return (x: number, y: number) => {
    let near = 1e9, next = 1e9, cell = cells[0]!;
    for (const c of cells) {
      const dx = (x - c.x) / stretch + (y - c.y) * 0.35, dy = y - c.y, l = dx * dx + dy * dy;
      if (l < near) { next = near; near = l; cell = c; } else if (l < next) next = l;
    }
    return { cell, rim: Math.sqrt(next) - Math.sqrt(near) };
  };
}

export const ironBlade = () => surface(W, H, () => {
  const base = steel(noiseReader(), 0), nick = notches(5, 2.6);
  return (x, y, t) => { base(x, y, t); if (nick(x, y) > 0) t.a = 0; };
}, undefined, { alphaTest: 0.5 });

export const fireBlade = () => surface(W, H, () => {
  const noise = noiseReader(), base = steel(noise, 1), cut = ink(W, H, (g) => {
    g.shadowBlur = 5;
    g.lineWidth = 2.6;
    for (let i = 0; i < 9; i++) rune(g, i * 3 + 1, 30 + i * 56.5, H / 2, 3.4, 3.1);
    for (let i = 0; i < 7; i++) fork(g, 58 + i * 66, H / 2 + (i % 2 ? 6 : -6), (i % 2 ? 1 : -1) * (0.5 + 0.7 * hash(i + 30)), 26, 1.6, i * 3, 0.7);
  });
  return (x, y, t) => {
    base(x, y, t);
    const d = across(y), c = cut(x, y), heat = 1 - ramp(0.25, 0.95, d + (noise(x, y * 2) - 0.5) * 0.7);
    // steel that has been hot: straw, then purple, away from the runes
    t.r += heat * 0.13; t.g += heat * 0.035; t.b -= heat * 0.03;
    t.h -= c * 2.5;
    t.glow = Math.max(c, d < FULLER ? 0.26 * noise(x * 1.3, y * 3) : 0);
  };
}, EMBER, { emissiveIntensity: 1.7 });

export const lightningBlade = () => surface(W, H, () => {
  const noise = noiseReader(), base = steel(noise, 0.75), cut = ink(W, H, (g) => {
    g.shadowBlur = 5;
    // one arc from end to end, held to the middle, with a few branches
    g.lineWidth = 2.4;
    g.beginPath();
    for (let i = 0; i <= 40; i++) g.lineTo(i * W / 40, H / 2 + (hash(i * 4.3) - 0.5) * 17);
    g.stroke();
    for (let i = 0; i < 6; i++) fork(g, 40 + i * 84, H / 2, (i % 2 ? 1 : -1) * 0.7, 34, 1.3, i * 5 + 2, 0.6);
  });
  return (x, y, t) => {
    base(x, y, t);
    const d = across(y), c = cut(x, y), blued = ramp(0.75, 0.3, d + (noise(x * 0.7, y * 2) - 0.5) * 0.5);
    t.r = mix(t.r, 0.2 + 0.1 * d, blued * 0.6); t.g = mix(t.g, 0.3, blued * 0.6); t.b = mix(t.b, 0.62, blued * 0.6);
    t.h -= c * 2.2;
    t.glow = c;
  };
}, SPARK, { emissiveIntensity: 1.5 });

export const gemBlade = () => surface(W, H, () => {
  const noise = noiseReader(), face = facets(26, 2.6, 3), inner = facets(34, 1.7, 9);
  return (x, y, t) => {
    const d = across(y), { cell, rim } = face(x, y), deep = inner(x, y), seam = 1 - ramp(0, 2.2, rim), flaw = 1 - ramp(0, 1.1, deep.rim), cloud = noise(x * 0.9, y * 1.7),
      light = 0.1 + cell.tone * 0.34 + deep.cell.tone * 0.2 + ramp(0.7, 1, d) * 0.3 + seam * 0.25;
    t.r = light * 0.2 + flaw * 0.1; t.g = light * 0.95; t.b = light * 0.72;
    t.rough = 0.05 + cloud * 0.12;
    t.h = (cell.dx * (x - cell.x) * 0.5 + cell.dy * (y - cell.y) * 1.3) + seam * 0.8;
    // light gathers in the core and along the flaws
    t.glow = (1 - d) * (0.08 + 0.7 * deep.cell.tone * cell.tone) + seam * 0.22 + flaw * 0.4 * cloud;
  };
}, EMERALD, { emissiveIntensity: 0.75 });

export const stoneBlade = () => surface(W, H, () => {
  const noise = noiseReader(), flake = facets(46, 1.5, 21), nick = notches(13, 6);
  return (x, y, t) => {
    const d = across(y), { cell, rim } = flake(x, y), grit = noise(x * 2.3, y * 2.3), band = noise(x * 0.5 + 20, y * 1.1), ridge = 1 - ramp(0, 1.8, rim),
      light = 0.3 + cell.tone * 0.24 + (grit - 0.5) * 0.22 + (band - 0.5) * 0.2 + ridge * 0.2 + ramp(0.72, 1, d) * 0.12;
    t.r = light * 0.98; t.g = light * 0.985; t.b = light * 0.93;
    t.rough = 0.68 + grit * 0.25;
    t.h = cell.dx * (x - cell.x) * 0.7 + cell.dy * (y - cell.y) * 1.2 + ridge * 0.8 + grit * 1.6;
    if (nick(x, y) > 0) t.a = 0;
  };
}, undefined, { alphaTest: 0.5 });

export const woodBlade = () => surface(W, H, () => {
  const noise = noiseReader(), grain = timber(noise), nick = notches(6, 3.4);
  return (x, y, t) => {
    const [light, height] = grain(y * 0.55 + 14, x * 0.4, 3), d = across(y), dent = Math.max(0, noise(x * 1.1 + 30, y * 1.4) - 0.6) * 4, bare = ramp(0.8, 1, d + (noise(x * 2, 9) - 0.5) * 0.5);
    wood(t, clamp(light + bare * 0.25), 1 - dent * 0.35);
    t.h = height * 1.3 - dent * 2;
    if (nick(x, y) > 0) t.a = 0;
  };
}, undefined, { alphaTest: 0.5 });

// ---- shield faces: 0.38 by 0.52 m, x across and y up from the point ----
const F = 256;
const forgedFace = (noise: ReturnType<typeof noiseReader>, light: number) => (x: number, y: number, t: Texel) => {
  const dent = noise(x * 1.7, y * 1.7), grime = noise(x * 0.6 + 60, y * 0.6), scratch = noise((x + y) * 0.2, (x - y) * 17) > 0.76 ? 1 : 0,
    k = light * (0.78 + dent * 0.25 + grime * 0.2) + scratch * 0.07;
  metal(t, k, k * 0.985, k * 0.97, 0.38 + grime * 0.22 - scratch * 0.1);
  t.h = dent * 5;
};
export const ironFace = () => surface(F, F, () => {
  const noise = noiseReader(), base = forgedFace(noise, 0.74);
  return (x, y, t) => {
    base(x, y, t);
    const rust = Math.max(0, noise(x * 1.2 + 120, y * 1.2) - 0.6) * 2.2;
    t.r = mix(t.r, 0.4, rust); t.g = mix(t.g, 0.23, rust); t.b = mix(t.b, 0.13, rust); t.rough += rust * 0.4; t.metal -= rust * 0.7;
  };
});
const elementFace = (light: number, glow: Ramp, intensity: number, draw: (g: CanvasRenderingContext2D) => void, tint: [number, number, number]) => surface(F, F, () => {
  const noise = noiseReader(), base = forgedFace(noise, light), cut = ink(F, F, draw);
  return (x, y, t) => {
    base(x, y, t);
    const c = cut(x, y), near = ramp(150, 20, Math.hypot(x - F / 2, (y - F * 0.56) * 0.9) + (noise(x, y) - 0.5) * 60);
    t.r += tint[0] * near; t.g += tint[1] * near; t.b += tint[2] * near;
    t.h -= c * 3;
    // the cut lines burn; the field between them smoulders like coals
    t.glow = c * mix(1.5 * noise(x * 2.6 + 9, y * 2.6) ** 2, 1, ramp(0.5, 0.85, c));
  };
}, glow, { emissiveIntensity: intensity });
/** a badge let into the plate: a bright chiselled outline round a duller field */
function badge(g: CanvasRenderingContext2D, x: number, y: number, size: number, curves: readonly (readonly number[])[]) {
  g.beginPath();
  for (const c of curves) {
    const at = c.map((v, i) => (i % 2 ? y : x) + v * size) as [number, number, number, number];
    if (c.length === 2) g.lineTo(at[0], at[1]); else g.quadraticCurveTo(...at);
  }
  g.closePath();
  g.globalAlpha = 0.42;
  g.fill();
  g.globalAlpha = 1;
  g.lineWidth = 2.2;
  g.stroke();
}
const FLAME = [[0, -52], [-46, -44, -42, -4], [-40, 20, -28, 44], [-24, 22, -12, 12], [-14, 52, 10, 84], [8, 48, 20, 22], [28, 32, 26, 52], [48, 14, 42, -10], [38, -46, 0, -52]];
export const fireFace = () => elementFace(0.3, EMBER, 1.35, (g) => {
  g.shadowBlur = 4;
  badge(g, F / 2, F * 0.52, 1, FLAME);
  badge(g, F / 2 + 1, F * 0.45, 0.45, FLAME);
  for (let i = 0; i < 10; i++) fork(g, F / 2 + Math.cos(i * 0.63) * 72, F * 0.55 + Math.sin(i * 0.63) * 78, i * 0.63, 52, 1.7, i * 4 + 1, 0.7);
}, [0.2, 0.05, -0.02]);
export const lightningFace = () => elementFace(0.42, SPARK, 1.15, (g) => {
  g.shadowBlur = 4;
  badge(g, F / 2, F * 0.54, 1, [[18, 98], [-30, 6], [-3, 6], [-20, -86], [34, 22], [6, 22]]);
  for (let i = 0; i < 8; i++) fork(g, F / 2 + Math.cos(i * 0.79) * 48, F * 0.55 + Math.sin(i * 0.79) * 54, i * 0.79, 70, 1.6, i * 6 + 2, 0.8);
}, [-0.06, 0.03, 0.2]);

const tiled = (m: MeshStandardMaterial, perMetre: number) => {
  for (const t of [m.map, m.normalMap, m.roughnessMap]) t!.repeat.setScalar(perMetre);
  return m;
};
/** upright boards, 68 mm each; uv in metres, a tile is 0.34 m */
export const planks = () => tiled(surface(512, 256, () => {
  const noise = noiseReader(), grain = timber(noise), MM = 340 / 512, BOARD = 68, tone = Array.from({ length: 6 }, (_, i) => 0.8 + 0.3 * hash(i * 3.1 + 2));
  // grain runs along y, where half the texels are enough
  return (x, row, t) => {
    const y = row * 2, mm = x * MM, board = Math.floor(mm / BOARD), at = mm - board * BOARD, off = Math.min(at, BOARD - at) + (noise(board * 40, y * 0.5) - 0.5) * 1.2,
      [light, height] = grain(at + board * 90, y * MM, board + 2), gap = 1 - ramp(0.5, 1.9, off), dirt = 1 - ramp(0, 13, off), dent = Math.max(0, noise(x * 0.9 + 70, y * 0.9) - 0.63) * 5,
      scratch = noise((x * 0.8 + y) * 0.03 + board * 9, (x - y * 0.8) * 9) > 0.76 ? 0.14 : 0;
    wood(t, clamp(light + scratch), tone[board]! * (1 - dirt * 0.26) * (1 - gap * 0.86) * (1 - dent * 0.3));
    t.rough += dent * 0.05;
    t.h = height * 1.2 + ramp(0, 4, off) * 3 - gap * 3 - dent * 2.4;
  };
}), 1 / 0.34);
/** plain timber for battens and hafts; uv in metres, y along the grain, a tile is 0.128 m */
export const timberTile = () => {
  const m = surface(256, 256, () => {
    const grain = timber(noiseReader());
    return (x, y, t) => { const [light, height] = grain(x / 2, y / 2, 7); wood(t, light, 0.8); t.h = height * 1.2; };
  });
  return tiled(m, 1 / 0.128);
};
/** black iron straight from the anvil, worn bright where hands and blows reach it; a tile is 0.1 m */
export const forgedTile = () => {
  const m = surface(256, 256, () => {
    const noise = noiseReader();
    return (x, y, t) => {
      const dent = noise(x * 0.9, y * 0.9), fine = noise(x * 3.1 + 50, y * 3.1), worn = ramp(0.55, 0.78, noise(x * 0.7 + 90, y * 0.7) + (dent - 0.5) * 0.4), k = 0.38 + (dent - 0.5) * 0.18 + (fine - 0.5) * 0.12 + worn * 0.13;
      metal(t, k, k * 0.98, k * 0.955, 0.56 - worn * 0.2 + (fine - 0.5) * 0.2);
      t.h = dent * 5 + fine * 1.2;
    };
  });
  return tiled(m, 10);
};
