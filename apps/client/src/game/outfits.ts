// Who wears what: a stable outfit for every villager, and the cloth it is made of. The cuts are in outfit-cuts.
import { CanvasTexture, Color, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, NoColorSpace, RepeatWrapping, RGBAFormat, SRGBColorSpace, Vector2, Vector4, type Texture } from "three";
import { NPC_ROSTER, type BiomeClimate, type NpcJob } from "@clash/shared";
import type { BodyMat } from "./avatar-body";
import type { CutName } from "./outfit-cuts";
import { hash, nrm, tex, tnoise2 } from "./avatar-textures";
import { random, seedOf } from "./face-looks";
import { noiseTexture } from "./wind";

export type Fabric = "linen" | "sack" | "wool" | "check" | "twill" | "silk" | "leather" | "hide" | "velvet" | "knit";
/** parts of the body a garment hides; whatever is not listed must be shown bare or by something else */
export type BodyPart = "hair" | "neck" | "torso" | "upperArms" | "forearms" | "hips" | "thighs" | "calves";
export interface Outfit {
  cut: CutName;
  /** each material slot: its colour under the names npc-gear already uses, and its fabric */
  shirt: string; jerkin: string; trousers: string; mantle: string; strap: string; boot: string; metal: string;
  fabrics: Record<Exclude<BodyMat, "skin" | "metal">, Fabric>;
  covers: readonly BodyPart[];
  /** needs the skirt panels of avatar-cloth on its skeleton */
  skirt: boolean;
}

// ---- dyes: what a village could boil out of roots, leaves and bark ----
const DYE = {
  undyed: "#cbbd9c", bleached: "#d8cfb8", flax: "#b5a482", madder: "#8a3529", brick: "#a35338", russet: "#7c4a2c", woad: "#3d5675", deepwoad: "#2b3c55", teal: "#3b5c58",
  weld: "#b08f3c", ochre: "#a87738", moss: "#59653a", bottle: "#34472f", walnut: "#573f2d", bark: "#403023", sheep: "#8b8272", slate: "#5a6066", soot: "#322f2d", plum: "#5b3a4c", heather: "#786078", sage: "#7d876a",
  hide: "#7b5334", tan: "#9a6d43", dark: "#4a3222", black: "#2c211a",
} as const;
type Dye = keyof typeof DYE;
/** [shirt, jerkin, trousers, mantle, strap, boot] */
type Look = readonly [Dye, Dye, Dye, Dye, Dye, Dye];
interface Style { fabrics: readonly [Fabric, Fabric, Fabric, Fabric, Fabric, Fabric]; covers: readonly BodyPart[]; skirt?: boolean; looks: readonly Look[] }

const TOP: readonly BodyPart[] = ["torso", "hips"], TROUSERED: readonly BodyPart[] = [...TOP, "thighs", "calves"], LONG: readonly BodyPart[] = [...TROUSERED, "upperArms", "forearms"];
const STYLES: Record<CutName, Style> = {
  farmer: { fabrics: ["linen", "wool", "twill", "linen", "linen", "leather"], covers: [...TROUSERED, "upperArms"], skirt: true, looks: [
    ["undyed", "moss", "walnut", "flax", "flax", "dark"], ["bleached", "russet", "slate", "sheep", "undyed", "hide"], ["flax", "woad", "bark", "undyed", "sheep", "dark"], ["bleached", "ochre", "moss", "flax", "flax", "black"], ["undyed", "sheep", "russet", "slate", "flax", "hide"]] },
  braces: { fabrics: ["check", "wool", "twill", "wool", "leather", "leather"], covers: [...TROUSERED, "upperArms"], looks: [
    ["sheep", "walnut", "bark", "flax", "hide", "dark"], ["brick", "walnut", "slate", "flax", "dark", "hide"], ["sage", "walnut", "walnut", "flax", "tan", "black"], ["bleached", "walnut", "teal", "flax", "hide", "dark"]] },
  smith: { fabrics: ["linen", "hide", "twill", "wool", "leather", "leather"], covers: TROUSERED, skirt: true, looks: [
    ["flax", "hide", "soot", "bark", "dark", "black"], ["sheep", "dark", "walnut", "bark", "tan", "dark"], ["undyed", "tan", "slate", "bark", "black", "black"]] },
  merchant: { fabrics: ["linen", "wool", "twill", "silk", "silk", "leather"], covers: LONG, skirt: true, looks: [
    ["bleached", "madder", "bark", "weld", "deepwoad", "dark"], ["bleached", "deepwoad", "slate", "brick", "weld", "black"], ["undyed", "bottle", "walnut", "weld", "madder", "hide"], ["bleached", "plum", "soot", "sage", "weld", "black"], ["undyed", "walnut", "bark", "teal", "brick", "dark"]] },
  scholar: { fabrics: ["wool", "wool", "knit", "silk", "leather", "leather"], covers: LONG, skirt: true, looks: [
    ["sheep", "soot", "soot", "madder", "hide", "black"], ["flax", "deepwoad", "soot", "sheep", "dark", "black"], ["woad", "walnut", "soot", "weld", "tan", "dark"], ["brick", "slate", "soot", "bark", "dark", "black"]] },
  noble: { fabrics: ["linen", "velvet", "twill", "wool", "silk", "leather"], covers: LONG, skirt: true, looks: [
    ["bleached", "madder", "soot", "undyed", "weld", "black"], ["bleached", "deepwoad", "bark", "sheep", "weld", "dark"], ["bleached", "bottle", "walnut", "flax", "ochre", "black"], ["bleached", "plum", "soot", "sheep", "weld", "dark"]] },
  magician: { fabrics: ["linen", "wool", "knit", "velvet", "silk", "leather"], covers: LONG, skirt: true, looks: [
    ["sheep", "deepwoad", "soot", "deepwoad", "weld", "black"], ["slate", "plum", "soot", "soot", "ochre", "dark"], ["flax", "teal", "soot", "bark", "madder", "black"]] },
  healer: { fabrics: ["linen", "wool", "knit", "wool", "leather", "leather"], covers: LONG, skirt: true, looks: [
    ["bleached", "teal", "flax", "heather", "tan", "dark"], ["undyed", "sage", "flax", "madder", "hide", "dark"], ["bleached", "slate", "undyed", "weld", "hide", "black"]] },
  villager: { fabrics: ["linen", "wool", "wool", "linen", "leather", "leather"], covers: [...TROUSERED, "upperArms", "hair"], skirt: true, looks: [
    ["bleached", "bark", "madder", "undyed", "tan", "dark"], ["undyed", "madder", "moss", "bleached", "dark", "hide"], ["bleached", "deepwoad", "ochre", "brick", "hide", "dark"], ["undyed", "bottle", "russet", "weld", "tan", "black"], ["bleached", "plum", "sheep", "heather", "hide", "dark"]] },
  kirtle: { fabrics: ["linen", "wool", "knit", "check", "leather", "leather"], covers: LONG, skirt: true, looks: [
    ["bleached", "woad", "undyed", "sheep", "hide", "dark"], ["undyed", "brick", "undyed", "flax", "dark", "hide"], ["bleached", "sage", "undyed", "russet", "tan", "dark"], ["bleached", "weld", "undyed", "walnut", "dark", "black"]] },
  woodcutter: { fabrics: ["check", "wool", "twill", "wool", "leather", "leather"], covers: LONG, skirt: true, looks: [
    ["brick", "walnut", "bark", "undyed", "hide", "dark"], ["sage", "russet", "slate", "sheep", "dark", "black"], ["sheep", "bottle", "walnut", "flax", "tan", "hide"]] },
  labourer: { fabrics: ["sack", "wool", "twill", "wool", "leather", "leather"], covers: [...TROUSERED, "upperArms"], skirt: true, looks: [
    ["flax", "slate", "walnut", "russet", "hide", "dark"], ["sheep", "ochre", "bark", "bottle", "dark", "black"], ["undyed", "teal", "soot", "sheep", "tan", "hide"], ["flax", "russet", "slate", "deepwoad", "dark", "dark"], ["sheep", "moss", "walnut", "madder", "hide", "black"]] },
  guard: { fabrics: ["linen", "leather", "twill", "wool", "silk", "leather"], covers: LONG, skirt: true, looks: [
    ["sheep", "dark", "soot", "deepwoad", "weld", "black"], ["undyed", "hide", "bark", "deepwoad", "weld", "dark"], ["slate", "black", "walnut", "deepwoad", "weld", "dark"], ["flax", "dark", "slate", "deepwoad", "weld", "black"]] },
  prisoner: { fabrics: ["sack", "sack", "sack", "sack", "sack", "leather"], covers: [...TOP, "thighs", "upperArms"], skirt: true, looks: [
    ["flax", "flax", "sheep", "flax", "flax", "dark"], ["sheep", "sheep", "walnut", "flax", "flax", "dark"], ["undyed", "undyed", "slate", "flax", "undyed", "hide"], ["sheep", "slate", "bark", "flax", "flax", "black"], ["flax", "russet", "sheep", "flax", "sheep", "dark"]] },
};

/** what each trade wears, [men, women]; the trades that need freedom of the legs dress alike */
const TRADES: Record<NpcJob, readonly [readonly CutName[], readonly CutName[]]> = {
  farmer: [["farmer", "braces", "labourer"], ["villager", "kirtle"]],
  smith: [["smith"], ["smith"]],
  merchant: [["merchant", "noble", "braces", "farmer"], ["kirtle", "villager", "merchant"]],
  teacher: [["scholar"], ["scholar"]],
  magician: [["magician"], ["magician"]],
  healer: [["scholar"], ["healer"]],
  woodcutter: [["woodcutter", "braces"], ["woodcutter", "labourer"]],
  miner: [["labourer", "braces"], ["labourer"]],
  stonebreaker: [["labourer", "smith"], ["labourer"]],
  builder: [["braces", "labourer", "farmer"], ["labourer", "kirtle"]],
  hunter: [["woodcutter", "labourer"], ["woodcutter"]],
  // the village fool: his borrowed skirt is the act, and nobody else in town dresses against their sex
  fool: [["villager"], ["farmer"]],
  warrior: [["guard"], ["guard"]],
  jail_guard: [["guard"], ["guard"]],
  criminal: [["prisoner"], ["prisoner"]],
};
const SLOTS = ["shirt", "jerkin", "trousers", "mantle", "strap", "boot"] as const;
/** outlaws at large wear what they stole, not sackcloth */
const AT_LARGE: readonly [readonly CutName[], readonly CutName[]] = [["woodcutter", "labourer", "braces"], ["labourer", "woodcutter"]];

interface ClimateStyle {
  fabrics: readonly [Fabric, Fabric, Fabric, Fabric, Fabric, Fabric];
  covers: readonly BodyPart[];
  metal: string;
  looks: readonly (readonly [string, string, string, string, string, string])[];
}
const CLIMATE_STYLES: Record<BiomeClimate, ClimateStyle> = {
  snow: {
    fabrics: ["knit", "wool", "wool", "hide", "leather", "hide"],
    covers: LONG,
    metal: "#9eaab5",
    looks: [
      ["#dcd9d0", "#3e6385", "#323c48", "#6d523d", "#4a3222", "#4a3222"],
      ["#dcd9d0", "#8a3335", "#3b434c", "#6d523d", "#4a3222", "#4a3222"],
      ["#6c8ea8", "#3d4650", "#2f363f", "#dcd9d0", "#4a3222", "#4a3222"],
      ["#dcd9d0", "#6c8ea8", "#4a3222", "#6d523d", "#4a3222", "#4a3222"],
      ["#c9d2d8", "#3e6385", "#4a3222", "#8a3335", "#4a3222", "#4a3222"],
    ],
  },
  desert: {
    fabrics: ["linen", "linen", "linen", "silk", "leather", "leather"],
    covers: LONG,
    metal: "#c99a3c",
    looks: [
      ["#ebe0c9", "#cfb483", "#d8c49b", "#c99a3c", "#a8563c", "#6e472d"],
      ["#ebe0c9", "#a8563c", "#cfb483", "#ebe0c9", "#c99a3c", "#5e3d26"],
      ["#ebe0c9", "#367d80", "#d4be92", "#c99a3c", "#7a5230", "#5e3d26"],
      ["#cfb483", "#ebe0c9", "#a37e54", "#367d80", "#c99a3c", "#5c3b24"],
      ["#ebe0c9", "#c99a3c", "#b89668", "#a8563c", "#5c3b24", "#4f3220"],
    ],
  },
  forest: {
    fabrics: ["wool", "leather", "twill", "wool", "leather", "leather"],
    covers: LONG,
    metal: "#8c7246",
    looks: [
      ["#9e937c", "#2d4a33", "#543d2b", "#546b3b", "#453020", "#3a281c"],
      ["#b5a88f", "#546b3b", "#3d3126", "#7d4329", "#543d2b", "#3a281c"],
      ["#8f856e", "#543d2b", "#2d4a33", "#546b3b", "#3b291c", "#332318"],
      ["#a89c84", "#7d4329", "#543d2b", "#2d4a33", "#453020", "#36251a"],
    ],
  },
  highlands: {
    fabrics: ["wool", "check", "wool", "check", "leather", "leather"],
    covers: LONG,
    metal: "#8c9296",
    looks: [
      ["#cfc7b8", "#6d556e", "#525c63", "#6d556e", "#4f3d2e", "#3d2e22"],
      ["#c9c0ae", "#4f3d2e", "#525c63", "#a37936", "#3d2e22", "#35281e"],
      ["#d1c9b8", "#525c63", "#4f3d2e", "#6d556e", "#4f3d2e", "#382a20"],
      ["#cfc7b8", "#a37936", "#4f3d2e", "#525c63", "#3d2e22", "#35281e"],
    ],
  },
};

const OUTFITS = new Map<string, Outfit>(), BRASS = "#a8834a";
/** a cut in one of its colourings; `r` varies the dye */
function sewn(cut: CutName, nth: number, r: () => number, metal: string) {
  const { looks, fabrics, covers, skirt = false } = STYLES[cut], look = looks[nth % looks.length]!, hsl = { h: 0, s: 0, l: 0 };
  // no two vats came out alike
  const dyed = (dye: Dye) => {
      const c = new Color(DYE[dye]);
      c.getHSL(hsl, SRGBColorSpace);
      return `#${c.setHSL(hsl.h + (r() - 0.5) * 0.02, hsl.s * (0.7 + r() * 0.2), hsl.l * (0.9 + r() * 0.2), SRGBColorSpace).getHexString()}`;
    },
    out = { cut, covers, skirt, metal, fabrics: Object.fromEntries(SLOTS.map((slot, i) => [slot, fabrics[i]])) } as Outfit;
  SLOTS.forEach((slot, i) => { out[slot] = dyed(look[i]!); });
  return out;
}
/** clothes off the peg: the same on whoever buys them */
export function outfitOf(cut: CutName, look: number): Outfit {
  const key = `shop|${cut}|${look}`;
  let out = OUTFITS.get(key);
  if (!out) OUTFITS.set(key, (out = sewn(cut, look, () => 0.5, BRASS)));
  return out;
}
/** the same person always owns the same clothes, and people next to each other in a trade never the same ones */
export function outfitFor(id: string, job: NpcJob, female: boolean, climate?: BiomeClimate): Outfit {
  const key = `${id}|${job}|${female}|${climate ?? "default"}`, known = OUTFITS.get(key);
  if (known) return known;
  const place = NPC_ROSTER.filter((n) => n.job === job).findIndex((n) => n.id === id), nth = place < 0 ? seedOf(id) % 997 : place,
    cuts = (job === "criminal" && /^(outlaw|chamber)-/.test(id) ? AT_LARGE : TRADES[job])[female ? 1 : 0], cut = cuts[nth % cuts.length]!,
    r = random(seedOf(id)),
    out = sewn(cut, Math.floor(nth / cuts.length + (cuts.length > 1 ? nth : 0)), r, job === "warrior" || job === "jail_guard" ? "#9da2a8" : BRASS);
  const weather = climate ? CLIMATE_STYLES[climate] : undefined;
  if (weather) {
    const hsl = { h: 0, s: 0, l: 0 };
    const look = weather.looks[seedOf(id) % weather.looks.length]!;
    out.covers = weather.covers;
    out.metal = weather.metal;
    SLOTS.forEach((slot, i) => {
      out.fabrics[slot] = weather.fabrics[i]!;
      const c = new Color(look[i]!);
      c.getHSL(hsl, SRGBColorSpace);
      out[slot] = `#${c.setHSL(hsl.h + (r() - 0.5) * 0.02, hsl.s * (0.85 + r() * 0.2), hsl.l * (0.92 + r() * 0.16), SRGBColorSpace).getHexString()}`;
    });
  }
  // the prison watch shares a cut with the town's, in its own colour
  if (job === "jail_guard" && !weather) out.mantle = DYE.madder;
  OUTFITS.set(key, out);
  return out;
}

// ---- cloth ----
// One tile is 25 cm of cloth, so a texel is about a millimetre and the weave never shows as a basket.
const N = 256;
/** `n` is noise that repeats with the tile only for whole multiples of x and y */
type Weave = (x: number, y: number, n: (x: number, y: number, channel: number) => number) => [height: number, light: number];
const ridge = (v: number) => 1 - Math.min(1, Math.abs(v - 0.5) * 9), wave = (v: number, period: number) => Math.sin((v * Math.PI * 2) / period);
/** each thread has its own thickness and took the dye its own way */
const thread = Float32Array.from({ length: 512 }, (_, i) => hash(i * 7.31));
/** over and under of a plain weave with threads two texels wide: how high the thread on top lies, and which one it is */
const plain = (x: number, y: number): [number, number] => { const i = x >> 1, j = y >> 1; return (i + j) % 2 ? [0.5 + 0.5 * wave(y, 4), thread[i]!] : [0.5 + 0.5 * wave(x, 4), thread[256 + j]!]; };
const WEAVES: Record<Exclude<Fabric, "hide">, Weave> = {
  // handwoven: slubs where the thread was spun thick, a few threads that stand out, and the creases linen keeps
  linen: (x, y, n) => {
    const [up, own] = plain(x, y), warp = n(x * 5, y, 0), weft = n(x, y * 5, 1), slub = Math.max(0, weft - 0.62) + Math.max(0, warp - 0.66), crease = ridge(n(x, y, 0));
    return [0.2 * up + 0.12 * own + 0.6 * slub + 0.2 * crease, 0.76 + 0.07 * up + 0.08 * own + 0.06 * warp + 0.06 * weft + 0.16 * slub - 0.03 * crease];
  },
  sack: (x, y, n) => {
    const i = x >> 2, j = y >> 2, over = (i + j) % 2, own = thread[over ? i : 256 + j]!, round = Math.sin((((over ? x : y) % 4) + 0.5) * Math.PI / 4), fluff = n(x * 5, y * 5, 2);
    return [0.42 * round + 0.25 * own + 0.2 * fluff, 0.42 + 0.2 * round + 0.24 * own + 0.14 * fluff];
  },
  // fulled wool: the weave is felted over, what one sees is nap in soft tufts with flecks of undyed hair
  wool: (x, y, n) => { const tuft = n(x * 2, y * 2, 2), hair = n(x * 6, y * 3, 3), fleck = 0.5 * Math.max(0, n(x * 7 + 40, y * 9, 0) - 0.62); return [0.5 * tuft + 0.35 * hair + 0.05 * wave(x + y, 8), 0.62 + 0.2 * tuft + 0.2 * hair + fleck]; },
  check: (x, y, n) => { const band = (v: number) => (v % 128 < 40 ? 1 : v % 128 > 78 && v % 128 < 84 ? 1 : 0), tuft = n(x * 2, y * 2, 2), k = band(x) + band(y), twill = (x + y) % 8 < 4 ? 1 : 0.6; return [0.4 * tuft + 0.1 * wave(x + y, 8), (0.84 + 0.16 * tuft) * (1 - 0.25 * k * twill) * (0.94 + 0.1 * thread[x >> 1]!)]; },
  twill: (x, y, n) => { const rib = wave(x * 2 + y, 8), warp = n(x * 6, y, 0), worn = n(x, y, 1); return [0.2 * rib + 0.3 * warp + 0.15 * worn, 0.62 + 0.09 * rib + 0.12 * warp + 0.2 * worn + 0.08 * thread[x >> 1]!]; },
  // damask: a small figure in satin on a duller ground, every second row shifted by half
  silk: (x, y, n) => {
    const row = y >> 6, u = ((x + (row % 2) * 32) % 64) - 31.5, v = (y % 64) - 31.5, far = Math.hypot(u, v), petal = 17 + 8 * Math.cos(4 * Math.atan2(v, u)), figure = Math.max(0, Math.min(1, (petal - far) / 2)) * Math.min(1, Math.abs(far - 7) / 1.5), slub = n(x, y * 6, 1);
    return [0.1 * slub + 0.06 * wave(x + y, 4) + 0.25 * figure, 0.8 + 0.08 * slub + 0.12 * figure];
  },
  // cut pile: it lies one way here, another there
  velvet: (x, y, n) => { const lie = n(x, y, 0), pile = n(x * 7, y * 7, 3); return [0.12 * pile + 0.5 * lie, 0.74 + 0.1 * lie + 0.14 * pile]; },
  // rows of stitches, each a pair of strands leaning together
  knit: (x, y, n) => {
    const s = x % 4, right = x % 8 > 3, round = Math.sin(((s + 0.5) * Math.PI) / 4), turn = 0.5 + 0.5 * wave(y + (right ? -s : s) * 1.5, 8), own = n(x * 4, y * 2, 2);
    return [0.55 * round * (0.4 + 0.6 * turn) + 0.15 * own, 0.5 + 0.32 * round * (0.45 + 0.55 * turn) + 0.18 * own];
  },
  // leather: pebbled grain cut by creases, rubbed pale on the high spots
  leather: (x, y, n) => { const grain = n(x * 3, y * 3, 2), c1 = ridge(n(x, y, 0)), c2 = ridge(n(x * 2 + 90, y * 2, 1)); return [0.45 * grain - 0.13 * c1 - 0.1 * c2, 0.62 + 0.18 * grain - 0.045 * c1 - 0.04 * c2 + 0.24 * n(x, y, 1)]; },
};
let wrinkles: Texture | null = null;
/** Half a metre of cloth that has been worn: slope of the wrinkles in RG, their hollows in B, uneven fading in A. */
function creaseMap() {
  if (wrinkles) return wrinkles;
  const n = 128, h = new Float32Array(n * n), px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, bend = tnoise2(u * 3, v * 3, 3, 3, 1), sway = tnoise2(u * 3, v * 3, 3, 3, 2),
      // soft swells that meet in narrow valleys, longer down the cloth than across
      big = Math.abs(2 * tnoise2(u * 7 + bend * 2, v * 4 + sway * 2, 7, 4, 3) - 1) ** 0.7, small = Math.abs(2 * tnoise2(u * 13 + sway * 3, v * 9 + bend * 3, 13, 9, 4) - 1) ** 0.8;
    h[y * n + x] = 0.68 * big + 0.32 * small * (0.4 + bend);
    px[(y * n + x) * 4 + 3] = 255 * (0.6 * tnoise2(u * 4, v * 4, 4, 4, 5) + 0.4 * tnoise2(u * 11, v * 11, 11, 11, 6));
  }
  const at = (x: number, y: number) => h[((y + n) % n) * n + ((x + n) % n)]!;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, slope = (d: number) => 127.5 + 127.5 * Math.max(-1, Math.min(1, d * 1.6));
    px[i] = slope(at(x - 1, y) - at(x + 1, y)); px[i + 1] = slope(at(x, y - 1) - at(x, y + 1)); px[i + 2] = 255 * Math.min(1, h[y * n + x]! * 1.25);
  }
  const t = new DataTexture(px, n, n, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return (wrinkles = t);
}
const maps = new Map<string, { map: Texture; normalMap: Texture }>();
function clothMaps(kind: Exclude<Fabric, "hide">) {
  let m = maps.get(kind);
  if (m) return m;
  const { data, width: n } = noiseTexture().image as { data: Uint8Array; width: number }, wrap = (v: number) => ((v % n) + n) % n, k = n / N,
    noise = (x: number, y: number, c: number) => {
      const u = x * k, v = y * k, x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0, at = (a: number, b: number) => data[(wrap(b) * n + wrap(a)) * 4 + c]! / 255;
      return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    },
    height = new Float32Array(N * N), light = new Uint8ClampedArray(N * N * 4), bend = new Uint8ClampedArray(N * N * 4).fill(255), weave = WEAVES[kind];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, [h, l] = weave(x, y, noise);
    height[i] = h;
    light[i * 4] = light[i * 4 + 1] = light[i * 4 + 2] = l * 255;
    light[i * 4 + 3] = 255;
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4, dx = (height[y * N + ((x + 1) % N)]! - height[y * N + ((x + N - 1) % N)]!) * 1.5, dy = (height[((y + 1) % N) * N + x]! - height[((y + N - 1) % N) * N + x]!) * 1.5, l = 127.5 / Math.hypot(dx, dy, 1);
    bend[i] = 127.5 - dx * l; bend[i + 1] = 127.5 + dy * l; bend[i + 2] = 127.5 + l;
  }
  const texture = (pixels: Uint8ClampedArray, space: typeof SRGBColorSpace | typeof NoColorSpace) => {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d")!, img = g.createImageData(N, N);
    img.data.set(pixels);
    g.putImageData(img, 0, 0);
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = space;
    t.anisotropy = 8;
    return t;
  };
  maps.set(kind, (m = { map: texture(light, SRGBColorSpace), normalMap: texture(bend, NoColorSpace) }));
  return m;
}
/** [roughness, relief, fuzz at the edge, wrinkles, shine, wear along an edge] */
const FEEL: Record<Fabric, readonly [number, number, number, number, number, number]> = {
  linen: [0.94, 0.9, 0.15, 1, 0.5, 0.1], sack: [1, 1.3, 0.3, 0.8, 0.2, 0.25], wool: [1, 0.8, 0.85, 0.55, 0.2, 0.08], check: [0.98, 0.7, 0.7, 0.6, 0.25, 0.08], twill: [0.93, 0.9, 0.2, 0.8, 0.5, 0.25],
  silk: [0.52, 0.5, 0.35, 0.5, 1.6, 0.05], velvet: [0.9, 0.5, 1.6, 0.5, 0.35, 0.05], knit: [1, 1.2, 0.8, 0.35, 0.2, 0.05], leather: [0.6, 0.9, 0, 0.45, 1.1, 0.55], hide: [0.76, 1.2, 0, 0.5, 0.8, 0.6],
};
const cloths = new Map<string, MeshStandardMaterial>();
/**
 * Dyed cloth or leather for geometry whose uv counts tiles of 25 cm; `repeat` rescales any other. The
 * garments of avatar-body count about 9 cm, so they want 0.36. Where a geometry has the `seam` attribute
 * (see outfit-cuts), its hems are turned over and stitched.
 */
export function clothMaterial(fabric: Fabric, color: string, repeat = 1): MeshStandardMaterial {
  const key = `${fabric}|${color}|${repeat}`, known = cloths.get(key);
  if (known) return known;
  const [roughness, relief, fuzz, wrinkle, shine, worn] = FEEL[fabric], kind = fabric === "hide" ? "leather" : fabric, { map, normalMap } = repeat === 1 ? clothMaps(kind) : scaled(kind, repeat),
    m = new MeshStandardMaterial({ color, map, normalMap, normalScale: new Vector2(relief, relief), roughness, vertexColors: true, side: DoubleSide });
  const nap = { value: new Color(color).lerp(new Color("#ffe9d2"), fabric === "velvet" ? 0.12 : 0.25).multiplyScalar(fuzz) }, feel = { value: new Vector4(wrinkle, shine, worn, fabric === "leather" || fabric === "hide" ? 0.55 : 0.12) }, crease = { value: creaseMap() };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNap = nap;
    shader.uniforms.uFeel = feel;
    shader.uniforms.uCrease = crease;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 seam;\nvarying vec4 vSeam;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvSeam = seam;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uNap;\nuniform vec4 uFeel;\nuniform sampler2D uCrease;\nvarying vec4 vSeam;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        vec4 crease = texture2D(uCrease, vMapUv * 0.5);
        diffuseColor.rgb *= mix(1.0, 0.74 + 0.36 * crease.b, uFeel.x) * (1.0 + (crease.a - 0.5) * vec3(0.27, 0.22, 0.17));
        {
          // metres to the nearest edge across and along the cloth; the hem is turned 13 mm and sewn down with running stitches
          float across = min(1.0 - vSeam.x, 1.0 - vSeam.y), along = min(1.0 - vSeam.z, vSeam.w), edge = min(across, along), px = fwidth(edge) + 1e-5, near = 1.0 - smoothstep(0.0014, 0.0034, px);
          float fold = 1.0 - smoothstep(0.0004, 0.0018 + px, abs(edge - 0.013)), yarn = (1.0 - smoothstep(0.0006, 0.0008 + px, abs(edge - 0.0085))) * near;
          float stitch = 1.0 - smoothstep(0.3, 0.38, abs(fract((across < along ? vMapUv.y : vMapUv.x) * 32.0) - 0.5));
          diffuseColor.rgb *= 1.0 - 0.3 * fold;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(0.68, 1.38, stitch) + 0.025 * stitch, yarn);
          diffuseColor.rgb *= 1.0 + uFeel.z * (1.0 - smoothstep(0.0, 0.007 + px, edge));
        }`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + uFeel.w * (0.62 - sampledDiffuseColor.g) + 0.1 * (1.0 - crease.b), 0.2, 1.0);")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(normal + tbn * vec3((crease.rg * 2.0 - 1.0) * uFeel.x * 0.75, 0.0));")
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.specularColor *= uFeel.y;\nmaterial.specularColorBlended *= uFeel.y;\nmaterial.specularF90 = min(1.0, uFeel.y);")
      .replace("#include <opaque_fragment>", `// loose fibres catch the light where the cloth turns away, never more than falls on it
        outgoingLight += uNap * pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.4) * 0.6 * dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.6));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "village-cloth-v2";
  cloths.set(key, m);
  return m;
}
function scaled(kind: Exclude<Fabric, "hide">, repeat: number) {
  const key = `${kind}|${repeat}`;
  let m = maps.get(key);
  if (!m) {
    const base = clothMaps(kind);
    m = { map: base.map.clone(), normalMap: base.normalMap.clone() };
    for (const t of [m.map, m.normalMap]) { t.repeat.setScalar(repeat); t.needsUpdate = true; }
    maps.set(key, m);
  }
  return m;
}
const metals = new Map<string, MeshStandardMaterial>();
/** the materials an outfit needs, by slot, to lay over those of avatarMaterials; skin stays the wearer's */
export function outfitMaterials(o: Outfit): Record<Exclude<BodyMat, "skin">, MeshStandardMaterial> {
  let metal = metals.get(o.metal);
  if (!metal) metals.set(o.metal, (metal = new MeshStandardMaterial({ color: o.metal, map: tex("metal"), normalMap: nrm("metal"), roughness: 0.42, metalness: 0.9, vertexColors: true })));
  return { metal, ...Object.fromEntries(SLOTS.map((slot) => [slot, clothMaterial(o.fabrics[slot], o[slot])])) } as Record<Exclude<BodyMat, "skin">, MeshStandardMaterial>;
}
