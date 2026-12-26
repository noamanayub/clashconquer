// Turns the anatomy of one animal into a single skinned mesh: skin, ears, eyes, horns and claws in one draw call. Takes about a second, so a worker does it.
// @ts-expect-error three ships this module without types
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";
import { clamp, mix, ramp, TAU, type V3 } from "../avatar-geo";
import { Clay, type Spot } from "../creatures/dragon-clay";
import { blob, carve } from "../creatures/sculpt";
import { animalField, loft, skylight, type AnimalField } from "./field";
import { clumpAt } from "./fur-pixels";
import { paint, type Look, type Place } from "./markings";
import { SHAPES, type Kind, type Ring, type Shape } from "./shapes";
import { CHAIN, EAR, HEAD, joints, LEG, MUSCLE, MUSCLE_ON, SCAP, type Joints } from "./skeleton";

/** a grid that is finer where the zones ask for it, seen as an even one */
export function ruler(lo: number, hi: number, zones: readonly (readonly [from: number, to: number, fine: number])[]) {
  const cuts = [lo, hi, ...zones.flatMap(([a, b]) => [a, b])].filter((v) => v >= lo && v <= hi).sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1]! > 1e-9), warped = [0];
  for (let i = 1; i < cuts.length; i++) { const mid = (cuts[i]! + cuts[i - 1]!) / 2; warped.push(warped[i - 1]! + (cuts[i]! - cuts[i - 1]!) * Math.max(1, ...zones.filter(([a, b]) => mid > a && mid < b).map((z) => z[2]))); }
  const real = (w: number) => { let i = 1; while (i < cuts.length - 1 && w > warped[i]!) i++; return cuts[i - 1]! + ((w - warped[i - 1]!) / (warped[i]! - warped[i - 1]!)) * (cuts[i]! - cuts[i - 1]!); };
  return { real, end: warped[warped.length - 1]! };
}

/** the middle line of the body as one row of slices: how far along the hair and the bones every slice is */
function middle(shape: Shape, { line }: Joints) {
  const { head, trunk, neck, tail, tiles } = shape, cp = Math.cos(head.pitch), sp = Math.sin(head.pitch),
    skull = [0.2, 0.5, 0.95].map((k): Ring => { const r = head.rings.reduce((a, b) => (Math.abs(b[1] - k) < Math.abs(a[1] - k) ? b : a)); return [head.at[0] + (r[0] * cp - k * sp) * head.long, head.at[1] + (k * cp + r[0] * sp) * head.long, r[2] * head.long, r[3] * head.long]; }),
    all = loft([...[...tail].reverse(), ...trunk.slice(0, -1), ...neck.slice(1), ...skull]), { rings } = all, bone: number[] = [], run: number[] = [];
  for (let i = 0, from = 0; i < rings.length; i++) {
    const [y, z, high, wide] = rings[i]!;
    let best = 9, c = from;
    for (let s = Math.floor(from); s < line.length - 1; s++) {
      const [ay, az] = line[s]!, dy = line[s + 1]![0] - ay, dz = line[s + 1]![1] - az, t = clamp(((y - ay) * dy + (z - az) * dz) / (dy * dy + dz * dz)), d = Math.hypot(y - ay - dy * t, z - az - dz * t);
      if (d < best - 1e-6) { best = d; c = s + t; }
    }
    bone.push((from = Math.min(c, CHAIN.length - 0.01)));
    const before = rings[i - 1];
    run.push(before ? run[i - 1]! + (Math.hypot(y - before[0], z - before[1]) * tiles[0]) / (TAU * Math.max(0.03, (high + wide + before[2] + before[3]) / 4)) : 0);
  }
  return { ...all, bone, run };
}
/** the line of a leg, from the shoulder blade or the hip down to the toes */
function limb(leg: Shape["fore"], tiles: number, foot: Shape["foot"]) {
  const pts: V3[] = [...(leg.top ? [leg.top] : []), ...leg.at, [leg.at[3][0], leg.at[3][1] * 0.6, leg.at[3][2] + foot.long]], r = [...(leg.top ? [leg.r[0]] : []), ...leg.r, leg.r[3]], run = [0], at = { seg: 0, t: 0, around: 0 };
  for (let i = 1; i < pts.length; i++) run.push(run[i - 1]! + (Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1], pts[i]![2] - pts[i - 1]![2]) * tiles) / (TAU * ((r[i]! + r[i - 1]!) / 2)));
  const find = (x: number, y: number, z: number) => {
    let best = 9;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay, az] = pts[i]!, dx = pts[i + 1]![0] - ax, dy = pts[i + 1]![1] - ay, dz = pts[i + 1]![2] - az, t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz)), u = x - ax - dx * t, v = y - ay - dy * t, w = z - az - dz * t, d = Math.hypot(u, v, w) - mix(r[i]!, r[i + 1]!, t);
      if (d < best) { const l = Math.hypot(dy, dz); best = d; at.seg = i; at.t = t; at.around = Math.atan2((w * -dy + v * dz) / l, u); }
    }
    return best;
  };
  return { find, at, run, pts, r };
}
type Pull = [bone: number, pull: number];
/** shares a point between the bones on both sides of a joint; `soft` is how far that reaches along the bone */
function between(out: Pull[], c: number, bones: readonly number[], soft: number, strength: number) {
  const i = Math.min(bones.length - 1, Math.floor(c)), f = c - i, back = f < 0.5, other = clamp(back ? i - 1 : i + 1, 0, bones.length - 1), k = clamp(0.5 - (back ? f : 1 - f) / (2 * soft), 0, 0.5);
  out.push([bones[i]!, (1 - k) * strength], [bones[other]!, k * strength]);
}

/** ears, eyes, horns, claws: grids that stand in the skin */
function parts(kind: Kind, shape: Shape, field: AnimalField) {
  const clay = new Clay(), list: { from: number; to: number; as: "ear" | "eye" | "horn" | "claw" | "bill" }[] = [], { head } = shape, { at: eyeAt, look, side, up } = field.eye;
  const made = (as: "ear" | "eye" | "horn" | "claw" | "bill", make: () => void) => { const from = clay.count; make(); list.push({ from, to: clay.count, as }); }, put = (s: Spot, p: V3) => { const [x, y, z] = field.fromHead(p); s.p[0] = x; s.p[1] = y; s.p[2] = z; };
  const from = clay.mark();
  made("eye", () => clay.sheet({ rows: 8, cols: 14, round: true, flip: true }, (j, i, s) => {
    const a = (i / 14) * TAU, b = (j / 8) * 1.75, r = Math.sin(b), c = Math.cos(b), u = Math.cos(a) * r, v = Math.sin(a) * r;
    put(s, [0, 1, 2].map((k) => eyeAt[k]! + (side[k]! * u + up[k]! * v + look[k]! * c) * head.eye.r) as V3);
    s.uv[0] = b > 1.57 ? u / r : u; s.uv[1] = b > 1.57 ? v / r : v; s.tone = [0, 0, 0, 0]; s.hang(HEAD, 1);
  }));
  const { ear } = head;
  if (ear) made("ear", () => {
    const rows = kind === "rabbit" ? 14 : 10, cols = 18, c = [0, 1, 2].map((k) => 2 * (ear.at[k]! + ear.bend[k]!) - 0.5 * (2 * ear.at[k]! + ear.tip[k]!)), t: V3 = [0, 0, 0], f: V3 = [0, 0, 0], w: V3 = [0, 0, 0];
    clay.sheet({ rows, cols, round: true }, (j, i, s) => {
      const v = (j / rows) ** 0.9, a = (i / cols) * TAU, across = -Math.cos(a), front = Math.sin(a) > 0;
      for (let k = 0; k < 3; k++) t[k] = 2 * (1 - v) * (c[k]! - ear.at[k]!) + 2 * v * (ear.at[k]! + ear.tip[k]! - c[k]!);
      const tl = Math.hypot(...t), dot = (ear.open[0] * t[0] + ear.open[1] * t[1] + ear.open[2] * t[2]) / (tl * tl);
      for (let k = 0; k < 3; k++) f[k] = ear.open[k]! - t[k]! * dot;
      const fl = Math.hypot(...f);
      for (let k = 0; k < 3; k++) { f[k]! /= fl; t[k]! /= tl; }
      w[0] = t[1] * f[2] - t[2] * f[1]; w[1] = t[2] * f[0] - t[0] * f[2]; w[2] = t[0] * f[1] - t[1] * f[0];
      const wide = ear.wide * 1.32 * (kind === "dog" ? v + 0.03 : v + 0.1) ** (kind === "dog" ? 0.55 : 0.33) * Math.max(0, 1 - v) ** (0.95 - 0.55 * ear.round), thick = (ear.wide * 0.11 * (1 - v) + 0.006) * Math.sin(a) ** 2, deep = ear.cup * wide * (across * across - 0.55) + (front ? thick * 0.4 : -thick);
      put(s, [0, 1, 2].map((k) => (1 - v) * (1 - v) * ear.at[k]! + 2 * v * (1 - v) * c[k]! + v * v * (ear.at[k]! + ear.tip[k]!) + w[k]! * across * wide + f[k]! * deep) as V3);
      // front of the leaf, how near its rim, how far from its root
      s.tone = [front ? 1 : 0, Math.abs(across), v, 0]; s.uv[0] = across * ear.wide * 6; s.uv[1] = -v * Math.hypot(...ear.tip) * 5; s.hang(EAR, clamp(0.35 + v * 3), HEAD, 1 - clamp(0.35 + v * 3));
    });
  });
  const horn = (as: "horn" | "bill" | "claw", points: V3[], radius: (t: number) => number, { cols = 7, per = 4, flat = 1, bone = HEAD, own = true } = {}, plate = false) => made(as, () => clay.spike(points, { cols, per, flat, radius: (t) => (t > 0.999 ? 0.0006 : radius(t)), tile: 6 }, (s, t) => { if (own) put(s, [...s.p]); s.tone = [t, plate ? 1 : 0, 0, 0]; s.hang(bone, 1); }));
  if (kind === "stag") {
    // the beams lean back over the neck and spread wide
    const beam = (points: V3[], radius: (t: number) => number, more = {}) => horn("horn", points.map(([x, y, z]): V3 => [x * 1.4, y * 1.05, z - 0.42 * (y - 0.13)]), (t) => radius(t) * 1.3, more), taper = (r: number) => (t: number) => r * (1 - 0.75 * t) * (1 + 0.1 * Math.sin(t * 40));
    beam([[0.05, 0.13, 0.09], [0.13, 0.42, -0.04], [0.36, 0.82, -0.26], [0.6, 1.2, -0.22], [0.68, 1.58, 0.02], [0.6, 1.88, 0.22]], (t) => (t < 0.06 ? 0.062 : 0.045 * (1 - 0.62 * t) * (1 + 0.08 * Math.sin(t * 60))), { cols: 8, per: 5 });
    beam([[0.075, 0.23, 0.06], [0.11, 0.34, 0.24], [0.13, 0.56, 0.42]], taper(0.036)); beam([[0.12, 0.38, -0.02], [0.2, 0.46, 0.18], [0.24, 0.66, 0.32]], taper(0.03));
    beam([[0.45, 0.95, -0.28], [0.46, 1.04, -0.02], [0.42, 1.26, 0.18]], taper(0.03)); beam([[0.63, 1.27, -0.18], [0.8, 1.52, -0.26], [0.84, 1.8, -0.2]], taper(0.026)); beam([[0.68, 1.54, 0.0], [0.82, 1.72, 0.1], [0.84, 1.92, 0.22]], taper(0.022));
  }
  if (kind === "goat") horn("horn", [[0.055, 0.15, 0.19], [0.085, 0.42, 0.16], [0.14, 0.7, -0.04], [0.22, 0.78, -0.36], [0.31, 0.62, -0.62], [0.36, 0.42, -0.7]], (t) => 0.07 * (1 - t) ** 0.75 * (1 + 0.07 * Math.sin(t * 75)), { cols: 9, per: 7, flat: 0.72 });
  if (shape.foot.kind === "paw" && !["cat", "lion", "lioness", "rabbit"].includes(kind)) {
    const { wide: w, long: l } = shape.foot, big = kind === "bear" || kind === "polarBear" ? 1.5 : 0.8;
    for (const [leg, first] of [[shape.fore, LEG], [shape.hind, LEG + 8]] as const) [-0.78, -0.27, 0.27, 0.78].forEach((s, i) => {
      const x = leg.at[3][0] + s * w * 1.0, z = leg.at[3][2] + l * (i % 3 ? 1 : 0.78), t = w * 0.33;
      horn("claw", [[x, t * 0.85, z + t * 0.3], [x, t * 0.85, z + t * (0.6 + 0.5 * big)], [x, t * 0.15, z + t * (0.75 + 0.95 * big)]], (k) => t * 0.3 * (1 - k * 0.85), { cols: 5, per: 2, bone: first + 3, own: false });
    });
  }
  if (["cat", "lion", "lioness"].includes(kind)) made("horn", () => { for (let k = 0; k < 6; k++) {
    // whiskers, bowed a little by their own weight
    const y = -0.07 - (k % 3) * 0.028, z = head.lumps[1]![2] + 0.02 - (k >> 1) * 0.022, long = (kind === "cat" ? 0.52 : 0.34) * (1 - 0.12 * (k % 3)), out = 0.55 + k * 0.05, lift = 0.16 - 0.14 * (k % 3);
    clay.spike([0, 0.33, 0.66, 1].map((t): V3 => [0.08 + long * t * 0.92, y + long * (lift * t - 0.22 * t * t), z + long * t * (0.62 - out)]), { cols: 3, per: 2, radius: (t) => 0.0032 * (1 - 0.85 * t) }, (s) => { put(s, [...s.p]); s.tone = [1, 0, 0, 0]; s.hang(HEAD, 1); });
  } });
  clay.mirror(from, (b) => (b === EAR ? EAR + 1 : b >= LEG ? b + 4 : b));
  const half = list.length, twin = clay.count / 2;
  for (let i = 0; i < half; i++) list.push({ ...list[i]!, from: list[i]!.from + twin, to: list[i]!.to + twin });
  if (kind === "penguin") {
    horn("bill", [[0, 0.03, 0.4], [0, 0.035, 0.75], [0, 0.01, 1.2], [0, -0.09, 1.6]], (t) => 0.085 * (1 - t) ** 0.75, { cols: 10 });
    horn("bill", [[0, -0.05, 0.42], [0, -0.05, 0.75], [0, -0.06, 1.15], [0, -0.12, 1.5]], (t) => 0.065 * (1 - t) ** 0.7, { cols: 8 }, true);
  }
  return { ...clay.pack(), list };
}

export interface AnimalMesh {
  position: Float32Array; normal: Float32Array; /** where in the hair texture: along the body, along the leg */ aFur: Float32Array; /** pale, back, dark, bare */ aTone: Uint8Array; /** hair length, leg or body, horn, eye */ aCoat: Uint8Array; /** the way the hair lies, and how open the place is to light */ aFlow: Int8Array;
  skinIndex: Uint8Array; skinWeight: Uint8Array; near: Uint16Array; far: Uint16Array; /** what the shells of loose hair are drawn with */ hair: Uint16Array; strands: Uint16Array;
}

/** moves the lengthwise places in the hair texture until neighbours lie as far apart as `rate` asks for */
function smoothRun(index: Uint32Array, at: Float32Array, tiles: readonly [number, number], describe: (i: number) => { fur: number[]; rate: readonly [V3, V3] }) {
  const points = [...new Set(index)], n = points.length, order = new Map(points.map((p, i) => [p, i])), all = points.map(describe), next: number[][] = points.map(() => []), seen = new Set<number>();
  for (let k = 0; k < index.length; k += 3) for (let c = 0; c < 3; c++) { const i = order.get(index[k + c]!)!, j = order.get(index[k + ((c + 1) % 3)]!)!; if (!seen.has(i * n + j)) { seen.add(i * n + j); seen.add(j * n + i); next[i]!.push(j); next[j]!.push(i); } }
  // round the body the slices jump from one to the next: neighbours even each other out, across the seam too
  for (const [slot, whole] of [[0, tiles[0]], [2, tiles[1]]] as const) for (let round = 0; round < 7; round++) for (let i = 0; i < n; i++) {
    const own = all[i]!.fur[slot]!, list = next[i]!;
    let sum = 0;
    for (const j of list) { const d = all[j]!.fur[slot]! - own; sum += d - Math.round(d / whole) * whole; }
    if (list.length) all[i]!.fur[slot] = (own + (0.6 * sum) / list.length + whole) % whole;
  }
  for (const [which, slot] of [[0, 1], [1, 3]] as const) {
    const value = Float64Array.from(all, (p) => p.fur[slot]!), step = next.map((list, i) => Float64Array.from(list, (j) => [0, 1, 2].reduce((d, c) => d + 0.5 * (all[i]!.rate[which][c]! + all[j]!.rate[which][c]!) * (at[points[i]! * 3 + c]! - at[points[j]! * 3 + c]!), 0)));
    for (let round = 0; round < 240; round++) for (let i = 0; i < n; i++) { const list = next[i]!, d = step[i]!; let sum = 0; for (let k = 0; k < list.length; k++) sum += value[list[k]!]! + d[k]!; if (list.length) value[i]! += 1.7 * (sum / list.length - value[i]!); }
    all.forEach((p, i) => { p.fur[slot] = value[i]!; });
  }
}

export async function sculptAnimal(kind: Kind): Promise<AnimalMesh> {
  await MeshoptSimplifier.ready;
  const shape = SHAPES[kind], field = animalField(shape), { f } = field, bones = joints(shape), { head, size } = shape, L = head.long;
  // ---- how large it is, and where the grid must be fine ----
  const box = [9, -9, 9, -9], far = (y: number, z: number, r: number) => { box[0] = Math.min(box[0]!, y - r); box[1] = Math.max(box[1]!, y + r); box[2] = Math.min(box[2]!, z - r); box[3] = Math.max(box[3]!, z + r); };
  for (const [y, z, h] of [...shape.trunk, ...shape.neck, ...shape.tail]) far(y, z, h);
  const skullBox = [9, -9, 9, -9];
  for (const [y, z, h] of head.rings) { const [, v, w] = field.fromHead([0, y, z]), r = (h + 0.07) * L; far(v, w, r); skullBox[0] = Math.min(skullBox[0]!, v - r); skullBox[1] = Math.max(skullBox[1]!, v + r); skullBox[2] = Math.min(skullBox[2]!, w - r); skullBox[3] = Math.max(skullBox[3]!, w + r); }
  for (const [, y, z, , ry, rz] of shape.lumps) far(y, z, Math.max(ry, rz));
  const reach = shape.foot.long * 1.5;
  for (const leg of [shape.fore, shape.hind]) for (const [i, [, y, z]] of leg.at.entries()) far(y, z, i > 2 ? reach : leg.r[i]!);
  const wide = Math.max(...[...shape.trunk].map((r) => r[3]), ...shape.lumps.map((l) => l[0] + l[3]), ...[shape.fore, shape.hind].flatMap((leg) => leg.at.map((p, i) => p[0] + Math.max(leg.r[i]!, shape.foot.wide * 1.4)))) + 0.05,
    step = 0.0128 * Math.max(1, (box[3]! - box[2]!) / 1.6), fine = clamp((step * 78) / L, 1, 3.4), cheek = Math.max(...head.rings.map((r) => r[3])) * L + 0.02,
    X = ruler(-wide, wide, [[-cheek, cheek, fine * 0.85]]), Y = ruler(-0.03, box[1]! + 0.04, [[skullBox[0]!, skullBox[1]!, fine], [-0.03, 0.09, 1.9]]), Z = ruler(box[2]! - 0.04, box[3]! + 0.04, [[skullBox[2]!, skullBox[3]!, fine]]);
  const net = carve((x, y, z) => f(X.real(x), Y.real(y), Z.real(z)), [0, X.end, 0, Y.end, 0, Z.end], step), count = net.pos.length / 3, real = new Float32Array(count * 3), normal = new Float32Array(count * 3), detail = new Float32Array(count * 6), open = new Float32Array(count);
  const n: V3 = [0, 0, 0], axes = [X, Y, Z], h = step * 0.05;
  for (let i = 0; i < count; i++) {
    // back from the evened-out grid: a slope grows steeper where the grid was stretched
    for (let c = 0; c < 3; c++) { const w = net.pos[i * 3 + c]!, axis = axes[c]!; real[i * 3 + c] = axis.real(w); n[c] = (net.nor[i * 3 + c]! * 2 * h) / (axis.real(w + h) - axis.real(w - h)); }
    const l = Math.hypot(...n), x = real[i * 3]!, y = real[i * 3 + 1]!, z = real[i * 3 + 2]!;
    for (let c = 0; c < 3; c++) n[c] = n[c]! / l;
    normal.set(n, i * 3);
    open[i] = clamp(0.5 * f(x + n[0] * 0.014, y + n[1] * 0.014, z + n[2] * 0.014) / 0.014 + 0.5 * f(x + n[0] * 0.05, y + n[1] * 0.05, z + n[2] * 0.05) / 0.05);
    detail.set([...n, open[i]!, 0, 0], i * 6);
  }
  // the evened-out grid is what gets thinned: the head keeps more of its points than the flanks
  const thin = (index: Uint32Array, triangles: number, error: number) => (MeshoptSimplifier.simplifyWithAttributes(index, net.pos, 3, detail, 6, [0.25, 0.25, 0.25, 0.12, 0, 0], null, Math.min(index.length, triangles * 3), error) as [Uint32Array])[0],
    nearIndex = thin(net.idx, 8600, 0.03), hairIndex = thin(nearIndex, 4200, 0.05), farIndex = thin(nearIndex, 1100, 0.08);

  // ---- hair, colour and bones of every point that is left ----
  const line = middle(shape, bones), legs = { fore: limb(shape.fore, shape.tiles[1], shape.foot), hind: limb(shape.hind, shape.tiles[1], shape.foot) }, upright = shape.foot.kind === "web", look: Look = { pale: 0, back: 0, dark: 0, bare: 0, long: 0, horn: 0, strand: 0 };
  const place: Place = { x: 0, y: 0, z: 0, n: [0, 0, 0], down: 0, tail: 0, skull: [0, 0, 0], head: 0, fore: 0, hind: 0, limb: 0, eye: 9, nose: 9, lip: 9 };
  const tailEnd = line.rings.length - 1 - (shape.trunk.length - 1 + shape.neck.length - 1 + 3), pulls: Pull[] = [];
  interface Point { fur: [number, number, number, number]; /** how fast the hair texture should run here, along the body and along the leg */ rate: readonly [V3, V3]; tone: number[]; coat: number[]; flow: V3; open: number; strand: number; head: number; pulls: Pull[] }
  const known = new Map<number, Point>();
  const describe = (i: number): Point => {
    const had = known.get(i);
    if (had) return had;
    const x = real[i * 3]!, y = real[i * 3 + 1]!, z = real[i * 3 + 2]!, ax = Math.abs(x), s = x < 0 ? -1 : 1, nx = normal[i * 3]!, ny = normal[i * 3 + 1]!, nz = normal[i * 3 + 2]!;
    line.f(ax, y, z);
    const { seg, t } = line.at, a = line.rings[seg]!, b = line.rings[seg + 1]!, dy = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dy, dz), up = ((y - a[0] - dy * t) * dz - (z - a[1] - dz * t) * dy) / l, around = Math.atan2(x, up) / TAU + 0.5, bone = mix(line.bone[seg]!, line.bone[seg + 1]!, t);
    const dSpine = field.spine(ax, y, z), dHead = field.part.head(ax, y, z), dFore = field.part.fore(ax, y, z), dHind = field.part.hind(ax, y, z), front = dFore < dHind, dLeg = Math.min(dFore, dHind), which = front ? legs.fore : legs.hind;
    const wHead = dHead > 5 ? 0 : ramp(-0.03, 0.05, dSpine - dHead + 0.02), melted = upright ? 0.012 : 0.06, wLeg = (1 - wHead) * ramp(-melted, melted, dSpine - dLeg);
    which.find(ax, y, z);
    const limbAt = which.at.seg + which.at.t, c = front && !upright ? limbAt : limbAt + 1;
    // ---- bones ----
    pulls.length = 0;
    if (wHead > 0) pulls.push([HEAD, wHead * (1 - wLeg)]);
    if (wHead < 1) between(pulls, Math.min(bone, CHAIN.length - 0.75), CHAIN, 0.5, (1 - wHead) * (1 - wLeg));
    if (wLeg > 0) {
      const first = LEG + (front ? 0 : 8) + (s < 0 ? 4 : 0), chain = front && !upright ? [SCAP + (s < 0 ? 1 : 0), first, first + 1, first + 2, first + 3] : [first, first + 1, first + 2, first + 3];
      between(pulls, Math.min(limbAt, chain.length - 0.01), chain, 0.36, wLeg);
    }
    const byBone = new Map<number, number>();
    for (const [b, w] of pulls) byBone.set(b, (byBone.get(b) ?? 0) + w);
    // the belly of a muscle takes over from the bone it lies on
    MUSCLE_ON.forEach((on, k) => {
      const has = byBone.get(on), [mx, my, mz] = bones.at[MUSCLE + k]!, r = k > 3 ? shape.neck[1]![2] : (k > 1 ? shape.hind : shape.fore).r[0] * 1.25, take = has ? 0.95 * ramp(1, 0.25, Math.hypot((x - mx) * 0.7, (y - my) * 0.75, z - mz) / r) : 0;
      if (take > 0.02) { byBone.set(on, has! * (1 - take)); byBone.set(MUSCLE + k, has! * take); }
    });
    const best = [...byBone].sort((p, q) => q[1] - p[1]).slice(0, 4), sum = best.reduce((q, [, w]) => q + w, 0);
    // ---- which way the hair lies: from the nose to the tail, down the legs, a little downhill on the flanks ----
    const [p, q] = [which.pts[which.at.seg]!, which.pts[which.at.seg + 1]!], ll = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), flow: V3 = [mix(0, (s * (q[0] - p[0])) / ll, wLeg), mix(-dy / l - 0.35 * ax / Math.max(0.05, a[3]), (q[1] - p[1]) / ll, wLeg), mix(-dz / l, (q[2] - p[2]) / ll, wLeg)], into = flow[0] * nx + flow[1] * ny + flow[2] * nz;
    flow[0] -= nx * into; flow[1] -= ny * into; flow[2] -= nz * into;
    const fl = Math.hypot(...flow) || 1, lay = (d: V3, tiles: number, r: number): V3 => { const inward = d[0] * nx + d[1] * ny + d[2] * nz, k = (0.62 * tiles) / (TAU * Math.max(0.03, r)); return [(d[0] - nx * inward) * k, (d[1] - ny * inward) * k, (d[2] - nz * inward) * k]; };
    for (let k = 0; k < 3; k++) flow[k]! /= fl;
    // ---- markings ----
    place.x = ax; place.y = y; place.z = z; place.n = [nx * s, ny, nz]; place.down = Math.abs(Math.atan2(ax, up)) / Math.PI; place.tail = seg < tailEnd && wLeg < 0.4 ? 1 - (seg + t) / tailEnd : 0;
    field.toHead(ax, y, z, place.skull); place.head = wHead; place.fore = front ? wLeg : 0; place.hind = front ? 0 : wLeg; place.limb = c;
    const [hx, hy, hz] = place.skull, e = field.eye.at, o = field.nose;
    place.eye = Math.hypot(hx - e[0], hy - e[1], hz - e[2]) / head.eye.r;
    place.lip = hz > head.mouth.from - 0.02 && hz < head.mouth.to && hy < 0 ? Math.abs(hy - field.lip(hz)) + 0.02 * ramp(head.mouth.from + 0.08, head.mouth.from - 0.02, hz) : 9;
    place.nose = blob(hx, hy, hz, o[0], o[1], o[2], o[3], o[4], o[5]);
    paint(kind, place, look);
    const point: Point = { head: wHead, strand: look.strand, open: skylight(f, [x, y, z], [nx, ny, nz]), rate: [lay([0, -dy / l, -dz / l], shape.tiles[0], mix(a[2] + a[3], b[2] + b[3], t) / 2), lay([(s * (q[0] - p[0])) / ll, (q[1] - p[1]) / ll, (q[2] - p[2]) / ll], shape.tiles[1], which.r[which.at.seg]!)], fur: [around * shape.tiles[0], -mix(line.run[seg]!, line.run[seg + 1]!, t) * 0.62, ((s > 0 ? which.at.around : Math.PI - which.at.around) / TAU) * shape.tiles[1], mix(which.run[which.at.seg]!, which.run[which.at.seg + 1]!, which.at.t) * 0.62], tone: [look.pale, look.back, look.dark, look.bare], coat: [look.long, ramp(0.35, 0.75, wLeg) * (upright ? 1 : ramp(front ? 1.5 : 1.35, front ? 1.95 : 1.85, c)), look.horn, wHead * 0.4 * ramp(1.25, 1.0, field.eye.lid(hx, hy, hz))], flow, pulls: best.map(([b, w]) => [b, w / sum]) };
    known.set(i, point);
    return point;
  };
  // The slices tell little about a chest or a rump that faces along the body: there the hair is laid out again, so that it runs on evenly over the skin.
  smoothRun(nearIndex, real, shape.tiles, describe);
  // Hair turns in a whorl on each side of the chest and before each hip: the picture of the hair and the way it lies turn together.
  if (!upright) for (const s of [1, -1]) for (const [hx, hy, hz] of [[shape.fore.at[0][0] * 1.2, shape.fore.at[0][1] + 0.05, shape.fore.at[0][2] + 0.08], [shape.hind.at[1][0], mix(shape.hind.at[0][1], shape.hind.at[1][1], 0.35), shape.hind.at[1][2] + 0.09]]) {
    let mid: Point | null = null, close = 9;
    for (const [i, p] of known) { const d = Math.hypot(real[i * 3]! - s * hx!, real[i * 3 + 1]! - hy!, real[i * 3 + 2]! - hz!); if (d < close) { close = d; mid = p; } }
    const [u0, v0] = [mid!.fur[0], mid!.fur[1]];
    for (const [i, p] of known) {
      const turn = s * 0.7 * Math.exp(-(((real[i * 3]! - s * hx!) ** 2 + (real[i * 3 + 1]! - hy!) ** 2 + (real[i * 3 + 2]! - hz!) ** 2) / 0.075 ** 2));
      if (Math.abs(turn) < 0.03) continue;
      const sin = Math.sin(turn), cos = Math.cos(turn), far = p.fur[0] - u0, du = far - Math.round(far / shape.tiles[0]) * shape.tiles[0], dv = (p.fur[1] - v0) / 0.62, [a, b, c] = p.flow, nx = normal[i * 3]!, ny = normal[i * 3 + 1]!, nz = normal[i * 3 + 2]!;
      p.fur[0] = (u0 + du * cos + dv * sin + shape.tiles[0]) % shape.tiles[0]; p.fur[1] = v0 + (dv * cos - du * sin) * 0.62;
      p.flow = [a * cos - (b * nz - c * ny) * sin, b * cos - (c * nx - a * nz) * sin, c * cos - (a * ny - b * nx) * sin];
    }
  }
  const position: number[] = [], normals: number[] = [], fur: number[] = [], tone: number[] = [], coat: number[] = [], flow: number[] = [], bone: number[] = [], pull: number[] = [], near: number[] = [], shell: number[] = [], lod: number[] = [], same = new Map<string, number>(), origin: Point[] = [], byte = (v: number) => Math.round(clamp(v) * 255);
  const pushBones = (list: readonly Pull[]) => {
    const w = [0, 1, 2, 3].map((k) => byte(list[k]?.[1] ?? 0));
    w[0]! += 255 - w[0]! - w[1]! - w[2]! - w[3]!;
    for (let k = 0; k < 4; k++) { bone.push(list[k]?.[0] ?? 0); pull.push(w[k]!); }
  };
  // hair that runs once round the body begins again under the belly: points there are doubled
  for (const [from, to] of [[nearIndex, near], [hairIndex, shell], [farIndex, lod]] as const) for (let k = 0; k < from.length; k += 3) {
    const tri = [from[k]!, from[k + 1]!, from[k + 2]!].map(describe), turn = [shape.tiles[0], shape.tiles[1]].map((whole, uv) => { const u = tri.map((p) => p.fur[uv * 2]!), top = Math.max(...u); return u.map((v) => (top - v > whole / 2 ? whole : 0)); });
    for (let c = 0; c < 3; c++) {
      const v = from[k + c]!, key = `${v},${turn[0]![c]},${turn[1]![c]}`;
      let i = same.get(key);
      if (i === undefined) {
        const p = tri[c]!;
        same.set(key, (i = position.length / 3)); origin.push(p);
        for (let a = 0; a < 3; a++) { position.push(real[v * 3 + a]! * size); normals.push(normal[v * 3 + a]!); flow.push(Math.round(p.flow[a]! * 127)); }
        flow.push(Math.round(p.open * 127)); fur.push(p.fur[0] + turn[0]![c]!, p.fur[1], p.fur[2] + turn[1]![c]!, p.fur[3]); tone.push(...p.tone.map(byte)); coat.push(...p.coat.map(byte)); pushBones(p.pulls);
      }
      to.push(i);
    }
  }
  // ---- what stands in the skin ----
  const strands: number[] = [], tris = near.length / 3, upTo = new Float64Array(tris), at3 = (list: readonly number[], i: number): V3 => [list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!];
  for (let k = 0, sum = 0; k < tris; k++) {
    const [a, b, c] = [0, 1, 2].map((e) => at3(position, near[k * 3 + e]!)) as [V3, V3, V3], [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    upTo[k] = sum += (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2 / size ** 2) * Math.min(...[0, 1, 2].map((e) => origin[near[k * 3 + e]!]!.strand)) ** 0.7;
  }
  // A strand is a narrow ribbon of a few hairs, rooted in the skin and lying the way the coat lies. Everything about it but its shape comes from the point it grows from.
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, whole = upTo[tris - 1] ?? 0, many = Math.round(Math.min(shape.strands[0], (whole * 260) / Math.max(0.03, shape.strands[1]))), ROWS = 4, girth = Math.sqrt(2 * whole / Math.max(1, many));
  for (let s = 0, k = 0; s < many; s++) {
    const target = ((s + rnd()) / many) * whole;
    while (k < tris - 1 && upTo[k]! < target) k++;
    const e = Math.floor(rnd() * 3), i = near[k * 3 + e]!, other = near[k * 3 + ((e + 1) % 3)]!, third = near[k * 3 + ((e + 2) % 3)]!, p = origin[i]!, wa = rnd() * 0.6, wb = rnd() * (0.9 - wa), w = 1 - wa - wb, blend = (list: readonly number[], n: number, c: number) => list[i * n + c]! * w + list[other * n + c]! * wa + list[third * n + c]! * wb;
    const root = [0, 1, 2].map((c) => blend(position, 3, c) / size) as V3, n = [0, 1, 2].map((c) => blend(normals, 3, c)) as V3, lie = p.flow, u0 = blend(fur, 4, 0), v0 = blend(fur, 4, 1), tuft = clumpAt(u0, v0), rate = Math.max(1, Math.hypot(...p.rate[0]) / 0.62), across: V3 = [lie[1] * n[2] - lie[2] * n[1], lie[2] * n[0] - lie[0] * n[2], lie[0] * n[1] - lie[1] * n[0]];
    const long = shape.strands[1] * p.strand * (0.65 + 0.35 * rnd()) * (0.75 + 0.5 * tuft.id), wide = Math.min(0.012, girth * 0.7) * (0.75 + 0.5 * rnd()), roll = (rnd() - 0.5) * 1.5, first = position.length / 3, pt: V3 = [...root], dir = [0, 1, 2].map((c) => n[c]! * shape.strands[2] * (1 + 1.5 * p.head) + lie[c]!) as V3, draw = (tuft.u / rate) * 0.75;
    for (let r = 0; r < ROWS; r++) {
      const t = r / (ROWS - 1);
      if (r) {
        for (let c = 0; c < 3; c++) dir[c]! += lie[c]! * 0.45 - (c === 1 ? shape.strands[3] : 0);
        const l = Math.hypot(...dir);
        for (let c = 0; c < 3; c++) { dir[c]! /= l; pt[c]! += (dir[c]! * long + across[c]! * draw) / (ROWS - 1); }
        const d = f(...pt), clear = 0.004 + 0.012 * t;
        if (d < clear) for (let c = 0; c < 3; c++) pt[c]! += n[c]! * (clear - d);
      }
      const half = wide * (1 - 0.55 * t), sx = Math.cos(roll), sy = Math.sin(roll);
      for (const side of [-1, 1]) {
        for (let c = 0; c < 3; c++) { position.push((pt[c]! + (across[c]! * sx + n[c]! * sy * Math.min(1, t * 2)) * half * side) * size); normals.push(n[c]!); flow.push(Math.round((dir[c]! / Math.max(1, Math.hypot(...dir))) * 127)); }
        flow.push(Math.round(p.open * 127)); fur.push(u0 + side * half * rate, v0 + long * t * rate * 0.62, 0, 0); tone.push(...p.tone.map(byte)); coat.push(byte(p.coat[0]!), 0, 0, byte(0.02 + 0.98 * t)); pushBones(p.pulls);
      }
      if (r) { const q = first + r * 2; strands.push(q - 2, q - 1, q, q - 1, q + 1, q); }
    }
  }
  const more = parts(kind, shape, field), base = position.length / 3;
  // for an eye the hair direction is the way it looks
  const gaze = field.fromHead(field.eye.look).map((c, k) => (c - [0, ...head.at][k]!) / L * 127);
  for (const { from, to, as } of more.list) for (let i = from; i < to; i++) {
    const [a, b, c] = [more.tone[i * 4]!, more.tone[i * 4 + 1]!, more.tone[i * 4 + 2]!], [u, v] = [more.uv[i * 2]!, more.uv[i * 2 + 1]!], ear = as === "ear";
    if (ear) paint(kind, { ...place, head: 1, fore: 0, hind: 0, tail: 0, down: 0, eye: 9, nose: 9, lip: 9, skull: [0.3, 0.3, 0.05], n: [0, 1, 0], ear: { inside: a, rim: b, out: c } }, look);
    tone.push(...(ear ? [look.pale, look.back, look.dark, look.bare] : as === "claw" ? [0, 0, 0, 1] : as === "bill" ? [0, 0, 0, b && a > 0.1 && a < 0.8 ? 0 : 1] : [0, 0, 0, 0]).map(byte));
    coat.push(...(ear ? [look.long, 0, look.horn, 0] : as === "horn" ? [0, 0, 1, 0] : as === "eye" ? [0, 0, 0, 1] : as === "bill" && b && a > 0.1 && a < 0.8 ? [0, 0, 1, 0] : [0, 0, 0, 0]).map(byte));
    fur.push(u, v, a, 0);
    if (as === "eye") flow.push(Math.round(gaze[0]! * Math.sign(more.pos[i * 3]!)), Math.round(gaze[1]!), Math.round(gaze[2]!)); else flow.push(0, ear ? 90 : 0, ear ? -90 : 0);
    flow.push(Math.round((ear && a ? 0.35 + 0.65 * Math.max(b ** 2, c) : as === "horn" ? 0.45 + 0.55 * a : 1) * 127));
  }
  // one at a time: the parts come in the order they were made
  const order = more.list.flatMap(({ from, to }) => Array.from({ length: to - from }, (_, i) => from + i)), at = new Map(order.map((v, i) => [v, base + i]));
  for (const v of order) { for (let a = 0; a < 3; a++) { position.push(more.pos[v * 3 + a]! * size); normals.push(more.nor[v * 3 + a]!); } pushBones([0, 1, 2, 3].map((k): Pull => [more.bone[v * 4 + k]!, more.pull[v * 4 + k]!])); }
  for (const v of more.near) near.push(at.get(v)!);
  for (const v of more.far) lod.push(at.get(v)!);
  return { position: new Float32Array(position), normal: new Float32Array(normals), aFur: new Float32Array(fur), aTone: new Uint8Array(tone), aCoat: new Uint8Array(coat), aFlow: new Int8Array(flow), skinIndex: new Uint8Array(bone), skinWeight: new Uint8Array(pull), near: new Uint16Array(near), far: new Uint16Array(lod), hair: new Uint16Array(shell), strands: new Uint16Array(strands) };
}
