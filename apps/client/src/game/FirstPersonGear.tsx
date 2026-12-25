// What the first-person hands hold. The arm itself is in FirstPersonArm.
import { useEffect, useMemo, type ReactNode } from "react";
import { BackSide, type Material } from "three";
import { ELEMENT_COLORS, ITEM_DEFINITIONS, isPotion, type ItemId } from "@clash/shared";
import { gearMats, shieldLooks, swordMaterials, tonicMaterial, type SwordId } from "./avatar-gear";
import { sword, SWORD_GRIP } from "./avatar-parts";
import { BOTTLE_LEVEL, bottle, hang, shieldBack } from "./held-gear";

/** the space of what the closed hand holds: +y leaves the fist past the thumb, +x past the knuckles */
function Gripped({ side, at = SWORD_GRIP.at, children }: { side: -1 | 1; at?: readonly [number, number, number]; children: ReactNode }) {
  return <group position={[side * at[0], at[1], at[2]]} quaternion={SWORD_GRIP.rotation}>{children}</group>;
}

export function FirstPersonSword({ item, side }: { item: SwordId; side: -1 | 1 }) {
  const parts = sword(), [blade, hilt, grip] = swordMaterials(item);
  return <Gripped side={side}>
    <mesh geometry={parts.blade} material={blade} />
    <mesh geometry={parts.hilt} material={hilt} />
    <mesh geometry={parts.grip} material={grip} />
  </Gripped>;
}

export function FirstPersonShield({ item, side }: { item: ItemId; side: -1 | 1 }) {
  const round = item === "wooden_shield", back = shieldBack(round), looks = useMemo(() => shieldLooks()[item], [item]), mats = gearMats();
  const inlay = item === "fire_shield" ? mats.fireBlade : item === "lightning_shield" ? mats.lightningBlade : null;
  return <Gripped side={side}>
    <group rotation-y={Math.PI / 2 + side * 0.32}>
      <group position={hang(round, side)}>
        {looks?.map(([geometry, material]) => <mesh key={geometry.uuid} geometry={geometry} material={material} />)}
        <mesh geometry={back.boards} material={mats.planks} />
        <mesh geometry={back.nails} material={mats.iron} />
        {inlay && <mesh geometry={back.inlay} material={inlay} />}
      </group>
      <mesh geometry={back.battens} material={mats.timber} />
      <mesh geometry={back.iron} material={mats.iron} />
      <mesh geometry={back.grip} material={mats.wrap} />
    </group>
  </Gripped>;
}

const FLASK_AT = [-0.04, -0.062, 0.004] as const;
let backGlass: Material | undefined;
/** a corked bottle, always in the hand on the left of the screen */
export function FirstPersonPotion({ item }: { item: ItemId | null }) {
  const element = item && isPotion(item) ? ITEM_DEFINITIONS[item].element : undefined, { glass, potion, stopper } = bottle(), mats = gearMats();
  const tonic = useMemo(() => tonicMaterial(BOTTLE_LEVEL, element && ELEMENT_COLORS[element]), [element]);
  useEffect(() => () => tonic.dispose(), [tonic]);
  // the far wall, seen through the near one, is what makes the glass look thick
  if (!backGlass) {
    backGlass = mats.glass.clone();
    backGlass.side = BackSide;
    backGlass.opacity = 0.6;
  }
  return <Gripped side={1} at={FLASK_AT}>
    <mesh geometry={potion} material={tonic} />
    <mesh geometry={stopper} material={mats.cork} />
    <mesh geometry={glass} material={backGlass} renderOrder={1} />
    <mesh geometry={glass} material={mats.glass} renderOrder={2} />
  </Gripped>;
}
