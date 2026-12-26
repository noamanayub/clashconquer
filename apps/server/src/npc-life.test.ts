import { before, test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_APPEARANCE, EMPTY_PUBLIC_EQUIPMENT, HUNTING_GROUNDS, INITIAL_VITALS, MAP_COLLIDERS, NPC_ROSTER, VILLAGE_FOOL_ID, WALK_LOW, WORLD_SHOPS,
  civicLineOfSight, drawsTeasing, freshCivicSave, type NpcDefinition,
} from "@clash/shared";
import type { InventoryService, StockChange, StockRow } from "./multiplayer/inventory.js";
import { CivicController } from "./multiplayer/civic.js";
import { HuntingGrounds } from "./multiplayer/npc-hunt.js";
import { canWalk, stride, wayAround } from "./multiplayer/npc-steering.js";
import { GREET_AGAIN_MS, TEASE_AGAIN_MS, TownTalk, firstName, humour, type Talker } from "./multiplayer/npc-talk.js";
import { initializePhysics, WorldPhysics } from "./multiplayer/physics.js";
import type { Lease, MultiplayerService } from "./multiplayer/service.js";
import { SettlementEconomy } from "./multiplayer/settlement-economy.js";

before(initializePhysics);
const resident = (id: string) => NPC_ROSTER.find((npc) => npc.id === id)!;
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
function market() {
  const stock = new Map<string, StockRow>();
  for (const shop of WORLD_SHOPS) for (const offer of shop.offers)
    stock.set(`${shop.id}/${offer.item}`, { shopId: shop.id, itemId: offer.item, quantity: offer.openingStock, revision: 0 });
  const inventory = {
    openMarket: async () => [...stock.values()],
    supplyMarket: async (_shard: number, changes: StockChange[]) => {
      if (changes.some((c) => stock.get(`${c.shopId}/${c.itemId}`)!.quantity + c.delta < (c.minimum ?? 0))) return null;
      return changes.map((change) => {
        const key = `${change.shopId}/${change.itemId}`, row = stock.get(key)!;
        const updated = { ...row, quantity: row.quantity + change.delta, revision: row.revision + 1 };
        stock.set(key, updated);
        return updated;
      });
    },
  } as unknown as InventoryService;
  return { stock, inventory, left: (key: string) => stock.get(key)!.quantity };
}

test("a hunter stalks, shoots, carries home and sells; the shops turn meat into stew and hide into a tunic", async () => {
  const { inventory, left } = market(), sim = new SettlementEconomy(inventory, 1, () => 0.4), build = () => true;
  await sim.open();
  const hunter = resident("hunter-selene"), pos = { x: hunter.x, z: hunter.z }, seen: string[] = [], carried = new Set<string>();
  const meat = left("stall-vendor-1/raw_meat"), leather = left("market-mira/leather");
  let now = 100_000;
  for (const end = now + 8 * 60_000; now < end && left("market-mira/leather") === leather; now += 100) {
    sim.tick(now, 0.1, []);
    const work = sim.work(hunter, pos, now, 1, build);
    if (work) {
      const what = work.activity.split(" ")[0]!;
      if (seen.at(-1) !== what) seen.push(what);
      if (work.carrying) carried.add(work.carrying);
      const far = Math.hypot(work.goal.x - pos.x, work.goal.z - pos.z), step = Math.min(far, (work.pace ?? 2.4) * 0.1);
      if (far > 0.01) { pos.x += (work.goal.x - pos.x) / far * step; pos.z += (work.goal.z - pos.z) / far * step; }
    }
    if (sim.animals(HUNTING_GROUNDS.woods).some((animal) => animal.state === "down")) assert.equal(left("market-mira/leather"), leather, "no goods before they are carried in");
    await settle();
  }
  for (const [first, then] of [["Stalking", "Aiming"], ["Aiming", "Fetching"], ["Fetching", "Binding"], ["Binding", "Delivering"]] as const)
    assert.ok(seen.indexOf(first) >= 0 && seen.lastIndexOf(then) > seen.indexOf(first), `${first} comes before ${then}: ${seen.join(", ")}`);
  assert.deepEqual([...carried], ["deer", "leather"]);
  assert.equal(left("stall-vendor-1/raw_meat"), meat + 4);
  assert.equal(left("market-mira/leather"), leather + 2);
  assert.ok((sim.save().purses[hunter.id] ?? 0) >= 18 + 4 * 3 + 2 * 4, "the hunter is paid");

  const working = async (id: string, activity: string) => {
    const def = resident(id), at = { x: def.x, z: def.z };
    for (const end = now + 20_000; now < end; now += 200) {
      const work = sim.work(def, at, now, 1, build);
      if (work) { at.x = work.goal.x; at.z = work.goal.z; assert.equal(work.activity, activity); }
      await settle();
      if (!work && now > end - 15_000) return;
    }
  };
  const stew = left("stall-vendor-1/blackglass_stew");
  await working("stall-vendor-1", "Roasting game stew");
  assert.ok(left("stall-vendor-1/blackglass_stew") > stew);
  assert.ok(left("stall-vendor-1/raw_meat") < meat + 4 && left("stall-vendor-1/raw_meat") >= 2, "some fresh game stays for customers");
  const tunics = left("smith-borin/leather_tunic"), hides = left("market-mira/leather");
  await working("smith-borin", "Stitching Ranger Tunic");
  assert.equal(left("smith-borin/leather_tunic"), tunics + 1);
  assert.equal(left("market-mira/leather"), hides - 2);
});

test("townsfolk walk to the bazaar for stew and wear out their gear, so hunting never runs out of customers", async () => {
  const { stock, inventory, left } = market(), sim = new SettlementEconomy(inventory, 1), bought = new Set<string>();
  await sim.open();
  const people = ["teacher-elara", "hunter-joss", "guild-voss"].map((id) => ({ def: resident(id), x: resident(id).x, z: resident(id).z }));
  const stew = left("stall-vendor-1/blackglass_stew"), gear = () => [...stock].reduce((sum, [key, row]) => sum + (/tunic|satchel|\/sword|shield/.test(key) ? row.quantity : 0), 0), opening = gear();
  for (let now = 1_000_000; now < 1_000_000 + 40 * 60_000; now += 250) {
    for (const person of people) {
      const work = sim.work(person.def, person, now, 1, () => true);
      if (!work) continue;
      if (/^Buying/.test(work.activity)) bought.add(work.activity);
      const far = Math.hypot(work.goal.x - person.x, work.goal.z - person.z), step = Math.min(far, 0.6);
      if (far > 0.01) { person.x += (work.goal.x - person.x) / far * step; person.z += (work.goal.z - person.z) / far * step; }
    }
    await settle();
  }
  assert.ok(left("stall-vendor-1/blackglass_stew") < stew && left("stall-vendor-1/blackglass_stew") >= 2, "eaten, never to the last pot");
  assert.ok(gear() < opening, `bought: ${[...bought].join(", ")}`);
});

test("game bolts from a missed arrow and from strangers, and returns after a kill", () => {
  let luck = 0.95;
  const grounds = new HuntingGrounds(() => luck), hunter = { x: -196, z: 88 };
  const prey = grounds.claim("hunter-selene", "woods", hunter, 0)!;
  grounds.loose(prey.id, hunter, 0, 1);
  for (let now = 0; now < 1500 && prey.state !== "bolting"; now += 50) grounds.tick(now, 0.05);
  assert.equal(prey.state, "bolting");
  assert.notEqual(grounds.claim("hunter-joss", "woods", hunter, 100)!.id, prey.id, "two hunters never chase one deer");
  for (let now = 1500; now < 20_000; now += 50) grounds.tick(now, 0.05);
  assert.ok(Math.hypot(prey.x - HUNTING_GROUNDS.woods.x, prey.z - HUNTING_GROUNDS.woods.z) <= HUNTING_GROUNDS.woods.radius + 0.1);
  luck = 0.1;
  grounds.loose(prey.id, hunter, 20_000, 1);
  grounds.tick(22_000, 0.05);
  assert.equal(prey.state, "down");
  assert.equal(grounds.take(prey.id, 22_000), true);
  assert.equal(grounds.take(prey.id, 22_000), false, "one kill, one carcass");
  assert.ok(!grounds.view(HUNTING_GROUNDS.woods).some((animal) => animal.id === prey.id));
  grounds.tick(22_000 + 160_000, 0.05);
  assert.ok(grounds.view(HUNTING_GROUNDS.woods).some((animal) => animal.id === prey.id));
  const wary = grounds.claim("hunter-joss", "woods", hunter, 200_000)!;
  wary.state = "grazing"; wary.until = Infinity;
  grounds.tick(200_000, 0.05, [{ x: wary.x + 2, z: wary.z }]);
  assert.equal(wary.state, "bolting", "a stranger came too close");
});

test("both hunting grounds are open: no wall between any two spots", () => {
  for (const { x, z, radius } of Object.values(HUNTING_GROUNDS)) for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12, edge = { x: x + Math.sin(a) * radius, z: z + Math.cos(a) * radius };
    assert.ok(civicLineOfSight({ x, z }, edge, MAP_COLLIDERS), `${edge.x},${edge.z}`);
  }
});

const person = (id: string, bravery: number, aggression: number): Talker =>
  ({ def: { id, name: `${id} Test`, job: "farmer" } as NpcDefinition, personality: { bravery, aggression, ambition: bravery, lawfulness: 0.5 } });
const jokers = /washday|aunt|puddles|sister|bet|brother|braces|plough|uncle/i;

test("clothes jokes: bold people tease, kind ones praise, and nobody repeats it for minutes", () => {
  const joker = person("bold", 0.9, 0.5), kind = person("kind", 0.4, 0.1), quiet = person("quiet", 0.2, 0.6);
  assert.deepEqual([joker, kind, quiet].map((who) => humour(who.personality)), ["joker", "kind", "quiet"]);
  assert.equal(drawsTeasing({ body: "man", clothes: "villager" }, EMPTY_PUBLIC_EQUIPMENT), true);
  assert.equal(drawsTeasing({ body: "man", clothes: "farmer" }, EMPTY_PUBLIC_EQUIPMENT), false);
  const said: { id: string; text: string; at: number }[] = [], talk = new TownTalk((id, text, at) => said.push({ id, text, at }));
  const visitor = { id: "p1", name: "Ash", stars: 0, level: 1, tease: "skirt" as const };
  for (let now = 0; now < 2 * TEASE_AGAIN_MS; now += 1000) { talk.tick(now); talk.greet([joker], visitor, 600, now); }
  assert.equal(said.length, 2, "once now, once more only after the pause");
  assert.ok(said.every(({ text }) => jokers.test(text)) && said[1]!.at - said[0]!.at >= TEASE_AGAIN_MS);
  said.length = 0;
  talk.greet([kind], visitor, 600, 5e6);
  assert.ok(said.length === 1 && !jokers.test(said[0]!.text), "a kind word instead");
  // plain clothes: no joke from anybody, and a whole crowd still says one thing at a time
  said.length = 0;
  const crowd = Array.from({ length: 12 }, (_, i) => person(`n${i}`, 0.9, 0.5));
  for (let now = 6e6; now < 6e6 + 60_000; now += 1000) { talk.tick(now); talk.greet(crowd, { id: "p2", name: "Bo", stars: 0, level: 1 }, 600, now); }
  assert.ok(said.length >= 3 && said.length <= 5, `${said.length} greetings in a minute`);
  assert.equal(new Set(said.map(({ id }) => id)).size, said.length, "never the same person twice");
  assert.ok(said.every(({ text }) => !jokers.test(text)) && GREET_AGAIN_MS > 60_000);
});

test("two people exchange short lines in turn, then go quiet; the fool answers a joke with a joke", () => {
  const said: { id: string; text: string }[] = [], talk = new TownTalk((id, text) => said.push({ id, text }));
  const a = { def: resident("farmer-ada"), personality: person("a", 0.9, 0.5).personality }, b = { def: resident("hunter-joss"), personality: a.personality };
  assert.equal(talk.meet(a, b, 600, ["Iron is short this week."], 0), true);
  assert.equal(talk.focus(a.def.id, 100)?.id, b.def.id);
  assert.equal(talk.meet(a, b, 600, [], 100), false);
  for (let now = 0; now < 40_000; now += 100) talk.tick(now);
  assert.ok(said.length >= 2 && said.length <= 3 && said[0]!.text.startsWith("Morning, Joss."));
  assert.ok(said.every(({ text }) => text.length <= 90));
  assert.equal(talk.meet(a, b, 600, [], 40_000), false, "they have just talked");
  said.length = 0;
  const fool = { def: resident(VILLAGE_FOOL_ID), personality: person("f", 0.6, 0.1).personality };
  assert.equal(talk.meet(a, fool, 600, [], 400_000), true);
  for (let now = 400_000; now < 420_000; now += 100) talk.tick(now);
  assert.match(said[0]!.text, /Tam/);
  assert.equal(said[1]!.id, VILLAGE_FOOL_ID);
  assert.equal(firstName("Captain Rowan Vale"), "Captain Rowan");
});

test("walkers turn before they set off, gather speed and brake for the goal", () => {
  let facing = 0, speed = 0, left = 6;
  const first = stride(facing, speed, Math.PI, 2, left, 0.05);
  assert.equal(first.speed, 0);
  assert.ok(Math.abs(first.facing) > 0.2 && Math.abs(first.facing) < 0.4);
  let top = 0, last = 0;
  for (let i = 0; i < 400 && left > 0.1; i++) {
    const next = stride(facing, speed, Math.PI, 2, left, 0.05);
    assert.ok(Math.abs(next.speed - speed) <= 0.31, "no jerk");
    ({ facing, speed } = next); left -= speed * 0.05; top = Math.max(top, speed); last = speed;
  }
  assert.ok(left <= 0.1 && top > 1.95 && last < 0.95);
});

test("in the living town people work, keep apart, and meet the player with words", async () => {
  const { inventory } = market(), physics = new WorldPhysics(), members = new Map<string, Lease>();
  const service = { savePosition: async () => {}, saveCivic: async () => {}, inventory: { ...inventory, legendaryClaims: async () => [], nextCivicTradeAt: async () => null } } as unknown as MultiplayerService;
  const civic = new CivicController({ members, physics: () => physics, eligible: () => true, challenge: async () => {}, livingWorld: true, worldShard: 1 }, service);
  try {
    await civic.openEconomy();
    const lease = {
      userId: "p", generation: "g", mode: "public", connected: true, revoked: false, username: "Ash", appearance: { ...DEFAULT_APPEARANCE, body: "man", clothes: "villager" }, locationState: "WORLD", inputs: [],
      vitals: { ...INITIAL_VITALS }, civic: freshCivicSave(), mutationQueue: Promise.resolve(),
      inventory: { containerId: "p", scope: "PUBLIC", scopeId: "public", revision: 0, capacity: 10, locked: false, items: [], equipment: {}, publicEquipment: { ...EMPTY_PUBLIC_EQUIPMENT }, stats: { attack: 1, defense: 0 } },
      client: { send: () => {} },
    } as unknown as Lease;
    members.set("p", lease);
    physics.add("p", { x: HUNTING_GROUNDS.woods.x + 30, y: 1.1, z: HUNTING_GROUNDS.woods.z });
    const farmer = civic.residents.get("farm-adela")!, spoken = new Set<string>();
    let worked = 0, met = 0, crowded = 0, hunted = false, now = 1_000_000;
    const start = now;
    for (const end = now + 3 * 60_000; now < end; ) {
      civic.tick(now += 100);
      if (now % 1000) continue;
      await settle();
      if (/^(Sowing|Watering|Cutting|Delivering)/.test(farmer.activity ?? "")) worked++;
      if (/^Meeting/.test(farmer.activity ?? "")) met++;
      const view = civic.snapshot(lease, now);
      hunted ||= !!view.game?.length && view.npcs.some((npc) => npc.id === "hunter-joss" && /^(Stalking|Aiming)/.test(npc.activity));
      const town = [...civic.residents.values()].filter((npc) => npc.def.zone === "village" && !npc.pose);
      for (const npc of town) { const text = civic.will.saying(npc.def.id, now); if (text) spoken.add(`${npc.def.id}: ${text}`); }
      if (now - start > 20_000) for (const [i, one] of town.entries()) for (const other of town.slice(i + 1)) if (Math.hypot(one.x - other.x, one.z - other.z) < 0.4) crowded++;
    }
    assert.ok(worked > 100 && met < 20, `the farmer worked ${worked} s and visited ${met} s of 180`);
    assert.ok(hunted, "the player beside the woods sees the hunt");
    assert.ok(spoken.size > 10 && spoken.size < 200, `${spoken.size} lines`);
    assert.ok(crowded < 5, `${crowded} seconds with two people in one spot`);

    // a visit to the market street in borrowed clothes
    const bold = [...civic.residents.values()].find((npc) => npc.def.zone === "village" && !WORLD_SHOPS.some((shop) => shop.id === npc.def.id) && npc.def.id !== VILLAGE_FOOL_ID && humour(civic.will.mind(npc.def.id, npc.def.job).personality) === "joker" && npc.def.x > -130 && npc.def.x < 130)!;
    lease.civic!.stars = 0;
    physics.teleport("p", { x: bold.x + 1.5, y: 1.1, z: bold.z });
    for (const npc of civic.residents.values()) if (npc !== bold && Math.hypot(npc.x - bold.x, npc.z - bold.z) < 6) npc.x += 30;
    let reply: string | undefined;
    for (const end = now + 5000; now < end && !reply; ) { civic.tick(now += 100); reply = civic.snapshot(lease, now).npcs.find((npc) => npc.id === bold.def.id)?.saying; }
    assert.ok(reply, `${bold.def.id} has something to say`);
  } finally { civic.close(); physics.close(); }
});

test("walkers go round shop counters that people still see over, and nobody lives inside one", () => {
  const counter = MAP_COLLIDERS.find(({ id }) => id === "shop-farmer-ada-0")!, [x, , z] = counter.position;
  const from = { x, z: z - 3 }, to = { x, z: z + 3 };
  assert.ok(civicLineOfSight(from, to, [counter]) && !canWalk(from, to, [counter]));
  assert.ok(canWalk({ x, z }, to, [counter]), "someone inside may step out");
  const way = wayAround(from, to, MAP_COLLIDERS)!;
  assert.ok(canWalk(from, way, MAP_COLLIDERS));
  for (const npc of NPC_ROSTER.filter(({ zone }) => zone === "village")) assert.ok(!civicLineOfSight(npc, npc, MAP_COLLIDERS) || civicLineOfSight(npc, npc, MAP_COLLIDERS, WALK_LOW), npc.id);
});
