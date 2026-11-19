import { ITEM_DEFINITIONS, type ItemId } from "./inventory.ts";
export type Element = "fire" | "lightning" | "poison";
export const ELEMENT_COLORS: Record<Element, string> = { fire: "#ff752f", lightning: "#82cfff", poison: "#8fb64a" };
export const isShield = (id: ItemId | null | undefined) => !!id && ITEM_DEFINITIONS[id].equipmentSlot === "offhand" && ITEM_DEFINITIONS[id].category === "armor";
export const isPotion = (id: ItemId | null | undefined) => !!id && ITEM_DEFINITIONS[id].category === "consumable";
export function elementalDurationMs(level = 1) { return (1 + Math.max(0, Math.floor(level) - 10)) * 1000; }
export function itemEffect(id: ItemId, level = 1) {
  const def = ITEM_DEFINITIONS[id];
  if (!def.element) return null;
  return { element: def.element, damage: def.element === "poison" ? 3 : def.element === "fire" ? 4 : 5,
    duration: isPotion(id) ? id === "poison_potion" ? 5000 : id === "fire_potion" ? 3000 : 2000 : elementalDurationMs(level) };
}
export interface ElementalEffectState { targetId: string; element: Element; expiresAt: number }
export const LEGENDARY_CHESTS = [
  { id: "legendary-castle-vault", zone: "village" as const, x: -19, y: 1.1, z: -69, label: "Sealed Royal Reliquary" },
  { id: "jail-node-legendary-barracks", zone: "jail" as const, x: -62, y: 1.1, z: -4, label: "Forgotten Watch Reliquary" },
];
export const LEGENDARY_LOOT = [
  { definitionId: "fire_stone" as const, quantity: 6 },
  { definitionId: "lightning_stone" as const, quantity: 6 },
  { definitionId: "venom_stone" as const, quantity: 6 },
];
