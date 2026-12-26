// The flesh of an animal as one distance field, and the line of joints its bones, its hair and its weights follow.
import { clamp, mix, type V3 } from "../avatar-geo";
import { flesh, type Rod } from "../creatures/dragon-clay";
import { melt, type Sdf } from "../sdf";
import type { Head, Leg, Lump, Ring, Shape } from "./shapes";

export const cut = (a: number, b: number, k: number) => -melt(-a, -b, k);
const catmull = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
/** more slices between the given ones, on a smooth curve */
function finer(rings: readonly Ring[], per: number): Ring[] {
  const out: Ring[] = [], n = rings.length;
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < per; k++) out.push([0, 1, 2, 3].map((c) => catmull(rings[Math.max(0, i - 1)]![c]!, rings[i]![c]!, rings[i + 1]![c]!, rings[Math.min(n - 1, i + 2)]![c]!, k / per)) as unknown as Ring);
  return [...out, rings[n - 1]!];
}

/** Skin stretched over slices along a curve in the middle plane. `at` tells afterwards which stretch of it the last point was nearest to. */
export function loft(rings: readonly Ring[], egg = 0) {
  const n = rings.length - 1, a = new Float64Array(n * 9), ball = new Float64Array(n * 3), at = { seg: 0, t: 0 };
  for (let i = 0; i < n; i++) { const [y, z, h, w] = rings[i]!, [v, u, g, q] = rings[i + 1]!; a.set([y, z, v - y, u - z, 1 / ((v - y) ** 2 + (u - z) ** 2 || 1e-9), h, g - h, w, q - w], i * 9); ball.set([(y + v) / 2, (z + u) / 2, Math.hypot(v - y, u - z) / 2 + Math.max(h, g, w, q)], i * 3); }
  const f = (x: number, y: number, z: number) => {
    let best = 9;
    for (let i = 0; i < n; i++) {
      const by = y - ball[i * 3]!, bz = z - ball[i * 3 + 1]!, near = best + ball[i * 3 + 2]!;
      if (near > 0 && by * by + bz * bz + x * x > near * near) continue;
      const o = i * 9, py = y - a[o]!, pz = z - a[o + 1]!, dy = a[o + 2]!, dz = a[o + 3]!, t = clamp((py * dy + pz * dz) * a[o + 4]!), u = py - dy * t, v = pz - dz * t,
        h = a[o + 5]! + a[o + 6]! * t, up = (u * dz - v * dy) * Math.sqrt(a[o + 4]!), w = (a[o + 7]! + a[o + 8]! * t) * (1 - egg * clamp(up / h, -0.5, 1)),
        q = Math.sqrt(u * u + v * v) / h, p = x / w, k = Math.sqrt(p * p + q * q), d = k < 0.05 ? -Math.min(h, w) : (k * (k - 1)) / Math.sqrt((p * p) / (w * w) + (q * q) / (h * h));
      if (d < best) { best = d; at.seg = i; at.t = t; }
    }
    return best;
  };
  return { f, at, rings };
}
/** muscles and bones, melted in one after the other */
function lumpy(lumps: readonly Lump[], k: number) {
  const n = lumps.length, a = new Float64Array(n * 8);
  lumps.forEach(([x, y, z, rx, ry, rz, tilt = 0], i) => a.set([x, y, z, 1 / rx, 1 / ry, 1 / rz, Math.cos(tilt), Math.sin(tilt)], i * 8));
  return (d: number, x: number, y: number, z: number) => {
    for (let o = 0; o < n * 8; o += 8) {
      const v = y - a[o + 1]!, w = z - a[o + 2]!, p = (x - a[o]!) * a[o + 3]!, q = (v * a[o + 6]! - w * a[o + 7]!) * a[o + 4]!, r = (w * a[o + 6]! + v * a[o + 7]!) * a[o + 5]!, l = Math.sqrt(p * p + q * q + r * r);
      if (l > 4) continue;
      const g = Math.sqrt((p * a[o + 3]!) ** 2 + (q * a[o + 4]!) ** 2 + (r * a[o + 5]!) ** 2);
      d = melt(d, l < 0.05 ? -0.03 : (l * (l - 1)) / g, k);
    }
    return d;
  };
}
/** A shape is only asked for its distance near the box it fills; further off the distance to the box will do. */
function boxed(f: Sdf, [x0, x1, y0, y1, z0, z1]: readonly number[], margin = 0.13): Sdf {
  return (x, y, z) => {
    const u = Math.max(x0! - x, x - x1!, 0), v = Math.max(y0! - y, y - y1!, 0), w = Math.max(z0! - z, z - z1!, 0), d = u * u + v * v + w * w;
    return d > margin * margin ? Math.sqrt(d) : f(x, y, z);
  };
}
const span = (balls: readonly (readonly [number, number, number, number])[]) => [0, 1, 2].flatMap((c) => [Math.min(...balls.map((b) => b[c]! - b[3])), Math.max(...balls.map((b) => b[c]! + b[3]))]);
const rodBalls = (rods: readonly Rod[]) => rods.flatMap(([a, b, c, r, d, e, f, s]) => [[a, b, c, r], [d, e, f, s]] as [number, number, number, number][]), limbOf = (rods: readonly Rod[], k: number) => boxed(flesh(rods, k), span(rodBalls(rods)));
const boxedLoft = (rings: readonly Ring[], egg = 0) => boxed(loft(rings, egg).f, span(rings.map(([y, z, h, w]) => [0, y, z, Math.max(h, w)])));
const lerp = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)], plus = (a: V3, y: number, z: number, x = 0): V3 => [a[0] + x, a[1] + y, a[2] + z];

function legRods({ at: [a, b, c, d], r: [ra, rb, rc, rd], top }: Leg): Rod[] {
  const calf = lerp(b, c, 0.42);
  if (top) return [
    [...plus(top, -0.035, 0), ra * 0.42, ...a, ra * 0.92], [...a, ra * 0.95, ...b, rb], [...plus(lerp(top, a, 0.35), 0, -ra * 0.9), ra * 0.8, ...plus(b, rb * 0.35, -rb * 0.25), rb * 0.85],
    [...plus(b, rb * 0.55, -rb * 0.75), rb * 0.42, ...plus(b, -rb * 0.3, -rb * 0.4), rb * 0.5],
    [...b, rb * 0.92, ...lerp(b, c, 0.3), rb * 0.86], [...lerp(b, c, 0.3), rb * 0.86, ...lerp(b, c, 0.75), rc * 0.95], [...lerp(b, c, 0.75), rc * 0.95, ...c, rc], [...c, rc * 0.96, ...lerp(c, d, 0.5), rd * 0.94], [...lerp(c, d, 0.5), rd * 0.94, ...d, rd],
  ];
  const heel = plus(c, rc * 0.55, -rc * 0.95);
  return [
    [...a, ra, ...b, rb], [...plus(a, -ra * 0.15, -ra * 0.75), ra * 0.72, ...plus(calf, 0, -rb * 0.35), rb * 0.55], [...plus(a, ra * 0.1, ra * 0.35), ra * 0.62, ...plus(b, 0, rb * 0.12), rb * 0.86],
    [...b, rb * 0.92, ...calf, mix(rc, rb, 0.62)], [...calf, mix(rc, rb, 0.58), ...lerp(b, c, 0.8), rc * 0.86], [...lerp(b, c, 0.8), rc * 0.86, ...c, rc * 0.98],
    [...plus(calf, 0, -rb * 0.5), rc * 0.5, ...heel, rc * 0.42], [...heel, rc * 0.5, ...plus(c, -rc * 0.7, -rc * 0.35), rc * 0.55], [...c, rc * 0.92, ...lerp(c, d, 0.5), rd * 0.92], [...lerp(c, d, 0.5), rd * 0.92, ...d, rd],
  ];
}
/** toes, cloven hoof, two-toed pad or web under the ball of the foot */
function footRods([x, y, z]: V3, { kind, wide: w, long: l }: Shape["foot"], hind: boolean): Rod[] {
  if (kind === "paw") return [
    ...[-0.78, -0.27, 0.27, 0.78].flatMap((side, i): Rod[] => { const reach = l * (i % 3 ? 1 : 0.78), t = w * 0.33; return [[x + side * w * 0.62, y * 0.95, z - w * 0.1, t * 0.9, x + side * w * 0.95, t * 1.05, z + reach * 0.62, t], [x + side * w * 0.95, t * 1.05, z + reach * 0.62, t, x + side * w, t * 0.62, z + reach, t * 0.62]]; }),
    [x, w * 0.4, z - w * 0.35, w * 0.52, x, w * 0.42, z + w * 0.35, w * 0.55],
  ];
  if (kind === "hoof") return [-1, 1].flatMap((side): Rod[] => [
    [x + side * w * 0.25, y, z, w * 0.5, x + side * w * 0.48, y * 0.55, z + l * 0.42, w * 0.47], [x + side * w * 0.48, y * 0.5, z + l * 0.36, w * 0.47, x + side * w * 0.42, w * 0.16, z + l * 1.05, w * 0.2], [x + side * w * 0.48, y * 0.42, z + l * 0.3, w * 0.47, x + side * w * 0.5, w * 0.2, z + l * 0.1, w * 0.4],
    [x + side * w * 0.42, y * 1.25, z - w * 0.62, w * 0.2, x + side * w * 0.5, y * 0.92, z - w * 0.72, w * 0.13],
  ]);
  if (kind === "pad") return [...[-1, 1].flatMap((side): Rod[] => [[x + side * w * 0.3, y, z, w * 0.52, x + side * w * 0.52, w * 0.42, z + l * 0.75, w * 0.5], [x + side * w * 0.52, w * 0.4, z + l * 0.75, w * 0.48, x + side * w * 0.5, w * 0.25, z + l * 1.15, w * 0.22]]), [x, w * 0.4, z - w * 0.4, w * 0.62, x, w * 0.42, z + w * 0.4, w * 0.75]];
  return hind ? [-1, 0, 1].flatMap((side): Rod[] => [[x + side * w * 0.15, y * 0.8, z - l * 0.35, w * 0.4, x + side * w * 0.85, w * 0.24, z + l * (side ? 0.55 : 0.7), w * 0.3], ...(side < 1 ? [[x + (side + 0.5) * w * 0.3, y * 0.6, z - l * 0.2, w * 0.3, x + (side + 0.5) * w * 0.85, w * 0.12, z + l * 0.5, w * 0.16] as Rod] : [])]) : [];
}

/** how much of the eye the upper and the lower lid leave open */
export const LIDS = [0.76, 0.96] as const;
/** the skull, in lengths of itself */
function headField(h: Head) {
  const bone = loft(finer(h.rings, 3)), flesh_ = lumpy(h.lumps, 0.07), jaw = flesh([h.jaw], 0.01), whole = (x: number, y: number, z: number) => melt(flesh_(bone.f(x, y, z), x, y, z), jaw(x, y, z), 0.05), { flat = 9 } = h,
    // a square muzzle is cut off in front, the nose a little before the chin
    bare = (x: number, y: number, z: number) => (z > flat - 0.2 ? cut(whole(x, y, z), z - flat - 0.14 * y, 0.07) : whole(x, y, z)), { eye, mouth } = h, r = eye.r,
    ll = Math.hypot(...eye.look), look = eye.look.map((v) => v / ll) as V3, sl = Math.hypot(look[0], look[2]), side: V3 = [look[2] / sl, 0, -look[0] / sl], up: V3 = [look[1] * side[2], look[2] * side[0] - look[0] * side[2], -look[1] * side[0]];
  // the eye looks out of the skin, however thick the skull has turned out there
  let sunk = -0.12;
  while (sunk < 0.2 && bare(eye.at[0] + look[0] * sunk, eye.at[1] + look[1] * sunk, eye.at[2] + look[2] * sunk) < -r * 0.42) sunk += 0.003;
  const [ex, ey, ez] = eye.at.map((v, i) => v + look[i]! * sunk) as V3;
  // the nose sits on the end of the muzzle, wherever that has come to lie
  let tip = 1.3;
  while (tip > 0.5 && h.nose[2] < 2 && bare(0, h.nose[1], tip) > 0) tip -= 0.004;
  const at: Lump = [h.nose[0], h.nose[1], tip - h.nose[5] * 0.3, h.nose[3], h.nose[4], h.nose[5], h.nose[6] ?? 0], nose = lumpy([at], 0.02), [nx, ny, , nr] = h.nostril, nz = at[2] + h.nose[5] * 0.8;
  const sign = up[1] < 0 ? -1 : 1, [sw, sh] = eye.slit;
  /** the line of the lips, rising at its corner */
  const lip = (z: number) => mouth.y + mouth.curl * ((clamp((mouth.to - z) / (mouth.to - mouth.from)) - 0.3) ** 2 - 0.09);
  const f = (x: number, y: number, z: number) => {
    let d = bare(x, y, z);
    if (d > 0.3) return d;
    if (z > mouth.from - 0.06 && y < 0) {
      const g = clamp((z - mouth.from + 0.05) / 0.07), t = Math.abs(y - lip(z)) / 0.02;
      if (t < 3) d += mouth.deep * g * Math.exp(-t * t);
    }
    d = nose(d, x, y, z);
    const qx = x - nx, qy = y - ny, qz = z - nz, hole = Math.sqrt(qx * qx * 0.7 + qy * qy * 1.6 + qz * qz * 0.45) - nr;
    if (hole < 0.06) d = cut(d, -hole, nr * 0.7);
    const px = x - ex, py = y - ey, pz = z - ez, e = Math.sqrt(px * px + py * py + pz * pz);
    if (e < r * 2.6) {
      // two lids on the ball of the eye, open in an almond
      const ahead = px * look[0] + py * look[1] + pz * look[2], a = (px * side[0] + pz * side[2]) / (r * sw), b = (sign * (px * up[0] + py * up[1] + pz * up[2])) / (r * sh);
      d = melt(d, e - r * 1.2, r * 0.75);
      // the socket is a little too tight, so that the eye always stands out of it
      d = cut(d, r * 0.86 - e, r * 0.1);
      const open = Math.max((Math.abs(b) - (1 - a * a) * (b > 0 ? LIDS[0] : LIDS[1])) * r * sh * 0.75, -ahead + r * 0.1);
      d = cut(d, -open, r * 0.12);
    }
    return d;
  };
  /** 1 at the edge of the lids, more outside */
  const lid = (x: number, y: number, z: number) => { const px = x - ex, py = y - ey, pz = z - ez; return px * look[0] + py * look[1] + pz * look[2] < 0 ? 9 : Math.hypot((px * side[0] + pz * side[2]) / (r * sw), (sign * (px * up[0] + py * up[1] + pz * up[2])) / (r * sh * (sign * (px * up[0] + py * up[1] + pz * up[2]) > 0 ? LIDS[0] : LIDS[1]))); };
  return { f, lip, nose: at, eye: { lid, at: [ex, ey, ez] as V3, look, side, up: up.map((v) => v * sign) as V3 } };
}

export type Part = "spine" | "head" | "fore" | "hind";
/** everything about one animal that later steps ask for */
export function animalField(shape: Shape) {
  const { head } = shape, tails = [...shape.tail].reverse(), stump = shape.trunk[0]!, tail = boxedLoft(finer([...tails, stump], 3)), rump = boxedLoft(finer(shape.trunk, 3), shape.egg), neck = boxedLoft(finer(shape.neck, 3)), trunk: Sdf = (x, y, z) => melt(tail(x, y, z), rump(x, y, z), 0.09), muscle = lumpy(shape.lumps, shape.size > 0.2 ? 0.075 : 0.12),
    small = shape.fore.r[2] * 0.9, leg = { fore: limbOf(legRods(shape.fore), small), hind: limbOf(legRods(shape.hind), small) },
    foot = { fore: limbOf(footRods(shape.fore.at[3], shape.foot, false), shape.foot.wide * 0.16), hind: limbOf(footRods(shape.hind.at[3], shape.foot, true), shape.foot.wide * 0.16) }, low = Math.max(shape.fore.at[2][1], 0.12) * 1.25,
    skull = headField(head), cp = Math.cos(head.pitch), sp = Math.sin(head.pitch), L = head.long, flippers = shape.foot.kind === "web";
  /** a point as the head sees it */
  const toHead = (x: number, y: number, z: number, out: V3) => { const v = y - head.at[0], w = z - head.at[1]; out[0] = x / L; out[1] = (v * cp + w * sp) / L; out[2] = (w * cp - v * sp) / L; return out; };
  const fromHead = ([x, y, z]: V3): V3 => [x * L, head.at[0] + (y * cp - z * sp) * L, head.at[1] + (z * cp + y * sp) * L];
  const q: V3 = [0, 0, 0], reach = L * 1.5, limb = (which: "fore" | "hind", x: number, y: number, z: number) => {
    const d = leg[which](x, y, z);
    return y < low && d < 0.5 && !(flippers && which === "fore") ? melt(d, foot[which](x, y, z), small * 0.5) : d;
  };
  const part = {
    spine: (x: number, y: number, z: number) => muscle(melt(trunk(x, y, z), neck(x, y, z), 0.06), x, y, z),
    head: (x: number, y: number, z: number) => { toHead(x, y, z, q); return (q[0] ** 2 + q[1] ** 2 + (q[2] - 0.5) ** 2) * L * L > reach * reach ? 9 : skull.f(q[0], q[1], q[2]) * L; },
    fore: (x: number, y: number, z: number) => limb("fore", x, y, z), hind: (x: number, y: number, z: number) => limb("hind", x, y, z),
  };
  const f = (sx: number, y: number, z: number) => {
    const x = Math.abs(sx);
    let d = part.spine(x, y, z);
    const a = part.fore(x, y, z), b = part.hind(x, y, z), h = part.head(x, y, z), k = flippers ? 0.03 : 0.055 + 0.03 * Math.min(1, shape.fore.r[0] * 6);
    d = melt(melt(d, a, k), b, k * (flippers ? 1 : 1.7));
    d = melt(d, h, 0.055 * Math.min(1.3, L * 2.6));
    // soles stand flat on the ground
    return cut(d, -y, 0.006);
  };
  return { f, part, /** trunk, neck and tail without the muscles that lie on them */ spine: ((x, y, z) => Math.min(trunk(x, y, z), neck(x, y, z))) as Sdf, toHead, fromHead, eye: skull.eye, lip: skull.lip, nose: skull.nose };
}
/** How much light a point of the skin gets, from 0 to 1: rays go out all round it, some to the sky, some to the ground, and some are stopped by the animal itself. */
export function skylight(f: Sdf, [x, y, z]: V3, [nx, ny, nz]: V3) {
  const s = nz < 0 ? -1 : 1, a = -1 / (s + nz), b = nx * ny * a, RAYS = 14;
  let sum = 0;
  for (let i = 0; i < RAYS; i++) {
    const r = Math.sqrt((i + 0.5) / RAYS), w = i * 2.39996, u = r * Math.cos(w), v = r * Math.sin(w), t = Math.sqrt(1 - r * r),
      dx = u * (1 + s * nx * nx * a) + v * b + t * nx, dy = u * s * b + v * (s + ny * ny * a) + t * ny, dz = u * -s * nx + v * -ny + t * nz;
    let far = 0.02, light = 1;
    for (let k = 0; k < 6 && far < 0.5; k++) {
      const py = y + dy * far;
      if (py < 0) { light = 0.6; break; }
      const d = f(x + dx * far, py, z + dz * far);
      if (d < 0.004) { light = 0.1 + 0.9 * Math.min(1, far / 0.5) ** 2; break; }
      far += Math.max(d, 0.02);
    }
    sum += light;
  }
  return sum / RAYS;
}
export type AnimalField = ReturnType<typeof animalField>;
