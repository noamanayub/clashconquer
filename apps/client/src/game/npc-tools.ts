// Tools and hats of the townsfolk: forged, turned and woven shapes instead of plain blocks.
// Hand space: +y runs up the shaft, the grip is at the origin. Hat space: the head bone, crown at y ~0.25.
import { LatheGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3, type BufferGeometry } from "three";
import { G, PI, TAU, bump, grid, merged, mix, ramp, tube, type V3 } from "./avatar-geo";

/** a hand-worn shaft from y0 to y1: slightly oval and crooked, dark where hands hold it, a rounded butt */
export function shaft(y0: number, y1: number, r: number, crook = 0.004) {
  const n = 16, at = (t: number) => new Vector3(Math.sin(t * 7.1) * crook, mix(y0, y1, t), Math.cos(t * 5.3) * crook);
  return tube(Array.from({ length: n }, (_, i) => at(i / (n - 1))), {
    seg: 8, uRep: 1, vRep: (y1 - y0) * 3,
    radius: (t) => [r * (1 + 0.16 * bump(t, 0.05)), r * 0.84 * (1 + 0.16 * bump(t, 0.05))],
    shade: (t) => 1 - 0.3 * bump(mix(y0, y1, t), 0.12) - 0.25 * ramp(0.94, 1, t),
  });
}
/**
 * A forged bar along `path`, with half width and half thickness at each point: 8 sides, so edges are bevelled.
 * `up` is the direction of the half width.
 */
function forged(path: V3[], half: [width: number, thick: number][], up: V3) {
  const pts = path.map((p) => new Vector3(...p)), last = pts.length - 1;
  const g = tube(pts, {
    seg: 8, up: new Vector3(...up), radius: (t) => {
      const k = t * last, i = Math.min(last - 1, Math.floor(k)), f = k - i;
      return [mix(half[i]![0], half[i + 1]![0], f), mix(half[i]![1], half[i + 1]![1], f)];
    },
    shade: (t, a) => 0.78 + 0.2 * Math.sin(t * 23) * Math.cos(a * 3) + 0.18 * Math.abs(Math.cos(a)),
  });
  return g;
}
const lathe = (profile: [r: number, y: number][], seg = 14, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], shade = 1) => G(new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), seg), at, turn, [1, 1, 1], shade);
/** the iron eye a shaft goes through */
const socket = (y: number, r: number, h: number) => lathe([[r * 0.86, -h / 2], [r * 1.12, -h / 2], [r * 1.2, 0], [r * 1.12, h / 2], [r * 0.86, h / 2]], 12, [0, y, 0]);
/** a leaf-shaped blade standing on y0, `z` thick in the middle and sharp at the edges */
const leaf = (y0: number, length: number, width: number, thick: number) =>
  grid(16, 14, (u, v) => {
    const a = u * TAU, w = width * (v < 0.3 ? mix(0.35, 1, ramp(0, 0.3, v)) : Math.sqrt(Math.max(0, 1 - ((v - 0.3) / 0.7) ** 1.7)));
    return { p: [Math.cos(a) * w, y0 + v * length, Math.sin(a) * thick * (1 - 0.6 * v) * Math.abs(Math.sin(a)) ** 0.4], c: 0.85 + 0.25 * Math.abs(Math.cos(a)) };
  }, { wrapU: true, flip: true });

type Slot = "wood" | "dark" | "iron" | "gold" | "cord" | "crystal" | "heal";
type Piece = Partial<Record<Slot, BufferGeometry[]>>;
const wrap = (y0: number, y1: number, r: number) => tube(Array.from({ length: 40 }, (_, i) => new Vector3(Math.cos(i * 1.2) * r, mix(y0, y1, i / 39), Math.sin(i * 1.2) * r)), { seg: 3, radius: () => 0.0035, vRep: 20, shade: (t) => 0.8 + 0.2 * Math.sin(t * 60) });
/** a rough crystal: six uneven sides, pointed at both ends */
const crystal = (y: number, r: number, h: number) => {
  const g = grid(6, 3, (u, _v, i, j) => {
    const a = u * TAU + 0.3, k = [0.02, 1, 0.82, 0.02][j]! * (1 + 0.16 * Math.sin((i % 6) * 2.4));
    return { p: [Math.cos(a) * r * k, y + (([-0.5, -0.16, 0.2, 0.5][j]! + 0.05 * (j % 3 ? Math.sin(i * 1.9) : 0)) * h), Math.sin(a) * r * k] };
  }, { flip: true }).toNonIndexed();
  g.computeVertexNormals();
  g.setIndex(Array.from({ length: g.getAttribute("position").count }, (_, i) => i));
  return g;
};
/** roots that grew round the crystal */
const claws = (y0: number, y1: number, r: number, n: number) => Array.from({ length: n }, (_, k) => tube(Array.from({ length: 12 }, (_, i) => {
  const t = i / 11, a = (k / n) * TAU + t * 1.5, w = 0.014 + Math.sin(t * PI * 0.86) * r;
  return new Vector3(Math.cos(a) * w, mix(y0, y1, t), Math.sin(a) * w);
}), { seg: 6, radius: (t) => mix(0.014, 0.004, t), vRep: 2 }));

export type ToolName = "hoe" | "hammer" | "pickaxe" | "axe" | "staff" | "healing_staff" | "spear" | "club" | "dagger" | "bow";
export const TOOL_SHAPES: Record<ToolName, () => Piece> = {
  hoe: () => ({
    wood: [shaft(-0.3, 1.02, 0.016)],
    iron: [socket(0.98, 0.018, 0.07), forged([[0, 1.0, 0.01], [0, 1.02, 0.06], [0, 0.99, 0.12], [0, 0.92, 0.15], [0, 0.85, 0.165]], [[0.012, 0.01], [0.012, 0.009], [0.05, 0.005], [0.075, 0.004], [0.085, 0.002]], [1, 0, 0])],
  }),
  hammer: () => ({
    wood: [shaft(-0.13, 0.27, 0.016)],
    // a smith's cross-peen: square face in front, wedge behind
    iron: [forged([[0, 0.24, -0.085], [0, 0.24, -0.05], [0, 0.24, -0.02], [0, 0.24, 0.02], [0, 0.24, 0.04], [0, 0.24, 0.05], [0, 0.24, 0.075]], [[0.006, 0.024], [0.018, 0.024], [0.026, 0.025], [0.026, 0.025], [0.02, 0.02], [0.028, 0.028], [0.027, 0.027]], [0, 1, 0])],
  }),
  pickaxe: () => ({
    wood: [shaft(-0.22, 0.62, 0.0175)],
    iron: [socket(0.585, 0.02, 0.07), forged([[0, 0.5, -0.29], [0, 0.55, -0.2], [0, 0.585, -0.1], [0, 0.6, 0], [0, 0.585, 0.1], [0, 0.55, 0.2], [0, 0.505, 0.28]], [[0.003, 0.003], [0.01, 0.009], [0.016, 0.012], [0.022, 0.024], [0.015, 0.013], [0.01, 0.018], [0.003, 0.026]], [0, 1, 0])],
  }),
  axe: () => ({
    wood: [shaft(-0.22, 0.66, 0.0175, 0.007)],
    iron: [
      // bearded head: thick poll behind the shaft, flaring to a thin curved edge
      grid(20, 10, (u, v) => {
        const a = u * TAU, z = mix(-0.045, 0.15, v), wide = mix(0.03, 0.075, ramp(0.35, 1, v)), drop = 0.035 * ramp(0.4, 1, v), thick = v < 0.35 ? 0.021 : mix(0.021, 0.0012, ramp(0.35, 1, v));
        return { p: [Math.sin(a) * thick, 0.59 - drop + Math.cos(a) * wide, z - 0.022 * ramp(0.6, 1, v) * Math.cos(a) ** 2], c: 0.75 + 0.45 * ramp(0.8, 1, v) };
      }, { wrapU: true }),
      G(new SphereGeometry(1, 10, 6), [0, 0.59, -0.045], [0, 0, 0], [0.02, 0.029, 0.008], 0.8),
    ],
  }),
  staff: () => ({
    dark: [shaft(-0.62, 1.2, 0.019, 0.012), ...claws(1.17, 1.44, 0.062, 5)],
    gold: [lathe([[0.019, -0.03], [0.027, -0.03], [0.024, -0.01], [0.03, 0], [0.024, 0.01], [0.027, 0.03], [0.019, 0.03]], 14, [0, 1.12, 0]), lathe([[0, -0.03], [0.018, -0.02], [0.024, 0.03], [0.021, 0.035]], 12, [0, -0.62, 0])],
    crystal: [crystal(1.32, 0.04, 0.16)],
    cord: [wrap(-0.07, 0.09, 0.022)],
  }),
  healing_staff: () => ({
    wood: [shaft(-0.62, 1.16, 0.018, 0.014), ...claws(1.12, 1.38, 0.05, 3)],
    heal: [crystal(1.26, 0.032, 0.12)],
    cord: [wrap(-0.07, 0.09, 0.021), wrap(1.0, 1.1, 0.021)],
  }),
  spear: () => ({
    wood: [shaft(-0.75, 1.2, 0.0165, 0.003)],
    iron: [lathe([[0.017, 0], [0.021, 0.005], [0.017, 0.09], [0.011, 0.13]], 12, [0, 1.14, 0]), leaf(1.25, 0.26, 0.03, 0.011), lathe([[0, -0.05], [0.014, 0], [0.019, 0.03], [0.018, 0.06]], 10, [0, -0.77, 0])],
    cord: [wrap(1.05, 1.13, 0.0185)],
  }),
  club: () => ({
    dark: [tube(Array.from({ length: 14 }, (_, i) => new Vector3(0, mix(-0.12, 0.52, i / 13), 0)), { seg: 10, vRep: 3, radius: (t) => 0.0165 + 0.026 * ramp(0.35, 0.92, t) + 0.006 * bump(t, 0.05) + 0.003 * Math.sin(t * 19) })],
    iron: [lathe([[0.036, -0.012], [0.043, -0.012], [0.043, 0.012], [0.038, 0.012]], 14, [0, 0.3, 0]), lathe([[0.04, -0.012], [0.047, -0.012], [0.047, 0.012], [0.042, 0.012]], 14, [0, 0.45, 0]),
      ...Array.from({ length: 10 }, (_, i) => { const a = (i / 5) * TAU + (i > 4 ? 0.6 : 0); return G(new SphereGeometry(0.008, 6, 4), [Math.cos(a) * 0.043, i > 4 ? 0.41 : 0.35, Math.sin(a) * 0.043]); })],
    cord: [wrap(-0.07, 0.07, 0.019)],
  }),
  // the belly of the bow faces the archer: both limbs bend back to the string
  bow: () => {
    const limb = (t: number) => { const s = t * 2 - 1; return new Vector3(0, s * 0.62, -0.2 * s * s + 0.05 * Math.max(0, Math.abs(s) - 0.85) * 6); };
    const string = [limb(0.02), limb(0.98)] as const;
    // held across the hand, unlike a shaft
    const across = (g: BufferGeometry) => g.rotateX(-PI / 2);
    return {
      wood: [across(tube(Array.from({ length: 21 }, (_, i) => limb(i / 20)), { seg: 8, vRep: 4, radius: (t) => { const k = 1 - 0.62 * Math.abs(t * 2 - 1); return [0.017 * k, 0.012 * k]; }, shade: (t) => 1 - 0.25 * bump(t - 0.5, 0.1) }))],
      cord: [wrap(-0.06, 0.06, 0.018), tube([string[0].clone(), string[0].clone().lerp(string[1], 0.5), string[1].clone()], { seg: 4, radius: () => 0.0018, vRep: 1 })].map(across),
    };
  },
  dagger: () => ({
    wood: [tube(Array.from({ length: 9 }, (_, i) => new Vector3(0, mix(-0.055, 0.052, i / 8), 0)), { seg: 10, radius: (t) => [0.0125 + 0.003 * Math.sin(t * PI), 0.0095 + 0.002 * Math.sin(t * PI)], vRep: 1 })],
    iron: [leaf(0.058, 0.23, 0.0155, 0.0042), forged([[-0.045, 0.062, 0], [-0.02, 0.057, 0], [0, 0.056, 0], [0.02, 0.057, 0], [0.045, 0.062, 0]], [[0.006, 0.006], [0.005, 0.006], [0.007, 0.011], [0.005, 0.006], [0.006, 0.006]], [0, 1, 0]), G(new SphereGeometry(0.014, 10, 8), [0, -0.062, 0], [0, 0, 0], [1, 0.8, 0.8])],
  }),
};

/** a brimmed hat turned round the head: profile as [radius, height], oval like a skull, brim dipping front and back */
function brimmed(profile: [r: number, y: number][], { sag, ripple, lean = 0, seg = 28 }: { sag: number; ripple: number; lean?: number; seg?: number }) {
  const rim = profile[0]![0], top = Math.max(...profile.map(([, y]) => y));
  return grid(seg, profile.length - 1, (u, _v, _i, j) => {
    const a = u * TAU, [r, y] = profile[j]!, out = rim > 0.0915 && y < 0.036 ? ramp(0.091, rim, r) : 0, up = top > 0 ? Math.max(0, y / top) : 0;
    return {
      p: [Math.cos(a) * r, y - out * (sag * Math.sin(a) ** 2 - ripple * Math.sin(a * 5 + 1)), Math.sin(a) * r * mix(1.22, 1.12, out) - lean * up * up],
      uv: [u * 6, j / 3], c: 0.86 + 0.14 * Math.sin(j * 2.6 + a) - 0.22 * bump(y - 0.009, 0.012) * (1 - out),
    };
  }, { wrapU: true, flip: true });
}
const place = (g: BufferGeometry) => { g.rotateX(-0.08); return g.translate(0, 0.152, -0.007); };
const band = (r: number, h: number, y: number) => brimmed([[r, y], [r + 0.003, y + 0.0015], [r + 0.0025, y + h], [r - 0.002, y + h + 0.0015]], { sag: 0, ripple: 0 });
/** compact plush fur band around the head, taller across the brow for a real ushanka silhouette */
function furBrim() {
  return grid(36, 12, (u, v) => {
    const a = u * TAU, b = v * TAU;
    const front = Math.max(0, Math.sin(a));
    const back = Math.max(0, -Math.sin(a));
    const halfH = 0.025 + 0.008 * front + 0.004 * back;
    const cy = 0.018 + 0.007 * front - 0.003 * back;
    const puff = 0.0025 * Math.sin(a * 13 + b * 2) + 0.0018 * Math.sin(a * 7 - b * 3);
    const rr = 0.097 + (0.014 + 0.003 * front + puff) * Math.cos(b);
    return {
      p: [Math.cos(a) * rr, cy + (halfH + puff * 0.65) * Math.sin(b), Math.sin(a) * rr * 1.18],
      uv: [u * 6, v * 2],
      c: 0.78 + 0.18 * Math.sin(b) + 0.08 * Math.sin(a * 11 + b * 3),
    };
  }, { wrapU: true, flip: true });
}
/** snug rounded ear-flap tucked cleanly beside the ear */
function earFlap(side: -1 | 1, thick: number, xOff: number, yBot: number, shade: number) {
  return G(new SphereGeometry(1, 10, 10), [side * xOff, mix(0.008, yBot, 0.5), -0.006], [0, 0, side * 0.06], [thick, (0.008 - yBot) * 0.52, 0.03], shade);
}
/** curved double-sided sun-cloth drape tucked close over the nape */
function clothTail() {
  return grid(10, 10, (u, v) => {
    const t = v, spread = mix(0.064, 0.086, t), x = (u - 0.5) * 2 * spread;
    const y = mix(0.008, -0.105, t);
    const curve = -0.108 - 0.024 * Math.sin(t * PI * 0.6) - 0.01 * t;
    const waveZ = 0.005 * Math.sin(u * PI * 3) * t;
    const arch = 0.012 * (1 - ((u - 0.5) * 2) ** 2);
    return {
      p: [x, y, curve - arch + waveZ],
      uv: [u * 1.5, v * 2],
      c: 0.84 + 0.12 * Math.sin(u * PI * 3) - 0.14 * t,
    };
  }, { flip: false });
}
/** fitted pointed woodland hood leaning smoothly backward with a brow peak and nape dip */
function hoodCrown() {
  const seg = 28, rows = 14;
  return grid(seg, rows, (u, v) => {
    const a = u * TAU;
    const front = Math.max(0, Math.sin(a)), back = Math.max(0, -Math.sin(a));
    const baseY = -0.003 + 0.006 * Math.abs(Math.cos(a)) - 0.032 * back * (1 - Math.abs(Math.cos(a)) * 0.4);
    const rProfile = 0.093 * (1 - v ** 1.45) + 0.003;
    const y = mix(baseY, 0.145, v) - 0.035 * v * v * v;
    const leanZ = -0.115 * v * v + 0.014 * front * (1 - v);
    const crease = 0.005 * Math.cos(a * 2) * v * (1 - v);
    return {
      p: [Math.cos(a) * (rProfile + crease * 0.5), y, Math.sin(a) * rProfile * 1.2 + leanZ],
      uv: [u * 4, v * 3],
      c: 0.82 + 0.16 * Math.sin(v * PI) + 0.08 * Math.sin(a * 2 + v * 3),
    };
  }, { wrapU: true, flip: true });
}
/** realistic low-profile flat cap / highland tam bonnet with crisp planar crown UVs */
function highlandTam() {
  const profile: [r: number, y: number][] = [
    [0.092, 0.014], [0.104, 0.023], [0.12, 0.034], [0.13, 0.045],
    [0.128, 0.056], [0.114, 0.066], [0.088, 0.074], [0.05, 0.079], [0.001, 0.081],
  ];
  const g = grid(32, profile.length - 1, (u, _v, _i, j) => {
    const a = u * TAU, [r, y] = profile[j]!;
    const out = ramp(0.092, 0.13, r);
    const pleat = 0.0028 * out * Math.sin(a * 9 + 0.4);
    const x = Math.cos(a) * (r + pleat);
    const z = Math.sin(a) * (r + pleat) * mix(1.22, 1.12, out);
    return {
      p: [x, y + pleat * 0.45, z],
      uv: [x * 5.2 + 0.5, z * 5.2 + 0.5],
      c: 0.86 + 0.14 * Math.sin(j * 1.8) - 0.1 * out * Math.cos(a * 9),
    };
  }, { wrapU: true, flip: true });
  g.translate(0, -0.016, 0);
  g.rotateZ(-0.11);
  return g.translate(0, 0.016, 0);
}
export const HAT_SHAPES = {
  straw: () => ({
    straw: [place(brimmed([[0.165, -0.003], [0.168, 0.001], [0.165, 0.004], [0.142, 0.006], [0.118, 0.006], [0.098, 0.007], [0.0925, 0.012], [0.0915, 0.04], [0.088, 0.068], [0.076, 0.084], [0.054, 0.088], [0.026, 0.084], [0.001, 0.081]], { sag: 0.018, ripple: 0.004 }))],
    band: [place(band(0.0925, 0.016, 0.011))],
  }),
  wizard: () => ({
    felt: [place(brimmed([[0.158, -0.003], [0.161, 0.001], [0.158, 0.004], [0.132, 0.006], [0.105, 0.007], [0.0925, 0.012], [0.089, 0.044], [0.08, 0.078], [0.072, 0.098], [0.066, 0.112], [0.05, 0.15], [0.036, 0.186], [0.028, 0.2], [0.019, 0.228], [0.009, 0.255], [0.001, 0.265]], { sag: 0.02, ripple: 0.008, lean: 0.085 }))],
    trim: [place(band(0.0935, 0.016, 0.012)), G(new TorusGeometry(0.01, 0.0025, 6, 4), [0, 0.164, 0.114], [-0.08, 0, 0])],
  }),
  miner: () => ({
    iron: [place(brimmed([[0.11, -0.008], [0.112, -0.005], [0.11, -0.002], [0.097, 0.002], [0.094, 0.01], [0.0925, 0.035], [0.086, 0.062], [0.068, 0.082], [0.042, 0.093], [0.001, 0.096]], { sag: 0.006, ripple: 0 })), G(new TorusGeometry(0.092, 0.0032, 6, 24, PI), [0, 0.152, -0.007], [-0.08, PI / 2, 0], [1.2, 1.04, 1])],
    lamp: [lathe([[0, -0.013], [0.015, -0.013], [0.016, 0.003], [0.02, 0.012], [0.019, 0.013]], 14, [0, 0.184, 0.116], [PI / 2 - 0.08, 0, 0])],
    glow: [G(new SphereGeometry(0.013, 10, 6), [0, 0.186, 0.124], [0, 0, 0], [1, 1, 0.4])],
  }),
  fur_hat: () => ({
    wool: [
      place(brimmed([[0.091, -0.002], [0.094, 0.018], [0.093, 0.042], [0.088, 0.066], [0.074, 0.084], [0.052, 0.094], [0.026, 0.097], [0.001, 0.098]], { sag: 0, ripple: 0.0015 })),
      place(earFlap(-1, 0.008, 0.102, -0.062, 0.9)),
      place(earFlap(1, 0.008, 0.102, -0.062, 0.9)),
    ],
    fur: [
      place(furBrim()),
      place(earFlap(-1, 0.012, 0.098, -0.068, 0.94)),
      place(earFlap(1, 0.012, 0.098, -0.068, 0.94)),
      place(G(new SphereGeometry(1, 12, 8), [0, -0.014, -0.106], [0.16, 0, 0], [0.088, 0.03, 0.018], 0.88)),
    ],
  }),
  desert_turban: () => ({
    cloth: [
      place(brimmed([[0.092, -0.006], [0.102, 0.01], [0.108, 0.034], [0.108, 0.058], [0.101, 0.082], [0.084, 0.099], [0.058, 0.108], [0.026, 0.111], [0.001, 0.112]], { sag: 0, ripple: 0.002 })),
      place(G(new TorusGeometry(0.098, 0.014, 10, 28), [0, 0.038, 0], [PI / 2 + 0.12, 0, 0.2], [1.02, 1.2, 0.92], 0.98)),
      place(G(new TorusGeometry(0.102, 0.014, 10, 28), [0, 0.052, -0.002], [PI / 2 - 0.1, 0, -0.18], [1.01, 1.19, 0.92], 0.94)),
      place(G(new TorusGeometry(0.084, 0.015, 10, 26), [0, 0.074, -0.006], [PI / 2 + 0.05, 0, 0.06], [1.01, 1.18, 0.95], 0.96)),
      place(clothTail()),
    ],
    band: [
      place(G(new TorusGeometry(0.105, 0.0055, 8, 28), [0, 0.03, 0], [PI / 2, 0, 0], [1.02, 1.2, 1], 0.96)),
      place(G(new TorusGeometry(0.104, 0.005, 8, 28), [0, 0.043, 0], [PI / 2, 0, 0], [1.02, 1.19, 1], 0.92)),
      place(G(new SphereGeometry(0.01, 10, 8), [0, 0.036, 0.126], [0, 0, 0], [1.25, 0.9, 0.6], 1)),
    ],
  }),
  ranger_hood: () => ({
    felt: [place(hoodCrown())],
    trim: [
      place(brimmed([[0.094, -0.004], [0.103, 0.003], [0.103, 0.016], [0.098, 0.025], [0.093, 0.024]], { sag: -0.005, ripple: 0.002 })),
      place(G(new TorusGeometry(0.01, 0.0028, 6, 4), [-0.1, 0.016, 0.024], [0, PI / 2, 0], [1, 1, 1], 0.95)),
      place(G(new SphereGeometry(1, 8, 6), [-0.103, 0.05, -0.024], [0.65, 0, 0.2], [0.0045, 0.04, 0.013], 0.98)),
    ],
  }),
  highland_cap: () => {
    const pom = new SphereGeometry(0.014, 10, 8);
    pom.scale(1, 0.78, 1);
    pom.translate(0.01, 0.081, -0.003);
    pom.translate(0, -0.016, 0);
    pom.rotateZ(-0.11);
    pom.translate(0, 0.016, 0);
    return {
      wool: [place(highlandTam())],
      trim: [
        place(band(0.0915, 0.02, -0.002)),
        place(G(pom)),
        place(G(new SphereGeometry(0.01, 10, 6), [-0.094, 0.011, 0.028], [0, PI / 2, 0], [1, 1, 0.45], 0.98)),
      ],
    };
  },
};
export const joined = (piece: Partial<Record<string, BufferGeometry[]>>) => Object.entries(piece).map(([slot, list]) => [slot, merged(list!)] as const);
