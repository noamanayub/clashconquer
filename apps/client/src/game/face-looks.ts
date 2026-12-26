// Who has which face: a seed always gives the same person on every client. The shape of the head is a smooth
// warp over positions in head-bone space (metres, origin at the top of the neck, +z forward), so it works on
// any head whose features sit near the landmarks named here.
import { HAIR_COLORS, SKIN_COLORS, type Appearance } from "@clash/shared";
import type { V3 } from "./avatar-geo";
import { bump, clamp, mix, ramp } from "./avatar-geo";

/** each trait runs from -1 to 1, the ends being the edge of what is common among people */
const TRAITS = ["skullW", "skullL", "faceLen", "slope", "brow", "eyeX", "eyeZ", "eyeSize", "noseL", "noseW", "bridge", "tip", "cheekbone", "cheek", "jaw", "chin", "chinW", "lips", "mouthW", "ears"] as const;
export type FaceShape = Record<(typeof TRAITS)[number], number> & { female: boolean; age: number };
export type HairStyle = "swept" | "side" | "crop" | "curly" | "neck" | "tied" | "balding" | "bald" | "long" | "bun" | "braid" | "bob";
export type BeardStyle = "none" | "stubble" | "moustache" | "short" | "full";
export interface FaceLook {
  /** index into FACE_SHAPES */
  shape: number;
  female: boolean;
  age: number;
  skinHex: string;
  hairHex: string;
  browHex: string;
  iris: string;
  hair: HairStyle;
  beard: BeardStyle;
  /** eyebrow thickness, arch and tilt */
  brow: V3;
  /** how open the eyes are, and how far the outer corner lifts */
  eye: [number, number];
  flush: number;
  lips: number;
  freckles: number;
  /** 0 none, 1 through the brow, 2 on the cheek, 3 across the lips */
  scar: number;
  seed: number;
  /** one string per distinct look, for caches */
  key: string;
  /** width, height and depth of the whole person against the hero */
  build: V3;
}

export function seedOf(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AGES = { male: [31, 58, 24, 45, 66, 37, 27, 52, 41, 62, 34, 48, 22, 55], female: [28, 47, 22, 61, 35, 25, 53, 31, 41, 67] };
/** picks faces as unlike each other as possible out of many random ones */
function pool(female: boolean, ages: number[]) {
  const r = random(female ? 77 : 12), picked: FaceShape[] = [],
    draw = () => Object.fromEntries(TRAITS.map((k) => [k, r() + r() - 1])) as unknown as FaceShape,
    apart = (a: FaceShape, b: FaceShape) => TRAITS.reduce((sum, k) => sum + (a[k] - b[k]) ** 2, 0);
  for (const age of ages) {
    let best = draw(), far = -1;
    for (let i = 0; i < 60 && picked.length; i++) {
      const next = draw(), d = Math.min(...picked.map((p) => apart(p, next)));
      if (d > far) [best, far] = [next, d];
    }
    picked.push({ ...best, female, age });
  }
  return picked;
}
/** what every head geometry is built from: few enough that a crowd shares them */
export const FACE_SHAPES: FaceShape[] = [...pool(false, AGES.male), ...pool(true, AGES.female)];
const MEN = AGES.male.length, WOMEN = AGES.female.length;

const NEUTRAL = { ...Object.fromEntries(TRAITS.map((k) => [k, 0])), female: false, age: 30 } as FaceShape;
/** where the right eye sits before the warp */
export const EYE_AT: V3 = [0.0315, 0.121, 0.0722];

/** how one eye moves with the face: its centre and its size. The lids and lashes must move with it. */
export function eyePlace(s: FaceShape): { at: V3; scale: number } {
  const f = s.female ? 1 : 0;
  return { at: [EYE_AT[0] + s.eyeX * 0.0018 - f * 0.0006, EYE_AT[1] + f * 0.0006, EYE_AT[2] + s.eyeZ * 0.0022 + f * 0.001], scale: 1 + s.eyeSize * 0.05 + f * 0.075 };
}

/** moves one point of a head from the plain face to face `s`; writes the result into `out` */
export function warpHead(px: number, py: number, pz: number, s: FaceShape, out: V3): V3 {
  const side = px < 0 ? -1 : 1, ax = Math.abs(px), f = s.female ? 1 : 0, old = clamp((s.age - 35) / 35),
    front = ramp(0, 0.05, pz), low = ramp(0.1, 0.03, py), inside = ramp(-0.03, 0.0, py);
  let x = ax, y = py, z = pz;
  // skull
  x *= 1 + (s.skullW * 0.045 - f * 0.012) * ramp(0.06, 0.14, py);
  z += (pz + 0.008) * (s.skullL * 0.045 - f * 0.025) * ramp(0.09, 0.15, py);
  y += (s.skullW * -0.003 - f * 0.002) * ramp(0.16, 0.238, py);
  z += (-0.005 * (s.slope + 0.35 - f * 1.1)) * ramp(0.145, 0.2, py) * front;
  // jaw, chin and the length of the lower face
  y -= (s.faceLen * 0.0055 - f * 0.0085) * low * inside;
  x *= 1 + (s.jaw * 0.085 - f * 0.05 + old * 0.03) * ramp(0.095, 0.045, py) * inside;
  const chin = bump(py - 0.014, 0.017) * bump(ax, 0.034) * front;
  z += (s.chin * 0.0055 - f * 0.002) * chin;
  x *= 1 + (s.chinW * 0.14 - f * 0.1) * bump(py - 0.014, 0.02) * front;
  // the angle of the jaw flares on heavy faces
  x += (0.003 * s.jaw - f * 0.0015) * bump(py - 0.05, 0.016) * bump(pz - 0.02, 0.03);
  // everything further on is on the front of the face
  if (front > 0) {
    // cheeks: bone high at the side, flesh lower and further in; with age the flesh slides to the jaw
    const bone = bump(py - 0.1, 0.017) * front, flesh = bump(py - 0.066, 0.023) * front;
    x += (s.cheekbone * 0.0032 + f * 0.0008) * bone * bump(ax - 0.066, 0.02);
    z += (s.cheekbone * 0.003 + f * 0.0012) * bone * bump(ax - 0.048, 0.018);
    x += (s.cheek * 0.0048 + f * 0.0032 - old * 0.002) * flesh * bump(ax - 0.06, 0.024);
    z += (s.cheek * 0.0042 + f * 0.0046 - old * 0.003) * flesh * bump(ax - 0.04, 0.018);
    x += old * 0.0036 * bump(py - 0.03, 0.014) * bump(ax - 0.045, 0.022) * front;
    x -= old * 0.003 * bump(py - 0.15, 0.022) * bump(ax - 0.068, 0.02) * front;
    // brow ridge
    z += (s.brow * 0.0028 - f * 0.0036) * bump(py - 0.1365, 0.0095) * bump(ax - 0.026, 0.028) * front;
    // nose
    const nose = bump(ax, 0.017) * front, wings = bump(py - 0.0765, 0.012) * bump(ax, 0.024) * ramp(0.075, 0.09, pz);
    x *= 1 + (s.noseW * 0.17 - f * 0.17 + old * 0.05) * wings;
    x *= 1 + (s.noseW * 0.1 - f * 0.12) * bump(py - 0.1, 0.018) * bump(ax, 0.014) * front;
    z += (s.bridge * 0.0036 - f * 0.0024) * bump(py - 0.102, 0.014) * nose;
    z += (s.noseL * 0.0042 - f * 0.0044 + old * 0.0015) * bump(py - 0.0805, 0.013) * nose;
    y += (s.tip * 0.0028 + f * 0.003 - old * 0.0016) * bump(py - 0.079, 0.011) * nose;
    // mouth
    const mouth = bump(py - 0.0465, 0.011) * front;
    x *= 1 + (s.mouthW * 0.1 - f * 0.04) * mouth * bump(ax, 0.036);
    y += (py - 0.0466) * (s.lips * 0.26 + f * 0.24 - old * 0.18) * mouth * bump(ax, 0.026);
    z += (s.lips * 0.0021 + f * 0.0015 - old * 0.0012) * mouth * bump(ax, 0.022);
    y -= old * 0.0018 * bump(py - 0.046, 0.008) * bump(ax - 0.027, 0.01) * front;
    y += f * 0.0011 * clamp(1 - old * 2) * bump(py - 0.046, 0.007) * bump(ax - 0.026, 0.009) * front;
  }
  // around the eye everything moves as one, or the lids would leave the eyeball
  const eye = eyePlace(s), dx = ax - EYE_AT[0], dy = py - EYE_AT[1], w = ramp(0.03, 0.0165, Math.hypot(dx, dy * 1.15)) * ramp(0.03, 0.05, pz);
  if (w > 0) {
    x = mix(x, eye.at[0] + dx * eye.scale, w);
    y = mix(y, eye.at[1] + dy * eye.scale, w);
    z = mix(z, eye.at[2] + (pz - EYE_AT[2]) * eye.scale, w);
  }
  out[0] = x * side;
  out[1] = y;
  out[2] = z;
  return out;
}

const EAR: V3 = [0.076, 0.1165, 0.003], _ear: V3 = [0, 0, 0];
/** ears keep their form: they ride on the side of the head and only change in size and stance */
export function warpEar(px: number, py: number, pz: number, s: FaceShape, out: V3): V3 {
  const side = px < 0 ? -1 : 1, c = warpHead(EAR[0], EAR[1], EAR[2], s, _ear), old = clamp((s.age - 35) / 35),
    k = 0.92 + s.ears * 0.1 + old * 0.07 - (s.female ? 0.07 : 0), dx = Math.abs(px) - EAR[0];
  out[0] = side * (c[0] + dx * (0.8 + 0.3 * clamp(s.ears + 0.4)));
  out[1] = c[1] + (py - EAR[1]) * k;
  out[2] = c[2] + (pz - EAR[2]) * k;
  return out;
}

/** how thick the neck is against the hero's */
export const neckWidth = (s: FaceShape) => (s.female ? 0.73 : 0.9) + s.jaw * 0.045 + s.cheek * 0.02;
export const shapeOf = (look?: FaceLook) => (look && FACE_SHAPES[look.shape]) ?? NEUTRAL;

/** townswomen by first name, since the roster does not say */
const WOMEN_NAMES = new Set("ada adela aelindra amira astrid clara edith elara elena elowen elsa elsin faye fiona freya gwen ingrid iona iris lena lirael lyra lyriel mabel maeve mara merrin mira nadia nell nora nyra odette orla petra rhea rose sable sage selene sylvara sylvi tess vessa wenna wren".split(" "));
export const isWoman = (name: string) => WOMEN_NAMES.has(name.toLowerCase().replace(/^(watch captain|captain|elder|warden|guard|professor|sentinel|marshal) /, "").split(" ")[0]!);

const lerpHex = (a: string, b: string, t: number) => {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16);
  return "#" + [16, 8, 0].map((s) => Math.round(mix((p >> s) & 255, (q >> s) & 255, t)).toString(16).padStart(2, "0")).join("");
};
const FAIR_HAIR = ["#8f6d42", "#5a3b24", "#3a261a", "#6b3218", "#241a15", "#74532f"], DARK_HAIR = ["#1b1613", "#241a14", "#15120f"],
  FAIR_EYES = ["#5b7d93", "#6d7d55", "#6a4a2a", "#4f6a86", "#7a6236", "#4b321f"], DARK_EYES = ["#3d2615", "#4a2f1a", "#2f1d11"];

export interface LookOptions {
  female?: boolean;
  skinHex: string;
  /** fixed hair colour; otherwise it follows the skin, the seed and the age */
  hairHex?: string;
  /** scars and beards of people who fight */
  fighter?: boolean;
  elder?: boolean;
  /** heroes are in their prime */
  prime?: boolean;
  /** the nth person of this sex, so neighbours in a roster never share a face */
  nth?: number;
}
export function faceLook(id: string, o: LookOptions): FaceLook {
  const seed = seedOf(id), r = random(seed), female = !!o.female, count = female ? WOMEN : MEN, first = female ? MEN : 0;
  let shape = first + (o.nth ?? Math.floor(r() * count)) % count;
  // an elder, or a hero, takes the next face of the right age
  for (let i = 0; i < count && ((o.elder && FACE_SHAPES[shape]!.age < 50) || (o.prime && FACE_SHAPES[shape]!.age > 46)); i++) shape = first + ((shape - first + 1) % count);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)]!,
    age = FACE_SHAPES[shape]!.age, rgb = parseInt(o.skinHex.slice(1), 16), light = (0.3 * (rgb >> 16) + 0.59 * ((rgb >> 8) & 255) + 0.11 * (rgb & 255)) / 255,
    fair = light > 0.6, grey = clamp((age - 40 + r() * 12) / 28) * 0.9,
    natural = pick(fair ? FAIR_HAIR : DARK_HAIR), hairHex = o.hairHex ?? lerpHex(natural, "#b3aea6", grey),
    hair = pick<HairStyle>(female
      ? age > 55 ? ["bun", "bob", "tied", "bun"] : ["long", "bun", "braid", "tied", "bob", "long", "braid", "crop"]
      : age > 50 ? ["balding", "crop", "balding", "swept", "bald", "neck"] : ["swept", "side", "crop", "curly", "neck", "tied", "side", "crop"]),
    beard = female ? "none" : pick<BeardStyle>(age < 26 ? ["none", "stubble", "none"] : o.fighter ? ["stubble", "short", "full", "moustache", "short", "none"] : ["none", "stubble", "short", "full", "moustache", "short", "full"]),
    height = female ? 0.93 + r() * 0.07 : 0.965 + r() * 0.085, girth = (female ? 0.9 : 0.96) + r() * 0.1,
    look: Omit<FaceLook, "key"> = {
      shape, female, age, skinHex: o.skinHex, hairHex, browHex: lerpHex(lerpHex(natural, "#1a1310", 0.35), hairHex, grey * 0.6), iris: pick(fair ? FAIR_EYES : DARK_EYES), hair, beard,
      brow: [female ? 0.82 + r() * 0.36 : 0.8 + r() * 0.65, female ? 0.2 + r() * 0.45 : r() * 0.7, r() * 2 - 1],
      eye: [mix(0.68, 0.88, r()) + (female ? 0.04 : 0) - clamp((age - 45) / 40) * 0.12, r() * 1.6 - 0.6],
      flush: 0.35 + r() * 0.65, lips: female ? 0.7 + r() * 0.3 : 0.25 + r() * 0.4, freckles: fair && r() < 0.3 ? 0.5 + r() * 0.5 : 0, scar: o.fighter && r() < 0.5 ? 1 + Math.floor(r() * 3) : 0,
      seed, build: [girth, height, mix(1, girth, 0.7)],
    };
  return { ...look, key: `${seed.toString(36)}.${o.skinHex}.${hairHex}.${shape}` };
}

const HEROES = new Map<string, FaceLook>();
/** the faces a player may choose, all in their prime */
const CHOICES = [false, true].map((female) => FACE_SHAPES.filter((s) => s.female === female).flatMap(({ age }, i) => (age <= 46 ? [i] : [])));
const HAIRDOS: HairStyle[][] = [["side", "swept", "curly", "neck", "crop", "tied"], ["long", "bob", "braid", "curly", "tied", "crop"]];
/** the choice is the seed: everybody sees the same face */
export function playerLook({ skin, hair, body, face = 0 }: Pick<Appearance, "skin" | "hair"> & Partial<Appearance>) {
  const female = body === "woman", id = `${female}|${face}|${skin}|${hair}`;
  let look = HEROES.get(id);
  if (!look) HEROES.set(id, (look = { ...faceLook(`player|${female}|${face}`, { female, nth: CHOICES[+female]![face], skinHex: SKIN_COLORS[skin], hairHex: HAIR_COLORS[hair], prime: true }), hair: HAIRDOS[+female]![face]!, build: [1, 1, 1] }));
  return look;
}
