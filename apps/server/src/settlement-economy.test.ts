import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { BUILD_PROJECTS, CROP_GROW_MS, CROP_PLOTS, NPC_ROSTER, SHADOW_ALLOWANCE, WORLD_SHOPS, WORLD_SHOP_BY_ID } from "@clash/shared";
import { PrismaClient } from "../generated/prisma/client.js";
import { InventoryService, type StockChange, type StockRow } from "./multiplayer/inventory.js";
import { SettlementEconomy } from "./multiplayer/settlement-economy.js";

test("growing fields share one harvest and NPC work delivers goods and constructs a building", async () => {
  const stock = new Map<string, StockRow>();
  for (const shop of WORLD_SHOPS) for (const offer of shop.offers)
    stock.set(`${shop.id}/${offer.item}`, { shopId: shop.id, itemId: offer.item, quantity: offer.openingStock, revision: 0 });
  stock.get("outlaw-produce/wheat")!.quantity = 1;
  const inventory = {
    openMarket: async () => [...stock.values()],
    supplyMarket: async (_shard: number, changes: StockChange[]) => changes.map((change) => {
      const key = `${change.shopId}/${change.itemId}`, row = stock.get(key)!;
      const updated = { ...row, quantity: row.quantity + change.delta, revision: row.revision + 1 };
      stock.set(key, updated);
      return updated;
    }),
  } as unknown as InventoryService;
  const sim = new SettlementEconomy(inventory, 1);
  await sim.open();
  const now = 100_000, plot = CROP_PLOTS[0], farmer = NPC_ROSTER.find(({ id }) => id === "farm-adela")!;
  const stall = WORLD_SHOP_BY_ID.get("farm-tomas")!;
  sim.plant(now);
  assert.equal(sim.crops(plot, now).find((field) => field.id === plot.id)?.stage, 3);
  assert.equal(sim.reserveCrop(plot, now), now);
  assert.equal(sim.reserveCrop(plot, now), null);
  sim.releaseCrop(plot);
  const canBuild = () => true;
  sim.work(farmer, plot, now, 1, canBuild);
  sim.work(farmer, plot, now + 2200, 1, canBuild);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(sim.crops(plot, now + 2200).find((field) => field.id === plot.id)?.stage, 0);
  assert.equal(sim.crops(plot, now + 2200 + CROP_GROW_MS).find((field) => field.id === plot.id)?.stage, 3);
  const delivery = { x: stall.x + 1.15, z: stall.z + 0.35 };
  sim.work(farmer, delivery, now + 2400, 1, canBuild);
  sim.work(farmer, delivery, now + 3600, 1, canBuild);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(sim.market(stall)[stall.id].wheat, 16 + plot.quantity);

  const builder = NPC_ROSTER.find(({ id }) => id === "builder-mara")!, project = BUILD_PROJECTS[0];
  const site = { x: project.x, z: project.z + 4.5 };
  sim.work(builder, site, now + 4000, 1, canBuild);
  sim.work(builder, site, now + 9600, 1, canBuild);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(sim.construction()[project.id], 1);
  assert.equal(stock.get("wood-iona/wood")?.quantity, 19);
  assert.equal(stock.get("quarry-nell/stone")?.quantity, 16);
  const vendor = NPC_ROSTER.find(({ id }) => id === "outlaw-produce")!;
  const counter = { x: vendor.x + 1.1, z: vendor.z + 1.3 };
  sim.work(vendor, counter, now + 10_000, 1, canBuild);
  sim.work(vendor, counter, now + 12_300, 1, canBuild);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(sim.market(vendor)[vendor.id].wheat, 4);
  assert.equal(stock.get("farm-tomas/wheat")?.quantity, 16);
  const loaded = new SettlementEconomy(inventory, 1);
  loaded.load(sim.save());
  assert.deepEqual(loaded.construction(), sim.construction());
  assert.deepEqual(loaded.crops(plot, now + 10_000), sim.crops(plot, now + 10_000));
});

test("Shadow orders atomically update wallet, bag and stock and replay once", { skip: !process.env.DATABASE_URL }, async () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
  const inventory = new InventoryService(prisma);
  const shard = 100_000_000 + Number.parseInt(randomUUID().slice(0, 6), 16);
  const suffix = randomUUID().slice(0, 12);
  let userId = "";
  try {
    const user = await prisma.user.create({ data: { username: `trade_${suffix}`, email: `trade_${suffix}@example.test`, passwordHash: "disposable test fixture" } });
    userId = user.id;
    await inventory.openMarket(shard);
    const initial = await inventory.getOrCreateSnapshot(userId);
    assert.equal(initial.shadow, SHADOW_ALLOWANCE);
    const order = { userId, scope: "PUBLIC" as const, scopeId: "public", npcId: "farmer-ada", item: "wheat" as const, reward: "wheat" as const, now: Date.now(), cooldownMs: 0 };
    const buy = { ...order, requestId: randomUUID(), expectedRevision: initial.revision, quantity: 0, rewardQuantity: 1, market: { shard, buy: true, price: 4 } };
    const bought = await inventory.civicExchange(buy);
    assert.equal(bought.snapshot.shadow, SHADOW_ALLOWANCE - 4);
    assert.equal(bought.snapshot.items.find((item) => item.definitionId === "wheat")?.quantity, 1);
    assert.equal(bought.stock?.quantity, 15);
    const replay = await inventory.civicExchange(buy);
    assert.equal(replay.replayed, true);
    assert.equal(replay.snapshot.shadow, bought.snapshot.shadow);
    await assert.rejects(inventory.civicExchange({ ...buy, requestId: randomUUID(), expectedRevision: bought.snapshot.revision, market: { shard, buy: true, price: 100 } }), /need 100 Shadow/);
    const sold = await inventory.civicExchange({ ...order, requestId: randomUUID(), expectedRevision: bought.snapshot.revision, quantity: 1, rewardQuantity: 0, market: { shard, buy: false, price: 2 } });
    assert.equal(sold.snapshot.shadow, SHADOW_ALLOWANCE - 2);
    assert.equal(sold.snapshot.items.some((item) => item.definitionId === "wheat"), false);
    assert.equal(sold.stock?.quantity, 16);
  } finally {
    await prisma.marketStock.deleteMany({ where: { shard } });
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  }
});
