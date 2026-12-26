// The village wardrobe: how each garment is cut. Like the hero's clothes (avatar-body) everything is modelled
// in the rest pose on the average man and skinned to the same bones; skirts, robes and coat tails hang on the
// panels of avatar-cloth. Colours and fabrics come from outfits.ts; here a slot only says which of them it uses.
import { BufferAttribute, BufferGeometry, SphereGeometry, Uint16BufferAttribute, Float32BufferAttribute, Vector3 } from "three";
import { E, G, PI, TAU, bump, clamp, grid, loft, loftSurface, mirrorX, mix, ramp, sm, skinBy, smoothPath, tube, type LoftOpts, type Ring, type Shade, type V3 } from "./avatar-geo";
import {
  BOOT, BRACER, FRONT, HIP_X, LEG, LIMBS, PELVIS, SHOULDER_X, TORSO, armSkin, band, bootShaft, bracer, buckle, buckleOn, capSlope, fold, frameAt, fromFront, layered, legSkin,
  mount, patch, pauldron, pelvis, pouch, sewn, sleeve, sleeveFolds, strap, tilt, trouserLeg, type BodyMat, type Surface,
} from "./avatar-body";
import { SKIRT } from "./avatar-cloth";
import { bareSkin, eased } from "./human-body";

export type CutName =
  | "farmer" | "braces" | "smith" | "merchant" | "scholar" | "noble" | "magician" | "healer" | "villager" | "kirtle" | "woodcutter" | "labourer" | "guard" | "prisoner";
export type Cut = Partial<Record<BodyMat, BufferGeometry>>;

const v3 = (p: V3) => new Vector3(...p), BACK = FRONT + PI;
/** natural dirt: it takes away more blue than red */
const soil = (light: number, dirt: number): Shade => [light * (1 - 0.35 * dirt), light * (1 - 0.47 * dirt), light * (1 - 0.6 * dirt)];
/** cheap repeatable unevenness along a hem, -1 to 1 */
const uneven = (a: number, seed = 0) => 0.5 * Math.sin(a * 5 + seed) + 0.3 * Math.sin(a * 11 + seed * 3) + 0.2 * Math.sin(a * 23 + seed * 7);

// ---- skinning of what hangs below the waist ----
/** weights: hips and chest above the waist, below it the two nearest panels, upper and lower half */
function hang(geo: BufferGeometry) {
  skinBy(geo, TORSO);
  const p = geo.getAttribute("position"), si = new Uint16Array(p.count * 4), sw = new Float32Array(p.count * 4), n = SKIRT.panels;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), t = Math.atan2(p.getZ(i) / SKIRT.rz, p.getX(i) / SKIRT.rx) / TAU, at = (t - Math.floor(t)) * n, k = Math.floor(at) % n,
      side = sm(at - Math.floor(at)), down = ramp(1.02, 0.93, y), low = ramp(SKIRT.knee + 0.09, SKIRT.knee - 0.09, y), chest = ramp(0.87, 1.11, y);
    const list: [number, number][] = [
      [0, (1 - down) * (1 - chest)], [1, (1 - down) * chest],
      ...[k, (k + 1) % n].flatMap((q, j): [number, number][] => {
        const share = down * (j ? side : 1 - side), bone = SKIRT.firstBone + q * 2;
        return [[bone, share * (1 - low)], [bone + 1, share * low]];
      }),
    ];
    list.sort((a, b) => b[1] - a[1]);
    const sum = list.slice(0, 4).reduce((s, e) => s + e[1], 0);
    for (let j = 0; j < 4; j++) { si[i * 4 + j] = list[j]![0]; sw[i * 4 + j] = list[j]![1] / sum; }
  }
  geo.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4));
  geo.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
  return geo;
}
const torso = (g: BufferGeometry) => skinBy(g, TORSO);

// ---- pieces of cloth ----
/** Metres to the hems of a piece, for the stitches of outfits.ts: two across the cloth and two along it. A distance that no hem ends is left out. */
const hemmed = (geo: BufferGeometry, metres: (i: number) => readonly (number | undefined)[]) => {
  const n = geo.getAttribute("position").count, out = new Uint16Array(n * 4);
  // kept as 1 - d, the last as d, because a geometry without the attribute reads 0 0 0 1
  for (let i = 0; i < n; i++) { const m = metres(i); for (let k = 0; k < 4; k++) { const d = clamp(m[k] ?? 1); out[i * 4 + k] = Math.round((k === 3 ? d : 1 - d) * 65535); } }
  geo.setAttribute("seam", new BufferAttribute(out, 4, true));
  return geo;
};
/** a loft hemmed at height y; its uv has to count vRep 4 */
const hemAt = (geo: BufferGeometry, y: number) => { const uv = geo.getAttribute("uv"); return hemmed(geo, (i) => [, , Math.abs(uv.getY(i) / 4 - y)]); };
/** an armhole on both sides: its middle, how far it reaches up and down, and half its width as an angle */
interface Hole { y: number; up: number; down: number; half: number }
interface SheetOpts { hole?: Hole; /** height, where y0 and y1 are not metres */ tall?: number; /** fur and the like: nothing to stitch */ raw?: boolean; off?: number; thick?: number; lift?: (u: number, v: number) => number; shade?: (u: number, v: number, y: number, a: number) => Shade; puff?: (u: number, v: number) => number }
/** a cut piece of cloth lying on a surface, its edges turned in so that it has a thickness; a0 and a1 may change with height */
function sheet(at: Surface, [y0, y1]: [number, number], edge: (v: number) => [number, number], nu: number, nv: number, { off = 0.006, thick = 0.009, lift, shade, puff, hole, tall = Math.abs(y1 - y0), raw = false }: SheetOpts = {}) {
  const [from, to] = edge(0), closed = to - from > TAU - 0.01, far: number[][] = [], cut: boolean[] = [];
  const geo = grid(
    closed ? nu : nu + 2,
    nv + 2,
    (_u, _v, i, j) => {
      const u = closed ? i / nu : clamp((i - 1) / nu), v = clamp((j - 1) / nv), rim = (!closed && (i === 0 || i === nu + 2)) || j === 0 || j === nv + 2,
        [a0, a1] = edge(v), wide = (a1 - a0) * 0.15;
      let a = mix(a0, a1, u), y = mix(y0, y1, v) + (lift?.(u, v) ?? 0), gone = false;
      // what lies in the armhole moves out to its edge
      if (hole) for (const middle of [PI, TAU]) {
        const da = (a - middle) / hole.half, dy = (y - hole.y) / (y > hole.y ? hole.up : hole.down), r = Math.hypot(da, dy);
        if (r < 1) { gone = true; a = middle + (r ? da / r : 1) * hole.half; y = hole.y + (r ? dy / r : 0) * (y > hole.y ? hole.up : hole.down); }
      }
      cut.push(gone);
      far.push(raw ? [] : [closed ? 1 : u * wide, closed ? 1 : (1 - u) * wide, v * tall, (1 - v) * tall]);
      const
        seam = (!closed && Math.min(u * nu, (1 - u) * nu) < 0.5) || Math.min(v * nv, (1 - v) * nv) < 0.5;
      const light = shade?.(u, v, y, a) ?? 1, k = rim ? (raw ? 0.8 : 0.45) : seam ? 1.1 : 1;
      return { p: at(y, a, off + (rim ? -thick : puff?.(u, v) ?? 0)), uv: [a * 0.7, y * 4], c: typeof light === "number" ? light * k : (light.map((x) => x * k) as V3) };
    },
    { flip: true, wrapU: closed },
  );
  if (hole) {
    const index = geo.getIndex()!, kept: number[] = [];
    for (let i = 0; i < index.count; i += 3) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (!t.every((k) => cut[k])) kept.push(...t); }
    geo.setIndex(kept);
    geo.computeVertexNormals();
  }
  return hemmed(geo, (i) => far[i]!);
}
/** the rolled binding round both armholes of a sheet */
const binding = (at: Surface, { y, up, down, half }: Hole, off: number, r = 0.0052) =>
  [PI, TAU].map((middle) => torso(tube(Array.from({ length: 41 }, (_, i) => { const t = (i / 40) * TAU, s = Math.sin(t); return v3(at(y + s * (s > 0 ? up : down), middle + Math.cos(t) * half, off)); }), { seg: 6, caps: false, radius: () => r, uRep: 0.12, vRep: 3.4, shade: (_t, a) => 1.04 + 0.12 * Math.cos(a * 2) })));
/** a strap lying flat on a surface along [height, angle] points, `s` mirrors it; its uv counts tiles of cloth like all others */
function ribbon(at: Surface, path: [number, number][], s: number, width: number, thick: number, off: number | ((y: number) => number), shade: Shade = 1) {
  const points = smoothPath(path.map(([y, a]) => new Vector3(y, FRONT + s * a, 0)), 4).map(({ x: y, y: a }) => {
      const p = v3(at(y, a)), n = v3(at(y, a + 0.03)).sub(p).cross(v3(at(y - 0.006, a)).sub(p)).normalize();
      return { p: p.addScaledVector(n, typeof off === "number" ? off : off(y)), n };
    }), { geo } = strap(points, width, thick, shade), uv = geo.getAttribute("uv");
  let length = 0;
  points.forEach((k, i) => { if (i) length += k.p.distanceTo(points[i - 1]!.p); });
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width * 8, uv.getY(i) * ((length * 4) / (points.length * 0.12)));
  return geo;
}
const across = (half: number, middle = FRONT) => (): [number, number] => [middle - half, middle + half];
/** all the way round but for a gap in front, half-width g at the bottom and h at the top */
const open = (g: number, h: number, from = 0.5) => (v: number): [number, number] => {
  const half = mix(g, h, ramp(from, 1, v));
  return [FRONT + half, FRONT + TAU - half];
};
const button = (at: Surface, y: number, a: number, off = 0.009, r = 0.0075) => mount(new SphereGeometry(r, 7, 4), frameAt(at, y, a), off, 1);
/** cord crossing a gap in the front, from the bottom eyelet to a bow at the top */
function lacing(at: Surface, y0: number, y1: number, half: number, rows: number, off = 0.011) {
  const cords = [-1, 1].map((s) => tube(Array.from({ length: rows + 1 }, (_, i) => v3(at(mix(y0, y1, i / rows), FRONT + (i % 2 ? s : -s) * half, off + (i % 2 ? 0.0015 : 0)))), { seg: 5, radius: () => 0.0028 })),
    ends = [-1, 1].map((s) => tube(smoothPath([at(y1, FRONT, off), at(y1 - 0.022, FRONT + s * 0.13, off + 0.006), at(y1 - 0.09, FRONT + s * 0.1, off + 0.003)].map(v3), 3), { seg: 5, radius: () => 0.0026 }));
  return [...cords, ...ends].map(torso);
}

// ---- bodies ----
// loose linen, bloused over a belt; its neckline reaches the collar
const SHIRT_BODY: Ring[] = [[1.02, E, E], [1.03, 0.166, 0.114], [1.05, 0.166, 0.114], [1.085, 0.176, 0.125, 0.002], [1.15, 0.178, 0.127, 0.003], [1.25, 0.181, 0.13, 0.005], [1.34, 0.187, 0.13, 0.006], [1.39, 0.193, 0.124, 0.004], [1.425, 0.194, 0.11, 0.002], [1.45, 0.176, 0.097], [1.47, 0.138, 0.088], [1.487, 0.103, 0.08], [1.499, 0.083, 0.077], [1.505, E, E]];
/** the same surface carried on over the hips, for whatever is worn on top of it */
const WAISTED: Ring[] = [[0.86, E, E], [0.87, 0.19, 0.136], [0.95, 0.184, 0.13], [1.0, 0.17, 0.117], ...SHIRT_BODY.slice(2)];
const seedFold = (seed: number) => (y: number, c: number, s: number) => {
  const a = Math.atan2(s, c);
  return (
    0.013 * buckle((y - 1.3 + Math.abs(c) * 0.17) * 40 + seed) * bump(y - 1.25, 0.1) * Math.abs(c) ** 1.2 + // pulled from the armpits
    0.012 * buckle(a * 6 + seed + 1.4 * Math.sin(y * 9)) * bump(y - 1.09, 0.075) + // gathered at the waist
    0.006 * buckle(a * 9 + seed) * bump(y - 1.452, 0.03) + // and at the collar
    0.007 * buckle(a * 2.5 + y * 26 + seed) * bump(y - 1.27, 0.12)
  );
};
const armpit = (y: number, c: number) => 0.24 * bump(y - 1.28, 0.1) * Math.abs(c) ** 4;
const shirtBody = (seed: number, more: Partial<LoftOpts> = {}): LoftOpts => ({
  ...TORSO, seg: 42, sq: 2.2, uRep: 4, vRep: 4, step: 0.021,
  lift: (y, _c, s) => tilt(y, s),
  shape: seedFold(seed),
  shade: (y, c, _s, d) => fold(d, 42) - armpit(y, c) - 0.2 * ramp(1.09, 1.03, y),
  ...more,
});
/** stand of a collar with a turned lip; `gap` is how far it stands open in front, `foot` the same where it is sewn on */
const COLLAR_AT = (grow: number, top: number): Ring[] => [[1.462, 0.108 + grow, 0.092 + grow], [1.48, 0.09 + grow, 0.083 + grow], [1.5, 0.08 + grow, 0.075 + grow], [top, 0.076 + grow, 0.072 + grow]];
function collar(gap: number, top = 1.525, grow = 0, shade = 1, foot = gap * 0.4) {
  const at = loftSurface([[1.45, E, E], ...COLLAR_AT(grow, top), [top + 0.01, E, E]], { ...TORSO, lift: (y, _c, s) => tilt(1.49, s) + 0.012 * ramp(1.49, top, y) * clamp(-s) });
  return torso(sheet(at, [1.468, top], open(foot, gap, 0), 34, 6, { off: 0.003, thick: 0.007, lift: (u, v) => -0.016 * v * (bump(u, 0.035) + bump(1 - u, 0.035)), shade: (_u, v) => shade * (0.88 + 0.16 * v) }));
}

// ---- sleeves and arms ----
/** the bare arm, down to the wrist of the hand model */
const bareArm = (side: number, top: number, soft = 0.5) => bareSkin(soft, (x, y, _z, arm) => arm && x * side > 0 && y < top && y > 0.905);
const SLEEVES = {
  /** pushed up above the elbow into a thick roll */
  rolled: [[1.449, E, E], [1.443, 0.036, 0.044], [1.43, 0.055, 0.061], [1.39, 0.062, 0.067], [1.32, 0.062, 0.067, 0.001], [1.25, 0.058, 0.063], [1.225, 0.056, 0.06], [1.217, 0.064, 0.068], [1.2, 0.067, 0.071], [1.184, 0.063, 0.067], [1.178, 0.066, 0.07], [1.16, 0.066, 0.07], [1.148, 0.06, 0.064], [1.146, 0.052, 0.055], [1.16, 0.046, 0.049]],
  full: [[1.449, E, E], [1.443, 0.036, 0.044], [1.43, 0.054, 0.06], [1.39, 0.061, 0.066], [1.3, 0.061, 0.066, 0.002], [1.2, 0.06, 0.064], [1.1, 0.061, 0.065], [1.0, 0.058, 0.062, -0.003], [0.95, 0.053, 0.057, -0.002], [0.922, 0.043, 0.046], [0.915, 0.04, 0.043], [0.89, 0.04, 0.043], [0.886, 0.036, 0.039], [0.9, 0.031, 0.034]],
  /** what shows of a full sleeve below a short one */
  under: [[1.31, E, E], [1.3, 0.057, 0.061, 0.002], [1.2, 0.06, 0.064], [1.1, 0.061, 0.065], [1.0, 0.058, 0.062, -0.003], [0.95, 0.053, 0.057, -0.002], [0.922, 0.043, 0.046], [0.915, 0.04, 0.043], [0.89, 0.04, 0.043], [0.886, 0.036, 0.039], [0.9, 0.031, 0.034]],
  fitted: [[1.449, E, E], [1.443, 0.035, 0.043], [1.43, 0.053, 0.058], [1.39, 0.058, 0.063], [1.3, 0.055, 0.06, 0.002], [1.2, 0.051, 0.055], [1.13, 0.051, 0.053], [1.05, 0.05, 0.052], [0.97, 0.043, 0.045], [0.91, 0.037, 0.04], [0.888, 0.037, 0.04], [0.884, 0.034, 0.037], [0.9, 0.03, 0.033]],
  /** heavy wool, ending in a deep turned-back cuff */
  coat: [[1.449, E, E], [1.443, 0.039, 0.048], [1.43, 0.058, 0.065], [1.39, 0.065, 0.071], [1.3, 0.063, 0.069, 0.002], [1.2, 0.06, 0.065], [1.1, 0.059, 0.063], [1.0, 0.056, 0.06, -0.002], [0.978, 0.055, 0.059, -0.002], [0.976, 0.063, 0.068, -0.002], [0.95, 0.063, 0.068, -0.003], [0.9, 0.062, 0.067, -0.004], [0.896, 0.058, 0.063, -0.004], [0.92, 0.048, 0.052]],
  /** hangs in a bell that falls behind the wrist */
  bell: [[1.449, E, E], [1.443, 0.039, 0.048], [1.43, 0.059, 0.066], [1.38, 0.066, 0.072], [1.28, 0.066, 0.073], [1.18, 0.068, 0.078, -0.002], [1.08, 0.075, 0.095, -0.012], [0.98, 0.084, 0.125, -0.032], [0.89, 0.09, 0.152, -0.052], [0.884, 0.086, 0.147, -0.052], [0.9, 0.08, 0.138, -0.047], [1.0, 0.07, 0.1, -0.025]],
  /** full chemise gathered below the elbow, with a frill */
  puffed: [[1.449, E, E], [1.443, 0.038, 0.047], [1.43, 0.06, 0.068], [1.38, 0.07, 0.077], [1.28, 0.073, 0.08], [1.19, 0.075, 0.082, -0.002], [1.12, 0.066, 0.072, -0.002], [1.09, 0.05, 0.053], [1.082, 0.049, 0.052], [1.06, 0.06, 0.065], [1.045, 0.066, 0.071], [1.043, 0.06, 0.065], [1.07, 0.046, 0.05]],
  torn: [[1.449, E, E], [1.443, 0.036, 0.044], [1.43, 0.055, 0.061], [1.39, 0.062, 0.067], [1.32, 0.062, 0.067], [1.24, 0.062, 0.066], [1.17, 0.063, 0.067], [1.165, 0.058, 0.062], [1.2, 0.053, 0.057]],
} satisfies Record<string, Ring[]>;
type SleeveName = keyof typeof SLEEVES;
/** where the bare arm starts under each sleeve; long ones need none, the hand model brings its own wrist */
const BARE_FROM: Partial<Record<SleeveName, number>> = { rolled: 1.2, puffed: 1.1, torn: 1.25, bell: 1.02 };
const wornSleeve = (kind: SleeveName, side: number, bone: number) => {
  const soft = kind === "fitted" || kind === "coat" ? 0.6 : 1, ragged = kind === "torn" ? 1 : 0, end = SLEEVES[kind].reduce((y, r) => Math.min(y, r[0]), 9);
  return hemAt(loft(SLEEVES[kind], {
    ...sleeve(side, bone), seg: 24, uRep: 2, vRep: 4, step: 0.02,
    lift: (y, c, s) => capSlope(y, c) + (ragged ? (0.022 * uneven(Math.atan2(s, c), side + 2)) * ramp(1.24, 1.17, y) : 0),
    shape: (y, c, s) => {
      const a = Math.atan2(s, c);
      return (
        soft * sleeveFolds(y, a, s, side) +
        (kind === "puffed" ? 0.0045 * Math.sin(a * 11) * (bump(y - 1.1, 0.045) + 0.7 * ramp(1.07, 1.045, y)) : 0) +
        (kind === "bell" ? 0.007 * Math.sin(a * 6 + side) * ramp(1.1, 0.9, y) : 0) +
        (kind === "full" || kind === "under" ? 0.008 * buckle(a * 4) * bump(y - 0.94, 0.03) : 0)
      );
    },
    shade: (y, c, _s, d) => {
      const light = fold(d, 42) - 0.24 * clamp(-c) ** 3 * ramp(1.05, 1.3, y) - 0.22 * ramp(1.42, 1.462, y),
        gathers = { rolled: 0.4 * (bump(y - 1.222, 0.006) + bump(y - 1.182, 0.006)), coat: 0.45 * bump(y - 0.977, 0.004), full: 0.4 * bump(y - 0.918, 0.004), under: 0.4 * bump(y - 0.918, 0.004), puffed: 0.4 * bump(y - 1.087, 0.007), fitted: 0, bell: 0, torn: 0 }[kind];
      return soil(light - gathers - 0.1 * ramp(end + 0.02, end, y), ragged * ramp(1.26, 1.17, y));
    },
  }), kind === "torn" || kind === "bell" ? -9 : end);
};
/** both sleeves, with what they leave bare */
function sleeves(kind: SleeveName) {
  const from = BARE_FROM[kind];
  return { cloth: LIMBS.map(([side, arm]) => wornSleeve(kind, side, arm)), skin: from ? LIMBS.map(([side]) => bareArm(side, from + 0.02)) : [] };
}

// ---- legs ----
const legs = (rings: Ring[], more: Partial<LoftOpts> = {}) => LIMBS.map(([side, , bone]) => loft(rings, { ...trouserLeg(side, bone), seg: 20, uRep: 2, vRep: 4, step: 0.022, ...more }));
const trousers = (rings = LEG, more: Partial<LoftOpts> = {}) => [loft(PELVIS, { ...pelvis, uRep: 4, vRep: 4, shade: (y, c, s, d) => fold(d) - 0.35 * bump(c, 0.03) * clamp(s) * ramp(0.9, 0.93, y) }), ...legs(rings, more)];
/** calves bound in a long strip of cloth, over trousers that blouse above it */
const BOUND_LEG: Ring[] = [[0.985, E, E], [0.965, 0.068, 0.08], [0.91, 0.086, 0.101, 0], [0.84, 0.087, 0.101, 0.003], [0.74, 0.083, 0.094, 0.006], [0.62, 0.077, 0.085, 0.005], [0.53, 0.073, 0.079, 0.006], [0.47, 0.072, 0.076, 0.004], [0.44, 0.066, 0.07], [0.425, 0.054, 0.058, -0.004], [0.42, E, E]],
  WRAP: Ring[] = [[0.45, E, E], [0.442, 0.059, 0.064, -0.003], [0.4, 0.061, 0.068, -0.008], [0.33, 0.061, 0.068, -0.01], [0.25, 0.051, 0.056, -0.007], [0.19, 0.042, 0.046, -0.003], [0.185, E, E]];
const bindings = () =>
  LIMBS.map(([side, , bone]) => {
    const wind = (y: number, c: number, s: number) => { const t = y * 21 + (Math.atan2(s, c) * side) / TAU; return t - Math.floor(t); };
    return loft(WRAP, { ...legSkin(bone), x0: side * HIP_X, seg: 16, uRep: 2, vRep: 4, step: 0.009, shape: (y, c, s) => 0.0034 * wind(y, c, s) + 0.001 * Math.sin(y * 60 + c * 3), shade: (y, c, s) => soil(0.62 + 0.45 * ramp(0, 0.35, wind(y, c, s)), 0.8 * ramp(0.28, 0.1, y)) });
  });
const ANKLE_BOOT: Ring[] = [[0.232, E, E], [0.226, 0.059, 0.064, -0.005], [0.19, 0.06, 0.065, -0.004], [0.18, 0.054, 0.059, -0.003], [0.14, 0.049, 0.054, -0.001], [0.1, 0.044, 0.055, 0.004], [0.078, 0.041, 0.059, 0.008], [0.068, E, E]];
const boots = (rings = BOOT) => LIMBS.map(([side, , bone]) => {
  const shaft = bootShaft(side, bone);
  return loft(rings, { ...shaft, uRep: 2, vRep: 4, shade: (y, c, s, d) => soil(shaft.shade!(y, c, s, d) as number, 0.75 * ramp(0.24, 0.07, y)) });
});
/** stockings: all a long skirt lets one see of a leg */
const STOCKING: Ring[] = [[0.6, E, E], [0.59, 0.056, 0.062, 0.004], [0.48, 0.052, 0.056, 0.004], [0.4, 0.052, 0.056, -0.006], [0.33, 0.053, 0.059, -0.01], [0.24, 0.044, 0.049, -0.007], [0.16, 0.039, 0.043, -0.002], [0.15, E, E]];

// ---- skirts ----
/** a hanging fold: rounded where it stands out, narrow where it falls in */
const pipe = (x: number) => 2.4 * Math.abs(Math.sin(x / 2)) ** 0.7 - 1.7;
/** folds that start at the waist and open toward the hem */
const drapery = (seed: number, amount: number, folds = 8, top = 1) => (y: number, c: number, s: number) => {
  const a = Math.atan2(s, c), k = amount * ramp(top + 0.02, 0.3, y);
  return k * (pipe(a * folds + seed + 0.9 * Math.sin(y * 5 + seed)) + 0.5 * Math.sin(a * (folds + 5) + seed * 2.3 + y * 2) + 0.35 * pipe(a * (folds * 2 + 3) - seed) * ramp(0.4, 0.8, y)) + 0.0025 * Math.sin(a * 21 + seed) * bump(y - 0.99, 0.04);
};
interface SkirtLook { hem: number; flare?: number; folds?: number; seed?: number; dirt?: number; ragged?: number; top?: number }
/** rings from the hem, turned inside, up to the waist */
function skirtRings({ hem, flare = 1, top = 1.05 }: SkirtLook, grow = 0): Ring[] {
  const at = (y: number): [number, number] => {
    const t = clamp((1 - y) / 0.88), hip = sm((1.02 - y) / 0.12);
    return [0.168 + grow + 0.021 * hip + 0.052 * t * flare, 0.115 + grow + 0.02 * hip + 0.082 * t * flare];
  }, ring = (y: number, less = 0): Ring => [y, at(Math.max(y, hem))[0] - less, at(Math.max(y, hem))[1] - less], ys = [0.95, 0.9, 0.8, 0.65, 0.5, 0.35].filter((y) => y > hem + 0.05).reverse();
  return [ring(hem + 0.07, 0.014), ring(hem + 0.004, 0.009), ring(hem, 0.003), ring(hem + 0.008), ...ys.map((y) => ring(y)), ring(1), ring(1.03, top ? 0 : 0.008), ...(top > 1.04 ? [[top, 0.17 + grow, 0.117 + grow] as Ring, [top + 0.006, E, E] as Ring] : [])];
}
const skirtOpts = (o: SkirtLook): LoftOpts => ({
  ...TORSO, seg: 72, sq: 2.1, uRep: 6, vRep: 4, step: 0.07,
  shape: drapery(o.seed ?? 0, 0.016, o.folds ?? 8),
  lift: (y, c, s) => ((o.ragged ?? 0) * uneven(Math.atan2(s, c), 3) + 0.004 * uneven(Math.atan2(s, c), o.seed)) * ramp(o.hem + 0.14, o.hem, y),
  shade: (y, _c, _s, d) => soil(fold(d, 24) - 0.18 * ramp(0.99, 1.04, y) - 0.3 * bump(y - o.hem - 0.028, 0.004), (o.dirt ?? 0.6) * ramp(o.hem + 0.24, o.hem, y)),
});
const skirt = (o: SkirtLook) => hang(hemAt(loft(skirtRings(o), skirtOpts(o)), o.ragged ? -9 : o.hem));
/** the part of an underskirt that shows below the one over it */
const petticoat = (o: SkirtLook, upTo: number) => { const rings = skirtRings(o, -0.014), low = rings.filter((r) => r[0] <= o.hem + 0.071 && r[1] > E * 2), at = rings.find((r) => r[0] > upTo)!; return hang(loft([...low, at], { ...skirtOpts(o), step: 0.04 })); };
const skirtSurface = (o: SkirtLook, grow: number) => loftSurface(skirtRings(o, grow), skirtOpts(o));

/** a coat, gown or tunic in one piece from the neck to the hem, as rings from the hem up */
function gownRings(o: SkirtLook, grow: number): Ring[] {
  return [...skirtRings({ ...o, top: 0 }, grow - 0.004).slice(0, -1), [1.055, 0.161 + grow, 0.109 + grow, 0.001], [1.09, 0.17 + grow, 0.117 + grow, 0.002], [1.15, 0.174 + grow, 0.121 + grow, 0.003], [1.25, 0.18 + grow, 0.127 + grow, 0.005], [1.34, 0.187 + grow, 0.13 + grow, 0.006], [1.39, 0.194 + grow, 0.124 + grow, 0.004], [1.425, 0.196 + grow, 0.11 + grow, 0.002], [1.45, 0.178 + grow, 0.097 + grow], [1.47, 0.14 + grow, 0.088 + grow], [1.487, 0.105 + grow, 0.081 + grow], [1.499, 0.085 + grow, 0.078 + grow]];
}
const gownOpts = (o: SkirtLook, body = 1): LoftOpts => {
  const low = skirtOpts(o), folds = seedFold(o.seed ?? 0);
  return {
    ...low, seg: 64, sq: 2.15, step: 0.034,
    lift: (y, c, s) => tilt(y, s) + low.lift!(y, c, s),
    shape: (y, c, s) => (low.shape!(y, c, s) + body * folds(y, c, s)) * (1 - 0.9 * Math.exp(-(((y - 1.036) / 0.046) ** 4))), // held flat under the belt
    shade: (y, c, _s, d) => {
      const dirt = (o.dirt ?? 0.5) * ramp(o.hem + 0.2, o.hem, y);
      return soil(fold(d, y > 1 ? 40 : 24) - armpit(y, c) - 0.22 * bump(y - 1.035, 0.03) - 0.3 * bump(y - o.hem - 0.028, 0.004), dirt);
    },
  };
};
const gown = (o: SkirtLook, grow: number) => hang(hemAt(loft([...gownRings(o, grow), [1.505, E, E]], gownOpts(o)), o.hem));
/** a gown without what lies hidden under something worn on it: two layers that bend together would poke through each other. `off` is the angle from the front. */
function hollow(geo: BufferGeometry, hidden: (y: number, off: number) => boolean) {
  const p = geo.getAttribute("position"), uv = geo.getAttribute("uv"), index = geo.getIndex()!, kept: number[] = [], gone = Array.from({ length: p.count }, (_, i) => hidden(p.getY(i), (uv.getX(i) / 6) * TAU - PI));
  for (let i = 0; i < index.count; i += 3) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (!t.every((v) => gone[v])) kept.push(...t); }
  geo.setIndex(kept);
  return geo;
}
const gownSurface = (o: SkirtLook, grow: number) => loftSurface([...gownRings(o, grow), [1.505, E, E]], gownOpts(o));
/** the same, open down the front, its edges turned in */
const coat = (o: SkirtLook, grow: number, gap: (v: number) => [number, number], top = 1.478, nu = 60) => {
  const at = gownSurface(o, grow), light = gownOpts(o).shade!;
  return hang(sheet(at, [o.hem, top], gap, nu, 26, { off: 0, thick: 0.012, shade: (_u, v, y, a) => {
    const c = Math.cos(a), s = Math.sin(a), k = light(y, c, s, gownOpts(o).shape!(y, c, s));
    return v > 0.98 && typeof k !== "number" ? (k.map((x) => x * 0.8) as V3) : k;
  } }));
};

/** rings of the outside only, without what is turned in at the hem */
const outside = (rings: Ring[]) => rings.slice(rings.reduce((low, r, i) => (r[1] > E * 2 && r[0] < rings[low]![0] ? i : low), rings.findIndex((r) => r[1] > E * 2)));
/** braid or a contrasting border sewn round a gown; it is sampled like the gown, so the folds never swallow it */
const border = (o: SkirtLook, grow: number, y0: number, y1: number, shade: Shade = 1) => hang(loft(band(outside(gownRings(o, grow)), y0, y1, 0.008, 3), { ...gownOpts(o), shade: (_y, _c, _s, d) => (typeof shade === "number" ? shade * fold(d, 24) : shade) }));
/** a sheepskin collar, wool side out */
const fleece = (low: number, gap: number) =>
  torso(sheet(onShoulders, [low, 1.5], open(gap, gap * 0.7), 56, 6, {
    raw: true, off: 0.016, thick: 0.03, lift: (u, v) => -0.03 * (1 - v) * (bump(u, 0.1) + bump(1 - u, 0.1)) - 0.012 * (1 - v) * (bump(u - 0.25, 0.09) + bump(u - 0.75, 0.09)),
    puff: (u, v) => 0.006 * Math.sin(u * 170 + v * 9) * Math.sin(v * 17 + u * 60), shade: (u, v) => 0.95 + 0.16 * Math.sin(u * 170 + v * 9) * Math.sin(v * 17 + u * 60),
  }));

// ---- belts, straps and small things ----
const belt = (rings: Ring[], opts: LoftOpts, y: number, half: number, grow: number, shade: Shade = 1) =>
  loft(band(outside(rings), y - half, y + half, grow), { ...TORSO, sq: opts.sq, seg: 36, uRep: 4, vRep: 4, step: 0.02, shade: (h) => (typeof shade === "number" ? shade - 0.3 * bump(Math.abs(h - y) - half * 0.72, 0.0035) : shade) });
/** a rope or sash end that hangs from the knot at the waist */
const hangingEnd = (at: Surface, a: number, y0: number, y1: number, r: [number, number], swing = 0.05) =>
  hang(tube(smoothPath([0, 0.3, 0.65, 1].map((t) => v3(at(mix(y0, y1, t), a + swing * Math.sin(t * 4), 0.01 + 0.004 * t))), 3), { seg: 8, radius: () => r, up: new Vector3(Math.cos(a), 0, Math.sin(a)), vRep: 3, shade: (t) => 0.8 + 0.2 * Math.sin(t * 9 + 1) }));
const rope = (at: Surface, y: number, r: number, off: number) =>
  torso(tube(Array.from({ length: 49 }, (_, i) => v3(at(y + 0.004 * Math.sin((i / 48) * TAU * 2), (i / 48) * TAU, off))), { seg: 6, caps: false, radius: () => r, vRep: 40, shade: (t, a) => 0.8 + 0.25 * Math.sin(t * TAU * 44 + a) }));
/** a thick roll of cloth or fur round the neck: a folded hood, a collar */
const roll = (y: number, rx: number, rz: number, front: number, back: number, seed: number, drop = 0.05, fur = 0) =>
  torso(tube(
    Array.from({ length: 45 }, (_, i) => { const a = (i / 44) * TAU, s = Math.sin(a); return new Vector3(Math.cos(a) * rx, y - drop * s + 0.004 * Math.sin(a * 3 + seed), s * rz - 0.004 - (back - front) * 0.6 * clamp(-s)); }),
    {
      seg: fur ? 12 : 10, up: new Vector3(0, 1, 0), caps: false, uRep: 1, vRep: 3,
      radius: (t) => { const s = clamp(0.5 - 0.5 * Math.sin(t * TAU)), k = 1 + 0.12 * Math.sin(t * TAU * 5 + seed) + fur * 0.12 * Math.sin(t * 190 + seed); const r = mix(front, back, s) * k; return [r * 0.8, r]; },
      shade: (t, a) => (fur ? 0.84 + 0.16 * Math.sin(t * 190 + a * 5) : 0.84 + 0.16 * Math.sin(a * 3 + t * TAU * 6 + seed)),
    },
  ));
// a cape-like collar lying on the shoulders: hoods, shawls
const SHOULDERS: Ring[] = [[1.0, 0.19, 0.142, -0.004], [1.15, 0.196, 0.15, 0.002], [1.26, 0.202, 0.153, 0.005], [1.345, 0.209, 0.151, 0.006], [1.38, 0.214, 0.147, 0.005], [1.41, 0.215, 0.137, 0.003], [1.44, 0.202, 0.121], [1.465, 0.166, 0.107], [1.485, 0.123, 0.096], [1.5, 0.098, 0.09]];
const shoulders: LoftOpts = {
  ...TORSO, sq: 2.2,
  lift: (y, _c, s) => tilt(y, s) + ramp(1.46, 1.345, y) * 0.042 * (1 - Math.abs(s) ** 1.5) * ramp(1.2, 1.33, y),
  shape: (y, c, s) => { const a = Math.atan2(s, c); return (0.0045 * Math.sin(a * 9 + 2 * Math.sin(y * 40)) + 0.003 * Math.sin(a * 5 + y * 25)) * ramp(1.48, 1.38, y); },
};
const onShoulders = loftSurface(SHOULDERS, shoulders);
/** the cape of a hood, coming to a point in front and behind */
const hoodCape = (depth: number) =>
  torso(sheet(onShoulders, [1.49 - depth, 1.49], across(PI, BACK), 48, 7, {
    off: 0.002, thick: 0.01, lift: (u, v) => (1 - v) * (0.004 * uneven(u * TAU, 2) - 0.05 * bump(u - 0.5, 0.17) - 0.03 * (bump(u, 0.12) + bump(1 - u, 0.12))),
    shade: (u, v) => 1 - 0.16 * v + 0.1 * Math.sin(u * TAU * 9 + 2) * (1 - v),
  }));

/** no scarf here, so nothing but the jaw and the collar shades it */
const hidden = (y: number, z: number) => y > 1.6 + 0.055 * ramp(0.03, -0.01, z); // inside the head
const neckSkin = () => bareSkin(0.5, (x, y, z) => !hidden(y, z) && y > 1.462 && Math.hypot(x, z) < 0.088);
/** an unlaced neck slit: down to y the cloth is really cut open over the chest, and its edge is rolled. `round` 1 is a V, near 0 a boat. */
function throat(at: Surface, y: number, wide = 0.36, soft = 0.5, round = 0.8) {
  const half = (v: number) => 0.012 + wide * v ** round, side = [1, 0.8, 0.6, 0.4, 0.2, 0.05],
    skin = bareSkin(soft, (X, Y, Z, arm) => !arm && !hidden(Y, Z) && ((Y > 1.45 && Math.hypot(X, Z) < 0.115) || (Z > 0 && Y > y - 0.035 && Math.abs(Math.atan2(X, Z)) < half(clamp((Y - y) / (1.496 - y))) + 0.7))),
    edge = tube(smoothPath([...side.map((v) => [v, -1]), [-0.03, 0], ...[...side].reverse().map((v) => [v, 1])].map(([v, s]) => v3(at(mix(y, 1.496, v!), FRONT + s! * half(Math.max(0, v!)), 0.001))), 3), { seg: 7, radius: () => [0.0042, 0.0062], uRep: 0.2, vRep: 2, shade: (_t, a) => 1 + 0.08 * Math.cos(a * 2) });
  // Beside the slit the skin keeps under the cloth: two surfaces that nearly touch would cross in a ragged line.
  const sp = skin.getAttribute("position");
  for (let i = 0; i < sp.count; i++) {
    const X = sp.getX(i), Y = sp.getY(i), Z = sp.getZ(i), a = Math.atan2(X, Z), q = at(Math.min(Y, 1.497), FRONT - a), lip = at(Y, FRONT + half(clamp((Y - y) / (1.496 - y)))),
      beyond = Math.abs(a) - Math.abs(Math.atan2(lip[0], lip[2])), off = Math.hypot(X, Z), room = Math.min(Math.hypot(q[0], q[2]) - 0.005, mix(0.13, 0.069, ramp(1.455, 1.488, Y) * ramp(0.3, 0.8, beyond))), k = mix(1, room / off, ramp(0.05, 0.4, beyond));
    if (Y < 1.53 && off > room) sp.setXYZ(i, X * k, Y, Z * k);
  }
  /** cuts the slit: what lies in it goes, and what lies near its edge is drawn to the edge */
  const slit = (cloth: BufferGeometry) => {
    const p = cloth.getAttribute("position"), index = cloth.getIndex()!, kept: number[] = [], edgeOf = new Set<number>(),
      place = (i: number) => {
        const Y = p.getY(i), v = (Y - y) / (1.496 - y), h = half(clamp(v)), side = at(Y, FRONT + h), a = Math.atan2(p.getX(i), p.getZ(i));
        return { Y, a, h, within: v > 0 && v < 1.1 && p.getZ(i) > 0.02 ? Math.abs(a) / Math.abs(Math.atan2(side[0], side[2])) : 9 };
      },
      put = (i: number, Y: number, on: number) => p.setXYZ(i, ...at(2 * Y - at(Y, on)[1], on)),
      inside = Array.from({ length: p.count }, (_, i) => place(i).within < 0.72),
      lowest = Math.min(...inside.map((on, i) => (on ? p.getY(i) : 9)));
    // the lowest row comes down to the point of the slit
    inside.forEach((on, i) => { if (on && p.getY(i) < lowest + 0.012) { put(i, y, FRONT); inside[i] = false; edgeOf.add(i); } });
    for (let i = 0; i < index.count; i += 3) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (t.some((v) => inside[v])) t.forEach((v) => { if (!inside[v]) edgeOf.add(v); }); else kept.push(...t); }
    inside.forEach((on, i) => { if (!on && place(i).within < 1) edgeOf.add(i); });
    for (const i of edgeOf) { const { Y, a, h, within } = place(i); if (Y > y + 0.0005 && within < 9) put(i, Y, FRONT + (a < 0 ? 1 : -1) * (h + 0.02)); }
    cloth.setIndex(kept);
    const lip = [...edgeOf, ...edgeOf];
    // the simplifier never moves a point that exists three times, so the edge stays whole on people far away
    for (const [name, { array, itemSize, normalized }] of Object.entries(cloth.attributes) as [string, BufferAttribute][]) {
      const all = new (array.constructor as Float32ArrayConstructor)(array.length + lip.length * itemSize);
      all.set(array);
      lip.forEach((v, k) => { for (let c = 0; c < itemSize; c++) all[array.length + k * itemSize + c] = array[v * itemSize + c]!; });
      cloth.setAttribute(name, new BufferAttribute(all, itemSize, normalized));
    }
    return cloth;
  };
  return { skin, edge: torso(edge), slit };
}
const hood = (seed: number) => [
  roll(1.497, 0.096, 0.09, 0.017, 0.032, seed, 0.03),
  roll(1.478, 0.108, 0.098, 0.014, 0.04, seed + 2, 0.026),
  // the point of the hood, lying between the shoulder blades
  torso(tube(smoothPath([[0, 1.5, -0.115], [0.004, 1.44, -0.158], [0.01, 1.36, -0.163], [0.014, 1.27, -0.155]].map((p) => v3(p as V3)), 4), { seg: 12, up: new Vector3(0, 0, -1), radius: (t) => [mix(0.022, 0.009, t), mix(0.085, 0.016, ramp(0, 1, t))], uRep: 2, vRep: 2, shade: (t, a) => 0.86 + 0.14 * Math.sin(a * 5 + t * 5) })),
];

// ---- the cuts ----
const all = (g: Partial<Record<BodyMat, BufferGeometry[]>>): Cut => { layered(Object.values(g).flat(), (piece) => !!g.skin?.includes(piece)); return Object.fromEntries(Object.entries(g).filter(([, list]) => list.length).map(([slot, list]) => {
  const piece = slot === "skin" ? eased(sewn(list)) : sewn(list);
  // skin, buttons, buckles and chains have no more triangles than they need, and avatar-lod leaves a geometry without float normals alone
  if (slot === "metal" || slot === "skin") { const n = piece.getAttribute("normal"); piece.setAttribute("normal", new BufferAttribute(Int16Array.from(n.array, (v) => Math.round(v * 32767)), 3, true)); }
  return [slot, piece];
})); };
const loose = (seed: number) => ({ opts: shirtBody(seed), at: loftSurface(WAISTED, shirtBody(seed)) });

const CUTS: Record<CutName, () => Cut> = {
  // linen shirt with rolled sleeves under a homespun waistcoat; the legs bound against the stubble
  farmer() {
    const { opts, at } = loose(1), arms = sleeves("rolled"), tails: SkirtLook = { hem: 0.86, flare: 1.6, seed: 2, dirt: 0.3 }, hole: Hole = { y: 1.35, up: 0.09, down: 0.14, half: 0.68 }, neckline = throat(at, 1.36);
    const vest = sheet(at, [1.02, 1.476], open(0.2, 0.62, 0.35), 46, 22, { hole, off: 0.011, thick: 0.014, lift: (u, v) => -0.035 * (1 - v) * (bump(u, 0.06) + bump(1 - u, 0.06)), shade: (_u, _v, y, a) => 1.04 - armpit(y, Math.cos(a)) + 22 * seedFold(1)(y, Math.cos(a), Math.sin(a)) });
    return all({
      skin: [neckline.skin, ...arms.skin],
      shirt: [neckline.edge, neckline.slit(loft(SHIRT_BODY, opts)), ...arms.cloth, collar(0.62, 1.52, 0, 1, 0.42), skirt(tails)],
      jerkin: [torso(vest), ...binding(at, hole, 0.0115), ...[1.08, 1.14, 1.2].map((y) => torso(tube([-0.2, -0.1, 0, 0.12, 0.25].map((a, i) => v3(at(y - 0.004 * Math.sin((i * PI) / 4), FRONT + a, 0.0165))), { seg: 5, radius: () => 0.0028, vRep: 2, shade: () => 0.8 })))],
      metal: [1.08, 1.14, 1.2].map((y) => torso(button(at, y, FRONT + 0.25, 0.014, 0.0085))),
      trousers: trousers(BOUND_LEG, { shade: (y, _c, s, d) => soil(fold(d) - 0.25 * ramp(0.47, 0.43, y), 0.7 * bump(y - 0.52, 0.05) * clamp(s)) }),
      mantle: bindings(),
      strap: [rope(at, 1.04, 0.009, 0.017), hangingEnd(skirtSurface(tails, 0.006), FRONT - 0.5, 1.04, 0.84, [0.007, 0.007])],
      boot: boots(ANKLE_BOOT),
    });
  },
  // shirt and braces, trousers cut wide and turned up
  braces() {
    const { opts, at } = loose(4), arms = sleeves("rolled"), waist = 1.05, neckline = throat(at, 1.33);
    const brace = (s: number) => torso(ribbon(at, [[waist, 0.62], [1.2, 0.6], [1.35, 0.66], [1.44, 0.85], [1.474, 1.4], [1.45, 2.15], [1.35, 2.55], [1.2, 2.85], [waist, 3.0]], s, 0.034, 0.004, 0.005)),
      WIDE: Ring[] = [[0.985, E, E], [0.965, 0.07, 0.082], [0.9, 0.088, 0.104], [0.78, 0.088, 0.102, 0.003], [0.6, 0.08, 0.09, 0.005], [0.46, 0.074, 0.08, 0.003], [0.32, 0.069, 0.075, -0.003], [0.255, 0.067, 0.072, -0.003], [0.253, 0.074, 0.079, -0.003], [0.2, 0.073, 0.078, -0.003], [0.196, 0.066, 0.071, -0.003], [0.24, 0.055, 0.06, -0.003]];
    return all({
      skin: [neckline.skin, ...arms.skin],
      shirt: [neckline.edge, neckline.slit(loft(SHIRT_BODY, opts)), ...arms.cloth, collar(0.72, 1.515, 0, 1, 0.42)],
      strap: [brace(1), brace(-1)],
      trousers: [
        ...trousers(WIDE, { shade: (y, _c, s, d) => soil(fold(d) - 0.35 * bump(y - 0.2545, 0.004), 0.8 * bump(y - 0.5, 0.06) * clamp(s) + 0.6 * ramp(0.32, 0.2, y)) }),
        torso(sheet(loftSurface(WAISTED, { ...opts, shape: undefined }), [0.97, waist + 0.02], across(PI, BACK), 40, 3, { off: 0.006, thick: 0.01 })),
        // a square patch sewn on the knee
        skinBy(sheet(loftSurface(WIDE, trouserLeg(1, 12)), [0.49, 0.6], () => [FRONT - 0.55, FRONT + 0.5], 6, 6, { off: 0.005, thick: 0.006, lift: (u) => 0.012 * (u - 0.5), shade: () => 1.3 }), legSkin(12)),
      ],
      metal: [-1, 1].flatMap((s) => [FRONT - s * 0.62, FRONT - s * 3.0].map((a) => torso(button(at, waist + 0.004, a, 0.012, 0.009)))),
      boot: boots(ANKLE_BOOT),
    });
  },
  // bare arms, a sleeveless shirt and a bull-hide apron scorched by the forge
  smith() {
    const { opts, at } = loose(2), hide: SkirtLook = { hem: 0.5, flare: 0.55, seed: 5 }, front = skirtSurface(hide, 0.01), bibAt = loftSurface(WAISTED, { ...opts, shape: undefined }), neckline = throat(at, 1.39, 0.45, 0);
    const scorch = (y: number, a: number) => 0.95 - 0.22 * bump(y - 0.75 - 0.1 * Math.sin(a * 4), 0.12) - 0.25 * ramp(0.62, 0.5, y) + 0.12 * Math.sin(a * 17 + y * 40) * Math.sin(y * 90 - a * 9);
    const bib = sheet(bibAt, [1.03, 1.375], (v) => [FRONT - mix(1.05, 0.52, sm(v)), FRONT + mix(1.05, 0.52, sm(v))], 18, 12, { off: 0.011, thick: 0.012, shade: (_u, _v, y, a) => scorch(y, a) }),
      lap = sheet(front, [0.5, 1.045], across(1.3), 28, 14, { off: 0.004, thick: 0.012, shade: (_u, _v, y, a) => scorch(y, a), lift: (u, v) => 0.05 * (1 - v) * (bump(u, 0.1) + bump(1 - u, 0.1)) }),
      over = (s: number) => torso(ribbon(bibAt, [[1.35, 0.46], [1.43, 0.72], [1.47, 1.4], [1.44, 2.2], [1.3, 2.9], [1.15, 3.6], [1.06, 4.1]], s, 0.028, 0.004, (y) => 0.006 + 0.012 * bump(y - 1.35, 0.03), 0.9));
    const seat = bibAt;
    return all({
      skin: [neckline.skin, ...LIMBS.map(([side]) => bareArm(side, 1.437, 0))],
      shirt: [
        neckline.slit(loft(SHIRT_BODY, { ...opts, shade: (y, c, s, d) => soil(fold(d, 42) - armpit(y, c), 0.5 * bump(y - 1.3, 0.12) * clamp(s)) })), neckline.edge,
        // the armholes: cloth cut off at the shoulder, turned in
        ...LIMBS.map(([side, arm]) => loft([[1.45, E, E], [1.444, 0.037, 0.045], [1.43, 0.055, 0.06], [1.417, 0.0595, 0.0645], [1.414, 0.056, 0.061], [1.427, 0.049, 0.055]], { ...sleeve(side, arm), shape: undefined, lift: capSlope, seg: 18, uRep: 2, vRep: 4, step: 0.02, shade: (y, c) => 0.96 - 0.25 * bump(y - 1.422, 0.003) - 0.2 * clamp(-c) })),
      ],
      jerkin: [
        torso(bib), hang(lap),
        hang(sheet(front, [0.78, 0.92], () => [FRONT + 0.2, FRONT + 0.95], 6, 5, { off: 0.0125, thick: 0.008, shade: () => 0.96 })),
        ...LIMBS.map(([side, arm]) => loft(band(BRACER, 1.07, 0.925, 0.004, 5), { ...bracer(side, arm), uRep: 1.5, vRep: 4 })),
      ],
      strap: [over(1), over(-1), belt(WAISTED, opts, 1.045, 0.026, 0.019, 0.95), ...LIMBS.flatMap(([side, arm]) => [1.045, 0.95].map((y) => loft(band(BRACER, y + 0.007, y - 0.007, 0.0065), { ...bracer(side, arm), shade: () => 0.8 })))],
      metal: [...buckleOn(frameAt(seat, 1.045, FRONT, 0.024), 0.05, 0.042).map(torso), ...[-1, 1].map((s) => torso(button(bibAt, 1.355, FRONT + s * 0.47, 0.016, 0.0085)))],
      trousers: trousers(),
      boot: boots(),
    });
  },
  // a long coat worn open over a buttoned waistcoat, a silk sash wound twice round the belly
  merchant() {
    const o: SkirtLook = { hem: 0.42, flare: 1.25, seed: 3, folds: 7, dirt: 0.35 }, { opts, at } = loose(6), arms = sleeves("coat"), gap = open(0.3, 0.62, 0.4), out = gownSurface(o, 0.012);
    // the turned-back lapels and collar, in the lighter lining
    const lapel = (s: number) => torso(sheet(out, [1.12, 1.47], (v) => { const inner = mix(0.3, 0.62, ramp(0.37, 1, 0.66 + v * 0.34)), wide = 0.04 + 0.3 * bump(v - 0.72, 0.3); return s > 0 ? [FRONT + inner - 0.02, FRONT + inner + wide] : [FRONT - inner - wide, FRONT - inner + 0.02]; }, 5, 14, { off: 0.009, thick: 0.01, shade: () => 0.9 }));
    return all({
      skin: [neckSkin()],
      shirt: [collar(0.2, 1.535), collar(0.4, 1.52, 0.006)],
      mantle: [
        // waistcoat
        loft(SHIRT_BODY, { ...opts, grow: -0.004, shape: (y, c, s) => 0.35 * opts.shape!(y, c, s), shade: (_y, c, s, d) => fold(d * 2, 40) - 0.45 * bump(fromFront(c, s) - 0.03, 0.02) * clamp(s) }), skirt({ hem: 0.86, flare: 0.7, seed: 1, dirt: 0 }),
      ],
      jerkin: [coat(o, 0.012, gap), ...arms.cloth, lapel(1), lapel(-1), roll(1.488, 0.104, 0.098, 0.012, 0.021, 1, 0.025)],
      strap: [
        belt(gownRings(o, 0.012), gownOpts(o), 1.066, 0.02, 0.014), belt(gownRings(o, 0.012), gownOpts(o), 1.03, 0.026, 0.013, 0.92),
        torso(mount(new SphereGeometry(0.024, 10, 7), frameAt(out, 1.045, FRONT - 0.36), 0.014, 0.9)),
        hangingEnd(out, FRONT - 0.4, 1.04, 0.74, [0.007, 0.026]), hangingEnd(out, FRONT - 0.28, 1.04, 0.8, [0.006, 0.022], -0.05),
      ],
      metal: [
        ...[1.12, 1.17, 1.22, 1.27, 1.32, 1.37].map((y) => torso(button(at, y, FRONT + 0.06, 0.003))),
        ...[1.1, 1.16, 1.22, 1.28].map((y) => torso(button(out, y - 0.02, FRONT - 0.42, 0.005, 0.01))),
        ...LIMBS.flatMap(([side, arm]) => [0.915, 0.94, 0.962].map((y) => skinBy(mount(new SphereGeometry(0.006, 6, 4), frameAt(loftSurface(SLEEVES.coat.slice(0, -2), { ...sleeve(side, arm), shape: undefined }), y, (side > 0 ? 0 : PI) - side * 0.9), 0.004), armSkin(arm)))),
      ],
      trousers: trousers(),
      boot: boots(),
    });
  },
  // the long dark gown of the learned: tight sleeves showing at the wrist of a wide one, hood lying on the back
  scholar() {
    const o: SkirtLook = { hem: 0.1, flare: 1, seed: 1, folds: 9, dirt: 0.5 }, over: SkirtLook = { ...o, hem: 0.16, flare: 1.06 }, inner = sleeves("fitted"), at = gownSurface(o, 0.002), out = gownSurface(over, 0.013);
    const HANG: Ring[] = [[1.451, E, E], [1.445, 0.041, 0.051], [1.43, 0.061, 0.068], [1.39, 0.068, 0.075], [1.3, 0.068, 0.078], [1.2, 0.07, 0.085, -0.006], [1.1, 0.073, 0.1, -0.018], [1.095, 0.068, 0.095, -0.018], [1.14, 0.06, 0.08, -0.01]];
    const gap = open(0.34, 0.5, 0.75), facing = (s: number) => hang(sheet(out, [0.168, 1.42], (v) => { const e = mix(0.34, 0.5, ramp(0.75, 1, v * 0.955)); return s > 0 ? [FRONT + e - 0.02, FRONT + e + 0.14] : [FRONT - e - 0.14, FRONT - e + 0.02]; }, 4, 26, { off: 0.0085, thick: 0.013 }));
    return all({
      skin: [neckSkin()],
      shirt: [...inner.cloth, coat(o, 0.002, () => [FRONT - 0.62, FRONT + 0.62], 1.47, 18), collar(0.12, 1.53)],
      jerkin: [coat(over, 0.013, gap), ...LIMBS.map(([side, arm]) => loft(HANG, { ...sleeve(side, arm), seg: 18, uRep: 2, vRep: 4, step: 0.03, lift: capSlope, shape: (y, c, s) => 0.005 * Math.sin(Math.atan2(s, c) * 6 + side) * ramp(1.35, 1.12, y) }))],
      mantle: [facing(1), facing(-1), hoodCape(0.14), ...hood(1)],
      strap: [belt(gownRings(o, 0.002), gownOpts(o), 1.04, 0.017, 0.011), hangingEnd(at, FRONT + 0.1, 1.03, 0.62, [0.004, 0.015], 0.02), ...pouch(frameAt(at, 0.99, FRONT - 0.42, 0.004), 0.07, 0.075, 0.03).leather.map(torso)],
      metal: [...buckleOn(frameAt(at, 1.04, FRONT + 0.05, 0.015), 0.032, 0.026).map(torso), ...[1.12, 1.18, 1.24, 1.3, 1.36, 1.42].map((y) => torso(button(at, y, FRONT, 0.004, 0.0065)))],
      trousers: legs(STOCKING, { shape: undefined, shade: () => 0.8 }),
      boot: boots(ANKLE_BOOT),
    });
  },
  // a rich knee-length robe with a banded hem, a fur collar and a chain of office
  noble() {
    const o: SkirtLook = { hem: 0.46, flare: 1.35, seed: 6, folds: 10, dirt: 0.1 }, at = gownSurface(o, 0.004), arms = sleeves("fitted");
    const chain = torso(tube(smoothPath([[0.1, 1.455, 0.075], [0.105, 1.4, 0.128], [0.075, 1.33, 0.152], [0, 1.285, 0.153], [-0.075, 1.33, 0.152], [-0.105, 1.4, 0.128], [-0.1, 1.455, 0.075]].map((p) => v3(p as V3)), 7), { seg: 5, radius: (t) => 0.0048 + 0.0022 * Math.sin(t * 132) }));
    return all({
      skin: [neckSkin()],
      shirt: [collar(0.16, 1.54)],
      jerkin: [gown(o, 0.004), ...arms.cloth],
      mantle: [fleece(1.385, 0.26), ...LIMBS.map(([side, arm]) => loft([[0.96, E, E], [0.955, 0.05, 0.053], [0.94, 0.058, 0.061], [0.905, 0.058, 0.061], [0.89, 0.05, 0.053], [0.886, E, E]], { ...sleeve(side, arm), uRep: 2, vRep: 4, step: 0.008, shape: (y, c, s) => 0.003 * Math.sin(Math.atan2(s, c) * 14 + y * 90) * Math.sin(Math.atan2(s, c) * 5 - y * 200), shade: (_y, _c, _s, d) => fold(d, 40) }))],
      strap: [border(o, 0.004, 0.475, 0.525), border(o, 0.004, 0.54, 0.549), hang(sheet(at, [0.52, 1.44], across(0.13), 4, 24, { off: 0.0085, thick: 0.01 })), belt(gownRings(o, 0.004), gownOpts(o), 1.045, 0.021, 0.014, 0.7), hangingEnd(at, FRONT - 0.32, 1.04, 0.66, [0.004, 0.018], 0.03)],
      metal: [chain, torso(G(new SphereGeometry(0.024, 14, 8), [0, 1.268, 0.153], [0, 0, 0], [1, 1.15, 0.35])), ...buckleOn(frameAt(at, 1.045, FRONT - 0.2, 0.018), 0.046, 0.04, 0.006).map(torso), ...[1.12, 1.17, 1.22].map((y) => torso(button(at, y, FRONT, 0.008, 0.007))), ...[0.32, 0.85, 1.5, 2.2, 2.9, 3.6, 4.4, 5.2, 5.7].map((a) => torso(button(at, 1.045, FRONT + a, 0.02, 0.0075)))],
      trousers: trousers(),
      boot: boots(),
    });
  },
  // two robes, the upper one split in front with bell sleeves, under a deep hood
  magician() {
    const o: SkirtLook = { hem: 0.09, flare: 1.05, seed: 2, folds: 9, dirt: 0.5 }, over: SkirtLook = { ...o, hem: 0.3, flare: 1.3, dirt: 0.2 }, at = gownSurface(o, 0.002), out = gownSurface(over, 0.013), wide = sleeves("bell"), inner = sleeves("fitted");
    const gap = (v: number): [number, number] => { const e = mix(0.62, 0.12, ramp(0, 0.62, v)) + 0.35 * ramp(0.8, 1, v); return [FRONT + e, FRONT + TAU - e]; }, facing = (s: number) => hang(sheet(out, [0.31, 1.4], (v) => { const e = gap((v * 1.09 + 0.01) / 1.178)[0] - FRONT; return s > 0 ? [FRONT + e - 0.02, FRONT + e + 0.11] : [FRONT - e - 0.11, FRONT - e + 0.02]; }, 3, 28, { off: 0.006, thick: 0.01 }));
    const cuffs = LIMBS.map(([side, arm]) => loft([[0.93, 0.0885, 0.1435, -0.0425], [0.928, 0.0925, 0.1475, -0.0425], [0.9, 0.0935, 0.156, -0.05], [0.89, 0.0935, 0.156, -0.052], [0.888, 0.0885, 0.151, -0.052]], { ...sleeve(side, arm), uRep: 3, vRep: 4, seg: 24, shape: (y, c, s) => 0.007 * Math.sin(Math.atan2(s, c) * 6 + side) * ramp(1.1, 0.9, y), shade: () => 1 }));
    return all({
      skin: [neckSkin()],
      shirt: [coat(o, 0.002, (v) => { const e = mix(PI - 0.001, 1, ramp(0.17, 0.25, v)); return [FRONT - e, FRONT + e]; }, 1.47, 48), ...inner.cloth],
      jerkin: [coat(over, 0.013, gap), ...wide.cloth],
      mantle: [hoodCape(0.17), ...hood(4)],
      strap: [facing(1), facing(-1), ...cuffs, belt(gownRings(over, 0.013), gownOpts(over), 1.045, 0.024, 0.012, 0.9), hangingEnd(at, FRONT - 0.06, 1.03, 0.46, [0.006, 0.02], 0.02), hangingEnd(at, FRONT + 0.07, 1.03, 0.54, [0.006, 0.02], -0.02)],
      metal: [torso(mount(new SphereGeometry(0.019, 12, 8), frameAt(out, 1.045, FRONT), 0.018, 1)), torso(G(new SphereGeometry(0.014, 10, 7), [0, 1.435, 0.142], [0, 0, 0], [1, 1, 0.5]))],
      trousers: legs(STOCKING, { shape: undefined, shade: () => 0.7 }),
      boot: boots(ANKLE_BOOT),
    });
  },
  // a plain wool dress, a long white apron, and a fringed shawl crossed over the breast
  healer() {
    const o: SkirtLook = { hem: 0.12, flare: 1.05, seed: 5, folds: 9, dirt: 0.55 }, arms = sleeves("fitted"), at = gownSurface(o, 0.001), smooth = loftSurface([...gownRings(o, 0.004), [1.505, E, E]], { ...gownOpts(o), shape: skirtOpts(o).shape });
    const lap = hang(sheet(smooth, [0.24, 1.03], (v) => [FRONT - mix(0.95, 1.15, v), FRONT + mix(0.95, 1.15, v)], 46, 14, { off: 0.014, thick: 0.016, shade: (u, v, y, a) => soil(0.95 + 26 * skirtOpts(o).shape!(y, Math.cos(a), Math.sin(a)) - 0.3 * bump(v - 0.035, 0.008), 0.45 * ramp(0.45, 0.24, y) + 0.25 * bump(u - 0.62, 0.12) * bump(v - 0.55, 0.12)) }));
    const dip = (u: number) => mix(0.13, 0.36, bump(u - 0.5, 0.26)), shawl = torso(sheet(onShoulders, [0, 1], () => [FRONT + 0.22, FRONT + TAU - 0.22], 46, 9, {
        tall: 0.25, off: 0.004, thick: 0.01, lift: (u, v) => mix(1.482 - dip(u) - 0.1 * (bump(u, 0.09) + bump(1 - u, 0.09)), 1.482, v) - v,
        shade: (u, v) => 0.92 + 0.13 * Math.sin(u * 60 + v * 5) * (1 - v) - 0.3 * bump(v - 0.13, 0.03),
      })),
      fringe = Array.from({ length: 30 }, (_, i) => { const u = 0.2 + (i / 29) * 0.6, a = mix(FRONT + 0.22, FRONT + TAU - 0.22, u), y = 1.482 - dip(u); return torso(tube([v3(onShoulders(y + 0.006, a, 0.003)), v3(onShoulders(y - 0.02, a + 0.01, 0.006)), v3(onShoulders(y - 0.042, a, 0.004))], { seg: 4, caps: false, radius: (t) => 0.0035 * (1 - 0.6 * t), shade: () => 0.85 })); });
    const cross = (s: number) => torso(ribbon(onShoulders, [[1.45, 0.62], [1.38, 0.42], [1.31, 0.14], [1.22, -0.2], [1.13, -0.55], [1.075, -0.95], [1.05, -1.35]], s, 0.11, 0.007, (y) => (s > 0 ? 0.004 : 0.012) - 0.013 * ramp(1.28, 1.1, y) - 0.012 * ramp(1.1, 1.055, y), 0.96));
    return all({
      skin: [neckSkin()],
      jerkin: [hollow(gown(o, 0.001), (y, off) => y > 0.255 && y < 1.01 && Math.abs(off) < mix(0.9, 1.1, (y - 0.24) / 0.8)), ...arms.cloth],
      shirt: [lap, collar(0.2, 1.525, -0.004), belt(gownRings(o, 0.001), gownOpts(o), 1.045, 0.021, 0.02), torso(G(new SphereGeometry(0.022, 10, 7), smooth(1.045, BACK, 0.018), [0, 0, 0], [1.7, 1, 0.8])), hangingEnd(smooth, BACK - 0.12, 1.04, 0.72, [0.005, 0.02]), hangingEnd(smooth, BACK + 0.12, 1.04, 0.78, [0.005, 0.02])],
      mantle: [shawl, ...fringe, cross(1), cross(-1)],
      strap: [...pouch(frameAt(at, 0.965, FRONT - 0.95, 0.012), 0.075, 0.08, 0.036).leather, ...pouch(frameAt(at, 0.97, FRONT + 0.9, 0.012), 0.055, 0.06, 0.03).leather].map(torso),
      metal: [torso(G(new SphereGeometry(0.013, 12, 8), onShoulders(1.36, FRONT, 0.012), [0, 0, 0], [1, 1, 0.5]))],
      trousers: legs(STOCKING, { shape: undefined, shade: () => 0.9 }),
      boot: boots(ANKLE_BOOT),
    });
  },
  // chemise with full sleeves, a bodice laced over it and a wide gathered skirt; a kerchief on the hair
  villager() {
    // laced in tight, so the shirt has no room to fold under it
    const tight = shirtBody(3), opts: LoftOpts = { ...tight, shape: (y, c, s) => mix(tight.shape!(y, c, s) * 0.35 - 0.006, tight.shape!(y, c, s), ramp(1.33, 1.38, y)) }, at = loftSurface(WAISTED, opts), neckline = throat(at, 1.39, 0.5);
    const o: SkirtLook = { hem: 0.13, flare: 1.35, seed: 8, folds: 11, dirt: 0.6 }, arms = sleeves("puffed"), under: SkirtLook = { ...o, hem: 0.09, flare: 1.25 };
    const bodice = torso(sheet(loftSurface(WAISTED, { ...opts, shape: undefined }), [0.99, 1.36], (v) => { const e = mix(0.1, 0.24, v); return [FRONT + e, FRONT + TAU - e]; }, 40, 14, {
      off: 0.011, thick: 0.013, lift: (u, v) => v * (0.012 - 0.05 * bump(u - 0.5, 0.2) + 0.02 * (bump(u - 0.13, 0.06) + bump(u - 0.87, 0.06))) - 0.025 * (1 - v) * (bump(u, 0.08) + bump(1 - u, 0.08)),
      shade: (u) => 0.94 - 0.42 * Math.max(...[0.1, 0.2, 0.34, 0.66, 0.8, 0.9].map((k) => bump(u - k, 0.009))) + 0.1 * bump(u, 0.05),
    })), smooth = loftSurface(WAISTED, { ...opts, shape: undefined }), strapOver = (s: number) => torso(ribbon(smooth, [[1.34, 0.72], [1.43, 0.92], [1.468, 1.5], [1.43, 2.15], [1.33, 2.4]], s, 0.036, 0.005, (y) => 0.004 + 0.007 * ramp(1.41, 1.35, y)));
    return all({
      skin: [neckline.skin, ...arms.skin],
      shirt: [neckline.edge, neckline.slit(loft(SHIRT_BODY, opts)), ...arms.cloth, petticoat(under, 0.24)],
      jerkin: [bodice, strapOver(1), strapOver(-1)],
      trousers: [skirt({ ...o, top: 1.04 })],
      strap: [...lacing(smooth, 1.03, 1.345, 0.2, 7, 0.013), belt(WAISTED, opts, 1.022, 0.013, 0.018)],
      mantle: kerchief(),
      boot: boots(ANKLE_BOOT),
    });
  },
  // a one-piece dress, short sleeves over the chemise, with a deep band at the hem and an apron tucked up
  kirtle() {
    const o: SkirtLook = { hem: 0.12, flare: 1.2, seed: 9, folds: 8, dirt: 0.55 }, at = gownSurface(o, 0.002), neckline = throat(at, 1.39, 0.7, 0.5, 0.25), arms = sleeves("under"), SHORT: Ring[] = [[1.449, E, E], [1.443, 0.039, 0.048], [1.43, 0.058, 0.065], [1.39, 0.067, 0.073], [1.3, 0.067, 0.073], [1.225, 0.068, 0.074], [1.222, 0.063, 0.069], [1.26, 0.057, 0.062]];
    // the apron is tucked up at one side
    const low = (u: number) => 0.46 + 0.1 * (bump(u, 0.2) - bump(u - 0.6, 0.3));
    const lap = hang(sheet(at, [0.46, 1.04], (v) => [FRONT - mix(0.75, 1.0, v), FRONT + mix(0.75, 1.0, v)], 40, 12, { off: 0.015, thick: 0.017, lift: (u, v) => (1 - v) * (low(u) - 0.46), shade: (_u, v, y, a) => soil(0.94 + 26 * skirtOpts(o).shape!(y, Math.cos(a), Math.sin(a)), 0.4 * (1 - v)) }));
    return all({
      skin: [neckline.skin],
      shirt: [...arms.cloth, lap, neckline.edge],
      jerkin: [neckline.slit(hollow(gown(o, 0.002), (y, off) => y > low(0.5 + off / 1.7) + 0.02 && y < 1.01 && Math.abs(off) < mix(0.7, 0.95, (y - 0.46) / 0.58))), ...LIMBS.map(([side, arm]) => loft(SHORT, { ...sleeve(side, arm), seg: 18, uRep: 2, vRep: 4, step: 0.03, lift: capSlope, shade: (y, c, _s, d) => fold(d, 40) - 0.24 * clamp(-c) ** 3 - 0.3 * bump(y - 1.238, 0.004) }))],
      mantle: [border(o, 0.002, 0.15, 0.225, soil(0.95, 0.45))],
      strap: [belt(gownRings(o, 0.002), gownOpts(o), 1.045, 0.015, 0.017), ...lacing(at, 1.1, 1.36, 0.1, 6, 0.0075), hangingEnd(gownSurface(o, 0.014), FRONT + 0.5, 1.04, 0.7, [0.004, 0.013], 0.02), ...pouch(frameAt(at, 0.96, FRONT - 1.05, 0.012), 0.07, 0.08, 0.034).leather.map(torso)],
      metal: buckleOn(frameAt(at, 1.045, FRONT + 0.42, 0.016), 0.028, 0.024).map(torso),
      trousers: legs(STOCKING, { shape: undefined, shade: () => 0.9 }),
      boot: boots(ANKLE_BOOT),
    });
  },
  // a quilted vest with a sheepskin collar over a checked wool shirt, a broad belt for the axe
  woodcutter() {
    const o: SkirtLook = { hem: 0.83, flare: 0.9, seed: 4, dirt: 0.2 }, arms = sleeves("full"), { opts, at } = loose(5), out = gownSurface({ ...o, folds: 6 }, 0.014),
      quilt = (a: number) => Math.sqrt(Math.abs(Math.sin(a * 8))), hole: Hole = { y: 1.35, up: 0.09, down: 0.145, half: 0.7 };
    const vest = hang(sheet(out, [0.83, 1.476], open(0.17, 0.42, 0.7), 96, 20, { hole, off: 0, thick: 0.02, puff: (u, v) => 0.005 * quilt(mix(...open(0.17, 0.42, 0.7)(v), u)), shade: (_u, _v, y, a) => soil(0.66 + 0.38 * quilt(a) - armpit(y, Math.cos(a)), 0.15) }));
    return all({
      skin: [neckSkin()],
      shirt: [loft(SHIRT_BODY, opts), ...arms.cloth, collar(0.5, 1.53)],
      jerkin: [vest, ...binding(out, hole, 0.001, 0.007)],
      mantle: [fleece(1.428, 0.42), hang(sheet(out, [0.826, 0.866], open(0.16, 0.16), 56, 3, { raw: true, off: 0.016, thick: 0.02, puff: (u, v) => 0.003 * Math.sin(u * 230 + v * 4) })), ...LIMBS.map(([side, , bone]) => loft(band(BOOT, 0.452, 0.4, 0.007, 4), { ...legSkin(bone), x0: side * HIP_X, uRep: 2, vRep: 4, seg: 24, shape: (y, c, s) => 0.004 * Math.sin(Math.atan2(s, c) * 9 + y * 200) }))],
      strap: [belt(gownRings(o, 0.014), gownOpts(o), 1.03, 0.032, 0.017, 0.95), ...pouch(frameAt(out, 0.985, FRONT + 1.0, 0.012), 0.07, 0.075, 0.034).leather.map(torso), ...[1.15, 1.25, 1.35].map((y) => torso(patch(at, [y - 0.007, y + 0.007], [FRONT - 0.34, FRONT + 0.3], 6, 1, 0.028, () => 0.9)))],
      metal: [...buckleOn(frameAt(out, 1.03, FRONT, 0.021), 0.058, 0.05, 0.0055).map(torso), ...[1.15, 1.25, 1.35].map((y) => torso(button(at, y, FRONT + 0.2, 0.032, 0.0095)))],
      trousers: trousers(LEG, { shade: (y, _c, s, d) => soil(fold(d), 0.5 * bump(y - 0.52, 0.06) * clamp(s)) }),
      boot: boots(),
    });
  },
  // a belted tunic with a short hood, sleeves up, legs bound: anyone who digs, breaks or builds
  labourer() {
    const o: SkirtLook = { hem: 0.6, flare: 1.5, seed: 7, folds: 7, dirt: 0.8, ragged: 0.006 }, at = gownSurface(o, 0.003), arms = sleeves("rolled");
    return all({
      skin: [neckSkin(), ...arms.skin],
      jerkin: [gown(o, 0.003), ...arms.cloth],
      mantle: [hoodCape(0.12), ...hood(6)],
      shirt: bindings(),
      strap: [belt(gownRings(o, 0.003), gownOpts(o), 1.04, 0.022, 0.012), hangingEnd(at, FRONT - 0.25, 1.03, 0.8, [0.004, 0.018], 0.03), ...pouch(frameAt(at, 0.975, FRONT + 0.85, 0.01), 0.08, 0.085, 0.04).leather.map(torso), torso(sheet(at, [0.72, 0.82], () => [FRONT + 0.25, FRONT + 0.75], 5, 5, { off: 0.006, thick: 0.007, lift: (u) => 0.014 * (u - 0.5), shade: () => 0.9 }))].map((g, i, list) => (i === list.length - 1 ? hang(g) : g)),
      metal: buckleOn(frameAt(at, 1.04, FRONT - 0.12, 0.016), 0.046, 0.04).map(torso),
      trousers: trousers(BOUND_LEG, { shade: (y, _c, s, d) => soil(fold(d) - 0.25 * ramp(0.47, 0.43, y), 0.9 * bump(y - 0.52, 0.06) * clamp(s)) }),
      boot: boots(ANKLE_BOOT),
    });
  },
  // a quilted gambeson with a standing collar, the town's tabard belted over it, plates on both shoulders
  guard() {
    const o: SkirtLook = { hem: 0.68, flare: 0.8, seed: 2, dirt: 0.25 }, coatOf: SkirtLook = { ...o, hem: 0.56, flare: 0.95, dirt: 0.4 }, ribs = (a: number) => Math.sqrt(Math.abs(Math.sin(a * 13))), out = gownSurface(coatOf, 0.02),
      rings = gownRings(o, 0.006), base = gownOpts(o, 0.4),
      quilted: LoftOpts = { ...base, seg: 104, step: 0.09, shape: (y, c, s) => base.shape!(y, c, s) + 0.0065 * ribs(Math.atan2(s, c)), shade: (y, c, s) => soil(0.6 + 0.45 * ribs(Math.atan2(s, c)) - armpit(y, c), 0.3 * ramp(0.85, 0.68, y)) };
    const arm = (side: number, bone: number) => loft(SLEEVES.fitted, { ...sleeve(side, bone), seg: 18, uRep: 2, vRep: 4, step: 0.013, grow: 0.004, lift: capSlope, shape: (y) => 0.005 * Math.sqrt(Math.abs(Math.sin(y * 72))) * ramp(1.05, 1.1, y), shade: (y, c) => 0.6 + 0.45 * Math.sqrt(Math.abs(Math.sin(y * 72))) - 0.2 * clamp(-c) ** 3 });
    const panel = (middle: number) => hang(sheet(out, [0.56, 1.476], (v) => { const half = mix(0.95, 0.72, ramp(0.35, 0.75, v)) + 0.28 * ramp(0.9, 1, v); return [middle - half, middle + half]; }, 22, 24, { off: 0.004, thick: 0.01, shade: (_u, v, y, a) => soil(1 + 22 * gownOpts(coatOf).shape!(y, Math.cos(a), Math.sin(a)) - 0.3 * bump(v - 0.03, 0.006), 0.45 * ramp(0.75, 0.56, y)) })),
      trim = (middle: number) => hang(sheet(out, [0.585, 0.61], across(0.93, middle), 22, 1, { off: 0.007, thick: 0.004 }));
    // the town's badge on the breast: a tower
    const plain = loftSurface([...gownRings(coatOf, 0.02), [1.505, E, E]], { ...gownOpts(coatOf), shape: undefined }), badge = (a0: number, a1: number, y0: number, y1: number, slim = 0) => torso(sheet(plain, [y0, y1], (v) => [FRONT + a0 + slim * v, FRONT + a1 - slim * v], 6, 3, { off: 0.0125, thick: 0.006 }));
    const armour = pauldron(), both = (list: BufferGeometry[]) => list.flatMap((g) => [skinBy(g, armSkin(3)), skinBy(mirrorX(g), armSkin(6))]);
    return all({
      skin: [neckSkin()],
      shirt: [hang(loft([...rings, [1.505, E, E]], quilted)), ...LIMBS.map(([side, bone]) => arm(side, bone)), collar(0.14, 1.55, 0.008)],
      mantle: [panel(FRONT), panel(BACK)],
      strap: [trim(FRONT), trim(BACK), badge(-0.3, 0.3, 1.19, 1.21), badge(-0.24, 0.24, 1.21, 1.3, 0.04), badge(-0.28, 0.28, 1.3, 1.322), badge(-0.28, -0.14, 1.322, 1.345), badge(-0.07, 0.07, 1.322, 1.345), badge(0.14, 0.28, 1.322, 1.345)],
      jerkin: [
        belt(gownRings(coatOf, 0.02), gownOpts(coatOf), 1.04, 0.026, 0.014, 0.95), hangingEnd(out, FRONT - 0.3, 1.03, 0.78, [0.004, 0.02], 0.03), ...pouch(frameAt(out, 0.98, FRONT + 1.05, 0.012), 0.07, 0.075, 0.034).leather.map(torso),
        ...both(armour.plates), ...both(armour.edges), ...LIMBS.map(([side, bone]) => loft(band(BRACER, 1.08, 0.915, 0.014, 6), { ...bracer(side, bone), uRep: 1.5, vRep: 4 })),
      ],
      metal: [...both(armour.rivets), ...buckleOn(frameAt(out, 1.04, FRONT - 0.1, 0.022), 0.052, 0.045, 0.0055).map(torso)],
      trousers: trousers(),
      boot: boots(),
    });
  },
  // sackcloth: a torn shirt over torn trousers, held up by a rope; nothing below the shins
  prisoner() {
    const o: SkirtLook = { hem: 0.79, flare: 1.7, seed: 11, folds: 6, dirt: 1, ragged: 0.03 }, { opts, at } = loose(11), arms = sleeves("torn"), neckline = throat(at, 1.31, 0.42),
      TORN: Ring[] = [[0.985, E, E], [0.965, 0.068, 0.08], [0.9, 0.086, 0.102], [0.78, 0.085, 0.099, 0.003], [0.6, 0.079, 0.088, 0.005], [0.46, 0.075, 0.081, 0.001], [0.33, 0.074, 0.08, -0.004], [0.327, 0.068, 0.074, -0.004], [0.38, 0.06, 0.065, -0.004]],
      SHIN: Ring[] = [[0.5, E, E], [0.49, 0.05, 0.055, 0.004], [0.42, 0.05, 0.054, -0.006], [0.35, 0.051, 0.057, -0.01], [0.27, 0.045, 0.05, -0.008], [0.19, 0.036, 0.04, -0.003], [0.13, 0.034, 0.039, 0], [0.09, 0.037, 0.045, 0.003], [0.08, E, E]];
    const stain = (y: number, c: number, s: number) => clamp(0.35 + 0.4 * Math.sin(c * 7 + y * 13) * Math.sin(s * 5 - y * 9) + 0.5 * bump(y - 1.05, 0.12)), mend = (y0: number, y1: number, a: number, w: number) => sheet(at, [y0, y1], () => [a, a + w], 5, 5, { off: 0.005, thick: 0.006, lift: (u) => 0.02 * (u - 0.5), shade: () => soil(0.82, 0.5) });
    return all({
      skin: [neckline.skin, ...arms.skin, ...LIMBS.map(([side, , bone]) => loft(SHIN, { ...legSkin(bone), x0: side * HIP_X, seg: 14, uRep: 4, vRep: 9, step: 0.03, shape: (y, _c, s) => 0.003 * clamp(s) ** 4 * bump(y - 0.3, 0.12), shade: (y, c) => soil(0.95 - 0.35 * ramp(0.33, 0.42, y), 0.45 + 0.25 * Math.sin(y * 40 + c * 4)) }))],
      jerkin: [
        neckline.slit(loft(SHIRT_BODY, { ...opts, shade: (y, c, s, d) => soil(fold(d, 42) - armpit(y, c), stain(y, c, s)) })), ...arms.cloth, skirt(o), neckline.edge,
        torso(mend(1.14, 1.24, FRONT + 0.3, 0.5)), torso(mend(1.28, 1.36, BACK - 0.5, 0.4)),
      ],
      trousers: trousers(TORN, { seg: 22, lift: (y, c, s) => 0.05 * uneven(Math.atan2(s, c), 5) * ramp(0.42, 0.33, y), shade: (y, c, s, d) => soil(fold(d), clamp(0.3 + 0.7 * ramp(0.6, 0.33, y) + 0.5 * bump(y - 0.5, 0.05) * clamp(s) + 0.2 * Math.sin(c * 9 + y * 20))) }),
      strap: [rope(at, 1.04, 0.0095, 0.005), hangingEnd(skirtSurface(o, 0.004), FRONT + 0.3, 1.04, 0.86, [0.008, 0.008])],
    });
  },
};
/** a kerchief tied over the hair at the nape, on the head bone; the wearer's hair has to be hidden or tied up */
function kerchief() {
  const head = { bone0: 2 }, cy = 1.54 + 0.135;
  const cap = grid(26, 12, (u, v) => {
    // from the crown down to a rim that runs above the brow and below the ears to the nape
    const a = u * TAU + FRONT, s = Math.sin(a), rim = mix(1.12, 2.12, sm(0.5 - s * 0.62)), th = v * rim, sin = Math.sin(th), cos = Math.cos(th),
      // a skull is squarer than an egg: fuller between its axes
      full = (Math.abs(Math.cos(a) * sin) ** 2.2 + Math.abs(cos) ** 2.2 + Math.abs(s * sin) ** 2.2) ** (-1 / 2.2), r = sin * full;
    const edge = 0.002 * Math.sin(a * 7 + v * 5) * v;
    return { p: [Math.cos(a) * r * (0.09 + edge), cy + cos * full * 0.1145, s * r * (0.113 + edge)], uv: [u * 2.4, v], c: 0.95 - 0.3 * bump(v - 0.95, 0.03) + 16 * edge };
  }, { wrapU: true }),
    tail = tube(smoothPath([[0, 1.612, -0.09], [0.003, 1.585, -0.103], [0.004, 1.55, -0.12], [0.008, 1.5, -0.125], [0.012, 1.44, -0.135]].map((p) => v3(p as V3)), 4), { seg: 10, up: new Vector3(0, 0, -1), radius: (t) => [0.007, mix(0.03, 0.045, bump(t - 0.6, 0.4)) * (1 - 0.7 * ramp(0.75, 1, t))], shade: (t, a) => 0.86 + 0.14 * Math.sin(a * 4 + t * 7) }),
    knot = G(new SphereGeometry(0.017, 9, 7), [0, 1.588, -0.106], [0, 0, 0.3], [1.5, 0.9, 0.8], 0.85);
  return [cap, tail, knot].map((g) => skinBy(g, head));
}

const made = new Map<CutName, Cut>();
export const CUT_NAMES = Object.keys(CUTS) as CutName[];
export const hasOutfit = (name: CutName) => made.has(name);
export const keepOutfit = (name: CutName, cut: Cut) => { made.set(name, cut); };
/** the skinned garments of a cut, one geometry per material slot; made the first time somebody wears it */
export function outfitBody(name: CutName): Cut {
  let cut = made.get(name);
  if (!cut) made.set(name, (cut = CUTS[name]()));
  return cut;
}

const arms = new Map<string, Cut>();
/** what the eyes see of a cut in first person: everything skinned to one arm, measured from the wrist */
export function outfitArm(name: CutName, side: -1 | 1): Cut {
  const key = `${name}${side}`, known = arms.get(key);
  if (known) return known;
  const bone = LIMBS.find(([s]) => s === side)![1], out: Cut = {};
  for (const [slot, geo] of Object.entries(outfitBody(name))) {
    const si = geo.getAttribute("skinIndex"), sw = geo.getAttribute("skinWeight"), index = geo.index!, kept: number[] = [];
    const onArm = (i: number) => [0, 1, 2, 3].reduce((sum, k) => { const b = si.getComponent(i, k); return b >= bone && b <= bone + 2 ? sum + sw.getComponent(i, k) : sum; }, 0) > 0.5;
    for (let t = 0; t < index.count; t += 3) { const tri = [index.getX(t), index.getX(t + 1), index.getX(t + 2)]; if (tri.every(onArm)) kept.push(...tri); }
    if (!kept.length) continue;
    const part = new BufferGeometry();
    for (const name of ["position", "normal", "uv", "color", "seam"]) if (geo.hasAttribute(name)) part.setAttribute(name, geo.getAttribute(name).clone());
    part.setIndex(kept);
    out[slot as BodyMat] = part.translate(-side * SHOULDER_X, -0.87, 0);
  }
  arms.set(key, out);
  return out;
}
