import { useEffect, useMemo } from "react";
import { BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DISTRICTS, PORTAL, landmarkBoxes, type District } from "@clash/shared";
import { FountainWater } from "./Water";
import { DistrictSign } from "./DistrictSign";
import { CampProps } from "./CampProps";
import { Lod } from "./lod";
import { shared, worldMaterial } from "./materials";

function LandmarkModel({ district, detailed = true, reducedMotion = false }: { district: District; detailed?: boolean; reducedMotion?: boolean }) {
  const { x, z, kind, color } = district;
  const materials = useMemo(() => {
    const stone = worldMaterial("stone", 2.5, "#ffffff", 0.5);
    const wood = worldMaterial("wood", 1.1, "#ffffff", 0.4);
    stone.vertexColors = wood.vertexColors = true;
    return [stone, wood];
  }, []);
  const geometry = useMemo(() => {
    const buckets: BufferGeometry[][] = [[], []];
    (kind === "camp" ? [] : landmarkBoxes(kind)).forEach((b) => {
      const rounded = detailed ? new RoundedBoxGeometry(b.w, b.h, b.d, 2, Math.min(0.065, b.w / 8, b.h / 8, b.d / 8)) : new BoxGeometry(b.w, b.h, b.d);
      const geo = rounded.index ? rounded.toNonIndexed() : rounded;
      geo.translate(b.x, b.y, b.z);
      const c = new Color(b.color), colors = new Float32Array(geo.getAttribute("position").count * 3);
      for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
      geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
      const wood = kind === "dock" || kind === "camp" || b.color === "#70523a";
      buckets[wood ? 1 : 0].push(geo);
    });
    return buckets.map((parts) => {
      const merged = parts.length ? mergeGeometries(parts) : null;
      parts.forEach((g) => g.dispose());
      return merged;
    });
  }, [kind, detailed]);
  useEffect(() => () => geometry.forEach((g) => g?.dispose()), [geometry]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  return (
    <>
      <group position={[x, 0, z]}>
        {geometry.map((g, i) => g && <mesh key={i} geometry={g} material={materials[i]} castShadow={detailed} receiveShadow userData={{ cameraObstacle: true }} />)}
        <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shared(kind === "camp" ? "pavers" : "stone", kind === "camp" ? 3.6 : 2, kind === "arena" ? "#b6a17b" : kind === "camp" ? "#e0dcd1" : "#b3ad96", kind === "camp" ? 0.07 : 0.3)} receiveShadow>
          <circleGeometry args={[kind === "arena" ? 23 : 12, 48]} />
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
          <mesh position={[0, 21, 0]}><coneGeometry args={[7, 7, 32]} /><meshStandardMaterial color="#59527a" roughness={0.75} /></mesh>
          <mesh position={[0, 25.8, 0]}><octahedronGeometry args={[1.3]} /><meshStandardMaterial color="#c3b1ee" emissive="#9f86d2" emissiveIntensity={1.2} /></mesh>
          {[4, 11, 15].flatMap((y) => [-1, 1].map((side) => <mesh key={`${y}-${side}`} position={[side * 2, y, 4.02]}><planeGeometry args={[0.8, 1.8]} /><meshStandardMaterial color="#b9d2db" emissive="#82a9cc" emissiveIntensity={0.55} /></mesh>))}
        </>}
        {kind === "mine" && [-1, 1].map((side) => <mesh key={side} position={[side * 1.4, 0.05, 6]} material={shared("stone", 1, "#696b6a")}><boxGeometry args={[0.12, 0.1, 14]} /></mesh>)}
        {kind === "arena" && [-1, 1].map((side) => <group key={side} position={[side * 22, 0, 0]}>
          <mesh position={[0, 5, 0]}><cylinderGeometry args={[0.12, 0.16, 10, 8]} /><meshStandardMaterial color="#776147" /></mesh>
          <mesh position={[1.2, 8, 0]}><boxGeometry args={[2.4, 3, 0.08]} /><meshStandardMaterial color="#9d4239" side={DoubleSide} /></mesh>
        </group>)}
      </group>
      {kind === "camp" && <CampProps x={x} z={z} detailed={detailed} />}
      {detailed && <DistrictSign district={district} />}
    </>
  );
}
function Landmark({ district, reducedMotion }: { district: District; reducedMotion: boolean }) {
  return <Lod x={district.x} z={district.z} near={65} r={24} camera proxy={<LandmarkModel district={district} detailed={false} reducedMotion={reducedMotion} />}>
    <LandmarkModel district={district} reducedMotion={reducedMotion} />
  </Lod>;
}
export function HubDistricts({ reducedMotion = false }: { reducedMotion?: boolean }) {
  return <>{DISTRICTS.map((district) => <Landmark key={district.id} district={district} reducedMotion={reducedMotion} />)}</>;
}
