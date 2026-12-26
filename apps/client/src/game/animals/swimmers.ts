// Fish, dolphins, rays and turtles: one mesh for each species, drawn once for all of them, that bends in the vertex shader.
import { BufferAttribute, type BufferGeometry, Color, DoubleSide, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, SphereGeometry } from "three";
import { clamp, G, grid, merged, mix, ramp, TAU, type RGB, type V3 } from "../avatar-geo";

const tint = (hex: string) => new Color(hex).toArray() as RGB;
const blend = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
/** a smooth value for t along [t, value] pairs */
const curve = (keys: readonly (readonly [number, number])[], t: number) => { let i = 0; while (i < keys.length - 2 && t > keys[i + 1]![0]) i++; const [t0, a] = keys[i]!, [t1, b] = keys[i + 1]!, u = clamp((t - t0) / (t1 - t0)); return mix(a, b, u * u * (3 - 2 * u) * 0.5 + u * 0.5); };
const noise = (x: number, y: number) => Math.sin(x * 12.7 + Math.sin(y * 7.1) * 1.9) * Math.sin(y * 11.3 + Math.sin(x * 5.3) * 2.3);

/** what the water does to a point: sideways, up and down, how late in the beat, how much of it is scales */
type Swim = readonly [side: number, lift: number, late: number, scales: number];
function swims(geo: BufferGeometry, how: (x: number, y: number, z: number) => Swim) {
  const p = geo.getAttribute("position"), out = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) out.set(how(p.getX(i), p.getY(i), p.getZ(i)), i * 4);
  geo.setAttribute("aSwim", new BufferAttribute(out, 4));
  return geo;
}
type Profile = readonly (readonly [t: number, up: number, down: number, half: number])[];
interface Body { long: number; rings: Profile; around?: number; steps?: number; color: (t: number, up: number, angle: number) => RGB }
/** a closed body of ovals, nose at +z; `up` and `down` are measured from its middle line */
function trunk({ long, rings, around = 16, steps = 26, color }: Body) {
  const at = (n: 1 | 2 | 3) => rings.map((r) => [r[0], r[n]] as const), up = at(1), down = at(2), half = at(3);
  return grid(around, steps, (u, w) => {
    const t = w ** 1.15, a = u * TAU, c = Math.cos(a), s = Math.sin(a);
    return { p: [s * curve(half, t), c * (c > 0 ? curve(up, t) : curve(down, t)), long * (0.5 - t)] as V3, uv: [u * 2, t * 2], c: color(t, c, a) };
  }, { wrapU: true });
}
/** a flat fin with a thick root: `front` and `back` edges from root to tip, each [along, out, side] */
function blade(front: readonly V3[], back: readonly V3[], thick: number, color: (s: number, c: number, top: boolean) => RGB, cols = 8) {
  const rows = (front.length - 1) * 3, point = (list: readonly V3[], s: number): V3 => { const f = s * (list.length - 1), i = Math.min(list.length - 2, Math.floor(f)), u = f - i, k = (n: number) => list[clamp(n, 0, list.length - 1)]!; return [0, 1, 2].map((d) => { const a = k(i - 1)[d]!, b = k(i)[d]!, c = k(i + 1)[d]!, e = k(i + 2)[d]!; return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - e + u * (3 * (b - c) + e - a))); }) as V3; };
  const a0 = point(front, 0), b0 = point(back, 0), a1 = point(front, 1), e1: V3 = [b0[0] - a0[0], b0[1] - a0[1], b0[2] - a0[2]], e2: V3 = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]];
  const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1;
  // round the front edge and back again, like the section of a wing
  return grid(cols * 2, rows, (u, s) => {
    const top = u < 0.5, c = top ? 1 - u * 2 : u * 2 - 1, f = point(front, s), b = point(back, s), t = (top ? 1 : -1) * thick * (1 - s * 0.85) * Math.sqrt(Math.max(0, c)) * (1 - c) * 2.2;
    return { p: [0, 1, 2].map((d) => mix(f[d]!, b[d]!, c) + (n[d]! / l) * t) as V3, uv: [c, s], c: color(s, c, top) };
  });
}
const pair = (make: (side: 1 | -1) => BufferGeometry) => [make(1), make(-1)];
const ball = (at: V3, size: V3, shade: RGB, turn: V3 = [0, 0, 0], detail = 10) => G(new SphereGeometry(1, detail, Math.ceil(detail * 0.7)), at, turn, size, shade);
const eyes = (x: number, y: number, z: number, r: number, iris: RGB) => pair((s) => merged([ball([s * x, y, z], [r * 0.5, r, r], iris), ball([s * (x + r * 0.26), y, z], [r * 0.36, r * 0.62, r * 0.62], [0.006, 0.006, 0.008])]));

interface FishLook { deep: number; wide: number; fork: number; back: RGB; side: RGB; belly: RGB; fin: RGB; tail: RGB; iris: RGB; dorsal: readonly [from: number, to: number, high: number]; mark: (t: number, up: number, c: RGB, x: number) => RGB; blunt?: number }
/** half a metre long, like the ones that swam here before */
function fish({ deep, wide, fork, back, side, belly, fin, tail, iris, dorsal, mark, blunt = 0 }: FishLook) {
  const L = 0.54, D = L * deep, W = L * wide, rings: Profile = [[0, 0.004, 0.004, 0.003], [0.03, D * (0.26 + blunt), D * (0.24 + blunt), W * 0.36], [0.1, D * (0.52 + blunt), D * (0.5 + blunt), W * 0.7], [0.22, D * 0.86, D * 0.84, W * 0.97], [0.38, D, D, W], [0.55, D * 0.88, D * 0.86, W * 0.86], [0.72, D * 0.53, D * 0.5, W * 0.52], [0.86, D * 0.25, D * 0.24, W * 0.24], [0.95, D * 0.2, D * 0.2, W * 0.1], [1, D * 0.2, D * 0.2, W * 0.02]];
  const top = (t: number) => curve(rings.map((r) => [r[0], r[1]] as const), t), low = (t: number) => -curve(rings.map((r) => [r[0], r[2]] as const), t), z = (t: number) => L * (0.5 - t), rays = (c: RGB) => (s: number, u: number): RGB => { const k = (0.72 + 0.28 * Math.cos(u * 40)) * (1.08 - s * 0.3); return [c[0] * k, c[1] * k, c[2] * k]; };
  const color = (t: number, up: number, a: number): RGB => {
    let c = up > 0 ? blend(side, back, ramp(0.25, 0.85, up)) : blend(side, belly, ramp(0.2, 0.8, -up));
    c = mark(t, up, c, Math.sin(a) > 0 ? t : t + 3.7);
    const gill = Math.exp(-(((t - 0.2 + 0.035 * up * up) / 0.007) ** 2)) * (Math.abs(up) < 0.8 ? 0.6 : 0), mouth = t < 0.05 && Math.abs(up + 0.18) < 0.12 ? 0.6 : 0, k = 1 - Math.max(gill, mouth);
    return [c[0] * k, c[1] * k, c[2] * k];
  };
  const [d0, d1, dh] = dorsal, h = L * dh, body = trunk({ long: L, rings, color, around: 20, steps: 34 }), flat = 0.0035, T = D * 0.2, f = L * 0.2;
  const all = merged([
    body, ...eyes(W * 0.72, D * 0.2, z(0.095), L * 0.021, iris),
    blade([[0, top(d0) - 0.004, z(d0)], [0, top(d0 + 0.05) + h, z(d0 + 0.08)], [0, top(d0 + 0.16) + h * 1.05, z(d0 + 0.2)]], [[0, top(d1) - 0.004, z(d1)], [0, top(d1) + h * 0.35, z(d1 + 0.01)], [0, top(d1) + h * 0.5, z(d1 + 0.02)]], flat, rays(fin), 10),
    blade([[0, low(0.6) + 0.004, z(0.6)], [0, low(0.62) - h * 0.55, z(0.67)], [0, low(0.64) - h * 0.9, z(0.73)]], [[0, low(0.76) + 0.004, z(0.76)], [0, low(0.76) - h * 0.25, z(0.77)], [0, low(0.76) - h * 0.45, z(0.79)]], flat, rays(fin)),
    ...pair((s) => blade([[s * T * 0.02, s * T, z(0.97)], [0, s * (T + f * 0.55), z(1.08)], [0, s * (T + f), z(1.16 + fork * 0.1)]], [[0, 0, z(1.1 - fork * 0.03)], [0, s * (T + f * 0.34), z(1.17 - fork * 0.07)], [0, s * (T + f * 0.97), z(1.2 + fork * 0.08)]], flat, rays(tail), 9)),
    ...pair((s) => blade([[s * W * 0.88, -D * 0.2, z(0.235)], [s * (W + L * 0.055), -D * 0.28, z(0.31)], [s * (W + L * 0.09), -D * 0.42, z(0.38)]], [[s * W * 0.9, -D * 0.42, z(0.26)], [s * (W + L * 0.02), -D * 0.5, z(0.34)], [s * (W + L * 0.07), -D * 0.52, z(0.4)]], flat, rays(fin), 6)),
    ...pair((s) => blade([[s * W * 0.45, low(0.42) + D * 0.12, z(0.4)], [s * W * 0.7, low(0.44) - h * 0.45, z(0.49)]], [[s * W * 0.4, low(0.46) + D * 0.08, z(0.47)], [s * W * 0.6, low(0.48) - h * 0.35, z(0.53)]], flat, rays(fin), 5)),
  ]);
  // the head leads, the tail follows a little later and swings furthest
  return swims(all, (x, y, zed) => { const t = 0.5 - zed / L; return [0.012 + 0.075 * Math.max(0, t - 0.15) ** 1.7, 0, t * 3.4, t > 0.2 && t < 0.97 && Math.abs(x) > W * 0.14 && y < top(clamp(t)) && y > low(clamp(t)) ? 1 : 0]; });
}

const HEAVY = tint("#33424e");
function dolphin() {
  const back = tint("#4c5a68"), side = tint("#7f8d99"), belly = tint("#dcdfdf"), L = 2.7, z = (t: number) => L * (0.5 - t);
  const rings: Profile = [[0, 0.012, 0.012, 0.012], [0.02, 0.036, 0.036, 0.046], [0.075, 0.045, 0.05, 0.056], [0.1, 0.085, 0.075, 0.08], [0.125, 0.165, 0.1, 0.13], [0.17, 0.225, 0.15, 0.185], [0.28, 0.27, 0.235, 0.25], [0.42, 0.29, 0.265, 0.27], [0.56, 0.255, 0.23, 0.225], [0.7, 0.19, 0.17, 0.14], [0.83, 0.12, 0.11, 0.07], [0.93, 0.075, 0.07, 0.036], [1, 0.03, 0.03, 0.02]];
  const plain = (c: RGB) => (s: number): RGB => blend(c, HEAVY, s * 0.35);
  const all = merged([
    trunk({ long: L, rings, around: 24, steps: 46, color: (t, up) => {
      // a dark cape over the back, a pale blaze on the flank, a white belly; the line of the mouth runs up to the eye
      const cape = ramp(0.28, 0.5, up - 0.3 * Math.sin(t * 5.2) + 0.1), under = ramp(0.35, 0.6, -up + (t > 0.62 ? -(t - 0.62) * 2.4 : 0)), mouth = t > 0.012 && t < 0.15 ? Math.exp(-(((up + 0.12 - Math.max(0, t - 0.09) * 3.4) / 0.07) ** 2)) * 0.6 : 0, k = 1 - mouth, c = blend(blend(side, back, cape), belly, under);
      return [c[0] * k, c[1] * k, c[2] * k];
    } }),
    ...eyes(0.165, 0.028, z(0.168), 0.02, [0.03, 0.02, 0.016]),
    blade([[0, 0.25, z(0.42)], [0, 0.45, z(0.5)], [0, 0.55, z(0.58)]], [[0, 0.23, z(0.57)], [0, 0.37, z(0.565)], [0, 0.535, z(0.6)]], 0.022, plain(back)),
    ...pair((s) => blade([[s * 0.2, -0.13, z(0.265)], [s * 0.37, -0.24, z(0.32)], [s * 0.47, -0.34, z(0.42)]], [[s * 0.19, -0.17, z(0.35)], [s * 0.29, -0.25, z(0.385)], [s * 0.45, -0.345, z(0.435)]], 0.02, plain(back))),
    ...pair((s) => blade([[0, 0, z(0.955)], [s * 0.2, 0, z(1)], [s * 0.37, 0, z(1.075)]], [[0, 0, z(1.05)], [s * 0.15, 0, z(1.063)], [s * 0.355, 0, z(1.095)]], 0.018, plain(back))),
  ]);
  return swims(all, (_, __, zed) => { const t = 0.5 - zed / L; return [0, 0.012 + 0.3 * Math.max(0, t - 0.35) ** 1.8, t * 2.2, 0]; });
}
function ray() {
  const top = tint("#232c36"), pale = tint("#8f979c"), white = tint("#cfd2d0"), S = 1.55;
  // one skin from wing tip to wing tip, drawn from the middle outward on each side
  const wing = (s: 1 | -1) => blade([[0, 0, 0.86], [s * 0.3, 0, 0.8], [s * 0.62, 0, 0.56], [s * 1.05, 0, 0.2], [s * 1.38, 0, -0.12], [s * S, 0, -0.38]], [[0, 0, -0.8], [s * 0.3, 0, -0.7], [s * 0.62, 0, -0.5], [s * 1.05, 0, -0.33], [s * 1.38, 0, -0.34], [s * S, 0, -0.42]], 0.155, (u, c, up) => {
    if ((s > 0) === up) return blend(white, pale, ramp(0.55, 1, u) + (c > 0.9 ? 0.6 : 0));
    // two pale shoulders on the black back
    const mark = Math.exp(-(((u - 0.24) / 0.09) ** 2) - ((c - 0.24) / 0.09) ** 2) * 0.75, grain = 1 + noise(u * 3, c * 3) * 0.1;
    return blend([top[0] * grain, top[1] * grain, top[2] * grain], white, mark);
  }, 18);
  const lobe = (s: number) => blade([[s * 0.27, 0.05, 0.76], [s * 0.29, 0.02, 0.98], [s * 0.24, -0.02, 1.12]], [[s * 0.33, -0.07, 0.72], [s * 0.32, -0.09, 0.95], [s * 0.25, -0.07, 1.1]], 0.02, () => top);
  const tail = grid(6, 12, (u, t) => { const a = u * TAU, r = 0.026 * (1 - t * 0.85); return { p: [Math.sin(a) * r, Math.cos(a) * r, -0.74 - t * 1.35] as V3, uv: [u, t], c: top }; });
  const fin = blade([[0, 0.02, -0.66], [0, 0.1, -0.76]], [[0, 0.01, -0.8], [0, 0.07, -0.83]], 0.01, () => top);
  return swims(merged([wing(1), wing(-1), lobe(1), lobe(-1), tail, fin, ...eyes(0.36, 0.035, 0.7, 0.022, [0.02, 0.02, 0.02])]), (x, _, z) => { const out = Math.abs(x) / S; return [z < -0.8 ? (-0.8 - z) * 0.09 : 0, 0.02 + 0.42 * out ** 1.7, out * 1.15 + (0.8 - z) * 0.35, 0]; });
}
function turtle() {
  const shell = tint("#5c4526"), light = tint("#a98549"), seam = tint("#2a2013"), skin = tint("#7d7a58"), spot = tint("#33352a"), pale = tint("#d2c69c");
  // the outline of a heart: broad shoulders, a point behind
  const edge = (a: number): [number, number] => { const s = Math.sin(a), c = Math.cos(a); return [s * (0.44 + 0.05 * c), c > 0 ? c * 0.5 : c * (0.6 + 0.06 * c * c)]; };
  const five = [0.36, 0.17, -0.03, -0.23, -0.42], plates: [number, number][] = [...five.map((z): [number, number] => [0, z]), ...[0.27, 0.07, -0.14, -0.33].flatMap((z): [number, number][] => [[0.22, z], [-0.22, z]])];
  const back = grid(56, 24, (u, r) => {
    const [ex, ez] = edge(u * TAU), rr = Math.sqrt(r), x = ex * rr, z = ez * rr, y = 0.02 + 0.19 * (1 - rr ** 1.9) - 0.02 * ramp(0.9, 1, rr);
    let d0 = 9, d1 = 9, which = 0;
    plates.forEach(([px, pz], i) => { const d = Math.hypot(x - px, (z - pz) * 1.12); if (d < d0) { d1 = d0; d0 = d; which = i; } else if (d < d1) d1 = d; });
    const rim = rr > 0.87, line = rim ? 1 - ramp(0, 0.09, Math.abs(((u * 24) % 1) - 0.5) * 0.4) : 1 - ramp(0.012, 0.045, d1 - d0), ringed = Math.exp(-(((rr - 0.87) / 0.014) ** 2));
    const [px, pz] = plates[which]!, fan = Math.sin(Math.atan2(x - px, z - pz) * 9 + which) * 0.5 + 0.5, c = blend(blend(shell, light, fan * 0.22 + ramp(0.02, 0.13, d0) * 0.4 + (rim ? 0.3 : 0)), seam, Math.max(line, ringed) * 0.85);
    return { p: [x, y - Math.max(line, ringed) * 0.012, z] as V3, uv: [x, z], c };
  });
  const under = grid(32, 6, (u, r) => { const [ex, ez] = edge(-u * TAU); return { p: [ex * r * 0.97, 0.006 - 0.075 * (1 - r ** 3), ez * r * 0.97] as V3, uv: [u, r], c: blend(pale, seam, r > 0.9 ? 0.4 : 0) }; });
  // skin in dark plates with pale borders
  const scaly = (x: number, y: number): RGB => blend(skin, spot, ramp(-0.15, 0.25, noise(x, y)) * 0.85);
  const head = trunk({ long: 0.36, around: 16, steps: 18, rings: [[0, 0.01, 0.02, 0.01], [0.06, 0.035, 0.045, 0.032], [0.2, 0.068, 0.056, 0.056], [0.42, 0.086, 0.068, 0.078], [0.66, 0.066, 0.06, 0.062], [1, 0.06, 0.06, 0.07]], color: (t, up, a) => (up < -0.35 ? pale : scaly(t * 1.6, a * 0.55)) }).translate(0, 0.035, 0.6);
  const flipper = (s: number) => blade([[s * 0.28, 0.02, 0.4], [s * 0.5, 0.01, 0.42], [s * 0.74, -0.02, 0.22], [s * 0.92, -0.05, -0.1]], [[s * 0.33, 0.01, 0.2], [s * 0.52, 0, 0.22], [s * 0.68, -0.02, 0.06], [s * 0.88, -0.05, -0.13]], 0.032, (u, c) => scaly(u * 1.5, c * 1.1), 8);
  const hind = (s: number) => blade([[s * 0.2, 0.01, -0.42], [s * 0.36, -0.01, -0.54], [s * 0.42, -0.03, -0.7]], [[s * 0.1, 0.01, -0.5], [s * 0.2, -0.01, -0.63], [s * 0.36, -0.03, -0.73]], 0.024, (u, c) => scaly(u, c), 6);
  return swims(merged([back, under, head, ...pair(flipper), ...pair(hind), ...eyes(0.072, 0.06, 0.665, 0.015, [0.05, 0.04, 0.03])]), (x, _, z) => { const out = Math.max(0, Math.abs(x) - 0.34), fore = z > -0.2 && out > 0 ? 1 : 0; return [0, fore * out * 0.62 + (z < -0.55 ? (-0.55 - z) * 0.25 : 0), out * 1.8, 0]; });
}

export type Swimmer = "trout" | "koi" | "bass" | "tang" | "reef" | "mackerel" | "dolphin" | "ray" | "turtle";
const near = (x: number, at: number, r: number) => Math.exp(-(((x - at) / r) ** 2));
const MAKE: Record<Swimmer, () => BufferGeometry> = {
  trout: () => { const spot = tint("#2a241c"), rose = tint("#b06a5c"); return fish({ deep: 0.115, wide: 0.075, fork: 0.35, back: tint("#4d5636"), side: tint("#a7a383"), belly: tint("#e6e0cc"), fin: tint("#8d8157"), tail: tint("#7a7048"), iris: tint("#c9a74a"), dorsal: [0.38, 0.54, 0.075], mark: (_t, up, c, x) => blend(blend(c, rose, near(up, 0.05, 0.22) * 0.65), spot, up > -0.2 && noise(x * 5.5, up * 1.6) > 0.62 ? 0.8 : 0) }); },
  koi: () => { const red = tint("#d9501c"), ink = tint("#20191a"); return fish({ deep: 0.135, wide: 0.1, fork: 0.3, back: tint("#f0e6d8"), side: tint("#f2eadf"), belly: tint("#f4efe6"), fin: tint("#f0dcc8"), tail: tint("#eec9a8"), iris: tint("#3a2a20"), dorsal: [0.32, 0.64, 0.07], blunt: 0.06, mark: (t, up, c, x) => blend(blend(c, red, up > -0.45 ? ramp(0.02, 0.1, Math.sin(t * 17 + 0.6) + up * 0.7 - 0.35 + noise(t, up * 0.5) * 0.35) : 0), ink, up > 0.3 && noise(x * 1.7 + 2, up) > 0.72 ? 0.9 : 0) }); },
  bass: () => { const band = tint("#26301f"); return fish({ deep: 0.155, wide: 0.085, fork: 0.25, back: tint("#3f4f2c"), side: tint("#8c9464"), belly: tint("#dfdcc4"), fin: tint("#6f7748"), tail: tint("#5d6640"), iris: tint("#a8642a"), dorsal: [0.3, 0.68, 0.085], blunt: 0.08, mark: (_t, up, c, x) => blend(c, band, near(up, 0.02 + noise(x * 3, 1) * 0.12, 0.2) * 0.75) }); },
  tang: () => { const ink = tint("#0a1026"); return fish({ deep: 0.29, wide: 0.07, fork: 0.4, back: tint("#1748b8"), side: tint("#1f62d8"), belly: tint("#2c74dc"), fin: tint("#14338c"), tail: tint("#eebb2a"), iris: tint("#20242c"), dorsal: [0.2, 0.82, 0.075], mark: (t, up, c) => blend(blend(c, ink, near(up, 0.55 - Math.abs(t - 0.5) * 0.5, 0.2) * ramp(0.12, 0.2, t) * 0.92), tint("#eebb2a"), t > 0.93 ? 1 : 0) }); },
  reef: () => { const white = tint("#f2efe8"), ink = tint("#141012"); return fish({ deep: 0.2, wide: 0.09, fork: 0, back: tint("#d9541a"), side: tint("#ea6a22"), belly: tint("#f0893c"), fin: tint("#e2611e"), tail: tint("#e2611e"), iris: tint("#c98a3a"), dorsal: [0.26, 0.74, 0.08], blunt: 0.1, mark: (t, up, c) => { const bar = Math.min(Math.abs(t - 0.235 - up * 0.01) - 0.035, Math.abs(t - 0.54 + 0.05 * Math.cos(up * 1.6)) - 0.045, Math.abs(t - 0.87) - 0.028); return blend(blend(c, ink, 1 - ramp(0.008, 0.02, bar)), white, 1 - ramp(-0.008, 0.002, bar)); } }); },
  mackerel: () => { const ink = tint("#102028"); return fish({ deep: 0.095, wide: 0.072, fork: 0.9, back: tint("#1f6a70"), side: tint("#a9bcc0"), belly: tint("#eceeea"), fin: tint("#5f7478"), tail: tint("#3c5258"), iris: tint("#c8c49a"), dorsal: [0.32, 0.46, 0.06], mark: (t, up, c) => blend(c, ink, up > 0.25 ? ramp(0.1, 0.5, Math.sin(t * 92 + Math.sin(up * 9) * 1.4)) * 0.85 : 0) }); },
  dolphin, ray, turtle,
};

let hide: MeshStandardMaterial | null = null;
/** wet skin that bends with the stroke; scales glint on the fish */
function wet() {
  if (hide) return hide;
  const m = (hide = new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0, side: DoubleSide }));
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aSwim;\nattribute float aBeat;\nvarying float vScales;\nvarying vec2 vPlace;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvScales = aSwim.w; vPlace = position.zy;\nfloat beat = sin(aBeat - aSwim.z);\ntransformed.x += beat * aSwim.x; transformed.y += beat * aSwim.y;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vScales;\nvarying vec2 vPlace;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        // rows of round scales, each under the one before it, gone where they get too small to see
        vec2 cell = vPlace * vec2(74.0, 82.0); cell.x += 0.5 * mod(floor(cell.y), 2.0);
        vec2 at = fract(cell) - vec2(0.62, 0.5);
        float seen = vScales * clamp(1.4 - max(fwidth(cell.x), fwidth(cell.y)) * 1.6, 0.0, 1.0), rim = smoothstep(0.36, 0.56, length(at)), sheen = fract(sin(dot(floor(cell), vec2(12.99, 78.23))) * 43758.5);
        diffuseColor.rgb *= mix(1.0, (1.12 - 0.42 * rim) * (0.9 + 0.2 * sheen), seen);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness - 0.12 * seen * (1.0 - rim);");
  };
  m.customProgramCacheKey = () => "swimmer-v1";
  return m;
}
/** a place for up to `most` of one species; `beats` says how far each is in its stroke */
export function shoal(kind: Swimmer, most: number) {
  const geometry = MAKE[kind](), beats = new InstancedBufferAttribute(new Float32Array(most), 1), mesh = new InstancedMesh(geometry, wet(), most);
  geometry.setAttribute("aBeat", beats);
  // they are strewn over the whole river; the owner hides the ones out of sight
  mesh.frustumCulled = false; mesh.count = 0; mesh.name = `shoal-${kind}`;
  return { mesh, beats, dispose: () => { mesh.removeFromParent(); mesh.dispose(); geometry.dispose(); } };
}
export type Shoal = ReturnType<typeof shoal>;
