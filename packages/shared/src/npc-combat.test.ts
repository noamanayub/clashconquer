import { test } from "node:test";
import assert from "node:assert/strict";
import { npcCombatProfile, segmentDistance } from "./npc-combat.ts";

test("combat loadouts match professions, prison tiers and named chamber fighters", () => {
  assert.equal(npcCombatProfile({ job: "magician" })?.weapon, "staff");
  assert.equal(npcCombatProfile({ job: "warrior" })?.weapon, "sword");
  assert.equal(npcCombatProfile({ job: "jail_guard", tier: 1 })?.weapon, "club");
  assert.equal(npcCombatProfile({ job: "jail_guard", tier: 2 })?.weapon, "sword");
  assert.equal(npcCombatProfile({ job: "jail_guard", tier: 3 })?.weapon, "spear");
  assert.equal(npcCombatProfile({ job: "criminal", id: "chamber-brawler-1" })?.weapon, "fists");
  assert.equal(npcCombatProfile({ job: "criminal", id: "chamber-brawler-3" })?.weapon, "throwing_knife");
  assert.equal(npcCombatProfile({ job: "criminal", id: "prison-ash" })?.weapon, "dagger");
  for (const job of ["farmer", "smith", "teacher", "healer", "miner", "merchant"] as const) assert.equal(npcCombatProfile({ job }), null);
});
test("projectile collision sweeps the whole travelled segment without hitting an off-path player", () => {
  assert.equal(segmentDistance({ x: 0, y: 1.1, z: 4 }, { x: 0, y: 1.1, z: 0 }, { x: 0, y: 1.1, z: 8 }), 0);
  assert.equal(segmentDistance({ x: 3, y: 1.1, z: 4 }, { x: 0, y: 1.1, z: 0 }, { x: 0, y: 1.1, z: 8 }), 3);
});
