import assert from "node:assert/strict";
import { test } from "node:test";
import { BoxGeometry, Color, InstancedMesh, MeshBasicMaterial, Vector3 } from "three";
import { Field, spot } from "./field.ts";

test("a field draws each thing once: whole, simple or not at all", () => {
  const material = new MeshBasicMaterial(), part = { geometry: new BoxGeometry(), material };
  const field = new Field(Array.from({ length: 10 }, (_, i) => spot(i * 10, 0, 0, [1, 1, 1], new Color())), [part], [part], 25, 65);
  const counts = () => field.group.children.map((m) => (m.visible ? (m as InstancedMesh).count : 0));
  const home = new Vector3(0, 2, 0);
  for (let i = 0; i < 2; i++) { field.update(home); assert.deepEqual(counts(), [1, 1], "one of each while the shaders warm up"); }
  field.update(home); assert.deepEqual(counts(), [3, 4]);
  field.update(new Vector3(90, 2, 0)); assert.deepEqual(counts(), [3, 4]);
  field.update(new Vector3(900, 2, 0)); assert.deepEqual(counts(), [0, 0]);
  assert.equal(new Field([], [part], [part], 25).group.children.length, 0);
});
