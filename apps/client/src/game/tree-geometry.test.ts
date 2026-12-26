import assert from "node:assert/strict";
import { test } from "node:test";
import { Color, Matrix4, MeshBasicMaterial, Vector3, type BufferGeometry } from "three";
import { bareTreeGeometry, deadBushGeometry, Grove, pineGeometry, SHRUB, SILVER_SAPLING, SILVER_TREE, treeGeometry } from "./tree-geometry.ts";
import { boulderGeometry } from "./rock-geometry.ts";

const tris = (g: BufferGeometry) => (g.index?.count ?? g.getAttribute("position").count) / 3;
const finite = (g: BufferGeometry) => assert.ok(Object.values(g.attributes).every((a) => Array.from(a.array).every(Number.isFinite)));

test("trees stand on the ground inside their old outline, and the far ones stay cheap", () => {
  for (const t of [treeGeometry(0), treeGeometry(1), pineGeometry(false), pineGeometry(true)]) {
    for (const g of Object.values(t)) finite(g);
    t.crown.computeBoundingBox();
    const { min, max } = t.crown.boundingBox!;
    assert.ok(min.y > 0.1 && max.y < 10.5 && Math.max(max.x, -min.x, max.z, -min.z) < 5.2, `${min.y} ${max.y} ${max.x}`);
    assert.ok(tris(t.far) < 330 && tris(t.crown) + tris(t.trunk) < 2600, `${tris(t.far)} ${tris(t.crown)} ${tris(t.trunk)}`);
  }
  for (const snow of [false, true]) for (const slim of [false, true]) {
    const pine = pineGeometry(snow, slim), top = (g: BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!.max.y; };
    for (const g of Object.values(pine)) finite(g);
    // needles close over the end of the trunk, and the picture of the far tree is as tall as the tree
    assert.ok(top(pine.crown) > top(pine.trunk) && Math.abs(top(pine.crown) - top(pine.far)) < 0.6 && tris(pine.far) <= 12 && tris(pine.crown) < 2300, `${top(pine.crown)} ${top(pine.trunk)} ${top(pine.far)} ${tris(pine.crown)}`);
  }
  finite(deadBushGeometry()); finite(boulderGeometry(2, 4));
});

test("a grove draws each tree once, whole near the camera and simple far away", () => {
  const material = new MeshBasicMaterial();
  const trees = Array.from({ length: 10 }, (_, i) => ({ x: i * 10, z: 0, matrix: new Matrix4().makeTranslation(i * 10, 0, 0), color: new Color() }));
  const grove = new Grove(trees, pineGeometry(false), material, material, material), counts = () => grove.meshes.map((m) => m.visible ? m.count : 0);
  grove.update(new Vector3(0, 2, 0), 35); assert.deepEqual(counts(), [4, 4, 6]);
  grove.update(new Vector3(1, 2, 0), 35); assert.deepEqual(counts(), [4, 4, 6]);
  grove.update(new Vector3(900, 2, 0), 35); assert.deepEqual(counts(), [0, 0, 10]);
  grove.update(new Vector3(0, 2, 0), 200); assert.deepEqual(counts(), [10, 10, 0]);
});

test("the trees of the elven glade are taller, stand on the ground and stay cheap from afar", () => {
  for (const [variant, high] of [[SILVER_TREE, 13], [SILVER_SAPLING, 9.5], [SHRUB, 1.2]] as const) {
    const t = treeGeometry(variant);
    for (const g of Object.values(t)) finite(g);
    t.crown.computeBoundingBox();
    assert.ok(t.crown.boundingBox!.max.y > high && tris(t.far) < 340 && tris(t.crown) + tris(t.trunk) < 2600, `${variant} ${t.crown.boundingBox!.max.y} ${tris(t.far)}`);
  }
  for (const kind of ["burnt", "gnarled"] as const) {
    finite(bareTreeGeometry(kind, 2, true));
    assert.ok(tris(bareTreeGeometry(kind, 2, false)) < 330);
  }
});
