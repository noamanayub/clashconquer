import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRightLeft,
  Backpack,
  CookingPot,
  Eraser,
  FlaskConical,
  Hammer,
  Heart,
  Lock,
  Shield,
  Sparkles,
  Swords,
  Unlock,
  Wind,
  Wheat,
} from "lucide-react";
import {
  CRAFTING_CELL_COUNT,
  canEquipInSlot,
  JAIL_KEY_STYLES,
  CRAFTING_GRID_SIZE,
  CRAFTING_RECIPES,
  DEFAULT_APPEARANCE,
  ITEM_DEFINITIONS,
  ELEMENT_COLORS,
  buildPatternGrid,
  effectiveItemStats,
  equipmentVitalBonus,
  getRecipeIngredients,
  isArtisanGear,
  matchCraftingGrid,
  upgradeStepForItem,
  type Appearance,
  type ArtisanGearId,
  type EquipmentSlotName,
  type InventorySlotItem,
  type InventorySnapshot,
  type ItemDefinition,
  type ItemId,
  type PlayerVitals,
} from "@clash/shared";
import { Notice } from "../components/ui";
import type { InventoryNotice } from "../network/connection";
import CharacterPreview from "./CharacterPreview";

const artisanIcons: Record<ArtisanGearId, { color: string; shape: string }> = {
  quickstep_knife: { color: "#d1dce5", shape: "M7 30l7-8m-4-4l8 8m-5-5 5-9 12-7-6 13-8 6" },
  reedsteel_glaive: { color: "#c2d3bd", shape: "M6 32l16-19m-4 4 5-10 9-3-3 9-9 6" },
  hearthbreaker_maul: { color: "#bdb3ce", shape: "M8 31l13-14M14 9l7-6 12 12-7 7zM17 12l7-6m-1 13 7-7" },
  galeweave_bow: { color: "#93dcca", shape: "M9 4c20 3 20 25 0 28V4zm0 14h24m-6-5 6 5-6 5" },
  stormglass_scepter: { color: "#9fbaf8", shape: "M8 32l14-17m-5-4 6-8 8 4v7l-8 6zM23 3v17m8-13-14 4" },
  hearthsong_lute: { color: "#e3bd7e", shape: "M22 18c3 4 0 8-7 12-6 4-14-3-10-9 4-6 9-9 13-6L28 4l4 4-11 11zm-7 5 12-13m-15 8 5 5" },
  wayfarer_flute: { color: "#8bcee1", shape: "M5 27l22-22 5 5-22 22zM10 23l4 4m9-17 4 4m-11 7h1m2-4h1m2-4h1" },
  ironbeat_drum: { color: "#d5ab80", shape: "M5 13c0-6 26-6 26 0s-26 6-26 0zm0 0v13c0 6 26 6 26 0V13M6 19l5 8 7-8 7 8 5-8" },
};

function recipeMaterials(ingredients: ReturnType<typeof getRecipeIngredients>, output: ItemId, separator: string) {
  return Object.entries(ingredients).map(([id, quantity]) => {
    const name = ITEM_DEFINITIONS[id as ItemId].name;
    return `${quantity}× ${isArtisanGear(output) ? name : name.split(" ")[0]}`;
  }).join(separator);
}

export function ItemArtwork({ id }: { id: ItemId }) {
  const def = ITEM_DEFINITIONS[id];
  if (isArtisanGear(id)) {
    const icon = artisanIcons[id];
    return <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
      <path d={icon.shape} fill="none" stroke={icon.color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>;
  }
  const element = def.element ?? (id === "fire_stone" ? "fire" : id === "lightning_stone" ? "lightning" : id === "venom_stone" ? "poison" : undefined);
  if (element) {
    const color = ELEMENT_COLORS[element];
    return <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
      {def.category === "weapon" ? <path d="M8 29L12 25L9 22L12 19L15 22L27 4L30 3L31 7L18 25L21 28L18 31L15 28L11 32Z" fill={color} stroke="#f6e6ba" /> : def.category === "armor" ? <path d="M7 8L18 4L29 8L27 22L18 32L9 22Z" fill={color} stroke="#f6e6ba" strokeWidth="2" /> : def.category === "consumable" ? <path d="M14 4H22V13L28 23Q28 31 18 31Q8 31 8 23L14 13Z" fill={color} stroke="#e3f1f0" /> : <path d="M18 3L30 16L24 31H10L5 17Z" fill={color} stroke="#f6e6ba" strokeWidth="2" />}
      <path d="M20 9L14 19H21L16 27" fill="none" stroke="#fff4d0" strokeWidth="2" />
    </svg>;
  }
  switch (id) {
    case "blackglass_bread":
      return <Wheat size={26} color="#e1b775" aria-hidden="true" />;
    case "blackglass_stew":
      return <CookingPot size={26} color="#d98a55" aria-hidden="true" />;
    case "wheat":
      return <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
        <path d="M10 30L17 18M18 31V11M25 30L22 17" stroke="#a9a455" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M17 20c-6-1-8-5-5-8 3 1 5 4 5 8zm1-6c-5-4-3-8 0-11 3 3 5 7 0 11zm4 6c-1-5 0-8 4-10 3 4 1 8-4 10zm-4 2c-4-2-6-5-4-8 3 0 5 4 4 8zm1-4c0-5 1-8 5-9 2 4-1 8-5 9z" fill="#e1bc65" stroke="#a17842" strokeWidth="0.65" />
      </svg>;
    case "corn":
      return <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
        <path d="M10 25c0-7 5-17 12-20 4-2 7 1 6 5-1 8-6 18-13 20-3 1-5-1-5-5z" fill="#e9bd4f" stroke="#aa7f39" />
        <path d="M15 13l11 5m-14 1l10 4m-4-15l10 5m-6-7c-1 7-4 15-8 20" fill="none" stroke="#ae823d" />
        <path d="M10 31c-4-5-5-11-3-16 3 3 6 5 7 10 2-3 6-4 11-6-3 7-7 12-15 12z" fill="#77954d" stroke="#456939" />
      </svg>;
    case "cabbage":
      return <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
        <path d="M18 6c5-1 13 3 13 12s-5 12-13 12S5 26 5 18 12 5 18 6z" fill="#91ad67" stroke="#597a49" strokeWidth="1.5" />
        <path d="M9 13c6-1 10 5 9 14 5-5 3-13 9-16M11 23c3-1 11-2 16 1M15 9c1 2 4 3 7 3" fill="none" stroke="#6d9255" strokeWidth="1.7" strokeLinecap="round" />
      </svg>;
    case "pumpkin":
      return <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
        <path d="M18 13c-2-4 0-8 3-8" fill="none" stroke="#788d55" strokeWidth="3" strokeLinecap="round" />
        <path d="M17 12c4-3 5 0 8 0 5 0 7 3 7 8 0 7-5 10-14 10S4 27 4 20c0-4 3-8 7-8 2 0 3-3 6 0z" fill="#e59450" stroke="#a45b33" strokeWidth="1.4" />
        <path d="M12 13c-5 6-3 13 1 15m11-15c5 6 3 13-1 15m-6-16c-4 6-4 12 1 17 5-5 5-11 0-17" fill="none" stroke="#bb6839" strokeWidth="1.3" />
      </svg>;
    case "wood":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <rect
            x="5"
            y="18"
            width="26"
            height="7"
            rx="3"
            fill="#8b5e3c"
            stroke="#d8b589"
            strokeWidth="1.3"
          />
          <rect
            x="7"
            y="11"
            width="22"
            height="7"
            rx="3"
            fill="#a47148"
            stroke="#e4c69e"
            strokeWidth="1.3"
          />
          <circle cx="9" cy="14.5" r="2" fill="#e6cba5" />
          <circle cx="28" cy="21.5" r="2" fill="#e6cba5" />
        </svg>
      );
    case "stone":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <polygon
            points="7,26 11,13 21,10 29,17 27,27"
            fill="#989d94"
            stroke="#d4d8cf"
            strokeWidth="1.4"
          />
          <polyline
            points="11,13 18,19 29,17"
            fill="none"
            stroke="#cdd2c8"
            strokeWidth="1.2"
          />
        </svg>
      );
    case "iron":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <polygon
            points="7,26 10,12 20,8 29,15 26,27"
            fill="#565c66"
            stroke="#b8c0cc"
            strokeWidth="1.3"
          />
          <polygon points="14,15 19,11 22,17 16,20" fill="#ff8b36" />
          <polygon points="19,21 24,18 25,23 20,25" fill="#ffa85c" />
        </svg>
      );
    case "rare_gem":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <polygon
            points="18,4 28,13 24,29 12,29 8,13"
            fill="#1fd9a8"
            stroke="#a8ffea"
            strokeWidth="1.4"
          />
          <polygon points="18,4 24,13 18,26 12,13" fill="#6bf5d0" opacity="0.7" />
        </svg>
      );
    case "wooden_sword":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <polygon
            points="27,6 30,9 16,23 13,20"
            fill="#b07d4f"
            stroke="#e4c69e"
            strokeWidth="1"
          />
          <rect
            x="10"
            y="19"
            width="9"
            height="2.8"
            transform="rotate(45 14.5 20.3)"
            fill="#8b5e3c"
          />
          <line
            x1="12"
            y1="24"
            x2="7"
            y2="29"
            stroke="#6e472b"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      );
    case "stone_sword":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <polygon
            points="27,6 30,9 16,23 13,20"
            fill="#979d95"
            stroke="#d4d8cf"
            strokeWidth="1"
          />
          <rect
            x="10"
            y="19"
            width="9"
            height="2.8"
            transform="rotate(45 14.5 20.3)"
            fill="#8b5e3c"
          />
          <line
            x1="12"
            y1="24"
            x2="7"
            y2="29"
            stroke="#6e472b"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      );
    case "sword":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <polygon
            points="27,6 30,9 16,23 13,20"
            fill="#e4e9f2"
            stroke="#ffffff"
            strokeWidth="1"
          />
          <rect
            x="10"
            y="19"
            width="9"
            height="2.6"
            transform="rotate(45 14.5 20.3)"
            fill="#d7b778"
          />
          <line
            x1="12"
            y1="24"
            x2="7"
            y2="29"
            stroke="#8b5e3c"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      );
    case "gem_sword":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <polygon
            points="27,6 30,9 16,23 13,20"
            fill="#3be8b0"
            stroke="#b5fff0"
            strokeWidth="1.2"
          />
          <rect
            x="10"
            y="19"
            width="9"
            height="2.8"
            transform="rotate(45 14.5 20.3)"
            fill="#f0c36a"
          />
          <line
            x1="12"
            y1="24"
            x2="7"
            y2="29"
            stroke="#8b5e3c"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      );
    case "wooden_shield":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r="11"
            fill="#9b6a3e"
            stroke="#b8c0cc"
            strokeWidth="2"
          />
          <circle cx="18" cy="18" r="3.5" fill="#c9ccd3" />
        </svg>
      );
    case "iron_shield":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path
            d="M8,7 L28,7 L28,18 C28,25 18,30 18,30 C18,30 8,25 8,18 Z"
            fill="#7a8391"
            stroke="#e4c678"
            strokeWidth="1.6"
          />
          <line x1="18" y1="9" x2="18" y2="27" stroke="#e4c678" strokeWidth="1.8" />
          <line x1="10" y1="15" x2="26" y2="15" stroke="#e4c678" strokeWidth="1.8" />
        </svg>
      );
    case "leather_helmet":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path
            d="M8,22 C8,12 12,8 18,8 C24,8 28,12 28,22 L24,25 L12,25 Z"
            fill="#7c5030"
            stroke="#c99b72"
            strokeWidth="1.4"
          />
        </svg>
      );
    case "iron_helmet":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path
            d="M8,22 C8,11 12,7 18,7 C24,7 28,11 28,22 L24,26 L20,26 L20,19 L16,19 L16,26 L12,26 Z"
            fill="#8b94a2"
            stroke="#e4c678"
            strokeWidth="1.4"
          />
        </svg>
      );
    case "leather_tunic":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path
            d="M10,8 L14,11 L22,11 L26,8 L30,13 L26,17 L26,28 L10,28 L10,17 L6,13 Z"
            fill="#7c5030"
            stroke="#c99b72"
            strokeWidth="1.4"
          />
        </svg>
      );
    case "chest_armor":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path
            d="M10,8 L14,11 L22,11 L26,8 L30,13 L26,17 L26,28 L10,28 L10,17 L6,13 Z"
            fill="#6c7582"
            stroke="#d7b778"
            strokeWidth="1.5"
          />
          <line
            x1="18"
            y1="12"
            x2="18"
            y2="26"
            stroke="#d7b778"
            strokeWidth="1.4"
          />
        </svg>
      );
    case "guard_uniform":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path
            d="M10,8 L14,11 L22,11 L26,8 L30,13 L26,17 L26,28 L10,28 L10,17 L6,13 Z"
            fill="#9e2a2b"
            stroke="#c9ccd3"
            strokeWidth="1.5"
          />
          <circle cx="18" cy="18" r="3" fill="#d7b778" />
        </svg>
      );
    case "key_cell":
    case "key_armory":
    case "key_warden":
    case "key_corridor":
    case "key_exit":
    case "key_chest_footlocker":
    case "key_chest_armory":
    case "key_chest_coffer":
    case "key_chest_infirmary":
    case "treasure_key": {
      const { color, mark } = JAIL_KEY_STYLES[id];
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <circle cx="12" cy="18" r="5" fill="none" stroke={color} strokeWidth="2.5" />
          <line x1="17" y1="18" x2="30" y2="18" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="25" y1="18" x2="25" y2="23" stroke={color} strokeWidth="2.2" />
          <line x1="29" y1="18" x2="29" y2="23" stroke={color} strokeWidth="2.2" />
          <circle cx="12" cy="18" r="4.1" fill="#1c2822" /><text x="12" y="20.5" fontSize="7" textAnchor="middle" fill={color} fontWeight="bold">{mark}</text>
        </svg>
      );
    }
    case "leather_pants":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path
            d="M10,8 L26,8 L27,28 L20,28 L18,17 L16,28 L9,28 Z"
            fill="#7a4e2f"
            stroke="#c99b72"
            strokeWidth="1.4"
          />
        </svg>
      );
    case "iron_pants":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path
            d="M10,8 L26,8 L27,28 L20,28 L18,17 L16,28 L9,28 Z"
            fill="#7b8492"
            stroke="#e4c678"
            strokeWidth="1.4"
          />
        </svg>
      );
    case "leather_satchel":
    case "explorer_pack":
    case "royal_pack":
    case "infinite_bag": {
      const fill =
        id === "royal_pack"
          ? "#3b6b8f"
          : id === "explorer_pack"
            ? "#5f7058"
            : "#8b5e3c";
      const stroke = id === "royal_pack" ? "#3be8b0" : "#e4c678";
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <rect
            x="9"
            y="10"
            width="18"
            height="19"
            rx="4"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
          />
          <path
            d="M13,10 C13,6 23,6 23,10"
            fill="none"
            stroke={stroke}
            strokeWidth="1.6"
          />
          <rect x="15" y="17" width="6" height="4" rx="1" fill={stroke} />
        </svg>
      );
    }
    case "strong_healing_potion":
    case "healing_potion":
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <rect x="15" y="6" width="6" height="4" rx="1" fill="#d2b382" />
          <path
            d="M15,10 L21,10 L21,13 L26,20 C27,24 24,29 18,29 C12,29 9,24 10,20 L15,13 Z"
            fill="#e53935"
            stroke="#ff9e9b"
            strokeWidth="1.4"
          />
          <circle cx="15" cy="21" r="2" fill="#ffcdd2" opacity="0.7" />
        </svg>
      );
  }
}

export interface InventoryActions {
  onMove: (fromSlot: number, toSlot: number, quantity: number) => void;
  onEquip: (slot: EquipmentSlotName, itemInstanceId: string | null) => void;
  onConsume: (stackId: string) => void;
  onCraft: (cells: readonly (ItemId | null)[]) => void;
  onCombine?: (targetStackId: string, sourceStackId: string) => void;
  onDrop?: (stackId: string, quantity: number) => void;
}

const EQUIP_SLOT_META: Record<
  EquipmentSlotName,
  { label: string; short: string }
> = {
  helmet: { label: "Helmet", short: "HEAD" },
  chest: { label: "Chest / Cloth", short: "CHEST" },
  pants: { label: "Pants", short: "LEGS" },
  weapon: { label: "Right Hand", short: "R-HAND" },
  offhand: { label: "Left Hand", short: "L-HAND" },
  bag: { label: "Bag Upgrade", short: "BAG" },
};

export default function InventoryPanel({
  appearance = DEFAULT_APPEARANCE,
  inventory,
  vitals,
  pending,
  notice = null,
  actions,
  onClose,
}: {
  appearance?: Appearance;
  inventory: InventorySnapshot;
  vitals: PlayerVitals;
  pending: boolean;
  notice?: InventoryNotice | null;
  actions?: InventoryActions;
  onClose?: () => void;
}) {
  const [tab, setTab] = useState<"bag" | "craft">("bag");
  const [bagFilter, setBagFilter] = useState<"all" | "weapon" | "armor" | "consumable" | "material">("all");
  const [selectedSlot, setSelectedSlot] = useState<number>(0);
  const [moveSourceSlot, setMoveSourceSlot] = useState<number | null>(null);
  const [splitHalf, setSplitHalf] = useState(false);

  // 8x8 crafting grid state
  const [craftCells, setCraftCells] = useState<(ItemId | null)[]>(() =>
    Array.from({ length: CRAFTING_CELL_COUNT }, () => null),
  );
  const [brushItem, setBrushItem] = useState<ItemId>("wood");
  const [dragPayload, setDragPayload] = useState<
    | { kind: "bag"; slot: number; item: InventorySlotItem }
    | { kind: "equip"; slotName: EquipmentSlotName }
    | null
  >(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [localTip, setLocalTip] = useState<string | null>(null);
  const [hoveredItem, setHoveredItem] = useState<{
    def: ItemDefinition;
    level: number;
    x: number;
    y: number;
  } | null>(null);

  const showHover = (def: ItemDefinition, level: number, e: React.MouseEvent) =>
    setHoveredItem({ def, level, x: e.clientX, y: e.clientY });
  const moveHover = (e: React.MouseEvent) =>
    setHoveredItem((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
  const hideHover = () => setHoveredItem(null);

  const formatStatTags = (def: ItemDefinition, level = 1): string[] => {
    const eff = effectiveItemStats(def, level);
    const vital = equipmentVitalBonus(def, level);
    const step = upgradeStepForItem(def);
    const tags: string[] = [];
    if (eff.attack > 0) tags.push(`STR (ATK) +${eff.attack}`);
    if (eff.defense > 0) tags.push(`END (DEF) +${eff.defense}`);
    if (vital.health) tags.push(`HEALTH +${vital.health}`);
    if (vital.stamina) tags.push(`STAMINA +${vital.stamina}`);
    if (def.stats.healHp > 0) tags.push(`HEAL +${def.stats.healHp} HP`);
    if ((def.stats.bagSlots ?? 0) > 0) tags.push(`BAG +${def.stats.bagSlots} slots`);
    if (step > 0) tags.push(`Combine +${step}/lv`);
    return tags;
  };

  const slotRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const itemBySlot = new Map<number, InventorySlotItem>();
  for (const item of inventory.items) itemBySlot.set(item.slot, item);

  const selectedItem = itemBySlot.get(selectedSlot) ?? null;
  const selectedDef = selectedItem
    ? ITEM_DEFINITIONS[selectedItem.definitionId]
    : null;
  const equippedStackIds = new Set(
    Object.values(inventory.equipment).filter((id): id is string => id !== null),
  );
  const selectedEquipped =
    !!selectedItem && equippedStackIds.has(selectedItem.id);
  const selectedEquipmentSlot = selectedItem ? (Object.keys(inventory.equipment) as EquipmentSlotName[]).find((slot) => inventory.equipment[slot] === selectedItem.id) : undefined;

  // Bag counts per ItemId for crafting affordability checks
  const itemCounts = useMemo(() => {
    const counts: Partial<Record<ItemId, number>> = {};
    for (const item of inventory.items) {
      counts[item.definitionId] =
        (counts[item.definitionId] ?? 0) + item.quantity;
    }
    return counts;
  }, [inventory.items]);

  const matchedRecipe = useMemo(
    () => matchCraftingGrid(craftCells),
    [craftCells],
  );
  const matchedIngredients = useMemo(
    () => (matchedRecipe ? getRecipeIngredients(matchedRecipe) : {}),
    [matchedRecipe],
  );
  const canAffordMatched = useMemo(() => {
    if (!matchedRecipe) return false;
    return Object.entries(matchedIngredients).every(
      ([id, qty]) => (itemCounts[id as ItemId] ?? 0) >= (qty ?? 0),
    );
  }, [matchedRecipe, matchedIngredients, itemCounts]);

  useEffect(() => {
    if (
      moveSourceSlot !== null &&
      !inventory.items.some((i) => i.slot === moveSourceSlot)
    ) {
      setMoveSourceSlot(null);
    }
  }, [inventory.revision, inventory.items, moveSourceSlot]);

  function handleSlotActivate(slot: number) {
    if (slot >= inventory.capacity) return;
    setSelectedSlot(slot);
    if (pending || inventory.locked) return;
    const targetItem = itemBySlot.get(slot);
    if (moveSourceSlot !== null) {
      if (moveSourceSlot === slot) {
        setMoveSourceSlot(null);
        return;
      }
      const source = itemBySlot.get(moveSourceSlot);
      if (source && actions) {
        const qty =
          splitHalf && source.quantity > 1
            ? Math.floor(source.quantity / 2)
            : source.quantity;
        actions.onMove(moveSourceSlot, slot, qty);
      }
      setMoveSourceSlot(null);
      setSplitHalf(false);
      return;
    }
    if (!targetItem) return;
  }

  function handleQuickMove() {
    if (!selectedItem || !actions || pending || inventory.locked) return;
    const firstEmpty = Array.from(
      { length: inventory.capacity },
      (_, idx) => idx,
    ).find((idx) => idx !== selectedSlot && !itemBySlot.has(idx));
    const dest =
      firstEmpty ?? (selectedSlot + 1) % Math.max(1, inventory.capacity);
    const qty =
      splitHalf && selectedItem.quantity > 1
        ? Math.floor(selectedItem.quantity / 2)
        : selectedItem.quantity;
    actions.onMove(selectedSlot, dest, qty);
  }

  function handleGridKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    slot: number,
  ) {
    const cols = 5;
    const cap = inventory.capacity;
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (slot + 1) % cap;
    else if (event.key === "ArrowLeft") next = (slot - 1 + cap) % cap;
    else if (event.key === "ArrowDown") next = (slot + cols) % cap;
    else if (event.key === "ArrowUp") next = (slot - cols + cap) % cap;
    if (next !== null) {
      event.preventDefault();
      setSelectedSlot(next);
      slotRefs.current[next]?.focus();
    }
  }

  const full = inventory.items.length >= inventory.capacity;

  const renderEquipSlot = (slotName: EquipmentSlotName) => {
    const meta = EQUIP_SLOT_META[slotName];
    const stackId = inventory.equipment[slotName];
    const stack = stackId
      ? inventory.items.find((i) => i.id === stackId) ?? null
      : null;
    const def = stack ? ITEM_DEFINITIONS[stack.definitionId] : null;
    const isDragTarget = dragOverKey === `equip:${slotName}`;
    return (
      <div
        key={slotName}
        className="equip-slot-card"
        draggable={!!stack && !!actions && !pending && !inventory.locked}
        onMouseEnter={(e) => {
          if (def && stack) showHover(def, stack.upgradeLevel ?? 1, e);
        }}
        onMouseMove={moveHover}
        onMouseLeave={hideHover}
        onDragStart={() => {
          if (!stack || !actions) return;
          setDragPayload({ kind: "equip", slotName });
          setLocalTip(null);
        }}
        onDragEnd={() => {
          setDragPayload(null);
          setDragOverKey(null);
        }}
        onDragOver={(e) => {
          if (!dragPayload || !actions) return;
          e.preventDefault();
          setDragOverKey(`equip:${slotName}`);
        }}
        onDragLeave={() => {
          if (dragOverKey === `equip:${slotName}`) setDragOverKey(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOverKey(null);
          if (!dragPayload || !actions) return;
          const dropped = dragPayload.kind === "bag" ? dragPayload.item : inventory.items.find((item) => item.id === inventory.equipment[dragPayload.slotName]);
          if (!dropped) return;
          const droppedDef = ITEM_DEFINITIONS[dropped.definitionId];
          if (!canEquipInSlot(droppedDef, slotName)) {
            setLocalTip(
              `${droppedDef.name} belongs in ${droppedDef.equipmentSlot ? EQUIP_SLOT_META[droppedDef.equipmentSlot].label : "your backpack"}, not ${meta.label}.`,
            );
            setDragPayload(null);
            return;
          }
          setLocalTip(null);
          actions.onEquip(slotName, dropped.id);
          setDragPayload(null);
        }}
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 4,
          padding: 8,
          borderRadius: 8,
          border: isDragTarget
            ? "2px solid #ff9f1c"
            : stack
              ? "1px solid rgba(255,140,40,0.65)"
              : "1px solid rgba(255,255,255,0.14)",
          background: isDragTarget
            ? "rgba(255,140,40,0.16)"
            : "rgba(18,16,14,0.88)",
          minWidth: 80,
          transition: "border-color 120ms, background 120ms",
        }}
      >
        <span style={{ fontSize: 10, opacity: 0.72, letterSpacing: 0.5 }}>
          {meta.short}
        </span>
        {stack && def ? (
          <button
            type="button"
            disabled={!actions || pending || inventory.locked}
            title={`Unequip ${def.name}`}
            onClick={() => actions?.onEquip(slotName, null)}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 2,
              background: "transparent",
              border: "none",
              color: "#f6efe2",
              cursor: "pointer",
              padding: 0,
            }}
          >
            <ItemArtwork id={stack.definitionId} />
            <span style={{ fontSize: 10, maxWidth: 68, textAlign: "center" }}>
              {def.name.split(" ").slice(-1)[0]}
            </span>
          </button>
        ) : (
          <div
            style={{
              width: 28,
              height: 36,
              display: "grid",
              placeItems: "center",
              opacity: 0.35,
              fontSize: 10,
            }}
          >
            Empty
          </div>
        )}
      </div>
    );
  };

  const panelContent = (
    <section
      className={onClose ? "inventory-fullscreen" : "inventory-inline"}
      role={onClose ? "dialog" : "region"}
      aria-modal={onClose ? "true" : undefined}
      aria-label="Backpack & 8x8 Crafting"
      style={
        onClose
          ? {
              width: "100%",
              height: "100%",
              maxWidth: 1280,
              margin: "0 auto",
              display: "flex",
              flexDirection: "column",
              gap: 14,
              padding: "20px 28px",
              boxSizing: "border-box",
              overflowY: "auto",
              overflowX: "hidden",
            }
          : {
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }
      }
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          paddingBottom: 10,
          borderBottom: "1px solid rgba(255,255,255,0.1)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button
            type="button"
            className={`button ${tab === "bag" ? "button-primary" : "button-quiet"}`}
            onClick={() => setTab("bag")}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <Backpack size={16} />
            Bag ({inventory.items.length}/{inventory.capacity})
          </button>
          <button
            type="button"
            className={`button ${tab === "craft" ? "button-primary" : "button-quiet"}`}
            onClick={() => setTab("craft")}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <Hammer size={16} />
            Craft (8×8)
          </button>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 11,
              padding: "4px 10px",
              borderRadius: 999,
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            {inventory.locked ? (
              <>
                <Lock size={12} /> LOCKED
              </>
            ) : (
              <>
                <Unlock size={12} /> REV {inventory.revision}
              </>
            )}
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            className="button button-quiet"
            onClick={onClose}
            aria-label="Close"
          >
            Close (I)
          </button>
        )}
      </header>

      {(notice || localTip) && (
        <Notice kind={notice?.kind === "error" ? "error" : "info"}>
          {localTip ?? notice?.text}
        </Notice>
      )}
      {full && tab === "bag" && (
        <Notice kind="info">
          Backpack full ({inventory.capacity}/{inventory.capacity} slots).
          Craft a Bag Upgrade or free a slot.
        </Notice>
      )}

        {tab === "bag" ? (
          <div
            className="inventory-layout"
            style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: 14 }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {/* Minecraft-style standing character + Left/Right hand + Armor/Cloth slots */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "auto 1fr auto",
                  gap: 10,
                  alignItems: "center",
                  padding: 10,
                  borderRadius: 10,
                  background: "rgba(12,14,13,0.72)",
                  border: "1px solid rgba(255,255,255,0.1)",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {renderEquipSlot("helmet")}
                  {renderEquipSlot("chest")}
                  {renderEquipSlot("pants")}
                </div>

                <div
                  style={{
                    height: 210,
                    borderRadius: 8,
                    overflow: "hidden",
                    border: "1px solid rgba(255,255,255,0.08)",
                    position: "relative",
                  }}
                >
                  <CharacterPreview
                    appearance={appearance}
                    equipment={inventory.publicEquipment}
                  />
                  <div
                    style={{
                      position: "absolute",
                      bottom: 6,
                      left: 8,
                      right: 8,
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 11,
                      background: "rgba(12,14,13,0.75)",
                      padding: "3px 8px",
                      borderRadius: 6,
                    }}
                  >
                    <span>
                      <Swords size={11} />{" "}
                      DMG {inventory.stats.attack}
                    </span>
                    <span>
                      <Shield size={11} /> DEF {inventory.stats.defense}
                    </span>
                    <span>HP +{inventory.stats.healthBonus ?? 0}</span>
                    <span>STA +{inventory.stats.staminaBonus ?? 0}</span>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {renderEquipSlot("weapon")}
                  {renderEquipSlot("offhand")}
                  {renderEquipSlot("bag")}
                </div>
              </div>

              {/* Category Filter Bar */}
              <div
                style={{
                  display: "flex",
                  gap: 6,
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                {(
                  [
                    ["all", "All"],
                    ["weapon", "Weapons"],
                    ["armor", "Armor"],
                    ["consumable", "Potions & Food"],
                    ["material", "Materials"],
                  ] as const
                ).map(([key, label]) => {
                  const active = bagFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setBagFilter(key)}
                      style={{
                        padding: "5px 11px",
                        borderRadius: 999,
                        fontSize: 11,
                        fontWeight: active ? 700 : 500,
                        letterSpacing: "0.04em",
                        border: active
                          ? "1px solid #f0c36a"
                          : "1px solid rgba(255,255,255,0.12)",
                        background: active
                          ? "linear-gradient(180deg, rgba(240,195,106,0.22), rgba(180,120,40,0.14))"
                          : "rgba(255,255,255,0.04)",
                        color: active ? "#ffe8b3" : "#b8beae",
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Bag Slots Grid (10 starting, expands up to 24 with Bag Upgrades) */}
              <div
                className="inventory-grid"
                role="grid"
                aria-label="Backpack slots"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
                  gap: 6,
                  maxHeight: 330,
                  overflowY: "auto",
                  paddingRight: 4,
                }}
              >
                {Array.from({ length: Math.max(24, inventory.capacity) }, (_, slot) => {
                  const lockedByCapacity = slot >= inventory.capacity;
                  const item = itemBySlot.get(slot);
                  const def = item
                    ? ITEM_DEFINITIONS[item.definitionId]
                    : null;
                  const isSelected = selectedSlot === slot;
                  const isMoveSource = moveSourceSlot === slot;
                  const isEquipped = !!item && equippedStackIds.has(item.id);
                  const matchesFilter =
                    bagFilter === "all" ||
                    !def ||
                    def.category === bagFilter ||
                    (bagFilter === "material" && def.category !== "weapon" && def.category !== "armor" && def.category !== "consumable");
                  const isDragOver = dragOverKey === `bag:${slot}`;
                  return (
                    <button
                      key={slot}
                      ref={(el) => {
                        slotRefs.current[slot] = el;
                      }}
                      type="button"
                      disabled={lockedByCapacity}
                      draggable={
                        !lockedByCapacity &&
                        !!item &&
                        !!actions &&
                        !pending &&
                        !inventory.locked
                      }
                      onDragStart={() => {
                        if (!item || lockedByCapacity || !actions) return;
                        setDragPayload({ kind: "bag", slot, item });
                        setSelectedSlot(slot);
                        setLocalTip(null);
                      }}
                      onDragEnd={() => {
                        setDragPayload(null);
                        setDragOverKey(null);
                      }}
                      onDragOver={(e) => {
                        if (lockedByCapacity || !dragPayload || !actions) return;
                        e.preventDefault();
                        setDragOverKey(`bag:${slot}`);
                      }}
                      onDragLeave={() => {
                        if (dragOverKey === `bag:${slot}`) setDragOverKey(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverKey(null);
                        if (lockedByCapacity || !dragPayload || !actions) return;
                        if (dragPayload.kind === "equip") {
                          actions.onEquip(dragPayload.slotName, null);
                          setDragPayload(null);
                          return;
                        }
                        if (dragPayload.slot !== slot) {
                          const targetDef = item ? ITEM_DEFINITIONS[item.definitionId] : null;
                          if (
                            item &&
                            targetDef &&
                            actions.onCombine &&
                            upgradeStepForItem(targetDef) > 0 &&
                            dragPayload.item.definitionId === item.definitionId &&
                            (dragPayload.item.upgradeLevel ?? 1) === (item.upgradeLevel ?? 1)
                          ) {
                            actions.onCombine(item.id, dragPayload.item.id);
                            setSplitHalf(false);
                            setDragPayload(null);
                            return;
                          }
                          const qty =
                            splitHalf && dragPayload.item.quantity > 1
                              ? Math.floor(dragPayload.item.quantity / 2)
                              : dragPayload.item.quantity;
                          actions.onMove(dragPayload.slot, slot, qty);
                          setSplitHalf(false);
                        }
                        setDragPayload(null);
                      }}
                      className={`inv-slot ${isSelected ? "selected" : ""} ${isMoveSource ? "moving" : ""} ${isEquipped ? "equipped" : ""}`}
                      onMouseEnter={(e) => {
                        if (def && item) showHover(def, item.upgradeLevel ?? 1, e);
                      }}
                      onMouseMove={moveHover}
                      onMouseLeave={hideHover}
                      onClick={() => handleSlotActivate(slot)}
                      onKeyDown={(e) => handleGridKeyDown(e, slot)}
                      aria-label={
                        lockedByCapacity
                          ? `Slot ${slot + 1}: Locked (Upgrade Bag)`
                          : item && def
                            ? `Slot ${slot + 1}: ${def.name} x${item.quantity}${isEquipped ? " (Equipped)" : ""}`
                            : `Slot ${slot + 1}: Empty`
                      }
                      style={{
                        position: "relative",
                        height: 64,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: 8,
                        border: isDragOver
                          ? "2px solid #ff9f1c"
                          : isSelected
                            ? "2px solid #f0c36a"
                            : isMoveSource
                              ? "2px dashed #5cd088"
                              : "1px solid rgba(255,255,255,0.14)",
                        background: isDragOver
                          ? "rgba(255,140,40,0.18)"
                          : item
                            ? "rgba(28,25,22,0.9)"
                            : "rgba(14,16,15,0.65)",
                        color: "#f6efe2",
                        cursor: lockedByCapacity
                          ? "not-allowed"
                          : item
                            ? "grab"
                            : "pointer",
                        opacity: lockedByCapacity ? 0.28 : matchesFilter ? 1 : 0.26,
                        padding: 4,
                      }}
                    >
                      {lockedByCapacity ? (
                        <Lock size={14} style={{ opacity: 0.7 }} />
                      ) : item && def ? (
                        <>
                          <ItemArtwork id={item.definitionId} />
                          {item.quantity > 1 && (
                            <span
                              style={{
                                position: "absolute",
                                bottom: 3,
                                right: 6,
                                fontSize: 11,
                                fontWeight: 700,
                                color: "#f6efe2",
                                textShadow: "0 1px 2px #000",
                              }}
                            >
                              {item.quantity}
                            </span>
                          )}
                          {isEquipped && (
                            <span
                              style={{
                                position: "absolute",
                                top: 3,
                                left: 5,
                                fontSize: 9,
                                fontWeight: 700,
                                padding: "1px 4px",
                                borderRadius: 4,
                                background: "#ff8c28",
                                color: "#14100c",
                              }}
                            >
                              EQ
                            </span>
                          )}
                        </>
                      ) : (
                        <span style={{ fontSize: 11, opacity: 0.35 }}>
                          {slot + 1}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <aside
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, 1fr)",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "8px 10px",
                    borderRadius: 8,
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    fontSize: 12,
                  }}
                >
                  <Heart size={14} color="#e5534b" /> HP {vitals.hp}/
                  {vitals.maxHp}
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "8px 10px",
                    borderRadius: 8,
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    fontSize: 12,
                  }}
                >
                  <Wind size={14} color="#6be596" /> STA{" "}
                  {Math.round(vitals.stamina)}/{vitals.maxStamina}
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "8px 10px",
                    borderRadius: 8,
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    fontSize: 12,
                  }}
                >
                  <Sparkles size={14} color="#f0c36a" /> ENG{" "}
                  {Math.round(vitals.energy)}/{vitals.maxEnergy}
                </div>
              </div>

              <div
                style={{
                  padding: 16,
                  borderRadius: 10,
                  background: "rgba(16,18,17,0.88)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                {selectedItem && selectedDef ? (
                  <>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                      }}
                    >
                      <div
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 8,
                          background: "rgba(255,255,255,0.05)",
                          border: "1px solid rgba(255,255,255,0.12)",
                          display: "grid",
                          placeItems: "center",
                        }}
                      >
                        <ItemArtwork id={selectedItem.definitionId} />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <strong style={{ fontSize: 16 }}>
                          {selectedDef.name}
                          {(selectedItem.upgradeLevel ?? 1) > 1
                            ? ` · Lv.${selectedItem.upgradeLevel}`
                            : ""}
                        </strong>
                        <span style={{ fontSize: 11, opacity: 0.72 }}>
                          {selectedDef.category.toUpperCase()} ·{" "}
                          {selectedDef.rarity.toUpperCase()} · QTY{" "}
                          {selectedItem.quantity}/{selectedDef.maxStack}
                          {upgradeStepForItem(selectedDef) > 0 && (() => {
                            const eff = effectiveItemStats(
                              selectedDef,
                              selectedItem.upgradeLevel ?? 1,
                            );
                            const step = upgradeStepForItem(selectedDef);
                            return eff.attack > 0
                              ? ` · +${eff.attack} ATK (+${step}/combine)`
                              : ` · +${eff.defense} DEF (+${step}/combine)`;
                          })()}
                        </span>
                      </div>
                    </div>
                    <p style={{ margin: 0, fontSize: 13, opacity: 0.88, lineHeight: 1.45 }}>
                      {selectedDef.description}
                    </p>
                    {/* Visual Stat Bars & Equipped Comparison */}
                    {(() => {
                      const selEff = effectiveItemStats(selectedDef, selectedItem.upgradeLevel ?? 1);
                      const compareSlot = selectedDef.equipmentSlot;
                      const eqStackId = compareSlot ? inventory.equipment[compareSlot] : null;
                      const eqStack = eqStackId && eqStackId !== selectedItem.id
                        ? inventory.items.find((i) => i.id === eqStackId) ?? null
                        : null;
                      const eqDef = eqStack ? ITEM_DEFINITIONS[eqStack.definitionId] : null;
                      const eqEff = eqDef && eqStack ? effectiveItemStats(eqDef, eqStack.upgradeLevel ?? 1) : null;
                      const statRows = [
                        { label: "ATTACK", val: selEff.attack, eq: eqEff?.attack ?? 0, max: 180, color: "#ef5350" },
                        { label: "DEFENSE", val: selEff.defense, eq: eqEff?.defense ?? 0, max: 180, color: "#60a5fa" },
                        { label: "VITALITY", val: (selEff.healthBonus ?? 0) + (selEff.healHp ?? 0) + (selEff.staminaBonus ?? 0), eq: (eqEff?.healthBonus ?? 0) + (eqEff?.staminaBonus ?? 0), max: 250, color: "#4ade80" },
                        { label: "POWER LV", val: selectedItem.upgradeLevel ?? 1, eq: eqStack?.upgradeLevel ?? 0, max: 20, color: "#fbbf24" },
                      ].filter((r) => r.val > 0 || r.eq > 0);
                      return (
                        <div style={{ display: "grid", gap: 8 }}>
                          {statRows.length > 0 && (
                            <div style={{ display: "grid", gap: 6, padding: "10px 12px", borderRadius: 8, background: "rgba(0,0,0,0.28)", border: "1px solid rgba(255,255,255,0.07)" }}>
                              {statRows.map((row) => {
                                const pct = Math.min(100, Math.round((row.val / row.max) * 100));
                                const delta = eqEff ? row.val - row.eq : 0;
                                return (
                                  <div key={row.label} style={{ display: "grid", gridTemplateColumns: "74px 1fr 64px", alignItems: "center", gap: 8, fontSize: 11 }}>
                                    <span style={{ color: "#9ea695", letterSpacing: "0.06em", fontWeight: 600 }}>{row.label}</span>
                                    <div style={{ height: 7, borderRadius: 999, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                                      <div style={{ width: `${pct}%`, height: "100%", borderRadius: 999, background: row.color, boxShadow: `0 0 8px ${row.color}66` }} />
                                    </div>
                                    <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, color: "#f5efe0" }}>
                                      {row.val}
                                      {delta !== 0 && (
                                        <span style={{ marginLeft: 4, fontSize: 10, color: delta > 0 ? "#4ade80" : "#f87171" }}>
                                          {delta > 0 ? `+${delta}` : delta}
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {eqDef && eqStack && (
                            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 8, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(215,183,120,0.22)" }}>
                              <div style={{ width: 32, height: 32, borderRadius: 6, background: "rgba(0,0,0,0.35)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                                <ItemArtwork id={eqStack.definitionId} />
                              </div>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: 10, letterSpacing: "0.08em", color: "#d7b778", fontWeight: 700 }}>CURRENTLY EQUIPPED</div>
                                <div style={{ fontSize: 12, fontWeight: 600, color: "#ece4d0", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                  {eqDef.name} (Lv.{eqStack.upgradeLevel ?? 1})
                                </div>
                              </div>
                              <div style={{ fontSize: 11, fontWeight: 700, color: "#c9cfb8", fontVariantNumeric: "tabular-nums" }}>
                                {eqEff && eqEff.attack > 0 ? `${eqEff.attack} ATK` : `${eqEff?.defense ?? 0} DEF`}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      {selectedDef.equipmentSlot && (selectedEquipped || !["weapon", "offhand"].includes(selectedDef.equipmentSlot)) && (
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={!actions || pending || inventory.locked}
                          onClick={() =>
                            actions?.onEquip(
                              selectedEquipmentSlot ?? selectedDef.equipmentSlot!,
                              selectedEquipped ? null : selectedItem.id,
                            )
                          }
                        >
                          {selectedEquipped
                            ? `Unequip (${EQUIP_SLOT_META[selectedEquipmentSlot ?? selectedDef.equipmentSlot].label})`
                            : `Move to ${EQUIP_SLOT_META[selectedDef.equipmentSlot].label}`}
                        </button>
                      )}
                      {(selectedDef.equipmentSlot === "weapon" || selectedDef.equipmentSlot === "offhand") && (["weapon", "offhand"] as const).filter((hand) => canEquipInSlot(selectedDef, hand)).map((hand) => <button key={hand} type="button" className="button button-quiet" disabled={!actions || pending || inventory.locked || selectedEquipmentSlot === hand} onClick={() => actions?.onEquip(hand, selectedItem.id)}>{selectedEquipmentSlot === hand ? "Equipped in" : "Move to"} {EQUIP_SLOT_META[hand].label}</button>)}
                      {(() => {
                        const step = upgradeStepForItem(selectedDef);
                        const lv = selectedItem.upgradeLevel ?? 1;
                        const partner =
                          step > 0 && actions?.onCombine
                            ? inventory.items.find(
                                (other) =>
                                  other.id !== selectedItem.id &&
                                  other.definitionId === selectedItem.definitionId &&
                                  (other.upgradeLevel ?? 1) === lv,
                              )
                            : null;
                        if (!partner) return null;
                        const statLabel = selectedDef.stats.attack > 0 ? "ATK" : "DEF";
                        return (
                          <button
                            type="button"
                            className="button button-primary"
                            disabled={pending || inventory.locked}
                            onClick={() => actions?.onCombine?.(selectedItem.id, partner.id)}
                          >
                            Combine → Lv.{lv + 1} (+{step} {statLabel})
                          </button>
                        );
                      })()}
                      {selectedDef.category === "consumable" && selectedDef.stats.healHp > 0 && (
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={
                            !actions ||
                            pending ||
                            inventory.locked ||
                            vitals.hp >= vitals.maxHp
                          }
                          onClick={() => actions?.onConsume(selectedItem.id)}
                        >
                          <FlaskConical size={14} /> Consume (+
                          {selectedDef.stats.healHp} HP)
                        </button>
                      )}
                      <button
                        type="button"
                        className="button button-quiet"
                        disabled={!actions || pending || inventory.locked}
                        onClick={() =>
                          setMoveSourceSlot(
                            moveSourceSlot === selectedSlot
                              ? null
                              : selectedSlot,
                          )
                        }
                      >
                        <ArrowRightLeft size={14} />
                        {moveSourceSlot === selectedSlot
                          ? "Cancel Move"
                          : "Move to Slot…"}
                      </button>
                      {actions?.onDrop && (
                        <button
                          type="button"
                          className="button button-quiet"
                          disabled={pending || inventory.locked}
                          onClick={() => {
                            const dropQty =
                              splitHalf && selectedItem.quantity > 1
                                ? Math.floor(selectedItem.quantity / 2)
                                : selectedItem.quantity;
                            actions.onDrop?.(selectedItem.id, dropQty);
                            setSplitHalf(false);
                          }}
                          style={{
                            borderColor: "rgba(255, 110, 90, 0.45)",
                            color: "#ffb4a8",
                          }}
                        >
                          Drop on Ground
                          {splitHalf && selectedItem.quantity > 1
                            ? ` (${Math.floor(selectedItem.quantity / 2)})`
                            : selectedItem.quantity > 1
                              ? ` (${selectedItem.quantity})`
                              : ""}
                        </button>
                      )}
                      <button
                        type="button"
                        className="button button-quiet"
                        disabled={!actions || pending || inventory.locked}
                        onClick={handleQuickMove}
                      >
                        Quick Move
                      </button>
                      {selectedItem.quantity > 1 && (
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 12,
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={splitHalf}
                            onChange={(e) => setSplitHalf(e.target.checked)}
                          />
                          Split half ({Math.floor(selectedItem.quantity / 2)})
                        </label>
                      )}
                    </div>
                  </>
                ) : (
                  <p style={{ margin: 0, fontSize: 13, opacity: 0.78, lineHeight: 1.5 }}>
                    <strong>Drag and drop</strong> items between slots, onto{" "}
                    <strong>R-HAND / L-HAND / HEAD / CHEST / LEGS / BAG</strong>{" "}
                    to equip, or switch to <strong>Craft (8x8)</strong> to forge
                    gear.
                  </p>
                )}
              </div>

              {/* Player Stats Vertical Bar Chart */}
              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: 10,
                  background: "rgba(16,18,17,0.88)",
                  border: "1px solid rgba(255,255,255,0.12)",
                }}
              >
                <div style={{ fontSize: 10, letterSpacing: "0.1em", color: "#d7b778", fontWeight: 700, marginBottom: 10 }}>
                  PLAYER STATS
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8, alignItems: "end" }}>
                  {[
                    { label: "HP", val: Math.round(vitals.hp), max: Math.max(100, vitals.maxHp), color: "#e55b44", icon: <Heart size={12} color="#e55b44" /> },
                    { label: "ATK", val: inventory.stats.attack, max: 200, color: "#f59e0b", icon: <Swords size={12} color="#f59e0b" /> },
                    { label: "DEF", val: inventory.stats.defense, max: 600, color: "#60a5fa", icon: <Shield size={12} color="#60a5fa" /> },
                    { label: "STA", val: Math.round(vitals.stamina), max: Math.max(100, vitals.maxStamina), color: "#4ade80", icon: <Wind size={12} color="#4ade80" /> },
                    { label: "ENG", val: Math.round(vitals.energy), max: Math.max(100, vitals.maxEnergy), color: "#c084fc", icon: <Sparkles size={12} color="#c084fc" /> },
                  ].map((s) => {
                    const pct = Math.min(100, Math.max(12, Math.round((s.val / s.max) * 100)));
                    return (
                      <div key={s.label} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                        <div style={{ width: 16, height: 48, borderRadius: 4, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "flex-end", overflow: "hidden" }}>
                          <div style={{ width: "100%", height: `${pct}%`, background: s.color, boxShadow: `0 0 8px ${s.color}55` }} />
                        </div>
                        {s.icon}
                        <span style={{ fontSize: 10, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: "#e8e2d0" }}>{s.val}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>
        ) : (
          /* 8x8 Minecraft-style Crafting View */
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "auto 1fr",
              gap: 16,
              alignItems: "start",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {/* Material Brush Selector */}
              <div
                style={{
                  display: "flex",
                  gap: 6,
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                {(["wood", "stone", "iron", "rare_gem"] as ItemId[]).map(
                  (matId) => {
                    const owned = itemCounts[matId] ?? 0;
                    const active = brushItem === matId;
                    return (
                      <button
                        key={matId}
                        type="button"
                        className={`button ${active ? "button-primary" : "button-quiet"}`}
                        onClick={() => setBrushItem(matId)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          padding: "4px 10px",
                          fontSize: 12,
                        }}
                      >
                        <ItemArtwork id={matId} />
                        <span>
                          {ITEM_DEFINITIONS[matId].name.split(" ")[0]} ({owned})
                        </span>
                      </button>
                    );
                  },
                )}
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() =>
                    setCraftCells(
                      Array.from({ length: CRAFTING_CELL_COUNT }, () => null),
                    )
                  }
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 8px",
                    fontSize: 12,
                  }}
                >
                  <Eraser size={14} /> Clear
                </button>
              </div>

              {/* 8x8 Crafting Grid (8 rows x 8 columns = 64 blocks) */}
              <div
                role="grid"
                aria-label="8x8 Crafting Grid"
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(${CRAFTING_GRID_SIZE}, 36px)`,
                  gap: 3,
                  padding: 8,
                  borderRadius: 8,
                  background: "rgba(12,14,13,0.85)",
                  border: "1px solid rgba(255,255,255,0.12)",
                }}
              >
                {craftCells.map((cell, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Craft cell ${idx + 1}: ${cell ?? "Empty"}`}
                    onClick={() =>
                      setCraftCells((prev) => {
                        const next = [...prev];
                        next[idx] = next[idx] === brushItem ? null : brushItem;
                        return next;
                      })
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setCraftCells((prev) => {
                        const next = [...prev];
                        next[idx] = null;
                        return next;
                      });
                    }}
                    style={{
                      width: 36,
                      height: 36,
                      display: "grid",
                      placeItems: "center",
                      borderRadius: 4,
                      border: cell
                        ? "1px solid rgba(255,140,40,0.65)"
                        : "1px solid rgba(255,255,255,0.1)",
                      background: cell
                        ? "rgba(42,35,28,0.9)"
                        : "rgba(255,255,255,0.03)",
                      padding: 0,
                      cursor: "pointer",
                    }}
                  >
                    {cell ? <ItemArtwork id={cell} /> : null}
                  </button>
                ))}
              </div>

              {/* Output Slot + Craft Action */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: 10,
                  borderRadius: 8,
                  background: "rgba(22,20,18,0.85)",
                  border: "1px solid rgba(255,255,255,0.12)",
                }}
              >
                {matchedRecipe ? (
                  <>
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 10 }}
                      onMouseEnter={(e) =>
                        showHover(ITEM_DEFINITIONS[matchedRecipe.outputId], 1, e)
                      }
                      onMouseMove={moveHover}
                      onMouseLeave={hideHover}
                    >
                      <ItemArtwork id={matchedRecipe.outputId} />
                      <div>
                        <strong style={{ display: "block", fontSize: 14 }}>
                          {matchedRecipe.name} ×{matchedRecipe.outputQuantity}
                        </strong>
                        <span style={{ fontSize: 11, opacity: 0.78, display: "block" }}>
                          {recipeMaterials(matchedIngredients, matchedRecipe.outputId, " + ")}
                        </span>
                        {(() => {
                          const tags = formatStatTags(ITEM_DEFINITIONS[matchedRecipe.outputId], 1);
                          return tags.length > 0 ? (
                            <span style={{ fontSize: 11, color: "#7be4a0", fontWeight: 600 }}>
                              {tags.join(" · ")}
                            </span>
                          ) : null;
                        })()}
                        {isArtisanGear(matchedRecipe.outputId) && <small>{ITEM_DEFINITIONS[matchedRecipe.outputId].description}</small>}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={
                        !actions ||
                        pending ||
                        inventory.locked ||
                        !canAffordMatched
                      }
                      onClick={() => actions?.onCraft(craftCells)}
                    >
                      {canAffordMatched ? "Craft" : "Need Materials"}
                    </button>
                  </>
                ) : (
                  <span style={{ fontSize: 12, opacity: 0.72 }}>
                    Place materials on the 8×8 grid or pick a recipe on the
                    right to auto-fill.
                  </span>
                )}
              </div>
            </div>

            {/* Recipe Book */}
            <aside
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                maxHeight: 410,
                overflowY: "auto",
                paddingRight: 4,
              }}
            >
              <strong style={{ fontSize: 12, opacity: 0.85 }}>
                RECIPES (CLICK TO FILL 8×8 GRID)
              </strong>
              {CRAFTING_RECIPES.map((recipe) => {
                const reqs = getRecipeIngredients(recipe);
                const affordable = Object.entries(reqs).every(
                  ([id, qty]) => (itemCounts[id as ItemId] ?? 0) >= (qty ?? 0),
                );
                return (
                  <button
                    key={recipe.id}
                    type="button"
                    className="button button-quiet"
                    onClick={() => setCraftCells(buildPatternGrid(recipe))}
                    onMouseEnter={(e) =>
                      showHover(ITEM_DEFINITIONS[recipe.outputId], 1, e)
                    }
                    onMouseMove={moveHover}
                    onMouseLeave={hideHover}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "6px 8px",
                      textAlign: "left",
                      borderColor: affordable
                        ? "rgba(92,208,136,0.45)"
                        : "rgba(255,255,255,0.1)",
                    }}
                  >
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 8 }}
                    >
                      <ItemArtwork id={recipe.outputId} />
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 600 }}>
                          {recipe.name}
                        </div>
                        <div style={{ fontSize: 10, opacity: 0.75 }}>
                          {recipeMaterials(reqs, recipe.outputId, " · ")}
                        </div>
                        {(() => {
                          const tags = formatStatTags(ITEM_DEFINITIONS[recipe.outputId], 1);
                          return tags.length > 0 ? (
                            <div style={{ fontSize: 10, color: "#7be4a0", fontWeight: 600 }}>
                              {tags.join(" · ")}
                            </div>
                          ) : null;
                        })()}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 10,
                        color: affordable ? "#6be596" : "#a9a39a",
                      }}
                    >
                      {affordable ? "READY" : "LOCKED"}
                    </span>
                  </button>
                );
              })}
            </aside>
          </div>
        )}
      {hoveredItem && (
        <div
          role="tooltip"
          style={{
            position: "fixed",
            left: Math.min(window.innerWidth - 260, hoveredItem.x + 14),
            top: Math.min(window.innerHeight - 150, hoveredItem.y + 14),
            zIndex: 100,
            pointerEvents: "none",
            width: 245,
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(14, 17, 15, 0.96)",
            border: "1px solid rgba(240, 195, 106, 0.45)",
            boxShadow: "0 10px 28px rgba(0,0,0,0.55)",
            color: "#f6efe2",
            fontSize: 12,
            lineHeight: 1.4,
          }}
        >
          <strong style={{ display: "block", fontSize: 13, color: "#f5d790" }}>
            {hoveredItem.def.name}
            {hoveredItem.level > 1 ? ` · Lv.${hoveredItem.level}` : ""}
          </strong>
          <small style={{ display: "block", opacity: 0.72, marginBottom: 4 }}>
            {hoveredItem.def.category.toUpperCase()} · {hoveredItem.def.rarity.toUpperCase()}
          </small>
          {(() => {
            const tags = formatStatTags(hoveredItem.def, hoveredItem.level);
            return tags.length > 0 ? (
              <div style={{ color: "#7be4a0", fontWeight: 600, marginBottom: 4 }}>
                {tags.join(" · ")}
              </div>
            ) : null;
          })()}
          <div style={{ opacity: 0.85, fontSize: 11 }}>{hoveredItem.def.description}</div>
        </div>
      )}
    </section>
  );

  if (!onClose) return panelContent;
  return (
    <div
      role="presentation"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        width: "100vw",
        height: "100vh",
        background: "rgba(10, 12, 11, 0.94)",
        backdropFilter: "blur(8px)",
        overflow: "hidden",
      }}
    >
      {panelContent}
    </div>
  );
}
