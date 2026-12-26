import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, InstancedMesh, type BufferGeometry, type Material } from "three";
import { barkMaterial, boulderMaterial, leafMaterial, leafShadowMaterial, surfaceDetail } from "../materials";
import { boulderGeometry } from "../rock-geometry";
import { bareTreeGeometry, Grove, SHRUB, SILVER_LEAVES, SILVER_SAPLING, SILVER_TREE, TREE_RANGE, treeGeometry } from "../tree-geometry";
import { REGION_BY_ID, isClearForProp, mulberry32, type Quality } from "./common";
import { Field, spot, type Part, type Spot } from "./field";
import { brambleGeometry, fernGeometry, gladeTuft } from "./plants";
import { badlandGeometry, basaltGeometry, karstGeometry } from "./rocks";
import { basaltMaterial, MEADOW, meadowMaterial, plantMaterial, silverBark } from "./valley-materials";

const DENSITY: Record<Quality, number> = { low: 0.45, medium: 0.72, high: 1 };
const TUFTS: Record<Quality, number> = { low: 500, medium: 1500, high: 2800 };

const shapes = new Map<string, BufferGeometry>();
/** built the first time the valley opens and kept, like the trees of Greenvalley */
const shape = (key: string, make: () => BufferGeometry) => {
  let g = shapes.get(key);
  if (!g) shapes.set(key, (g = make()));
  return g;
};

/** `groves`: thick here and open there, instead of evenly spread */
interface Scatter { at: readonly string[]; from: number; to: number; count: number; pad: number; groves?: boolean }
const thicket = (x: number, z: number) => Math.sin(x * 0.052 + 1.7 * Math.sin(z * 0.031)) * Math.sin(z * 0.047 + 1.3 * Math.sin(x * 0.037)) > 0.05;
type Place = (x: number, z: number, roll: () => number) => Spot;

/** everything that grows or lies in the wild parts of the valley; the seed never changes, so neither does the land */
function plantValley(quality: Quality) {
  const density = DENSITY[quality], range = TREE_RANGE[quality], tint = new Color(), greens = SILVER_LEAVES.map((c) => new Color(c));
  const fields: Field[] = [], groves: Grove[] = [];
  let seed = 42019;
  const scatter = ({ at, from, to, count, pad, groves: grouped }: Scatter, place: Place) => {
    const roll = mulberry32(seed++), spots: Spot[] = [], target = Math.round(count * density), regions = at.map((id) => REGION_BY_ID.get(id)!);
    for (let i = 0; i < target * (grouped ? 9 : 5) && spots.length < target; i++) {
      const region = regions[i % regions.length], a = roll() * Math.PI * 2, r = from + Math.sqrt(roll()) * (to - from), x = region.x + Math.cos(a) * r, z = region.z + Math.sin(a) * r;
      if (isClearForProp(x, z, pad) && (!grouped || thicket(x, z) || roll() < 0.12)) spots.push(place(x, z, roll));
    }
    return spots;
  };
  /** shares the spots out between several shapes, so neighbours differ */
  const field = (spots: Spot[], kinds: { near: Part[]; far: Part[] }[], close: number, reach?: number) =>
    kinds.forEach((kind, k) => { const own = spots.filter((_, i) => i % kinds.length === k); if (own.length) fields.push(new Field(own, kind.near, kind.far, close, reach)); });
  const part = (geometry: BufferGeometry, material: Material, shadow = true): Part[] => [{ geometry, material, shadow }];
  const pale = (roll: () => number, spread = 0.3) => tint.setScalar(1 - spread / 2 + roll() * spread).multiply(new Color(1 + (roll() - 0.5) * 0.1, 1, 1 + (roll() - 0.5) * 0.1));

  // Elven glade: old silver trees, their young, and the forest floor beneath them
  const silver = (at: Scatter, variant: number, low: number, high: number) => {
    const spots = scatter(at, (x, z, roll) => {
      const s = low + roll() * (high - low);
      return spot(x, z, roll() * 6.283, [s, s * (0.88 + roll() * 0.26), s], tint.copy(greens[Math.floor(roll() * greens.length)]).multiplyScalar(0.85 + roll() * 0.4));
    });
    if (spots.length) groves.push(new Grove(spots.map((s) => ({ ...s, color: s.color! })), treeGeometry(variant), silverBark(), leafMaterial("#ffffff"), leafShadowMaterial()));
  };
  const glade = ["elven_glade"];
  silver({ at: glade, from: 24, to: 142, count: 120, pad: 2.6, groves: true }, SILVER_TREE, 0.78, 1.3);
  silver({ at: glade, from: 22, to: 135, count: 110, pad: 2, groves: true }, SILVER_SAPLING, 0.6, 1.15);
  const shrub = treeGeometry(SHRUB), leaves = leafMaterial("#ffffff");
  field(scatter({ at: glade, from: 21, to: 120, count: 190, pad: 0.8, groves: true }, (x, z, roll) => {
    const s = 0.7 + roll() * 0.8;
    return spot(x, z, roll() * 6.283, [s, s * (0.8 + roll() * 0.5), s], tint.copy(greens[Math.floor(roll() * greens.length)]).multiplyScalar(0.8 + roll() * 0.5));
  }), [{ near: part(shrub.crown, leaves), far: part(shrub.far, leaves) }], 34, 130);
  field(scatter({ at: glade, from: 20.5, to: 110, count: 700, pad: 0.2, groves: true }, (x, z, roll) => {
    const s = 0.7 + roll() * 0.75;
    return spot(x, z, roll() * 6.283, [s, s * (0.8 + roll() * 0.4), s], pale(roll, 0.45));
  }), [0, 1].map((k) => ({ near: part(shape(`fern${k}`, () => fernGeometry(k * 50 + 3)), plantMaterial(), false), far: [] })), 48, 48);
  field(scatter({ at: glade, from: 21, to: 150, count: 60, pad: 0.8 }, (x, z, roll) => {
    const s = 0.35 + roll() ** 2 * 1.5;
    return spot(x, z, roll() * 6.283, [s * (0.9 + roll() * 0.5), s * (0.7 + roll() * 0.4), s], tint.set("#d3e3c2").multiplyScalar(0.8 + roll() * 0.35), s * 0.3);
  }), [5, 9].map((k) => ({ near: part(shape(`mossy${k}`, () => boulderGeometry(k, 4)), boulderMaterial()), far: part(shape(`mossy${k}far`, () => boulderGeometry(k, 1)), boulderMaterial()) })), 40, 170);

  // Bramble Karst Warrens
  const warren = ["goblin_warren"];
  field(scatter({ at: warren, from: 20, to: 165, count: 95, pad: 1.5 }, (x, z, roll) => {
    const s = 0.8 + roll() ** 1.8 * 1.7;
    return spot(x, z, roll() * 6.283, [s, s * (0.7 + roll() * 0.5), s], pale(roll), 0, [(roll() - 0.5) * 0.12, (roll() - 0.5) * 0.12]);
  }), [1, 2, 3].map((k) => ({ near: part(shape(`karst${k}`, () => karstGeometry(k, true)), boulderMaterial()), far: part(shape(`karst${k}far`, () => karstGeometry(k, false)), boulderMaterial()) }))
    .concat([5, 9].map((k) => ({ near: part(shape(`mossy${k}`, () => boulderGeometry(k, 4)), boulderMaterial()), far: part(shape(`mossy${k}far`, () => boulderGeometry(k, 1)), boulderMaterial()) }))), 60);
  field(scatter({ at: warren, from: 18, to: 158, count: 130, pad: 1 }, (x, z, roll) => {
    const s = 0.75 + roll() * 0.85;
    return spot(x, z, roll() * 6.283, [s * 1.15, s, s * 1.15], pale(roll, 0.4));
  }), [1, 2].map((k) => ({ near: part(shape(`bramble${k}`, () => brambleGeometry(k, true)), plantMaterial()), far: part(shape(`bramble${k}far`, () => brambleGeometry(k, false)), plantMaterial()) })), 40, 200);

  // Ironjaw badlands
  field(scatter({ at: ["orc_stronghold"], from: 28, to: 170, count: 105, pad: 1.6 }, (x, z, roll) => {
    const s = 0.75 + roll() ** 1.5 * 2.4;
    return spot(x, z, roll() * 6.283, [s * (0.9 + roll() * 0.4), s * (0.65 + roll() * 0.8), s], pale(roll));
  }), [1, 2, 3].map((k) => ({ near: part(shape(`badland${k}`, () => badlandGeometry(k, true)), boulderMaterial()), far: part(shape(`badland${k}far`, () => badlandGeometry(k, false)), boulderMaterial()) })), 60);

  // Dragon Spire and the caldera: basalt breaking through, and what the fire left of the forest
  const burnt = ["dragon_spire", "deos_rift"];
  field(scatter({ at: burnt, from: 42, to: 172, count: 88, pad: 1.8 }, (x, z, roll) => {
    const s = 0.5 + roll() ** 1.4 * 1.15;
    return spot(x, z, roll() * 6.283, [s * (0.85 + roll() * 0.4), s * (0.7 + roll() * 0.75), s], pale(roll), 0, [(roll() - 0.5) * 0.2, (roll() - 0.5) * 0.2]);
  }), [1, 2, 3].map((k) => ({ near: part(shape(`spire${k}`, () => basaltGeometry(k + 20, 2.3, 7.5, 0.72, true, 0.8)), basaltMaterial()), far: part(shape(`spire${k}far`, () => basaltGeometry(k + 20, 2.3, 7.5, 0.72, false, 0.8)), basaltMaterial()) })), 60);
  const bare = (kind: "burnt" | "gnarled", at: Scatter) => field(scatter(at, (x, z, roll) => {
    const s = 0.7 + roll() * 0.75;
    return spot(x, z, roll() * 6.283, [s, s * (0.8 + roll() * 0.45), s], pale(roll, 0.4), 0, [(roll() - 0.5) * 0.18, (roll() - 0.5) * 0.18]);
  }), [1, 2, 3].map((k) => ({ near: part(shape(`${kind}${k}`, () => bareTreeGeometry(kind, k, true)), barkMaterial()), far: part(shape(`${kind}${k}far`, () => bareTreeGeometry(kind, k, false)), barkMaterial()) })), range);
  bare("burnt", { at: burnt, from: 42, to: 175, count: 58, pad: 1.2 });
  bare("gnarled", { at: warren, from: 21, to: 160, count: 44, pad: 1.4 });
  return { fields, groves };
}

/** grass that travels with the camera through the glade: one draw, placed by the shader (see MEADOW) */
function gladeGrass(quality: Quality) {
  const mesh = new InstancedMesh(shape("tuft", () => gladeTuft(4, quality === "high" ? 9 : 7, true)), meadowMaterial(), TUFTS[quality]), roll = mulberry32(777), tint = new Color();
  for (let i = 0; i < TUFTS[quality]; i++) {
    const s = 0.8 + roll() * 0.7;
    mesh.setMatrixAt(i, spot((roll() - 0.5) * MEADOW.patch, (roll() - 0.5) * MEADOW.patch, roll() * 6.283, [s, s, s]).matrix);
    mesh.setColorAt(i, tint.setRGB(0.8 + roll() * 0.45, 0.85 + roll() * 0.35, 0.7 + roll() * 0.5));
  }
  mesh.frustumCulled = false;
  mesh.receiveShadow = quality === "high";
  return mesh;
}

export function InstancedBiomeProps({ quality }: { quality: Quality }) {
  const land = useMemo(() => plantValley(quality), [quality]), grass = useMemo(() => gladeGrass(quality), [quality]);
  useEffect(() => { surfaceDetail.value = quality === "low" ? 0 : 1; }, [quality]);
  useEffect(() => () => {
    for (const f of land.fields) f.dispose();
    for (const g of land.groves) g.dispose();
    grass.dispose();
  }, [land, grass]);
  useFrame(({ camera }) => {
    for (const f of land.fields) f.update(camera.position);
    for (const g of land.groves) { g.update(camera.position, TREE_RANGE[quality]); g.castShadow(quality !== "low"); }
    grass.visible = Math.hypot(camera.position.x - MEADOW.x, camera.position.z - MEADOW.z) < MEADOW.radius + MEADOW.fade;
  });
  return (
    <group>
      {land.fields.map((f, i) => <primitive key={i} object={f.group} />)}
      {land.groves.flatMap((g) => g.meshes).map((mesh, i) => <primitive key={i} object={mesh} />)}
      <primitive object={grass} />
    </group>
  );
}
