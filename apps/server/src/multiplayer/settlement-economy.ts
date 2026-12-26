import {
  BUILD_PROJECTS, CROP_GROW_MS, CROP_PLOTS, ITEM_DEFINITIONS, ITEM_IDS, OUTLAW_BY_ID, OUTLAW_ROUTE, SHOP_STOCK_LIMIT, WORLD_MINUTE_MS,
  WORK_SOURCES, WORLD_SHOPS, WORLD_SHOP_BY_ID, hashId, shopAttendantPosition, type BuildProject, type CropPlot, type CropView,
  type HUNTING_GROUNDS, type ItemId, type MarketView, type NpcDefinition,
} from "@clash/shared";
import { z } from "zod";
import type { InventoryService, StockChange, StockRow } from "./inventory.js";
import { HuntingGrounds } from "./npc-hunt.js";

type Point = { x: number; z: number };
type Task = {
  key: string; goal: Point; activity: string; complete: () => void | Promise<void>; duration: number;
  /** what the walk there is called, how close is close enough, and a hurried or careful step */
  approach?: string; reach?: number; pace?: number;
};
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const nonnegative = z.number().int().nonnegative();
const load = { item: z.enum(ITEM_IDS), quantity: nonnegative, shopId: z.string() };
const cargoSchema = z.object({ ...load, game: z.enum(["deer", "rabbit"]).optional(), next: z.object(load).optional() });
export const economySaveSchema = z.object({
  fields: z.record(z.string(), nonnegative).default({}),
  fieldCare: z.record(z.string(), z.enum(["seed", "water"])).default({}),
  stages: z.record(z.string(), nonnegative.max(3)).default({}),
  purses: z.record(z.string(), nonnegative).default({}),
  payHours: z.record(z.string(), nonnegative).default({}),
  cargo: z.record(z.string(), cargoSchema).default({}),
  bonds: z.record(z.string(), nonnegative.max(5)).default({}),
  custody: z.record(z.string(), nonnegative).default({}),
});
type EconomySave = z.infer<typeof economySaveSchema>;
type Cargo = z.infer<typeof cargoSchema>;

const farmers: Record<string, { area: CropPlot["area"]; shopId: string }> = {
  "farm-adela": { area: "west", shopId: "farm-tomas" },
  "farm-leif": { area: "east", shopId: "farm-tomas" },
  "farm-wren": { area: "village", shopId: "farmer-ada" },
};
const extraction: Record<string, { item: ItemId; at: Point; shopId: string; activity: string; amount?: number; limit?: number }> = {
  "timber-hale": { item: "wood", at: WORK_SOURCES.wood, shopId: "wood-iona", activity: "Chopping timber" },
  "quarry-gwen": { item: "stone", at: WORK_SOURCES.stone, shopId: "quarry-nell", activity: "Breaking slate" },
  "mine-marek": { item: "iron", at: WORK_SOURCES.iron, shopId: "mine-flint", activity: "Mining iron ore" },
  "shrine-sage": { item: "healing_potion", at: { x: 172, z: -74 }, shopId: "stall-vendor-3", activity: "Gathering herbs", amount: 1, limit: 12 },
  "homes-rose": { item: "cabbage", at: { x: -104, z: 158 }, shopId: "stall-vendor-7", activity: "Picking garden cabbages", limit: 24 },
};
const hunters: Record<string, keyof typeof HUNTING_GROUNDS> = { "hunter-selene": "woods", "hunter-joss": "woods", "hunter-ewan": "meadow" };
const GAME = { deer: { meat: 4, leather: 2 }, rabbit: { meat: 1, leather: 1 } };
const BUTCHER = "stall-vendor-1", TANNER = "market-mira", MEAT_LIMIT = 24, BOW_RANGE = 11;
/** carriers keep the bazaar stalls filled from the farm, the mine, the quarry and the timber yard */
const hauls: Record<string, readonly { from: string; to: string; item: ItemId }[]> = {
  "caravan-nell": [
    { from: "farm-tomas", to: "stall-vendor-0", item: "wheat" }, { from: "farm-tomas", to: "stall-vendor-7", item: "pumpkin" },
    { from: "farm-tomas", to: "stall-vendor-1", item: "corn" }, { from: "farm-tomas", to: "stall-vendor-0", item: "cabbage" },
  ],
  "harbor-finn": [
    { from: "wood-iona", to: "stall-vendor-5", item: "wood" }, { from: "quarry-nell", to: "stall-vendor-2", item: "stone" },
    { from: "mine-flint", to: "stall-vendor-2", item: "iron" },
  ],
};
const builders = ["builder-mara", "builder-gareth", "builder-elsa"];
const produceImports = (["wheat", "corn", "cabbage", "pumpkin"] as const).map((item) => ({ from: "farm-tomas", item }));
const supplyRoutes: Record<string, readonly { from: string; item: ItemId }[]> = {
  "farmer-ada": produceImports,
  "outlaw-produce": produceImports,
  "outlaw-stone": [{ from: "quarry-nell", item: "stone" }, { from: "mine-flint", item: "iron" }, { from: "mine-flint", item: "rare_gem" }, { from: "wood-iona", item: "wood" }],
  "market-mira": [{ from: "wood-iona", item: "wood" }, { from: "outlaw-healer", item: "healing_potion" }],
  "outlaw-trader": [{ from: "outlaw-stone", item: "rare_gem" }],
  "outlaw-bakery": [{ from: "outlaw-produce", item: "wheat" }, { from: "outlaw-produce", item: "corn" }],
  "outlaw-stew": [{ from: "outlaw-produce", item: "cabbage" }, { from: "outlaw-produce", item: "pumpkin" }],
  "outlaw-armourer": [{ from: "outlaw-forge", item: "iron_shield" }, { from: "outlaw-forge", item: "leather_tunic" }, { from: "outlaw-forge", item: "chest_armor" }],
  "outlaw-inn": [{ from: "outlaw-stew", item: "blackglass_stew" }, { from: "outlaw-bakery", item: "blackglass_bread" }, { from: "outlaw-healer", item: "healing_potion" }],
};
const meals = {
  "outlaw-bakery": { ingredient: "wheat", product: "blackglass_bread", activity: "Baking flatbread", keep: 0 },
  "outlaw-stew": { ingredient: "cabbage", product: "blackglass_stew", activity: "Cooking stew", keep: 0 },
  // some fresh game stays on the counter for customers
  [BUTCHER]: { ingredient: "raw_meat", product: "blackglass_stew", activity: "Roasting game stew", keep: 2 },
} as const;
const FOOD: readonly ItemId[] = ["blackglass_stew", "blackglass_bread", "corn", "pumpkin", "cabbage", "wheat"];
const kitchens = WORLD_SHOPS.filter((shop) => shop.offers.some((offer) => FOOD.includes(offer.item)));
const DAY = 1440 * WORLD_MINUTE_MS;
/** what wears out in each line of work, bought new from a smith or a stall every other day */
const GEAR: Partial<Record<NpcDefinition["job"], readonly ItemId[]>> = {
  warrior: ["sword", "leather_tunic", "iron_shield"], hunter: ["leather_tunic", "leather_satchel"], merchant: ["leather_satchel", "leather_tunic"],
  woodcutter: ["leather_tunic"], stonebreaker: ["leather_tunic"], miner: ["leather_tunic"], builder: ["leather_tunic"],
};
/** where a customer stands: before a stall's counter, beside a shop's */
const customerSpot = (shop: (typeof WORLD_SHOPS)[number]) => shop.stall ? { x: shop.x, z: shop.z } : { x: shop.x, z: shop.z + 0.9 };
const deliverySpot = (shop: (typeof WORLD_SHOPS)[number]) => shop.stall ? { x: shop.x, z: shop.z } : { x: shop.x + 1.15, z: shop.z + 0.35 };

export class SettlementEconomy {
  private state: EconomySave = economySaveSchema.parse({});
  private readonly stock = new Map<string, StockRow>();
  private readonly reservedFields = new Set<string>();
  private readonly effort = new Map<string, { key: string; since: number }>();
  private readonly restUntil = new Map<string, number>();
  private readonly gatheringUntil = new Map<string, number>();
  private readonly pending = new Set<string>();
  private readonly hungryAt = new Map<string, number>();
  private readonly outingAt = new Map<string, number>();
  private meatSoldAt = 0;
  private now = 0;
  private lastBondPulse = 0;
  private dirty = false;

  private readonly game: HuntingGrounds;
  constructor(private readonly inventory: InventoryService, private readonly shard: number, random?: () => number) { this.game = new HuntingGrounds(random); }

  tick(now: number, dt: number, walkers: readonly Point[]) { this.now = now; this.game.tick(now, dt, walkers); }
  animals(point: Point) { return this.game.view(point); }

  async open() { this.applyStock(await this.inventory.openMarket(this.shard)); }
  load(state: EconomySave | undefined) { if (state) this.state = structuredClone(state); }
  save() { return structuredClone(this.state); }
  takeChanged() { const changed = this.dirty; this.dirty = false; return changed; }
  private stockKey(shopId: string, itemId: string) { return `${shopId}/${itemId}`; }
  private quantity(shopId: string, item: ItemId) { return this.stock.get(this.stockKey(shopId, item))?.quantity ?? 0; }
  applyStock(rows: readonly StockRow[]) {
    for (const row of rows) {
      const key = this.stockKey(row.shopId, row.itemId);
      if (row.revision >= (this.stock.get(key)?.revision ?? 0)) this.stock.set(key, row);
    }
  }

  market(point: Point): MarketView {
    const view: MarketView = {};
    for (const shop of WORLD_SHOP_BY_ID.values()) {
      if (distance(shop, point) > 38) continue;
      view[shop.id] = Object.fromEntries(shop.offers.map((offer) => [offer.item, this.quantity(shop.id, offer.item)]));
    }
    return view;
  }

  construction() { return { ...this.state.stages }; }
  private readyAt(plot: CropPlot) { return this.state.fields[plot.id] ?? 0; }
  crops(point: Point, now: number): CropView[] {
    return CROP_PLOTS.filter((plot) => distance(plot, point) < 90).map((plot) => {
      const readyAt = this.readyAt(plot), fraction = 1 - (readyAt - now) / CROP_GROW_MS;
      const care = this.state.fieldCare[plot.id];
      const stage = care === "seed" ? 0 : now >= readyAt ? 3 : fraction < 0.12 ? 0 : fraction < 0.56 ? 1 : 2;
      return { id: plot.id, crop: plot.crop, x: plot.x, z: plot.z, readyAt, stage, care: care === "water" && stage === 3 ? undefined : care };
    });
  }

  plant(now: number) {
    // Existing saves start with a staggered first planting so there is always something to harvest.
    for (const [index, plot] of CROP_PLOTS.entries()) {
      if (this.state.fields[plot.id] !== undefined) continue;
      this.state.fields[plot.id] = now + (index % 3) * 28_000;
      this.dirty = true;
    }
  }

  reserveCrop(plot: CropPlot, now: number) {
    const cycle = this.readyAt(plot);
    if (this.state.fieldCare[plot.id] === "seed" || now < cycle || this.reservedFields.has(plot.id)) return null;
    this.reservedFields.add(plot.id);
    return cycle;
  }
  releaseCrop(plot: CropPlot, harvestedAt?: number) {
    this.reservedFields.delete(plot.id);
    if (harvestedAt === undefined) return;
    this.state.fields[plot.id] = harvestedAt;
    this.state.fieldCare[plot.id] = "seed";
    this.dirty = true;
  }

  careForCrop(plot: CropPlot, care: "seed" | "water", now: number) {
    if (this.state.fieldCare[plot.id] !== care || this.reservedFields.has(plot.id)) return false;
    if (care === "seed") {
      this.state.fieldCare[plot.id] = "water";
      this.state.fields[plot.id] = now + CROP_GROW_MS;
    } else {
      if (this.readyAt(plot) <= now) return false;
      delete this.state.fieldCare[plot.id];
      this.state.fields[plot.id] = Math.max(now + 35_000, this.readyAt(plot) - 38_000);
    }
    this.dirty = true;
    return true;
  }

  private purse(id: string) { return this.state.purses[id] ?? (id.startsWith("builder-") ? 230 : id.startsWith("craft-") || id.startsWith("smith-") ? 70 : 18); }
  private earn(id: string, amount: number) {
    this.state.purses[id] = Math.max(0, Math.min(500, this.purse(id) + amount));
    this.dirty = true;
  }
  private async trade(changes: StockChange[]) {
    const rows = await this.inventory.supplyMarket(this.shard, changes);
    if (!rows) return false;
    this.applyStock(rows);
    return true;
  }

  private delivery(id: string, cargo: Cargo): Task {
    const shop = WORLD_SHOP_BY_ID.get(cargo.shopId)!;
    const offer = shop.offers.find((entry) => entry.item === cargo.item)!;
    const unload = () => {
      if (cargo.next) this.state.cargo[id] = cargo.next;
      else delete this.state.cargo[id];
      this.dirty = true;
    };
    return { key: `deliver-${cargo.item}`, goal: deliverySpot(shop), reach: shop.stall ? 1.6 : undefined, activity: `Delivering ${ITEM_DEFINITIONS[cargo.item].name}`, duration: 1100, complete: async () => {
      if (this.quantity(shop.id, cargo.item) + cargo.quantity > SHOP_STOCK_LIMIT) { unload(); return; }
      if (!await this.trade([{ shopId: shop.id, itemId: cargo.item, delta: cargo.quantity }])) return;
      unload();
      if (cargo.item === "raw_meat") this.meatSoldAt = this.now;
      this.earn(id, offer.sell * cargo.quantity);
    } };
  }

  private hunt(id: string, pos: Point, now: number, level: number): Task | null {
    if (this.quantity(BUTCHER, "raw_meat") >= MEAT_LIMIT) return null;
    const prey = this.game.claim(id, hunters[id]!, pos, now);
    if (!prey) return null;
    const { species } = prey, goal = { x: prey.x, z: prey.z };
    if (prey.state === "down") return { key: `bind-${prey.id}`, goal, reach: 1, approach: `Fetching the ${species}`, activity: `Binding the ${species}`, duration: 2600, complete: () => {
      if (!this.game.take(prey.id, now)) return;
      this.state.cargo[id] = { item: "raw_meat", quantity: GAME[species].meat, shopId: BUTCHER, game: species, next: { item: "leather", quantity: GAME[species].leather, shopId: TANNER } };
      this.dirty = true;
    } };
    const far = distance(pos, prey), range = this.effort.get(id)?.key === `aim-${prey.id}` ? BOW_RANGE + 2 : BOW_RANGE;
    if (far <= range) this.game.still(prey.id, now);
    return { key: `aim-${prey.id}`, goal, reach: range, pace: far < 25 ? 1.2 : undefined, approach: `Stalking a ${species}`, activity: `Aiming at a ${species}`, duration: 1600,
      complete: () => this.game.loose(prey.id, pos, now, level) };
  }

  private haul(id: string): Task | null {
    const route = hauls[id]?.find(({ from, to, item }) =>
      this.quantity(to, item) < WORLD_SHOP_BY_ID.get(to)!.offers.find((entry) => entry.item === item)!.openingStock + 6 && this.quantity(from, item) >= 8);
    if (!route) return null;
    const { from, to, item } = route, shop = WORLD_SHOP_BY_ID.get(from)!;
    const price = shop.offers.find((entry) => entry.item === item)!.sell * 3;
    if (this.purse(id) < price) return null;
    const name = ITEM_DEFINITIONS[item].name;
    return { key: `load-${item}`, goal: deliverySpot(shop), approach: `Collecting ${name}`, activity: `Loading ${name}`, duration: 2000, complete: async () => {
      if (!await this.trade([{ shopId: from, itemId: item, delta: -3, minimum: 5 }])) return;
      this.earn(id, -price);
      this.earn(from, price);
      this.state.cargo[id] = { item, quantity: 3, shopId: to };
    } };
  }

  /** townsfolk buy their own food, so what is grown, hunted and cooked gets eaten */
  private meal(def: NpcDefinition, now: number): Task | null {
    const { id } = def;
    if (WORLD_SHOP_BY_ID.has(id)) return null;
    const regular = id === "teacher-elara" || id === "outlaw-vale";
    const hungry = this.hungryAt.get(id) ?? (regular ? 0 : now + 30_000 + hashId(id) % 210_000);
    this.hungryAt.set(id, hungry);
    if (now < hungry) return null;
    const lawless = OUTLAW_BY_ID.has(id);
    let best: { shop: (typeof WORLD_SHOPS)[number]; item: ItemId; far: number } | undefined;
    for (const shop of kitchens) {
      const far = distance(def, shop);
      if (!!shop.outlaw !== lawless || far > 48 || (best && far > best.far)) continue;
      // whatever the counter holds most of, so no crop piles up unsold
      const item = FOOD.filter((food) => this.quantity(shop.id, food) > 3 && (shop.offers.find((offer) => offer.item === food)?.buy ?? Infinity) <= this.purse(id))
        .sort((a, b) => this.quantity(shop.id, b) - this.quantity(shop.id, a))[0];
      if (item) best = { shop, item, far };
    }
    if (!best) { this.hungryAt.set(id, now + 60_000); return null; }
    return this.purchase(id, best.shop, best.item, (bought) => this.hungryAt.set(id, now + (!bought ? 30_000 : regular ? 65_000 : 240_000 + hashId(id) % 60_000)));
  }

  /** up to three times a day a walk to the bazaar for Clara's stew, and now and then new gear for the job */
  private outing(def: NpcDefinition, now: number): Task | null {
    const { id } = def;
    if (WORLD_SHOP_BY_ID.has(id) || OUTLAW_BY_ID.has(id)) return null;
    const gear = GEAR[def.job], seed = hashId(id);
    for (const [errand, items, every] of [["gear", gear && [gear[(Math.floor(now / DAY / 2) + seed) % gear.length]!], DAY * 2], ["stew", ["blackglass_stew"], DAY / 3]] as const) {
      if (!items) continue;
      const key = `${id}/${errand}`, due = this.outingAt.get(key) ?? now + seed % (every / 2);
      this.outingAt.set(key, due);
      if (now < due) continue;
      const item = items[0]!, shop = WORLD_SHOPS.filter((entry) => !entry.outlaw && distance(def, entry) < 240 && this.quantity(entry.id, item) > 3 &&
        (entry.offers.find((offer) => offer.item === item)?.buy ?? Infinity) <= this.purse(id)).sort((a, b) => distance(def, a) - distance(def, b))[0];
      if (shop) return this.purchase(id, shop, item, (bought) => this.outingAt.set(key, now + (bought ? every : 30_000)));
      this.outingAt.set(key, now + 60_000);
    }
    return null;
  }

  private purchase(id: string, shop: (typeof WORLD_SHOPS)[number], item: ItemId, done: (bought: boolean) => void): Task {
    const price = shop.offers.find((offer) => offer.item === item)!.buy, name = ITEM_DEFINITIONS[item].name;
    return { key: `buy-${item}`, goal: customerSpot(shop), reach: shop.stall ? 1.6 : 1.2, approach: `Off to buy ${name}`, activity: `Buying ${name}`, duration: 1500, complete: async () => {
      if (!await this.trade([{ shopId: shop.id, itemId: item, delta: -1, minimum: 2 }])) { done(false); return; }
      this.earn(id, -price);
      this.earn(shop.id, price);
      done(true);
    } };
  }

  /** what people have to talk about */
  news(): string[] {
    const news: string[] = [], short = (shopId: string, item: ItemId) => this.quantity(shopId, item) < 4;
    if (this.meatSoldAt && this.now - this.meatSoldAt < 6 * 60_000) news.push("Fresh venison at the Hearth Oven.");
    if (!short(BUTCHER, "blackglass_stew")) news.push("Clara has a pot of stew on.");
    if (short(BUTCHER, "raw_meat")) news.push("The hunters are late with the meat.");
    if (short("mine-flint", "iron")) news.push("Iron is short this week.");
    if (short("wood-iona", "wood")) news.push("The timber yard is nearly bare.");
    if (short(TANNER, "leather")) news.push("Mira is asking for more leather.");
    if (!short(TANNER, "leather")) news.push("Good leather at Mira's, I hear.");
    for (const project of BUILD_PROJECTS) {
      const stage = this.state.stages[project.id] ?? 0;
      news.push(stage >= 3 ? `The ${project.name} is finished at last.` : stage > 0 ? `The ${project.name} is coming along.` : `They mean to build a ${project.name}.`);
    }
    return news;
  }

  private forge(id: string, now: number): Task | null {
    const shop = WORLD_SHOP_BY_ID.get(id);
    if (!shop) return null;
    const recipes: readonly { item: ItemId; source: string; material: ItemId; price: number; amount: number; limit?: number }[] = id === TANNER ? [
      { item: "leather_satchel", source: TANNER, material: "leather", price: 24, amount: 3, limit: 4 },
    ] : [
      { item: "leather_tunic", source: TANNER, material: "leather", price: 18, amount: 2 },
      { item: "sword", source: "mine-flint", material: "iron", price: 16, amount: 2 },
      { item: "iron_shield", source: "mine-flint", material: "iron", price: 16, amount: 2 },
      { item: "stone_sword", source: "quarry-nell", material: "stone", price: 8, amount: 2 },
      { item: "wooden_sword", source: "wood-iona", material: "wood", price: 8, amount: 2 },
    ];
    const suppliers = id === "outlaw-forge" ? recipes.map((recipe) => recipe.material === "leather" ? recipe : { ...recipe, source: "outlaw-stone" }) : recipes;
    const recipe = suppliers.find((r) => this.quantity(id, r.item) < (r.limit ?? 7) && this.purse(id) >= r.price && this.quantity(r.source, r.material) >= r.amount + 2);
    if (!recipe) return null;
    const { item, source, material, price, amount } = recipe;
    return { key: `forge-${item}`, goal: { x: shop.x + 1.55, z: shop.z + 0.3 }, activity: `${material === "leather" ? "Stitching" : "Forging"} ${ITEM_DEFINITIONS[item].name}`, duration: 4200, complete: async () => {
      if (!await this.trade([{ shopId: source, itemId: material, delta: -amount, minimum: 2 }, { shopId: id, itemId: item, delta: 1 }])) return;
      this.earn(id, (shop.offers.find((offer) => offer.item === item)?.buy ?? price) - price);
      if (source !== id) this.earn(source, price);
      this.restUntil.set(id, now + 18_000);
    } };
  }

  private restock(id: string, now: number): Task | null {
    const routes = supplyRoutes[id], shop = WORLD_SHOP_BY_ID.get(id);
    if (!routes || !shop) return null;
    const route = routes.find(({ from, item }) => this.quantity(id, item) < 6 && this.quantity(from, item) >= 8);
    if (!route) return null;
    const { from, item } = route;
    const unitPrice = WORLD_SHOP_BY_ID.get(from)!.offers.find((entry) => entry.item === item)!.sell;
    const quantity = Math.min(3, Math.floor(this.purse(id) / unitPrice));
    if (!quantity) return null;
    return { key: `restock-${item}`, goal: { x: shop.x + 1.1, z: shop.z + 1.3 }, activity: `Restocking ${ITEM_DEFINITIONS[item].name}`, duration: 2200, complete: async () => {
      if (!await this.trade([{ shopId: from, itemId: item, delta: -quantity, minimum: 5 }, { shopId: id, itemId: item, delta: quantity }])) return;
      this.earn(id, -unitPrice * quantity);
      this.restUntil.set(id, now + 22_000);
    } };
  }

  private brew(now: number): Task | null {
    const id = "outlaw-healer", shop = WORLD_SHOP_BY_ID.get(id)!;
    if (this.quantity(id, "healing_potion") >= 8 || this.quantity("outlaw-produce", "cabbage") < 4 || this.purse(id) < 2) return null;
    return { key: "brew-healing", goal: { x: shop.x + 1.1, z: shop.z + 1.3 }, activity: "Brewing healing potions", duration: 3600, complete: async () => {
      if (!await this.trade([{ shopId: "outlaw-produce", itemId: "cabbage", delta: -1, minimum: 3 }, { shopId: id, itemId: "healing_potion", delta: 2 }])) return;
      this.earn(id, -2);
      this.restUntil.set(id, now + 19_000);
    } };
  }

  private constructionTask(id: string, project: BuildProject, canBuild: (project: BuildProject, stage: number) => boolean): Task | null {
    const stage = this.state.stages[project.id] ?? 0;
    if (stage >= 3) return this.upkeep(id, project);
    const wood = Math.floor(project.wood * (stage + 1) / 3) - Math.floor(project.wood * stage / 3);
    const stone = Math.floor(project.stone * (stage + 1) / 3) - Math.floor(project.stone * stage / 3);
    const price = (wood + stone) * 4;
    if (this.quantity("wood-iona", "wood") < wood + 2 || this.quantity("quarry-nell", "stone") < stone + 2 || this.purse(id) < price) return null;
    return { key: `${project.id}-${stage}`, goal: { x: project.x, z: project.z + 4.5 }, activity: `Building ${project.name}`, duration: 5500, complete: async () => {
      if (!canBuild(project, stage + 1)) return;
      if (!await this.trade([{ shopId: "wood-iona", itemId: "wood", delta: -wood, minimum: 2 }, { shopId: "quarry-nell", itemId: "stone", delta: -stone, minimum: 2 }])) return;
      this.state.stages[project.id] = stage + 1;
      this.earn(id, -price);
    } };
  }

  /** a finished building still needs a plank and a stone now and then */
  private upkeep(id: string, project: BuildProject): Task | null {
    if (this.quantity("wood-iona", "wood") < 8 || this.quantity("quarry-nell", "stone") < 8 || this.purse(id) < 8) return null;
    return { key: `mend-${project.id}`, goal: { x: project.x, z: project.z + 4.5 }, activity: `Mending ${project.name}`, duration: 9000, complete: async () => {
      if (!await this.trade([{ shopId: "wood-iona", itemId: "wood", delta: -1, minimum: 6 }, { shopId: "quarry-nell", itemId: "stone", delta: -1, minimum: 6 }])) return;
      this.earn(id, -8);
      this.restUntil.set(id, this.now + 60_000);
    } };
  }

  private task(def: NpcDefinition, pos: Point, now: number, level: number, canBuild: (project: BuildProject, stage: number) => boolean): Task | null {
    const { id } = def, load = this.state.cargo[id];
    if (load) return this.delivery(id, load);
    const farmer = farmers[id];
    if (farmer) {
      const plot = CROP_PLOTS.filter((field) => {
        if (field.area !== farmer.area || this.reservedFields.has(field.id)) return false;
        if (this.state.fieldCare[field.id] === "seed" || (this.state.fieldCare[field.id] === "water" && now < this.readyAt(field))) return true;
        return now >= this.readyAt(field) && this.quantity(farmer.shopId, field.crop) < 35;
      })
        .sort((a, b) => distance(pos, a) - distance(pos, b))[0];
      if (!plot) return null;
      const care = this.state.fieldCare[plot.id];
      if (care === "seed" || (care === "water" && now < this.readyAt(plot))) {
        return { key: `${care}-${plot.id}`, goal: plot, activity: `${care === "seed" ? "Sowing" : "Watering"} ${plot.crop}`,
          duration: 2100, complete: () => { this.careForCrop(plot, care, now); } };
      }
      return { key: `harvest-${plot.id}`, goal: plot, activity: `Cutting ${plot.crop}`, duration: 2100, complete: () => {
        if (this.reserveCrop(plot, now) === null) return;
        this.releaseCrop(plot, now);
        this.state.cargo[id] = { item: plot.crop, quantity: plot.quantity + Math.min(2, Math.floor(level / 3)), shopId: farmer.shopId };
      } };
    }
    if (hunters[id]) {
      const prey = this.hunt(id, pos, now, level);
      if (prey) return prey;
    }
    const source = extraction[id];
    if (source && now >= (this.gatheringUntil.get(id) ?? 0) && this.quantity(source.shopId, source.item) < (source.limit ?? 42)) {
      return { key: source.item, goal: source.at, activity: source.activity, duration: 2500, complete: () => {
        this.gatheringUntil.set(id, now + 7000);
        const item = source.item === "iron" && Math.floor(now / 20_000) % 5 === 0 && this.quantity(source.shopId, "rare_gem") < 6 ? "rare_gem" : source.item;
        this.state.cargo[id] = { item, quantity: item === "rare_gem" ? 1 : source.amount ?? 3 + Math.min(2, Math.floor(level / 4)), shopId: source.shopId };
        this.dirty = true;
      } };
    }
    if (def.job === "smith" || id === "outlaw-forge" || id === TANNER) {
      const forged = this.forge(id, now);
      if (forged || id !== TANNER) return forged;
    }
    if (id === "outlaw-healer") return this.brew(now);
    const meal = meals[id as keyof typeof meals];
    if (meal && this.quantity(id, meal.product) < 12 && this.quantity(id, meal.ingredient) >= 2 + meal.keep) {
      const shop = WORLD_SHOP_BY_ID.get(id)!;
      return { key: meal.product, goal: shop.stall ? shopAttendantPosition(shop) : { x: shop.x + 1.1, z: shop.z + 0.5 }, activity: meal.activity, duration: 3_000,
        complete: async () => {
          if (await this.trade([{ shopId: id, itemId: meal.ingredient, delta: -2 }, { shopId: id, itemId: meal.product, delta: 3 }]))
            this.restUntil.set(id, now + 12_000);
        } };
    }
    const project = BUILD_PROJECTS[builders.indexOf(id)];
    if (project) return this.outing(def, now) ?? this.constructionTask(id, project, canBuild) ?? this.meal(def, now);
    return this.outing(def, now) ?? this.haul(id) ?? this.restock(id, now) ?? this.meal(def, now);
  }

  work(def: NpcDefinition, pos: Point, now: number, level: number, canBuild: (project: BuildProject, stage: number) => boolean) {
    const hour = Math.floor(now / (60 * WORLD_MINUTE_MS));
    if (this.state.payHours[def.id] !== hour) {
      this.state.payHours[def.id] = hour;
      this.earn(def.id, 4 + Math.min(level, 4));
    }
    if (now < (this.restUntil.get(def.id) ?? 0) || this.pending.has(def.id)) return null;
    const task = this.task(def, pos, now, level, canBuild);
    // with nothing to do, look again in half a second rather than every tick
    if (!task) { this.restUntil.set(def.id, now + 500); return null; }
    const { pace, reach = 0.75 } = task, cargo = this.state.cargo[def.id], carrying = cargo?.game ?? cargo?.item;
    if (distance(pos, task.goal) > reach) {
      this.effort.delete(def.id);
      return { goal: task.goal, activity: task.approach ?? task.activity, pace, carrying };
    }
    const effort = this.effort.get(def.id);
    if (effort?.key !== task.key) this.effort.set(def.id, { key: task.key, since: now });
    else if (now - effort.since >= task.duration) {
      this.effort.delete(def.id);
      this.pending.add(def.id);
      void Promise.resolve(task.complete()).catch(() => { this.restUntil.set(def.id, now + 4000); }).finally(() => { this.pending.delete(def.id); });
    }
    // whoever is close enough stands still and looks at the work
    return { goal: reach > 0.75 ? { x: pos.x, z: pos.z } : task.goal, activity: task.activity, face: reach > 0.75 ? task.goal : undefined, carrying };
  }

  custody(id: string) { return this.state.custody[id] ?? 0; }
  detain(id: string, until: number) { this.state.custody[id] = until; this.dirty = true; }
  release(id: string) { delete this.state.custody[id]; this.dirty = true; }
  bond(a: string, b: string) { return this.state.bonds[[a, b].sort().join("/")] ?? 0; }

  bondNearby(now: number, outlaws: readonly (Point & { id: string })[]) {
    if (now < this.lastBondPulse + 5000) return;
    this.lastBondPulse = now;
    for (const [i, a] of outlaws.entries()) for (const b of outlaws.slice(i + 1)) {
      if (OUTLAW_BY_ID.get(a.id)?.gang !== OUTLAW_BY_ID.get(b.id)?.gang || distance(a, b) > 16 || this.bond(a.id, b.id) >= 5) continue;
      this.state.bonds[[a.id, b.id].sort().join("/")] = this.bond(a.id, b.id) + 1;
      this.dirty = true;
    }
  }

  outlawGoal(id: string, now: number): Point | undefined {
    const outlaw = OUTLAW_BY_ID.get(id);
    if (!outlaw?.route) return undefined;
    const offset = id === "outlaw-rook" ? 0 : id === "outlaw-nyra" ? 31_000 : 68_000;
    const phase = (now + offset) % 158_000;
    if (phase < 24_000) return OUTLAW_ROUTE[0];
    if (phase < 44_000) return OUTLAW_ROUTE[1];
    if (phase < 64_000) return OUTLAW_ROUTE[2];
    if (phase < 90_000) return OUTLAW_ROUTE[1];
    if (phase < 115_000) return OUTLAW_ROUTE[0];
    return { x: outlaw.x, z: outlaw.z };
  }
}
