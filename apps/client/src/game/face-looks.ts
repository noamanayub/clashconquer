// Who has which face: a seed always gives the same person on every client. The traits named
// here are turned into the shape of a head by head-mesh.ts.
import { HAIR_COLORS, SKIN_COLORS, type Appearance } from "@clash/shared";
import { Color } from "three";
import type { V3 } from "./avatar-geo";
import { clamp, mix } from "./avatar-geo";
export { eyePlace, warpHead } from "./head-mesh";

/** each trait runs from -1 to 1, the ends being the edge of what is common among people */
const TRAITS = ["skullW", "skullL", "faceLen", "slope", "brow", "eyeX", "eyeZ", "eyeSize", "noseL", "noseW", "bridge", "tip", "cheekbone", "cheek", "jaw", "chin", "chinW", "lips", "mouthW", "ears"] as const;
export type FaceShape = Record<(typeof TRAITS)[number], number> & { female: boolean; age: number; /** -1 a thin person, 1 a fat one */ flesh?: number };
/** A swatch is picked on a white page; skin throws back hardly more than half the light, or it would glare in the sun like chalk. */
export function skinTone(hex: string) {
  const c = new Color(hex), luma = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, over = Math.max(0, luma - 0.48) * 0.8;
  if (over) { c.multiplyScalar(1 - over / luma); c.r *= 1 + 0.2 * over; c.g *= 1 - 0.3 * over; c.b *= 1 - over; }
  return `#${c.getHexString()}`;
}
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
  /** how much flesh the body puts on the face, -1 to 1 */
  flesh?: number;
  /** 0 to 1: a broader nose with a lower bridge and fuller lips, as among many dark-skinned people */
  wide?: number;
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
const FLESHED = new Map<string, FaceShape>();
/** one string per geometry of a head */
export const shapeKey = (look?: FaceLook) => (look ? `${look.shape}/${look.flesh ?? 0}/${look.wide ?? 0}` : "plain");
export function shapeOf(look?: FaceLook): FaceShape {
  const own = look && FACE_SHAPES[look.shape];
  if (!own) return NEUTRAL;
  const { flesh = 0, wide = 0 } = look;
  if (!flesh && !wide) return own;
  let s = FLESHED.get(shapeKey(look));
  // the cheeks follow the body, whatever the bones under them
  if (!s) FLESHED.set(shapeKey(look), (s = { ...own, flesh, cheek: flesh ? own.cheek * 0.5 + flesh * 0.8 : own.cheek, noseW: own.noseW + wide * 0.9, bridge: own.bridge - wide * 0.7, noseL: own.noseL - wide * 0.3, lips: own.lips + wide * 0.5 }));
  return s;
}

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
      shape, female, age, skinHex: skinTone(o.skinHex), hairHex, browHex: lerpHex(lerpHex(natural, "#1a1310", 0.35), hairHex, grey * 0.6), iris: pick(fair ? FAIR_EYES : DARK_EYES), hair, beard,
      brow: [female ? 0.82 + r() * 0.36 : 0.7 + r() * 0.55, female ? 0.2 + r() * 0.45 : r() * 0.7, r() * 2 - 1],
      eye: [mix(0.68, 0.88, r()) + (female ? 0.04 : 0) - clamp((age - 45) / 40) * 0.12, r() * 1.6 - 0.6],
      flush: 0.35 + r() * 0.65, lips: female ? 0.7 + r() * 0.3 : 0.25 + r() * 0.4, freckles: fair && r() < 0.3 ? 0.5 + r() * 0.5 : 0, scar: o.fighter && r() < 0.5 ? 1 + Math.floor(r() * 3) : 0,
      seed, wide: light < 0.5 ? ((seed >>> 5) % 3) / 2 : 0, build: [girth, height, mix(1, girth, 0.7)],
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
