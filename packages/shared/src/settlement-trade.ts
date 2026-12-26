import { HUB_STALLS, OUTLAW_CROSSING, OUTLAW_WARD, type LandmarkBox } from "./hub.ts";
import { ITEM_DEFINITIONS, type ItemId } from "./inventory.ts";
import { CLOTHES, CLOTHES_IDS, type ClothesId } from "./clothes.ts";

type Point = { x: number; z: number };
export const SHADOW_ALLOWANCE = 16;
export const SHOP_STOCK_LIMIT = 80;

type ShopOffer = { item: ItemId; buy: number; sell: number; openingStock: number };
type Shop = Point & { id: string; name: string; color: string; offers: readonly ShopOffer[]; outlaw?: boolean; stall?: readonly [number, number, number] };
const offer = (item: ItemId, buy: number, sell: number, openingStock: number): ShopOffer => ({ item, buy, sell, openingStock });
const produce = [offer("wheat", 4, 2, 16), offer("corn", 5, 2, 12), offer("cabbage", 5, 2, 12), offer("pumpkin", 7, 3, 8)];
const stone = [offer("stone", 4, 2, 18), offer("iron", 8, 4, 9), offer("rare_gem", 25, 13, 2)];
const arms = [offer("wooden_sword", 11, 5, 5), offer("stone_sword", 18, 8, 4), offer("sword", 32, 16, 4), offer("iron_shield", 29, 14, 3), offer("leather_tunic", 23, 10, 4), offer("chest_armor", 58, 26, 2)];
const remedies = [offer("healing_potion", 10, 4, 8), offer("fire_potion", 26, 12, 3), offer("poison_potion", 22, 10, 3)];
// shortcut: nobody weaves new cloth, so a shop opens with plenty; give tailors a supply route if one ever sells out
const wardrobe = (ids: readonly ClothesId[]) => ids.map((id) => offer(id, CLOTHES[id].buy, Math.floor(CLOTHES[id].buy * 0.4), 40));
export const STREET_STALLS = [...HUB_STALLS, [18, 1, -Math.PI / 2], [-8, -10, Math.PI / 2]] as const;
const stallVendors = [
  ["Fernbrook Greens", "Bram Fernbrook", produce],
  ["Hearth Oven", "Clara Hearth", [...produce.slice(0, 2), offer("raw_meat", 6, 3, 4), offer("blackglass_stew", 8, 3, 6)]],
  ["Riverstone Supply", "Edwin Banks", stone],
  ["Willow Remedies", "Mabel Willow", remedies],
  ["Coppersmith Counter", "Rufus Copper", arms.slice(0, 3)],
  ["Oak & Ash Timber", "Lena Oak", [offer("wood", 4, 2, 18)]],
  ["Traveling Armourer", "Gavin Shield", arms.slice(3)],
  ["Harvest Basket", "Edith Sprout", produce.slice(2)],
  ["Greenvalley Provisions", "Faye Clover", produce],
  ["Wayfarer Supplies", "Oren Finch", [offer("healing_potion", 10, 4, 8), offer("leather_satchel", 62, 26, 3)]],
] as const;
export const stallAttendants = new Map(STREET_STALLS.map((_, index) => [`stall-vendor-${index}`, stallVendors[index][1]]));
const streetShops: Shop[] = STREET_STALLS.map((stall, index) => {
  const [x, z, yaw] = stall;
  const [name, , offers] = stallVendors[index];
  return { id: `stall-vendor-${index}`, name, x: x + Math.sin(yaw) * 1.55, z: z + Math.cos(yaw) * 1.55, stall, offers, color: "#a86b50" };
});

export const WORLD_SHOPS: readonly Shop[] = [
  { id: "farmer-ada", name: "Wheatley Produce", x: 5, z: 17, color: "#819353", offers: produce },
  { id: "farm-tomas", name: "Golden Acre Farmstand", x: 106, z: 70, color: "#a88d52", offers: produce },
  { id: "quarry-nell", name: "Slatefall Stoneworks", x: -107, z: 255, color: "#8a8797", offers: stone },
  { id: "mine-flint", name: "Deepstone Ore Exchange", x: 182, z: -164, color: "#7c716a", offers: stone },
  { id: "wood-iona", name: "Iona’s Timber Yard", x: -109, z: 58, color: "#837655", offers: [offer("wood", 4, 2, 22)] },
  { id: "smith-borin", name: "Ironhand Forge", x: -6, z: 20, color: "#9b594b", offers: arms },
  { id: "craft-doran", name: "Emberforge Weapons", x: -182, z: 71, color: "#a76644", offers: arms },
  { id: "market-mira", name: "Goldleaf Outfitters", x: -110, z: 42, color: "#928250", offers: [offer("healing_potion", 10, 4, 7), offer("wood", 5, 2, 15), offer("leather", 9, 4, 5), offer("leather_satchel", 62, 26, 3)] },
  { id: "tailor-wenna", name: "Threadgood Clothes", x: -14, z: 15, color: "#6f5a86", offers: wardrobe(["clothes_tunic", "clothes_braces", "clothes_waistcoat", "clothes_bodice", "clothes_kirtle", "clothes_forester", "clothes_merchant", "clothes_warrior"]) },
  { id: "tailor-idris", name: "Bazaar Wardrobe", x: -126, z: 28, color: "#a5473f", offers: wardrobe(CLOTHES_IDS) },
  { id: "outlaw-tailor", name: "Moth and Needle", x: 127, z: 514, color: "#4d5f74", offers: wardrobe(["clothes_forge", "clothes_forester", "clothes_scholar", "clothes_merchant_blue", "clothes_magician", "clothes_noble_blue", "clothes_warrior"]), outlaw: true },
  { id: "outlaw-produce", name: "Blackglass Provisions", x: OUTLAW_WARD.x - 16, z: OUTLAW_WARD.z - 12, color: "#929359", offers: produce, outlaw: true },
  { id: "outlaw-stone", name: "Unmarked Materials", x: 82, z: 521, color: "#656784", offers: [...stone, offer("wood", 7, 3, 12)], outlaw: true },
  { id: "outlaw-forge", name: "The Ragged Blade", x: OUTLAW_WARD.x + 16, z: OUTLAW_WARD.z - 12, color: "#964c40", offers: [...arms, offer("gem_sword", 83, 35, 1)], outlaw: true },
  { id: "outlaw-healer", name: "Nightglass Tinctures", x: OUTLAW_WARD.x + 18, z: OUTLAW_WARD.z + 11, color: "#756780", offers: remedies, outlaw: true },
  { id: "outlaw-trader", name: "Sable’s Fence", x: OUTLAW_WARD.x + 7, z: OUTLAW_WARD.z + 25, color: "#a37a4d", offers: [offer("leather_satchel", 64, 28, 3), offer("treasure_key", 45, 20, 2), offer("rare_gem", 31, 14, 4)], outlaw: true },
  { id: "outlaw-bakery", name: "Crow Oven", x: 98, z: 488, color: "#c1864f", offers: [offer("blackglass_bread", 5, 2, 18), offer("wheat", 5, 2, 9), offer("corn", 5, 2, 9)], outlaw: true },
  { id: "outlaw-stew", name: "The Cinder Kitchen", x: 101, z: 534, color: "#a65846", offers: [offer("blackglass_stew", 8, 3, 12), offer("cabbage", 6, 2, 9), offer("pumpkin", 7, 3, 8)], outlaw: true },
  { id: "outlaw-armourer", name: "Ash Knives Armoury", x: 134, z: 531, color: "#716474", offers: [offer("iron_shield", 30, 14, 4), offer("leather_tunic", 24, 11, 4), offer("chest_armor", 60, 27, 2)], outlaw: true },
  { id: "outlaw-inn", name: "The Last Lantern", x: 57, z: 519, color: "#9b7849", offers: [offer("blackglass_stew", 9, 3, 8), offer("blackglass_bread", 6, 2, 10), offer("healing_potion", 12, 5, 6)], outlaw: true },
  ...streetShops,
];
export const WORLD_SHOP_BY_ID = new Map(WORLD_SHOPS.map((shop) => [shop.id, shop]));
export function shopAttendantPosition(shop: Shop) {
  if (!shop.stall) return { x: shop.x, z: shop.z, facing: 0 };
  const [x, z, yaw] = shop.stall;
  return { x: x - Math.sin(yaw) * 0.6, z: z - Math.cos(yaw) * 0.6, facing: yaw };
}

export type CropKind = "wheat" | "corn" | "cabbage" | "pumpkin";
export const CROP_GROW_MS = 145_000;
export const FARM = {
  fields: [
    { id: "golden-wheat", crop: "wheat", x0: 76, x1: 100, z0: 86, z1: 108 },
    { id: "golden-corn", crop: "corn", x0: 124, x1: 148, z0: 86, z1: 108 },
    { id: "golden-cabbage", crop: "cabbage", x0: 76, x1: 100, z0: 114, z1: 134 },
    { id: "golden-pumpkin", crop: "pumpkin", x0: 124, x1: 148, z0: 114, z1: 134 },
    { id: "wheat", crop: "wheat", x0: 34, x1: 48, z0: -10, z1: 4 },
    { id: "corn", crop: "corn", x0: 34, x1: 48, z0: 8, z1: 22 },
    { id: "cabbage", crop: "cabbage", x0: 34, x1: 48, z0: 26, z1: 40 },
    { id: "pumpkin", crop: "pumpkin", x0: 51, x1: 65, z0: 18, z1: 32 },
  ],
  hay: [[53, -3], [55.2, -3.4], [54, -5.2]],
  scarecrows: [[41, -3], [41, 15], [41, 33], [58, 25]],
  well: [49.5, 14],
  silo: [60, -3.5],
} as const;

export const CROP_PLOTS = FARM.fields.flatMap((field, row) => {
  const golden = row < 4;
  const sections = golden ? 3 : 1;
  const depth = (field.z1 - field.z0) / sections;
  return Array.from({ length: sections }, (_, section) => {
    const z0 = field.z0 + section * depth;
    return {
      id: golden ? `acre-${row}-${section}` : `village-${field.id}`,
      area: golden ? (row % 2 === 0 ? "west" as const : "east" as const) : "village" as const,
      crop: field.crop, x: (field.x0 + field.x1) / 2 + (golden ? 0 : 2),
      z: z0 + depth / 2, x0: field.x0, x1: field.x1, z0, z1: z0 + depth,
      quantity: field.crop === "pumpkin" ? 2 : 3,
    };
  });
});
export type CropPlot = (typeof CROP_PLOTS)[number];
export const CROP_BY_ID = new Map(CROP_PLOTS.map((plot) => [plot.id, plot]));
export function nearbyCrop(point: Point & { y: number }, plots: readonly CropView[]) {
  if (point.y > 2.3) return undefined;
  return plots.find((plot) => Math.hypot(plot.x - point.x, plot.z - point.z) <= 3);
}
export type CropView = Pick<CropPlot, "id" | "crop" | "x" | "z"> & {
  readyAt: number; stage: 0 | 1 | 2 | 3; care?: "seed" | "water";
};
export function cropInteraction(crop: CropView) {
  const name = ITEM_DEFINITIONS[crop.crop].name;
  if (crop.care === "seed") return { action: "seed_crop", label: `Sow ${name}` } as const;
  if (crop.care === "water") return { action: "water_crop", label: `Water ${name}` } as const;
  if (crop.stage === 3) return { action: "harvest_crop", label: `Harvest ${name}` } as const;
  return null;
}
export type MarketView = Record<string, Record<string, number>>;
export type ConstructionView = Record<string, number>;

export const WORK_SOURCES = {
  wood: { x: -104, z: 62 }, stone: { x: -110, z: 263 }, iron: { x: 186, z: -160 },
} as const;
/** open ground where game grazes, clear of every wall */
export const HUNTING_GROUNDS = {
  woods: { x: -204, z: 88, radius: 15 }, meadow: { x: -52, z: 42, radius: 13 },
} as const;
export type GameSpecies = "deer" | "rabbit";
export const GAME_ANIMALS = [
  ...[1, 2, 3, 4].map((n) => ({ id: `game-deer-${n}`, species: "deer" as const, ground: "woods" as const })),
  ...[1, 2, 3, 4].map((n) => ({ id: `game-rabbit-${n}`, species: "rabbit" as const, ground: "meadow" as const })),
];
export interface GameAnimalView {
  id: string; x: number; z: number; facing: number;
  state: "grazing" | "walking" | "bolting" | "down";
  /** an arrow on its way to this animal */
  arrow?: { x: number; z: number; startedAt: number; impactAt: number };
}
export const BUILD_PROJECTS = [
  { id: "acre-granary", name: "Golden Acre Granary", x: 125, z: 115, wood: 9, stone: 6, color: "#9a673f" },
  { id: "quarry-depot", name: "Slatefall Supply Depot", x: -97, z: 272, wood: 12, stone: 10, color: "#786749" },
  { id: "guild-warehouse", name: "Guild Trade Warehouse", x: -97, z: -89, wood: 16, stone: 13, color: "#74624f" },
] as const;
export type BuildProject = (typeof BUILD_PROJECTS)[number];

export function shopBoxes(shop: Shop): LandmarkBox[] {
  if (shop.stall) return [];
  const ox = shop.x, oz = shop.z;
  return [
    { x: ox, y: 0.47, z: oz - 1.7, w: 3.8, h: 0.94, d: 0.9, color: "#74503a" },
    ...[-1.95, 1.95].map((x) => ({ x: ox + x, y: 1.38, z: oz - 2.2, w: 0.16, h: 2.76, d: 0.16, color: "#755941" })),
    { x: ox, y: 2.7, z: oz - 1.6, w: 4.25, h: 0.22, d: 2.7, color: shop.color },
    // the name board (SHOP_PANEL in DistrictSign), or the camera hides behind it
    { x: ox, y: 2.48, z: oz - 0.28, w: 3.55, h: 0.65, d: 0.14, color: "#846d56" },
  ];
}

export function projectBoxes(project: BuildProject, stage: number): LandmarkBox[] {
  const boxes: LandmarkBox[] = [];
  const add = (x: number, y: number, z: number, w: number, h: number, d: number, color: string) => boxes.push({ x: project.x + x, y, z: project.z + z, w, h, d, color });
  if (stage >= 1) add(0, 0.12, 0, 8, 0.24, 7, "#94897a");
  if (stage >= 2) {
    for (const x of [-3.83, 3.83]) add(x, 1.55, 0, 0.35, 2.65, 6.7, project.color);
    add(0, 1.55, -3.27, 7.66, 2.65, 0.35, project.color);
    for (const x of [-2.5, 2.5]) add(x, 1.55, 3.27, 2.65, 2.65, 0.35, project.color);
  }
  if (stage >= 3) {
    add(0, 2.96, 0, 8.45, 0.34, 7.4, "#4e494f");
    add(0, 3.28, 0, 6.8, 0.35, 6.1, "#5b5158");
  }
  return boxes;
}

export const OUTLAWS = [
  { id: "outlaw-rook", name: "Rook Mourn", x: OUTLAW_WARD.x - 7, z: OUTLAW_WARD.z + 4, route: true, gang: "Ash Knives", loyaltyStars: 4 },
  { id: "outlaw-nyra", name: "Nyra Blackstep", x: OUTLAW_WARD.x - 5, z: OUTLAW_WARD.z + 7, route: true, gang: "Ash Knives", loyaltyStars: 4 },
  { id: "outlaw-kest", name: "Kest Flintlock", x: OUTLAW_WARD.x + 9, z: OUTLAW_WARD.z - 3, route: true, gang: "Crow Pact", loyaltyStars: 4 },
  { id: "outlaw-vale", name: "Vale Wren", x: OUTLAW_WARD.x + 12, z: OUTLAW_WARD.z - 5, route: false, gang: "Crow Pact", loyaltyStars: 5 },
  { id: "outlaw-tarin", name: "Tarin Ashbelt", x: 56, z: 533, route: false, gang: "Ash Knives", loyaltyStars: 4 },
  { id: "outlaw-rhea", name: "Rhea Hollow", x: 167, z: 491, route: false, gang: "Crow Pact", loyaltyStars: 4 },
  { id: "outlaw-hollis", name: "Hollis Redmark", x: 167, z: 550, route: false, gang: "Crow Pact", loyaltyStars: 5 },
  { id: "outlaw-brann", name: "Brann Flint", x: 58, z: 469, route: false, gang: "Ash Knives", loyaltyStars: 5 },
] as const;
export function constructionObstacles(stages: ConstructionView) {
  return BUILD_PROJECTS.flatMap((project) => projectBoxes(project, stages[project.id] ?? 0).map((box, index) => ({
    id: `${project.id}-${index}`,
    position: [box.x, box.y, box.z] as [number, number, number],
    size: [box.w, box.h, box.d] as [number, number, number],
  })));
}
export const OUTLAW_BY_ID = new Map<string, (typeof OUTLAWS)[number]>(OUTLAWS.map((outlaw) => [outlaw.id, outlaw]));
export const OUTLAW_ROUTE = [
  { x: OUTLAW_WARD.x, z: OUTLAW_WARD.z - 24 }, { x: OUTLAW_WARD.x, z: OUTLAW_WARD.z - 42 },
  { x: OUTLAW_CROSSING.x, z: OUTLAW_CROSSING.z },
] as const;
