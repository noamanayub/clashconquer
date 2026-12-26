import { Euler, Matrix4, Quaternion, Vector3, type Bone, type Mesh, type Object3D } from "three";
import { SWORD_GRIP } from "../avatar-parts";
import type { PoseName } from "./actors";

// Whole-body poses for the opening story. Every key says where the hips, hands and feet are, in the actor's own space
// (y 0 is the ground, +z is ahead, +x is the "R" side); two-bone IK bends the knees and elbows, so a planted hand or foot stays planted.
type V3 = readonly [number, number, number];
interface Limb {
  /** wrist or ankle; with `grip`, the middle of the sword's grip */ to: V3; /** where the elbow or knee points */ pole: V3;
  /** toes, or the fingers of a flat hand, or with `grip` the blade */ dir: V3;
  /** 1: sole or palm lies flat on the ground; a hand at -1 holds its palm up */ flat: number; grip: number; /** 1: the hand rests on its own side's knee */ knee: number; /** open hand 0, fist 1 */ curl: number;
}
interface Frame { hips: V3; turn: V3; chest: V3; head: V3; armL: Partial<Limb>; armR: Partial<Limb>; legL: Partial<Limb>; legR: Partial<Limb> }
type Key = { at: number } & Partial<Frame>;

const LIMBS = ["armL", "armR", "legL", "legR"] as const, LIMB = 13, WIDTH = 12 + 4 * LIMB, ANKLE = 0.066;
const STAND: Record<(typeof LIMBS)[number], Limb> & Omit<Frame, (typeof LIMBS)[number]> = {
  hips: [0, 0.928, 0], turn: [0, 0, 0], chest: [0.01, 0, 0], head: [0, 0, 0],
  armL: { to: [-0.225, 0.9, 0.06], pole: [-0.25, 0, -1], dir: [0, 0, 1], flat: 0, grip: 0, knee: 0, curl: 0.25 },
  armR: { to: [0.225, 0.9, 0.06], pole: [0.25, 0, -1], dir: [0, 0, 1], flat: 0, grip: 0, knee: 0, curl: 0.25 },
  legL: { to: [-0.115, ANKLE, 0], pole: [-0.08, 0, 1], dir: [-0.08, 0, 1], flat: 1, grip: 0, knee: 0, curl: 0 },
  legR: { to: [0.115, ANKLE, 0], pole: [0.08, 0, 1], dir: [0.08, 0, 1], flat: 1, grip: 0, knee: 0, curl: 0 },
};

/** Keys carry over what they leave out. Between keys every number follows a monotone cubic: it flows through a key instead of stopping, never overshoots it, and holds where two keys agree. */
class Clip {
  private readonly at: number[];
  private readonly value: number[][] = [];
  private readonly slope: number[][];
  constructor(keys: readonly Key[]) {
    this.at = keys.map((key) => key.at);
    let now = STAND;
    for (const key of keys) {
      now = { ...now, ...key, ...Object.fromEntries(LIMBS.map((name) => [name, { ...now[name], ...key[name] }])) } as typeof STAND;
      this.value.push([...now.hips, ...now.turn, ...now.chest, ...now.head, ...LIMBS.flatMap((name) => { const l = now[name]; return [...l.to, ...l.pole, ...l.dir, l.flat, l.grip, l.knee, l.curl]; })]);
    }
    const rise = (k: number, c: number) => (this.value[k + 1]![c]! - this.value[k]![c]!) / (this.at[k + 1]! - this.at[k]!);
    this.slope = keys.map((_, k) => Array.from({ length: WIDTH }, (_, c) => {
      if (!k || k === keys.length - 1) return 0;
      const a = rise(k - 1, c), b = rise(k, c);
      return a * b <= 0 ? 0 : 2 * a * b / (a + b);
    }));
  }
  sample(t: number, out: Float64Array) {
    const { at, value, slope } = this;
    let a = 0;
    while (a < at.length - 2 && t >= at[a + 1]!) a++;
    const span = at[a + 1]! - at[a]!, k = Math.max(0, Math.min(1, (t - at[a]!) / span)), k2 = k * k, k3 = k2 * k;
    const from = 2 * k3 - 3 * k2 + 1, leave = (k3 - 2 * k2 + k) * span, arrive = (k3 - k2) * span;
    for (let c = 0; c < WIDTH; c++) out[c] = from * value[a]![c]! + (1 - from) * value[a + 1]![c]! + leave * slope[a]![c]! + arrive * slope[a + 1]![c]!;
  }
}

/** flat on the back, one knee up */
const LYING: Partial<Frame> = { hips: [0.02, 0.135, -0.56], turn: [-1.54, 0.12, 0.08], chest: [0.02, 0.1, 0.1], head: [0.02, 0.75, 0.12],
  armL: { to: [-0.56, 0.05, -0.84], pole: [-0.5, -0.2, -1], curl: 0.35 }, armR: { to: [0.47, 0.05, -1.3], pole: [1, -0.2, 0.35], curl: 0.4 },
  legL: { to: [-0.27, ANKLE + 0.01, -0.1], pole: [-0.75, 0.7, 0.1], dir: [-0.75, 0.05, 0.6], flat: 0.7 }, legR: { to: [0.24, 0.085, 0.25], pole: [0.45, 1, 0], dir: [0.7, 0.75, 0.1], flat: 0 } };
const UPRIGHT: Partial<Limb> = { to: [0.05, 1.2, 0.36], pole: [1, -0.25, -0.35], dir: [-0.05, 1, 0.08], grip: 1, curl: 1 };
/** folded clothes held to the chest from both sides */
const CARRYING: Partial<Frame> = { hips: STAND.hips, turn: STAND.turn, chest: [0, 0, 0], head: [0.16, 0, 0], armL: { to: [-0.215, 1.09, 0.27], pole: [-0.6, -0.6, -0.7], curl: 0.2 }, armR: { to: [0.215, 1.09, 0.27], pole: [0.6, -0.6, -0.7], curl: 0.2 } };
export const CLIPS: Record<PoseName, Clip> = {
  slide: new Clip([
    { at: 0 },
    // a heel shoots forward and the arms fly up
    { at: 0.1, hips: [0, 0.8, -0.1], turn: [-0.12, 0.08, 0.06], chest: [0.3, 0.1, 0], head: [0.25, 0, 0], armL: { to: [-0.56, 1.2, 0.12], pole: [-0.5, -0.4, -1], curl: 0.05 }, armR: { to: [0.54, 1.08, -0.04], pole: [0.5, -0.3, -1], curl: 0.05 },
      legL: { to: [-0.13, ANKLE, 0.02] }, legR: { to: [0.13, 0.13, 0.28], pole: [0.1, 0.3, 1], dir: [0.08, 0.45, 1], flat: 0.3 } },
    { at: 0.24, hips: [0.02, 0.42, -0.36], turn: [-0.45, 0.12, 0.08], chest: [0.42, 0.1, 0], head: [0.2, 0.1, 0], armL: { to: [-0.66, 0.86, -0.42], pole: [-0.4, 0.3, -1] }, armR: { to: [0.58, 0.42, -0.72], pole: [0.6, 0.2, -1] },
      legL: { to: [-0.16, 0.08, 0.2], pole: [-0.2, 1, 0.4], dir: [-0.1, 0.3, 1], flat: 0.5 }, legR: { to: [0.17, 0.16, 0.34], pole: [0.2, 1, 0.3], dir: [0.1, 0.5, 1] } },
    // on the seat, digging in with heels and one hand
    { at: 0.36, hips: [0.02, 0.17, -0.46], turn: [-0.72, 0.18, 0.1], chest: [0.42, 0.12, -0.05], head: [0.3, 0.05, 0], armL: { to: [-0.72, 0.62, -0.62] }, armR: { to: [0.52, 0.06, -0.92], pole: [0.7, 0.3, -1], dir: [0.6, 0, -0.8], flat: 0.8 },
      legL: { to: [-0.18, 0.09, 0.16] }, legR: { to: [0.2, 0.2, 0.3] } },
    // a stone throws the other side up
    { at: 0.55, hips: [-0.02, 0.27, -0.48], turn: [-0.66, -0.26, -0.16], chest: [0.36, -0.16, 0.08], head: [0.24, -0.1, 0.05], armL: { to: [-0.54, 0.08, -0.86], pole: [-0.7, 0.3, -1], dir: [-0.6, 0, -0.8], flat: 0.6 }, armR: { to: [0.68, 0.74, -0.56], pole: [0.4, 0.3, -1], flat: 0 },
      legL: { to: [-0.2, 0.24, 0.26] }, legR: { to: [0.18, 0.1, 0.12] } },
    { at: 0.74, hips: [0.02, 0.16, -0.5], turn: [-0.96, 0.1, 0.1], chest: [0.4, 0.06, 0], head: [0.34, 0.1, 0], armL: { to: [-0.66, 0.4, -0.92], flat: 0.2 }, armR: { to: [0.64, 0.36, -0.94] }, legL: { to: [-0.22, 0.14, 0.1] }, legR: { to: [0.22, 0.2, 0.24] } },
    { at: 1, ...LYING },
  ]),
  getup: new Clip([
    { at: 0, ...LYING },
    { at: 0.1, chest: [0.08, 0.1, 0.06], head: [0.12, 0.5, 0.1], armR: { to: [0.55, 0.05, -1.24], pole: [1, -0.1, 0.8] } },
    { at: 0.2, hips: [0.02, 0.14, -0.56], turn: [-1.42, 0.2, 0.04], chest: [0.3, 0.12, 0], head: [0.45, 0.2, 0], armL: { to: [-0.42, 0.1, -0.72] }, armR: { to: [0.72, 0.06, -1.0], pole: [0, 0.1, -1], curl: 0.2 },
      legL: { to: [-0.16, ANKLE, -0.02], pole: [-0.3, 1, 0.1], dir: [-0.2, 0, 1], flat: 1 } },
    { at: 0.33, hips: [0.04, 0.15, -0.55], turn: [-1.02, 0.5, 0], chest: [0.2, 0.2, -0.1], head: [0.3, 0.15, 0], armL: { to: [-0.08, 0.3, -0.42], pole: [-0.8, 0.2, -0.6] }, armR: { to: [0.5, 0.045, -0.72], pole: [0.1, -1, -0.45], dir: [0.45, 0, 1], flat: 0.9, curl: 0 },
      legL: { to: [-0.115, ANKLE, 0.02], pole: [-0.15, 1, 0.2], dir: [-0.08, 0, 1] } },
    { at: 0.38, turn: [-0.98, 0.52, 0], chest: [0.24, 0.2, -0.1], head: [0.42, 0.1, 0.05] },
    { at: 0.5, hips: [0.05, 0.19, -0.5], turn: [-0.5, 0.45, -0.1], chest: [0.24, 0.1, -0.12], head: [0.12, -0.2, 0.05], armL: { to: [-0.12, 0.5, -0.02], pole: [-0.9, 0.1, -0.5], dir: [0.1, 0, 1], flat: 0.8, knee: 0.6, curl: 0.2 },
      armR: { to: [0.5, 0.04, -0.74], pole: [0.7, 0, -0.8], dir: [0.8, 0, -0.5], flat: 1 }, legR: { to: [0.27, 0.08, 0.1], pole: [0.6, 1, 0.2], dir: [0.8, 0.4, 0.3] } },
    { at: 0.56, hips: [0.1, 0.31, -0.46], turn: [-0.12, 0.3, -0.36], chest: [0.3, 0, -0.26], head: [0.12, -0.2, 0.2], armL: { knee: 1 }, armR: { to: [0.5, 0.045, -0.72] }, legR: { to: [0.29, 0.13, -0.16], pole: [0.75, 0.3, 0.6], dir: [0.8, 0, 0.3] } },
    { at: 0.62, hips: [0.07, 0.43, -0.37], turn: [0.06, 0.18, -0.16], chest: [0.36, 0, -0.1], head: [0.1, -0.12, 0.08], armR: { to: [0.46, 0.27, -0.6], flat: 0.6 },
      legR: { to: [0.25, 0.14, -0.44], pole: [0.65, -0.2, 0.8], dir: [0.6, -0.4, 0.3] } },
    { at: 0.69, hips: [0.03, 0.51, -0.29], turn: [0.22, 0.05, -0.04], chest: [0.32, 0.05, 0], head: [0.05, 0, 0], armR: { to: [0.36, 0.38, -0.38], pole: [0.6, 0.2, -1], flat: 0.2, curl: 0.3 },
      legR: { to: [0.15, 0.135, -0.66], pole: [0.1, -0.75, 0.85], dir: [0.05, -0.9, 0.45] } },
    { at: 0.75, hips: [0.02, 0.51, -0.26], turn: [0.34, 0, 0], chest: [0.38, 0, 0], head: [-0.15, 0, 0], armR: { to: [0.3, 0.42, -0.1], flat: 0, dir: [0, 0, 1] }, legR: { to: [0.15, 0.135, -0.66], pole: [0.08, -0.7, 0.85] } },
    { at: 0.84, hips: [-0.02, 0.7, -0.1], turn: [0.5, 0, 0.04], chest: [0.36, 0, 0.02], head: [-0.4, 0, 0], armL: { knee: 1 }, armR: { to: [0.32, 0.72, -0.14], pole: [0.4, 0, -1] }, legR: { to: [0.15, 0.16, -0.5], pole: [0.1, 0.1, 1], dir: [0.05, -0.7, 0.7] } },
    { at: 0.92, hips: [-0.03, 0.88, 0.0], turn: [0.12, 0, 0.05], chest: [0.14, 0.03, -0.03], head: [-0.14, 0, 0], armL: { to: [-0.24, 0.92, 0.12], knee: 0, flat: 0 }, armR: { to: [0.29, 0.88, 0.02], pole: [0.25, 0, -1] }, legR: { to: [0.12, ANKLE + 0.004, 0], pole: [0.08, 0, 1], dir: [0.08, 0, 1], flat: 1 } },
    { at: 1, hips: STAND.hips, turn: STAND.turn, chest: STAND.chest, head: STAND.head, armL: STAND.armL, armR: STAND.armR, legL: STAND.legL, legR: STAND.legR },
  ]),
  flight: new Clip([
    { at: 0 },
    // braces against it, then the chest goes first
    { at: 0.16, hips: [0, 0.84, -0.1], turn: [0.05, 0, 0], chest: [0.2, 0.1, 0], head: [0.1, 0, 0], armL: { to: [-0.3, 1.1, 0.25], curl: 0 }, armR: { to: [0.32, 1.02, 0.2], curl: 0 } },
    { at: 0.42, hips: [0, 0.85, 0.22], turn: [0.42, 0.05, 0], chest: [-0.6, 0.1, 0.05], head: [-0.6, 0.1, 0], armL: { to: [-0.56, 1.2, -0.24], pole: [-0.5, -0.3, -1] }, armR: { to: [0.52, 1.02, -0.26], pole: [0.5, -0.2, -1] },
      legL: { to: [-0.13, 0.15, -0.34], dir: [-0.1, -0.7, 0.7], flat: 0.3 }, legR: { to: [0.12, 0.12, -0.18], dir: [0.1, -0.5, 0.8], flat: 0.3 } },
    { at: 0.8, hips: [0.02, 1, 0.12], turn: [0.75, 0.15, -0.12], chest: [-0.62, 0.12, 0.1], head: [-0.75, 0.2, 0.1], armL: { to: [-0.58, 1.3, -0.3], pole: [-0.2, 0.6, -1], curl: 0.1 }, armR: { to: [0.42, 0.78, -0.42], pole: [0.8, 0.5, -0.6] },
      legL: { to: [-0.12, 0.5, -0.52], pole: [-0.1, -1, 0.5], dir: [-0.1, -0.75, -0.5], flat: 0 }, legR: { to: [0.16, 0.3, -0.42], pole: [0.2, -0.8, 0.7], dir: [0.1, -0.9, -0.1], flat: 0 } },
    { at: 1.4, hips: [0.03, 1.02, 0.05], turn: [1.02, 0.52, -0.32], chest: [-0.55, 0.3, 0.12], head: [-0.35, 0.75, 0.05], armL: { to: [-0.55, 1.42, -0.1], pole: [-0.4, 0.8, -0.6] }, armR: { to: [0.42, 0.62, -0.02], pole: [0.8, 0.3, -0.6] },
      legL: { to: [-0.05, 0.92, -0.72], pole: [-0.4, -1, 0.1] }, legR: { to: [0.3, 0.62, -0.42], pole: [0.5, -1, 0.5] } },
    { at: 2, hips: [0, 1, 0.02], turn: [1.12, 0.05, 0.12], chest: [-0.45, -0.1, -0.1], head: [-0.7, 0.1, 0], armL: { to: [-0.62, 1.1, 0.22], pole: [-0.5, 0.9, -0.3] }, armR: { to: [0.62, 1.0, 0.05], pole: [0.3, 1, -0.3] },
      legL: { to: [-0.2, 0.62, -0.45], pole: [-0.4, -1, 0.5] }, legR: { to: [0.13, 0.86, -0.75], pole: [0.2, -1, 0.1] } },
    { at: 2.7, hips: [0, 1, 0.02], turn: [1.2, -0.5, 0.24], chest: [-0.4, -0.25, -0.1], head: [-0.75, -0.2, 0], armL: { to: [-0.3, 1.18, 0.88], pole: [-0.8, 0.2, 0], curl: 0.05 }, armR: { to: [0.62, 1.12, 0.05], pole: [0.2, 1, -0.4] },
      legL: { to: [-0.08, 0.92, -0.78], pole: [0, -1, 0.1] }, legR: { to: [0.24, 0.7, -0.5], pole: [0.4, -1, 0.4] } },
    { at: 3.3, turn: [1.28, 0.05, -0.05], chest: [-0.3, 0.05, 0], head: [-0.75, 0, 0], armL: { to: [-0.2, 1.24, 1.02], pole: [-0.9, -0.2, 0] }, armR: { to: [0.36, 1.12, 0.78], pole: [1, 0.2, 0] },
      legL: { to: [-0.12, 0.8, -0.76], pole: [-0.1, -1, 0.1] }, legR: { to: [0.1, 0.86, -0.8], pole: [0.1, -1, 0.1] } },
    { at: 4, turn: [1.36, 0.1, 0], chest: [-0.24, 0, 0], head: [-0.62, 0, 0], armL: { to: [-0.13, 1.26, 1.1] }, armR: { to: [0.3, 1.06, 0.96], pole: [1, 0.2, 0] }, legL: { to: [-0.08, 0.84, -0.83] }, legR: { to: [0.08, 0.88, -0.83] } },
  ]),
  // written for a leap to +x; a leap to -x is its mirror image
  sidejump: new Clip([
    { at: 0, hips: [0, 0.86, 0], armL: { to: [-0.3, 1.02, 0.2], curl: 0.6 }, armR: { to: [0.3, 1.02, 0.2], curl: 0.6 }, chest: [0.12, 0, 0], legL: { to: [-0.17, ANKLE, 0] }, legR: { to: [0.17, ANKLE, 0] } },
    { at: 0.15, hips: [-0.03, 0.62, -0.05], turn: [0.3, 0.15, -0.16], chest: [0.3, 0.2, -0.05], head: [-0.42, -0.25, 0.1], armL: { to: [-0.48, 0.72, 0.02], pole: [-0.6, 0.3, -1] }, armR: { to: [0.08, 0.72, 0.32], pole: [1, 0.1, -0.4] }, legR: { to: [0.2, ANKLE, 0.02] } },
    { at: 0.29, hips: [0.12, 0.83, 0], turn: [0.1, 0, -0.72], chest: [0, -0.15, -0.12], head: [-0.1, -0.3, 0.35], armL: { to: [-0.12, 1.42, 0.38], pole: [-1, 0.3, -0.4], curl: 0.1 }, armR: { to: [0.86, 1.22, 0.25], pole: [0.3, -0.6, -0.7], curl: 0.1 },
      legL: { to: [-0.52, 0.1, -0.02], pole: [-0.2, 0.2, 1], dir: [-0.2, -0.75, 0.7], flat: 0.2 }, legR: { to: [0.56, 0.42, 0.18], pole: [0.5, 0.7, 0.7], dir: [0.35, -0.2, 1], flat: 0.4 } },
    { at: 0.45, hips: [0.02, 0.82, 0], turn: [0.05, -0.1, -1.05], chest: [-0.08, -0.25, -0.05], head: [0, -0.4, 0.45], armL: { to: [-0.05, 1.55, 0.3] }, armR: { to: [0.86, 0.82, 0.32], pole: [0.2, 0.5, -0.9] },
      legL: { to: [-0.66, 0.62, -0.22], pole: [-0.2, -0.1, 1], dir: [-0.6, -0.5, 0.5], flat: 0 }, legR: { to: [0.5, 0.3, 0.12], pole: [0.4, 0.8, 0.6], dir: [0.4, 0, 1], flat: 0.8 } },
    { at: 0.6, hips: [-0.02, 0.58, -0.04], turn: [0.2, -0.2, -0.62], chest: [0.14, -0.2, 0], head: [-0.1, -0.4, 0.3], armL: { to: [-0.58, 1.1, 0.12], pole: [-0.4, 0.6, -0.8] }, armR: { to: [0.56, 0.24, 0.38], pole: [0.6, 0.4, -0.7], dir: [0.6, 0, 0.8], flat: 0.7, curl: 0 },
      legL: { to: [-0.74, 0.2, -0.16], dir: [-0.5, -0.4, 0.8], flat: 0.4 }, legR: { to: [0.3, ANKLE, 0.08], pole: [0.55, 0.3, 0.9], dir: [0.45, 0, 1], flat: 1 } },
    { at: 0.73, hips: [0.02, 0.33, -0.14], turn: [0.56, -0.2, -0.36], chest: [0.5, -0.15, -0.16], head: [-0.8, -0.35, 0.3], armL: { to: [-0.62, 0.78, -0.12], pole: [-0.3, 0.7, -0.7] }, armR: { to: [0.45, 0.04, 0.38], pole: [0.9, 0.3, -0.5], flat: 1 },
      legL: { to: [-0.74, ANKLE + 0.004, -0.1], pole: [-0.1, 0.5, 1], dir: [-0.35, 0, 1], flat: 1 } },
    { at: 0.88, hips: [-0.03, 0.37, -0.12], turn: [0.54, -0.28, -0.3], chest: [0.46, -0.24, -0.14], head: [-0.74, -0.6, 0.24], armL: { to: [-0.52, 0.64, 0.06] } },
    { at: 1, hips: [-0.03, 0.39, -0.12], turn: [0.52, -0.3, -0.28], chest: [0.44, -0.26, -0.13], head: [-0.7, -0.75, 0.2], armL: { to: [-0.5, 0.62, 0.08] } },
  ]),
  // both hands to the sides of the folded clothes on the table, a grip on them, and up against the chest
  gather: new Clip([
    { at: 0 },
    { at: 0.2, hips: [0, 0.918, -0.02], turn: [0.05, 0, 0], chest: [0.18, 0, 0], head: [0.24, 0, 0], armL: { to: [-0.31, 1.02, 0.3], pole: [-0.9, -0.5, -0.6], curl: 0.05 }, armR: { to: [0.31, 1.02, 0.3], pole: [0.9, -0.5, -0.6], curl: 0.05 } },
    { at: 0.38, hips: [0, 0.905, -0.05], turn: [0.14, 0, 0], chest: [0.4, 0, 0], head: [0.1, 0, 0], armL: { to: [-0.25, 0.89, 0.43] }, armR: { to: [0.25, 0.89, 0.43] } },
    { at: 0.46, armL: { to: [-0.222, 0.885, 0.44], curl: 0.2 }, armR: { to: [0.222, 0.885, 0.44], curl: 0.2 } },
    { at: 0.64, hips: [0, 0.918, -0.02], turn: [0.06, 0, 0], chest: [0.2, 0, 0], head: [0.2, 0, 0], armL: { to: [-0.22, 1.0, 0.38] }, armR: { to: [0.22, 1.0, 0.38] } },
    { at: 0.86, ...CARRYING, chest: [-0.03, 0, 0] },
    { at: 1, ...CARRYING },
  ]),
  // the same hold, for a hero whose legs go on walking
  carry: new Clip([{ at: 0, ...CARRYING }, { at: 1, ...CARRYING }]),
  take: new Clip([
    { at: 0 },
    { at: 0.1, chest: [0.12, -0.1, 0], head: [0.2, 0.05, 0], armR: { to: [0.26, 1.1, 0.28], pole: [0.6, -0.5, -0.7], dir: [-1, 0, 0.1], grip: 0.6, curl: 0.05 } },
    { at: 0.19, hips: [0, 0.91, 0.03], chest: [0.24, -0.34, 0], head: [0.16, 0.3, 0], armL: { to: [-0.25, 0.92, -0.02] }, armR: { to: [0.06, 1.083, 0.565], pole: [0.8, -0.6, -0.3], dir: [-1, 0.02, 0.05], grip: 1, curl: 0.05 } },
    { at: 0.24, armR: { to: [0.06, 1.082, 0.566], curl: 1 } },
    { at: 0.3, hips: [0, 0.915, 0.01], chest: [0.12, -0.2, 0], head: [0.16, 0.2, 0], armL: { to: [-0.3, 0.98, 0.2], pole: [-0.8, -0.5, -0.5], flat: -0.5, curl: 0.05 }, armR: { to: [0.12, 1.17, 0.46], dir: [-0.98, 0.16, 0.05] } },
    // it lies across the left palm, and is looked at from the hilt to the point
    { at: 0.42, hips: STAND.hips, chest: [0.03, -0.04, 0], head: [0.34, -0.1, 0], armL: { to: [-0.19, 1.075, 0.3], dir: [0.12, 0, 1], flat: -1, curl: 0.12 }, armR: { to: [0.19, 1.115, 0.38], pole: [0.8, -0.6, -0.3], dir: [-1, 0.05, 0.02] } },
    { at: 0.58, chest: [0.03, 0.03, 0], head: [0.36, 0.22, 0], armL: { to: [-0.17, 1.1, 0.31] }, armR: { to: [0.2, 1.14, 0.39] } },
    { at: 0.76, chest: [0.0, -0.04, 0], head: [0.26, -0.05, 0], armL: { to: [-0.2, 1.08, 0.3] }, armR: { to: [0.19, 1.13, 0.38], dir: [-1, 0.12, 0.04] } },
    { at: 0.88, chest: [-0.02, -0.08, 0], head: [0, 0.04, 0.02], armL: { to: [-0.25, 0.98, 0.18], flat: 0 }, armR: { to: [0.09, 1.17, 0.4], pole: UPRIGHT.pole, dir: [-0.6, 0.8, 0.1] } },
    { at: 1, chest: [-0.02, -0.08, 0], head: [-0.05, 0.06, 0.04], armL: STAND.armL, armR: UPRIGHT },
  ]),
  sheathe: new Clip([
    { at: 0, chest: [-0.02, -0.08, 0], head: [-0.05, 0.06, 0.04], armR: UPRIGHT },
    { at: 0.14, chest: [0, -0.02, 0], head: [0, 0.04, 0], armR: { to: [0.2, 1.42, 0.42], pole: [0.9, -0.35, 0], dir: [0.1, 1, 0.1] } },
    { at: 0.3, chest: [0.06, 0.16, 0.04], head: [0.1, 0.35, -0.08], armR: { to: [0.38, 1.8, 0.2], pole: [0.7, 0.6, 0.6], dir: [-0.4, -0.15, -0.9] } },
    { at: 0.6, chest: [0.1, 0.12, 0.08], head: [0.12, 0.4, -0.12] },
    { at: 0.79, chest: [0.12, 0.04, 0], head: [0.1, 0.3, -0.05], armR: { to: [0.26, 1.62, -0.1], pole: [0.5, 1, 0.5], curl: 1 } },
    { at: 0.85, chest: [0.06, 0.02, 0], head: [0.02, 0.1, 0], armR: { to: [0.32, 1.64, 0.02], pole: [1, 0.25, 0.2], curl: 0.2, grip: 0.5 } },
    { at: 0.92, armR: { to: [0.37, 1.28, 0.17], pole: [1, -0.4, -0.4], grip: 0 } },
    { at: 1, chest: STAND.chest, head: STAND.head, armR: STAND.armR },
  ]),
};

/** The parts of an Avatar a pose moves. The bones' own values are kept, and given back before the Avatar poses itself again. */
export interface Rig { bones: Bone[]; pivot: Object3D; fists: Mesh[]; shadows: Object3D[]; blade: Object3D | null; scabbard: Object3D | null; kept: Quaternion[]; at: Vector3; posed: boolean }
export function rigOf(bones: Bone[]): Rig {
  const pivot = bones[0]!.parent!, scabbard = bones[1]!.children.find((o) => !bones.includes(o as Bone) && o.type === "Bone" && o.children.some((c) => c.type === "Group")) ?? null;
  return {
    bones, pivot, scabbard, blade: scabbard?.children.find((o) => o.type === "Group") ?? null, fists: [5, 8].flatMap((i) => bones[i]!.children.filter((o): o is Mesh => !!(o as Mesh).morphTargetInfluences?.length).slice(0, 1)),
    shadows: pivot.parent?.children.filter((o) => o.type === "Mesh") ?? [],
    kept: [pivot, ...bones].map(() => new Quaternion()), at: new Vector3(), posed: false,
  };
}
export function keep(rig: Rig) {
  rig.kept[0]!.copy(rig.pivot.quaternion); rig.at.copy(rig.pivot.position);
  for (let i = 0; i < rig.bones.length; i++) rig.kept[i + 1]!.copy(rig.bones[i]!.quaternion);
  rig.posed = true;
}
export function giveBack(rig: Rig) {
  if (!rig.posed) return;
  rig.pivot.quaternion.copy(rig.kept[0]!); rig.pivot.position.copy(rig.at);
  for (let i = 0; i < rig.bones.length; i++) rig.bones[i]!.quaternion.copy(rig.kept[i + 1]!);
  rig.posed = false;
}

const now = new Float64Array(WIDTH), HELD_AT = new Vector3(...SWORD_GRIP.at), UNHELD = SWORD_GRIP.rotation.clone().invert(), UP = new Vector3(0, 1, 0);
/** the scabbard's mouth and the blade's point, measured along the blade from the middle of its grip */
const MOUTH = 0.069, POINT = 0.675;
const e = new Euler(), m = new Matrix4(), x = new Vector3(), y = new Vector3(), z = new Vector3(), dir = new Vector3(), bend = new Vector3(), upper = new Vector3(), lower = new Vector3(), aim = new Vector3(), from = new Vector3(), to = new Vector3(), way = new Vector3(), hilt = new Vector3(), mouth = new Vector3(), home = new Vector3();
const hipsAt = new Vector3(), chestAt = new Vector3(), knees = [new Vector3(), new Vector3()] as const;
const hipsQ = new Quaternion(), chestQ = new Quaternion(), upperQ = new Quaternion(), lowerQ = new Quaternion(), endQ = new Quaternion(), otherQ = new Quaternion(), local = new Quaternion(), sheathQ = new Quaternion(), none = new Quaternion();
const smooth = (a: number, b: number, t: number) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

function mirror(v: Float64Array) {
  for (const i of [0, 4, 5, 7, 8, 10, 11]) v[i] = -v[i]!;
  for (let limb = 0; limb < 4; limb++) for (let c = 0; c < 9; c += 3) v[12 + limb * LIMB + c]! *= -1;
  for (let c = 0; c < LIMB; c++) for (const first of [12, 12 + 2 * LIMB]) { const kept = v[first + c]!; v[first + c] = v[first + LIMB + c]!; v[first + LIMB + c] = kept; }
}
/** Two-bone IK in root space: fills upperQ, lowerQ, `upper`/`lower` (directions) and leaves the middle joint in `bend`. */
function twoBone(start: Vector3, end: Vector3, pole: Vector3, a: number, b: number, forward: number) {
  dir.copy(end).sub(start);
  const reach = Math.max(Math.abs(a - b) + 0.02, Math.min(a + b - 0.003, dir.length()));
  dir.normalize();
  const along = (a * a - b * b + reach * reach) / (2 * reach);
  bend.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (bend.lengthSq() < 1e-6) bend.set(0, dir.z, -dir.y);
  bend.normalize();
  // the hinge every knee and elbow turns about
  z.copy(bend).multiplyScalar(forward);
  x.crossVectors(y.copy(dir).negate(), z).normalize();
  bend.multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along))).addScaledVector(dir, along);
  upper.copy(bend).normalize();
  lower.copy(dir).multiplyScalar(reach).sub(bend).normalize();
  bend.add(start);
  upperQ.setFromRotationMatrix(m.makeBasis(x, y.copy(upper).negate(), z.crossVectors(x, y)));
  lowerQ.setFromRotationMatrix(m.makeBasis(x, y.copy(lower).negate(), z.crossVectors(x, y)));
}
/** The same bend for any limb of joints that hang along -y; `end` turns the hand or foot in root space, or leaves it straight. */
export function bendLimb(limb: { upper: Object3D; lower: Object3D; end: Object3D }, parent: Quaternion, start: Vector3, target: Vector3, pole: Vector3, forward: number, turn?: Quaternion) {
  twoBone(start, target, pole, limb.lower.position.length(), limb.end.position.length(), forward);
  limb.upper.quaternion.copy(parent).invert().multiply(upperQ);
  limb.lower.quaternion.copy(upperQ).invert().multiply(lowerQ);
  if (turn) limb.end.quaternion.copy(lowerQ).invert().multiply(turn);
}
/** a fist round a hilt whose blade points along `way`, with the wrist as straight as that allows */
function gripTurn(out: Quaternion) {
  x.copy(lower).addScaledVector(way, -lower.dot(way));
  if (x.lengthSq() < 1e-5) x.set(way.y, -way.x, 0);
  return out.setFromRotationMatrix(m.makeBasis(x.normalize(), way, z.crossVectors(x, way))).multiply(UNHELD);
}
const turnTo = (bone: Object3D, parent: Quaternion, q: Quaternion, w: number) => { bone.quaternion.slerp(local.copy(parent).invert().multiply(q), w); };

/** Writes pose `name` at `t` over what the Avatar did, `w` of the way (0..1). */
export function applyPose(rig: Rig, name: PoseName, t: number, side: number, w: number, armed = false) {
  CLIPS[name].sample(t, now);
  if (name === "flight") {
    // loose legs kick and arms stream while nothing holds them
    const loose = smooth(0.5, 1, t) * (1 - 0.7 * smooth(2.9, 3.8, t));
    for (let limb = 0; limb < 4; limb++) {
      const o = 12 + limb * LIMB, s = t * (limb < 2 ? 5.1 : 6.3) + limb * 2.4;
      now[o]! += Math.sin(s * 0.7) * 0.03 * loose; now[o + 1]! += Math.sin(s) * (limb < 2 ? 0.05 : 0.09) * loose; now[o + 2]! += Math.cos(s) * 0.03 * loose;
    }
    now[4]! += Math.sin(t * 2.3) * 0.08 * loose; now[6]! += Math.sin(t * 5.1 - 0.8) * 0.05 * loose;
  }
  if (name === "sidejump" && side < 0) mirror(now);
  const { bones, pivot } = rig, walking = name === "carry";
  if (walking) {
    // the stride keeps the hips and legs; the hands go up and down with them
    hipsAt.copy(pivot.position); hipsQ.copy(pivot.quaternion).multiply(bones[0]!.quaternion);
    for (const o of [13, 13 + LIMB]) now[o]! += hipsAt.y - STAND.hips[1];
  } else {
    hipsAt.fromArray(now, 0);
    hipsQ.setFromEuler(e.set(now[3]!, now[4]!, now[5]!));
  }
  chestQ.setFromEuler(e.set(now[6]!, now[7]!, now[8]!));
  bones[1]!.quaternion.slerp(chestQ, w);
  chestQ.premultiply(hipsQ);
  bones[2]!.quaternion.slerp(local.setFromEuler(e.set(now[9]!, now[10]!, now[11]!)), w);
  chestAt.copy(bones[1]!.position).applyQuaternion(hipsQ).add(hipsAt);
  if (!walking) {
    pivot.position.lerp(hipsAt, w);
    pivot.quaternion.slerp(hipsQ, w);
    bones[0]!.quaternion.slerp(none, w);
  }

  // legs first: a hand may rest on a knee
  for (let limb = walking ? 1 : 3; limb >= 0; limb--) {
    const arm = limb < 2, i = limb % 2, o = 12 + limb * LIMB, first = 3 + limb * 3, base = arm ? chestQ : hipsQ, flat = now[o + 9]!;
    const [a, b, c] = [bones[first]!, bones[first + 1]!, bones[first + 2]!];
    from.copy(a.position).applyQuaternion(base).add(arm ? chestAt : hipsAt);
    to.fromArray(now, o);
    hilt.fromArray(now, o + 3);
    way.fromArray(now, o + 6).normalize();
    let grip = now[o + 10]!, home01 = 0;
    if (arm && now[o + 11]! > 0) to.lerp(aim.copy(knees[i]!).addScaledVector(UP, 0.085), now[o + 11]!);
    if (name === "sheathe" && limb === 1 && rig.scabbard) {
      // the point finds the scabbard's mouth behind the shoulder, then the blade follows it down and lines up
      home01 = smooth(0.24, 0.36, t) * (1 - smooth(0.8, 0.88, t));
      if (home01 > 0) {
        const slid = smooth(0.36, 0.8, t) * (POINT - MOUTH);
        home.set(0, 1, 0).applyQuaternion(rig.scabbard.quaternion).applyQuaternion(chestQ);
        mouth.copy(rig.scabbard.position).applyQuaternion(chestQ).add(chestAt).addScaledVector(home, MOUTH);
        way.lerp(dir.set(-0.4, -0.5, -0.77).applyQuaternion(chestQ).lerp(home, 0.75 + 0.25 * smooth(0, 0.08, slid)), home01).normalize();
        to.lerp(mouth.addScaledVector(way, slid - (POINT - MOUTH)), home01);
        grip = Math.max(grip, home01);
      }
    }
    const lengthA = b.position.length(), lengthB = c.position.length();
    aim.copy(to);
    twoBone(from, aim, hilt, lengthA, lengthB, arm ? -1 : 1);
    if (grip > 0) for (let again = 0; again < 2; again++) {
      // the hand sits beside the hilt, so where the wrist goes depends on how the hand turns
      gripTurn(endQ);
      mouth.copy(HELD_AT).applyQuaternion(endQ).multiplyScalar(-grip).add(to);
      twoBone(from, mouth, hilt, lengthA, lengthB, -1);
    }
    if (!arm) knees[i]!.copy(bend);
    turnTo(a, base, upperQ, w);
    turnTo(b, upperQ, lowerQ, w);
    endQ.copy(lowerQ);
    if (arm) {
      if (flat) {
        // palm down (or up), fingers along `way`
        x.set(0, (i ? 1 : -1) * Math.sign(flat), 0); y.copy(way).setY(0).normalize().negate();
        endQ.slerp(otherQ.setFromRotationMatrix(m.makeBasis(x, y, z.crossVectors(x, y))), Math.abs(flat));
      }
      if (grip > 0) endQ.slerp(gripTurn(otherQ), grip);
      const fist = rig.fists[i]?.morphTargetInfluences;
      if (fist) fist[0]! += (now[o + 12]! - fist[0]!) * w;
    } else {
      // toes along `way`; the sole faces down, or follows the shin
      y.copy(lower).negate().lerp(UP, flat); y.addScaledVector(way, -y.dot(way)).normalize();
      endQ.setFromRotationMatrix(m.makeBasis(x.crossVectors(y, way), y, way));
    }
    turnTo(c, lowerQ, endQ, w);
    if (limb === 1 && armed && rig.blade) {
      // held up, the blade shows him its flat
      const flatOn = name === "take" ? smooth(0.27, 0.42, t) : name === "sheathe" ? 1 - smooth(0.08, 0.26, t) : 0;
      rig.blade.quaternion.multiply(local.setFromAxisAngle(UP, flatOn * 1.1));
    }
    if (home01 > 0 && armed && rig.scabbard && rig.blade) {
      // the blade turns in the fist until its flat lies in the scabbard
      sheathQ.copy(chestQ).multiply(rig.scabbard.quaternion);
      home.set(0, 1, 0).applyQuaternion(sheathQ);
      sheathQ.premultiply(otherQ.setFromUnitVectors(home, way));
      local.copy(endQ).multiply(SWORD_GRIP.rotation).slerp(sheathQ, home01);
      rig.blade.quaternion.copy(endQ.invert().multiply(local));
    }
  }
}
/** Puts the hero's own sword in the right hand, on the back, or nowhere. */
export function wearSword(rig: Rig, where: "none" | "hand" | "back") {
  const { blade, scabbard } = rig, hand = rig.bones[8]!;
  if (!blade || !scabbard) return;
  blade.visible = where !== "none";
  if (where === "hand") {
    if (blade.parent !== hand) hand.add(blade);
    blade.position.copy(HELD_AT); blade.quaternion.copy(SWORD_GRIP.rotation);
    hand.quaternion.identity();
    const fist = rig.fists[1]?.morphTargetInfluences;
    if (fist) fist[0] = 1;
  } else if (blade.parent !== scabbard) { scabbard.add(blade); blade.position.set(0, 0, 0); blade.quaternion.identity(); }
}
