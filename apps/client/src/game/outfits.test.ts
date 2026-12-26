import assert from "node:assert/strict";
import { test } from "node:test";
import { Bone, Matrix4, Vector3 } from "three";
import { MENS_CUTS, NPC_ROSTER, VILLAGE_FOOL_ID, WOMENS_CUTS, isCastleGuardian } from "@clash/shared";
import { layered } from "./avatar-body.ts";
import { loft, type Ring } from "./avatar-geo.ts";
import { SKIRT, skirtSkeleton } from "./avatar-cloth.ts";
import { isWoman } from "./face-looks.ts";
import { outfitBody } from "./outfit-cuts.ts";
import { outfitFor } from "./outfits.ts";
import { packOutfit } from "./outfit.worker.ts";
import { openSets } from "./creatures/folk-pack.ts";

const look = ({ cut, shirt, jerkin, trousers, mantle }: ReturnType<typeof outfitFor>) => [cut, shirt, jerkin, trousers, mantle].join();
const dye = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const apart = (a: string, b: string) => Math.hypot(...dye(a).map((v, i) => v - dye(b)[i]!));

test("everybody owns one outfit, always the same, and neighbours in a trade look different", () => {
  for (const job of new Set(NPC_ROSTER.map((n) => n.job))) {
    const people = NPC_ROSTER.filter((n) => n.job === job), worn = people.map((n) => outfitFor(n.id, job, isWoman(n.name)));
    people.forEach((n, i) => assert.equal(look(outfitFor(n.id, job, isWoman(n.name))), look(worn[i]!)));
    assert.equal(new Set(worn.map(look)).size, worn.length, `${job}: two people dressed the same`);
    for (let i = 1; i < worn.length; i++) {
      const [a, b] = [worn[i - 1]!, worn[i]!];
      assert.ok(a.cut !== b.cut || (["shirt", "jerkin", "trousers"] as const).some((slot) => apart(a[slot], b[slot]) > 24), `${people[i - 1]!.id} and ${people[i]!.id}`);
    }
  }
});

test("only the village fool wears the other sex's clothes, in the climate villages too", () => {
  const crossed = NPC_ROSTER.filter((n) => !n.race && !isCastleGuardian(n.id)).filter((n) => {
    const woman = isWoman(n.name);
    return (woman ? MENS_CUTS : WOMENS_CUTS).includes(outfitFor(n.id, n.job, woman, n.climate).cut);
  });
  assert.deepEqual(crossed.map((n) => n.id), [VILLAGE_FOOL_ID]);
});

test("every cut is skinned to bones that exist, in at most eight draw calls", () => {
  for (const cut of new Set(NPC_ROSTER.flatMap((n) => [false, true].map((f) => outfitFor(n.id, n.job, f))))) {
    const parts = Object.entries(outfitBody(cut.cut));
    assert.ok(parts.length <= 8);
    for (const [slot, geo] of parts) {
      const weight = geo.getAttribute("skinWeight"), bone = geo.getAttribute("skinIndex"), p = geo.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        assert.ok(Math.abs(weight.getX(i) + weight.getY(i) + weight.getZ(i) + weight.getW(i) - 1) < 1e-3, `${cut.cut} ${slot}: weights`);
        assert.ok(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i)), `${cut.cut} ${slot}: position`);
        for (const v of [bone.getX(i), bone.getY(i), bone.getZ(i), bone.getW(i)]) assert.ok(v < SKIRT.firstBone + (cut.skirt ? SKIRT.panels * 2 : 0), `${cut.cut} ${slot}: bone ${v}`);
      }
    }
  }
});

test("a vest shades the shirt at its edge and hides the shirt below it", () => {
  const tube = (r: number, y0: number, y1: number) => loft([[y0, r, r], [y1, r, r]] as Ring[], { bone0: 0, seg: 40, step: 0.02 }), shirt = tube(0.15, 1.05, 1.5), vest = tube(0.162, 1.05, 1.3), before = shirt.index!.count;
  layered([shirt, vest]);
  const light = (g: typeof shirt, y: number) => { const p = g.getAttribute("position"), c = g.getAttribute("color"); let best = 0; for (let i = 1; i < p.count; i++) if (Math.abs(p.getY(i) - y) < Math.abs(p.getY(best) - y)) best = i; return c.getX(best); };
  assert.ok(light(shirt, 1.304) < 0.95 && light(shirt, 1.45) === 1, "the shadow lies along the edge only");
  assert.ok(shirt.index!.count < before * 0.8 && shirt.index!.count > before * 0.3, "what the vest covers is gone, the rest is there");
  assert.equal(light(vest, 1.2), 1);
});

test("a raised knee pushes the skirt ahead of it at once, and the cloth falls back after it", () => {
  const at: [number, number, number][] = [[0, 0.93, 0], [0, 0.99, 0], [0, 1.54, 0], [-0.19, 1.42, 0], [-0.19, 1.13, 0], [-0.19, 0.87, 0], [0.19, 1.42, 0], [0.19, 1.13, 0], [0.19, 0.87, 0], [-0.088, 0.91, 0], [-0.088, 0.48, 0], [-0.088, 0.06, 0], [0.088, 0.91, 0], [0.088, 0.48, 0], [0.088, 0.06, 0]],
    bones = at.map((p) => { const b = new Bone(); b.matrixWorld.makeTranslation(...p); return b; }), skirt = skirtSkeleton(bones), front = SKIRT.firstBone + 4;
  skirt.drape(0);
  assert.ok(skirt.angle.every((a) => a < 0.12), "it hangs straight when standing");
  // sitting: thighs level, shins down
  for (const [knee, foot, x] of [[10, 11, -0.088], [13, 14, 0.088]] as const) { bones[knee]!.matrixWorld.makeTranslation(x, 0.9, 0.43); bones[foot]!.matrixWorld.makeTranslation(x, 0.48, 0.43); }
  skirt.drape(1 / 60);
  const fold = new Vector3().setFromMatrixPosition(bones[0] && skirt.bones[front + 1]!.matrixWorld);
  assert.ok(fold.z > 0.5 && fold.y > 0.9, `the fold lies over the knees, at ${fold.toArray()}`);
  const hem = new Vector3(0, SKIRT.knee - 0.4, SKIRT.rz).applyMatrix4(new Matrix4().multiplyMatrices(skirt.bones[front + 1]!.matrixWorld, skirt.boneInverses[front + 1]!));
  assert.ok(hem.z > 0.5 && hem.y < 0.7, `the hem hangs in front of the shins, at ${hem.toArray()}`);
  for (const [knee, foot, x] of [[10, 11, -0.088], [13, 14, 0.088]] as const) { bones[knee]!.matrixWorld.makeTranslation(x, 0.48, 0); bones[foot]!.matrixWorld.makeTranslation(x, 0.06, 0); }
  skirt.drape(1 / 60);
  assert.ok(skirt.angle[4]! > 1, "it does not snap back");
  for (let i = 0; i < 120; i++) skirt.drape(1 / 60);
  assert.ok(skirt.angle[4]! < 0.15, "it comes to rest");
});

test("an outfit cut in the worker arrives as it was made", () => {
  const { near, far } = structuredClone(packOutfit("noble")), sets = openSets(near, far);
  for (const [slot, made] of Object.entries(outfitBody("noble"))) {
    const got = sets.near[slot]!;
    assert.deepEqual(Object.keys(got.attributes), Object.keys(made.attributes));
    for (const [name, a] of Object.entries(made.attributes)) {
      const b = got.getAttribute(name);
      assert.ok(a.itemSize === b.itemSize && a.normalized === b.normalized && !Object.keys(made.morphAttributes).length, `${slot} ${name}`);
      assert.deepEqual(b.array, a.array);
    }
    assert.deepEqual(got.index!.array, made.index!.array);
    assert.ok(sets.far[slot]!.index!.count <= got.index!.count && sets.far[slot]!.getAttribute("position") === got.getAttribute("position"));
  }
});
