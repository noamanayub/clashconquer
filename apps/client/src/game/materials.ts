import { HUB_ROADS, HUB_CROSSROADS } from "@clash/shared";
import {
  CanvasTexture,
  DoubleSide,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";

// Procedural, tileable PBR-ish textures (no downloads). Each is painted once on a canvas.
// worldMaterial() maps them in world space with triplanar blending and adds shader bump
// lighting from the texture's own brightness, so mortar, grain and cracks catch the sun.
const S = 512;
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
  t.anisotropy = 8;
  return t;
}
// multiply a pixel by a brightness factor (+ optional tint)
const mul = (k: number, r: number, g: number, b: number): [number, number, number] => [r * k, g * k, b * k];
// grain: fine fbm brightness variation
const grain = (x: number, y: number, amt: number, per = 64, seed = 1) =>
  1 - amt / 2 + amt * fbm((x / S) * per, (y / S) * per, per, 3, seed);

export type TexName = "grass" | "brick" | "stone" | "log" | "plaster" | "timber" | "wood" | "tiles" | "rock" | "bark" | "dirt" | "oak" | "canvas" | "pavers";

const GEN: Record<TexName, () => CanvasTexture> = {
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
        const bm = 28;
        g.fillRect(0, 0, S, bm);
        g.fillRect(0, S - bm, S, bm);
        g.fillRect(0, 0, bm, S);
        g.fillRect(S - bm, 0, bm, S);
        g.strokeStyle = "#4a3020";
        g.lineWidth = 22;
        g.beginPath();
        g.moveTo(20, S - 20); g.lineTo(S - 20, 20);
        g.moveTo(20, 20); g.lineTo(S / 2, S / 2);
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
const texCache = new Map<TexName, CanvasTexture>();
export function getTexture(name: TexName) {
  let t = texCache.get(name);
  if (!t) texCache.set(name, (t = GEN[name]()));
  return t;
}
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
export function worldMaterial(name: TexName, scale: number, color = "#ffffff", bump = 0.3, roughness = 0.95) {
  const m = new MeshStandardMaterial({ map: getTexture(name), color, roughness });
  m.onBeforeCompile = (s) => {
    s.uniforms.uScale = { value: scale };
    s.uniforms.uBump = { value: bump };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);",
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform float uScale;\nuniform float uBump;")
      .replace(
        "#include <map_fragment>",
        `vec3 tw = pow(abs(vWN), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
        vec4 tc = texture2D(map, vWP.zy / uScale) * tw.x + texture2D(map, vWP.xz / uScale) * tw.y + texture2D(map, vWP.xy / uScale) * tw.z;
        diffuseColor *= tc;
        float tH = dot(tc.rgb, vec3(0.3333));`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\n" + BUMP,
      );
  };
  return m;
}
/** terrain: grass with lush/dry colour drift, worn-earth patches and a soft-edged dirt road, all blended in world space */
export function groundMaterial(fire: [number, number]) {
  const m = new MeshStandardMaterial({ map: getTexture("grass"), roughness: 1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.tDirt = { value: getTexture("dirt") };
    s.uniforms.uFire = { value: fire };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWP; uniform sampler2D tDirt; uniform vec2 uFire;
        float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(gh(i), gh(i+vec2(1,0)), f.x), mix(gh(i+vec2(0,1)), gh(i+vec2(1,1)), f.x), f.y); }
        float gfbm(vec2 p){ return 0.5*gn(p) + 0.3*gn(p*2.1+3.7) + 0.2*gn(p*4.3+9.1); }`,
      )
      .replace(
        "#include <map_fragment>",
        `vec2 gp = vWP.xz;
        vec3 grass = texture2D(map, gp / 3.1).rgb * 0.6 + texture2D(map, gp / 12.7).rgb * 0.4;
        grass *= mix(vec3(0.86, 0.94, 0.76), vec3(1.05, 1.03, 0.88), gfbm(gp * 0.05));
        vec3 dirt = texture2D(tDirt, gp / 2.6).rgb * vec3(0.6, 0.53, 0.46);
        float edge = (gfbm(gp * 0.4 + 17.0) - 0.5) * 1.8;
        float roadDistance = 1000.0;
        ${HUB_ROADS.map((x) => `roadDistance = min(roadDistance, abs(gp.x - ${x.toFixed(1)}));`).join("\n")}
        ${HUB_CROSSROADS.map((z) => `roadDistance = min(roadDistance, abs(gp.y - ${z.toFixed(1)}));`).join("\n")}
        float road = 1.0 - smoothstep(2.2, 3.8, roadDistance + edge);
        float camp = 1.0 - smoothstep(1.8, 3.6, length(gp - uFire) + edge);
        float bare = smoothstep(0.66, 0.76, gfbm(gp * 0.09 + 40.0)) * 0.75;
        vec3 gc = mix(grass, dirt, clamp(max(max(road, camp), bare), 0.0, 1.0));
        diffuseColor.rgb *= gc;
        float tH = dot(gc, vec3(0.3333));`,
      )
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + BUMP.replace("uBump", "0.18"));
  };
  return m;
}
// leaf-card foliage: each quad shows a cluster of leaves cut out by alpha
function leafCardTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 150; i++) {
    const a = hash(i * 3 + 1) * 6.28, d = Math.sqrt(hash(i * 5 + 2)) * 104, l = 11 + hash(i * 7) * 9,
      v = 120 + Math.floor(hash(i * 13 + 4) * 135);
    g.save();
    g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
    g.rotate(hash(i * 11 + 3) * 6.28);
    g.fillStyle = `rgb(${v},${v},${Math.floor(v * 0.9)})`;
    g.beginPath();
    g.ellipse(0, 0, l, l * 0.42, 0, 0, 7);
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.3)"; // midrib
    g.beginPath();
    g.moveTo(-l, 0);
    g.lineTo(l, 0);
    g.stroke();
    g.restore();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
let leafTex: CanvasTexture | null = null;
const leafCache = new Map<string, MeshStandardMaterial>();
/** foliage material for leaf cards, tinted by `color`; vertex colours darken the inside of the crown */
export function leafMaterial(color: string) {
  let m = leafCache.get(color);
  if (!m) {
    m = new MeshStandardMaterial({ map: (leafTex ??= leafCardTexture()), color, alphaTest: 0.5, side: DoubleSide, vertexColors: true, roughness: 0.8 });
    leafCache.set(color, m);
  }
  return m;
}
const cache = new Map<string, MeshStandardMaterial>();
/** shared, cached material (same args -> same instance) */
export function shared(name: TexName, scale: number, color = "#ffffff", bump = 0.3) {
  const k = `${name}|${scale}|${color}|${bump}`;
  let m = cache.get(k);
  if (!m) cache.set(k, (m = worldMaterial(name, scale, color, bump)));
  return m;
}
