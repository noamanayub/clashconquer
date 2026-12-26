// The dead who guard the vaults: bare bones on the hero's skeleton, hung with rusted scraps of armour and torn
// cloth. Everything is modelled in the rest pose (root space, metres) and each piece follows a single bone, so
// a whole skeleton is four skinned meshes: bone, rust, cloth and the cold light deep in the eye holes.
import { AdditiveBlending, type BufferGeometry, Color, DoubleSide, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, Uint16BufferAttribute, Float32BufferAttribute, Vector2, Vector3 } from "three";
import { HIP_X, SHOULDER_X } from "./avatar-body";
import { G, PI, TAU, bump, clamp, grid, merged, mirrorX, mix, ramp, smoothPath, tube, type RGB, type V3 } from "./avatar-geo";
import { slice, slicePoint } from "./avatar-head";
import { canvasTexture, hash, sharedTexture, tnoise } from "./avatar-textures";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z), HEAD = 1.54;
// bone order of the hero's skeleton: hips chest head | shoulder elbow hand (L, R) | thigh knee foot (L, R)
const HIPS = 0, CHEST = 1, SKULL = 2, arm = (s: number) => (s < 0 ? 3 : 6), leg = (s: number) => (s < 0 ? 9 : 12);

/** ties a piece to one bone, or shares it with a second one below a height */
function rigid(geo: BufferGeometry, bone: number, below?: [bone: number, from: number, to: number]) {
  const p = geo.getAttribute("position"), index = new Uint16Array(p.count * 4), weight = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const share = below ? ramp(below[1], below[2], p.getY(i)) : 0;
    index[i * 4] = bone;
    index[i * 4 + 1] = below?.[0] ?? 0;
    weight[i * 4] = 1 - share;
    weight[i * 4 + 1] = share;
  }
  geo.setAttribute("skinIndex", new Uint16BufferAttribute(index, 4));
  geo.setAttribute("skinWeight", new Float32BufferAttribute(weight, 4));
  return geo;
}

const PALE: RGB = [1, 1, 1], EARTH: RGB = [0.3, 0.2, 0.12], stain = (t: number): RGB => [mix(PALE[0], EARTH[0], t), mix(PALE[1], EARTH[1], t), mix(PALE[2], EARTH[2], t)];
/** a long bone: slim in the shaft, knobbed and dirty at both ends */
const shaft = (pts: Vector3[], r: number, knob = 1.7, seg = 7, flat = 1) => {
  const path = pts.length > 2 ? smoothPath(pts, 3) : [0, 0.05, 0.28, 0.72, 0.95, 1].map((t) => pts[0]!.clone().lerp(pts[1]!, t));
  return tube(path, {
    seg, caps: false, radius: (t) => { const k = r * (1 + (knob - 1) * (bump(t, 0.2) + bump(t - 1, 0.2))) * (t <= 0 || t >= 1 ? 0.35 : 1); return [k, k * flat]; },
    shade: (t) => stain(0.35 * bump(t, 0.12) + 0.35 * bump(t - 1, 0.12)), vRep: 2,
  });
};
const knob = (at: V3, r: number, s: V3 = [1, 1, 1], dirt = 0.25) => G(new SphereGeometry(r, 8, 6), at, [0, 0, 0], s, stain(dirt));

// ---- skull, in head space ----
const EYE = { x: 0.031, y: 0.1225 };
/** how far inside the eye hole a frontal position lies: 1 in the middle, 0 at the rim */
const socket = (ax: number, y: number) => 1 - (Math.abs((ax - EYE.x) / 0.0195) ** 2.6 + Math.abs((y - EYE.y - (0.034 - ax) * 0.12) / 0.0168) ** 2.6);
const nasal = (ax: number, y: number) => 1 - ((ax / mix(0.0118, 0.0045, ramp(0.082, 0.108, y))) ** 2 + ((y - 0.0925) / 0.0165) ** 2);
function skullPoint(theta: number, y: number): { p: V3; dirt: number } {
  const [x, deep] = slicePoint(theta, slice(Math.max(y, 0.045)));
  const side = Math.sign(x) || 1, front = ramp(0.0, 0.04, deep);
  let ax = Math.abs(x) * 0.955, z = deep * 0.95 - 0.002;
  // the temples fall in behind the eyes, and the upper jaw is narrow under the cheekbones
  ax -= 0.009 * bump(y - 0.128, 0.022) * bump(z - 0.035, 0.026);
  ax = mix(ax, Math.min(ax, 0.031 + 0.012 * ramp(0.075, 0.095, y)), ramp(0.102, 0.088, y) * ramp(-0.03, 0.02, z));
  z += front * (0.0042 * bump(y - 0.1425, 0.0085) * bump(ax - 0.028, 0.026) + 0.007 * bump(ax - 0.047, 0.013) * bump(y - 0.099, 0.0095) + 0.0095 * bump(ax, 0.0075) * bump(y - 0.1125, 0.009) - 0.004 * bump(ax - 0.026, 0.01) * bump(y - 0.082, 0.009) - 0.005 * ramp(0.15, 0.2, y));
  const eye = ramp(-0.04, 0.42, socket(ax, y)) * front, nose = ramp(-0.05, 0.5, nasal(ax, y)) * front;
  z -= 0.041 * eye * (0.8 + 0.2 * bump(ax - EYE.x, 0.012)) + 0.024 * nose;
  // roots of the teeth press through the bone
  z += 0.0011 * front * bump(y - 0.0695, 0.007) * Math.cos((ax / 0.0058) * PI);
  return { p: [ax * side, y, z], dirt: Math.max(1.25 * eye, 1.25 * nose, 0.3 * ramp(0.09, 0.066, y), 0.45 * bump(y - 0.128, 0.018) * bump(z - 0.035, 0.022)) };
}
function skull() {
  const rows = [0.238, 0.234, 0.226, 0.214, 0.2, 0.186, 0.172, 0.16, 0.152], parts: BufferGeometry[] = [];
  for (let y = 0.1475; y > 0.0635; y -= 0.0031) rows.push(y);
  const cols: number[] = [0];
  for (let d = 0; d < 180; ) cols.push((d += mix(2.7, 15, ramp(40, 100, d))));
  const around = [...cols.slice(1).reverse().map((d) => -d), ...cols].map((d) => (d / cols[cols.length - 1]!) * PI), last = rows.length;
  parts.push(grid(around.length - 1, last, (_u, _w, i, j) => {
    if (j === last) return { p: [0, 0.082, 0.02], uv: [0.5, 0], c: stain(1) };
    const { p, dirt } = j ? skullPoint(around[i]!, rows[j]!) : { p: [0, 0.2375, -0.008] as V3, dirt: 0.1 };
    return { p, uv: [Math.atan2(p[0], p[2]) / TAU * 2, p[1] * 4], c: stain(clamp(dirt)).map((k) => k * (dirt > 0.9 ? 0.3 : 1)) as RGB };
  }, { flip: true, wrapU: true }));
  for (const s of [-1, 1]) {
    parts.push(tube(smoothPath([v(s * 0.036, 0.0985, 0.072), v(s * 0.0555, 0.099, 0.0665), v(s * 0.0655, 0.1005, 0.049), v(s * 0.0695, 0.103, 0.03), v(s * 0.066, 0.105, 0.002)], 3), { seg: 7, radius: (t) => [0.0085 - 0.0045 * ramp(0.25, 0.65, t), 0.0062 - 0.002 * ramp(0.2, 0.6, t)], shade: (t) => stain(0.15 + 0.3 * t), up: v(0, 1, 0) }));
    // the lower jaw stands free: a blade up to the joint, a bar round to the chin
  }
  const half = [[0.061, 0.099, 0.004], [0.0585, 0.076, 0.003], [0.054, 0.052, 0.012], [0.0425, 0.0385, 0.046], [0.0245, 0.0315, 0.077]] as V3[],
    jaw = smoothPath([...half.map(([x, y, z]) => v(-x, y, z)), v(0, 0.0285, 0.088), ...half.slice().reverse().map(([x, y, z]) => v(x, y, z))], 3);
  parts.push(tube(jaw, { seg: 8, up: v(1, 0, 0), radius: (t) => { const c = Math.abs(t - 0.5) * 2; return [0.0052 - 0.002 * ramp(0.6, 1, c), mix(0.0112, 0.0135, bump(c - 0.68, 0.2)) - 0.006 * ramp(0.86, 1, c)]; }, shade: (t) => stain(0.12 + 0.35 * Math.abs(t - 0.5) * 2), vRep: 2 }));
  for (const [row, y] of [[0, 0.0588], [1, 0.0435]] as const) for (let i = -6; i <= 6; i++) {
    if (row ? i === 3 || i === -5 : i === -2) continue; // knocked out long ago
    const a = i * 0.225, back = Math.abs(i) > 3, wide = back ? 1.3 : 1, spread = row ? 0.92 : 1, r = hash(i * 3 + row * 40);
    parts.push(G(new SphereGeometry(0.0034, 6, 4), [Math.sin(a) * 0.0285 * spread, y + r * 0.0012, 0.0595 + Math.cos(a) * 0.0335 * spread], [0, a, (r - 0.5) * 0.22], [0.86 * wide, row ? 2.1 : 2.4, wide * 0.85], [0.95 - r * 0.2, 0.84 - r * 0.24, 0.6 - r * 0.2]));
  }
  return rigid(merged(parts).translate(0, HEAD, 0), SKULL);
}

// ---- the frame ----
function frame() {
  const out: BufferGeometry[] = [], add = (bone: number, ...geos: BufferGeometry[]) => out.push(rigid(merged(geos), bone));
  const spineZ = (y: number) => -0.052 - 0.02 * bump(y - 1.32, 0.11) + 0.022 * bump(y - 1.1, 0.09) + 0.03 * ramp(1.45, 1.56, y);
  for (let i = 0; i < 20; i++) {
    const y = 0.985 + i * 0.0325, k = mix(1.15, 0.7, i / 19), z = spineZ(y);
    add(y < 0.995 ? HIPS : y > 1.535 ? SKULL : CHEST,
      G(new SphereGeometry(0.02, 8, 5), [0, y, z], [0, 0, 0], [k, 0.86, k * 0.85], stain(0.25)),
      tube([v(0, y, z - 0.012), v(0, y - 0.011, z - 0.03 * k - 0.012)], { seg: 5, caps: false, radius: () => [0.0045, 0.006], shade: () => stain(0.4) }),
      tube([v(-0.027 * k, y + 0.002, z - 0.013), v(0.027 * k, y + 0.002, z - 0.013)], { seg: 5, caps: false, radius: () => 0.0045, shade: () => stain(0.45) }));
  }
  const reach = [0.066, 0.096, 0.114, 0.125, 0.131, 0.133, 0.13, 0.122, 0.108, 0.09], ribs: BufferGeometry[] = [];
  for (const s of [-1, 1]) for (let i = 0; i < 10; i++) {
    const top = 1.452 - i * 0.0325, w = reach[i]!, far = i > 7 ? 0.55 : s < 0 && i === 4 ? 0.62 : 1, deep = mix(0.062, 0.088, ramp(0, 4, i)); // one snapped, two that never met
    ribs.push(tube(Array.from({ length: 10 }, (_, k) => {
      const t = (k / 9) * far, a = -PI / 2 + t * (PI - 0.2);
      return v(s * (0.012 + Math.cos(a) * (w - 0.012)), top - 0.052 * t - 0.03 * Math.sin(t * PI) * ramp(0, 5, i) + 0.03 * ramp(0.75, 1, t) * ramp(3, 7, i), mix(spineZ(top) - 0.008, 0.012, ramp(0, 0.5, t)) + Math.max(0, Math.sin(a)) * deep - bump(t - 0.2, 0.16) * 0.032);
    }), { seg: 5, radius: (t) => [0.0062 - 0.0014 * t, 0.0036], up: v(0, 1, 0), caps: far < 1, shade: (t) => stain(0.4 * bump(t, 0.15) + 0.15 + 0.35 * bump(t - 1, 0.1)), vRep: 3 }));
  }
  add(CHEST, ...ribs, tube(smoothPath([v(0, 1.418, 0.071), v(0, 1.34, 0.093), v(0, 1.235, 0.099)], 3), { seg: 6, radius: (t) => [0.0045, 0.0165 - 0.006 * t], up: v(0, 0, 1), shade: () => stain(0.2) }));
  for (const s of [-1, 1]) {
    add(CHEST, shaft([v(s * 0.014, 1.424, 0.07), v(s * 0.075, 1.447, 0.062), v(s * 0.135, 1.455, 0.025), v(s * 0.182, 1.449, -0.004)], 0.0062, 1.5, 6),
      // shoulder blade: a thin triangle with a raised spine
      grid(5, 5, (a, b) => ({ p: [s * mix(0.075 + 0.02 * b, 0.165 - 0.082 * b, a), 1.445 - 0.155 * b, -0.098 + 0.03 * a - 0.012 * Math.sin(a * PI) * (1 - b)], c: stain(0.2 + 0.25 * b) })),
      shaft([v(s * 0.085, 1.418, -0.106), v(s * 0.15, 1.44, -0.074), v(s * 0.186, 1.452, -0.02)], 0.0056, 1.5, 5));
    // hip bone: a flaring wing round to the front, and the ring beneath it
    add(HIPS, grid(9, 5, (a, b) => {
      const q = mix(-1.15, 0.85, a), w = mix(0.075, 0.132, b) + 0.006 * Math.sin(a * 9) * b, y = 0.918 + b * (0.085 + 0.03 * Math.sin(a * PI)) - 0.012 * a;
      return { p: [s * Math.cos(q) * w, y, Math.sin(q) * w * 0.68 - 0.012], c: stain(0.45 - 0.35 * b) };
    }),
    shaft([v(s * 0.108, 0.985, 0.052), v(s * 0.088, 0.935, 0.058), v(s * 0.045, 0.9, 0.066), v(0, 0.889, 0.066)], 0.008, 1.2, 6),
    shaft([v(s * 0.02, 0.888, 0.062), v(s * 0.05, 0.85, 0.02), v(s * 0.066, 0.86, -0.022), v(s * 0.07, 0.92, -0.03)], 0.0085, 1.3, 6),
    knob([s * 0.08, 0.915, 0.0], 0.026, [0.8, 1, 1], 0.5));
    const x = s * SHOULDER_X, hx = s * HIP_X;
    add(arm(s), knob([x - s * 0.004, 1.418, 0], 0.0215), shaft([v(x, 1.41, 0), v(x + s * 0.003, 1.28, 0.004), v(x, 1.135, 0)], 0.0092, 1.75), knob([x - s * 0.012, 1.132, 0], 0.013), knob([x + s * 0.012, 1.134, 0], 0.012));
    add(arm(s) + 1, shaft([v(x - s * 0.007, 1.142, -0.012), v(x - s * 0.012, 1.0, -0.013), v(x - s * 0.004, 0.878, -0.014)], 0.0064, 1.7, 6), shaft([v(x + s * 0.01, 1.118, 0.006), v(x + s * 0.013, 0.99, 0.011), v(x + s * 0.002, 0.878, 0.012)], 0.0062, 1.8, 6));
    add(leg(s), knob([s * 0.07, 0.918, 0], 0.0225), shaft([v(s * 0.074, 0.916, 0), v(s * 0.112, 0.888, 0), v(s * 0.106, 0.7, 0.01), v(hx, 0.5, 0)], 0.0122, 1.5, 8), knob([hx - 0.017, 0.493, -0.004], 0.0185, [1, 1, 1.2]), knob([hx + 0.017, 0.493, -0.004], 0.0185, [1, 1, 1.2]), knob([hx, 0.497, 0.031], 0.016, [1, 1.15, 0.55], 0.1));
    add(leg(s) + 1, knob([hx, 0.462, 0], 0.024, [1.25, 0.55, 1]), shaft([v(hx - s * 0.004, 0.458, 0.003), v(hx - s * 0.006, 0.27, 0.006), v(hx - s * 0.006, 0.078, 0)], 0.0112, 1.6, 8), shaft([v(hx + s * 0.026, 0.44, -0.012), v(hx + s * 0.022, 0.25, -0.01), v(hx + s * 0.02, 0.07, -0.005)], 0.0052, 1.8, 5));
    const foot: BufferGeometry[] = [knob([hx, 0.055, -0.004], 0.021, [0.9, 0.85, 1.15], 0.35), knob([hx, 0.024, -0.037], 0.022, [0.85, 0.95, 1.35], 0.4), knob([hx, 0.04, 0.032], 0.02, [1.25, 0.65, 1.1], 0.4)];
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * 0.0145 * s, big = i === 0 ? 1.5 : 1, len = 0.118 - Math.abs(i - 0.8) * 0.007;
      foot.push(shaft([v(hx - a * 0.7, 0.036, 0.04), v(hx - a * 1.05, 0.011, len)], 0.0044 * big, 1.5, 5), shaft([v(hx - a * 1.07, 0.01, len + 0.003), v(hx - a * 1.15, 0.006, len + 0.032 * (i ? 0.8 : 1))], 0.0038 * big, 1.5, 5));
    }
    add(leg(s) + 2, ...foot);
  }
  add(HIPS, G(new SphereGeometry(0.03, 8, 6), [0, 0.952, -0.066], [0.35, 0, 0], [1.2, 1.5, 0.5], stain(0.4)));
  // ---- hands closed as if round a hilt; hand space is that of avatar-parts, palm toward -x and thumb toward +z ----
  const fingers: BufferGeometry[] = [knob([0, -0.008, 0], 0.015, [0.75, 0.8, 1.35], 0.5)];
  for (let i = 0; i < 4; i++) {
    const z = 0.0265 - i * 0.0165, down = -0.4 * z, small = i === 3 ? 0.82 : 1, joints = [v(0.001, -0.016, z * 0.6), v(0.009, -0.066 + down, z), v(-0.006, -0.066 + down - 0.034 * small, z), v(-0.031, -0.066 + down - 0.032 * small, z), v(-0.0425, -0.066 + down - 0.012, z)];
    for (let k = 0; k < 4; k++) fingers.push(shaft([joints[k]!, joints[k + 1]!], (k ? 0.0037 : 0.0043) * small * (1 - k * 0.06), 1.55, 5));
  }
  const thumb = [v(-0.002, -0.014, 0.014), v(-0.017, -0.043, 0.034), v(-0.037, -0.066, 0.036), v(-0.046, -0.087, 0.026)];
  for (let k = 0; k < 3; k++) fingers.push(shaft([thumb[k]!, thumb[k + 1]!], 0.0048 - k * 0.0004, 1.5, 5));
  const right = merged(fingers), left = mirrorX(right);
  out.push(rigid(right.translate(SHOULDER_X, 0.87, 0), arm(1) + 2), rigid(left.translate(-SHOULDER_X, 0.87, 0), arm(-1) + 2));
  return out;
}

// ---- what is left of the armour and the clothes: shells with broken edges ----
const jag = (t: number, seed: number) => tnoise(t * 9, seed, 64) * 0.7 + tnoise(t * 23, seed + 5, 64) * 0.3;
/** a piece of a tube round a vertical axis, from angle a0 to a1 (0 is the front), with a torn lower edge */
const shell = (at: V3, a0: number, a1: number, y0: number, y1: number, size: (w: number) => [number, number], tear: number, seed: number, dirt = 0.25, seg = 18) =>
  grid(seg, 7, (u, w) => {
    const a = mix(a0, a1, u), y = mix(y0, y1 + tear * jag(u, seed), w), [rx, rz] = size(w), dent = 1 + 0.05 * (tnoise(u * 6, w * 4 + seed, 32) - 0.5);
    return { p: [at[0] + Math.sin(a) * rx * dent, y, at[2] + Math.cos(a) * rz * dent], uv: [u * (a1 - a0) * 0.5 + seed * 0.37, y * 4], c: 1 - dirt * w - 0.2 * bump(u, 0.05) - 0.2 * bump(u - 1, 0.05) };
  });
function rust() {
  const L = -1, R = 1, chestAt = (w: number): [number, number] => [mix(0.137, 0.148, bump(w - 0.45, 0.5)), mix(0.104, 0.122, bump(w - 0.5, 0.4))];
  return merged([
    // half a breastplate, still strapped over the left side
    rigid(shell([0, 0, 0], -1.95, 0.22, 1.415, 1.13, chestAt, 0.09, 3), CHEST),
    // a shoulder guard of two plates
    ...[0, 1].map((k) => rigid(grid(12, 5, (u, w) => {
      const a = mix(-1.5, 1.5, u), b = mix(0.1, 1.25 + 0.2 * jag(u, 7 + k), w), r = 0.077 + k * 0.007;
      return { p: [L * (SHOULDER_X + 0.004 + Math.sin(b) * Math.cos(a) * r), 1.41 - k * 0.042 + Math.cos(b) * r * 0.78, Math.sin(b) * Math.sin(a) * r], uv: [u * 1.4, w * 0.6 + k * 0.3], c: 1 - 0.4 * w };
    }), arm(L))),
    rigid(shell([R * SHOULDER_X, 0, 0], -1.2, 3.4, 1.08, 0.93, (w) => [mix(0.036, 0.03, w), mix(0.038, 0.031, w)], 0.035, 11, 0.3, 14), arm(R) + 1),
    rigid(shell([L * HIP_X, 0, 0], -1.9, 1.9, 0.45, 0.13, (w) => [mix(0.05, 0.036, w), mix(0.052, 0.04, w) + 0.006 * bump(w - 0.3, 0.3)], 0.07, 17, 0.35, 14), leg(L) + 1),
    rigid(shell([0, 0, 0], -PI, PI, 1.062, 1.018, () => [0.128, 0.094], 0.004, 23, 0.3, 26), HIPS),
    // the back half of a helmet, split over the right eye
    rigid(grid(26, 6, (u, w) => {
      const a = mix(-3.4, 0.75, u), low = 0.163 + 0.03 * jag(u, 29) + 0.03 * bump(a, 0.6) - 0.022 * bump(a + 2, 0.9), y = mix(0.2375, low, w ** 0.8), [x, z] = slicePoint(a, slice(y)), k = 1.075;
      return { p: [x * k, HEAD + 0.15 + (y - 0.15) * 1.09, (z + 0.008) * k - 0.008], uv: [u * 2.2, w], c: 1 - 0.35 * w };
    }), SKULL),
  ]);
}
function cloth() {
  const hem = 0.13;
  return merged([
    // rags of a cowl over the shoulders, the cape hangs from under them
    rigid(grid(40, 7, (u, w) => {
      const a = mix(-PI, PI, u), fold = 0.007 * Math.sin(u * TAU * 9 + w * 2) * w, drop = ramp(0.35, 1, w), torn = hem * jag(u, 41) * drop;
      return { p: [Math.sin(a) * (mix(0.066, 0.205, ramp(0, 0.6, w)) + fold), mix(1.488, 1.418, ramp(0, 0.6, w)) - 0.075 * drop - torn - 0.012 * Math.cos(a) * (1 - w), Math.cos(a) * (mix(0.066, 0.128, ramp(0, 0.6, w)) + fold) - 0.012], uv: [u * 4, w * 1.1], c: 0.95 - 0.35 * w - fold * 20 };
    }, { wrapU: true }), CHEST),
    rigid(shell([SHOULDER_X, 0, 0], -PI, PI, 1.44, 1.24, (w) => [mix(0.034, 0.054, w), mix(0.036, 0.056, w)], 0.12, 47, 0.4, 16), arm(1)),
    rigid(shell([-SHOULDER_X, 0, 0], -PI, PI, 1.115, 0.99, (w) => [mix(0.03, 0.046, w), mix(0.032, 0.046, w)], 0.09, 53, 0.4, 14), arm(-1) + 1),
    // a kilt of strips under the belt, each thigh taking its own side along
    ...[-1, 1].map((s) => rigid(shell([0, 0, 0], s < 0 ? -PI : 0, s < 0 ? 0 : PI, 1.03, 0.68, (w) => [mix(0.126, 0.158, w), mix(0.092, 0.125, w)], 0.2, 59 + s, 0.45, 18), HIPS, [leg(s), 0.98, 0.72])),
    rigid(shell([-HIP_X - 0.006, 0, 0.006], -PI, PI, 0.86, 0.6, (w) => [mix(0.05, 0.058, w), mix(0.056, 0.06, w)], 0.13, 67, 0.45, 14), leg(-1)),
  ]);
}

let PARTS: Record<SkeletonPart, BufferGeometry> | null = null;
export type SkeletonPart = "bone" | "rust" | "cloth" | "glow";
/** the four skinned meshes of a skeleton, to be bound to the hero's bones in the rest pose */
export function skeletonParts() {
  if (PARTS) return PARTS;
  const glow = merged([-1, 1].map((s) => rigid(grid(2, 2, (a, b) => ({ p: [s * EYE.x + (a - 0.5) * 0.02, HEAD + EYE.y + (b - 0.5) * 0.02, 0.0655], uv: [a, b] })), SKULL)));
  PARTS = { bone: merged([skull(), ...frame()]), rust: rust(), cloth: cloth(), glow };
  for (const geo of Object.values(PARTS)) geo.userData.final = true;
  return PARTS;
}

const S = 192;
/** colour and relief drawn from one height field, tiling */
function surface(key: string, height: (x: number, y: number) => number, colour: (h: number, x: number, y: number) => [number, number, number, number], depth: number) {
  let field: Float32Array | null = null;
  const heights = () => (field ??= Float32Array.from({ length: S * S }, (_, i) => height(i % S, (i / S) | 0)));
  const map = sharedTexture(`${key}:map`, () => canvasTexture(S, S, (g) => {
      const img = g.createImageData(S, S), h = heights();
      for (let i = 0; i < S * S; i++) img.data.set(colour(h[i]!, i % S, (i / S) | 0), i * 4);
      g.putImageData(img, 0, 0);
    })),
    normalMap = sharedTexture(`${key}:relief`, () => canvasTexture(S, S, (g) => {
      const img = g.createImageData(S, S), h = heights(), at = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)]!;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * depth, dy = (at(x, y + 1) - at(x, y - 1)) * depth, l = Math.hypot(dx, dy, 1);
        img.data.set([(-dx / l) * 127.5 + 127.5, (dy / l) * 127.5 + 127.5, 127.5 / l + 127.5, 255], (y * S + x) * 4);
      }
      g.putImageData(img, 0, 0);
    }, true, false));
  return { map, normalMap };
}
const LATTICE = new Map<number, Float32Array>();
/** tiling noise over the whole map, `per` cells across, from a table: hashing every texel took a second */
function n(x: number, y: number, per: number, seed: number) {
  let cells = LATTICE.get(per * 100 + seed);
  if (!cells) LATTICE.set(per * 100 + seed, (cells = Float32Array.from({ length: per * per }, (_, i) => hash(i * 1.37 + seed * 17))));
  const px = (x / S) * per, py = (y / S) * per, x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy),
    x1 = (x0 + 1) % per, r0 = y0 * per, r1 = ((y0 + 1) % per) * per;
  return mix(mix(cells[r0 + x0]!, cells[r0 + x1]!, sx), mix(cells[r1 + x0]!, cells[r1 + x1]!, sx), sy);
}
/** thin dark lines where two noises meet */
const crack = (x: number, y: number, per: number, seed: number) => bump(n(x, y, per, seed) - n(x, y, per, seed + 9), 0.02);

let MATS: Record<SkeletonPart, MeshStandardMaterial | MeshBasicMaterial> | null = null;
export function skeletonMaterials() {
  if (MATS) return MATS;
  const bone = surface("bone", (x, y) => 0.45 * n(x, y, 9, 1) + 0.25 * n(x, y, 31, 2) + 0.3 * n(x, y, 90, 3) - 0.55 * crack(x, y, 7, 4) * ramp(0.56, 0.66, n(x, y, 6, 6)) - 0.5 * ramp(0.78, 0.92, n(x, y, 64, 8)),
      (h) => { const t = clamp(h * 1.5 + 0.1); return [mix(92, 206, t), mix(66, 184, t), mix(40, 138, t), 255]; }, 1.7),
    iron = surface("rust", (x, y) => 0.5 * n(x, y, 12, 11) + 0.3 * n(x, y, 40, 12) + 0.2 * n(x, y, 110, 13),
      (h, x, y) => { const bare = ramp(0.56, 0.7, n(x, y, 7, 15)), hole = n(x, y, 8, 17) * 0.7 + n(x, y, 30, 18) * 0.3; return [mix(mix(84, 186, h), 126 + h * 50, bare), mix(mix(44, 104, h), 120 + h * 50, bare), mix(mix(24, 56, h), 114 + h * 50, bare), hole > 0.755 ? 0 : 255]; }, 2.4),
    rag = surface("rag", (x, y) => 0.16 * (0.5 + 0.5 * Math.sin((x * TAU) / 3)) + 0.16 * (0.5 + 0.5 * Math.sin((y * TAU) / 3)) + 0.4 * n(x, y, 14, 21) + 0.28 * n(x, y, 60, 22),
      (h, x, y) => { const dirt = n(x, y, 6, 23), hole = n(x, y, 7, 25) * 0.75 + n(x, y, 36, 26) * 0.25, k = (0.55 + 0.6 * h) * mix(1, 0.55, dirt); return [158 * k, 132 * k, 106 * k, hole > 0.71 ? 0 : 255]; }, 1.2),
    std = (maps: ReturnType<typeof surface>, roughness: number, extra: object = {}) => new MeshStandardMaterial({ ...maps, roughness, vertexColors: true, side: DoubleSide, normalScale: new Vector2(0.9, 0.9), ...extra });
  return (MATS = {
    bone: std(bone, 0.74),
    rust: std(iron, 0.78, { metalness: 0.45, alphaTest: 0.5 }),
    cloth: std(rag, 0.95, { alphaTest: 0.5 }),
    // a faint cold ember; it lights nothing
    glow: new MeshBasicMaterial({
      color: new Color("#8fcfff").multiplyScalar(0.95), transparent: true, depthWrite: false, blending: AdditiveBlending,
      map: sharedTexture("skeleton:ember", () => canvasTexture(64, 64, (g) => {
        const soft = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        for (const [at, c] of [[0, "#ffffff"], [0.14, "#9fdcff"], [0.34, "#23516e"], [1, "#000000"]] as const) soft.addColorStop(at, c);
        g.fillStyle = soft;
        g.fillRect(0, 0, 64, 64);
      }, false)),
    }),
  });
}
