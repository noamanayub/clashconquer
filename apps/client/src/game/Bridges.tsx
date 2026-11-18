import { useEffect, useMemo } from "react";
import { HUB_ROADS } from "@clash/shared";
import { bridgeParts } from "./bridge-layout";
import { timberPartsGeometry } from "./camp-geometry";
import { Lod } from "./lod";
import { worldMaterial } from "./materials";

function Bridge({ x, detailed = true }: { x: number; detailed?: boolean }) {
  const geometry = useMemo(() => {
    const parts = bridgeParts(x, detailed);
    return [timberPartsGeometry(parts.wood, detailed), timberPartsGeometry(parts.stone, detailed)];
  }, [x, detailed]);
  const materials = useMemo(() => {
    const wood = worldMaterial("oak", 1, "#ffffff", 0.12), stone = worldMaterial("stone", 1.2, "#ffffff", 0.18);
    wood.vertexColors = stone.vertexColors = true;
    return [wood, stone];
  }, []);
  useEffect(() => () => geometry.forEach((g) => g.dispose()), [geometry]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  return <group position={[x, 0, -29]}>
    {geometry.map((g, i) => <mesh key={i} geometry={g} material={materials[i]} castShadow={detailed} receiveShadow userData={{ cameraObstacle: true }} />)}
  </group>;
}
export function Bridges() {
  return <>{HUB_ROADS.map((x) => <Lod key={x} x={x} z={-29} near={55} r={7} camera proxy={<Bridge x={x} detailed={false} />}><Bridge x={x} /></Lod>)}</>;
}
