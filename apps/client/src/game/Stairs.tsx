import { useMemo } from "react";
import { BoxGeometry, Quaternion, Vector3 } from "three";
import { stairRails, type Box, type BuildingDef } from "@clash/shared";
import { shared } from "./materials";

const UNIT_BOX = new BoxGeometry(1, 1, 1);

export function StairStep({ box, stone }: { box: Box; stone: boolean }) {
  const riserMat = shared(stone ? "stone" : "wood", stone ? 1.3 : 0.65, stone ? "#a7a195" : "#8f6747", 0.45);
  const treadMat = shared(stone ? "stone" : "wood", stone ? 1.3 : 0.65, stone ? "#c3beb1" : "#bd9670", 0.35);
  return <group position={[box.x, box.y, box.z]} dispose={null}>
    <mesh geometry={UNIT_BOX} position={[0, -0.0325, 0]} scale={[box.w, box.h - 0.065, box.d]} material={riserMat} castShadow receiveShadow />
    <mesh geometry={UNIT_BOX} position={[0, box.h / 2 - 0.0325, 0]} scale={[box.w + 0.035, 0.065, box.d + 0.035]} material={treadMat} castShadow receiveShadow />
  </group>;
}
export function StairRailings({ def }: { def: BuildingDef }) {
  const rails = useMemo(() => stairRails(def).map((rail) => {
    const a = new Vector3(...rail.from), b = new Vector3(...rail.to), direction = b.clone().sub(a);
    return { center: a.add(b).multiplyScalar(0.5), length: direction.length(), width: rail.width,
      rotation: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize()) };
  }), [def]);
  const railMat = shared("wood", 0.6, "#735137", 0.35);
  return <group userData={{ lodInterior: true, cameraObstacle: true }} dispose={null}>
    {rails.map((rail, i) => <mesh key={i} position={rail.center} quaternion={rail.rotation} scale={[rail.width, rail.length, rail.width]} geometry={UNIT_BOX} material={railMat} castShadow receiveShadow />)}
  </group>;
}
