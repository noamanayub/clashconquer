import assert from "node:assert/strict";
import test from "node:test";
import { NPC_ROSTER, type NpcState } from "@clash/shared";
import { getNpcProfile } from "./npc-gear.ts";

test("no two townsfolk of one trade wear the same clothes", () => {
  const look = (id: string) => { const { equipment, roleGear } = getNpcProfile(NPC_ROSTER.find((npc) => npc.id === id) as unknown as NpcState); return JSON.stringify([equipment, roleGear.outfit, roleGear.hat]); };
  for (const job of ["merchant", "farmer", "smith", "builder", "miner", "woodcutter", "stonebreaker", "teacher", "magician", "criminal"] as const) {
    const ids = NPC_ROSTER.filter((npc) => npc.job === job && !npc.id.startsWith("prison-")).map((npc) => npc.id);
    assert.equal(new Set(ids.map(look)).size, ids.length, job);
  }
});
