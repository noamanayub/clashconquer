import { CLOTHES, DEFAULT_APPEARANCE, isClothes, type Appearance, type PublicEquippedItems } from "@clash/shared";
import type { CutName } from "./outfit-cuts";
import type { RoleGear } from "./npc-gear";
import { personBody } from "./body-shape";
import { playerLook } from "./face-looks";
import { outfitOf } from "./outfits";

/** townspeople are drawn from their three colours alone; players choose the rest as well */
export type AvatarLook = Pick<Appearance, "cape" | "hair" | "skin"> & Partial<Appearance>;

/** the build under a player's clothes, and how tall */
export const playerBody = (a: AvatarLook) => personBody({ id: "hero", female: a.body === "woman", type: a.build ?? "athletic", bust: a.bust ?? "medium" });

const DRESSED = new Map<string, RoleGear>();
/**
 * What a player looks like in what they wear. Clothes from a shop win; armor shows over the leather it was made
 * for; whoever wears neither goes in the village clothes chosen with the face. No equipment at all is a portrait.
 */
export function playerDress(a: AvatarLook, equipment?: PublicEquippedItems): RoleGear {
  const bought = isClothes(equipment?.outfit) ? CLOTHES[equipment.outfit] : null, armored = !!(equipment?.chest ?? equipment?.pants),
    cut: string = bought ? bought.cut : armored ? "warrior" : a.clothes ?? DEFAULT_APPEARANCE.clothes, look = bought?.look ?? 0,
    key = `${a.body}|${a.build}|${a.bust}|${a.face}|${a.skin}|${a.hair}|${cut}|${look}`;
  let gear = DRESSED.get(key);
  if (!gear) {
    gear = { player: true, face: playerLook(a), body: playerBody(a) };
    if (cut !== "warrior") Object.assign(gear, { outfit: outfitOf(cut as CutName, look), showCape: false, showTabard: false });
    DRESSED.set(key, gear);
  }
  return gear;
}
