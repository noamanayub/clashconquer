import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Matrix4, MeshStandardMaterial, Quaternion, Vector3, type Group, type Mesh } from "three";
import { isArtisanGear, isShield, type Appearance, type ItemId } from "@clash/shared";
import { avatarMaterials } from "./Avatar";
import { createGearModel } from "./GearModel";
import { firstPersonSleeve } from "./avatar-body";
import { gearMats, isSword, shieldInterior, shieldLooks, swordMaterials, type SwordId } from "./avatar-gear";
import { hands, sword, SWORD_GRIP } from "./avatar-parts";
import { ATTACK_TIME, BOXING_STANCE_TIMEOUT_MS, combat } from "./doors";
import { getNormal, getTexture } from "./materials";

function wristRotation(side: number) {
  const forearm = new Vector3(side * 0.15, -0.37, 1).normalize();
  const thumb = new Vector3(-side * 0.20, 1, 0.3);
  thumb.addScaledVector(forearm, -thumb.dot(forearm)).normalize();
  const palm = new Vector3().crossVectors(forearm, thumb).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(palm, forearm, thumb));
}

const wristRotations = [wristRotation(-1), wristRotation(1)] as const;

export function FirstPersonArm({ armRef, side, appearance, item, reducedMotion, children }: {
  armRef: RefObject<Group | null>;
  side: -1 | 1;
  appearance: Appearance;
  item: ItemId | null;
  reducedMotion: boolean;
  children?: ReactNode;
}) {
  const fingers = useRef<Mesh>(null);
  const index = side < 0 ? 0 : 1;
  const hand = hands(true)[index], sleeve = firstPersonSleeve(side);
  const materials = avatarMaterials(appearance);
  const tool = useMemo(() => isArtisanGear(item) ? createGearModel(item) : null, [item]);
  const holdingItem = !!item;
  useFrame((_, delta) => {
    const morph = fingers.current?.morphTargetInfluences;
    if (!morph || !armRef.current?.parent?.visible) return;
    const now = performance.now(), elapsed = (now - combat.attack) / 1000;
    const boxing = combat.boxingStance && now - combat.lastPunchAt < BOXING_STANCE_TIMEOUT_MS;
    const target = holdingItem ? 0.95 : boxing || combat.defend || (elapsed >= 0 && elapsed < ATTACK_TIME) ? 1 : 0.22;
    morph[0] += (target - morph[0]) * (reducedMotion ? 1 : 1 - Math.exp(-delta * 20));
  });
  return (
    <group ref={armRef} dispose={null}>
      <group quaternion={wristRotations[index]}>
        <mesh ref={fingers} args={[hand, materials.skin]} />
        <mesh geometry={sleeve.sleeve} material={materials.shirt} />
        <mesh geometry={sleeve.leather} material={materials.jerkin} />
        <mesh geometry={sleeve.bands} material={materials.strap} />
        <mesh geometry={sleeve.fittings} material={materials.metal} />
        {isSword(item) && <FirstPersonSword item={item} side={side} />}
      </group>
      {tool && <group position={[0, 0.02, -0.064]} rotation={[-0.55, 0, -0.2]} scale={0.65}>
        <primitive object={tool} />
      </group>}
      {item && isShield(item) && <FirstPersonShield item={item} />}
      {children}
    </group>
  );
}

function FirstPersonSword({ item, side }: { item: SwordId; side: -1 | 1 }) {
  const parts = sword();
  const materials = useMemo(() => swordMaterials(item).map((source) => {
    const material = source.clone();
    material.metalness *= 0.61;
    material.normalScale.multiplyScalar(0.68);
    material.emissiveIntensity *= 0.55;
    return material;
  }), [item]);
  useEffect(() => () => materials.forEach((material) => material.dispose()), [materials]);
  const [x, y, z] = SWORD_GRIP.at;
  return <group position={[side * x, y, z]} quaternion={SWORD_GRIP.rotation}>
    <mesh geometry={parts.blade} material={materials[0]} />
    <mesh geometry={parts.hilt} material={materials[1]} />
    <mesh geometry={parts.grip} material={materials[2]} />
  </group>;
}

let shieldWood: MeshStandardMaterial | undefined;
function FirstPersonShield({ item }: { item: ItemId }) {
  const round = item === "wooden_shield", interior = shieldInterior(round), mats = gearMats();
  const parts = useMemo(() => shieldLooks()[item], [item]);
  const wood = shieldWood ??= new MeshStandardMaterial({
    color: "#b29772", map: getTexture("oak"), normalMap: getNormal("oak"), roughness: 0.83, vertexColors: true,
  });
  return <group position={[-0.043, -0.035, -0.132]} rotation={[-0.1, Math.PI + 0.26, 0.12]} scale={0.93}>
    {parts?.map(([geometry, material]) => <mesh key={geometry.uuid} geometry={geometry} material={material} />)}
    <mesh geometry={interior.lining} material={wood} />
    <mesh geometry={interior.braces} material={wood} />
    <mesh geometry={interior.straps} material={mats.leather} />
    <mesh geometry={interior.rivets} material={mats.darkSteel} />
  </group>;
}
