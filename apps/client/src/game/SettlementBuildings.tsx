import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useMemo } from "react";
import { Color, PlaneGeometry } from "three";
import { BUILD_PROJECTS, WORLD_SHOPS, isClothes, projectBoxes, type ConstructionView, type LandmarkBox } from "@clash/shared";
import { clothesForm } from "./clothes-form";
import { DistrictSign } from "./DistrictSign";
import { Lod } from "./lod";
import { shared, timberMaterial } from "./materials";
import { shopGeometry, tradeOf } from "./stall-geometry";
import { clothMaterial } from "./wind";

// the oak photo is dark enough to need a paler tint
const lighten = (color: string) => `#${new Color(color).lerp(new Color("#ffffff"), 0.3).getHexString()}`;
// dyed cloth that has stood in the sun
const faded = (color: string) => `#${new Color(color).lerp(new Color("#6b6250"), 0.4).getHexString()}`;
function Structure({ boxes }: { boxes: LandmarkBox[] }) {
  return <group>{boxes.map((box, index) => {
    const kind = index > 0 ? "oak" : "stone";
    return <mesh key={index} position={[box.x, box.y, box.z]} receiveShadow castShadow userData={{ cameraObstacle: true }}
      material={shared(kind, 0.9, kind === "oak" ? lighten(box.color) : box.color, 0.25)}>
      <boxGeometry args={[box.w, box.h, box.d]} />
    </mesh>;
  })}</group>;
}

const CANOPY = new PlaneGeometry(4.25, 2.8, 24, 10), VALANCE = new PlaneGeometry(4.25, 0.3, 48, 4);
/** a few of the tailor's clothes on forms beside the counter, facing the customer */
function ClothesForms({ shop }: { shop: (typeof WORLD_SHOPS)[number] }) {
  const forms = useMemo(() => {
    const ids = shop.offers.map(({ item }) => item).filter(isClothes), places = [[-2.65, -2.5], [2.65, -2.5], [-3.25, -1.5], [3.25, -1.5]] as const;
    return places.map(([x, z], i) => {
      const form = clothesForm(ids[Math.floor(((i + 0.5) * ids.length) / places.length)]!, true);
      form.position.set(x, 0.02, z);
      form.rotation.y = Math.PI + x * 0.12;
      return form;
    });
  }, [shop]);
  return <>{forms.map((form, i) => <primitive key={i} object={form} />)}</>;
}
/** counter and posts stand on shopBoxes; a cloth hangs over them */
function ShopStand({ shop, near = true }: { shop: (typeof WORLD_SHOPS)[number]; near?: boolean }) {
  if (shop.stall) return null;
  const color = faded(shop.color);
  return <group position={[shop.x, 0, shop.z]} dispose={null}>
    <mesh geometry={shopGeometry(tradeOf(shop.offers[0].item), near)} material={timberMaterial()} castShadow={near} receiveShadow userData={{ cameraObstacle: true }} />
    {near && tradeOf(shop.offers[0].item) === "clothes" && <ClothesForms shop={shop} />}
    <mesh position={[0, 2.82, -1.6]} rotation={[-Math.PI / 2 - 0.139, 0, 0]} geometry={CANOPY} material={clothMaterial("canopy", color, 4.25, 2.8, "#cfc2a6")} castShadow userData={{ cameraObstacle: true }} />
    <mesh position={[0, 2.48, -2.99]} geometry={VALANCE} material={clothMaterial("valance", color, 4.25, 0.3, "#cfc2a6")} />
  </group>;
}

export function SettlementBuildings({ construction }: { construction?: ConstructionView }) {
  return <>
    {WORLD_SHOPS.map((shop) => <Lod key={shop.id} x={shop.x} z={shop.z} near={55} r={3.8} camera proxy={<ShopStand shop={shop} near={false} />}>
      <ShopStand shop={shop} />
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
