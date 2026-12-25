import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ArrowDown,
  ArrowUp,
  Backpack,
  Check,
  Coins,
  CookingPot,
  Eraser,
  Hammer,
  Lock,
  Shield,
  Swords,
  Trash2,
  Wheat,
  X,
} from "lucide-react";
import {
  CRAFTING_CELL_COUNT,
  canEquipInSlot,
  JAIL_KEY_STYLES,
  CRAFTING_RECIPES,
  DEFAULT_APPEARANCE,
  ITEM_DEFINITIONS,
  ELEMENT_COLORS,
  buildPatternGrid,
  getRecipeIngredients,
  isArtisanGear,
  matchCraftingGrid,
  upgradeStepForItem,
  type Appearance,
  type ArtisanGearId,
  type EquipmentSlotName,
  type InventorySlotItem,
  type InventorySnapshot,
  type ItemCategory,
  type ItemDefinition,
  type ItemId,
  type PlayerVitals,
} from "@clash/shared";
import { Modal, Notice } from "../components/ui";
import type { InventoryNotice } from "../network/connection";
import CharacterPreview from "./CharacterPreview";
import { arrowTarget, statRows, visibleSlots } from "./inventory-view";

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

/** `ghost` is the faded drawing in the empty slot. */
const EQUIP_SLOT_META: Record<EquipmentSlotName, { label: string; ghost: ItemId }> = {
  helmet: { label: "Head", ghost: "leather_helmet" },
  chest: { label: "Chest", ghost: "leather_tunic" },
  pants: { label: "Legs", ghost: "leather_pants" },
  weapon: { label: "Right hand", ghost: "sword" },
  offhand: { label: "Left hand", ghost: "iron_shield" },
  bag: { label: "Bag", ghost: "leather_satchel" },
};
const CATEGORY_LABEL: Record<ItemCategory, string> = {
  resource: "material", weapon: "weapon", armor: "armor", consumable: "consumable", bag: "bag", instrument: "instrument",
};
const FILTERS = [
  ["all", "All"], ["weapon", "Weapons"], ["armor", "Armor"], ["consumable", "Consumables"], ["material", "Materials"],
] as const;
const BRUSHES: ItemId[] = ["wood", "stone", "iron", "rare_gem"];
const emptyGrid = (): (ItemId | null)[] => Array.from({ length: CRAFTING_CELL_COUNT }, () => null);
const itemKind = (def: ItemDefinition) => `${def.rarity[0].toUpperCase()}${def.rarity.slice(1)} ${CATEGORY_LABEL[def.category]}`;

/** Moves the focus through a grid of buttons with the arrow keys; returns the button it went to. */
function moveGridFocus(event: React.KeyboardEvent<HTMLButtonElement>) {
  const cell = event.currentTarget, grid = cell.parentElement!;
  const columns = getComputedStyle(grid).gridTemplateColumns.split(" ").length;
  const next = arrowTarget(event.key, [...grid.children].indexOf(cell), columns, grid.children.length);
  if (next === null) return null;
  event.preventDefault();
  const target = grid.children[next] as HTMLButtonElement;
  if (target.disabled) return null;
  target.focus();
  return next;
}

type Piece = { def: ItemDefinition; level: number };
function ItemSummary({ def, level, quantity, worn }: Piece & { quantity?: number; worn?: Piece | null }) {
  const rows = statRows(def, level, worn);
  return (
    <div className="inv-summary">
      <div className="inv-summary-head">
        <span className={`inv-tile rarity-${def.rarity}`}><ItemArtwork id={def.id} /></span>
        <div>
          <h3>{def.name}</h3>
          <span className={`inv-kind rarity-${def.rarity}`}>{itemKind(def)}</span>
          <small>
            {level > 1 && `Level ${level}`}
            {quantity !== undefined && def.maxStack > 1 && `${quantity} of ${def.maxStack}`}
          </small>
        </div>
      </div>
      <p>{def.description}</p>
      {rows.length > 0 && (
        <dl>
          {rows.map(({ label, value, delta }) => (
            <div key={label}>
              <dt>{label}</dt>
              {!!delta && (
                <dd className={delta > 0 ? "better" : "worse"}>
                  {delta > 0 ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />}
                  {delta > 0 ? `+${delta}` : delta}
                </dd>
              )}
              <dd>{label === "Bag slots" ? value : `+${value}`}</dd>
            </div>
          ))}
        </dl>
      )}
      {worn && (
        <div className="inv-worn">
          <ItemArtwork id={worn.def.id} />
          <span>Compared with your {worn.def.name}{worn.level > 1 ? `, level ${worn.level}` : ""}</span>
        </div>
      )}
    </div>
  );
}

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
  const [bagFilter, setBagFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [selectedSlot, setSelectedSlot] = useState<number>(0);
  const [moveSourceSlot, setMoveSourceSlot] = useState<number | null>(null);
  const [splitHalf, setSplitHalf] = useState(false);

  // 8x8 crafting grid state
  const [craftCells, setCraftCells] = useState(emptyGrid);
  const [craftFocus, setCraftFocus] = useState(0);
  const [brushItem, setBrushItem] = useState<ItemId>("wood");
  const [dragPayload, setDragPayload] = useState<
    | { kind: "bag"; slot: number; item: InventorySlotItem }
    | { kind: "equip"; slotName: EquipmentSlotName }
    | null
  >(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [localTip, setLocalTip] = useState<string | null>(null);
  const [hovered, setHovered] = useState<(Piece & { style: CSSProperties }) | null>(null);
  const bagGrid = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLElement>(null);

  const hideHover = () => setHovered(null);
  /** The tip stands beside the slot, on the side with room. A finger gets none: a tap shows the details. */
  const hoverTip = (def: ItemDefinition | null, level = 1) => ({
    onPointerEnter: (event: React.PointerEvent) => {
      if (!def || event.pointerType !== "mouse") return;
      const box = event.currentTarget.getBoundingClientRect(), fits = box.right + 264 < window.innerWidth;
      setHovered({ def, level, style: {
        top: Math.max(8, Math.min(box.top, window.innerHeight - 300)),
        left: fits ? box.right + 8 : Math.max(8, box.left - 256),
      } });
    },
    onPointerLeave: hideHover,
    onPointerDown: hideHover,
  });

  const itemBySlot = new Map<number, InventorySlotItem>();
  for (const item of inventory.items) itemBySlot.set(item.slot, item);
  const itemById = (id: string | null) => (id ? inventory.items.find((item) => item.id === id) : undefined);

  const selectedItem = itemBySlot.get(selectedSlot) ?? null;
  const equippedStackIds = new Set(
    Object.values(inventory.equipment).filter((id): id is string => id !== null),
  );
  const idle = !!actions && !pending && !inventory.locked;

  // Bag counts per ItemId for crafting affordability checks
  const itemCounts = useMemo(() => {
    const counts: Partial<Record<ItemId, number>> = {};
    for (const item of inventory.items) {
      counts[item.definitionId] =
        (counts[item.definitionId] ?? 0) + item.quantity;
    }
    return counts;
  }, [inventory.items]);
  const canAfford = (needs: Partial<Record<ItemId, number>>) =>
    Object.entries(needs).every(([id, quantity]) => (itemCounts[id as ItemId] ?? 0) >= quantity);

  const matchedRecipe = useMemo(() => matchCraftingGrid(craftCells), [craftCells]);
  const matchedIngredients = matchedRecipe ? getRecipeIngredients(matchedRecipe) : {};
  const canAffordMatched = !!matchedRecipe && canAfford(matchedIngredients);

  // Open on the selected item, so that the keyboard starts in the bag and not on the close button.
  useEffect(() => {
    bagGrid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (
      moveSourceSlot !== null &&
      !inventory.items.some((i) => i.slot === moveSourceSlot)
    ) {
      setMoveSourceSlot(null);
    }
  }, [inventory.revision, inventory.items, moveSourceSlot]);

  const amount = (item: InventorySlotItem) =>
    splitHalf && item.quantity > 1 ? Math.floor(item.quantity / 2) : item.quantity;

  function handleSlotActivate(slot: number) {
    if (slot >= inventory.capacity) return;
    setSelectedSlot(slot);
    details.current?.scrollIntoView({ block: "nearest" });
    if (!idle || moveSourceSlot === null) return;
    const source = itemBySlot.get(moveSourceSlot);
    setMoveSourceSlot(null);
    if (moveSourceSlot === slot) return;
    if (source) actions?.onMove(moveSourceSlot, slot, amount(source));
    setSplitHalf(false);
  }

  function handleQuickMove(item: InventorySlotItem) {
    const firstEmpty = Array.from(
      { length: inventory.capacity },
      (_, idx) => idx,
    ).find((idx) => idx !== selectedSlot && !itemBySlot.has(idx));
    const dest =
      firstEmpty ?? (selectedSlot + 1) % Math.max(1, inventory.capacity);
    actions?.onMove(selectedSlot, dest, amount(item));
  }

  function dropOnEquip(slotName: EquipmentSlotName) {
    setDragOverKey(null);
    setDragPayload(null);
    if (!dragPayload || !actions) return;
    const dropped = dragPayload.kind === "bag" ? dragPayload.item : itemById(inventory.equipment[dragPayload.slotName]);
    if (!dropped) return;
    const def = ITEM_DEFINITIONS[dropped.definitionId];
    if (!canEquipInSlot(def, slotName)) {
      setLocalTip(`${def.name} belongs in ${def.equipmentSlot ? `the ${EQUIP_SLOT_META[def.equipmentSlot].label.toLowerCase()} slot` : "your bag"}.`);
      return;
    }
    setLocalTip(null);
    actions.onEquip(slotName, dropped.id);
  }

  function dropOnBag(slot: number) {
    setDragOverKey(null);
    setDragPayload(null);
    if (slot >= inventory.capacity || !dragPayload || !actions) return;
    if (dragPayload.kind === "equip") {
      actions.onEquip(dragPayload.slotName, null);
      return;
    }
    if (dragPayload.slot === slot) return;
    const target = itemBySlot.get(slot), dragged = dragPayload.item;
    if (
      target &&
      actions.onCombine &&
      upgradeStepForItem(ITEM_DEFINITIONS[target.definitionId]) > 0 &&
      dragged.definitionId === target.definitionId &&
      (dragged.upgradeLevel ?? 1) === (target.upgradeLevel ?? 1)
    )
      actions.onCombine(target.id, dragged.id);
    else actions.onMove(dragPayload.slot, slot, amount(dragged));
    setSplitHalf(false);
  }

  /** What a bag slot and an equipment slot share as a place to drop an item on. */
  const dropTarget = (key: string, onDrop: () => void) => ({
    onDragOver: (event: React.DragEvent) => {
      if (!dragPayload || !actions) return;
      event.preventDefault();
      setDragOverKey(key);
    },
    onDragLeave: () => setDragOverKey((over) => (over === key ? null : over)),
    onDrop: (event: React.DragEvent) => {
      event.preventDefault();
      onDrop();
    },
  });
  const startDrag = (payload: NonNullable<typeof dragPayload>) => {
    hideHover();
    setLocalTip(null);
    setDragPayload(payload);
  };
  const endDrag = () => {
    setDragPayload(null);
    setDragOverKey(null);
  };

  const renderEquipSlot = (slotName: EquipmentSlotName) => {
    const { label, ghost } = EQUIP_SLOT_META[slotName];
    const stack = itemById(inventory.equipment[slotName]);
    const def = stack ? ITEM_DEFINITIONS[stack.definitionId] : null;
    const over = dragOverKey === `equip:${slotName}` ? "over" : "";
    return (
      <div key={slotName} className={`inv-gear gear-${slotName}`} {...dropTarget(`equip:${slotName}`, () => dropOnEquip(slotName))}>
        {stack && def ? (
          <button
            type="button"
            className={`inv-tile rarity-${def.rarity} ${over} ${selectedItem === stack ? "selected" : ""}`}
            aria-label={`${label}: ${def.name}`}
            aria-pressed={selectedItem === stack}
            draggable={idle}
            onDragStart={() => startDrag({ kind: "equip", slotName })}
            onDragEnd={endDrag}
            {...hoverTip(def, stack.upgradeLevel)}
            onClick={() => {
              setMoveSourceSlot(null);
              setSelectedSlot(stack.slot);
              details.current?.scrollIntoView({ block: "nearest" });
            }}
            onDoubleClick={() => idle && actions?.onEquip(slotName, null)}
          >
            <ItemArtwork id={stack.definitionId} />
          </button>
        ) : (
          <span className={`inv-tile empty ${over}`} role="img" aria-label={`${label}: empty`}>
            <ItemArtwork id={ghost} />
          </span>
        )}
        <span aria-hidden="true">{label}</span>
      </div>
    );
  };

  const renderBagSlot = (slot: number) => {
    const locked = slot >= inventory.capacity;
    const item = itemBySlot.get(slot);
    const def = item ? ITEM_DEFINITIONS[item.definitionId] : null;
    const equipped = !!item && equippedStackIds.has(item.id);
    const matchesFilter =
      bagFilter === "all" ||
      !def ||
      def.category === bagFilter ||
      (bagFilter === "material" && !["weapon", "armor", "consumable"].includes(def.category));
    const state = [
      def ? `rarity-${def.rarity}` : "empty",
      selectedSlot === slot && "selected",
      moveSourceSlot === slot && "moving",
      dragOverKey === `bag:${slot}` && "over",
      !matchesFilter && "dimmed",
    ].filter(Boolean).join(" ");
    return (
      <button
        key={slot}
        type="button"
        className={`inv-tile ${state}`}
        disabled={locked}
        tabIndex={selectedSlot === slot ? 0 : -1}
        aria-pressed={selectedSlot === slot}
        aria-label={`Slot ${slot + 1}: ${
          locked
            ? "locked, needs a larger bag"
            : item && def
              ? `${def.name}, ${itemKind(def)}${item.quantity > 1 ? `, ${item.quantity}` : ""}${equipped ? ", equipped" : ""}`
              : "empty"
        }`}
        draggable={!locked && !!item && idle}
        onDragStart={() => {
          if (!item) return;
          startDrag({ kind: "bag", slot, item });
          setSelectedSlot(slot);
        }}
        onDragEnd={endDrag}
        {...(locked ? {} : dropTarget(`bag:${slot}`, () => dropOnBag(slot)))}
        {...hoverTip(def, item?.upgradeLevel)}
        onClick={() => handleSlotActivate(slot)}
        onKeyDown={(event) => {
          const next = moveGridFocus(event);
          if (next !== null) setSelectedSlot(next);
        }}
      >
        {locked ? <Lock aria-hidden="true" /> : item && <ItemArtwork id={item.definitionId} />}
        {item && item.quantity > 1 && <span className="inv-count">{item.quantity}</span>}
        {equipped && <span className="inv-equipped"><Check size={12} strokeWidth={3} aria-hidden="true" /></span>}
      </button>
    );
  };

  const renderActions = (item: InventorySlotItem, def: ItemDefinition) => {
    const level = item.upgradeLevel ?? 1;
    const wornIn = (Object.keys(inventory.equipment) as EquipmentSlotName[]).find((slot) => inventory.equipment[slot] === item.id);
    const fits = (Object.keys(EQUIP_SLOT_META) as EquipmentSlotName[]).filter((slot) => slot !== wornIn && canEquipInSlot(def, slot));
    const equipLabel = (slot: EquipmentSlotName) =>
      slot !== "weapon" && slot !== "offhand" ? "Equip" : `${wornIn ? "Move to" : "Equip in"} ${EQUIP_SLOT_META[slot].label.toLowerCase()}`;
    const heals = def.category === "consumable" && def.stats.healHp > 0;
    const step = upgradeStepForItem(def);
    const partner = step > 0 && actions?.onCombine
      ? inventory.items.find((other) => other.id !== item.id && other.definitionId === item.definitionId && (other.upgradeLevel ?? 1) === level)
      : null;
    // One main action: use it, take it off, or put it on. Everything else is quiet.
    const others = heals || wornIn ? fits : fits.slice(1);
    return (
      <div className="inv-actions">
        {heals ? (
          <button type="button" className="button button-primary" disabled={!idle || vitals.hp >= vitals.maxHp} onClick={() => actions?.onConsume(item.id)}>
            {vitals.hp >= vitals.maxHp ? "Health is full" : `Use, +${def.stats.healHp} health`}
          </button>
        ) : wornIn ? (
          <button type="button" className="button button-primary" disabled={!idle} onClick={() => actions?.onEquip(wornIn, null)}>
            Unequip
          </button>
        ) : fits.length > 0 && (
          <button type="button" className="button button-primary" disabled={!idle} onClick={() => actions?.onEquip(fits[0], item.id)}>
            {equipLabel(fits[0])}
          </button>
        )}
        {others.map((slot) => (
          <button key={slot} type="button" className="button button-secondary wide" disabled={!idle} onClick={() => actions?.onEquip(slot, item.id)}>
            {equipLabel(slot)}
          </button>
        ))}
        {partner && (
          <button type="button" className="button button-secondary wide" disabled={!idle} onClick={() => actions?.onCombine?.(item.id, partner.id)}>
            Combine to level {level + 1}, +{step} {def.stats.attack > 0 ? "attack" : "defense"}
          </button>
        )}
        {item.quantity > 1 && (
          <label>
            <input type="checkbox" checked={splitHalf} onChange={(event) => setSplitHalf(event.target.checked)} />
            Move or drop only half ({Math.floor(item.quantity / 2)})
          </label>
        )}
        <button
          type="button"
          className="button button-secondary"
          aria-pressed={moveSourceSlot === selectedSlot}
          disabled={!idle}
          onClick={() => setMoveSourceSlot(moveSourceSlot === selectedSlot ? null : selectedSlot)}
        >
          {moveSourceSlot === selectedSlot ? "Cancel move" : "Move to slot"}
        </button>
        <button type="button" className="button button-secondary" disabled={!idle} onClick={() => handleQuickMove(item)}>
          Quick move
        </button>
        {moveSourceSlot === selectedSlot && <p role="status">Choose the slot to move it to.</p>}
        {actions?.onDrop && (
          <button
            type="button"
            className="button inv-drop"
            disabled={!idle}
            onClick={() => {
              actions.onDrop?.(item.id, amount(item));
              setSplitHalf(false);
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
            Drop on ground{item.quantity > 1 ? ` (${amount(item)})` : ""}
          </button>
        )}
      </div>
    );
  };

  const renderBag = () => {
    const { attack, defense, healthBonus = 0, staminaBonus = 0 } = inventory.stats;
    const selectedDef = selectedItem && ITEM_DEFINITIONS[selectedItem.definitionId];
    const wornStack = selectedDef?.equipmentSlot ? itemById(inventory.equipment[selectedDef.equipmentSlot]) : undefined;
    const worn = wornStack && wornStack !== selectedItem
      ? { def: ITEM_DEFINITIONS[wornStack.definitionId], level: wornStack.upgradeLevel ?? 1 }
      : null;
    return (
      <>
        <section className="inv-hero" aria-label="Equipment">
          <div className="inv-stage">
            <CharacterPreview appearance={appearance} equipment={inventory.publicEquipment} framed />
            {(["helmet", "chest", "weapon", "offhand", "pants", "bag"] as const).map(renderEquipSlot)}
          </div>
          <dl className="inv-totals">
            <div><dt><Swords size={16} aria-hidden="true" /> Attack</dt><dd>{attack}</dd></div>
            <div><dt><Shield size={16} aria-hidden="true" /> Defense</dt><dd>{defense}</dd></div>
            {([
              ["health", "Health", vitals.hp, vitals.maxHp],
              ["stamina", "Stamina", vitals.stamina, vitals.maxStamina],
              ["energy", "Energy", vitals.energy, vitals.maxEnergy],
            ] as const).map(([kind, label, value, max]) => (
              <div key={kind} className={`inv-vital ${kind}`}>
                <dt>{label}</dt>
                <dd>
                  {Math.round(value)}<small> / {max}</small>
                  <i aria-hidden="true"><b style={{ width: `${Math.min(100, (value / Math.max(1, max)) * 100)}%` }} /></i>
                </dd>
              </div>
            ))}
          </dl>
          {(healthBonus > 0 || staminaBonus > 0) && (
            <p className="inv-bonus">Your gear adds {healthBonus} health and {staminaBonus} stamina.</p>
          )}
        </section>

        <section className="inv-main" aria-label="Bag">
          <div className="inv-tools" role="group" aria-label="Show">
            {FILTERS.map(([key, label]) => (
              <button key={key} type="button" className="inv-chip" aria-pressed={bagFilter === key} onClick={() => setBagFilter(key)}>
                {label}
              </button>
            ))}
          </div>
          <div ref={bagGrid} className="inv-grid" role="group" aria-label="Bag slots">
            {Array.from({ length: visibleSlots(inventory) }, (_, slot) => renderBagSlot(slot))}
          </div>
        </section>

        <aside ref={details} className="inv-details" aria-label="Item details">
          {selectedItem && selectedDef ? (
            <>
              <ItemSummary def={selectedDef} level={selectedItem.upgradeLevel ?? 1} quantity={selectedItem.quantity} worn={worn} />
              {renderActions(selectedItem, selectedDef)}
            </>
          ) : (
            <div className="inv-blank">
              <Backpack size={32} strokeWidth={1.5} aria-hidden="true" />
              <h3>Empty slot</h3>
              <p>Select an item to see what it does. Drag it onto a gear slot to equip it.</p>
            </div>
          )}
        </aside>
      </>
    );
  };

  const paintCell = (index: number, value: ItemId | null) =>
    setCraftCells((cells) => cells.map((cell, i) => (i === index ? value : cell)));

  const renderCraft = () => (
    <>
      <section className="inv-recipes" aria-label="Recipes">
        {CRAFTING_RECIPES.map((recipe) => {
          const needs = getRecipeIngredients(recipe), ready = canAfford(needs), def = ITEM_DEFINITIONS[recipe.outputId];
          return (
            <button
              key={recipe.id}
              type="button"
              aria-pressed={matchedRecipe?.id === recipe.id}
              aria-label={`${def.name}, needs ${Object.entries(needs).map(([id, quantity]) => `${quantity} ${ITEM_DEFINITIONS[id as ItemId].name}`).join(", ")}, ${ready ? "ready" : "missing materials"}`}
              onClick={() => {
                setCraftCells(buildPatternGrid(recipe));
                details.current?.scrollIntoView({ block: "nearest" });
              }}
              {...hoverTip(def)}
            >
              <span className={`inv-tile rarity-${def.rarity}`}><ItemArtwork id={recipe.outputId} /></span>
              <span className="inv-recipe-text">
                <strong>{def.name}</strong>
                <span>
                  {Object.entries(needs).map(([id, quantity]) => (
                    <span key={id}><ItemArtwork id={id as ItemId} />{quantity}</span>
                  ))}
                </span>
              </span>
              {ready && <span className="inv-ready"><Check size={12} strokeWidth={3} aria-hidden="true" /> Ready</span>}
            </button>
          );
        })}
      </section>

      <section className="inv-main" aria-label="Crafting grid">
        <div className="inv-tools" role="group" aria-label="Material to place">
          {BRUSHES.map((id) => (
            <button
              key={id}
              type="button"
              className="inv-chip"
              aria-pressed={brushItem === id}
              aria-label={`${ITEM_DEFINITIONS[id].name}, you have ${itemCounts[id] ?? 0}`}
              title={ITEM_DEFINITIONS[id].name}
              onClick={() => setBrushItem(id)}
            >
              <ItemArtwork id={id} />
              {itemCounts[id] ?? 0}
            </button>
          ))}
          <button type="button" className="inv-chip" onClick={() => setCraftCells(emptyGrid())}>
            <Eraser size={16} aria-hidden="true" /> Clear
          </button>
        </div>
        <div className="inv-craft-grid" role="group" aria-label="8 by 8 crafting grid">
          {craftCells.map((cell, index) => (
            <button
              key={index}
              type="button"
              className={`inv-tile ${cell ? "" : "empty"}`}
              tabIndex={craftFocus === index ? 0 : -1}
              aria-label={`Row ${Math.floor(index / 8) + 1}, column ${(index % 8) + 1}: ${cell ? ITEM_DEFINITIONS[cell].name : "empty"}`}
              onFocus={() => setCraftFocus(index)}
              onKeyDown={moveGridFocus}
              onClick={() => paintCell(index, cell === brushItem ? null : brushItem)}
              onContextMenu={(event) => {
                event.preventDefault();
                paintCell(index, null);
              }}
            >
              {cell && <ItemArtwork id={cell} />}
            </button>
          ))}
        </div>
      </section>

      <aside ref={details} className="inv-details" aria-label="Result">
        {matchedRecipe ? (
          <>
            <ItemSummary def={ITEM_DEFINITIONS[matchedRecipe.outputId]} level={1} />
            <ul className="inv-needs" aria-label="Materials">
              {Object.entries(matchedIngredients).map(([id, quantity]) => {
                const owned = itemCounts[id as ItemId] ?? 0, enough = owned >= quantity;
                return (
                  <li key={id}>
                    <ItemArtwork id={id as ItemId} />
                    <span>{ITEM_DEFINITIONS[id as ItemId].name}</span>
                    <span className={enough ? "better" : "worse"}>
                      {owned} / {quantity}
                      {enough ? <Check size={14} aria-label="enough" /> : <X size={14} aria-label="not enough" />}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="inv-actions">
              <button type="button" className="button button-primary" disabled={!idle || !canAffordMatched} onClick={() => actions?.onCraft(craftCells)}>
                {canAffordMatched ? `Craft${matchedRecipe.outputQuantity > 1 ? ` ${matchedRecipe.outputQuantity}` : ""}` : "Missing materials"}
              </button>
            </div>
          </>
        ) : (
          <div className="inv-blank">
            <Hammer size={32} strokeWidth={1.5} aria-hidden="true" />
            <h3>{craftCells.some(Boolean) ? "No recipe matches" : "Nothing to craft yet"}</h3>
            <p>Pick a recipe to fill the grid, or place materials yourself.</p>
          </div>
        )}
      </aside>
    </>
  );

  const full = inventory.items.length >= inventory.capacity;
  const message = localTip ?? notice?.text ?? (full && tab === "bag" ? "Your bag is full. Craft a larger bag or free a slot." : null);
  return (
    <Modal title="Inventory" className={`inventory ${onClose ? "" : "no-close"}`} onClose={() => onClose?.()}>
      <div className="inv-bar">
        <div className="inv-tabs" role="group" aria-label="Page">
          <button type="button" aria-pressed={tab === "bag"} onClick={() => setTab("bag")}>
            <Backpack size={16} aria-hidden="true" /> Bag
          </button>
          <button type="button" aria-pressed={tab === "craft"} onClick={() => setTab("craft")}>
            <Hammer size={16} aria-hidden="true" /> Craft
          </button>
        </div>
        {message && <Notice kind={!localTip && notice ? notice.kind : "info"}>{message}</Notice>}
        <div className="inv-meta">
          {inventory.locked && <span><Lock size={16} aria-hidden="true" /> Locked</span>}
          <span aria-label={`${inventory.items.length} of ${inventory.capacity} slots used`}>
            <Backpack size={16} aria-hidden="true" /> {inventory.items.length} / {inventory.capacity}
          </span>
          {inventory.shadow !== undefined && (
            <span aria-label={`${inventory.shadow} Shadow`}>
              <Coins size={16} aria-hidden="true" /> {inventory.shadow} <em>Shadow</em>
            </span>
          )}
        </div>
      </div>
      <div key={tab} className="inv-body">{tab === "bag" ? renderBag() : renderCraft()}</div>
      {hovered && (
        <div role="tooltip" className="inv-tip" style={hovered.style}>
          <ItemSummary def={hovered.def} level={hovered.level} />
        </div>
      )}
    </Modal>
  );
}
