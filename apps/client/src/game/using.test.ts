import assert from "node:assert/strict";
import { test } from "node:test";
import { CONSUME_AT, CORK_POP, MOUTHFULS, usingPose, type UsingKind } from "./using";

const kinds: UsingKind[] = ["drink", "sup", "eat"];
test("using starts and ends at rest, and finishes the item", () => {
  for (const kind of kinds) for (const u of [0, 1]) {
    const { left, cork, twist, ...pose } = usingPose(kind, u);
    for (const [name, value] of Object.entries(pose)) assert.equal(value, 0, `${kind} ${name} at ${u}`);
    assert.ok(Math.abs(left - (1 - u)) < 1e-9);
    assert.equal(cork + twist, u && kind === "drink" ? 2 : 0);
  }
});
test("values stay in range, and mouthfuls happen at the lips with the cork out", () => {
  for (const kind of kinds) {
    for (let u = 0; u <= 1; u += 0.005) for (const [name, value] of Object.entries(usingPose(kind, u))) assert.ok(value >= -1e-9 && value <= 1 + 1e-9, `${kind} ${name} at ${u}: ${value}`);
    for (const at of MOUTHFULS[kind]) assert.ok(usingPose(kind, at).mouth > 0.99, `${kind} ${at}`);
    assert.ok(MOUTHFULS[kind].filter((at) => at < CONSUME_AT).length === 2);
  }
  assert.equal(usingPose("drink", MOUTHFULS.drink[0] - 0.03).cork, 1);
  assert.equal(usingPose("drink", CORK_POP - 0.02).cork, 0);
});
