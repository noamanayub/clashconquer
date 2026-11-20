import { OUTLAW_CROSSING, OUTLAW_WARD, type LandmarkBox } from "./hub.ts";
import type { ItemId } from "./inventory.ts";

type Point = { x: number; z: number };
export const SHADOW_ALLOWANCE = 16;
export const SHOP_STOCK_LIMIT = 80;

type ShopOffer = { item: ItemId; buy: number; sell: number; openingStock: number };
type Shop = Point & { id: string; name: string; color: string; offers: readonly ShopOffer[]; outlaw?: boolean };
const offer = (item: ItemId, buy: number, sell: number, openingStock: number): ShopOffer => ({ item, buy, sell, openingStock });
const produce = [offer("wheat", 4, 2, 16), offer("corn", 5, 2, 12), offer("cabbage", 5, 2, 12), offer("pumpkin", 7, 3, 8)];
const stone = [offer("stone", 4, 2, 18), offer("iron", 8, 4, 9), offer("rare_gem", 25, 13, 2)];
const arms = [offer("wooden_sword", 11, 5, 5), offer("stone_sword", 18, 8, 4), offer("sword", 32, 16, 4), offer("iron_shield", 29, 14, 3), offer("leather_tunic", 23, 10, 4), offer("chest_armor", 58, 26, 2)];
const remedies = [offer("healing_potion", 10, 4, 8), offer("fire_potion", 26, 12, 3), offer("poison_potion", 22, 10, 3)];

export const WORLD_SHOPS: readonly Shop[] = [
  { id: "farmer-ada", name: "Wheatley Produce", x: 5, z: 17, color: "#819353", offers: produce },
  { id: "farm-tomas", name: "Golden Acre Farmstand", x: 106, z: 70, color: "#a88d52", offers: produce },
  { id: "quarry-nell", name: "Slatefall Stoneworks", x: -107, z: 255, color: "#8a8797", offers: stone },
  { id: "mine-flint", name: "Deepstone Ore Exchange", x: 182, z: -164, color: "#7c716a", offers: stone },
  { id: "wood-iona", name: "Iona’s Timber Yard", x: -109, z: 58, color: "#837655", offers: [offer("wood", 4, 2, 22)] },
  { id: "smith-borin", name: "Ironhand Forge", x: -6, z: 20, color: "#9b594b", offers: arms },
  { id: "craft-doran", name: "Emberforge Weapons", x: -182, z: 71, color: "#a76644", offers: arms },
  { id: "market-mira", name: "Goldleaf Outfitters", x: -110, z: 38, color: "#928250", offers: [offer("healing_potion", 10, 4, 7), offer("wood", 5, 2, 15), offer("leather_satchel", 62, 26, 3)] },
  { id: "outlaw-produce", name: "Blackglass Provisions", x: OUTLAW_WARD.x - 16, z: OUTLAW_WARD.z - 12, color: "#929359", offers: produce, outlaw: true },
  { id: "outlaw-stone", name: "Unmarked Materials", x: OUTLAW_WARD.x - 18, z: OUTLAW_WARD.z + 11, color: "#656784", offers: [...stone, offer("wood", 7, 3, 12)], outlaw: true },
  { id: "outlaw-forge", name: "The Ragged Blade", x: OUTLAW_WARD.x + 16, z: OUTLAW_WARD.z - 12, color: "#964c40", offers: [...arms, offer("gem_sword", 83, 35, 1)], outlaw: true },
  { id: "outlaw-healer", name: "Nightglass Tinctures", x: OUTLAW_WARD.x + 18, z: OUTLAW_WARD.z + 11, color: "#756780", offers: remedies, outlaw: true },
  { id: "outlaw-trader", name: "Sable’s Fence", x: OUTLAW_WARD.x + 7, z: OUTLAW_WARD.z + 25, color: "#a37a4d", offers: [offer("leather_satchel", 64, 28, 3), offer("treasure_key", 45, 20, 2), offer("rare_gem", 31, 14, 4)], outlaw: true },
];
export const WORLD_SHOP_BY_ID = new Map(WORLD_SHOPS.map((shop) => [shop.id, shop]));

export type CropKind = "wheat" | "corn" | "cabbage" | "pumpkin";
export const CROP_GROW_MS = 145_000;
export const CROP_PLOTS = (["wheat", "corn", "cabbage", "pumpkin"] as const).flatMap((crop, row) => [0, 1, 2].map((column) => {
  const x = 99 + column * 10 + (column > 0 ? 7 : 0), z = 85 + row * 6;
  return { id: `acre-${row}-${column}`, crop, x, z, x0: x - 3, x1: x + 3, z0: z - 2.35, z1: z + 2.35, quantity: crop === "pumpkin" ? 2 : 3 };
}));
export type CropPlot = (typeof CROP_PLOTS)[number];
export const CROP_BY_ID = new Map(CROP_PLOTS.map((plot) => [plot.id, plot]));
export function nearbyCrop(point: Point & { y: number }, plots: readonly CropView[]) {
  if (point.y > 2.3) return undefined;
  return plots.find((plot) => Math.hypot(plot.x - point.x, plot.z - point.z) < 3);
}
export type CropView = Pick<CropPlot, "id" | "crop" | "x" | "z"> & { readyAt: number; stage: 0 | 1 | 2 | 3 };
export type MarketView = Record<string, Record<string, number>>;
export type ConstructionView = Record<string, number>;

export const WORK_SOURCES = {
  wood: { x: -104, z: 62 }, stone: { x: -106, z: 265 }, iron: { x: 186, z: -160 },
} as const;
export const BUILD_PROJECTS = [
  { id: "acre-granary", name: "Golden Acre Granary", x: 125, z: 115, wood: 9, stone: 6, color: "#9a673f" },
  { id: "quarry-depot", name: "Slatefall Supply Depot", x: -97, z: 272, wood: 12, stone: 10, color: "#786749" },
  { id: "guild-warehouse", name: "Guild Trade Warehouse", x: -97, z: -89, wood: 16, stone: 13, color: "#74624f" },
] as const;
export type BuildProject = (typeof BUILD_PROJECTS)[number];

export function shopBoxes(shop: Shop): LandmarkBox[] {
  const ox = shop.x, oz = shop.z;
  return [
    { x: ox, y: 0.47, z: oz - 1.7, w: 3.8, h: 0.94, d: 0.9, color: "#74503a" },
    ...[-1.95, 1.95].map((x) => ({ x: ox + x, y: 1.38, z: oz - 2.2, w: 0.16, h: 2.76, d: 0.16, color: "#755941" })),
    { x: ox, y: 2.7, z: oz - 1.6, w: 4.25, h: 0.22, d: 2.7, color: shop.color },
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
  { id: "outlaw-rook", name: "Rook Mourn", x: OUTLAW_WARD.x - 7, z: OUTLAW_WARD.z + 4, route: true, gang: "Ash Knives" },
  { id: "outlaw-nyra", name: "Nyra Blackstep", x: OUTLAW_WARD.x - 5, z: OUTLAW_WARD.z + 7, route: true, gang: "Ash Knives" },
  { id: "outlaw-kest", name: "Kest Flintlock", x: OUTLAW_WARD.x + 9, z: OUTLAW_WARD.z - 3, route: true, gang: "Crow Pact" },
  { id: "outlaw-vale", name: "Vale Wren", x: OUTLAW_WARD.x + 12, z: OUTLAW_WARD.z - 5, route: false, gang: "Crow Pact" },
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
