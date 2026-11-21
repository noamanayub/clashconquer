import { memo, useMemo } from "react";
import type { BufferGeometry, MeshStandardMaterial } from "three";
import { HUB_ROADS } from "@clash/shared";
import { bridgeParts } from "./bridge-layout";
import { timberPartsGeometry } from "./camp-geometry";
import { Lod } from "./lod";
import { worldMaterial } from "./materials";

let bridgeMats: [MeshStandardMaterial, MeshStandardMaterial] | null = null;
function getBridgeMats(): [MeshStandardMaterial, MeshStandardMaterial] {
  if (!bridgeMats) {
    const wood = worldMaterial("oak", 1, "#ffffff", 0.12), stone = worldMaterial("stone", 1.2, "#ffffff", 0.18);
    wood.vertexColors = stone.vertexColors = true;
    bridgeMats = [wood, stone];
  }
  return bridgeMats;
}
const bridgeGeoCache = new Map<string, [BufferGeometry, BufferGeometry]>();
function getBridgeGeo(x: number, detailed: boolean): [BufferGeometry, BufferGeometry] {
  const k = `${x}:${detailed}`;
  let cached = bridgeGeoCache.get(k);
  if (!cached) {
    const parts = bridgeParts(x, detailed);
    cached = [timberPartsGeometry(parts.wood, detailed), timberPartsGeometry(parts.stone, detailed)];
    bridgeGeoCache.set(k, cached);
  }
  return cached;
}

const Bridge = memo(function Bridge({ x, detailed = true }: { x: number; detailed?: boolean }) {
  const geometry = useMemo(() => getBridgeGeo(x, detailed), [x, detailed]);
  const materials = useMemo(() => getBridgeMats(), []);
  return <group position={[x, 0, -29]} dispose={null}>
    {geometry.map((g, i) => <mesh key={i} geometry={g} material={materials[i]} castShadow={detailed} receiveShadow userData={{ cameraObstacle: true }} />)}
  </group>;
});
export function Bridges() {
  return <>{HUB_ROADS.map((x) => <Lod key={x} x={x} z={-29} near={55} r={7} camera proxy={<Bridge x={x} detailed={false} />}><Bridge x={x} /></Lod>)}</>;
}
