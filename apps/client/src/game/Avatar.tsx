import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  Bone,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  PlaneGeometry,
  RepeatWrapping,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CAPE_COLORS, HAIR_COLORS, SKIN_COLORS, ITEM_DEFINITIONS, DRINK_TIME_MS, isPotion, isShield, ELEMENT_COLORS, type Appearance, type PublicEquippedItems } from "@clash/shared";
import { ATTACK_TIME, REACH_TIME, combat, reach } from "./doors";
import { seated } from "./seats";
import { gaitLeg, gaitPhaseDistance } from "./gait";

export type AnimationName =
  | "Idle"
  | "Walk"
  | "Run"
  | "Jump"
  | "Dodge"
  | "Punch"
  | "Kick"
  | "Block"
  | "Hit"
  | "KO"
  | "Victory";

// =============================================================================================
// Procedural hero with natural human proportions. The body (torso, neck, arms, legs) is ONE smooth
// skinned surface per material, so elbows, knees, shoulders and hips bend without gaps or seams.
// Head with a painted face, short layered hair, fitted armour, sword and a flame-edged cape.
// Everything (textures, models, rig, cloth simulation, animation) is generated in code.
// =============================================================================================
const hash = (n: number) => {
  const s = Math.sin(n * 12.9898 + 4.321) * 43758.5453;
  return s - Math.floor(s);
};
const wrap = (v: number, p: number) => ((v % p) + p) % p;
function tnoise(x: number, y: number, per: number, seed = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0,
    sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy),
    h = (a: number, b: number) => hash(wrap(a, per) * 57 + wrap(b, per) * 131 + seed * 17);
  return (h(x0, y0) * (1 - sx) + h(x0 + 1, y0) * sx) * (1 - sy) + (h(x0, y0 + 1) * (1 - sx) + h(x0 + 1, y0 + 1) * sx) * sy;
}
const fbm = (x: number, y: number, per: number, seed = 0) =>
  0.55 * tnoise(x, y, per, seed) + 0.3 * tnoise(x * 2, y * 2, per * 2, seed + 1) + 0.15 * tnoise(x * 4, y * 4, per * 4, seed + 2);

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
/** grayscale detail texture painted per pixel; the material colour supplies the hue */
function grayTexture(w: number, h: number, fn: (x: number, y: number) => number) {
  return canvasTexture(w, h, (g) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = Math.max(0, Math.min(255, fn(x, y) * 255)),
          i = (y * w + x) * 4;
        img.data.set([v, v, v, 255], i);
      }
    g.putImageData(img, 0, 0);
  });
}
const TEX = {
  skin: () => grayTexture(64, 64, (x, y) => 0.95 + 0.05 * fbm(x / 8, y / 8, 8, 3)),
  // strands run along v; a soft highlight band gives the glossy anime-hair sheen
  hair: () =>
    grayTexture(128, 256, (x, y) => {
      const v = y / 256,
        strand = 0.5 + 0.5 * tnoise(x / 2.2, y / 40, 58, 5),
        band = Math.exp(-(((v - 0.38) / 0.13) ** 2));
      return 0.34 + 0.4 * strand + 0.32 * band * (0.5 + 0.5 * strand) - 0.16 * v * v;
    }),
  leather: () =>
    grayTexture(128, 128, (x, y) => {
      const stitch = y % 32 < 2 && x % 8 < 4 ? 0.45 : 1;
      return (0.6 + 0.4 * fbm(x / 6, y / 6, 21, 7)) * stitch;
    }),
  cloth: () => grayTexture(128, 128, (x, y) => 0.75 + 0.14 * (Math.sin(x * 1.6) * Math.sin(y * 1.6)) + 0.11 * fbm(x / 5, y / 5, 25, 9)),
  metal: () => grayTexture(128, 128, (x, y) => 0.62 + 0.3 * tnoise(x / 40, y / 2, 3, 11) + 0.08 * hash(x * 7 + y)),
};
const texCache = new Map<string, CanvasTexture>();
const tex = (k: keyof typeof TEX) => {
  let t = texCache.get(k);
  if (!t) texCache.set(k, (t = TEX[k]()));
  return t;
};
/** cape cloth with a ragged flame-lit hem (alpha-cut) */
function capeTexture(base: string, flame: string) {
  return canvasTexture(
    256,
    384,
    (g) => {
      const w = 256, h = 384, n = 7;
      const edge = (x: number) => {
        const u = (x / w) * n,
          f = u - Math.floor(u),
          tongue = (1 - Math.abs(f * 2 - 1)) * h * 0.17 * (0.55 + 0.45 * hash(Math.floor(u) + 3));
        return h * 0.8 + tongue;
      };
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(w, 0);
      for (let x = w; x >= 0; x -= 4) g.lineTo(x, edge(x));
      g.closePath();
      g.save();
      g.clip();
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 2) {
        g.fillStyle = `rgba(0,0,0,${0.06 + 0.12 * tnoise(x / 6, 1, 43, 4)})`; // vertical folds
        g.fillRect(x, 0, 2, h);
      }
      for (let i = 0; i < 2500; i++) {
        g.fillStyle = hash(i) > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.07)";
        g.fillRect(hash(i * 3) * w, hash(i * 5) * h, 2, 2);
      }
      const grad = g.createLinearGradient(0, h * 0.45, 0, h);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(0.55, flame + "cc");
      grad.addColorStop(1, "#ffe27a");
      g.fillStyle = grad;
      g.fillRect(0, h * 0.45, w, h * 0.6);
      g.fillStyle = "#c9a24a"; // gold top trim
      g.fillRect(0, 0, w, 9);
      g.restore();
    },
    false,
  );
}
const FLAME: Record<string, string> = { crimson: "#ff7a1c", forest: "#9be06a", azure: "#6fd8ff" };

// ---- painted face: skin shading, blush, big glossy eyes, lashes, brows, nose shadow, lips ----
const FW = 1536, FH = 768;
const IRIS: Record<string, string> = { sunlit: "#6a4526", umber: "#4a2f1c", porcelain: "#4f7fa8" };
function faceTexture(skin: string, hairHex: string, iris: string, closed: boolean) {
  return canvasTexture(
    FW,
    FH,
    (g) => {
      g.fillStyle = skin;
      g.fillRect(0, 0, FW, FH);
      const shade = g.createLinearGradient(0, 0, 0, FH);
      shade.addColorStop(0, "rgba(70,30,20,0.22)");
      shade.addColorStop(0.3, "rgba(0,0,0,0)");
      shade.addColorStop(0.72, "rgba(0,0,0,0)");
      shade.addColorStop(1, "rgba(90,40,30,0.3)");
      g.fillStyle = shade;
      g.fillRect(0, 0, FW, FH);
      for (let i = 0; i < 6000; i++) {
        g.fillStyle = hash(i) > 0.5 ? "rgba(255,255,255,0.03)" : "rgba(80,40,30,0.035)";
        g.fillRect(hash(i * 3) * FW, hash(i * 7) * FH, 2, 2);
      }
      const X = (deg: number) => (0.25 + deg / 360) * FW,
        Y = (ny: number) => (Math.acos(ny) / Math.PI) * FH;
      const radial = (x: number, y: number, rx: number, ry: number, c: string) => {
        g.save();
        g.translate(x, y);
        g.scale(1, ry / rx);
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
        gr.addColorStop(0, c);
        gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr;
        g.beginPath();
        g.arc(0, 0, rx, 0, 7);
        g.fill();
        g.restore();
      };
      for (const s of [-1, 1]) radial(X(s * 31), Y(-0.17), 105, 80, "rgba(214,110,104,0.12)"); // warmth in the cheeks
      for (const s of [-1, 1]) radial(X(s * 50), Y(-0.34), 90, 150, "rgba(96,56,44,0.16)"); // hollow under the cheekbone
      radial(X(0), Y(-0.62), 310, 150, "rgba(64,48,42,0.2)"); // beard shadow around the jaw and mouth
      radial(X(0), Y(0.58), 250, 100, "rgba(255,236,214,0.08)"); // forehead catches the light
      radial(X(0), Y(-0.08), 60, 70, "rgba(255,230,220,0.12)"); // nose highlight
      // ---- eyes + brows (mirrored; outer corner points away from the nose) ----
      for (const s of [-1, 1]) {
        g.save();
        g.translate(X(s * 20), Y(0.12));
        g.scale(s * 0.6, 0.36); // life-size eyes: the shapes below are drawn oversized, then squeezed
        radial(0, -34, 92, 56, "rgba(96,56,48,0.2)"); // shadow of the eye socket
        // brow: tapered stroke in the hair colour
        g.fillStyle = hairHex;
        g.globalAlpha = 0.92;
        g.beginPath();
        g.moveTo(-64, -70);
        g.quadraticCurveTo(0, -128, 80, -96);
        g.quadraticCurveTo(10, -92, -62, -44);
        g.closePath();
        g.fill();
        g.globalAlpha = 1;
        if (!closed) {
          g.save();
          g.beginPath();
          g.ellipse(0, 0, 56, 44, 0, 0, 7);
          g.clip();
          g.fillStyle = "#f7f2ee";
          g.fillRect(-60, -50, 120, 100);
          const lid = g.createLinearGradient(0, -44, 0, 10);
          lid.addColorStop(0, "rgba(60,20,20,0.5)");
          lid.addColorStop(1, "rgba(60,20,20,0)");
          g.fillStyle = lid;
          g.fillRect(-60, -50, 120, 70);
          const ir = g.createRadialGradient(-3, 2, 4, -3, 2, 36);
          ir.addColorStop(0, iris);
          ir.addColorStop(0.35, iris);
          ir.addColorStop(0.85, "#3a1c08");
          ir.addColorStop(1, "#150a04");
          g.fillStyle = ir;
          g.beginPath();
          g.ellipse(-3, 2, 33, 40, 0, 0, 7);
          g.fill();
          g.fillStyle = "#120806";
          g.beginPath();
          g.ellipse(-3, 3, 13, 19, 0, 0, 7);
          g.fill();
          g.fillStyle = "rgba(255,255,255,0.96)";
          g.beginPath();
          g.ellipse(-13, -13, 6, 7, 0, 0, 7);
          g.fill();
          g.beginPath();
          g.arc(10, 18, 2.5, 0, 7);
          g.fill();
          g.fillStyle = "rgba(255,255,255,0.28)";
          g.beginPath();
          g.ellipse(-3, 24, 20, 7, 0, 0, 7);
          g.fill();
          g.restore();
          g.strokeStyle = "#241410"; // upper lash line
          g.lineWidth = 6;
          g.lineCap = "round";
          g.beginPath();
          g.ellipse(0, 0, 57, 45, 0, Math.PI * 1.03, Math.PI * 1.98);
          g.stroke();
          g.lineWidth = 2;
          g.strokeStyle = "rgba(60,30,25,0.5)"; // lower lid
          g.beginPath();
          g.ellipse(0, 0, 54, 42, 0, Math.PI * 0.1, Math.PI * 0.9);
          g.stroke();
          g.strokeStyle = "rgba(120,60,60,0.45)"; // lid crease
          g.lineWidth = 3;
          g.beginPath();
          g.ellipse(0, -8, 52, 42, 0, Math.PI * 1.12, Math.PI * 1.9);
          g.stroke();
        } else {
          g.strokeStyle = "#1a0c08";
          g.lineWidth = 8;
          g.lineCap = "round";
          g.beginPath();
          g.moveTo(-54, -2);
          g.quadraticCurveTo(0, 22, 56, -4);
          g.stroke();
        }
        g.restore();
      }
      // ---- nose shading ----
      radial(X(0), Y(-0.13), 34, 26, "rgba(110,50,45,0.26)");
      for (const s of [-1, 1]) radial(X(s * 5.5), Y(-0.115), 12, 7, "rgba(60,25,25,0.3)");
      // ---- lips ----
      g.save();
      g.translate(X(0), Y(-0.47));
      g.scale(1.4, 0.85);
      g.fillStyle = "rgba(140,84,76,0.7)";
      g.beginPath();
      g.moveTo(-36, 3);
      g.quadraticCurveTo(-18, -16, 0, -9);
      g.quadraticCurveTo(18, -16, 36, 3);
      g.quadraticCurveTo(0, 7, -36, 3);
      g.fill();
      g.fillStyle = "rgba(160,100,90,0.7)";
      g.beginPath();
      g.moveTo(-34, 4);
      g.quadraticCurveTo(0, 34, 34, 4);
      g.quadraticCurveTo(0, 9, -34, 4);
      g.fill();
      g.fillStyle = "rgba(255,255,255,0.12)";
      g.beginPath();
      g.ellipse(0, 16, 13, 3.4, 0, 0, 7);
      g.fill();
      g.strokeStyle = "rgba(80,40,40,0.8)";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(-37, 3);
      g.quadraticCurveTo(0, 12, 37, 3);
      g.stroke();
      g.restore();
    },
    false,
  );
}

// ---- materials (cached per look) ----
type Mats = Record<
  | "skin"
  | "face"
  | "hair"
  | "leather"
  | "cloth"
  | "shirt"
  | "metal"
  | "gold"
  | "boot"
  | "red"
  | "cape"
  | "blade"
  | "flame"
  | "woodBlade"
  | "stoneBlade"
  | "gemBlade"
  | "tonic"
  | "flapLeather"
  | "flapCloth",
  MeshStandardMaterial
>;
const matCache = new Map<string, Mats>();
function getMats(a: Appearance): Mats {
  const key = `${a.cape}|${a.hair}|${a.skin}`;
  let m = matCache.get(key);
  if (m) return m;
  const std = (color: string, map: CanvasTexture | null, rough = 0.85, metal = 0, extra: object = {}) =>
    new MeshStandardMaterial({ color, ...(map ? { map } : {}), roughness: rough, metalness: metal, ...extra });
  // skin gets a faint self-glow in its own colour so shadows stay warm (cheap sub-surface look)
  const skinGlow = { emissive: SKIN_COLORS[a.skin], emissiveIntensity: 0.05 };
  m = {
    skin: std(SKIN_COLORS[a.skin], tex("skin"), 0.62, 0, skinGlow),
    face: std("#ffffff", faceTexture(SKIN_COLORS[a.skin], HAIR_COLORS[a.hair], IRIS[a.skin], false), 0.55, 0, skinGlow),
    hair: new MeshPhysicalMaterial({ color: HAIR_COLORS[a.hair], map: tex("hair"), roughness: 0.52, clearcoat: 0.18, clearcoatRoughness: 0.45, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new Color(HAIR_COLORS[a.hair]).lerp(new Color("#c8c0b4"), 0.3), side: DoubleSide }),
    leather: std("#7a4c2c", tex("leather"), 0.8),
    boot: new MeshPhysicalMaterial({ color: "#513a2b", map: tex("leather"), roughness: 0.58, clearcoat: 0.16, clearcoatRoughness: 0.65 }),
    cloth: std("#4a423f", tex("cloth"), 0.95), // trousers
    shirt: std("#3a2e2c", tex("cloth"), 0.95),
    metal: std("#c9ccd3", tex("metal"), 0.4, 0.85),
    gold: std("#d4aa4a", null, 0.35, 0.9),
    red: std("#b82a32", tex("cloth"), 0.9, 0, { side: DoubleSide }),
    cape: std("#ffffff", capeTexture(CAPE_COLORS[a.cape], FLAME[a.cape]), 0.9, 0, { side: DoubleSide, alphaTest: 0.5 }),
    blade: std("#f4f6fa", tex("metal"), 0.3, 0.9),
    flame: std("#ff8a2a", null, 0.4, 0, { emissive: "#ff6a10", emissiveIntensity: 1.6 }),
    woodBlade: std("#a67443", tex("leather"), 0.78, 0.05),
    stoneBlade: std("#8f968d", tex("metal"), 0.85, 0.1),
    gemBlade: std("#3be8b0", null, 0.2, 0.35, { emissive: "#00d4aa", emissiveIntensity: 0.9 }),
    tonic: std("#be343b", null, 0.18, 0.15),
    flapLeather: std("#7a4c2c", tex("leather"), 0.8, 0, { side: DoubleSide }),
    flapCloth: std("#4a423f", tex("cloth"), 0.95, 0, { side: DoubleSide }),
  };
  matCache.set(key, m);
  return m;
}

// ---- geometry helpers ----
const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3();
type V3 = [number, number, number];
function G(geo: BufferGeometry, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]) {
  _m.compose(_p.set(...p), _q.setFromEuler(_e.set(...r)), _s.set(...s));
  geo.applyMatrix4(_m);
  return geo.index ? geo.toNonIndexed() : geo;
}
const merged = (gs: BufferGeometry[]) => mergeGeometries(gs)!;
const PI = Math.PI;
/** one hair lock: a tapered, flattened ribbon swept along a curve, thickest at the root */
function lock(pts: V3[], w: number, th: number, center: Vector3) {
  const curve = new CatmullRomCurve3(pts.map((p) => new Vector3(...p))),
    N = 9,
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      c = curve.getPoint(t),
      T = curve.getTangent(t).normalize(),
      R = c.clone().sub(center).normalize(),
      S2 = new Vector3().crossVectors(T, R).normalize(),
      ww = w * Math.pow(1 - t, 0.6) * (0.7 + 0.3 * Math.min(1, t * 4)),
      tt = th * (1 - t * 0.7);
    [c.clone().addScaledVector(S2, ww), c.clone().addScaledVector(R, tt), c.clone().addScaledVector(S2, -ww), c.clone().addScaledVector(R, -tt * 0.4)].forEach((p, k) => {
      pos.push(p.x, p.y, p.z);
      uv.push(k / 4, t);
    });
  }
  for (let i = 0; i < N; i++)
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k, b = i * 4 + ((k + 1) % 4), c2 = (i + 1) * 4 + k, d = (i + 1) * 4 + ((k + 1) % 4);
      idx.push(a, c2, b, b, c2, d);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}
const HC: V3 = [0, 0.13, 0]; // head centre (head-local)
const surf = (az: number, pol: number, r = 0.128): V3 => [
  HC[0] + Math.sin(pol) * Math.sin(az) * r,
  HC[1] + Math.cos(pol) * r,
  HC[2] + Math.sin(pol) * Math.cos(az) * r,
];
function hairLocks() {
  const c = new Vector3(...HC),
    out: BufferGeometry[] = [],
    add = (pts: V3[], w: number, th: number) => out.push(lock(pts, w, th, c));
  // crown: three rings of short, back-swept tufts that overlap into a layered cut
  const rings: [number, number, number, number][] = [
    [0.22, 9, 0.046, 0.046],
    [0.62, 14, 0.043, 0.043],
    [1.0, 18, 0.039, 0.039],
  ];
  rings.forEach(([pol, n, len, wid], ri) => {
    for (let k = 0; k < n; k++) {
      const az = ((k + hash(ri * 31 + k) * 0.5) / n) * PI * 2;
      if (Math.cos(az) > 0.55 && pol > 0.5) continue; // leave the hairline to the fringe
      const s = surf(az, pol, 0.124),
        radial = new Vector3(s[0] - HC[0], s[1] - HC[1], s[2] - HC[2]).normalize(),
        dir = radial.clone().multiplyScalar(0.85).add(new Vector3(0, 0.45, -0.4)).normalize(),
        L = len * (0.8 + hash(ri * 17 + k) * 0.5),
        g = new ConeGeometry(wid, L, 6, 5);
      g.translate(0, L / 2, 0);
      g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir));
      g.translate(s[0], s[1], s[2]);
      const p = g.getAttribute("position"),
        v = new Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const tt = Math.max(0, v.clone().sub(new Vector3(...s)).dot(dir)) / L;
        p.setXYZ(i, v.x + (hash(k + ri) - 0.5) * 0.02 * tt * tt, v.y - L * 0.22 * tt * tt, v.z - L * 0.28 * tt * tt);
      }
      g.computeVertexNormals();
      out.push(g.toNonIndexed());
    }
  });
  // temples and ears
  for (const sd of [-1, 1])
    for (let k = 0; k < 5; k++) {
      const s = surf(sd * (1.2 + k * 0.07), 1.0 + k * 0.05, 0.128);
      add([s, [s[0] * 1.05, s[1] - 0.025, s[2] + 0.008], [s[0] * 1.06, s[1] - 0.05, s[2] + 0.004], [s[0] * 1.03, s[1] - 0.07 - k * 0.006, s[2] - 0.008]], 0.022, 0.011);
    }
  return merged(out);
}
/** sculpted head: rounded skull, narrow jaw and chin, and a face modelled into the surface
 *  (brow ridge, eye sockets, nose, lips, chin) so it catches light like a real face */
function headGeometry() {
  const g = new SphereGeometry(1, 96, 64),
    p = g.getAttribute("position"),
    bump = (d: number, r: number) => Math.exp(-((d / r) ** 2));
  for (let i = 0; i < p.count; i++) {
    const nx = p.getX(i), ny = p.getY(i), nz = p.getZ(i),
      k = Math.max(0, -ny),
      taper = 1 - 0.34 * Math.pow(k, 1.9), // jaw stays broad, then turns in to the chin
      cheek = 1 + 0.05 * Math.max(0, 1 - Math.abs(ny + 0.15) * 3),
      zf = nz > 0 ? 0.94 : 1,
      front = sm(Math.max(0, Math.min(1, nz / 0.5))),
      ex = Math.abs(nx) - 0.34, // eyes sit 20 degrees either side of the nose
      // nose: low at the bridge, highest at the tip, undercut below it
      nose = bump(nx, 0.085 + 0.05 * sm(Math.max(0, Math.min(1, (0.1 - ny) / 0.25)))) * (0.3 + 0.7 * sm(Math.max(0, Math.min(1, (0.16 - ny) / 0.3)))) *
        sm(Math.max(0, Math.min(1, (0.3 - ny) / 0.1))) * sm(Math.max(0, Math.min(1, (ny + 0.21) / 0.05))),
      dz = front * (
        0.027 * nose +
        0.006 * bump(ny - 0.25, 0.07) * bump(nx, 0.6) - // brow ridge
        0.009 * bump(ex, 0.13) * bump(ny - 0.12, 0.09) + // eye sockets
        0.004 * bump(Math.abs(nx) - 0.5, 0.16) * bump(ny + 0.1, 0.12) + // cheekbones
        0.0055 * bump(nx, 0.24) * bump(ny + 0.47, 0.07) + // lips
        0.009 * bump(nx, 0.3) * bump(ny + 0.82, 0.14) // chin
      );
    p.setXYZ(i, nx * 0.112 * taper * cheek, HC[1] + ny * 0.135 * (ny < 0 ? 1.04 : 1), nz * 0.118 * (1 - 0.16 * k) * zf + dz);
  }
  g.computeVertexNormals();
  return g.toNonIndexed();
}

// ---- skinned body: smooth tubes lofted through elliptical rings ----
type Ring = [y: number, rx: number, rz: number, cz?: number];
/** Loft a tube through `rings` (heights in the rig's rest pose) and skin it: `bone0` owns the start,
 *  each `[bone, jointY, blend]` takes over at its joint with weights cross-fading over +-blend. */
function loft(rings: Ring[], x0: number, bone0: number, joints: [number, number, number][], grow = 0, seg = 18) {
  const pos: number[] = [], uv: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [],
    dir = Math.sign(rings[rings.length - 1][0] - rings[0][0]),
    n = seg + 1; // the seam column is doubled so the texture wraps cleanly
  rings.forEach(([y, rx, rz, cz = 0], i) => {
    const w = [1, 0, 0], b = [bone0, 0, 0];
    joints.forEach(([bone, jy, blend], j) => {
      const t = sm(Math.max(0, Math.min(1, (dir * (y - jy)) / (2 * blend) + 0.5)));
      b[j + 1] = bone;
      w[j + 1] = w[j] * t;
      w[j] *= 1 - t;
    });
    for (let k = 0; k < n; k++) {
      const a = (k / seg) * PI * 2 - PI / 2;
      pos.push(x0 + Math.cos(a) * (rx + grow), y, cz + Math.sin(a) * (rz + grow));
      uv.push((k / seg) * 4, y * 6);
      si.push(b[0], b[1], b[2], 0);
      sw.push(w[0], w[1], w[2], 0);
      if (i && k < seg) {
        const p = (i - 1) * n + k, q = i * n + k;
        if (dir > 0) idx.push(p, q, p + 1, p + 1, q, q + 1);
        else idx.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4));
  g.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nr = g.getAttribute("normal");
  for (let i = 0; i < rings.length; i++) {
    // weld the normals across the seam
    const a = i * n, b = a + seg,
      v = new Vector3(nr.getX(a) + nr.getX(b), nr.getY(a) + nr.getY(b), nr.getZ(a) + nr.getZ(b)).normalize();
    nr.setXYZ(a, v.x, v.y, v.z);
    nr.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}
// bone order of the skeleton (see buildRig): hips chest head | shoulder elbow hand (L, R) | thigh knee foot (L, R)
const SHOULDER_X = 0.215, HIP_X = 0.1;
const E = 0.001; // closed end of a tube
const TORSO: Ring[] = [[0.95, E, E], [0.965, 0.13, 0.085], [1.0, 0.148, 0.098], [1.06, 0.136, 0.092], [1.14, 0.143, 0.098], [1.24, 0.164, 0.108, 0.005], [1.33, 0.18, 0.116, 0.008], [1.4, 0.178, 0.106, 0.004], [1.445, 0.15, 0.086], [1.475, 0.09, 0.07], [1.49, E, E]],
  PELVIS: Ring[] = [[0.845, E, E], [0.86, 0.09, 0.08], [0.9, 0.15, 0.102], [0.95, 0.156, 0.104], [1.0, 0.149, 0.099], [1.02, E, E]],
  NECK: Ring[] = [[1.45, E, E], [1.465, 0.066, 0.066], [1.5, 0.058, 0.06], [1.56, 0.055, 0.058], [1.61, 0.054, 0.057], [1.63, E, E]],
  ARM: Ring[] = [[1.478, E, E], [1.466, 0.036, 0.042], [1.43, 0.057, 0.062], [1.37, 0.056, 0.06], [1.29, 0.049, 0.055, 0.004], [1.2, 0.043, 0.046], [1.13, 0.038, 0.041], [1.085, 0.041, 0.043], [1.02, 0.039, 0.04], [0.93, 0.03, 0.032], [0.875, 0.026, 0.028], [0.86, E, E]],
  LEG: Ring[] = [[0.98, E, E], [0.96, 0.066, 0.072], [0.9, 0.088, 0.094], [0.8, 0.086, 0.095, 0.004], [0.66, 0.075, 0.084, 0.006], [0.54, 0.061, 0.067, 0.002], [0.48, 0.055, 0.06, 0.004], [0.42, 0.051, 0.055], [0.34, 0.055, 0.064, -0.012], [0.22, 0.045, 0.05, -0.006], [0.12, 0.038, 0.042], [0.06, 0.036, 0.04], [0.045, E, E]];
type BodyMat = "skin" | "cloth" | "shirt" | "leather";
let BODY: Record<BodyMat, BufferGeometry> | null = null;
function body() {
  if (BODY) return BODY;
  const arm = (s: number, b: number) => loft(ARM, s * SHOULDER_X, b, [[b + 1, 1.13, 0.05], [b + 2, 0.87, 0.02]]),
    leg = (s: number, b: number) => loft(LEG, s * HIP_X, b, [[b + 1, 0.48, 0.07], [b + 2, 0.06, 0.03]]),
    waist: [number, number, number][] = [[1, 0.99, 0.07]];
  return (BODY = {
    skin: merged([arm(-1, 3), arm(1, 6), loft(NECK, 0, 1, [[2, 1.54, 0.04]])]),
    cloth: merged([leg(-1, 9), leg(1, 12), loft(PELVIS, 0, 0, waist)]),
    shirt: merged([
      loft(TORSO, 0, 0, waist),
      loft(ARM.slice(0, 6), -SHOULDER_X, 3, [], 0.009),
      loft(ARM.slice(0, 6), SHOULDER_X, 6, [], 0.009),
    ]),
    leather: loft(TORSO.slice(2, 10), 0, 0, waist, 0.012),
  });
}

// rigid parts (armour, head, hands, boots, sword), built once and shared by every avatar
type PartSet = Record<string, [keyof Mats, BufferGeometry][]>;
let PARTS: PartSet | null = null;
function parts(): PartSet {
  if (PARTS) return PARTS;
  const cap = new SphereGeometry(0.131, 26, 16, 0, PI * 2, 0, 1.6);
  PARTS = {
    // ---- belt ----
    hipsLeather: [
      ["leather", merged([G(new CylinderGeometry(0.158, 0.16, 0.055, 22), [0, 0.05, 0], [0, 0, 0], [1, 1, 0.69]), G(new BoxGeometry(0.055, 0.07, 0.035), [-0.14, -0.015, 0.06]), G(new BoxGeometry(0.055, 0.07, 0.035), [0.14, -0.015, 0.06])])],
      ["gold", merged([G(new BoxGeometry(0.05, 0.045, 0.018), [0, 0.05, 0.112])])],
    ],
    // ---- chest armour over the skinned torso (chest group origin = waist) ----
    chest: [
      ["leather", merged([G(new BoxGeometry(0.045, 0.46, 0.014), [0.035, 0.3, 0.128], [0, 0, 0.55])])],
      ["metal", merged([
        G(new CapsuleGeometry(0.022, 0.045, 3, 6), [-0.07, 0.17, 0.106]), G(new CapsuleGeometry(0.022, 0.045, 3, 6), [0.07, 0.17, 0.106]),
      ])],
      ["red", merged([G(new TorusGeometry(0.07, 0.022, 8, 18), [0, 0.505, 0.004], [PI / 2, 0, 0])])],
    ],
    // ---- equipped vanguard cuirass breastplate ----
    cuirass: [
      ["metal", merged([
        G(new CylinderGeometry(0.186, 0.16, 0.35, 18), [0, 0.27, 0.005], [0, 0, 0], [1.03, 1, 0.67]),
      ])],
      ["gold", merged([
        G(new BoxGeometry(0.28, 0.025, 0.02), [0, 0.41, 0.12]),
        G(new BoxGeometry(0.04, 0.26, 0.018), [0, 0.28, 0.126]),
      ])],
    ],
    // ---- head ----
    head: [["face", merged([headGeometry()])], ["skin", merged([
      G(new SphereGeometry(0.03, 8, 6), [-0.113, 0.125, -0.005], [0, 0, 0], [0.4, 1.1, 0.75]),
      G(new SphereGeometry(0.03, 8, 6), [0.113, 0.125, -0.005], [0, 0, 0], [0.4, 1.1, 0.75]),
    ])]],
    hairCap: [["hair", merged([G(cap, [0, 0.135, -0.006], [-0.78, 0, 0], [1, 1.02, 1.03])])]],
    hairLocks: [["hair", hairLocks()]],
    // ---- arm armour ----
    upperArm: [
      ["metal", merged([G(new SphereGeometry(0.068, 16, 8, 0, PI * 2, 0, PI / 2), [0, 0.022, 0], [0, 0, 0], [1.02, 0.7, 1.1])])],
      ["gold", merged([G(new TorusGeometry(0.068, 0.005, 6, 22), [0, 0.022, 0], [PI / 2, 0, 0], [1.02, 1.1, 1])])],
    ],
    foreArm: [
      ["leather", merged([G(new CylinderGeometry(0.046, 0.036, 0.15, 14), [0, -0.14, 0])])],
      ["gold", merged([G(new TorusGeometry(0.045, 0.006, 6, 16), [0, -0.065, 0], [PI / 2, 0, 0])])],
    ],
    hand: [
      ["leather", merged([G(new SphereGeometry(0.044, 10, 8), [0, -0.035, 0.002], [0, 0, 0], [1, 1.15, 0.6])])],
      ["skin", merged([
        ...[-0.027, -0.009, 0.009, 0.027].map((x, i) => G(new CapsuleGeometry(0.0095, 0.045 - Math.abs(i - 1.5) * 0.006, 3, 6), [x, -0.088, 0.008], [-0.25, 0, 0])),
        G(new CapsuleGeometry(0.0105, 0.034, 3, 6), [0.04, -0.05, 0.012], [0, 0, -0.5]),
      ])],
    ],
    // ---- leg armour and boots ----
    knee: [
      ["metal", merged([G(new SphereGeometry(0.052, 12, 8), [0, 0.0, 0.04], [0, 0, 0], [1, 1.15, 0.6])])],
      ["boot", merged([G(new CylinderGeometry(0.069, 0.05, 0.3, 14), [0, -0.265, -0.004], [0, 0, 0], [1, 1, 1.08])])],
      ["gold", merged([G(new TorusGeometry(0.069, 0.006, 6, 18), [0, -0.118, -0.004], [PI / 2, 0, 0], [1, 1.08, 1])])],
    ],
    foot: [
      ["boot", merged([
        G(new SphereGeometry(1, 16, 12), [0, -0.005, 0.05], [0, 0, 0], [0.063, 0.052, 0.13]),
        G(new SphereGeometry(1, 16, 10), [0, -0.018, 0.13], [0, 0, 0], [0.065, 0.035, 0.065]),
        G(new CylinderGeometry(0.052, 0.057, 0.11, 16), [0, 0.045, -0.018]),
        G(new BoxGeometry(0.105, 0.028, 0.075), [0, -0.049, -0.025]),
      ])],
      ["leather", merged([
        G(new CapsuleGeometry(0.061, 0.14, 4, 16), [0, -0.05, 0.055], [PI / 2, 0, 0], [1.08, 1, 0.2]),
      ])],
      ["gold", merged([G(new BoxGeometry(0.042, 0.025, 0.012), [0, 0.065, 0.038])])],
    ],
    // ---- swords (exact material per weapon type) ----
    woodenSword: [
      ["woodBlade", merged([G(new BoxGeometry(0.072, 0.7, 0.018), [0, 0.45, 0]), G(new ConeGeometry(0.036, 0.11, 4), [0, 0.86, 0], [0, PI / 4, 0], [1, 1, 0.5]), G(new BoxGeometry(0.2, 0.038, 0.044), [0, 0.09, 0])])],
      ["leather", merged([G(new CylinderGeometry(0.022, 0.022, 0.17, 8), [0, -0.02, 0])])],
    ],
    stoneSword: [
      ["stoneBlade", merged([G(new BoxGeometry(0.078, 0.71, 0.022), [0, 0.45, 0]), G(new ConeGeometry(0.039, 0.12, 4), [0, 0.87, 0], [0, PI / 4, 0], [1, 1, 0.55])])],
      ["woodBlade", merged([G(new BoxGeometry(0.21, 0.038, 0.046), [0, 0.09, 0])])],
      ["leather", merged([G(new CylinderGeometry(0.022, 0.022, 0.17, 8), [0, -0.02, 0])])],
    ],
    sword: [
      ["blade", merged([G(new BoxGeometry(0.07, 0.72, 0.016), [0, 0.46, 0]), G(new ConeGeometry(0.035, 0.12, 4), [0, 0.88, 0], [0, PI / 4, 0], [1, 1, 0.5])])],
      ["flame", merged([G(new BoxGeometry(0.01, 0.72, 0.022), [0.039, 0.46, 0]), G(new BoxGeometry(0.01, 0.64, 0.022), [-0.039, 0.42, 0])])],
      ["gold", merged([G(new BoxGeometry(0.21, 0.036, 0.045), [0, 0.09, 0]), G(new SphereGeometry(0.032, 8, 6), [0, -0.13, 0])])],
      ["leather", merged([G(new CylinderGeometry(0.021, 0.021, 0.17, 8), [0, -0.02, 0])])],
    ],
    gemSword: [
      ["gemBlade", merged([G(new BoxGeometry(0.074, 0.74, 0.018), [0, 0.47, 0]), G(new ConeGeometry(0.038, 0.14, 4), [0, 0.91, 0], [0, PI / 4, 0], [1, 1, 0.55])])],
      ["gold", merged([G(new BoxGeometry(0.22, 0.038, 0.046), [0, 0.09, 0]), G(new SphereGeometry(0.034, 8, 6), [0, -0.13, 0])])],
      ["leather", merged([G(new CylinderGeometry(0.021, 0.021, 0.17, 8), [0, -0.02, 0])])],
    ],
    // ---- left-hand shields ----
    woodenShield: [
      ["woodBlade", merged([G(new CylinderGeometry(0.22, 0.22, 0.035, 16), [0, 0, 0], [0, 0, PI / 2])])],
      ["metal", merged([G(new TorusGeometry(0.22, 0.014, 6, 18), [0, 0, 0], [0, PI / 2, 0]), G(new SphereGeometry(0.05, 10, 8), [-0.02, 0, 0])])],
    ],
    ironShield: [
      ["metal", merged([G(new BoxGeometry(0.04, 0.48, 0.34), [0, 0, 0])])],
      ["gold", merged([G(new BoxGeometry(0.046, 0.42, 0.04), [0, 0, 0]), G(new BoxGeometry(0.046, 0.04, 0.28), [0, 0.06, 0])])],
    ],
    // ---- helmets ----
    leatherHelmet: [
      ["leather", merged([G(new SphereGeometry(0.148, 16, 12, 0, PI * 2, 0, PI * 0.58), [0, 0.135, -0.01], [-0.1, 0, 0])])],
    ],
    ironHelmet: [
      ["metal", merged([G(new SphereGeometry(0.152, 16, 12, 0, PI * 2, 0, PI * 0.6), [0, 0.135, -0.01], [-0.08, 0, 0]), G(new BoxGeometry(0.03, 0.1, 0.025), [0, 0.12, 0.142])])],
      ["gold", merged([G(new TorusGeometry(0.148, 0.012, 6, 20), [0, 0.16, -0.005], [PI / 2 - 0.08, 0, 0])])],
    ],
    // ---- leather tunic & pants ----
    leatherTunic: [
      ["leather", merged([G(new CylinderGeometry(0.145, 0.135, 0.34, 14), [0, 0.25, 0], [0, 0, 0], [1.35, 1, 0.92])])],
    ],
    guardUniform: [
      ["red", merged([G(new CylinderGeometry(0.148, 0.138, 0.35, 14), [0, 0.25, 0], [0, 0, 0], [1.36, 1, 0.94])])],
      ["metal", merged([G(new BoxGeometry(0.38, 0.08, 0.22), [0, 0.39, 0])])],
    ],
    leatherThigh: [
      ["leather", merged([G(new CylinderGeometry(0.089, 0.074, 0.33, 12), [0, -0.19, 0], [0, 0, 0], [1, 1, 1.08])])],
    ],
    ironThigh: [
      ["metal", merged([G(new CylinderGeometry(0.092, 0.078, 0.31, 12), [0, -0.19, 0], [0, 0, 0], [1, 1, 1.1])])],
    ],
  };
  return PARTS;
}

// ---- verlet cloth: cape, tassets, scarf tails; collides with the body, reacts to drag ----
class Cloth {
  nx: number;
  ny: number;
  pos: Float32Array;
  prev: Float32Array;
  nrm: Float32Array;
  links: number[] = [];
  rest: number[] = [];
  geo = new BufferGeometry();
  mesh: Mesh;
  ready = false;
  private previousFrame: Matrix4 | null = null;
  private transport = new Matrix4();
  private particle = new Vector3();
  private accumulator = 0;
  private rowHeight: number;
  private widths: number[];
  constructor(nx: number, ny: number, rowWidth: (j: number) => number, len: number, S: number, mat: MeshStandardMaterial) {
    this.nx = nx;
    this.ny = ny;
    this.rowHeight = len * S / (ny - 1);
    this.widths = Array.from({ length: ny }, (_, j) => rowWidth(j) * S);
    const n = nx * ny;
    this.pos = new Float32Array(n * 3);
    this.prev = new Float32Array(n * 3);
    this.nrm = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2),
      idx: number[] = [],
      id = (i: number, j: number) => j * nx + i,
      link = (a: number, b: number) => {
        const rowA = Math.floor(a / nx), rowB = Math.floor(b / nx),
          xA = ((a % nx) / (nx - 1) - 0.5) * this.widths[rowA],
          xB = ((b % nx) / (nx - 1) - 0.5) * this.widths[rowB];
        this.links.push(a, b);
        this.rest.push(Math.hypot(xB - xA, (rowB - rowA) * this.rowHeight));
      };
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        uv.set([i / (nx - 1), 1 - j / (ny - 1)], id(i, j) * 2);
        if (i < nx - 1) link(id(i, j), id(i + 1, j));
        if (j < ny - 1) link(id(i, j), id(i, j + 1));
        if (i < nx - 1 && j < ny - 1) {
          link(id(i, j), id(i + 1, j + 1));
          link(id(i + 1, j), id(i, j + 1));
          idx.push(id(i, j), id(i, j + 1), id(i + 1, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1));
        }
        if (j < ny - 2) link(id(i, j), id(i, j + 2)); // bend resistance
      }
    this.geo.setAttribute("position", new Float32BufferAttribute(this.pos.slice(), 3));
    this.geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    this.mesh = new Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }
  update(
    dt: number,
    inv: Matrix4,
    anchors: Vector3[],
    spheres: { p: Vector3; r: number }[],
    time: number,
    o: { gravity: number; wind: number; drag: number; damp: number; airflow?: Vector3 },
    backPlane?: { point: Vector3; normal: Vector3 },
    frame?: Matrix4,
  ) {
    const { nx, ny, pos, prev, nrm } = this,
      n = nx * ny;
    // Move the cape with its torso frame before simulating its secondary motion.
    if (frame) {
      if (this.previousFrame && this.ready) {
        this.transport.copy(this.previousFrame).invert().premultiply(frame);
        for (const buffer of [pos, prev])
          for (let k = 0; k < buffer.length; k += 3) {
            this.particle.fromArray(buffer, k).applyMatrix4(this.transport);
            this.particle.toArray(buffer, k);
          }
      }
      (this.previousFrame ??= new Matrix4()).copy(frame);
    }
    if (!this.ready || Math.hypot(pos[0] - anchors[0].x, pos[1] - anchors[0].y, pos[2] - anchors[0].z) > 2) {
      // (re)start hanging straight down from the anchors
      const drop = this.rowHeight,
        center = anchors[0].clone().add(anchors[nx - 1]).multiplyScalar(0.5);
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const a = anchors[i], k = (j * nx + i) * 3;
          const spread = this.widths[j] / this.widths[0];
          pos.set([center.x + (a.x - center.x) * spread, a.y - j * drop, center.z + (a.z - center.z) * spread], k);
          prev.set(pos.subarray(k, k + 3), k);
        }
      this.ready = true;
    }
    // surface normals (for air drag)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = (j * nx + Math.max(0, i - 1)) * 3, b = (j * nx + Math.min(nx - 1, i + 1)) * 3,
          c = (Math.max(0, j - 1) * nx + i) * 3, d = (Math.min(ny - 1, j + 1) * nx + i) * 3,
          ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2],
          vx = pos[d] - pos[c], vy = pos[d + 1] - pos[c + 1], vz = pos[d + 2] - pos[c + 2],
          nxv = uy * vz - uz * vy, nyv = uz * vx - ux * vz, nzv = ux * vy - uy * vx,
          l = Math.hypot(nxv, nyv, nzv) || 1,
          k = (j * nx + i) * 3;
        nrm[k] = nxv / l;
        nrm[k + 1] = nyv / l;
        nrm[k + 2] = nzv / l;
      }
    // Verlet history must use a constant timestep to avoid energy spikes at changing FPS.
    const h = 1 / 60;
    this.accumulator += Math.min(dt, 1 / 30);
    const steps = Math.floor((this.accumulator + 1e-9) / h);
    this.accumulator = Math.max(0, this.accumulator - steps * h);
    for (let s = 0; s < steps; s++) {
      for (let p = nx; p < n; p++) {
        const k = p * 3,
          vx = (pos[k] - prev[k]) * o.damp, vy = (pos[k + 1] - prev[k + 1]) * o.damp, vz = (pos[k + 2] - prev[k + 2]) * o.damp,
          vn = vx * nrm[k] + vy * nrm[k + 1] + vz * nrm[k + 2], // air resistance across the sheet: billows when moving
          flutter = o.wind * (0.5 + Math.sin(time * 2.1 + pos[k + 1] * 5 + pos[k] * 3)),
          free = Math.pow(Math.floor(p / nx) / (ny - 1), 1.4),
          wave = Math.sin(time * 5.2 - Math.floor(p / nx) * 0.65 + (p % nx) * 0.9),
          gust = (1 + 0.45 * wave + 0.2 * Math.sin(time * 2.3)) * free;
        prev[k] = pos[k];
        prev[k + 1] = pos[k + 1];
        prev[k + 2] = pos[k + 2];
        pos[k] += vx - nrm[k] * vn * o.drag + nrm[k] * flutter * h * h;
        pos[k + 1] += vy - nrm[k + 1] * vn * o.drag + o.gravity * h * h;
        pos[k + 2] += vz - nrm[k + 2] * vn * o.drag + nrm[k + 2] * flutter * h * h * 0.6;
        if (o.airflow) {
          pos[k] += (o.airflow.x * gust + nrm[k] * wave * free * 2) * h * h;
          pos[k + 1] += (o.airflow.y * gust + free * Math.sin(time * 4 - p / nx) * 0.7) * h * h;
          pos[k + 2] += (o.airflow.z * gust + nrm[k + 2] * wave * free * 2) * h * h;
        }
      }
      for (let i = 0; i < nx; i++) {
        const a = anchors[i], k = i * 3;
        prev[k] = pos[k] = a.x;
        prev[k + 1] = pos[k + 1] = a.y;
        prev[k + 2] = pos[k + 2] = a.z;
      }
      for (let it = 0; it < 3; it++) {
        for (let l = 0; l < this.rest.length; l++) {
          const a = this.links[l * 2], b = this.links[l * 2 + 1],
            ka = a * 3, kb = b * 3,
            dx = pos[kb] - pos[ka], dy = pos[kb + 1] - pos[ka + 1], dz = pos[kb + 2] - pos[ka + 2],
            dist = Math.hypot(dx, dy, dz) || 1e-6,
            wa = a < nx ? 0 : 1, wb = b < nx ? 0 : 1,
            w = wa + wb;
          if (!w) continue;
          const diff = (dist - this.rest[l]) / dist / w;
          pos[ka] += dx * diff * wa;
          pos[ka + 1] += dy * diff * wa;
          pos[ka + 2] += dz * diff * wa;
          pos[kb] -= dx * diff * wb;
          pos[kb + 1] -= dy * diff * wb;
          pos[kb + 2] -= dz * diff * wb;
        }
        for (let p = nx; p < n; p++) {
          const k = p * 3;
          for (const c of spheres) {
            const dx = pos[k] - c.p.x, dy = pos[k + 1] - c.p.y, dz = pos[k + 2] - c.p.z,
              d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < c.r * c.r) {
              const d = Math.sqrt(d2) || 1e-6, f = c.r / d;
              pos[k] = c.p.x + dx * f;
              pos[k + 1] = c.p.y + dy * f;
              pos[k + 2] = c.p.z + dz * f;
            }
          }
          // Keep the cape on the back side when body collisions push it sideways.
          if (backPlane) {
            const { point, normal } = backPlane,
              distance = (pos[k] - point.x) * normal.x + (pos[k + 1] - point.y) * normal.y + (pos[k + 2] - point.z) * normal.z;
            if (distance < 0) {
              pos[k] -= normal.x * distance;
              pos[k + 1] -= normal.y * distance;
              pos[k + 2] -= normal.z * distance;
            }
          }
        }
      }
      // Moving collision proxies must not launch free vertices across the sheet.
      for (let p = nx; p < n; p++) {
        const k = p * 3,
          dx = pos[k] - prev[k], dy = pos[k + 1] - prev[k + 1], dz = pos[k + 2] - prev[k + 2],
          distance = Math.hypot(dx, dy, dz), limit = 3.5 * h;
        if (distance > limit) {
          prev[k] = pos[k] - dx * limit / distance;
          prev[k + 1] = pos[k + 1] - dy * limit / distance;
          prev[k + 2] = pos[k + 2] - dz * limit / distance;
        }
      }
    }
    // upload in the avatar's local space
    const attr = this.geo.getAttribute("position"),
      v = new Vector3();
    for (let p = 0; p < n; p++) {
      v.set(pos[p * 3], pos[p * 3 + 1], pos[p * 3 + 2]).applyMatrix4(inv);
      attr.setXYZ(p, v.x, v.y, v.z);
    }
    attr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

// ---- the rig ----
const S = 0.97; // overall scale -> ~1.85 m tall
const closedFaces = new Map<string, CanvasTexture>();
const grp = (parent: Object3D, pos: V3 = [0, 0, 0]) => {
  const g = new Bone();
  g.position.set(...pos);
  parent.add(g);
  return g;
};
function addParts(parent: Object3D, key: string, mats: Mats, cast = true) {
  for (const [m, geo] of parts()[key]) {
    const mesh = new Mesh(geo, mats[m]);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
}
function buildRig(shared: Mats, a: Appearance) {
  // each avatar owns its face material so it can blink on its own
  const faceMat = shared.face.clone(),
    openTex = shared.face.map as CanvasTexture,
    ckey = `${a.skin}|${a.hair}`;
  let closedTex = closedFaces.get(ckey);
  if (!closedTex) closedFaces.set(ckey, (closedTex = faceTexture(SKIN_COLORS[a.skin], HAIR_COLORS[a.hair], IRIS[a.skin], true)));
  const mats: Mats = { ...shared, face: faceMat };
  const root = new Group();
  // mirrored on x so the rig's "R" arm (weapon) is the character's right, matching first person and right-click
  root.scale.set(-S, S, S);
  const pivot = grp(root, [0, 0.93, 0]),
    hips = grp(pivot),
    chest = grp(hips, [0, 0.06, 0]),
    head = grp(chest, [0, 0.55, 0]);
  head.scale.setScalar(0.9);
  addParts(hips, "hipsLeather", mats);
  addParts(chest, "chest", mats);
  addParts(head, "head", mats);
  addParts(head, "hairCap", mats);
  const hair = grp(head, [0, 0, 0]); // locks swing with motion
  addParts(hair, "hairLocks", mats);
  const arm = (s: number) => {
    const shoulder = grp(chest, [s * SHOULDER_X, 0.43, 0]),
      elbow = grp(shoulder, [0, -0.29, 0]),
      hand = grp(elbow, [0, -0.26, 0]);
    addParts(shoulder, "upperArm", mats);
    addParts(elbow, "foreArm", mats);
    addParts(hand, "hand", mats);
    return { shoulder, elbow, hand };
  };
  const leg = (s: number) => {
    const thigh = grp(hips, [s * HIP_X, -0.02, 0]),
      knee = grp(thigh, [0, -0.43, 0]),
      foot = grp(knee, [0, -0.42, 0]);
    addParts(knee, "knee", mats);
    addParts(foot, "foot", mats);
    return { thigh, knee, foot };
  };
  const aL = arm(-1), aR = arm(1), lL = leg(-1), lR = leg(1);
  // the body surface: one skinned mesh per material, all driven by the same skeleton (order = bone indices in body())
  root.updateWorldMatrix(true, true);
  const skeleton = new Skeleton([hips, chest, head, aL.shoulder, aL.elbow, aL.hand, aR.shoulder, aR.elbow, aR.hand, lL.thigh, lL.knee, lL.foot, lR.thigh, lR.knee, lR.foot]);
  for (const [m, geo] of Object.entries(body())) {
    const mesh = new SkinnedMesh(geo, mats[m as BodyMat]);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    mesh.bind(skeleton);
  }
  const cuirass = grp(chest, [0, 0, 0]);
  addParts(cuirass, "cuirass", mats);
  cuirass.visible = false;
  const leatherTunic = grp(chest, [0, 0, 0]);
  addParts(leatherTunic, "leatherTunic", mats);
  leatherTunic.visible = false;
  const guardUniform = grp(chest, [0, 0, 0]);
  addParts(guardUniform, "guardUniform", mats);
  guardUniform.visible = false;
  const leatherHelmet = grp(head, [0, 0, 0]);
  addParts(leatherHelmet, "leatherHelmet", mats);
  leatherHelmet.visible = false;
  const ironHelmet = grp(head, [0, 0, 0]);
  addParts(ironHelmet, "ironHelmet", mats);
  ironHelmet.visible = false;
  const leatherPantsL = grp(lL.thigh, [0, 0, 0]);
  const leatherPantsR = grp(lR.thigh, [0, 0, 0]);
  addParts(leatherPantsL, "leatherThigh", mats);
  addParts(leatherPantsR, "leatherThigh", mats);
  leatherPantsL.visible = false;
  leatherPantsR.visible = false;
  const ironPantsL = grp(lL.thigh, [0, 0, 0]);
  const ironPantsR = grp(lR.thigh, [0, 0, 0]);
  addParts(ironPantsL, "ironThigh", mats);
  addParts(ironPantsR, "ironThigh", mats);
  ironPantsL.visible = false;
  ironPantsR.visible = false;
  const woodenShield = grp(aL.hand, [-0.08, 0.05, 0.02]);
  addParts(woodenShield, "woodenShield", mats);
  woodenShield.visible = false;
  const ironShield = grp(aL.hand, [-0.08, 0.05, 0.02]);
  addParts(ironShield, "ironShield", mats);
  ironShield.visible = false;
  const sword = grp(aR.hand, [0, -0.04, 0.02]); // equipped weapon always held in the right hand
  sword.rotation.set(PI, 0, 0); // blade continues the forearm
  const woodenSword = grp(sword, [0, 0, 0]);
  addParts(woodenSword, "woodenSword", mats);
  const stoneSword = grp(sword, [0, 0, 0]);
  addParts(stoneSword, "stoneSword", mats);
  const ironSword = grp(sword, [0, 0, 0]);
  addParts(ironSword, "sword", mats);
  const gemSword = grp(sword, [0, 0, 0]);
  addParts(gemSword, "gemSword", mats);
  sword.visible = false;
  const elementMaterials: MeshStandardMaterial[] = [];
  const tinted = (original: Object3D, parent: Object3D, color: string) => {
    const copy = original.clone(true); parent.add(copy);
    copy.traverse((object) => { if (object instanceof Mesh && object.material instanceof MeshStandardMaterial) {
      const material = object.material.clone(); material.color.set(color); material.emissive.set(color); material.emissiveIntensity = 0.32;
      elementMaterials.push(material); object.material = material;
    } });
    copy.visible = false; return copy;
  };
  const fireSword = tinted(gemSword, sword, ELEMENT_COLORS.fire), lightningSword = tinted(gemSword, sword, ELEMENT_COLORS.lightning);
  const fireShield = tinted(ironShield, aL.hand, ELEMENT_COLORS.fire), lightningShield = tinted(ironShield, aL.hand, ELEMENT_COLORS.lightning);
  const leftSword = sword.clone(true);
  aL.hand.add(leftSword); leftSword.position.set(0, -0.04, 0.02); leftSword.rotation.set(Math.PI, 0, 0);
  const [leftWoodenSword, leftStoneSword, leftIronSword, leftGemSword, leftFireSword, leftLightningSword] = leftSword.children;
  // back slot: the bag if one is equipped, otherwise one spare sword or shield from the inventory
  const back = grp(chest, [0.09, 0.08, -0.19]);
  back.rotation.set(0.1, 0, 0.62);
  const backSword = sword.clone(true); back.add(backSword); backSword.position.set(0, 0, 0); backSword.rotation.set(0, 0, 0);
  const backShields = grp(chest, [0, 0.22, -0.2]);
  backShields.rotation.y = PI / 2; // shield face points away from the back
  const backShield = (s: Object3D) => { const c = s.clone(true); backShields.add(c); c.position.set(0, 0, 0); return c; };
  const backWoodenShield = backShield(woodenShield), backIronShield = backShield(ironShield), backFireShield = backShield(fireShield), backLightningShield = backShield(lightningShield);
  const bag = grp(chest, [0, 0.2, -0.2]);
  const bagBody = new Mesh(new BoxGeometry(0.3, 0.34, 0.14), mats.leather); bag.add(bagBody);
  const bagFlap = new Mesh(new BoxGeometry(0.31, 0.12, 0.15), mats.leather); bagFlap.position.set(0, 0.13, -0.006); bag.add(bagFlap);
  const bagBuckle = new Mesh(new BoxGeometry(0.05, 0.05, 0.02), mats.gold); bagBuckle.position.set(0, 0.07, -0.08); bag.add(bagBuckle);
  bag.visible = false;
  const potion = grp(aL.hand, [0, 0.01, 0.03]);
  const potionMaterial = mats.tonic.clone(); elementMaterials.push(potionMaterial);
  const bottle = new Mesh(new SphereGeometry(0.075, 12, 10), potionMaterial);
  bottle.scale.set(0.8, 1, 0.8); potion.add(bottle);
  const neck = new Mesh(new CylinderGeometry(0.022, 0.032, 0.09, 10), mats.metal);
  neck.position.y = 0.09; potion.add(neck);
  const cork = new Mesh(new CylinderGeometry(0.025, 0.025, 0.025, 8), mats.leather);
  cork.position.y = 0.145; potion.add(cork); potion.visible = false;
  // collision proxies for the cloth
  const proxy = (parent: Object3D, pos: V3, r: number) => ({ o: grp(parent, pos), r });
  const colliders = [
    proxy(chest, [0, 0.33, -0.01], 0.17), proxy(chest, [0, 0.14, 0], 0.15), proxy(hips, [0, -0.02, 0], 0.16),
    proxy(lL.thigh, [0, -0.14, 0], 0.11), proxy(lR.thigh, [0, -0.14, 0], 0.11),
    proxy(lL.thigh, [0, -0.3, 0], 0.095), proxy(lR.thigh, [0, -0.3, 0], 0.095),
    proxy(lL.knee, [0, -0.08, 0], 0.085), proxy(lR.knee, [0, -0.08, 0], 0.085),
    proxy(lL.knee, [0, -0.26, 0], 0.08), proxy(lR.knee, [0, -0.26, 0], 0.08),
    proxy(aL.shoulder, [0, -0.08, 0], 0.085), proxy(aR.shoulder, [0, -0.08, 0], 0.085),
    // the sword is solid for the cloth too: the cape drapes around it instead of passing through
    ...[0.0, 0.2, 0.4, 0.6, 0.78].map((y) => proxy(back, [0, y, 0], 0.05)),
  ];
  // cloth pieces
  const cape = new Cloth(7, 11, (j) => 0.36 + j * 0.022, 0.94, S, mats.cape),
    flapF = new Cloth(3, 5, () => 0.16, 0.3, S, mats.flapLeather),
    flapB = new Cloth(3, 5, () => 0.2, 0.36, S, mats.flapCloth),
    scarf = new Cloth(2, 6, () => 0.06, 0.4, S, mats.red);
  const capeA = Array.from({ length: 7 }, (_, i) => new Vector3((i / 6 - 0.5) * 0.36, 0.455, -0.2)),
    flapFA = Array.from({ length: 3 }, (_, i) => new Vector3((i / 2 - 0.5) * 0.18, 0.0, 0.112)),
    flapBA = Array.from({ length: 3 }, (_, i) => new Vector3((i / 2 - 0.5) * 0.22, 0.0, -0.108)),
    scarfA = [new Vector3(0.03, 0.5, -0.075), new Vector3(0.09, 0.5, -0.065)];
  const soleCorners: Vector3[] = [];
  for (const [, geometry] of parts().foot) {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) soleCorners.push(new Vector3(x, y, z));
  }
  const contact = { inverse: new Matrix4(), transform: new Matrix4(), point: new Vector3() },
    backPlane = { point: new Vector3(), normal: new Vector3() };
  let shadowMap = texCache.get("contactShadow");
  if (!shadowMap) {
    shadowMap = canvasTexture(64, 64, (g) => {
      const gradient = g.createRadialGradient(32, 32, 3, 32, 32, 32);
      gradient.addColorStop(0, "rgba(0,0,0,0.6)");
      gradient.addColorStop(0.45, "rgba(0,0,0,0.3)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gradient;
      g.fillRect(0, 0, 64, 64);
    }, false);
    texCache.set("contactShadow", shadowMap);
  }
  const footShadows = [lL, lR].map(() => {
    const mesh = new Mesh(new PlaneGeometry(0.3, 0.4), new MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, toneMapped: false }));
    mesh.rotation.x = -PI / 2;
    root.add(mesh);
    return mesh;
  });
  return {
    root,
    pivot,
    hips,
    chest,
    head,
    hair,
    sword,
    backSword, backWoodenShield, backIronShield, backFireShield, backLightningShield, bag,
    leftSword, leftWoodenSword, leftStoneSword, leftIronSword, leftGemSword, leftFireSword, leftLightningSword, fireSword, lightningSword, fireShield, lightningShield, elementMaterials, potionMaterial, potion, potionCork: cork,
    woodenSword,
    stoneSword,
    ironSword,
    gemSword,
    woodenShield,
    ironShield,
    leatherHelmet,
    ironHelmet,
    leatherTunic,
    guardUniform,
    cuirass,
    leatherPantsL,
    leatherPantsR,
    ironPantsL,
    ironPantsR,
    faceMat,
    openTex,
    closedTex,
    aL,
    aR,
    lL,
    lR,
    colliders,
    cape,
    flapF,
    flapB,
    scarf,
    capeA,
    flapFA,
    flapBA,
    scarfA,
    soleCorners,
    contact,
    backPlane,
    footShadows,
  };
}

// ---- animation ----
const K = ["tL", "tR", "kL", "kR", "sLx", "sLz", "sRx", "sRz", "eL", "eR", "chX", "chY", "chZ", "hipY", "hdX", "hdY", "bob", "lean", "fL", "fR", "hipZ", "sway"] as const;
type Pose = Record<(typeof K)[number], number>;
const zero = (): Pose => Object.fromEntries(K.map((k) => [k, 0])) as Pose;
const sm = (x: number) => x * x * (3 - 2 * x);
const drinkPose = {
  down: new Vector3(0, -1, 0), up: new Vector3(0, 1, 0), wrist: new Vector3(0, 0.5, 0.24),
  direction: new Vector3(), bend: new Vector3(), elbow: new Vector3(), lower: new Vector3(),
  shoulderQ: new Quaternion(), elbowQ: new Quaternion(), handQ: new Quaternion(), parentQ: new Quaternion(),
};
function drinkingArm(arm: { shoulder: Object3D; elbow: Object3D; hand: Object3D }, blend: number) {
  const p = drinkPose;
  p.direction.copy(p.wrist).sub(arm.shoulder.position);
  const distance = p.direction.length(), upperLength = 0.29, lowerLength = 0.26;
  p.direction.normalize();
  const along = (upperLength ** 2 - lowerLength ** 2 + distance ** 2) / (2 * distance);
  p.bend.copy(p.down).addScaledVector(p.direction, -p.down.dot(p.direction)).normalize();
  p.elbow.copy(arm.shoulder.position).addScaledVector(p.direction, along).addScaledVector(p.bend, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
  p.lower.copy(p.wrist).sub(p.elbow).normalize();
  p.elbow.sub(arm.shoulder.position).normalize();
  p.shoulderQ.setFromUnitVectors(p.down, p.elbow);
  p.lower.applyQuaternion(p.parentQ.copy(p.shoulderQ).invert());
  p.elbowQ.setFromUnitVectors(p.down, p.lower);
  arm.shoulder.quaternion.slerp(p.shoulderQ, blend);
  arm.elbow.quaternion.slerp(p.elbowQ, blend);
  p.parentQ.copy(arm.shoulder.quaternion).multiply(arm.elbow.quaternion).invert();
  p.handQ.setFromUnitVectors(p.up, p.direction.set(0, 0.7, -0.7).normalize()).premultiply(p.parentQ);
  arm.hand.quaternion.identity().slerp(p.handQ, blend);
}

export default function Avatar({
  appearance,
  equipment,
  animation = "Idle",
  animated = true,
  reaching = false,
}: {
  appearance: Appearance;
  equipment?: PublicEquippedItems;
  animation?: AnimationName;
  animated?: boolean;
  reaching?: boolean; // local player: door reach on E, sword swing / guard on the mouse buttons
}) {
  const mats = useMemo(() => getMats(appearance), [appearance]),
    rig = useMemo(() => buildRig(mats, appearance), [mats, appearance]),
    outer = useRef<Group>(null),
    barrier = useRef<Mesh>(null),
    st = useRef({
      cur: zero(),
      time: Math.random() * 10,
      phase: 0,
      lastY: NaN,
      vy: 0,
      lastPos: new Vector3(),
      vel: new Vector3(),
      hair: { x: 0, z: 0 },
      anim: animation,
      animT: 0,
      settle: 40,
      blink: 2 + Math.random() * 2,
      land: { x: 0, v: 0 },
      minVy: 0,
      prev: animation as AnimationName,
      guard: 0,
      spd: 0,
      yaw: NaN,
      bank: 0,
    });
  useEffect(() => {
    const w = equipment?.weapon ?? null;
    rig.sword.visible = w !== null && ITEM_DEFINITIONS[w].category === "weapon";
    rig.woodenSword.visible = w === "wooden_sword";
    rig.stoneSword.visible = w === "stone_sword";
    rig.ironSword.visible = w === "sword";
    rig.gemSword.visible = w === "gem_sword";
    rig.fireSword.visible = w === "fire_sword"; rig.lightningSword.visible = w === "lightning_sword";

    const off = equipment?.offhand ?? null;
    rig.leftSword.visible = off !== null && ITEM_DEFINITIONS[off].category === "weapon";
    rig.leftWoodenSword.visible = off === "wooden_sword";
    rig.leftStoneSword.visible = off === "stone_sword";
    rig.leftIronSword.visible = off === "sword";
    rig.leftGemSword.visible = off === "gem_sword";
    rig.leftFireSword.visible = off === "fire_sword"; rig.leftLightningSword.visible = off === "lightning_sword";
    rig.fireShield.visible = off === "fire_shield"; rig.lightningShield.visible = off === "lightning_shield";
    rig.potionMaterial.color.set(off && ITEM_DEFINITIONS[off].element ? ELEMENT_COLORS[ITEM_DEFINITIONS[off].element!] : "#be343b");
    rig.potion.visible = isPotion(off);
    rig.woodenShield.visible = off === "wooden_shield";
    rig.ironShield.visible = off === "iron_shield";

    const b = equipment?.back ?? null;
    rig.bag.visible = b !== null && ITEM_DEFINITIONS[b].category === "bag";
    rig.bag.scale.setScalar(b === "leather_satchel" ? 0.8 : b === "royal_pack" ? 1.12 : 1);
    rig.backSword.visible = b !== null && ITEM_DEFINITIONS[b].category === "weapon";
    for (const [i, id] of ["wooden_sword", "stone_sword", "sword", "gem_sword", "fire_sword", "lightning_sword"].entries())
      rig.backSword.children[i]!.visible = b === id;
    rig.backWoodenShield.visible = b === "wooden_shield"; rig.backIronShield.visible = b === "iron_shield";
    rig.backFireShield.visible = b === "fire_shield"; rig.backLightningShield.visible = b === "lightning_shield";

    const helm = equipment?.helmet ?? null;
    rig.leatherHelmet.visible = helm === "leather_helmet";
    rig.ironHelmet.visible = helm === "iron_helmet";

    const ch = equipment?.chest ?? null;
    rig.leatherTunic.visible = ch === "leather_tunic";
    rig.guardUniform.visible = ch === "guard_uniform";
    rig.cuirass.visible = ch === "chest_armor";

    const p = equipment?.pants ?? null;
    const isLeatherPants = p === "leather_pants";
    const isIronPants = p === "iron_pants";
    rig.leatherPantsL.visible = isLeatherPants;
    rig.leatherPantsR.visible = isLeatherPants;
    rig.ironPantsL.visible = isIronPants;
    rig.ironPantsR.visible = isIronPants;
  }, [rig, equipment]);
  useEffect(() => {
    const parent = outer.current;
    if (!parent) return;
    // Starter character wears normal cloth shirt & pants without dress flaps, cape, or scarf
    rig.cape.mesh.visible = false;
    rig.flapF.mesh.visible = false;
    rig.flapB.mesh.visible = false;
    rig.scarf.mesh.visible = false;
    parent.add(rig.root);
    return () => {
      parent.remove(rig.root);
    };
  }, [rig]);
  useEffect(
    () => () => {
      [rig.cape, rig.flapF, rig.flapB, rig.scarf].forEach((c) => c.geo.dispose());
      rig.elementMaterials.forEach((m) => m.dispose());
      rig.footShadows.forEach((mesh) => { mesh.geometry.dispose(); mesh.material.dispose(); });
    },
    [rig],
  );
  const world = useRef({
    inv: new Matrix4(),
    invQ: new Quaternion(),
    tmp: new Vector3(),
    lv: new Vector3(),
    airflow: new Vector3(),
    q: new Quaternion(),
    spheres: Array.from({ length: 18 }, () => ({ p: new Vector3(), r: 0 })),
    capeAnchors: Array.from({ length: 7 }, () => new Vector3()),
    flapFAnchors: Array.from({ length: 3 }, () => new Vector3()),
    flapBAnchors: Array.from({ length: 3 }, () => new Vector3()),
    scarfAnchors: Array.from({ length: 2 }, () => new Vector3()),
  });
  useEffect(() => {
    if (st.current.anim !== animation) {
      st.current.anim = animation;
      st.current.animT = 0;
    }
  }, [animation]);
  useFrame((_, delta) => {
    const s = st.current;
    if (!animated && s.settle <= 0) return;
    const dt = Math.min(delta, 1 / 30);
    s.settle--;
    s.time += dt;
    s.animT += dt;
    const out = outer.current;
    if (!out) return;
    // ---- velocity (world), used for jump phase, hair sway and the roll ----
    const wp = world.current.tmp;
    out.getWorldPosition(wp);
    if (Number.isNaN(s.lastY)) {
      s.lastY = wp.y;
      s.lastPos.copy(wp);
    }
    s.vel.copy(wp).sub(s.lastPos);
    const travelled = Math.hypot(s.vel.x, s.vel.z);
    s.vel.divideScalar(Math.max(delta, 1e-3));
    s.lastPos.copy(wp);
    s.vy += (s.vel.y - s.vy) * Math.min(1, dt * 12);
    out.getWorldQuaternion(world.current.q);
    world.current.invQ.copy(world.current.q).invert();
    const lv = world.current.lv.copy(s.vel).applyQuaternion(world.current.invQ);
    // ---- target pose ----
    const t: Pose = zero(),
      a = s.anim,
      moving = a === "Walk" || a === "Run";
    // the stride follows the speed actually travelled: cadence and reach grow together, so feet do not skate
    s.spd += (Math.min(9, Math.hypot(s.vel.x, s.vel.z)) - s.spd) * (1 - Math.exp(-delta * 18));
    const v = Math.max(1.2, Math.min(9, s.spd)),
      r = Math.max(0, Math.min(1, (v - 3.6) / 4.4)); // 0 = brisk walk, 1 = sprint
    if (moving && travelled < 2) s.phase += gaitPhaseDistance(s.spd * Math.min(delta, 0.1), v);
    const p = s.phase, sn = Math.sin(p), cs = Math.cos(p),
      breathe = Math.sin(s.time * 1.9);
    let rollProgress = 0;
    if (a === "Idle") {
      // weight rests on one leg and drifts slowly to the other; the free knee relaxes, shoulders tilt against the hips
      const w = Math.sin(s.time * 0.42), w2 = Math.sin(s.time * 0.27 + 1.3);
      t.sway = w * 0.018;
      t.hipZ = w * 0.035;
      t.chZ = -w * 0.045;
      t.kL = 0.06 + Math.max(0, w) * 0.16;
      t.kR = 0.06 + Math.max(0, -w) * 0.16;
      t.tL = -t.kL * 0.5;
      t.tR = -t.kR * 0.5;
      t.chX = 0.02 + breathe * 0.012;
      t.chY = Math.sin(s.time * 0.31) * 0.04;
      t.sLz = -0.13 + breathe * 0.012;
      t.sRz = 0.13 - breathe * 0.012;
      t.sLx = w2 * 0.03;
      t.sRx = -w2 * 0.02;
      t.eL = -0.3 + w2 * 0.04;
      t.eR = -0.26 - w2 * 0.03;
      t.hdY = Math.sin(s.time * 0.5) * 0.08 + Math.sin(s.time * 0.23 + 2) * 0.1;
      t.hdX = Math.sin(s.time * 0.37) * 0.03;
      t.bob = breathe * 0.004 - Math.abs(w) * 0.006;
    } else if (moving) {
      const left = gaitLeg(p, v),
        right = gaitLeg(p + PI, v);
      t.tL = left.thigh; t.kL = left.knee; t.fL = left.foot;
      t.tR = right.thigh; t.kR = right.knee; t.fR = right.foot;
      // Counter-swing follows the actual thigh pose, keeping opposite limbs in sync.
      t.sLx = -(left.thigh + left.knee * 0.5) * (0.65 + r * 0.35) - 0.08;
      t.sRx = -(right.thigh + right.knee * 0.5) * (0.65 + r * 0.35) - 0.08;
      t.sLz = -0.08 - 0.04 * r;
      t.sRz = 0.08 + 0.04 * r;
      t.eL = -(0.3 + 0.85 * r + Math.max(0, -t.sLx) * 0.25);
      t.eR = -(0.3 + 0.85 * r + Math.max(0, -t.sRx) * 0.25);
      t.lean = 0.035 + 0.14 * r;
      t.chX = t.lean + 0.008 * Math.cos(2 * p);
      // pelvis turns with the leading leg, shoulders against it, and the head stays on the heading
      t.hipY = sn * (0.045 + 0.045 * r);
      t.chY = -sn * (0.10 + 0.12 * r);
      t.hdY = -(t.hipY + t.chY);
      // the hip of the swinging leg drops and the body shifts over the standing leg
      t.hipZ = cs * 0.018;
      t.chZ = -cs * (0.024 + r * 0.025);
      t.sway = cs * (0.012 - 0.006 * r);
      t.hdX = -t.lean * 0.7;
      t.bob = -0.07 - 0.04 * r + Math.cos(2 * p) * 0.008;
    } else if (a === "Jump") {
      if (s.vy > 0.8) {
        // launch: knees tucked, arms thrown up
        t.tL = -1.0; t.kL = 1.3; t.tR = 0.15; t.kR = 0.6;
        t.sLx = -2.5; t.sRx = -2.3; t.sLz = -0.25; t.sRz = 0.25; t.eL = -0.35; t.eR = -0.3;
        t.chX = 0.04; t.hdX = -0.1; t.fL = 0.5; t.fR = 0.5;
      } else {
        // fall: arms out for balance, legs reaching for the ground
        t.tL = -0.55; t.kL = 0.5; t.tR = -0.2; t.kR = 0.25;
        t.sLx = -0.4; t.sRx = -0.3; t.sLz = -1.0; t.sRz = 1.0; t.eL = -0.4; t.eR = -0.4;
        t.chX = 0.1; t.hdX = -0.05; t.fL = 0.3; t.fR = 0.3;
      }
    } else if (a === "Dodge") {
      rollProgress = Math.min(1, s.animT / 0.32);
      t.tL = -1.7; t.tR = -1.7; t.kL = 2.1; t.kR = 2.1;
      t.sLx = -1.2; t.sRx = -1.2; t.sLz = -0.4; t.sRz = 0.4; t.eL = -1.9; t.eR = -1.9;
      t.chX = 0.5; t.hdX = 0.4;
    } else if (a === "Punch") {
      t.sRx = -1.65; t.eR = -0.15; t.sLx = -0.95; t.eL = -1.45;
      t.chY = -0.36; t.chX = 0.14;
      t.tL = -0.28; t.kL = 0.38; t.tR = 0.22; t.kR = 0.25;
      t.bob = -0.04;
    } else if (a === "Kick") {
      t.tR = -1.48; t.kR = 0.22; t.tL = 0.14; t.kL = 0.24;
      t.chX = -0.18; t.chY = 0.28;
      t.sLx = -0.82; t.sRx = -0.52; t.eL = -1.1; t.eR = -0.9;
      t.bob = -0.02;
    } else if (a === "Block") {
      t.sLx = -1.25; t.sRx = -1.35; t.sLz = 0.25; t.sRz = -0.28;
      t.eL = -1.55; t.eR = -1.5; t.chX = 0.12;
      t.tL = -0.32; t.kL = 0.52; t.tR = -0.22; t.kR = 0.42;
      t.bob = -0.07;
    } else if (a === "Hit") {
      t.chX = -0.34; t.hdX = -0.38;
      t.sLx = -0.6; t.sRx = -0.6; t.sLz = -0.45; t.sRz = 0.45;
      t.tL = -0.25; t.kL = 0.45; t.tR = -0.15; t.kR = 0.35;
      t.bob = -0.05;
    } else if (a === "KO") {
      t.tL = -1.25; t.kL = 1.85; t.tR = -1.15; t.kR = 1.75;
      t.chX = 0.55; t.hdX = 0.45;
      t.sLx = -0.35; t.sRx = -0.35; t.eL = -0.4; t.eR = -0.4;
      t.bob = -0.38;
    } else if (a === "Victory") {
      t.sRx = -2.85; t.sRz = 0.2; t.eR = -0.2;
      t.sLx = -0.4; t.sLz = -0.25; t.eL = -0.6;
      t.chX = -0.08; t.hdX = -0.12;
    }
    // ---- smooth toward the target pose ----
    const k = 1 - Math.exp(-dt * (a === "Dodge" ? 30 : 14)),
      c = s.cur;
    const legBlend = moving ? 1 - Math.exp(-delta * 55) : k;
    for (const key of K) c[key] += (t[key] - c[key]) * (["tL", "tR", "kL", "kR", "fL", "fR"].includes(key) ? legBlend : k);
    const R = rig;
    R.lL.thigh.rotation.x = c.tL;
    R.lR.thigh.rotation.x = c.tR;
    R.lL.thigh.rotation.z = -0.035;
    R.lR.thigh.rotation.z = 0.035;
    R.lL.knee.rotation.x = c.kL;
    R.lR.knee.rotation.x = c.kR;
    R.aL.shoulder.rotation.set(c.sLx, 0, c.sLz);
    R.aR.shoulder.rotation.set(c.sRx, 0, c.sRz);
    // Scapular motion follows the arm swing without stretching the upper-arm mesh.
    R.aL.shoulder.rotation.y = -c.sLx * 0.18;
    R.aR.shoulder.rotation.y = -c.sRx * 0.18;
    R.aL.shoulder.position.y = 0.43 + Math.max(0, -c.sLx) * 0.018;
    R.aR.shoulder.position.y = 0.43 + Math.max(0, -c.sRx) * 0.018;
    R.aL.elbow.rotation.x = c.eL;
    R.aR.elbow.rotation.x = c.eR;
    R.chest.rotation.set(c.chX, c.chY, c.chZ);
    R.hips.rotation.set(0, c.hipY, c.hipZ);
    R.head.rotation.set(c.hdX, c.hdY, 0);
    R.pivot.position.y = 0.925 + c.bob - (a === "Dodge" ? Math.sin(rollProgress * PI) * 0.3 : 0);
    R.pivot.rotation.x = a === "Dodge" ? sm(rollProgress) * PI * 2 : 0;
    R.pivot.position.x = c.sway;
    // lean into turns
    const fw = world.current.tmp.set(0, 0, 1).applyQuaternion(world.current.q),
      yaw = Math.atan2(fw.x, fw.z),
      turn = Number.isNaN(s.yaw) ? 0 : Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw)) / Math.max(dt, 1e-3);
    s.yaw = yaw;
    s.bank += ((moving ? Math.max(-0.22, Math.min(0.22, turn * 0.03)) : 0) - s.bank) * Math.min(1, dt * 6);
    R.pivot.rotation.z = -s.bank;
    // ---- body weight: landing impact on a spring, and a slow shift of mass while idle ----
    if (a === "Jump") s.minVy = Math.min(s.minVy, s.vy);
    if (s.prev === "Jump" && a !== "Jump") {
      s.land.v += Math.min(10, -s.minVy) * 1.9; // harder landing = deeper crouch
      s.minVy = 0;
    }
    s.prev = a;
    s.land.v += (-170 * s.land.x - 13 * s.land.v) * dt;
    s.land.x = Math.max(-0.15, Math.min(1.2, s.land.x + s.land.v * dt));
    const L = Math.max(0, s.land.x);
    R.pivot.position.y -= L * 0.17;
    R.lL.thigh.rotation.x -= L * 0.95;
    R.lR.thigh.rotation.x -= L * 0.95;
    R.lL.knee.rotation.x += L * 1.6;
    R.lR.knee.rotation.x += L * 1.6;
    R.chest.rotation.x += L * 0.3;
    R.aL.shoulder.rotation.z -= L * 0.25;
    R.aR.shoulder.rotation.z += L * 0.25;
    R.chest.scale.set(1 + breathe * 0.01, 1 + breathe * 0.006, 1 + breathe * 0.01);
    // ankles: the foot keeps its own angle to the ground whatever the hip and knee are doing
    R.lL.foot.rotation.x = c.fL - R.lL.thigh.rotation.x - R.lL.knee.rotation.x;
    R.lR.foot.rotation.x = c.fR - R.lR.thigh.rotation.x - R.lR.knee.rotation.x;
    if (a === "Idle" || moving) {
      // Align the lowest sole with the collider's base after all pose offsets.
      R.root.updateWorldMatrix(true, true);
      const { inverse, transform, point } = R.contact;
      inverse.copy(R.root.matrixWorld).invert();
      let lowest = Infinity;
      for (const leg of [R.lL, R.lR]) {
        transform.multiplyMatrices(inverse, leg.foot.matrixWorld);
        for (const corner of R.soleCorners)
          lowest = Math.min(lowest, point.copy(corner).applyMatrix4(transform).y);
      }
      R.pivot.position.y += 0.006 - lowest;
    }
    R.root.updateWorldMatrix(true, true);
    R.contact.inverse.copy(R.root.matrixWorld).invert();
    [R.lL, R.lR].forEach((leg, index) => {
      const shadow = R.footShadows[index];
      shadow.visible = a === "Idle" || moving;
      R.contact.transform.multiplyMatrices(R.contact.inverse, leg.foot.matrixWorld);
      const ankle = R.contact.point.set(0, 0, 0.05).applyMatrix4(R.contact.transform);
      shadow.position.set(ankle.x, 0.003, ankle.z);
      shadow.material.opacity = Math.max(0, 1 - Math.max(0, ankle.y - 0.065) * 5);
      shadow.rotation.z = -c.hipY;
    });
    // door-opening reach: right arm out in front
    if (reaching) {
      const tt = (performance.now() - reach.start) / 1000;
      if (tt >= 0 && tt <= REACH_TIME) {
        const rise = Math.min(1, tt / 0.22), fall = Math.min(1, (REACH_TIME - tt) / 0.28),
          kk = Math.sin((Math.min(rise, fall) * PI) / 2);
        R.aR.shoulder.rotation.set(-1.35 * kk + c.sRx * (1 - kk), 0.18 * kk, c.sRz);
        R.aR.elbow.rotation.x = -0.25 * kk + c.eR * (1 - kk);
      }
      const at = (performance.now() - combat.attack) / 1000,
        swinging = at >= 0 && at < ATTACK_TIME;
      s.guard += ((combat.defend && !swinging ? 1 : 0) - s.guard) * (1 - Math.exp(-dt * 16));
      const mix = (from: number, to: number, w: number) => from + (to - from) * w;
      if (swinging) {
        // overhead wind-up, fast downward cut, then recover
        const w = Math.min(1, at / 0.1, (ATTACK_TIME - at) / 0.2),
          u = sm(Math.max(0, Math.min(1, (at - 0.15) / 0.13)));
        const leftAttack = combat.attackHand === "offhand";
        const attackingArm = leftAttack ? R.aL : R.aR;
        attackingArm.shoulder.rotation.set(mix(leftAttack ? c.sLx : c.sRx, -2.7 + 2.1 * u, w), 0, mix(leftAttack ? c.sLz : c.sRz, leftAttack ? -0.15 : 0.15, w));
        attackingArm.elbow.rotation.x = mix(leftAttack ? c.eL : c.eR, -1.3 + 1.15 * u, w);
        if (!(leftAttack ? R.leftSword.visible : R.sword.visible)) {
          const punch = Math.sin(Math.PI * Math.min(1, at / 0.32));
          attackingArm.shoulder.rotation.x = mix(leftAttack ? c.sLx : c.sRx, -1.55, punch);
          attackingArm.elbow.rotation.x = mix(-1.3, -0.15, punch);
        }
        R.chest.rotation.y += (leftAttack ? -1 : 1) * (0.25 - 0.55 * u) * w;
        R.chest.rotation.x += 0.12 * u * w;
      } else if (s.guard > 0.001) {
        // guard: sword raised upright across the body, off hand up, slight crouch
        const g = s.guard;
        R.aR.shoulder.rotation.set(mix(c.sRx, -1.3, g), 0, mix(c.sRz, -0.35, g));
        R.aR.elbow.rotation.x = mix(c.eR, -1.3, g);
        R.aL.shoulder.rotation.set(mix(c.sLx, -1.1, g), 0, mix(c.sLz, 0.2, g));
        R.aL.elbow.rotation.x = mix(c.eL, -1.5, g);
        R.chest.rotation.x += 0.1 * g;
      }
      const drinking = (performance.now() - combat.drink) / DRINK_TIME_MS;
      if (drinking >= 0 && drinking < 1) {
        const lift = sm(Math.min(1, drinking / 0.28)) * sm(Math.min(1, (1 - drinking) / 0.25));
        R.potion.visible = true;
        R.potionCork.visible = drinking < 0.2 || drinking > 0.85;
        drinkingArm(R.aL, lift);
        R.head.rotation.x -= 0.13 * lift;
        R.potion.rotation.x = 0;
      } else {
        R.aL.hand.rotation.set(0, 0, 0);
        R.potion.rotation.x = 0;
        R.potion.visible = isPotion(equipment?.offhand);
        R.potionCork.visible = true;
      }
      // seated: hips on the seat surface (root origin = the seat's floor), shins hang down,
      // thighs tilt up on low seats (campfire logs) so the feet stay on the ground
      const seat = seated.current;
      if (seat) {
        const hip = (seat.top - seat.base) / S + 0.09,
          lift = Math.asin(Math.max(-0.6, Math.min(0.9, (0.5 - (hip - 0.02)) / 0.43)));
        R.pivot.position.set(0, hip, 0);
        R.pivot.rotation.set(0, 0, 0);
        R.hips.rotation.set(0, 0, 0);
        for (const [leg, side] of [[R.lL, -1], [R.lR, 1]] as const) {
          leg.thigh.rotation.set(-PI / 2 - lift, 0, side * 0.12);
          leg.knee.rotation.x = PI / 2 + lift;
          leg.foot.rotation.x = 0;
        }
        // forearms resting on the thighs, a relaxed slight lean back
        R.aL.shoulder.rotation.set(-0.45, 0, -0.12);
        R.aR.shoulder.rotation.set(-0.45, 0, 0.12);
        R.aL.elbow.rotation.x = R.aR.elbow.rotation.x = -0.85;
        R.chest.rotation.set(-0.05, c.chY * 0.5, 0);
        R.footShadows.forEach((m) => (m.visible = false));
      }
    }
    // blink
    s.blink -= dt;
    const closed = s.blink < 0.12 && s.blink > 0;
    R.faceMat.map = closed ? R.closedTex : R.openTex;
    if (s.blink <= 0) s.blink = 2.5 + Math.random() * 3;
    // hair springs behind the head's motion
    s.hair.x += ((-lv.z * 0.035 - Math.max(0, s.vy) * 0.015 + Math.min(0, s.vy) * 0.02) - s.hair.x) * Math.min(1, dt * 7);
    s.hair.z += (lv.x * 0.035 - s.hair.z) * Math.min(1, dt * 7);
    R.hair.rotation.set(Math.max(-0.5, Math.min(0.5, s.hair.x)) + Math.sin(s.time * 3) * 0.015, 0, Math.max(-0.5, Math.min(0.5, s.hair.z)));
    // ---- cloth ----
    R.root.updateWorldMatrix(true, true);
    const w = world.current;
    w.inv.copy(out.matrixWorld).invert();
    for (let i = 0; i < R.colliders.length; i++) {
      const col = R.colliders[i]!;
      col.o.getWorldPosition(w.spheres[i]!.p);
      w.spheres[i]!.r = col.r * S * 1.02;
    }
    const anchorInto = (list: Vector3[], from: Object3D, outArr: Vector3[]) => {
      for (let i = 0; i < list.length; i++) {
        outArr[i]!.copy(list[i]!).applyMatrix4(from.matrixWorld);
      }
      return outArr;
    };
    // the cape trails further when running / jumping (stronger drag + flutter)
    const speed = Math.min(1, s.vel.length() / 8),
      airborne = a === "Jump" ? 1 : 0;
    R.backPlane.point.set(0, 0, -0.19).applyMatrix4(R.chest.matrixWorld);
    R.backPlane.normal.set(0, 0, -1).transformDirection(R.chest.matrixWorld);
    // Air pressure trails the hem behind movement; turns sweep it sideways.
    w.airflow.set(
      Math.sin(s.time * 1.7) * 0.65 - Math.max(-4, Math.min(4, lv.x * 0.8 + turn * 0.45)),
      speed * 0.8,
      -(1.8 + speed * 12 + airborne * 2),
    ).applyQuaternion(w.q);
    R.cape.update(dt, w.inv, anchorInto(R.capeA, R.chest, w.capeAnchors), w.spheres, s.time, {
      gravity: -9.5 - airborne * 2,
      wind: 1.2 + speed * 2.4,
      drag: 0.02,
      damp: 0.975,
      airflow: w.airflow,
    }, R.backPlane, R.chest.matrixWorld);
    R.flapF.update(dt, w.inv, anchorInto(R.flapFA, R.hips, w.flapFAnchors), w.spheres, s.time, { gravity: -9, wind: 0.5 + speed * 2, drag: 0.05, damp: 0.98 });
    R.flapB.update(dt, w.inv, anchorInto(R.flapBA, R.hips, w.flapBAnchors), w.spheres, s.time, { gravity: -9, wind: 0.5 + speed * 2, drag: 0.05, damp: 0.98 });
    R.scarf.update(dt, w.inv, anchorInto(R.scarfA, R.chest, w.scarfAnchors), w.spheres, s.time, { gravity: -7, wind: 1 + speed * 1.5, drag: 0.03, damp: 0.985 });
    if (barrier.current) {
      barrier.current.visible = (a === "Block" || s.guard > 0.12) && isShield(equipment?.offhand);
    }
  });
  return (
    <group ref={outer}>
      <mesh ref={barrier} position={[0, 1.05, 0]} visible={false}>
        <sphereGeometry args={[1.05, 22, 16]} />
        <meshStandardMaterial
          color="#60efff"
          emissive="#0ea5e9"
          emissiveIntensity={1.5}
          transparent
          opacity={0.24}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
