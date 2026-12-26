import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3 } from "three";
import { MONSTER_VALLEY_BOXES, MONSTER_VALLEY_STRUCTURES } from "@clash/shared";
import { BUILDERS, gateModel, plazaModel, type Model } from "./buildings.ts";

const measure = (model: Model) => {
  const box = new Box3();
  let triangles = 0;
  for (const g of Object.values(model)) {
    assert.ok(Object.values(g.attributes).every((a) => Array.from(a.array).every(Number.isFinite)));
    g.computeBoundingBox(); box.union(g.boundingBox!);
    triangles += (g.index?.count ?? g.getAttribute("position").count) / 3;
  }
  return { box, triangles };
};
test("every structure of the valley fills its collision box, stands on the ground, and is cheap from afar", () => {
  assert.ok(MONSTER_VALLEY_BOXES.length > MONSTER_VALLEY_STRUCTURES.length - 4);
  for (const [kind, { radius, tall, build }] of Object.entries(BUILDERS)) for (const make of build) {
    const near = measure(make(true)), far = measure(make(false)), size = near.box.max.x - near.box.min.x;
    assert.ok(near.box.min.y < 0.1 && near.box.min.y > -1, `${kind} ${near.box.min.y}`);
    if (kind !== "goblin_campfire") assert.ok(size > radius * 1.5 && size < radius * 2.8, `${kind} is ${size} wide`);
    if (tall) assert.ok(near.box.max.y > tall * 0.8 && near.box.max.y < tall * 1.15, `${kind} is ${near.box.max.y} high`);
    assert.ok(near.triangles < 48000 && far.triangles < 9000, `${kind} ${near.triangles} ${far.triangles}`);
  }
  for (const model of [gateModel(), plazaModel()]) assert.ok(measure(model).box.min.y > -0.2);
});
