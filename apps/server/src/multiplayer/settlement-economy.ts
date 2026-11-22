import {
  BUILD_PROJECTS, CROP_GROW_MS, CROP_PLOTS, ITEM_DEFINITIONS, ITEM_IDS, OUTLAW_BY_ID, OUTLAW_ROUTE, SHOP_STOCK_LIMIT, WORLD_MINUTE_MS,
  WORK_SOURCES, WORLD_SHOP_BY_ID, type BuildProject, type CropPlot, type CropView,
  type ItemId, type MarketView, type NpcDefinition,
} from "@clash/shared";
import { z } from "zod";
import type { InventoryService, StockChange, StockRow } from "./inventory.js";

type Point = { x: number; z: number };
type Task = { key: string; goal: Point; activity: string; complete: () => void | Promise<void>; duration: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const nonnegative = z.number().int().nonnegative();
const cargoSchema = z.object({ item: z.enum(ITEM_IDS), quantity: nonnegative, shopId: z.string() });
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
const extraction: Record<string, { item: keyof typeof WORK_SOURCES; shopId: string; activity: string }> = {
  "timber-hale": { item: "wood", shopId: "wood-iona", activity: "Chopping timber" },
  "quarry-gwen": { item: "stone", shopId: "quarry-nell", activity: "Breaking slate" },
  "mine-marek": { item: "iron", shopId: "mine-flint", activity: "Mining iron ore" },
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
  "outlaw-bakery": { ingredient: "wheat", product: "blackglass_bread", activity: "Baking flatbread" },
  "outlaw-stew": { ingredient: "cabbage", product: "blackglass_stew", activity: "Cooking stew" },
} as const;

export class SettlementEconomy {
  private state: EconomySave = economySaveSchema.parse({});
  private readonly stock = new Map<string, StockRow>();
  private readonly reservedFields = new Set<string>();
  private readonly effort = new Map<string, { key: string; since: number }>();
  private readonly restUntil = new Map<string, number>();
  private readonly gatheringUntil = new Map<string, number>();
  private readonly pending = new Set<string>();
  private lastBondPulse = 0;
  private dirty = false;

  constructor(private readonly inventory: InventoryService, private readonly shard: number) {}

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
    return { key: `deliver-${cargo.item}`, goal: { x: shop.x + 1.15, z: shop.z + 0.35 }, activity: `Delivering ${ITEM_DEFINITIONS[cargo.item].name}`, duration: 1100, complete: async () => {
      if (this.quantity(shop.id, cargo.item) + cargo.quantity > SHOP_STOCK_LIMIT) {
        delete this.state.cargo[id];
        this.dirty = true;
        return;
      }
      if (!await this.trade([{ shopId: shop.id, itemId: cargo.item, delta: cargo.quantity }])) return;
      delete this.state.cargo[id];
      this.earn(id, offer.sell * cargo.quantity);
    } };
  }

  private forge(id: string, now: number): Task | null {
    const shop = WORLD_SHOP_BY_ID.get(id);
    if (!shop) return null;
    const recipes = [
      { item: "sword", source: "mine-flint", material: "iron", price: 16, amount: 2 },
      { item: "iron_shield", source: "mine-flint", material: "iron", price: 16, amount: 2 },
      { item: "stone_sword", source: "quarry-nell", material: "stone", price: 8, amount: 2 },
      { item: "wooden_sword", source: "wood-iona", material: "wood", price: 8, amount: 2 },
    ] as const;
    const suppliers = id === "outlaw-forge" ? recipes.map((recipe) => ({ ...recipe, source: "outlaw-stone" })) : recipes;
    const recipe = suppliers.find((r) => this.quantity(id, r.item) < 7 && this.purse(id) >= r.price && this.quantity(r.source, r.material) >= r.amount + 2);
    if (!recipe) return null;
    const { item, source, material, price, amount } = recipe;
    return { key: `forge-${item}`, goal: { x: shop.x + 1.55, z: shop.z + 0.3 }, activity: `Forging ${ITEM_DEFINITIONS[item].name}`, duration: 4200, complete: async () => {
      if (!await this.trade([{ shopId: source, itemId: material, delta: -amount, minimum: 2 }, { shopId: id, itemId: item, delta: 1 }])) return;
      this.earn(id, (shop.offers.find((offer) => offer.item === item)?.buy ?? price) - price);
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
    if (stage >= 3) return null;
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
    const source = extraction[id];
    if (source && now >= (this.gatheringUntil.get(id) ?? 0) && this.quantity(source.shopId, source.item) < 42) {
      return { key: source.item, goal: WORK_SOURCES[source.item], activity: source.activity, duration: 2500, complete: () => {
        this.gatheringUntil.set(id, now + 7000);
        const item = source.item === "iron" && Math.floor(now / 20_000) % 5 === 0 && this.quantity(source.shopId, "rare_gem") < 6 ? "rare_gem" : source.item;
        this.state.cargo[id] = { item, quantity: item === "rare_gem" ? 1 : 3 + Math.min(2, Math.floor(level / 4)), shopId: source.shopId };
        this.dirty = true;
      } };
    }
    if (def.job === "smith" || id === "outlaw-forge") return this.forge(id, now);
    if (id === "outlaw-healer") return this.brew(now);
    const meal = meals[id as keyof typeof meals];
    if (meal && this.quantity(id, meal.product) < 12 && this.quantity(id, meal.ingredient) >= 2) {
      const shop = WORLD_SHOP_BY_ID.get(id)!;
      return { key: meal.product, goal: { x: shop.x + 1.1, z: shop.z + 0.5 }, activity: meal.activity, duration: 3_000,
        complete: async () => {
          if (await this.trade([{ shopId: id, itemId: meal.ingredient, delta: -2 }, { shopId: id, itemId: meal.product, delta: 3 }]))
            this.restUntil.set(id, now + 12_000);
        } };
    }
    const project = BUILD_PROJECTS[builders.indexOf(id)];
    if (project) return this.constructionTask(id, project, canBuild);
    const restock = this.restock(id, now);
    if (restock) return restock;
    if (id !== "teacher-elara" && id !== "outlaw-vale") return null;
    const shopId = id === "outlaw-vale" ? "outlaw-produce" : "farmer-ada";
    const shop = WORLD_SHOP_BY_ID.get(shopId)!;
    const produce = shop.offers.find((offer) => offer.buy <= this.purse(id) && this.quantity(shopId, offer.item) > 3);
    if (!produce) return null;
    return { key: `buy-${produce.item}`, goal: { x: shop.x, z: shop.z + 0.9 }, activity: `Buying ${ITEM_DEFINITIONS[produce.item].name}`, duration: 1500, complete: async () => {
      if (!await this.trade([{ shopId, itemId: produce.item, delta: -1, minimum: 2 }])) return;
      this.earn(id, -produce.buy);
      this.restUntil.set(id, now + 65_000);
    } };
  }

  work(def: NpcDefinition, pos: Point, now: number, level: number, canBuild: (project: BuildProject, stage: number) => boolean) {
    const hour = Math.floor(now / (60 * WORLD_MINUTE_MS));
    if (this.state.payHours[def.id] !== hour) {
      this.state.payHours[def.id] = hour;
      this.earn(def.id, 4 + Math.min(level, 4));
    }
    if (now < (this.restUntil.get(def.id) ?? 0) || this.pending.has(def.id)) return null;
    const task = this.task(def, pos, now, level, canBuild);
    if (!task) return null;
    if (distance(pos, task.goal) > 0.75) {
      this.effort.delete(def.id);
      return { goal: task.goal, activity: task.activity };
    }
    const effort = this.effort.get(def.id);
    if (effort?.key !== task.key) this.effort.set(def.id, { key: task.key, since: now });
    else if (now - effort.since >= task.duration) {
      this.effort.delete(def.id);
      this.pending.add(def.id);
      void Promise.resolve(task.complete()).catch(() => { this.restUntil.set(def.id, now + 4000); }).finally(() => { this.pending.delete(def.id); });
    }
    return { goal: task.goal, activity: task.activity };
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
