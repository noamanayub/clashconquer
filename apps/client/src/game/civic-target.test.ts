import { test } from "node:test";
import assert from "node:assert/strict";
import { NPC_ROSTER, type NpcState } from "@clash/shared";
import type { WorldSnapshot } from "@clash/shared/multiplayer";
import { nearbyCivicTarget } from "./civic-target.ts";

test("swings target the agreed NPC even when an unrelated guard is closer", () => {
  const resident = (id: string, z: number): NpcState => {
    const def = NPC_ROSTER.find((n) => n.id === id)!;
    return { ...def, x: 0, z, health: def.hp, respawnAt: null, facing: 0, activity: "Working", friend: false, attackAgreed: false };
  };
  const farmer = resident("farmer-ada", 14), guard = resident("watch-rowan", 12.5);
  const snapshot = { self: { x: 0, y: 1.1, z: 12 }, players: [], civic: {
    zone: "village", stars: 0, concealedUntil: 0, npcs: [guard, farmer], friends: [], attackTargets: [farmer.id], friendshipOffers: [], hold: null,
  } } as unknown as WorldSnapshot;
  assert.equal(nearbyCivicTarget(snapshot, "me")?.id, guard.id);
  assert.equal(nearbyCivicTarget(snapshot, "me", true)?.id, farmer.id);
  farmer.z = 16;
  assert.equal(nearbyCivicTarget(snapshot, "me", true), null, "out-of-range swings never hit a nearby unagreed NPC");
  farmer.z = 14; farmer.health = 0;
  assert.equal(nearbyCivicTarget(snapshot, "me", true), null);
  snapshot.civic!.stars = 1;
  assert.equal(nearbyCivicTarget(snapshot, "me", true)?.id, guard.id, "retain wanted free combat");
});
