import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { PlaneGeometry, Shape, ShapeGeometry, Vector2, type Group } from "three";
import { BUILDINGS, type BuildingDef } from "@clash/shared";
import { BuildingProxy } from "../Buildings";
import { clothesForm } from "../clothes-form";
import { shared, timberMaterial } from "../materials";
import { clothMaterial as woven } from "../outfits";
import { crateGeometry, stallGeometry, type Trade } from "../stall-geometry";
import { clothMaterial } from "../wind";
import { Built, Kit, rand } from "./sets";

// A market street in the guild district, running along z like the bazaar at home did.
const STEP = 4.7, ROWS = 6;
const STALLS = Array.from({ length: ROWS * 2 }, (_, i) => {
  const side = i % 2 ? 1 : -1, trade: Trade = (["clothes", "produce", "produce", "remedies", "arms", "clothes", "clothes", "produce", "stone", "clothes", "produce", "remedies"] as const)[i]!;
  return { side, z: 9.4 - Math.floor(i / 2) * STEP - (side > 0 ? 0.9 : 0), trade, color: ["#74382e", "#3c5a52", "#8a6a2f", "#3f4d74", "#6f5a86", "#7a4a2c"][(i * 5) % 6]! };
});
const house = (id: string, x: number, z: number, yaw: number): BuildingDef => ({ ...BUILDINGS.find((b) => b.id === id)!, x, z, yaw: yaw as BuildingDef["yaw"] });
const E = Math.PI / 2, HOUSES = [
  house("tudor", -11, 8, E), house("hearth", -13, -2.5, E), house("tudor", -11, -13, E), house("lodge", -14, -24, E), house("hearth", 11.5, 9, -E), house("tudor", 11, -0.5, -E), house("forge", 14, -13, -E), house("tudor", 11, -23, -E), house("manor", 0, -46, 0), house("tudor", 4, 27, 2 * E), house("hearth", -8, 26, 2 * E),
];
/** a tunic held out by the line through its sleeves */
const TUNIC = new Shape([[-0.62, 0], [-0.66, -0.17], [-0.3, -0.26], [-0.27, -0.55], [-0.36, -1.02], [0.36, -1.02], [0.27, -0.55], [0.3, -0.26], [0.66, -0.17], [0.62, 0], [0.13, -0.02], [0, -0.09], [-0.13, -0.02]].map(([x, y]) => new Vector2(x, y)));
const CANOPY = new PlaneGeometry(3.9, 2.7, 24, 10), VALANCE = new PlaneGeometry(3.9, 0.34, 48, 4);
/** a rope across the street with cloth and shirts drying on it */
function Line({ seed, reducedMotion }: { seed: number; reducedMotion: boolean }) {
  const swing = useRef<Group>(null), kit = useMemo(() => {
    const k = new Kit(), dye = ["#7d4a40", "#4d5f73", "#a08a58", "#d8cfb8", "#66704f", "#75687a", "#93644f"];
    for (let i = 0, x = -2.7; i < 6; i++) {
      const color = woven("wool", dye[Math.floor(rand(seed + i * 3) * 7)]!, 3), sag = (v: number) => -0.34 * (1 - (v / 3.6) ** 2);
      if ((i + seed) % 3 === 1) { k.add(color, new ShapeGeometry(TUNIC), [x + 0.66, sag(x + 0.6) + 0.02, 0]); x += 1.42; continue; }
      const w = 0.6 + rand(seed + i) * 0.35, long = 0.95 + rand(seed + i * 7) * 0.4, sheet = new PlaneGeometry(w, long, 12, 4).translate(0, -long / 2, 0), at = sheet.getAttribute("position");
      for (let v = 0; v < at.count; v++) at.setZ(v, Math.sin(at.getX(v) * 17 + i) * 0.035 * (0.4 - at.getY(v)));
      sheet.computeVertexNormals();
      k.add(color, sheet, [x + w / 2, sag(x + w / 2), 0]);
      x += w + 0.1;
      if (x > 2.6) break;
    }
    for (let i = 0; i < 12; i++) { const a = -3.6 + i * 0.6, b = a + 0.6, y = (v: number) => -0.34 * (1 - (v / 3.6) ** 2); k.box(shared("canvas", 0.4, "#6b5a40"), [Math.hypot(0.6, y(b) - y(a)) + 0.01, 0.014, 0.014], [(a + b) / 2, (y(a) + y(b)) / 2, 0], [0, 0, Math.atan2(y(b) - y(a), 0.6)]); }
    return k;
  }, [seed]);
  useFrame(({ clock }) => { if (swing.current && !reducedMotion) swing.current.rotation.x = Math.sin(clock.elapsedTime * 0.9 + seed) * 0.06 + Math.sin(clock.elapsedTime * 2.1 + seed) * 0.02; });
  return <group ref={swing}><Built kit={kit} /></group>;
}
export function Market({ reducedMotion }: { reducedMotion: boolean }) {
  const { ground, crates, forms } = useMemo(() => {
    const ground = new Kit(), post = timberMaterial();
    ground.box(shared("pavers", 3.6, "#b3a68f", 0.5), [7.4, 0.1, 60], [0, -0.05, -8]).box(shared("dirt", 3.4, "#a08a68", 0.6), [36, 0.1, 80], [0, -0.07, -12]).box(shared("grass", 4, "#c9cfa8", 0.4), [420, 0.1, 420], [0, -0.1, 0]);
    for (const [z, y] of LINES_AT) for (const side of [-1, 1]) ground.box(post, [0.13, y + 0.2, 0.13], [side * 3.62, y / 2 + 0.1, z]);
    const crates = crateGeometry(STALLS.flatMap(({ side, z }, i) => i % 3 ? [] : [[side * 5.3, 0.36, z - 2.35, 0.72, i * 0.7], [side * 5.35, 0.97, z - 2.3, 0.5, i] as const]).map(([x, y, z, s, r]) => [x!, y!, z!, s!, r!] as const));
    // the tailors show their work on forms in front of the stall
    const ids = ["clothes_bodice", "clothes_waistcoat", "clothes_merchant", "clothes_kirtle_gold", "clothes_healer", "clothes_tunic", "clothes_noble_blue", "clothes_kirtle"] as const, forms = STALLS.filter(({ trade }) => trade === "clothes").flatMap(({ side, z }, i) => [-1, 1].map((e, j) => {
      const form = clothesForm(ids[(i * 2 + j) % ids.length]!, true);
      form.position.set(side * 2.75, 0.02, z + e * 1.75);
      form.rotation.y = -side * E - e * 0.25;
      return form;
    }));
    return { ground, crates, forms };
  }, []);
  useEffect(() => () => crates.dispose(), [crates]);
  return <>
    <Built kit={ground} />
    {STALLS.map(({ side, z, trade, color }) => <group key={`${side}${z}`} position={[side * 4.15, 0, z]} rotation={[0, -side * E, 0]} dispose={null}>
      <mesh geometry={stallGeometry(trade)} material={timberMaterial()} castShadow receiveShadow />
      <mesh position={[0, 2.6, 0]} rotation={[-Math.PI / 2 + 0.375, 0, 0]} castShadow material={clothMaterial("canopy", color, 3.9, 2.7, "#c0b291")} geometry={CANOPY} />
      <mesh position={[0, 1.94, 1.26]} material={clothMaterial("valance", color, 3.9, 0.34, "#c0b291")} geometry={VALANCE} />
    </group>)}
    <mesh geometry={crates} material={timberMaterial()} castShadow receiveShadow />
    {forms.map((form, i) => <primitive key={i} object={form} />)}
    {LINES_AT.map(([z, y], i) => <group key={z} position={[0, y, z]}><Line seed={i + 1} reducedMotion={reducedMotion} /></group>)}
    {HOUSES.map((def, i) => <BuildingProxy key={i} def={def} />)}
  </>;
}
const LINES_AT: readonly (readonly [z: number, y: number])[] = [[7, 3.7], [-0.4, 3.6], [-7.2, 3.8], [-14.4, 3.7]];
