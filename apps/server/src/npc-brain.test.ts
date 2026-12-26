import { test } from "node:test";
import assert from "node:assert/strict";
import { FreeWill } from "./multiplayer/free-will.js";
import { buildBrainInputs, emptyPerception, NpcNeuralSom } from "./multiplayer/npc-brain.js";

test("SOM classifies cognitive states and adapts weights via Kohonen learning", () => {
  const brain = new NpcNeuralSom();
  const calm = buildBrainInputs(
    1,
    { ambition: 0.4, aggression: 0.25, lawfulness: 0.8, bravery: 0.5 },
    "farmer",
    emptyPerception(),
    true,
  );
  assert.equal(brain.classifySom(calm), "calm_duty");

  const socialPerception = {
    ...emptyPerception(),
    nearestNpc: { id: "npc-2", name: "Maya", x: 2, z: 2, dist: 2.5, hostile: false, injured: false, isPlayer: false },
    nearbyNpcCount: 3,
    nearbyPlayerCount: 1,
  };
  const social = buildBrainInputs(
    0.95,
    { ambition: 0.45, aggression: 0.2, lawfulness: 0.7, bravery: 0.5 },
    "merchant",
    socialPerception,
    false,
  );
  assert.equal(brain.classifySom(social), "social_cluster");
  brain.learn(social, 0.05);
  assert.equal(brain.classifySom(social), "social_cluster");
});

test("neural policy selects flee for threatened villagers, assist for guards, and socialize near peers", () => {
  const brain = new NpcNeuralSom();

  // Peaceful farmer detects a close threat -> flee
  const threatInputs = buildBrainInputs(
    0.45,
    { ambition: 0.3, aggression: 0.15, lawfulness: 0.8, bravery: 0.2 },
    "farmer",
    {
      ...emptyPerception(),
      nearestThreat: { id: "sk-1", name: "Skeleton", x: 4, z: 0, dist: 3.5, hostile: true, injured: false, isPlayer: false },
    },
    true,
  );
  const fleeRes = brain.decide(threatInputs, "work", {
    guard: false,
    combatant: false,
    canTrain: false,
    hasTargetEntity: false,
    hasThreat: true,
    hasAllyInNeed: false,
  });
  assert.equal(fleeRes.intent, "flee");

  // Guard detects an injured ally and threat -> assist
  const guardInputs = buildBrainInputs(
    0.9,
    { ambition: 0.5, aggression: 0.7, lawfulness: 0.9, bravery: 0.85 },
    "warrior",
    {
      ...emptyPerception(),
      nearestThreat: { id: "sk-1", name: "Skeleton", x: 6, z: 0, dist: 5, hostile: true, injured: false, isPlayer: false },
      nearestAllyInNeed: { id: "npc-3", name: "Baker", x: 4, z: 1, dist: 4, hostile: false, injured: true, isPlayer: false },
      nearbyNpcCount: 2,
    },
    true,
  );
  const assistRes = brain.decide(guardInputs, "patrol", {
    guard: true,
    combatant: true,
    canTrain: false,
    hasTargetEntity: true,
    hasThreat: true,
    hasAllyInNeed: true,
  });
  assert.equal(assistRes.intent, "assist");
});

test("FreeWill.think uses NPC/player perception to plan movement goals and task labels", () => {
  const will = new FreeWill();
  const now = 500_000;
  const mind = will.think(
    "farmer-test",
    "farmer",
    { x: 0, z: 0 },
    { x: 0, z: 0 },
    { guard: false, hpFraction: 0.5, ward: false },
    now,
    {
      ...emptyPerception(),
      nearestThreat: { id: "p-1", name: "Outlaw", x: 3, z: 4, dist: 5, hostile: true, injured: false, isPlayer: true },
    },
  );
  assert.equal(mind.intent, "flee");
  assert.ok(mind.goal && Math.hypot(mind.goal.x, mind.goal.z) > 5);
  assert.equal(will.label(mind), "Evading Outlaw");
});

test("full-HP peaceful villager flees wanted player instead of socializing", () => {
  const will = new FreeWill();
  const now = 600_000;
  const mind = will.think(
    "merchant-test",
    "merchant",
    { x: 0, z: 0 },
    { x: 0, z: 0 },
    { guard: false, hpFraction: 1, ward: false },
    now,
    {
      ...emptyPerception(),
      nearestPlayer: { id: "p-wanted", name: "Bandit", x: 3, z: 2, dist: 3.6, hostile: true, injured: false, isPlayer: true },
      nearestThreat: { id: "p-wanted", name: "Bandit", x: 3, z: 2, dist: 3.6, hostile: true, injured: false, isPlayer: true },
      nearbyPlayerCount: 1,
    },
  );
  assert.equal(mind.intent, "flee");
  assert.ok(mind.goal && mind.goal.x < 0 && mind.goal.z < 0, "flee goal points away from wanted player");
});
