import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group, Mesh } from "three";
import { DRINK_TIME_MS, HAIR_COLORS, isArtisanGear, isPotion, isShield, type Appearance, type ItemId, type PublicEquippedItems } from "@clash/shared";
import { avatarMaterials } from "./Avatar";
import { createGearModel } from "./GearModel";
import { firstPersonSleeve, type BodyMat } from "./avatar-body";
import { outfitArm } from "./outfit-cuts";
import { playerDress } from "./player-look";
import { gearMats, isSword } from "./avatar-gear";
import { SWORD_GRIP } from "./avatar-parts";
import { CORK_GRIP, CORK_HEAD, wristRotations } from "./first-person-using";
import { FirstPersonShield, FirstPersonSword } from "./FirstPersonGear";
import { ATTACK_TIME, BOXING_STANCE_TIMEOUT_MS, combat } from "./doors";
import { BAR_GRIP, BOTTLE, BOTTLE_GRIP, FIST, PINCH, RELAXED, firstPersonHands, handSkin } from "./hand-model";
import { bottle } from "./held-gear";
import { UsedItem } from "./used-item";
import { BACK, SWAP, usingKind, usingPose } from "./using";

export function FirstPersonArm({ armRef, side, appearance, equipment, item, reducedMotion }: {
  armRef: RefObject<Group | null>;
  side: -1 | 1;
  appearance: Appearance;
  equipment?: PublicEquippedItems;
  item: ItemId | null;
  reducedMotion: boolean;
}) {
  const fingers = useRef<Mesh>(null), carried = useRef<Group>(null), cork = useRef<Mesh>(null);
  const index = side < 0 ? 0 : 1;
  // avatars face +z, so their +x arm is the left one; seen from behind the eyes the right hand is on +x
  const worn = side < 0 ? 1 : -1, hand = firstPersonHands()[1 - index], sleeve = firstPersonSleeve(worn);
  const dress = playerDress(appearance, equipment), materials = avatarMaterials(appearance, dress), wear = dress.outfit && "cut" in dress.outfit ? dress.outfit : null;
  const clothes = useMemo(() => wear && Object.entries(outfitArm(wear.cut, worn)), [wear, worn]);
  const tool = useMemo(() => isArtisanGear(item) ? createGearModel(item) : null, [item]);
  // the left hand uses things; the right one only ever takes the cork
  const used = useMemo(() => side < 0 ? new UsedItem(BOTTLE.at, SWORD_GRIP.at, SWORD_GRIP.rotation) : null, [side]);
  useEffect(() => () => used?.dispose(), [used]);
  useFrame((_, delta) => {
    const morph = fingers.current?.morphTargetInfluences;
    if (!morph || !armRef.current?.parent?.visible) return;
    const now = performance.now(), elapsed = (now - combat.attack) / 1000;
    const boxing = combat.boxingStance && now - combat.lastPunchAt < BOXING_STANCE_TIMEOUT_MS;
    const u = (now - combat.drink) / DRINK_TIME_MS, kind = u >= SWAP && u < BACK && combat.using ? usingKind(combat.using) : null, busy = side < 0 ? !!kind : kind === "drink";
    if (carried.current) carried.current.visible = !busy;
    used?.show(busy ? combat.using : isPotion(item) ? item : null, busy ? u : 0);
    const uncorking = !used && busy ? usingPose("drink", u) : null, pulled = !!uncorking && uncorking.cork > 0 && uncorking.stowRight < 1;
    if (cork.current) cork.current.visible = pulled;
    // the artisan tools' poles are nearly as thick as a flask
    const pose = uncorking ? (uncorking.reach > 0.75 || pulled ? PINCH : RELAXED) : busy ? (kind === "sup" ? BAR_GRIP : BOTTLE_GRIP) : tool || isPotion(item) ? BOTTLE_GRIP : item ? BAR_GRIP : boxing || combat.defend || (elapsed >= 0 && elapsed < ATTACK_TIME) ? FIST : RELAXED;
    const step = reducedMotion ? 1 : 1 - Math.exp(-delta * 20);
    for (let i = 0; i < morph.length; i++) morph[i] += ((pose === i + 1 ? 1 : 0) - morph[i]) * step;
  });
  return (
    <group ref={armRef} dispose={null}>
      <group quaternion={wristRotations[index]}>
        <mesh ref={fingers} args={[hand, handSkin(materials.skin, appearance.body === "man" ? HAIR_COLORS[appearance.hair] : undefined)]} />
        {clothes ? clothes.map(([slot, geometry]) => <mesh key={slot} geometry={geometry} material={materials[slot as BodyMat]} />) : <>
          <mesh geometry={sleeve.sleeve} material={materials.shirt} />
          <mesh geometry={sleeve.leather} material={materials.jerkin} />
          <mesh geometry={sleeve.bands} material={materials.strap} />
          <mesh geometry={sleeve.fittings} material={materials.metal} />
        </>}
        <group ref={carried}>
          {isSword(item) && <FirstPersonSword item={item} side={worn} />}
          {item && isShield(item) && <FirstPersonShield item={item} side={worn} />}
          {tool && <group position={[worn * BOTTLE.at[0], BOTTLE.at[1], BOTTLE.at[2]]} quaternion={SWORD_GRIP.rotation} scale={0.72}>
            <primitive object={tool} />
          </group>}
        </group>
        {used ? <primitive object={used.root} /> : <group position={CORK_GRIP.at} quaternion={CORK_GRIP.rotation}>
          <mesh ref={cork} geometry={bottle().cork} material={gearMats().cork} position-y={-CORK_HEAD} visible={false} />
        </group>}
      </group>
    </group>
  );
}
