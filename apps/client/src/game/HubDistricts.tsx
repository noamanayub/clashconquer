import { memo, useMemo } from "react";
import { BoxGeometry, BufferGeometry, CircleGeometry, Color, DoubleSide, Float32BufferAttribute, type MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ARENA_RING_RADIUS, BLACKGLASS_PIT, DISTRICTS, PORTAL, landmarkBoxes, type District } from "@clash/shared";
import { FountainWater } from "./Water";
import { DistrictSign } from "./DistrictSign";
import { CampProps } from "./CampProps";
import { Lod } from "./lod";
import { coneRoof } from "./house-geometry";
import { roofMaterial, shared, timberMaterial, worldMaterial } from "./materials";
import { Lantern } from "./Props";
import { clothMaterial } from "./wind";

// Shared cached vertex-colored stone & wood materials + cached merged landmark geometries
// (eliminates 48 shader-material allocations & heavy RoundedBoxGeometry builds on every <Lod> swap!)
let landmarkMats: [MeshStandardMaterial, MeshStandardMaterial] | null = null;
function getLandmarkMats(): [MeshStandardMaterial, MeshStandardMaterial] {
  if (!landmarkMats) {
    const stone = worldMaterial("stone", 2.5, "#ffffff", 0.5);
    const wood = worldMaterial("wood", 1.1, "#ffffff", 0.4);
    stone.vertexColors = wood.vertexColors = true;
    landmarkMats = [stone, wood];
  }
  return landmarkMats;
}
const landmarkGeoCache = new Map<string, (BufferGeometry | null)[]>();
function getLandmarkGeo(kind: District["kind"]) {
  let cached = landmarkGeoCache.get(kind);
  if (cached) return cached;
  const buckets: BufferGeometry[][] = [[], []];
  (kind === "camp" ? [] : landmarkBoxes(kind)).forEach((b) => {
    const box = new BoxGeometry(b.w, b.h, b.d);
    const geo = box.index ? box.toNonIndexed() : box;
    geo.translate(b.x, b.y, b.z);
    const c = new Color(b.color), colors = new Float32Array(geo.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
    geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
    const wood = kind === "dock" || kind === "camp" || b.color === "#70523a";
    buckets[wood ? 1 : 0]!.push(geo);
  });
  cached = buckets.map((parts) => {
    const merged = parts.length ? mergeGeometries(parts) : null;
    parts.forEach((g) => g.dispose());
    return merged;
  });
  landmarkGeoCache.set(kind, cached);
  return cached;
}

let tower: ReturnType<typeof coneRoof> | undefined;
const towerRoof = () => (tower ??= coneRoof(7, 7, 16, "slate"));
const plazas = new Map<number, BufferGeometry>();
/** paved round whose outer stones end unevenly instead of along a drawn circle */
function plazaGeometry(radius: number) {
  let g = plazas.get(radius);
  if (g) return g;
  g = new CircleGeometry(radius, 240);
  const p = g.getAttribute("position");
  for (let i = 1; i < p.count; i++) {
    const s = Math.sin((((i - 1) % 240) >> 1) * 127.1) * 43758.5453, k = 1 - ((s - Math.floor(s)) * 0.26) / radius;
    p.setXY(i, p.getX(i) * k, p.getY(i) * k);
  }
  plazas.set(radius, g);
  return g;
}
const LandmarkModel = memo(function LandmarkModel({ district, detailed = true, reducedMotion = false }: { district: District; detailed?: boolean; reducedMotion?: boolean }) {
  const { x, z, kind, color } = district;
  const pit = district.id === BLACKGLASS_PIT.id;
  const ringRadius = pit ? BLACKGLASS_PIT.radius : ARENA_RING_RADIUS;
  const materials = useMemo(() => getLandmarkMats(), []);
  const geometry = useMemo(() => getLandmarkGeo(kind), [kind]);
  return (
    <>
      <group position={[x, 0, z]} dispose={null}>
        {geometry.map((g, i) => g && <mesh key={i} geometry={g} material={materials[i]} castShadow={detailed} receiveShadow userData={{ cameraObstacle: true }} />)}
        <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shared(pit ? "dirt" : kind === "camp" ? "pavers" : "stone", kind === "camp" ? 3.6 : 2, pit ? "#856249" : kind === "arena" ? "#b6a17b" : kind === "camp" ? "#e0dcd1" : "#b3ad96", kind === "camp" ? 0.07 : 0.3)} receiveShadow>
          <primitive object={plazaGeometry(kind === "arena" ? 23 : 12)} attach="geometry" />
        </mesh>
        {(kind === "fountain" || kind === "spring") && <>
          <FountainWater spring={kind === "spring"} detailed={detailed} reducedMotion={reducedMotion} />
          {kind === "spring" && [-1, 1].map((side) => <mesh key={side} position={[side * 6, 0.8, 2]} material={shared("rock", 2, "#8c9985")}><sphereGeometry args={[1.2, 24, 16]} /></mesh>)}
        </>}
        {(kind === "shrine" || kind === "ruins") && <mesh position={[0, 2.5, 0]}><octahedronGeometry args={[1.2]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.45} metalness={0.4} roughness={0.2} /></mesh>}
        {kind === "portal" && <>
          <mesh position={[0, PORTAL.y, 0]}><torusGeometry args={[PORTAL.radius, PORTAL.tube, detailed ? 16 : 6, detailed ? 96 : 24]} /><meshStandardMaterial color="#d5c5a0" metalness={0.7} roughness={0.3} /></mesh>
          <mesh position={[0, PORTAL.y, 0]} scale={[1, 1, 0.025]}><sphereGeometry args={[PORTAL.surfaceRadius, detailed ? 64 : 16, detailed ? 32 : 8]} /><meshStandardMaterial color="#699fca" emissive="#5489ca" emissiveIntensity={1.5} transparent opacity={0.55} side={DoubleSide} /></mesh>
          {[-1, 1].map((side) => <mesh key={side} position={[side * 6, 1.2, 3]}><octahedronGeometry args={[0.65]} /><meshStandardMaterial color="#9cd9e5" emissive="#7baee2" emissiveIntensity={1.2} /></mesh>)}
        </>}
        {kind === "tower" && <>
          <mesh position={[0, 17.5, 0]} geometry={towerRoof().roof} material={roofMaterial("slate", "#aaa2cc", "#5a5c4c", ["#ffffff", "#ffffff", "#ffffff", "#ffffff"])} castShadow={detailed} />
          <mesh position={[0, 17.5, 0]} geometry={towerRoof().timber} material={timberMaterial()} />
          <mesh position={[0, 25.8, 0]}><octahedronGeometry args={[1.3]} /><meshStandardMaterial color="#c3b1ee" emissive="#9f86d2" emissiveIntensity={1.2} /></mesh>
          {[4, 11, 15].flatMap((y) => [-1, 1].map((side) => <mesh key={`${y}-${side}`} position={[side * 2, y, 4.02]}><planeGeometry args={[0.8, 1.8]} /><meshStandardMaterial color="#b9d2db" emissive="#82a9cc" emissiveIntensity={0.55} /></mesh>))}
        </>}
        {kind === "mine" && [-1, 1].map((side) => <mesh key={side} position={[side * 1.4, 0.05, 6]} material={shared("stone", 1, "#696b6a")}><boxGeometry args={[0.12, 0.1, 14]} /></mesh>)}
        {kind === "arena" && [-1, 1].map((side) => <group key={side} position={[side * 22, 0, 0]}>
          <mesh position={[0, 5, 0]}><cylinderGeometry args={[0.12, 0.16, 10, 8]} /><meshStandardMaterial color="#776147" /></mesh>
          <mesh position={[1.3, 8.3, 0]} material={clothMaterial("flag", "#9d4239", 2.6, 2.8)}><planeGeometry args={[2.6, 2.8, 20, 10]} /></mesh>
        </group>)}
        {kind === "arena" && <mesh position={[0, 0.023, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[ringRadius - 0.2, ringRadius + 0.02, 80]} />
          <meshStandardMaterial color={pit ? "#d8aa78" : "#8a4d38"} roughness={0.92} />
        </mesh>}
        {kind === "outlaw" && <>
          <mesh position={[0, 0.024, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shared("dirt", 2.7, "#725448", 1.1)} receiveShadow>
            <circleGeometry args={[10.4, 56]} />
          </mesh>
          <mesh position={[0, 0.032, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[10.4, 10.72, 56]} /><meshStandardMaterial color="#ab6654" roughness={0.96} />
          </mesh>
        </>}
        {kind === "graveyard" && <mesh position={[0, 0.029, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shared("stone", 2, "#76757d", 0.67)} receiveShadow>
          <planeGeometry args={[3.2, 28]} />
        </mesh>}
      </group>
      {kind === "camp" && <CampProps x={x} z={z} detailed={detailed} />}
      {detailed && <DistrictSign district={district} />}
    </>
  );
});
function Landmark({ district, reducedMotion }: { district: District; reducedMotion: boolean }) {
  return <Lod x={district.x} z={district.z} near={65} r={district.kind === "outlaw" ? 50 : 24} camera proxy={<LandmarkModel district={district} detailed={false} reducedMotion={reducedMotion} />}>
    <LandmarkModel district={district} reducedMotion={reducedMotion} />
  </Lod>;
}
const projects = [
  { id: "arena", lamps: [[-10, -10], [10, -10]] },
  { id: "market", lamps: [[-8, -8], [8, 8]] },
  { id: "farm", lamps: [[-9, 8], [9, -8]] },
];

export function HubDistricts({ reducedMotion = false, settlementStage = 0 }: { reducedMotion?: boolean; settlementStage?: number }) {
  return <>{DISTRICTS.map((district) => {
    const project = projects.findIndex(({ id }) => id === district.id);
    return <group key={district.id}>
      <Landmark district={district} reducedMotion={reducedMotion} />
      {(district.kind === "arena" || district.kind === "outlaw") && [-1, 1].map((side) => <Lod key={side} x={district.x + side * 11} z={district.z + 9} near={50} r={2} camera proxy={null}>
        <Lantern x={district.x + side * 11} z={district.z + 9} illuminates />
      </Lod>)}
      {project >= 0 && project < settlementStage && projects[project].lamps.map(([dx, dz]) => <Lod key={dx} x={district.x + dx} z={district.z + dz} near={55} r={2} camera proxy={null}>
        <Lantern x={district.x + dx} z={district.z + dz} illuminates />
      </Lod>)}
    </group>;
  })}</>;
}
