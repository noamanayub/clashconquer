import { useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Matrix4, Quaternion, Vector3, type Group, type Mesh } from "three";
import { DRINK_TIME_MS, isArtisanGear, isPotion, isShield, type Appearance, type ItemId } from "@clash/shared";
import { avatarMaterials } from "./Avatar";
import { createGearModel } from "./GearModel";
import { firstPersonSleeve } from "./avatar-body";
import { isSword } from "./avatar-gear";
import { FirstPersonShield, FirstPersonSword } from "./FirstPersonGear";
import { ATTACK_TIME, BOXING_STANCE_TIMEOUT_MS, combat } from "./doors";
import { BAR_GRIP, BOTTLE_GRIP, FIST, RELAXED, firstPersonHands, handSkin } from "./hand-model";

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
  // avatars face +z, so their +x arm is the left one; seen from behind the eyes the right hand is on +x
  const worn = side < 0 ? 1 : -1, hand = firstPersonHands()[1 - index], sleeve = firstPersonSleeve(worn);
  const materials = avatarMaterials(appearance);
  const tool = useMemo(() => isArtisanGear(item) ? createGearModel(item) : null, [item]);
  useFrame((_, delta) => {
    const morph = fingers.current?.morphTargetInfluences;
    if (!morph || !armRef.current?.parent?.visible) return;
    const now = performance.now(), elapsed = (now - combat.attack) / 1000;
    const boxing = combat.boxingStance && now - combat.lastPunchAt < BOXING_STANCE_TIMEOUT_MS;
    const drinking = side < 0 && now - combat.drink < DRINK_TIME_MS;
    const pose = drinking || isPotion(item) ? BOTTLE_GRIP : item ? BAR_GRIP : boxing || combat.defend || (elapsed >= 0 && elapsed < ATTACK_TIME) ? FIST : RELAXED;
    const step = reducedMotion ? 1 : 1 - Math.exp(-delta * 20);
    for (let i = 0; i < morph.length; i++) morph[i] += ((pose === i + 1 ? 1 : 0) - morph[i]) * step;
  });
  return (
    <group ref={armRef} dispose={null}>
      <group quaternion={wristRotations[index]}>
        <mesh ref={fingers} args={[hand, handSkin(materials.skin)]} />
        <mesh geometry={sleeve.sleeve} material={materials.shirt} />
        <mesh geometry={sleeve.leather} material={materials.jerkin} />
        <mesh geometry={sleeve.bands} material={materials.strap} />
        <mesh geometry={sleeve.fittings} material={materials.metal} />
        {isSword(item) && <FirstPersonSword item={item} side={worn} />}
        {item && isShield(item) && <FirstPersonShield item={item} side={worn} />}
        {children}
      </group>
      {tool && <group position={[0, 0.02, -0.064]} rotation={[-0.55, 0, -0.2]} scale={0.65}>
        <primitive object={tool} />
      </group>}
    </group>
  );
}
