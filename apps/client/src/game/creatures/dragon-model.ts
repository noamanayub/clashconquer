// The body of a dragon: hide, bone and wing skin on one skeleton. Sculpted standing, about 3.6 m tall; the scale of each dragon does the rest.
import { bump, clamp, mix, ramp, type V3 } from "../avatar-geo";
import { melt, type Sdf } from "../sdf";
import { Clay, flesh, outward, pair, type Packed, type Rod, type Spot } from "./dragon-clay";

// ---- bones ----
export const HIPS = 0, CHEST = 1, RIBS = 2, NECK = 3, HEAD = 7, JAW = 8, TAIL = 9, LEG = 16, WING = 32, BONES = 44, TAILS = 7, NECKS = 4;
/** a leg is four bones (upper, lower, foot, toes), right front, left front, right hind, left hind; a wing six: arm, forearm and four fingers */
export const mate = (b: number) => (b >= WING ? (b < WING + 6 ? b + 6 : b - 6) : b >= LEG ? ((b - LEG) & 4 ? b - 4 : b + 4) : b);
/** tip of the tail to the inside of the skull, and how thick the body is there */
const SPINE: V3[] = [[0, 0.3, -4.6], [0, 0.33, -4.05], [0, 0.45, -3.45], [0, 0.68, -2.9], [0, 0.98, -2.38], [0, 1.28, -1.9], [0, 1.52, -1.42], [0, 1.68, -0.95], [0, 1.72, -0.4], [0, 1.75, 0.1], [0, 1.82, 0.6], [0, 2.02, 1.02], [0, 2.34, 1.32], [0, 2.7, 1.5], [0, 3.05, 1.62], [0, 3.36, 1.78], [0, 3.46, 2.0]];
const THICK = [0.028, 0.055, 0.088, 0.13, 0.18, 0.24, 0.33, 0.42, 0.46, 0.54, 0.54, 0.4, 0.28, 0.205, 0.185, 0.175, 0.14];
/** the bone that carries each stretch of the spine */
const CARRY = [15, 14, 13, 12, 11, 10, 9, HIPS, CHEST, CHEST, CHEST, 3, 4, 5, 6, HEAD, HEAD];
/** the skull is modelled a metre long at its own origin, then set on the neck this much larger */
export const SKULL = SPINE[15]!, HEAD_SIZE = 1.34, HINGE: V3 = [0, 0, 0.134];
const SET: readonly [number, number, number, number] = [...SKULL, HEAD_SIZE];
/** right legs: hip, knee, heel, ball of the foot */
export const FRONT: V3[] = [[0.46, 1.7, 0.52], [0.6, 1.14, 0.18], [0.58, 0.42, 0.4], [0.58, 0.1, 0.6]], HIND: V3[] = [[0.38, 1.58, -0.88], [0.5, 1.12, -0.42], [0.5, 0.62, -1.02], [0.5, 0.1, -0.8]];
const SHOULDER: V3 = [0.32, 2.16, 0.42], ELBOW: V3 = [1.1, 2.36, -0.06], WRIST: V3 = [2.06, 2.48, 0.62], ROOT: V3 = [0.3, 1.98, -0.75];
const TIPS: V3[] = [[3.95, 2.52, 0.4], [3.66, 2.42, -0.66], [2.95, 2.32, -1.34], [2.02, 2.28, -1.42]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** parent and place of every bone */
export function joints(): { parent: number; at: V3 }[] {
  const left = ([x, y, z]: V3): V3 => [-x, y, z], out: { parent: number; at: V3 }[] = [{ parent: -1, at: SPINE[7]! }, { parent: HIPS, at: SPINE[8]! }, { parent: CHEST, at: [0, 2.05, 0.3] }];
  for (let i = 0; i < NECKS; i++) out.push({ parent: i ? NECK + i - 1 : CHEST, at: SPINE[11 + i]! });
  out.push({ parent: HEAD - 1, at: SKULL }, { parent: HEAD, at: add(SKULL, HINGE) });
  for (let i = 0; i < TAILS; i++) out.push({ parent: i ? TAIL + i - 1 : HIPS, at: SPINE[7 - i]! });
  for (const [leg, body] of [[FRONT, CHEST], [HIND, HIPS]] as const) for (const side of [0, 1]) leg.forEach((at, i) => out.push({ parent: i ? out.length - 1 : body, at: side ? left(at) : at }));
  for (const side of [0, 1]) {
    const first = out.length;
    [SHOULDER, ELBOW, WRIST, WRIST, WRIST, WRIST].forEach((at, i) => out.push({ parent: i ? first + Math.min(i - 1, 1) : CHEST, at: side ? left(at) : at }));
  }
  return out;
}

// ---- the flesh ----
const body = flesh([
  ...SPINE.slice(1).map((p, i): Rod => [...SPINE[i]!, THICK[i]!, ...p, THICK[i + 1]!]),
  // deep keel, ribs, belly drawn up toward the hips
  [0, 1.44, 0.66, 0.42, 0, 1.36, 0.05, 0.36], [0, 1.36, 0.05, 0.35, 0, 1.52, -0.5, 0.32],
  // the great muscles of shoulder, breast and wing
  ...pair(0.36, 2.02, 0.4, 0.3, 0.5, 1.6, 0.48, 0.31), ...pair(0.17, 1.66, 0.84, 0.25, 0.42, 1.48, 0.62, 0.22), ...pair(0.17, 1.74, 0.42, 0.42, 0.14, 1.7, -0.3, 0.36), ...pair(0.22, 2.14, 0.55, 0.17, 0.26, 2.08, -0.15, 0.15),
  ...pair(0.24, 1.86, -0.92, 0.26, 0.34, 1.6, -0.86, 0.23), ...pair(0.13, 1.72, -1.3, 0.24, 0.1, 1.42, -1.75, 0.17),
  [0, 2.2, 0.5, 0.14, 0, 2.02, -0.9, 0.12],
  // cords of the neck, from the skull down to the shoulders
  ...pair(0.09, 3.2, 1.64, 0.085, 0.14, 2.62, 1.36, 0.125), ...pair(0.14, 2.62, 1.36, 0.125, 0.26, 2.08, 0.82, 0.2),
], 0.1);
const trunk: Sdf = (x, y, z) => {
  let d = body(x, y, z);
  if (d > 0.3) return d;
  const w = Math.abs(x);
  d += 0.007 * Math.sin(w * 9 + y * 7) * Math.cos(z * 8 - y * 3);
  // ribs show through the flank
  if (z > -0.6 && z < 0.55 && w > 0.2 && y < 2.05) d += 0.011 * Math.sin(z * 34 + y * 9) * ramp(-0.6, -0.4, z) * ramp(0.55, 0.3, z) * ramp(0.2, 0.36, w) * ramp(1.3, 1.5, y) * ramp(2.05, 1.9, y);
  // slack skin folds under the throat
  if (y > 1.9 && z > 1.05) d += 0.016 * Math.sin(y * 34 + z * 20) * ramp(0.02, 0.16, z - 1.08 - (y - 2) * 0.55) * ramp(1.9, 2.15, y) * ramp(3.4, 3.15, y);
  return d;
};
const foreleg = flesh([[0.42, 1.84, 0.46, 0.288, 0.56, 1.42, 0.42, 0.264], [0.56, 1.5, 0.28, 0.228, 0.6, 1.16, 0.22, 0.156], [0.5, 1.5, 0.56, 0.18, 0.6, 1.14, 0.34, 0.132], [0.6, 1.12, 0.25, 0.168, 0.61, 0.82, 0.3, 0.15], [0.6, 0.84, 0.29, 0.15, 0.58, 0.45, 0.39, 0.108], [0.6, 1.16, 0.08, 0.072, 0.6, 1.02, 0.18, 0.096], [0.58, 0.42, 0.4, 0.108, 0.58, 0.14, 0.58, 0.106], [0.5, 0.11, 0.62, 0.073, 0.66, 0.11, 0.62, 0.073]], 0.09);
const hindleg = flesh([[0.37, 1.62, -0.86, 0.38, 0.49, 1.2, -0.52, 0.253], [0.38, 1.44, -1.04, 0.276, 0.5, 1.08, -0.62, 0.172], [0.5, 1.14, -0.43, 0.144, 0.5, 1.02, -0.5, 0.149], [0.5, 1.06, -0.56, 0.19, 0.5, 0.84, -0.82, 0.132], [0.5, 0.86, -0.76, 0.129, 0.5, 0.62, -1.0, 0.092], [0.5, 0.67, -1.09, 0.071, 0.5, 0.58, -1.04, 0.081], [0.5, 0.6, -1.01, 0.09, 0.5, 0.14, -0.82, 0.101], [0.42, 0.11, -0.78, 0.073, 0.58, 0.11, -0.78, 0.073]], 0.09);
/** everything that melts together at the shoulder and the hip, for one unbroken shade */
const whole: Sdf = (x, y, z) => {
  const d = trunk(x, y, z);
  if (y > 2.1 || x < 0.05) return d;
  return z > 0 ? melt(d, foreleg(x, y, z), 0.16) : z < -0.25 && z > -1.5 ? melt(d, hindleg(x, y, z), 0.18) : d;
};

const cut = (a: number, b: number, k: number) => -melt(-a, -b, k);
export const EYE: V3 = [0.142, 0.142, 0.335];
/** the line of the lips: it waves up over the big teeth */
const lip = (z: number) => -0.012 + 0.014 * Math.sin(z * 15 + 1.2) * ramp(0.25, 0.5, z);
const bones = flesh([
  [0, 0.1, 0.06, 0.17, 0, 0.12, 0.3, 0.16], [0, 0.09, 0.06, 0.16, 0, -0.02, -0.2, 0.115], [0, 0.085, 0.34, 0.135, 0, 0.035, 0.92, 0.08], ...pair(0.07, 0.03, 0.45, 0.088, 0.055, 0.012, 0.92, 0.06), ...pair(0.135, 0.02, 0.06, 0.12, 0.115, 0.03, 0.34, 0.085),
  ...pair(0.16, 0.235, 0.12, 0.05, 0.088, 0.18, 0.48, 0.034), ...pair(0.12, 0.23, 0.08, 0.07, 0.15, 0.26, -0.02, 0.055), ...pair(0.05, 0.1, 0.9, 0.034, 0.058, 0.095, 0.82, 0.04), [0, 0.19, 0.36, 0.045, 0, 0.115, 0.8, 0.028],
  ...pair(0.16, 0.055, 0.16, 0.045, 0.115, 0.05, 0.52, 0.032),
], 0.055);
const skull: Sdf = (x, y, z) => {
  const w = Math.abs(x), ex = w - EYE[0], ey = y - EYE[1], ez = z - EYE[2], e = Math.sqrt(ex * ex + ey * ey + ez * ez);
  let d = bones(x, y, z);
  // the socket and two heavy lids
  d = cut(d, 0.05 - e, 0.016);
  if (e < 0.14) { const l = Math.abs(ey + 0.004) - 0.03, q = Math.sqrt((e - 0.05) ** 2 + l * l) - 0.016; d = melt(d, q, 0.014); }
  d = cut(d, 0.021 - Math.hypot(w - 0.085, y - 0.115, z - 0.935), 0.012);
  // wrinkles over the snarl
  d += 0.005 * Math.sin(z * 62 + y * 40) * ramp(0.4, 0.52, z) * ramp(0.88, 0.76, z) * ramp(0.03, 0.07, w) * ramp(0.02, 0.06, y);
  return cut(d, lip(z) - y, 0.014);
};
const mandible = flesh([...pair(0.115, -0.055, 0.08, 0.08, 0.052, -0.088, 0.88, 0.042), [0, -0.1, 0.3, 0.075, 0, -0.1, 0.88, 0.048], ...pair(0.125, -0.09, 0.06, 0.07, 0.1, -0.1, 0.35, 0.055), ...pair(0.13, 0.03, 0.02, 0.055, 0.125, -0.07, 0.12, 0.07)], 0.05);
const lower: Sdf = (x, y, z) => cut(mandible(x, y, z), y - lip(z) + 0.012 - 0.12 * ramp(0.2, 0.1, z), 0.014);

const open = (f: Sdf, s: Spot, reach: number) => clamp(f(s.p[0] + s.n[0] * reach, s.p[1] + s.n[1] * reach, s.p[2] + s.n[2] * reach) / reach);
/** hangs a point between the bones of a chain, softly across each joint */
function between(s: Spot, at: number, chain: readonly number[], soft = 0.5) {
  const i = Math.min(chain.length - 1, Math.floor(at)), f = at - i, back = f < 0.5, other = Math.max(0, Math.min(chain.length - 1, back ? i - 1 : i + 1)), k = clamp(0.5 - (back ? f : 1 - f) / (2 * soft), 0, 0.5);
  s.hang(chain[i]!, 1 - k, chain[other]!, k);
}

interface Ridge { at: V3; n: V3; s: number }
/** Skin of the whole animal. tone: how far down toward the belly, how open to the light, wet flesh, soot and wear of the feet. */
function hide() {
  const clay = new Clay(), ridge: Ridge[] = [];
  clay.husk(trunk, SPINE, { cols: 36, per: 7, top: [0, 1, 0], even: true, light: whole }, (p, s, round) => {
    between(p, s, CARRY);
    if (round === 0) ridge.push({ at: [...p.p], n: [...p.n], s });
    const breast = ramp(8, 8.9, s) * ramp(11.2, 10.2, s) * ramp(0.12, 0.4, round > 1 ? 2 - round : round);
    if (breast > 0.02) { p.hang(p.bone[0], p.pull[0] * (1 - breast), p.bone[1], p.pull[1] * (1 - breast), RIBS, breast); }
    p.tone = [p.uv[0], 0.35 + 0.65 * open(whole, p, 0.09), 0, 0];
  });
  // ---- head and jaw, in the space of the skull ----
  clay.husk(skull, [[0, 0.02, -0.18], [0, 0.07, -0.02], [0, 0.1, 0.12], [0, 0.1, 0.28], [0, 0.1, 0.44], [0, 0.085, 0.6], [0, 0.07, 0.76], [0, 0.055, 0.9]], { cols: 44, per: 6, top: [0, 1, 0], even: true, caps: 4, place: SET }, (p) => {
    const w = Math.abs(p.p[0]), e = Math.hypot(w - EYE[0], p.p[1] - EYE[1], p.p[2] - EYE[2]), in_ = p.n[1] < -0.5 && p.p[2] > 0.14 && p.p[1] < 0.03 ? 1 : 0;
    p.tone = [clamp(0.15 + p.uv[0] * 0.62), (0.3 + 0.7 * open(skull, p, 0.04)) * (0.4 + 0.6 * ramp(0.05, 0.085, e)), in_ * ramp(0, 0.03, outward(skull, p.p[0], 0.03, p.p[2], 1, 0, 0) - 0.006), 0];
    p.uv[1] *= 1.5;
    p.hang(HEAD, 1);
  });
  clay.husk(lower, [[0, -0.07, 0.03], [0, -0.09, 0.25], [0, -0.1, 0.45], [0, -0.1, 0.65], [0, -0.095, 0.86]], { cols: 28, per: 5, top: [0, 1, 0], even: true, place: SET }, (p) => {
    p.uv[1] *= 1.5;
    p.tone = [0.3 + 0.62 * p.uv[0], 0.35 + 0.65 * open(lower, p, 0.04), p.n[1] > 0.7 && p.p[2] > 0.14 ? 1 : 0, 0];
    p.hang(JAW, 1);
  });
  clay.spike([[0, -0.05, 0.16], [0, -0.035, 0.4], [0, -0.035, 0.62], [0, -0.05, 0.78]], { cols: 10, per: 3, radius: (t) => 0.034 * (1 - t ** 3) + 0.004, flat: 2.1 }, (p) => { p.tone = [0.5, 0.7, 1, 0]; for (let c = 0; c < 3; c++) p.p[c] = p.p[c]! * HEAD_SIZE + SKULL[c]!; p.hang(JAW, 1); });

  // ---- right limbs, then their mirror images ----
  const from = clay.mark();
  for (const [f, path, first, trunkBone] of [[foreleg, FRONT, LEG, CHEST], [hindleg, HIND, LEG + 8, HIPS]] as const) {
    const front = path === FRONT;
    clay.husk(f, path, { cols: 18, per: 8, top: [1, 0, 0], light: whole }, (p, s, round) => {
      const r = round > 1 ? 2 - round : round;
      between(p, s, [first, first + 1, first + 2, first + 2], 0.8);
      const root = ramp(front ? 1.45 : 1.3, front ? 1.75 : 1.65, p.p[1]) * 0.6;
      if (root) p.hang(p.bone[0], p.pull[0] * (1 - root), p.bone[1], p.pull[1] * (1 - root), trunkBone, root);
      p.uv[0] = 0.12 + r * 0.62; p.uv[1] *= 0.8;
      p.tone = [0.22 + r * 0.42, 0.35 + 0.65 * open(whole, p, 0.07), 0, ramp(1.0, 0.1, p.p[1])];
    });
    const ball = path[3]!;
    for (const [turn, long, thick] of TOES[front ? 0 : 1]!) {
      const dx = Math.sin(turn), dz = Math.cos(turn), at = (k: number, y: number): V3 => [ball[0] + dx * long * k, y, ball[2] + dz * long * k];
      clay.spike([at(-0.05, 0.1), at(0.3, 0.118), at(0.62, 0.088), at(0.95, 0.05)], { cols: 10, per: 4, radius: (t, a) => thick * (1 - 0.28 * t) * (1 + 0.16 * Math.cos(t * 16 - 1.2)) * (Math.cos(a) < -0.5 ? 0.8 : 1) * (t > 0.99 ? 0.35 : 1) }, (p, t, a) => {
        p.uv[0] = 0.1 + 0.4 * Math.abs(Math.sin(a / 2)); p.uv[1] = t * 0.9 * long; p.hang(first + 3, 1);
        p.tone = [0.3 + 0.4 * Math.abs(Math.sin(a / 2)), clamp(0.45 + p.p[1] * 5, 0, 1), 0, 1];
      });
    }
  }
  // ---- the bones of the wing, thinly covered ----
  const arm = (points: V3[], radius: (t: number) => number, cols: number, per: number, hang: (p: Spot, t: number) => void) => clay.spike(points, { cols, per, radius, up: [0, 1, 0] }, (p, t, a) => { p.uv[0] = 0.18 + 0.4 * Math.abs(Math.sin(a / 2)); p.uv[1] = t * 2; p.tone = [0.12 + 0.45 * Math.abs(Math.sin(a / 2)), 0.9, 0, 0.35]; hang(p, t); });
  arm([[0.16, 2.1, 0.4], SHOULDER, [0.7, 2.29, 0.18], ELBOW], (t) => 0.17 - 0.09 * t + 0.02 * Math.sin(t * 7), 12, 5, (p, t) => { const k = ramp(0.1, 0.4, t), e = ramp(0.85, 1.15, t); p.hang(WING, k * (1 - e), CHEST, 1 - k, WING + 1, k * e); });
  arm([ELBOW, [1.4, 2.42, 0.26], WRIST], (t) => 0.082 - 0.024 * t + 0.016 * Math.sin(t * 3.4) + 0.014 * ramp(0.92, 1, t), 10, 6, (p, t) => { const e = ramp(0.14, -0.14, t); p.hang(WING + 1, 1 - e, WING, e); });
  TIPS.forEach((_, i) => arm([finger(i, 0), finger(i, 0.34), finger(i, 0.67), finger(i, 1)], (t) => (0.036 - i * 0.002) * (1 - 0.82 * t) + 0.007 * bump((t % 0.335) - 0.01, 0.03) * (1 - t), 7, 5, (p) => p.hang(WING + 2 + i, 1)));
  clay.mirror(from, mate);
  return { clay: clay.pack(), ridge };
}
/** turn outward, length and thickness of the toes: front feet, hind feet */
const TOES = [[[-0.5, 0.42, 0.072], [0.02, 0.48, 0.08], [0.54, 0.42, 0.072], [2.7, 0.24, 0.056]], [[-0.5, 0.44, 0.076], [0.02, 0.5, 0.084], [0.54, 0.44, 0.076], [3.0, 0.24, 0.056]]] as const;
/** along finger `i` of the right wing: each bows forward a little */
function finger(i: number, v: number): V3 {
  const [x, y, z] = TIPS[i]!, bow = Math.sin(v * Math.PI) * (0.1 - i * 0.012), dx = x - WRIST[0], dz = z - WRIST[2], l = Math.hypot(dx, dz);
  return [WRIST[0] + dx * v - (dz / l) * bow, WRIST[1] + (y - WRIST[1]) * v + Math.sin(v * Math.PI) * 0.08, WRIST[2] + dz * v + (dx / l) * bow];
}

/** The skin between the fingers. uv: which bay and how far across it, how far out from the wrist or the arm. tone.x: distance to the nearest finger. */
function web() {
  const clay = new Clay(), from = clay.mark(), mid = (a: V3, b: V3, k: number): V3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)], out = (p: Spot, a: V3, sag: number) => { p.p[0] = a[0]; p.p[1] = a[1] - sag; p.p[2] = a[2]; };
  for (let bay = 0; bay < 3; bay++) clay.sheet({ rows: 14, cols: 8 }, (j, i, p) => {
    const s = i / 8, belly = Math.sin(s * Math.PI), v = (j / 14) * (1 - 0.2 * belly);
    out(p, mid(finger(bay, v), finger(bay + 1, v), s), belly * v * 0.07);
    p.uv[0] = bay + s; p.uv[1] = j / 14;
    p.tone = [belly, 1, 0, 0];
    p.hang(WING + 2 + bay, 1 - s, WING + 3 + bay, s);
  });
  // from the last finger to the flank, hung under the arm
  clay.sheet({ rows: 14, cols: 14 }, (j, i, p) => {
    const s = i / 14, v = j / 14, belly = Math.sin(s * Math.PI), top = s < 0.5 ? mid(WRIST, ELBOW, s * 2) : mid(ELBOW, SHOULDER, s * 2 - 1), foot = mid(TIPS[3]!, ROOT, s), a = mid(top, foot, v * (1 - 0.24 * belly));
    if (s === 0) a.splice(0, 3, ...finger(3, v));
    out(p, a, belly * Math.sin(v * Math.PI * 0.7) * 0.1);
    p.uv[0] = 3 + s * 1.6; p.uv[1] = v;
    p.tone = [belly, 1, 0, 0];
    const arm = (1 - v) * (s > 0 ? 1 : 0.4), f = ramp(0.62, 0.38, s);
    p.hang(WING + 1, arm * f, WING, arm * (1 - f), WING + 5, (1 - arm) * (1 - s), CHEST, (1 - arm) * s);
  });
  // and before the elbow
  clay.sheet({ rows: 4, cols: 10 }, (j, i, p) => {
    const s = i / 10, v = j / 4, top = s < 0.5 ? mid(SHOULDER, ELBOW, s * 2) : mid(ELBOW, WRIST, s * 2 - 1), chord = mid(SHOULDER, WRIST, s), a = mid(top, chord, v * (1 - 0.25 * Math.sin(s * Math.PI)));
    out(p, a, 0.02 * Math.sin(v * Math.PI));
    p.uv[0] = 5 + s; p.uv[1] = v * 0.5; p.tone = [0.5, 1, 0, 0];
    const f = ramp(0.35, 0.65, s);
    p.hang(WING + 1, f, WING, 1 - f);
  });
  clay.mirror(from, mate);
  return clay.pack();
}

// ---- horn, claw and tooth ----
export type Crown = "broken" | "swept" | "ram" | "crest";
/** pairs of horns on the +x side of the skull: curve, thickness, how much of it is left */
const CROWNS: Record<Crown, { at: V3[]; r: number; left?: number; right?: number }[]> = {
  broken: [{ at: [[0.12, 0.24, 0.04], [0.26, 0.42, -0.26], [0.42, 0.56, -0.66], [0.5, 0.86, -1.0], [0.44, 1.2, -1.12]], r: 0.088, right: 0.46 }, { at: [[0.16, 0.1, 0.02], [0.32, 0.12, -0.2], [0.42, 0.2, -0.5]], r: 0.05, left: 0.6 }, { at: [[0.15, 0.0, 0.08], [0.28, -0.06, -0.08], [0.36, -0.04, -0.28]], r: 0.036 }, { at: [[0.15, 0.24, 0.16], [0.2, 0.33, 0.1], [0.22, 0.4, 0.0]], r: 0.03 }],
  swept: [{ at: [[0.11, 0.24, 0.04], [0.2, 0.38, -0.3], [0.26, 0.46, -0.74], [0.24, 0.46, -1.2]], r: 0.066 }, { at: [[0.15, 0.16, 0.02], [0.27, 0.22, -0.22], [0.34, 0.24, -0.56]], r: 0.042 }, { at: [[0.15, 0.04, 0.06], [0.27, 0.02, -0.14], [0.33, 0.04, -0.38]], r: 0.032 }],
  ram: [{ at: [[0.12, 0.24, 0.04], [0.26, 0.36, -0.14], [0.36, 0.25, -0.34], [0.37, 0.03, -0.35], [0.38, -0.1, -0.14], [0.44, -0.05, 0.1]], r: 0.1 }, { at: [[0.14, 0.24, 0.14], [0.17, 0.36, 0.12], [0.16, 0.46, 0.04]], r: 0.034 }],
  crest: [{ at: [[0.1, 0.25, 0.06], [0.16, 0.52, -0.14], [0.2, 0.8, -0.46]], r: 0.056 }, { at: [[0.13, 0.22, 0.0], [0.26, 0.42, -0.2], [0.36, 0.6, -0.5]], r: 0.046 }, { at: [[0.15, 0.15, 0.0], [0.32, 0.25, -0.18], [0.46, 0.34, -0.44]], r: 0.04 }, { at: [[0.16, 0.06, 0.02], [0.32, 0.07, -0.14], [0.45, 0.08, -0.34]], r: 0.034 }, { at: [[0.15, -0.02, 0.08], [0.27, -0.08, -0.06], [0.35, -0.14, -0.2]], r: 0.028 }],
};
function horn(crown: Crown, ridge: readonly Ridge[]) {
  const clay = new Clay(), dark: V3 = [0.32, 0.26, 0.21], pale: V3 = [1, 0.93, 0.78];
  /** dark at the root, worn pale at the point */
  const grow = (points: V3[], r: number, bone: number, { cols = 6, per = 3, flat = 1, end = 1, rings = 0, white = 0, worn = 0.85, power = 0.8, at = [0, 0, 0, 1] as readonly number[] } = {}) => clay.spike(points, {
    cols, per, flat, radius: (t, a) => (t * end > 0.999 ? 0.001 : end < 1 && t > 0.999 ? r * 0.12 : r * (1 - t * end) ** power * (1 + rings * Math.sin(t * end * 74 + Math.sin(a) * 0.5) * (1 - t)) * (end < 1 && t > 0.93 ? 0.72 + 0.28 * Math.sin(a * 3) : 1)),
  }, (p, t) => {
    for (let c = 0; c < 3; c++) { p.tone[c] = mix(dark[c]!, pale[c]!, Math.max(white, ramp(0.05, 1, t * end) * worn)) * (0.88 + 0.12 * Math.sin(t * 60)); p.p[c] = p.p[c]! * at[3]! + at[c]!; }
    p.hang(bone, 1);
  });
  // ---- the ridge of spines ----
  for (let i = 5; i < ridge.length - 6; i += ridge[i]!.s > 7 && ridge[i]!.s < 11 ? 3 : 2) {
    const { at, n, s } = ridge[i]!, big = (0.09 + 0.2 * ramp(1, 7, s) * ramp(15.5, 10.5, s)) * (1 + 0.16 * Math.sin(i * 2.7)), back = [0, n[2]! * -0.9, n[1]! * -0.9] as const, w = big * 0.27;
    if (s > 14.7) break;
    const bone = CARRY[Math.floor(s)]!, step = (k: number, up: number): V3 => [0, at[1] + n[1] * up * big + back[1] * k * big * (n[1] > 0 ? -1 : 1) * -1, at[2] + n[2] * up * big + back[2] * k * big];
    grow([step(0, -0.25), step(0.3, 0.45), step(1, 1)], w * 1.9, bone, { cols: 6, flat: 0.3, worn: 0.4 });
  }
  // blade at the end of the tail
  grow([[0, 0.3, -4.5], [0, 0.31, -4.78], [0, 0.3, -5.12]], 0.05, 15, { cols: 6, flat: 1 });
  const from = clay.mark();
  for (const [dx, dz, r] of [[0.2, 0.34, 0.04], [0.15, 0.12, 0.03]] as const) grow([[0.015, 0.3, -4.5], [dx * 0.6, 0.31, -4.52 - dz * 0.4], [dx, 0.3, -4.52 - dz]], r, 15, { cols: 5 });
  // a second row of low plates either side of the spine
  for (let i = 44; i < 76; i += 4) { const { at, s } = ridge[i]!, k = 0.07 + 0.03 * Math.sin(i), x = 0.16 + 0.05 * Math.sin(i * 1.3), y = at[1] - x * x * 1.6; grow([[x, y - 0.03, at[2]], [x + 0.02, y + k * 0.5, at[2] - k * 0.5], [x + 0.03, y + k * 0.7, at[2] - k * 1.5]], k * 0.45, CARRY[Math.floor(s)]!, { cols: 5, per: 2 }); }
  for (const [path, first, toes] of [[FRONT, LEG, TOES[0]!], [HIND, LEG + 8, TOES[1]!]] as const) for (const [turn, long, thick] of toes) {
    const ball = path[3]!, dx = Math.sin(turn), dz = Math.cos(turn), at = (k: number, y: number): V3 => [ball[0] + dx * (long * 0.86 + k), y, ball[2] + dz * (long * 0.86 + k)], l = long * 0.46;
    grow([at(0, 0.055), at(l * 0.5, 0.075), at(l * 0.95, 0.03), at(l * 1.1, -0.02)], thick * 0.72, first + 3, { cols: 7, flat: 0.75, power: 0.7 });
  }
  grow([add(WRIST, [0, 0.02, 0.02]), add(WRIST, [0.05, 0.14, 0.16]), add(WRIST, [0.02, 0.1, 0.32])], 0.04, WING + 1, { cols: 6 });
  // teeth follow the lips; the fangs stand out over them
  for (let i = 0; i < 11; i++) {
    const z = 0.3 + i * 0.058, x = outward(skull, 0, 0.03, z, 1, 0, 0) - 0.03, long = [0.05, 0.06, 0.05, 0.07, 0.11, 0.06, 0.05, 0.075, 0.055, 0.12, 0.075][i]!, y = lip(z) + 0.02;
    grow([[x, y, z], [x + 0.004, y - long * 0.6, z + 0.004], [x - 0.004, y - long - 0.02, z - 0.012]], 0.009 + long * 0.11, HEAD, { cols: 5, per: 2, white: 0.75, at: SET });
    const u = z + 0.027, v = outward(lower, 0, -0.06, Math.min(u, 0.86), 1, 0, 0) - 0.022, l = long * 0.72;
    if (i < 10) grow([[v, lip(u) - 0.03, u], [v + 0.004, lip(u) + l * 0.5, u], [v - 0.006, lip(u) + l, u - 0.008]], 0.008 + l * 0.11, JAW, { cols: 5, per: 2, white: 0.75, at: SET });
  }
  for (let i = 0; i < 4; i++) grow([[0.075 - i * 0.008, -0.12, 0.42 + i * 0.12], [0.085, -0.17, 0.4 + i * 0.12], [0.08, -0.2 - i * 0.006, 0.34 + i * 0.12]], 0.022, JAW, { cols: 5, per: 2, at: SET });
  clay.mirror(from, mate);
  for (const side of [1, -1]) for (const { at, r, left = 1, right = 1 } of CROWNS[crown]) {
    const end = side > 0 ? right : left, n = at.length - 1, shown = end < 1 ? [0, 0.34, 0.67, 1].map((k): V3 => { const s = k * end * n, i = Math.min(n - 1, Math.floor(s)); return [0, 1, 2].map((c) => mix(at[i]![c]!, at[i + 1]![c]!, s - i)) as V3; }) : at;
    grow(shown.map(([x, y, z]): V3 => [x * side, y, z]), r, HEAD, { cols: 10, per: 5, end, rings: 0.07, at: SET });
  }
  return clay.pack();
}

let ridge: Ridge[] | null = null;
/** Everybody shares the hide and the wings, so only the first dragon asked for brings them along; the horns are its own. */
export function sculptDragon(crown: Crown) {
  let body: { hide: Packed; web: Packed } | undefined;
  if (!ridge) { const skin = hide(); ridge = skin.ridge; body = { hide: skin.clay, web: web() }; }
  return { body, horn: horn(crown, ridge) };
}
