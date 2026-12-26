// Everything on the shoulders, in head-bone space (metres, origin at the top of the neck, +z forward): the head of
// head-mesh.ts with its texture layout, eyes, lids and lashes, brows and hair, put together per person.
import { BufferGeometry, Color, Float32BufferAttribute, SphereGeometry, Vector3 } from "three";
import { G, PI, TAU, bump, clamp, colorize, grid, merged, mirrorX, mix, ramp, type V3 } from "./avatar-geo";
import { simplified } from "./avatar-lod";
import { canvasTexture, hash, sharedTexture } from "./avatar-textures";
import { shapeKey, shapeOf, type FaceLook, type FaceShape } from "./face-looks";
import { EYE, TOP, baseGeometry, compact, curve, eyePlace, frontTheta, headPoint, personGeometry, slice, slicePoint, upperLid, warpHead, type Slice } from "./head-mesh";
import { buildHair, type HairParts } from "./head-hair";

export { faceSurface, faceTexture } from "./face-paint";

export { EYE, frontTheta, headPoint, slice, slicePoint } from "./head-mesh";
/** how far the temples draw in behind the corner of the brow, as a share of the width */
export const temple = (theta: number, Y: number) => 0.085 * bump(Math.abs(theta) - 1.02, 0.34) * ramp(0.108, 0.142, Y) * ramp(0.232, 0.185, Y);
function headNormal(theta: number, Y: number) {
  const e = 1e-3, a = headPoint(theta + e, Y), b = headPoint(theta - e, Y), c = headPoint(theta, Y + e), d = headPoint(theta, Y - e),
    n = new Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2]).cross(new Vector3(c[0] - d[0], c[1] - d[1], c[2] - d[2]));
  return n.lengthSq() < 1e-14 ? n.set(0, 1, 0) : n.normalize();
}
// ---- texture layout: the face fills most of it, the back of the head is squeezed into the sides ----
const SIDE = 1.25, SHARE = 0.64;
/** angle around the head to -1..1 across the texture, and back */
export const wrap = (phi: number) => { const a = Math.abs(phi); return Math.sign(phi) * (a < SIDE ? (a / SIDE) * SHARE : SHARE + ((a - SIDE) / (PI - SIDE)) * (1 - SHARE)); },
  unwrap = (u: number) => { const a = Math.abs(u); return Math.sign(u) * (a < SHARE ? (a / SHARE) * SIDE : SIDE + ((a - SHARE) / (1 - SHARE)) * (PI - SIDE)); };
/** heights up the texture: the face in even steps, all below the chin in the lowest strip */
const LOWEST = -0.07, CHIN = 0.09;
export const rowOf = (Y: number) => (Y < 0 ? CHIN * (1 - Math.max(Y, LOWEST) / LOWEST) : CHIN + ((1 - CHIN) * Y) / 0.252),
  heightAt = (v: number) => (v < CHIN ? LOWEST * (1 - v / CHIN) : ((v - CHIN) / (1 - CHIN)) * 0.252);
/** direction of a point of a slice; under the jaw, where slices lie in front of the neck, seen from inside the slice */
export const around = (x: number, z: number, s: Slice) => Math.atan2(x, z - Math.max(0, Math.min(s.c, s.c - s.b + 0.03)));
export function faceUV(theta: number, Y: number): [number, number] {
  const s = slice(Y), [x, z] = slicePoint(theta, s);
  return [0.5 + 0.5 * wrap(around(x, z, s)), rowOf(Y)];
}
/** how far the front of the face stands out of the plain skull */
export function relief(X: number, Y: number) {
  const s = slice(Y), theta = frontTheta(X, Y);
  return headPoint(theta, Y)[2] - slicePoint(theta, s)[1];
}

// ---- eyes ----
function eyeGeometry() {
  const g = new SphereGeometry(EYE.r, 24, 18), p = g.getAttribute("position"), uv = g.getAttribute("uv");
  // the texture is the eye seen from the front
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / (2 * EYE.r), 0.5 + p.getY(i) / (2 * EYE.r));
  return colorize(g);
}
/** edge of the +x upper lid from the nose outward, seen from the middle of the ball */
const EDGE = upperLid().map(([x, y]) => [x - EYE.x, y - EYE.y] as const);
const edgeAt = (x: number) => { let i = 1; while (i < EDGE.length - 1 && EDGE[i]![0] < x) i++; const [a, b] = [EDGE[i - 1]!, EDGE[i]!]; return mix(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0]))); };
/** upper eyelid of the +x eye: hidden behind the real one until it rotates down over the eye */
function lidGeometry() {
  const rl = EYE.r + 0.0003,
    margin = (t: number) => { const x = 0.0008 + 0.0146 * t, y = edgeAt(x) - 0.0002; return new Vector3(x, y, Math.sqrt(Math.max(1e-8, rl * rl - x * x - y * y))); },
    shell = grid(14, 6, (u, v) => {
      const e = margin(u * 2 - 1), a = -v * 0.72;
      return {
        p: [e.x, e.y * Math.cos(a) - e.z * Math.sin(a), e.y * Math.sin(a) + e.z * Math.cos(a)],
        c: v === 0 ? [0.2, 0.14, 0.13] : v < 0.2 ? [0.6, 0.44, 0.4] : [mix(0.72, 0.62, v), mix(0.55, 0.43, v), mix(0.48, 0.36, v)],
      };
    }),
    lashes: BufferGeometry[] = [];
  for (let i = 0; i < 19; i++) {
    const t = -0.8 + (i / 18) * 1.76, root = margin(t), n = root.clone().normalize(),
      len = 0.0068 * (0.55 + 0.45 * Math.max(0, 1 - t * t) + 0.25 * clamp(t)),
      mid = root.clone().addScaledVector(n, len * 0.55).add(new Vector3(t * 0.0005, -0.0005, 0)),
      tip = root.clone().addScaledVector(n, len).add(new Vector3(t * 0.0016, 0.0013, 0)),
      pts = [root, mid, tip], width = [0.00032, 0.0002, 0.00003];
    lashes.push(grid(1, 2, (u, _v, _i, j) => ({ p: [pts[j].x + (u - 0.5) * 2 * width[j], pts[j].y, pts[j].z], c: 0.03 })));
  }
  return merged([shell, ...lashes]);
}

// ---- eyebrows: individual hairs laid along the brow ridge ----
/** thickness, arch and tilt when nobody in particular is meant */
const PLAIN_BROW: V3 = [1, 0.4, 0];
export const browMid = (q: number, [, arch, tilt]: V3 = PLAIN_BROW) => [mix(0.0095, 0.0535, q), 0.1342 + (0.0026 + arch * 0.0034) * Math.sin(q * PI * 0.85) - 0.0022 * q * q + tilt * 0.0014 * (q - 0.4)] as const,
  browThick = (q: number, [thick]: V3 = PLAIN_BROW) => mix(0.0056, 0.0026, q ** 1.3) * thick;
function browGeometry(brow: V3) {
  const hairs: BufferGeometry[] = [];
  let id = 0;
  for (const side of [-1, 1])
    for (const row of [-0.36, 0, 0.36])
      for (let i = 0; i < 20; i++) {
        const r = (k: number) => hash(++id * 5.3 + k * 13.1),
          q = clamp((i + r(1) * 0.9) / 20), [X, by] = browMid(q, brow), Y = by + (row + (r(2) - 0.5) * 0.3) * browThick(q, brow),
          ang = mix(1.05, 0.02, q ** 0.6) - row * 0.5 + (r(3) - 0.5) * 0.22, len = 0.0066 * (1 - 0.35 * q) * (0.8 + 0.4 * r(4)),
          dx = Math.cos(ang) * len, dy = Math.sin(ang) * len, nx = -Math.sin(ang) * 0.00026, ny = Math.cos(ang) * 0.00026,
          lift = (px: number, py: number, off: number): V3 => {
            const th = frontTheta(side * px, py), p = headPoint(th, py), n = headNormal(th, py);
            return [p[0] + n.x * off, p[1] + n.y * off, p[2] + n.z * off];
          },
          a = lift(X - dx * 0.4 + nx, Y - dy * 0.4 + ny, 0.0002), b = lift(X - dx * 0.4 - nx, Y - dy * 0.4 - ny, 0.0002), c = lift(X + dx * 0.6, Y + dy * 0.6, 0.0009),
          shade = 0.75 + 0.5 * r(5);
        hairs.push(grid(1, 1, (u, v) => ({ p: v ? c : u ? b : a, c: shade })));
      }
  return merged(hairs);
}

export interface HeadParts {
  face: BufferGeometry;
  /** ears and the dark flesh behind the eye corners */
  flesh: BufferGeometry;
  eye: BufferGeometry;
  lid: [BufferGeometry, BufferGeometry];
  brows: BufferGeometry;
  scalp: BufferGeometry;
  layers: BufferGeometry;
  locks: BufferGeometry;
  /** centre of the +x eye, and the scale of eye and lids */
  eyeAt: V3;
  eyeScale: number;
}
const once = <T,>(make: () => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};
const EYEBALL = once(eyeGeometry), LID = once(lidGeometry),
  // everybody shares these triangles; only the points move from one person to the next (an ear is all rims: thinned further, it glints)
  FACE = [false, true].map((far) => once(() => compact(simplified(baseGeometry(faceUV, false), far)))), EARS = [false, true].map((far) => once(() => { const ears = baseGeometry(faceUV, true); return compact(far ? simplified(ears, false) : ears); })),
  // the wet corner of the eye, and the dark flesh round the ball
  SOCKET = once(() => merged([-1, 1].flatMap((s) => [
    G(new SphereGeometry(1, 8, 6), [s * 0.0186, 0.1146, 0.0812], [0, 0, 0], [0.0042, 0.0027, 0.0048], [0.86, 0.5, 0.46]),
    G(new SphereGeometry(EYE.r + 0.0002, 12, 8), [s * EYE.x, EYE.y, EYE.z - 0.0025], [0, 0, 0], [1.02, 0.9, 1], [0.5, 0.26, 0.23]),
  ]))),
  HAIR = new Map<string, HairParts>(), PARTS = new Map<string, HeadParts>();

/**
 * A copy of a head geometry bent into face `s`. Triangles, uvs and colours stay shared with the original;
 * normals turn with the surface (hair keeps its soft ones). Geometry marked `final` must not be simplified again.
 */
export function warpGeometry(source: BufferGeometry, s: FaceShape, kind: "skin" | "hair" = "skin") {
  const p = source.getAttribute("position"), n = source.getAttribute("normal"), pos = new Float32Array(p.count * 3), nor = new Float32Array(kind === "hair" ? 0 : p.count * 3),
    a: V3 = [0, 0, 0], b: V3 = [0, 0, 0], t = new Vector3(), u = new Vector3(), v = new Vector3(), e = 4e-4;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    warpHead(x, y, z, s, a);
    pos.set(a, i * 3);
    if (kind === "hair") continue;
    v.fromBufferAttribute(n, i);
    // two steps along the skin, before and after
    t.set(v.y, v.z, v.x).cross(v).normalize();
    u.crossVectors(v, t).normalize();
    warpHead(x + t.x * e, y + t.y * e, z + t.z * e, s, b);
    t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    warpHead(x + u.x * e, y + u.y * e, z + u.z * e, s, b);
    t.cross(u.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])).normalize();
    if (!(t.lengthSq() > 0.5)) t.copy(v);
    else if (t.dot(v) < 0) t.negate();
    nor.set([t.x, t.y, t.z], i * 3);
  }
  const out = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) out.setAttribute(name, attribute);
  out.setAttribute("position", new Float32BufferAttribute(pos, 3));
  if (kind !== "hair") out.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  out.setIndex(source.index);
  out.userData.final = true;
  return out;
}

/** heads are drawn a little larger than they are modelled */
export const HEAD_SIZE = 1.03;
const NECKS = new Map<string, BufferGeometry>();
const PLAIN_MAN = shapeOf(), PLAIN_WOMAN: FaceShape = { ...PLAIN_MAN, female: true };
/** the neck of the body made to meet the head of this person, and as thick as the body under it (`thick`) asks for; `woman` when it was modelled on a woman, as clothes never are */
export function neckGeometry(neck: BufferGeometry, look: FaceLook, thick = 1, woman = false) {
  const s = shapeOf(look), key = `${neck.uuid}|${shapeKey(look)}|${thick}`, was: V3 = [0, 0, 0], is: V3 = [0, 0, 0];
  let g = NECKS.get(key);
  if (!g) {
    NECKS.set(key, (g = neck.clone()));
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      // bare arms and shoulders can be part of the same piece, or meet it: only the neck changes
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), trunk = ramp(0.088, 0.062, Math.abs(x)), w = mix(1, thick, ramp(1.47, 1.505, y) * ramp(1.56, 1.51, y) * trunk), k = ramp(1.47, 1.54, y) * trunk, X = x / HEAD_SIZE, Y = (y - 1.54) / HEAD_SIZE, Z = (z - 0.005) / HEAD_SIZE;
      warpHead(X, Y, Z, woman ? PLAIN_WOMAN : PLAIN_MAN, was);
      warpHead(X, Y, Z, s, is);
      p.setXYZ(i, x * w + (is[0] - was[0]) * k, y + (is[1] - was[1]) * k, (z + 0.0135) * w - 0.0135 + (is[2] - was[2]) * k);
    }
  }
  return g;
}

/** the head of one person; without a look, the plain head. `far` drops the triangles nobody sees on villagers. */
export function headParts(look?: FaceLook, far = false): HeadParts {
  const style = look?.hair ?? "swept", beard = look?.beard ?? "none", brow = (look?.brow ?? PLAIN_BROW).map((b) => Math.round(b * 3) / 3) as V3,
    key = `${shapeKey(look)}|${style}|${beard}|${brow}|${far}`, known = PARTS.get(key);
  if (known) return known;
  const s = shapeOf(look), place = eyePlace(s), cut = `${style}|${beard === "stubble" ? "none" : beard}|${s.female}`;
  let hair = HAIR.get(cut);
  if (!hair) HAIR.set(cut, (hair = buildHair(style, beard, s.female, { point: headPoint, normal: headNormal, slice, temple, curve, top: TOP })));
  // people who share a skull share its geometry
  const skull = shapeKey(look),
    bare = [...PARTS].find(([k]) => k.startsWith(`${skull}|`) && k.endsWith(`|${far}`))?.[1],
    lid = simplified(LID(), far);
  const parts: HeadParts = {
    face: bare?.face ?? personGeometry(FACE[+far]!(), s),
    flesh: bare?.flesh ?? merged([personGeometry(EARS[+far]!(), s), warpGeometry(SOCKET(), s)]),
    eye: simplified(EYEBALL(), far),
    lid: bare?.lid ?? [mirrorX(lid), lid],
    brows: warpGeometry(browGeometry(brow), s, "hair"),
    scalp: warpGeometry(hair.scalp, s, "hair"),
    layers: warpGeometry(hair.layers, s, "hair"),
    locks: warpGeometry(hair.locks, s, "hair"),
    eyeAt: place.at,
    eyeScale: place.scale,
  };
  parts.flesh.userData.final = true;
  PARTS.set(key, parts);
  return parts;
}

// ---- painted textures ----
const FW = 1024, FH = 512, FS = FW / 2048;
const css = (c: Color, a = 1) => {
  const h = c.getHex();
  return `rgba(${h >> 16},${(h >> 8) & 255},${h & 255},${a})`;
};
type XY = [number, number];
/** an eyeball seen from the front: moist, slightly bloodshot white, fibrous iris, deep pupil */
export function eyeTexture(irisHex: string) {
  return sharedTexture(`eye:${irisHex}`, () =>
    canvasTexture(
      256,
      256,
      (g) => {
        const C = 128, R = (0.0061 / EYE.r) * 128, iris = new Color(irisHex),
          white = g.createRadialGradient(C, C, R, C, C, 128);
        white.addColorStop(0, "#aca098");
        white.addColorStop(0.4, "#95857b");
        white.addColorStop(0.75, "#76564d");
        white.addColorStop(1, "#6d443c");
        g.fillStyle = white;
        g.fillRect(0, 0, 256, 256);
        g.lineCap = "round";
        const disc = g.createRadialGradient(C, C, R * 0.28, C, C, R * 1.08);
        disc.addColorStop(0, css(iris.clone().multiplyScalar(0.85).lerp(new Color("#b98a4c"), 0.3)));
        disc.addColorStop(0.46, css(iris.clone().multiplyScalar(0.8)));
        disc.addColorStop(0.84, css(iris.clone().multiplyScalar(0.38)));
        disc.addColorStop(0.95, css(iris.clone().multiplyScalar(0.1)));
        disc.addColorStop(1, css(iris.clone().multiplyScalar(0.1), 0));
        g.fillStyle = disc;
        g.beginPath();
        g.arc(C, C, R * 1.08, 0, TAU);
        g.fill();
        // Batched luminous iris fibres
        g.lineWidth = 1.0;
        for (const bright of [true, false]) {
          g.strokeStyle = bright
            ? css(iris.clone().lerp(new Color("#fff8e6"), 0.4), 0.26)
            : css(iris.clone().multiplyScalar(0.24), 0.3);
          g.beginPath();
          for (let i = 0; i < 120; i++) {
            if ((hash(i * 3.7) > 0.5) !== bright) continue;
            const a = (i / 120) * TAU + hash(i) * 0.03;
            g.moveTo(C + Math.cos(a) * R * 0.35, C + Math.sin(a) * R * 0.35);
            g.lineTo(C + Math.cos(a) * R * (0.72 + 0.22 * hash(i * 8.3)), C + Math.sin(a) * R * (0.72 + 0.22 * hash(i * 8.3)));
          }
          g.stroke();
        }
        // threads of blood run in from the corners
        g.strokeStyle = "rgba(150,40,34,0.2)";
        g.beginPath();
        for (let i = 0; i < 26; i++) {
          const a = (i & 1 ? PI : 0) + (hash(i * 2.3) - 0.5) * 1.3, far = 118 - hash(i) * 10, near = R * (1.2 + hash(i * 5.1) * 0.6), bend = (hash(i * 9.7) - 0.5) * 0.24;
          g.moveTo(C + Math.cos(a) * far, C + Math.sin(a) * far);
          g.quadraticCurveTo(C + Math.cos(a + bend) * (far + near) * 0.5, C + Math.sin(a + bend) * (far + near) * 0.5, C + Math.cos(a - bend * 0.4) * near, C + Math.sin(a - bend * 0.4) * near);
        }
        g.stroke();
        const pupil = g.createRadialGradient(C, C, R * 0.28, C, C, R * 0.38);
        pupil.addColorStop(0, "#050406");
        pupil.addColorStop(1, "rgba(5,4,6,0)");
        g.fillStyle = pupil;
        g.beginPath();
        g.arc(C, C, R * 0.38, 0, TAU);
        g.fill();
        // Upper lid soft shadow
        const lid = g.createLinearGradient(0, 76, 0, 136);
        lid.addColorStop(0, "rgba(20,8,6,0.85)");
        lid.addColorStop(0.4, "rgba(20,8,6,0.62)");
        lid.addColorStop(0.7, "rgba(20,8,6,0.22)");
        lid.addColorStop(1, "rgba(24,9,7,0)");
        g.fillStyle = lid;
        g.fillRect(0, 0, 256, 136);
        // a hint of light in the wet surface; the real highlight comes from the sky
        g.fillStyle = "rgba(255,253,245,0.35)";
        g.beginPath();
        g.ellipse(C - R * 0.28, C - R * 0.3, R * 0.13, R * 0.1, -0.45, 0, TAU);
        g.fill();
      },
      false,
    ),
  );
}

/** Skull face map for skeleton guardians: hollowed eye sockets, nasal cavity, bone sutures, and teeth */
export function skeletonFaceTexture(boneHex = "#dcd2b4") {
  return sharedTexture(`skeleton-face:${boneHex}`, () =>
    canvasTexture(
      FW,
      FH,
      (g) => {
        const bone = new Color(boneHex),
          hollow = new Color("#191412"),
          crease = new Color("#5e5344"),
          px = (X: number, Y: number): XY => {
            const [u, v] = faceUV(frontTheta(X, Y), Y);
            return [u * FW, (1 - v) * FH];
          },
          both = (fn: (s: number) => void) => {
            fn(-1);
            fn(1);
          };

        g.fillStyle = css(bone);
        g.fillRect(0, 0, FW, FH);

        // Weathered bone mottling and temple/cheek hollows
        for (let i = 0; i < 220; i++) {
          const x = hash(i * 4.7) * FW,
            y = hash(i * 9.1) * FH,
            r = (3 + hash(i * 2.3) * 8) * FS;
          g.fillStyle = css(i % 2 === 0 ? crease : bone.clone().multiplyScalar(0.86), 0.12);
          g.beginPath();
          g.arc(x, y, r, 0, TAU);
          g.fill();
        }
        both((s) => {
          const [cx, cy] = px(s * 0.044, 0.066);
          const gr = g.createRadialGradient(cx, cy, 2, cx, cy, 26 * FS);
          gr.addColorStop(0, css(hollow, 0.55));
          gr.addColorStop(1, css(hollow, 0));
          g.fillStyle = gr;
          g.beginPath();
          g.arc(cx, cy, 26 * FS, 0, TAU);
          g.fill();
        });

        // Deep dark eye sockets + cut-out eye openings so glowing red eyes sit inside sockets
        both((s) => {
          const [ex, ey] = px(s * EYE.x, EYE.y);
          const gr = g.createRadialGradient(ex, ey, 6 * FS, ex, ey, 24 * FS);
          gr.addColorStop(0, css(hollow, 0.98));
          gr.addColorStop(0.65, css(hollow, 0.85));
          gr.addColorStop(1, css(hollow, 0));
          g.fillStyle = gr;
          g.beginPath();
          g.arc(ex, ey, 24 * FS, 0, TAU);
          g.fill();

          g.globalCompositeOperation = "destination-out";
          g.fillStyle = "#000";
          g.beginPath();
          g.ellipse(ex, ey, 11 * FS, 9 * FS, 0, 0, TAU);
          g.fill();
          g.globalCompositeOperation = "source-over";
        });

        // Inverted-heart nasal cavity
        const [nx, ny] = px(0, 0.082);
        g.fillStyle = css(hollow, 0.94);
        g.beginPath();
        g.moveTo(nx, ny - 14 * FS);
        g.lineTo(nx + 9 * FS, ny + 8 * FS);
        g.lineTo(nx, ny + 5 * FS);
        g.lineTo(nx - 9 * FS, ny + 8 * FS);
        g.closePath();
        g.fill();

        // Exposed skeletal teeth grin
        const [mx, my] = px(0, 0.045);
        g.fillStyle = css(hollow, 0.92);
        g.fillRect(mx - 28 * FS, my - 5 * FS, 56 * FS, 12 * FS);
        g.fillStyle = css(bone.clone().lerp(new Color("#fff9ea"), 0.35));
        for (let t = -4; t <= 4; t++) {
          g.fillRect(mx + t * 5.8 * FS - 2.1 * FS, my - 4 * FS, 4.2 * FS, 10 * FS);
        }
      },
      false,
    ),
  );
}
