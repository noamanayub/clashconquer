import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  CHAMPIONS_ARENA, DEFAULT_APPEARANCE, EMPTY_EQUIPPED_ITEMS, EMPTY_PUBLIC_EQUIPMENT, INITIAL_VITALS, OUTLAW_WARD,
  challengeVerdict, freshCivicSave, inOutlawWard, npcPersonality, type CivicCommand,
} from "@clash/shared";
import { CivicController, civicState } from "./multiplayer/civic.js";
import { ChampionsArena } from "./multiplayer/champions-arena.js";
import { chooseIntent } from "./multiplayer/free-will.js";
import { initializePhysics, WorldPhysics } from "./multiplayer/physics.js";
import type { Lease, MultiplayerService } from "./multiplayer/service.js";

before(initializePhysics);

function fixture(livingWorld = false, worldShard?: number) {
  const physics = new WorldPhysics(), members = new Map<string, Lease>();
  const events: { userId: string; type: string; payload: unknown }[] = [];
  const service = {
    savePosition: async () => {}, saveCivic: async () => {},
    inventory: { nextCivicTradeAt: async () => null },
  } as unknown as MultiplayerService;
  const civic = new CivicController({ members, physics: () => physics, eligible: () => true, challenge: async () => {}, livingWorld, worldShard }, service);
  // everyone starts far away, so each test places only the people it needs
  for (const npc of civic.residents.values()) if (npc.def.zone === "village") { npc.x = 150; npc.z = -150; }
  function player(id = randomUUID()): Lease {
    const lease = {
      userId: id, generation: randomUUID(), mode: "public", connected: true, revoked: false,
      username: id, appearance: DEFAULT_APPEARANCE, locationState: "WORLD", inputs: [],
      vitals: { ...INITIAL_VITALS }, civic: freshCivicSave(), mutationQueue: Promise.resolve(),
      inventory: { containerId: id, scope: "PUBLIC", scopeId: "public", revision: 0, capacity: 10, locked: false, items: [], equipment: EMPTY_EQUIPPED_ITEMS, publicEquipment: { ...EMPTY_PUBLIC_EQUIPMENT, weapon: "gem_sword" }, stats: { attack: 28, defense: 0 } },
      client: { send: (type: string, payload: unknown) => events.push({ userId: id, type, payload }) },
    } as unknown as Lease;
    members.set(id, lease); physics.add(id, { x: 0, y: 1.1, z: 12 }); physics.actors.get(id)!.combatYaw = 0; return lease;
  }
  const command = (l: Lease, action: CivicCommand["action"], targetId: string, now: number) =>
    civic.command(l, { action, targetId, phase: "complete", locationRevision: l.generation, requestId: randomUUID() }, now);
  const notices = () => events.filter((e) => e.type === "civic.notice").map((e) => String(e.payload));
  return { physics, civic, player, command, notices, close: () => { civic.close(); physics.close(); } };
}
const brave = { bravery: 1, aggression: 1, ambition: 0.5, lawfulness: 0.5 };
const timid = { bravery: 0.1, aggression: 0.1, ambition: 0.5, lawfulness: 0.5 };

test("challenge verdicts weigh courage against the odds", () => {
  const fair = { hpFraction: 1, npcLevel: 3, challengerLevel: 3, fighter: false, mood: 0 };
  assert.equal(challengeVerdict({ ...fair, personality: brave }).accept, true);
  assert.equal(challengeVerdict({ ...fair, personality: timid }).accept, false);
  assert.match(challengeVerdict({ ...fair, personality: timid }).reason, /afraid/);
  // a seasoned fighter takes a fair bout but refuses one far above their level
  const average = { bravery: 0.5, aggression: 0.5, ambition: 0.5, lawfulness: 0.5 };
  assert.equal(challengeVerdict({ ...fair, fighter: true, personality: average }).accept, true);
  assert.match(challengeVerdict({ ...fair, fighter: true, challengerLevel: 9, personality: average }).reason, /too strong/);
  assert.match(challengeVerdict({ ...fair, hpFraction: 0.2, personality: brave }).reason, /hurt/);
  // personalities are stable per id and differ between people
  assert.deepEqual(npcPersonality("farmer-ada", "farmer"), npcPersonality("farmer-ada", "farmer"));
  assert.notDeepEqual(npcPersonality("farmer-ada"), npcPersonality("farm-tomas"));
});

test("intent choice: criminals run for Blackglass, guards keep clear of it", () => {
  const base = { personality: brave, combatant: false, criminal: false, role: null, guard: false, hpFraction: 1, ward: true, inWard: false, nearWard: false, sinceTrained: Infinity, roll: 0.5 };
  assert.equal(chooseIntent({ ...base, criminal: true }), "flee");
  assert.equal(chooseIntent({ ...base, criminal: true, inWard: true }), "outlaw");
  assert.equal(chooseIntent({ ...base, guard: true, nearWard: true }), "flee");
  assert.equal(chooseIntent({ ...base, roll: 0 }), "train");
  assert.equal(chooseIntent({ ...base, roll: 0, sinceTrained: 0 }), "work", "fighters rest between bouts");
});

test("a timid villager refuses a challenge; a brave one duels until yielding and becomes a combatant", async () => {
  const f = fixture();
  try {
    const player = f.player();
    const ada = f.civic.residents.get("farmer-ada")!, rose = f.civic.residents.get("homes-rose")!;
    ada.x = 0; ada.z = 13.5; rose.x = 1; rose.z = 13;
    f.civic.will.mind(rose.def.id, "farmer").personality = timid;
    await f.command(player, "challenge", rose.def.id, 10_000);
    assert.match(f.notices().at(-1)!, /Rose Meadow refuses/);
    assert.match(f.civic.snapshot(player, 10_100).npcs.find((n) => n.id === rose.def.id)!.saying ?? "", /^Refuses/);
    assert.equal(rose.enemy, null);

    f.civic.will.mind(ada.def.id, "farmer").personality = brave;
    await f.command(player, "challenge", ada.def.id, 11_000);
    assert.match(f.notices().at(-1)!, /Ada Wheatley accepts/);
    assert.equal(ada.enemy, player.userId);
    for (let hit = 0, now = 12_000; hit < 8 && f.civic.will.duelWith(ada.def.id, now); hit++, now += 700)
      await f.command(player, "strike", ada.def.id, now);
    assert.ok(ada.health >= 1 && !ada.respawnAt, "a duel ends with a yield, not a death");
    assert.match(f.notices().at(-1)!, /yields/);
    assert.equal(civicState(player).stars, 0, "a fair duel is no crime");
    const plate = f.civic.snapshot(player, 20_000).npcs.find((n) => n.id === ada.def.id)!;
    assert.equal(plate.combatant, true, "the farmer's nameplate turns combatant");
    assert.equal(plate.job, "farmer", "she keeps her job");
    assert.ok(f.civic.will.level(ada.def.id) >= 1 && f.civic.will.peek(ada.def.id)!.arenaXp > 0);
  } finally { f.close(); }
});

test("an NPC who kills becomes a criminal and the watch attacks them", async () => {
  const f = fixture();
  try {
    const player = f.player();
    const ada = f.civic.residents.get("farmer-ada")!, rowan = f.civic.residents.get("watch-rowan")!;
    f.civic.will.mind(ada.def.id, "farmer").combatant = true;
    ada.x = 0; ada.z = 13.4; ada.enemy = player.userId;
    player.vitals.hp = 1;
    let now = 10_000;
    while (now < 20_000 && !f.civic.will.criminal(ada.def.id)) f.civic.tick(now += 100);
    assert.ok(f.civic.will.criminal(ada.def.id), "killing an innocent player makes the killer a criminal");
    await player.mutationQueue;
    assert.equal(f.civic.snapshot(player, now).npcs.find((n) => n.id === ada.def.id)?.criminal, true);

    rowan.x = 0; rowan.z = 16; rowan.lastStrike = 0;
    const health = ada.health;
    for (const end = now + 6000; now < end && ada.health === health; ) f.civic.tick(now += 100);
    assert.ok(ada.health < health, "a guard attacks the criminal villager");
  } finally { f.close(); }
});

test("criminals are safe inside Blackglass, guards avoid it, and a guard inside is hunted", () => {
  const f = fixture(true, 1);
  try {
    const ada = f.civic.residents.get("farmer-ada")!, rowan = f.civic.residents.get("watch-rowan")!, lyra = f.civic.residents.get("watch-lyra")!;
    const { x, z, radius } = OUTLAW_WARD;
    f.civic.will.markCriminal(ada.def.id, "farmer", 0);
    f.civic.will.mind(ada.def.id).combatant = true;
    ada.x = x; ada.z = z - radius + 3;
    // a guard next to the ward edge refuses to step in and backs away in fear
    rowan.x = x + 2; rowan.z = z - radius - 2;
    const start = Math.hypot(rowan.x - x, rowan.z - z);
    let now = 10_000;
    for (const end = now + 8000; now < end; ) f.civic.tick(now += 100);
    assert.equal(ada.health, ada.maxHp, "the watch does not touch a criminal inside the ward");
    assert.ok(inOutlawWard(ada), "the criminal stays in the ward");
    assert.ok(!inOutlawWard(rowan) && Math.hypot(rowan.x - x, rowan.z - z) > start + 3, "the guard keeps clear of Blackglass");

    // a guard caught inside is attacked by the outlaws and flees
    const rook = f.civic.residents.get("outlaw-rook")!;
    lyra.x = x; lyra.z = z; rook.x = x + 1.5; rook.z = z;
    let hunted = false;
    for (const end = now + 6000; now < end && !hunted; ) { f.civic.tick(now += 100); hunted = rook.attackState?.targetId === lyra.def.id || lyra.health < lyra.maxHp; }
    assert.ok(hunted, "Blackglass hunts an intruding guard");
    assert.ok(!f.civic.will.criminal(rook.def.id), "fighting inside the ward is no crime");
  } finally { f.close(); }
});

test("a farmer who trains in the arena fights a bout, gains experience and turns combatant", () => {
  const f = fixture(true);
  try {
    const player = f.player();
    f.physics.teleport(player.userId, { x: CHAMPIONS_ARENA.x, y: 1.1, z: CHAMPIONS_ARENA.z - 14 });
    const ada = f.civic.residents.get("farmer-ada")!;
    let now = 1000;
    f.civic.tick(now);
    assert.ok(f.civic.arena.volunteer({ id: ada.def.id, name: ada.def.name, color: ada.def.color, xp: 0 }));
    assert.ok(!f.civic.snapshot(player, now).npcs.some((n) => n.id === ada.def.id && !n.arenaActivity), "she is at the arena, not at home");
    while (now < 400_000 && !f.civic.will.peek(ada.def.id)?.combatant) f.civic.tick(now += 100);
    const mind = f.civic.will.peek(ada.def.id)!;
    assert.ok(mind.combatant && mind.arenaXp > 0);
    assert.ok(Math.hypot(ada.x - CHAMPIONS_ARENA.x, ada.z - CHAMPIONS_ARENA.z) < 15, "she walks out of the arena gate");
    assert.equal(f.civic.snapshot(player, now).npcs.find((n) => n.id === ada.def.id)?.combatant, true);
  } finally { f.close(); }
});

test("arena regulars stroll the lobby between bouts and still keep bouts going", () => {
  const physics = new WorldPhysics();
  try {
    const sim = new ChampionsArena({ physics: () => physics, prepare: () => {}, settle: () => {} });
    let strolled = false, farthest = 0;
    for (let now = 1000; now < 400_000; now += 100) {
      sim.tick(now, 0.1);
      for (const npc of sim.npcs("", now)) if (npc.id.startsWith("arena-fighter-")) {
        strolled ||= npc.activity.startsWith("Strolling");
        farthest = Math.max(farthest, Math.hypot(npc.x - CHAMPIONS_ARENA.x, npc.z - CHAMPIONS_ARENA.z));
      }
    }
    assert.ok(strolled && farthest > 40, `fighters roam away from the arena (farthest ${farthest.toFixed(0)} m)`);
    assert.ok(sim.snapshot("").bouts >= 3, "bouts continue while some fighters are away");
  } finally { physics.close(); }
});
