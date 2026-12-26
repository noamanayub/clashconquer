import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  DEFAULT_APPEARANCE,
  DUNGEON_GATE_MONSTER_VALLEY,
  DUNGEON_GATE_VILLAGE,
  EMPTY_EQUIPPED_ITEMS,
  EMPTY_PUBLIC_EQUIPMENT,
  INITIAL_VITALS,
  MONSTER_VALLEY_BOXES,
  freshCivicSave,
  type CivicCommand,
} from "@clash/shared";
import { CivicController, civicState } from "./multiplayer/civic.js";
import { initializePhysics, WorldPhysics } from "./multiplayer/physics.js";
import type { Lease, MultiplayerService } from "./multiplayer/service.js";

before(initializePhysics);

function fixture() {
  const physics = new WorldPhysics();
  const members = new Map<string, Lease>();
  const events: { userId: string; type: string; payload: unknown }[] = [];
  const saved = new Map<string, unknown>();
  const service = {
    savePosition: async (l: Lease) => {
      saved.set(l.userId, structuredClone(l.civic));
    },
    saveCivic: async (l: Lease) => {
      saved.set(l.userId, structuredClone(l.civic));
    },
    inventory: {
      nextCivicTradeAt: async () => null,
      removeItems: async (
        userId: string,
        _scope: string,
        _scopeId: string,
        ids: readonly string[],
        limit = Infinity,
      ) => {
        const inv = members.get(userId)!.inventory;
        let left = limit;
        const items = inv.items.flatMap((i) => {
          if (left <= 0 || !ids.includes(i.definitionId)) return [i];
          const take = Math.min(left, i.quantity);
          left -= take;
          return i.quantity > take ? [{ ...i, quantity: i.quantity - take }] : [];
        });
        return { ...inv, items };
      },
    },
  } as unknown as MultiplayerService;
  const civic = new CivicController(
    {
      members,
      physics: () => physics,
      eligible: () => true,
      challenge: async () => {},
    },
    service,
  );
  function player(id: string = randomUUID()): Lease {
    const lease = {
      userId: id,
      generation: randomUUID(),
      mode: "public",
      connected: true,
      revoked: false,
      username: id,
      appearance: DEFAULT_APPEARANCE,
      locationState: "WORLD",
      inputs: [],
      vitals: { ...INITIAL_VITALS },
      civic: freshCivicSave(),
      mutationQueue: Promise.resolve(),
      inventory: {
        containerId: id,
        scope: "PUBLIC",
        scopeId: "public",
        revision: 0,
        capacity: 10,
        locked: false,
        items: [],
        equipment: EMPTY_EQUIPPED_ITEMS,
        publicEquipment: { ...EMPTY_PUBLIC_EQUIPMENT, weapon: "gem_sword" },
        stats: { attack: 28, defense: 0 },
      },
      client: {
        send: (type: string, payload: unknown) =>
          events.push({ userId: id, type, payload }),
      },
    } as unknown as Lease;
    members.set(id, lease);
    physics.add(id, { x: 0, y: 1.1, z: 12 });
    physics.actors.get(id)!.combatYaw = 0;
    return lease;
  }
  const command = (
    l: Lease,
    action: CivicCommand["action"],
    targetId: string,
    phase: CivicCommand["phase"],
    now: number,
  ) =>
    civic.command(
      l,
      {
        action,
        targetId,
        phase,
        locationRevision: l.generation,
        requestId: randomUUID(),
      },
      now,
    );
  return {
    physics,
    members,
    civic,
    player,
    command,
    events,
    saved,
    close: () => {
      civic.close();
      physics.close();
    },
  };
}

test("WorldPhysics supports monster_valley zone and preserves jail getter", () => {
  const village = new WorldPhysics();
  const jailBool = new WorldPhysics(true);
  const jailZone = new WorldPhysics("jail");
  const mv = new WorldPhysics("monster_valley");
  try {
    assert.equal(village.zone, "village");
    assert.equal(village.jail, false);
    assert.equal(jailBool.zone, "jail");
    assert.equal(jailBool.jail, true);
    assert.equal(jailZone.zone, "jail");
    assert.equal(jailZone.jail, true);
    assert.equal(mv.zone, "monster_valley");
    assert.equal(mv.jail, false);
    assert.equal(mv.obstacles.length, MONSTER_VALLEY_BOXES.length);
  } finally {
    village.close();
    jailBool.close();
    jailZone.close();
    mv.close();
  }
});

test("dungeon_gate teleports between Greenvalley and Monster Valley and rejects out-of-range or invalid targets", async () => {
  const f = fixture();
  try {
    const p = f.player();

    // Too far from village gate at (0, -44)
    await assert.rejects(
      f.command(p, "dungeon_gate", "monster_valley", "complete", 1000),
      /GATE_OUT_OF_RANGE|Stand closer/,
    );

    // Move near the village gate
    f.physics.teleport(p.userId, {
      x: DUNGEON_GATE_VILLAGE.x,
      y: 1.1,
      z: DUNGEON_GATE_VILLAGE.z + 2,
    });

    // Invalid destination from village
    await assert.rejects(
      f.command(p, "dungeon_gate", "village", "complete", 1010),
      /Invalid Dungeon Gate/,
    );

    // Enter Monster Valley
    await f.command(p, "dungeon_gate", "monster_valley", "complete", 1100);
    assert.equal(f.civic.zone(p), "monster_valley");
    assert.equal(civicState(p).inMonsterValley, true);
    assert.equal(f.physics.actors.has(p.userId), false);
    assert.equal(f.civic.monsterValley.actors.has(p.userId), true);

    const arrival = f.civic.monsterValley.actors.get(p.userId)!.motion;
    assert.equal(arrival.x, DUNGEON_GATE_MONSTER_VALLEY.spawn.x);
    assert.equal(arrival.z, DUNGEON_GATE_MONSTER_VALLEY.spawn.z);
    assert.ok(
      f.events.some(
        (e) =>
          e.type === "civic.notice" &&
          e.payload === "Entered Monster Valley through the Dungeon Gate.",
      ),
    );

    // Verify snapshot at spawn contains zero village/jail NPCs
    const spawnSnap = f.civic.snapshot(p, 1200);
    assert.equal(spawnSnap.zone, "monster_valley");
    assert.ok(spawnSnap.npcs.every((n) => n.zone === "monster_valley"));

    // Verify all 5 creature races are visible within 120m of their regions
    const seenRaces = new Set<string>();
    const samplePoints = [
      { x: 0, z: -360 }, // Deo
      { x: 230, z: 200 }, // Dragon
      { x: -210, z: -190 }, // Elf
      { x: 210, z: -180 }, // Goblin
      { x: -220, z: 200 }, // Orc
    ];
    for (const pt of samplePoints) {
      f.civic.monsterValley.teleport(p.userId, { x: pt.x, y: 1.1, z: pt.z });
      const snap = f.civic.snapshot(p, 1300);
      assert.ok(snap.npcs.length > 0, `Expected creatures near ${pt.x},${pt.z}`);
      assert.ok(snap.npcs.every((n) => n.zone === "monster_valley"));
      for (const n of snap.npcs) {
        if (n.race) seenRaces.add(n.race);
      }
    }
    assert.deepEqual(
      [...seenRaces].sort(),
      ["deo", "dragon", "elf", "goblin", "orc"],
    );

    // Cannot return when far from the Monster Valley gate
    await assert.rejects(
      f.command(p, "dungeon_gate", "village", "complete", 1400),
      /Stand closer/,
    );

    // Return to Greenvalley from (0, 0)
    f.civic.monsterValley.teleport(p.userId, { x: 0, y: 1.1, z: 0 });
    await f.command(p, "dungeon_gate", "village", "complete", 1500);
    assert.equal(f.civic.zone(p), "village");
    assert.equal(civicState(p).inMonsterValley, false);
    assert.equal(f.civic.monsterValley.actors.has(p.userId), false);
    assert.equal(f.physics.actors.has(p.userId), true);
    const back = f.physics.actors.get(p.userId)!.motion;
    assert.equal(back.x, DUNGEON_GATE_VILLAGE.spawn.x);
    assert.equal(back.z, DUNGEON_GATE_VILLAGE.spawn.z);
    assert.ok(
      f.events.some(
        (e) =>
          e.type === "civic.notice" &&
          e.payload === "Returned to Greenvalley through the Dungeon Gate.",
      ),
    );
  } finally {
    f.close();
  }
});

test("strict zone isolation prevents monsters from crossing zones or entering the 36m sanctuary", async () => {
  const f = fixture();
  try {
    const p = f.player();
    civicState(p).inMonsterValley = true;
    f.civic.restore(p);

    const goblin = f.civic.residents.get("mv-goblin-raider-1")!;
    // Place goblin just outside sanctuary and player inside sanctuary
    goblin.x = 0;
    goblin.z = DUNGEON_GATE_MONSTER_VALLEY.safeRadius + 0.5;
    goblin.enemy = p.userId;
    f.civic.monsterValley.teleport(p.userId, { x: 0, y: 1.1, z: 10 });

    for (let t = 1000; t <= 4000; t += 100) {
      f.civic.tick(t);
    }

    assert.equal(goblin.def.zone, "monster_valley");
    assert.ok(
      Math.hypot(goblin.x, goblin.z) >= DUNGEON_GATE_MONSTER_VALLEY.safeRadius,
      `Goblin entered sanctuary at (${goblin.x}, ${goblin.z})`,
    );
    assert.equal(goblin.enemy, null);

    // Move player outside sanctuary and ensure goblin cannot step past safeRadius when chasing
    goblin.x = 0;
    goblin.z = DUNGEON_GATE_MONSTER_VALLEY.safeRadius + 2;
    f.civic.monsterValley.teleport(p.userId, { x: 0, y: 1.1, z: 32 });
    goblin.enemy = p.userId;
    for (let t = 4100; t <= 6000; t += 100) {
      f.civic.tick(t);
    }
    assert.ok(
      Math.hypot(goblin.x, goblin.z) >= DUNGEON_GATE_MONSTER_VALLEY.safeRadius,
    );

    // Monster Valley NPCs stay completely idle when nobody is in monster_valley
    civicState(p).inMonsterValley = false;
    f.civic.monsterValley.remove(p.userId);
    f.physics.add(p.userId, { x: 0, y: 1.1, z: 12 });
    const orc = f.civic.residents.get("mv-orc-warrior-1")!;
    const beforeX = orc.x;
    const beforeZ = orc.z;
    orc.enemy = p.userId;
    for (let t = 6100; t <= 8000; t += 100) {
      f.civic.tick(t);
    }
    assert.equal(orc.x, beforeX);
    assert.equal(orc.z, beforeZ);
    assert.equal(orc.def.zone, "monster_valley");
  } finally {
    f.close();
  }
});

test("striking and killing hostile monsters needs no F hold and gives zero wanted stars", async () => {
  const f = fixture();
  try {
    const p = f.player();
    civicState(p).inMonsterValley = true;
    f.civic.restore(p);

    const goblin = f.civic.residents.get("mv-goblin-raider-1")!;
    const ally = f.civic.residents.get("mv-goblin-raider-2")!;
    goblin.health = 20;
    ally.x = goblin.x + 6;
    ally.z = goblin.z;

    f.civic.monsterValley.teleport(p.userId, {
      x: goblin.x,
      y: 1.1,
      z: goblin.z - 1.4,
    });
    f.civic.monsterValley.actors.get(p.userId)!.combatYaw = 0;

    // Attack without holding F
    await f.command(p, "strike", goblin.def.id, "complete", 5000);
    assert.equal(goblin.health, 0);
    assert.ok(goblin.respawnAt !== null);
    assert.equal(civicState(p).stars, 0);
    assert.equal(civicState(p).kills, 0);
    assert.equal(civicState(p).jailed, false);

    // Hit living orc to verify pack rally within 18m
    const orc = f.civic.residents.get("mv-orc-warrior-1")!;
    const orcAlly = f.civic.residents.get("mv-orc-warrior-2")!;
    orcAlly.x = orc.x + 12;
    orcAlly.z = orc.z;
    f.civic.monsterValley.teleport(p.userId, {
      x: orc.x,
      y: 1.1,
      z: orc.z - 1.4,
    });
    f.civic.monsterValley.actors.get(p.userId)!.combatYaw = 0;
    await f.command(p, "strike", orc.def.id, "complete", 6000);
    assert.equal(orc.enemy, p.userId);
    assert.equal(orcAlly.enemy, p.userId);
  } finally {
    f.close();
  }
});

test("dying to a monster in Monster Valley respawns safely at the gate without jailing", async () => {
  const f = fixture();
  try {
    const p = f.player();
    civicState(p).inMonsterValley = true;
    f.civic.restore(p);
    p.vitals.hp = 10;
    p.inventory.items = [
      { id: "gem1", slot: 0, definitionId: "rare_gem", quantity: 3 },
    ];

    const deo = f.civic.residents.get("mv-deo-boss")!;
    // Fight Deo near its actual Caldera home so it stays within its 85m leash
    f.civic.monsterValley.teleport(p.userId, { x: deo.x, y: 1.1, z: deo.z + 2 });
    f.civic.monsterValley.actors.get(p.userId)!.combatYaw = 0;

    for (let t = 1000; t <= 4000; t += 100) {
      f.civic.tick(t);
      if (p.vitals.hp === 0) break;
    }
    await p.mutationQueue;

    assert.equal(civicState(p).jailed, false);
    assert.equal(civicState(p).inMonsterValley, true);
    assert.equal(f.civic.zone(p), "monster_valley");
    assert.equal(p.vitals.hp, p.vitals.maxHp);
    assert.equal(p.inventory.items[0]?.quantity, 3);
    const pos = f.civic.monsterValley.actors.get(p.userId)!.motion;
    assert.equal(pos.x, DUNGEON_GATE_MONSTER_VALLEY.spawn.x);
    assert.equal(pos.z, DUNGEON_GATE_MONSTER_VALLEY.spawn.z);
    assert.equal(deo.enemy, null);
  } finally {
    f.close();
  }
});

test("neutral elves do not auto-aggro players, attack nearby goblins, and retaliate if struck", async () => {
  const f = fixture();
  try {
    const p = f.player();
    civicState(p).inMonsterValley = true;
    f.civic.restore(p);

    const elf = f.civic.residents.get("mv-elf-warden-1")!;
    f.civic.monsterValley.teleport(p.userId, {
      x: elf.x,
      y: 1.1,
      z: elf.z + 5,
    });
    f.civic.monsterValley.actors.get(p.userId)!.combatYaw = Math.PI;

    // Move other monsters away so only the elf is present
    for (const n of f.civic.residents.values()) {
      if (n !== elf && n.def.zone === "monster_valley") {
        n.x = 500;
        n.z = 500;
      }
    }

    for (let t = 1000; t <= 3000; t += 100) f.civic.tick(t);
    assert.equal(elf.enemy, null);
    assert.equal(elf.attackState, null);
    assert.equal(p.vitals.hp, p.vitals.maxHp);

    // Elf attacks a nearby goblin within 24m
    const goblin = f.civic.residents.get("mv-goblin-raider-1")!;
    goblin.x = elf.x;
    goblin.z = elf.z - 12;
    f.civic.tick(3100);
    assert.equal(
      f.civic.residents.get("mv-elf-warden-1")!.attackState?.targetId,
      goblin.def.id,
    );
    assert.equal(
      f.civic.residents.get("mv-elf-warden-1")!.attackState?.abilityId,
      "sylvan_bolt",
    );

    // Striking an elf triggers retaliation with no wanted stars on kill
    elf.attackState = null;
    elf.lastStrike = 0;
    goblin.x = 500;
    goblin.z = 500;
    f.civic.monsterValley.teleport(p.userId, {
      x: elf.x,
      y: 1.1,
      z: elf.z - 1.4,
    });
    f.civic.monsterValley.actors.get(p.userId)!.combatYaw = 0;
    await f.command(p, "strike", elf.def.id, "complete", 4000);
    assert.equal(elf.enemy, p.userId);
    f.civic.tick(4100);
    assert.equal(
      f.civic.residents.get("mv-elf-warden-1")!.attackState?.targetId,
      p.userId,
    );
  } finally {
    f.close();
  }
});

test("hostile monsters leash back home when dragged beyond 85m", async () => {
  const f = fixture();
  try {
    const p = f.player();
    civicState(p).inMonsterValley = true;
    f.civic.restore(p);

    const deo = f.civic.residents.get("mv-deo-boss")!;
    deo.x = deo.def.x;
    deo.z = deo.def.z + 90;
    deo.enemy = p.userId;
    f.civic.monsterValley.teleport(p.userId, { x: deo.x, y: 1.1, z: deo.z + 2 });

    f.civic.tick(1000);
    assert.equal(deo.enemy, null);
  } finally {
    f.close();
  }
});
