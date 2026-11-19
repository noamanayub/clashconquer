import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  CIVIC_HOLD_MS, DEFAULT_APPEARANCE, EMPTY_EQUIPPED_ITEMS,
  EMPTY_PUBLIC_EQUIPMENT, INITIAL_VITALS, JAIL_ESCAPE, JAIL_SPAWN,
  MAP_COLLIDERS, JAIL_DOORS, NPC_RESPAWN_MS, NPC_ROSTER, WANTED_CONCEAL_MS, civicLineOfSight,
  freshCivicSave, type CivicCommand,
} from "@clash/shared";
import { CivicController, civicState } from "./multiplayer/civic.js";
import { initializePhysics, WorldPhysics } from "./multiplayer/physics.js";
import { NEUTRAL_INPUT, WORLD_HZ } from "@clash/shared/motion";
import type { Lease, MultiplayerService } from "./multiplayer/service.js";

before(initializePhysics);
test("hit civilians lose health and flee; combat professions retaliate", async () => {
  for (const job of ["farmer", "smith", "teacher", "merchant", "miner", "healer", "warrior", "magician", "criminal"] as const) {
    const f = fixture();
    try {
      const l = f.player();
      for (const n of f.civic.residents.values()) { n.x = 150; n.z = 150; }
      const npc = [...f.civic.residents.values()].find((n) => n.def.job === job)!;
      const criminal = job === "criminal";
      if (criminal) { civicState(l).jailed = true; f.civic.restore(l); }
      const startZ = criminal ? JAIL_SPAWN.z : 12;
      npc.x = 0; npc.z = startZ + (criminal ? -1 : 1);
      await f.agree(l, "attack", npc.def.id);
      f.civic.tick(11900);
      await f.command(l, "strike", npc.def.id, "complete", 12000);
      assert.equal(npc.health, npc.def.hp - 28, `${job} must take damage after F agreement`);
      f.civic.tick(12000);
      const fighter = job === "warrior" || job === "magician" || criminal;
      if (fighter) {
        assert.equal(l.vitals.hp, 100, `${job} must telegraph its attack before damage`);
        for (let step = 1; step <= 20 && l.vitals.hp === 100; step++) f.civic.tick(12000 + step * 100);
        assert.ok(l.vitals.hp < 100, `${job} must fight back`);
        assert.equal(f.civic.snapshot(l).npcs.find((n) => n.id === npc.def.id)?.activity, "Fighting back");
      } else {
        assert.equal(l.vitals.hp, 100, `${job} must not attack the player`);
        assert.ok(Math.hypot(npc.x, npc.z - startZ) > 1, `${job} must move away from the attacker`);
        assert.equal(f.civic.snapshot(l).npcs.find((n) => n.id === npc.def.id)?.activity, "Fleeing");
      }
    } finally { f.close(); }
  }
});
function fixture() {
  const physics = new WorldPhysics(), members = new Map<string, Lease>();
  const events: { userId: string; type: string; payload: unknown }[] = [];
  const saved = new Map<string, unknown>();
  const service = {
    savePosition: async (l: Lease) => { saved.set(l.userId, structuredClone(l.civic)); },
    saveCivic: async (l: Lease) => { saved.set(l.userId, structuredClone(l.civic)); },
    inventory: {
      nextCivicTradeAt: async () => null,
      removeItems: async (userId: string, _scope: string, _scopeId: string, ids: readonly string[], limit = Infinity) => {
        const inv = members.get(userId)!.inventory;
        let left = limit;
        const items = inv.items.flatMap((i) => {
          if (left <= 0 || !ids.includes(i.definitionId)) return [i];
          const take = Math.min(left, i.quantity); left -= take;
          return i.quantity > take ? [{ ...i, quantity: i.quantity - take }] : [];
        });
        return { ...inv, items };
      },
    },
  } as unknown as MultiplayerService;
  const civic = new CivicController({ members, physics: () => physics, eligible: () => true, challenge: async () => {} }, service);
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
  const command = (l: Lease, action: CivicCommand["action"], targetId: string, phase: CivicCommand["phase"], now: number) => civic.command(l, { action, targetId, phase, locationRevision: l.generation, requestId: randomUUID() }, now);
  async function agree(l: Lease, action: "attack" | "friend" | "trade", target: string, start = 10000) {
    await command(l, action, target, "begin", start);
    for (let elapsed = 200; elapsed <= CIVIC_HOLD_MS; elapsed += 200)
      await command(l, action, target, elapsed === CIVIC_HOLD_MS ? "complete" : "pulse", start + elapsed);
  }
  return { physics, members, civic, player, command, agree, events, saved, close: () => { civic.close(); physics.close(); } };
}

function combatFixture(job: "magician" | "warrior", z: number) {
  const f = fixture(), l = f.player();
  const npc = [...f.civic.residents.values()].find((n) => n.def.job === job)!;
  for (const id of f.civic.residents.keys()) if (id !== npc.def.id) f.civic.residents.delete(id);
  npc.x = 0; npc.z = z; npc.enemy = l.userId;
  return { ...f, l, npc };
}
test("equipping vitality gear raises limits without free healing and removing it clamps current pools", () => {
  const f = fixture();
  try {
    const l = f.player(); l.inventory.stats = { attack: 10, defense: 12, healthBonus: 45, staminaBonus: 27 };
    f.civic.tick(12000);
    assert.equal(l.vitals.maxHp, 145); assert.equal(l.vitals.maxStamina, 127);
    assert.equal(l.vitals.hp, 100); assert.equal(l.vitals.stamina, 100);
    const actor = f.physics.actors.get(l.userId)!;
    assert.equal(actor.motion.maxStamina, 127);
    l.vitals.hp = 140; l.vitals.stamina = actor.motion.stamina = 120;
    l.inventory.stats = { attack: 10, defense: 0 }; f.civic.tick(12100);
    assert.equal(l.vitals.hp, 100); assert.equal(l.vitals.stamina, 100); assert.equal(actor.motion.stamina, 100);
  } finally { f.close(); }
});
test("empty left fists deal less damage than a sword and elemental damage keeps kill attribution", async () => {
  const f = combatFixture("warrior", 13);
  try {
    civicState(f.l).stars = 1;
    f.l.inventory.publicEquipment = { ...EMPTY_PUBLIC_EQUIPMENT, weapon: "fire_sword" };
    f.l.inventory.equipment = { ...EMPTY_EQUIPPED_ITEMS, weapon: "fire" };
    f.l.inventory.items = [{ id: "fire", slot: 0, definitionId: "fire_sword", quantity: 1, upgradeLevel: 11 }];
    await f.civic.command(f.l, { action: "strike", targetId: f.npc.def.id, phase: "complete", hand: "offhand", requestId: randomUUID(), locationRevision: f.l.generation }, 12000);
    assert.equal(f.npc.health, f.npc.def.hp - 10);
    await f.command(f.l, "strike", f.npc.def.id, "complete", 12700);
    assert.equal(f.npc.health, f.npc.def.hp - 78, "the selected upgraded sword adds its own level bonus");
    assert.equal(f.civic.snapshot(f.l, 12700).effects?.[0].expiresAt, 14700);
    f.npc.health = 3;
    f.civic.tick(13700); await f.l.mutationQueue;
    assert.equal(f.npc.health, 0); assert.ok(f.npc.respawnAt);
    assert.equal(civicState(f.l).kills, 1, "burn deaths use the original attacker's justice rules");
  } finally { f.close(); }
});
test("fire shields burn an attacker only after a successful frontal block", async () => {
  const f = combatFixture("warrior", 13), now = Date.now();
  try {
    f.l.inventory.publicEquipment = { ...EMPTY_PUBLIC_EQUIPMENT, offhand: "fire_shield" };
    const actor = f.physics.actors.get(f.l.userId)!; actor.combatYaw = 0; actor.guardingUntil = now + 10000;
    f.civic.tick(now); f.civic.tick(now + 400);
    assert.ok(f.civic.snapshot(f.l, now + 400).effects?.some((e) => e.targetId === f.npc.def.id && e.element === "fire"));
    f.civic.tick(now + 1400); await f.l.mutationQueue;
    assert.ok(f.npc.health < f.npc.def.hp);
  } finally { f.close(); }
});
test("thrown poison flasks travel before impact and consume one held item", async () => {
  const f = combatFixture("warrior", 17);
  try {
    civicState(f.l).stars = 1;
    f.l.inventory.publicEquipment = { ...EMPTY_PUBLIC_EQUIPMENT, offhand: "poison_potion" };
    f.l.inventory.equipment = { ...EMPTY_EQUIPPED_ITEMS, offhand: "flask" };
    f.l.inventory.items = [{ id: "flask", slot: 0, definitionId: "poison_potion", quantity: 2 }];
    let spent = 0;
    Object.assign(f.civic.service, { inventory: { spendThrownPotion: async () => { spent++; return { snapshot: f.l.inventory, replayed: false }; } } });
    await f.civic.command(f.l, { action: "throw_potion", targetId: f.npc.def.id, phase: "complete", requestId: randomUUID(), locationRevision: f.l.generation }, 12000);
    assert.equal(spent, 1); assert.equal(f.npc.health, f.npc.def.hp);
    const flask = f.civic.snapshot(f.l, 12000).projectiles![0]; assert.ok(flask.impactAt > 12000);
    f.civic.tick(Math.ceil(flask.impactAt)); await f.l.mutationQueue;
    assert.equal(f.npc.health, f.npc.def.hp - 14);
    assert.ok(f.civic.snapshot(f.l, 12500).effects?.some((e) => e.element === "poison"));
  } finally { f.close(); }
});
test("shield protection is directional, spends authoritative stamina, and respects dodges", () => {
  for (const mode of ["front", "rear", "exhausted", "dodge"] as const) {
    const f = combatFixture("warrior", 13);
    try {
      f.l.inventory.publicEquipment = { ...EMPTY_PUBLIC_EQUIPMENT, offhand: "iron_shield" };
      const actor = f.physics.actors.get(f.l.userId)!;
      actor.combatYaw = mode === "rear" ? Math.PI : 0;
      actor.guardingUntil = Date.now() + 10000;
      actor.motion.stamina = mode === "exhausted" ? 5 : 100;
      if (mode === "dodge") actor.motion.dodgeUntil = actor.motion.tick + 10;
      f.civic.tick(12000); f.civic.tick(12400);
      assert.equal(f.l.vitals.hp, mode === "front" || mode === "dodge" ? 100 : 82, mode);
      if (mode === "front") assert.ok(actor.motion.stamina < 100);
      if (mode === "exhausted") assert.equal(actor.motion.stamina, 0);
    } finally { f.close(); }
  }
});
test("each hand deals only its own weapon damage and strikes cannot hit behind", async () => {
  const f = combatFixture("warrior", 13);
  try {
    civicState(f.l).stars = 1;
    f.l.inventory.publicEquipment = { ...EMPTY_PUBLIC_EQUIPMENT, weapon: "gem_sword", offhand: "sword" };
    const hit = (hand: "weapon" | "offhand", now: number) => f.civic.command(f.l, { action: "strike", targetId: f.npc.def.id, phase: "complete", hand, locationRevision: f.l.generation, requestId: randomUUID() }, now);
    await hit("weapon", 12000); assert.equal(f.npc.health, f.npc.def.hp - 28);
    await hit("offhand", 12700); assert.equal(f.npc.health, f.npc.def.hp - 50);
    f.physics.actors.get(f.l.userId)!.combatYaw = Math.PI;
    await hit("weapon", 13400); assert.equal(f.npc.health, f.npc.def.hp - 50);
    f.l.inventory.publicEquipment.offhand = "healing_potion";
    await hit("offhand", 14100); assert.equal(f.npc.health, f.npc.def.hp - 50);
  } finally { f.close(); }
});
test("magicians wind up and fire a travelling arcane bolt before authoritative damage", () => {
  const f = combatFixture("magician", 20);
  try {
    f.civic.tick(12000);
    const attack = f.npc.attackState!;
    assert.equal(attack.abilityId, "arcane_bolt");
    assert.equal(f.l.vitals.hp, 100);
    assert.ok(attack.impactAt > attack.releasedAt);
    f.civic.tick(12649); assert.equal(f.l.vitals.hp, 100);
    f.civic.tick(12650); assert.equal(f.l.vitals.hp, 100);
    f.civic.tick(13000); assert.equal(f.l.vitals.hp, 100);
    f.civic.tick(Math.ceil(attack.impactAt));
    assert.equal(f.l.vitals.hp, 78); assert.equal(attack.outcome, "hit");
  } finally { f.close(); }
});
test("players can dodge a cast bolt by moving out of its path", () => {
  const f = combatFixture("magician", 20);
  try {
    f.civic.tick(12000); const attack = f.npc.attackState!;
    f.civic.tick(12650);
    f.physics.teleport(f.l.userId, { x: 4, y: 1.1, z: 12 });
    f.civic.tick(Math.ceil(attack.impactAt));
    assert.equal(f.l.vitals.hp, 100); assert.equal(attack.outcome, "miss");
  } finally { f.close(); }
});
test("warrior swings can miss after windup and respect their weapon cooldown", () => {
  const f = combatFixture("warrior", 14);
  try {
    f.civic.tick(12000); const attack = f.npc.attackState!;
    assert.equal(attack.abilityId, "sword_cleave");
    f.physics.teleport(f.l.userId, { x: 0, y: 1.1, z: 8 });
    f.civic.tick(12400);
    assert.equal(attack.outcome, "miss"); assert.equal(f.l.vitals.hp, 100);
    f.physics.teleport(f.l.userId, { x: f.npc.x, y: 1.1, z: f.npc.z - 1 });
    f.civic.tick(13000); assert.equal(f.npc.attackState!.sequence, attack.sequence);
    f.civic.tick(13300); assert.equal(f.npc.attackState!.sequence, attack.sequence + 1);
  } finally { f.close(); }
});
test("a closed prison gate blocks a spell in flight", () => {
  const f = combatFixture("magician", 52);
  try {
    f.npc.def = { ...f.npc.def, zone: "jail" };
    civicState(f.l).jailed = true; f.civic.restore(f.l);
    f.civic.jail.teleport(f.l.userId, { x: 0, y: 1.1, z: 58 });
    f.civic.tick(12000); const attack = f.npc.attackState!;
    f.civic.tick(12650); f.civic.tick(Math.ceil(attack.impactAt));
    assert.equal(attack.outcome, "miss"); assert.equal(f.l.vitals.hp, 100);
  } finally { f.close(); }
});
test("defeating a caster cancels its pending spell", async () => {
  const f = combatFixture("magician", 13);
  try {
    f.civic.tick(12000); assert.ok(f.npc.attackState);
    f.npc.health = 1;
    f.civic.attacks.set(f.l.userId, new Set([f.npc.def.id]));
    await f.command(f.l, "strike", f.npc.def.id, "complete", 12100);
    assert.equal(f.npc.attackState, null);
    f.civic.tick(14000); assert.equal(f.l.vitals.hp, 100);
  } finally { f.close(); }
});

test("residents have relevant jobs and spawn outside authoritative obstacles", () => {
  assert.equal(new Set(NPC_ROSTER.map((n) => n.id)).size, NPC_ROSTER.length);
  for (const n of NPC_ROSTER.filter((n) => n.zone === "village"))
    assert.ok(civicLineOfSight(n, n, MAP_COLLIDERS), `${n.id} spawns in an obstacle`);
  assert.equal(NPC_ROSTER.find((n) => n.job === "smith")!.request.item, "iron");
  assert.equal(NPC_ROSTER.find((n) => n.job === "farmer")!.request.item, "wood");
  assert.equal(NPC_ROSTER.find((n) => n.job === "teacher")!.request.item, "stone");
});

test("private F hold gates individual damage, murder creates wanted stars, respawn restores the same resident", async () => {
  const f = fixture();
  try {
    const l = f.player(), observer = f.player();
    const npc = f.civic.residents.get("farmer-ada")!;
    npc.x = 0; npc.z = 13;
    await assert.rejects(f.command(l, "strike", npc.def.id, "complete", 10000), /Hold F/);
    await f.command(l, "attack", npc.def.id, "begin", 10000);
    assert.equal(f.civic.snapshot(observer).hold, null);
    assert.deepEqual(f.civic.snapshot(observer).friendshipOffers, []);
    await assert.rejects(f.command(l, "attack", npc.def.id, "complete", 12000), /continuously/);
    await f.command(l, "attack", npc.def.id, "cancel", 12000);
    await f.agree(l, "attack", npc.def.id, 13000);
    for (let i = 0; i < 3; i++) await f.command(l, "strike", npc.def.id, "complete", 15000 + i * 700);
    assert.equal(npc.health, 0); assert.equal(civicState(l).stars, 1);
    assert.equal(f.civic.snapshot(l).attackTargets.includes(npc.def.id), false);
    f.civic.tick(16400 + NPC_RESPAWN_MS);
    assert.equal(npc.health, npc.def.hp); assert.equal(npc.x, npc.def.x); assert.equal(npc.z, npc.def.z);
    assert.equal(npc.def.name, "Ada Wheatley");
    assert.equal((f.saved.get(l.userId) as { stars: number }).stars, 1);
  } finally { f.close(); }
});

test("mutual G requires overlapping holds, protects both players, and one held F breaks it", async () => {
  const f = fixture();
  try {
    const a = f.player(), b = f.player();
    civicState(a).jailed = true; civicState(b).jailed = true;
    f.civic.restore(a); f.civic.restore(b);
    await f.command(a, "friend", b.userId, "begin", 10000);
    assert.equal(f.civic.snapshot(b).friendshipOffers[0].userId, a.userId);
    for (let time = 10200; time <= 11800; time += 200) await f.command(a, "friend", b.userId, "complete", time);
    assert.deepEqual(civicState(a).friends, []);
    await f.command(b, "friend", a.userId, "begin", 11800);
    for (let time = 12000; time <= 13600; time += 200) {
      await f.command(a, "friend", b.userId, "complete", time);
      if (time < 13600) await f.command(b, "friend", a.userId, "pulse", time);
    }
    assert.ok(civicState(a).friends.includes(b.userId)); assert.ok(civicState(b).friends.includes(a.userId));
    await assert.rejects(f.command(a, "strike", b.userId, "complete", 14000), /Hold F/);
    await f.agree(a, "attack", b.userId, 14000);
    assert.deepEqual(civicState(b).friends, []);
    await f.command(a, "strike", b.userId, "complete", 16000);
    assert.equal(b.vitals.hp, 72);
  } finally { f.close(); }
});

test("guards arrest visible criminals, jail isolates them, concealed escape lasts 24h without clearing stars", async () => {
  const f = fixture();
  try {
    const l = f.player(); civicState(l).stars = 2; l.vitals.hp = 1;
    const guard = f.civic.residents.get("watch-rowan")!; guard.x = 0; guard.z = 13;
    f.civic.tick(10000); f.civic.tick(10400); await l.mutationQueue;
    assert.equal(civicState(l).jailed, true);
    assert.equal(f.physics.actors.has(l.userId), false);
    assert.equal(f.civic.jail.actors.has(l.userId), true);
    assert.equal(f.civic.snapshot(l).npcs.every((n) => n.zone === "jail"), true);
    await assert.rejects(f.command(l, "attack", "farmer-ada", "begin", 11000), /Move close/);
    l.inventory.items.push({ id: "k1", slot: 0, definitionId: "key_exit", quantity: 1 });
    f.civic.jail.teleport(l.userId, { x: 0, y: 1.1, z: -55 });
    await f.command(l, "unlock_door", "door-exit", "complete", 11500);
    f.civic.jail.teleport(l.userId, JAIL_ESCAPE);
    f.civic.tick(12000); await l.mutationQueue;
    assert.equal(civicState(l).jailed, false); assert.equal(civicState(l).stars, 2);
    assert.equal(civicState(l).concealedUntil, 12000 + WANTED_CONCEAL_MS);
    assert.equal(f.physics.actors.has(l.userId), true);
    assert.equal(f.civic.jail.actors.has(l.userId), false);
    guard.x = 0; guard.z = 13; const hp = l.vitals.hp;
    f.civic.tick(13000); assert.equal(l.vitals.hp, hp);
  } finally { f.close(); }
});

test("movement, walls and key cancellation invalidate holds; prisoner friends resist damage", async () => {
  const f = fixture();
  try {
    const l = f.player(); civicState(l).jailed = true; f.civic.restore(l);
    const prisoner = f.civic.residents.get("prison-ash")!; prisoner.x = 0; prisoner.z = JAIL_SPAWN.z - 1;
    await f.agree(l, "friend", prisoner.def.id);
    await assert.rejects(f.command(l, "strike", prisoner.def.id, "complete", 12000), /Hold F/);
    await f.command(l, "attack", prisoner.def.id, "begin", 12000);
    f.civic.jail.teleport(l.userId, { x: 0, y: 1.1, z: 0 }); f.civic.tick(12100);
    assert.equal(f.civic.holds.has(l.userId), false);
    assert.equal(prisoner.health, prisoner.def.hp);
  } finally { f.close(); }
});

test("keyed doors share only with direct mutual G friends and borrowed access ends with friendship", async () => {
  const f = fixture();
  try {
    const owner = f.player(), teammate = f.player(), outsider = f.player();
    f.civic.residents.clear();
    for (const l of [owner, teammate, outsider]) {
      civicState(l).jailed = true; f.civic.restore(l);
      f.civic.jail.teleport(l.userId, { x: 0, y: 1.1, z: 56 });
    }
    owner.inventory.items = [{ id: "cell-key", slot: 0, definitionId: "key_cell", quantity: 1 }];
    await f.command(owner, "unlock_door", "door-cell", "complete", 10000);
    assert.deepEqual(f.civic.snapshot(teammate).unlockedJailDoors, []);
    civicState(owner).friends = [teammate.userId];
    civicState(teammate).friends = [owner.userId, outsider.userId];
    civicState(outsider).friends = [teammate.userId];
    f.civic.tick(10100);
    assert.deepEqual(f.civic.snapshot(owner).unlockedJailDoors, ["door-cell"]);
    assert.deepEqual(f.civic.snapshot(teammate).unlockedJailDoors, ["door-cell"]);
    assert.deepEqual(f.civic.snapshot(outsider).unlockedJailDoors, [], "friends of friends do not inherit access");
    assert.deepEqual(civicState(teammate).unlockedDoors, [], "borrowed access is never saved as an owned unlock");
    await f.command(teammate, "unlock_door", "door-cell", "complete", 10200);
    await assert.rejects(f.command(outsider, "unlock_door", "door-cell", "complete", 10200), /Requires/);
    for (let tick = 0; tick < WORLD_HZ * 2; tick++) {
      for (const l of [owner, teammate, outsider]) f.civic.jail.move(l.userId, { ...NEUTRAL_INPUT, forward: 1, yaw: Math.PI, doors: 31 });
      f.civic.jail.step();
    }
    assert.ok(f.civic.jail.actors.get(owner.userId)!.motion.z < 53);
    assert.ok(f.civic.jail.actors.get(teammate.userId)!.motion.z < 53);
    assert.ok(f.civic.jail.actors.get(outsider.userId)!.motion.z > 54.8, "a forged client door mask cannot open the stranger's gate");
    for (const l of [owner, teammate]) f.civic.jail.teleport(l.userId, { x: 0, y: 1.1, z: 56 });
    await f.agree(teammate, "attack", owner.userId, 12000);
    f.civic.tick(14000);
    assert.deepEqual(f.civic.snapshot(teammate).unlockedJailDoors, []);
    assert.deepEqual(f.civic.snapshot(owner).unlockedJailDoors, ["door-cell"]);
    assert.equal(f.civic.jail.actors.get(teammate.userId)!.doors & 1, 0);
    teammate.inventory.items = [{ id: "own-key", slot: 0, definitionId: "key_cell", quantity: 1 }];
    await f.command(teammate, "unlock_door", "door-cell", "complete", 14500);
    assert.deepEqual(civicState(teammate).unlockedDoors, ["door-cell"]);
    f.civic.restore(teammate);
    assert.deepEqual(f.civic.snapshot(teammate).unlockedJailDoors, ["door-cell"], "personal unlock survives restore");
  } finally { f.close(); }
});

test("a teammate can escape through a shared exit while outsiders still need their own key", async () => {
  const f = fixture();
  try {
    const owner = f.player(), teammate = f.player(), outsider = f.player();
    for (const l of [owner, teammate, outsider]) { civicState(l).jailed = true; f.civic.restore(l); }
    civicState(owner).friends = [teammate.userId]; civicState(teammate).friends = [owner.userId];
    owner.inventory.items = [{ id: "exit-key", slot: 0, definitionId: "key_exit", quantity: 1 }];
    f.civic.jail.teleport(owner.userId, { x: 0, y: 1.1, z: -53 });
    await f.command(owner, "unlock_door", "door-exit", "complete", 10000);
    f.civic.jail.teleport(teammate.userId, JAIL_ESCAPE);
    f.civic.jail.teleport(outsider.userId, JAIL_ESCAPE);
    await assert.rejects(f.command(outsider, "escape", "exit", "complete", 10500), /Unlock/);
    await f.command(teammate, "escape", "exit", "complete", 10500);
    assert.equal(civicState(teammate).jailed, false);
    assert.equal(civicState(outsider).jailed, true);
    assert.ok(f.civic.snapshot(owner).unlockedJailDoors?.includes("door-exit"));
  } finally { f.close(); }
});

test("Greykeep has a grounded route from intake through the common hall and archive to its hidden exit", () => {
  const jail = new WorldPhysics(true);
  try {
    jail.add("walker", JAIL_SPAWN);
    jail.actors.get("walker")!.doors = (1 << JAIL_DOORS.length) - 1;
    const walkTo = (x: number, z: number) => {
      for (let tick = 0; tick < WORLD_HZ * 30; tick++) {
        const p = jail.actors.get("walker")!.motion;
        if (Math.hypot(p.x - x, p.z - z) < 0.2) return;
        jail.move("walker", { ...NEUTRAL_INPUT, forward: 1, yaw: Math.atan2(x - p.x, z - p.z), walk: true });
        jail.step();
      }
      assert.fail(`Prison path blocked before ${x},${z}: ${JSON.stringify(jail.actors.get("walker")!.motion)}`);
    };
    walkTo(0, 54); walkTo(0, 20); walkTo(10, 0); walkTo(0, -10); walkTo(5, -22); walkTo(-5, -34); walkTo(5, -44); walkTo(0, -55); walkTo(JAIL_ESCAPE.x, JAIL_ESCAPE.z);
    const p = jail.actors.get("walker")!.motion;
    assert.ok(p.y > 0.9 && p.y < 1.2);
    assert.ok(Math.hypot(p.x - JAIL_ESCAPE.x, p.z - JAIL_ESCAPE.z) < 0.3);
  } finally { jail.close(); }
});

test("retained newer rules: E opens trade immediately and wanted combat bypasses the F agreement", async () => {
  const f = fixture();
  try {
    const l = f.player();
    const npc = f.civic.residents.get("farmer-ada")!; npc.x = 0; npc.z = 13;
    await f.command(l, "trade", npc.def.id, "complete", 10000);
    assert.ok(f.events.some((e) => e.type === "civic.trade"));
    assert.equal(f.civic.holds.has(l.userId), false);
    await assert.rejects(f.command(l, "strike", npc.def.id, "complete", 10500), /Hold F/);
    civicState(l).stars = 1;
    await f.command(l, "strike", npc.def.id, "complete", 11000);
    assert.equal(npc.health, npc.def.hp - 28);
  } finally { f.close(); }
});

test("castle skeleton guardians can be struck without agreement and killing one gives no wanted stars", async () => {
  const f = fixture();
  try {
    const l = f.player();
    for (const n of f.civic.residents.values()) { n.x = 150; n.z = 150; }
    const guardian = f.civic.residents.get("castle-watch-west")!;
    guardian.x = 0; guardian.z = 13; guardian.health = 20;
    await assert.rejects(f.command(l, "trade", guardian.def.id, "complete", 10000), /Only residents/);
    await f.command(l, "strike", guardian.def.id, "complete", 10000);
    assert.equal(guardian.health, 0);
    assert.equal(civicState(l).kills, 0);
    assert.equal(civicState(l).stars, 0);
  } finally { f.close(); }
});

test("skeletons attack villagers and guardians, and guardians attack skeletons outside the castle", async () => {
  const f = fixture();
  try {
    for (const n of f.civic.residents.values()) { n.x = 150; n.z = 150; }
    const skeleton = f.civic.residents.get("castle-watch-west")!;
    const farmer = f.civic.residents.get("farmer-ada")!;
    const rowan = f.civic.residents.get("watch-rowan")!;
    skeleton.x = 0; skeleton.z = 12;
    farmer.x = 1.2; farmer.z = 12;
    rowan.x = -1.4; rowan.z = 12;
    const farmerHpBefore = farmer.health;
    const skeletonHpBefore = skeleton.health;

    f.civic.tick(10_000);
    assert.equal(skeleton.attackState?.targetId, farmer.def.id);
    assert.equal(rowan.attackState?.targetId, skeleton.def.id);

    f.civic.tick(12_000);
    assert.ok(farmer.health < farmerHpBefore, "skeleton damages villager");
    assert.ok(skeleton.health < skeletonHpBefore, "guardian damages skeleton outside castle");
  } finally { f.close(); }
});

test("a door uses up its key and escaping confiscates every prison key", async () => {
  const f = fixture();
  try {
    const l = f.player(); civicState(l).jailed = true; f.civic.restore(l);
    f.civic.residents.clear();
    l.inventory.items = [
      { id: "cell", slot: 0, definitionId: "key_cell", quantity: 1 },
      { id: "chest", slot: 1, definitionId: "key_chest_coffer", quantity: 1 },
      { id: "exit", slot: 2, definitionId: "key_exit", quantity: 1 },
      { id: "t", slot: 3, definitionId: "treasure_key", quantity: 1 },
    ];
    f.civic.jail.teleport(l.userId, { x: 0, y: 1.1, z: 56 });
    await f.command(l, "unlock_door", "door-cell", "complete", 10000);
    assert.ok(!l.inventory.items.some((i) => i.definitionId === "key_cell"), "used key is removed");
    f.civic.jail.teleport(l.userId, { x: 0, y: 1.1, z: -53 });
    await f.command(l, "unlock_door", "door-exit", "complete", 10100);
    f.civic.jail.teleport(l.userId, JAIL_ESCAPE);
    await f.command(l, "escape", "exit", "complete", 10200);
    assert.deepEqual(l.inventory.items.map((i) => i.definitionId), ["treasure_key"]);
  } finally { f.close(); }
});
