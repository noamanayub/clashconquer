import { useEffect, useMemo } from "react";
import { Quaternion, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { stairRails, type Box, type BuildingDef } from "@clash/shared";
import { shared } from "./materials";

export function StairStep({ box, stone }: { box: Box; stone: boolean }) {
  const geometry = useMemo(() => new RoundedBoxGeometry(box.w, box.h - 0.065, box.d, 2, 0.012), [box]);
  const tread = useMemo(() => new RoundedBoxGeometry(box.w + 0.035, 0.065, box.d + 0.035, 3, 0.012), [box]);
  useEffect(() => () => { geometry.dispose(); tread.dispose(); }, [geometry, tread]);
  return <group position={[box.x, box.y, box.z]}>
    <mesh geometry={geometry} position={[0, -0.0325, 0]} material={shared(stone ? "stone" : "wood", stone ? 1.3 : 0.65, stone ? "#a7a195" : "#8f6747", 0.45)} castShadow receiveShadow />
    <mesh geometry={tread} position={[0, box.h / 2 - 0.0325, 0]} material={shared(stone ? "stone" : "wood", stone ? 1.3 : 0.65, stone ? "#c3beb1" : "#bd9670", 0.35)} castShadow receiveShadow />
  </group>;
}
export function StairRailings({ def }: { def: BuildingDef }) {
  const rails = useMemo(() => stairRails(def).map((rail) => {
    const a = new Vector3(...rail.from), b = new Vector3(...rail.to), direction = b.clone().sub(a);
    return { center: a.add(b).multiplyScalar(0.5), length: direction.length(), width: rail.width,
      rotation: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize()) };
  }), [def]);
  return <group userData={{ lodInterior: true, cameraObstacle: true }}>
    {rails.map((rail, i) => <mesh key={i} position={rail.center} quaternion={rail.rotation} material={shared("wood", 0.6, "#735137", 0.35)} castShadow receiveShadow>
      <boxGeometry args={[rail.width, rail.length, rail.width]} />
    </mesh>)}
  </group>;
}
