import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { BUILD_PROJECTS, WORLD_SHOPS, projectBoxes, shopBoxes, type ConstructionView, type LandmarkBox } from "@clash/shared";
import { DistrictSign } from "./DistrictSign";
import { Lod } from "./lod";
import { shared } from "./materials";

function Structure({ boxes, timber = false }: { boxes: LandmarkBox[]; timber?: boolean }) {
  return <group>{boxes.map((box, index) => {
    const isCanopy = timber && index === boxes.length - 1;
    const matKind = isCanopy ? "canvas" : timber || index > 0 ? "timber" : "stone";
    return <mesh key={index} position={[box.x, box.y, box.z]} receiveShadow castShadow userData={{ cameraObstacle: true }}
      material={shared(matKind, isCanopy ? 1.8 : 1.4, box.color, isCanopy ? 0.35 : 0.25)}>
      <boxGeometry args={[box.w, box.h, box.d]} />
    </mesh>;
  })}</group>;
}

const stalls = WORLD_SHOPS.map((shop) => ({ ...shop, boxes: shopBoxes(shop) }));

export function SettlementBuildings({ construction }: { construction?: ConstructionView }) {
  return <>
    {stalls.map((shop) => <Lod key={shop.id} x={shop.x} z={shop.z} near={55} r={3.8} camera proxy={<Structure boxes={shop.boxes} timber />}>
      <Structure boxes={shop.boxes} timber />
      <DistrictSign district={shop} shop yaw={shop.stall?.[2]} />
    </Lod>)}
    {BUILD_PROJECTS.map((project) => {
      const stage = construction?.[project.id] ?? 0;
      const boxes = projectBoxes(project, stage);
      return <group key={project.id}>
        {boxes.length > 0 && <RigidBody type="fixed" colliders={false}>{boxes.map((box, index) => <CuboidCollider key={index} position={[box.x, box.y, box.z]} args={[box.w / 2, box.h / 2, box.d / 2]} />)}</RigidBody>}
        <Lod x={project.x} z={project.z} near={82} r={7} camera proxy={stage ? <Structure boxes={boxes} /> : null}>
          {stage ? <Structure boxes={boxes} /> : <mesh position={[project.x, 0.012, project.z]} rotation={[-Math.PI / 2, 0, 0]} material={shared("dirt", 2, "#786653", 0.7)}><planeGeometry args={[8, 7]} /></mesh>}
        </Lod>
      </group>;
    })}
  </>;
}
