import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ArrowDown,
  ArrowUp,
  Backpack,
  Check,
  Coins,
  Eraser,
  Hammer,
  Lock,
  Shield,
  Swords,
  Trash2,
  X,
} from "lucide-react";
import {
  CRAFTING_CELL_COUNT,
  canEquipInSlot,
  CRAFTING_RECIPES,
  DEFAULT_APPEARANCE,
  ITEM_DEFINITIONS,
  buildPatternGrid,
  getRecipeIngredients,
  matchCraftingGrid,
  upgradeStepForItem,
  type Appearance,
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
import { ItemArtwork } from "./item-artwork";

export { ItemArtwork };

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
  outfit: { label: "Clothes", ghost: "clothes_waistcoat" },
};
const CATEGORY_LABEL: Record<ItemCategory, string> = {
  resource: "material", weapon: "weapon", armor: "armor", consumable: "consumable", bag: "bag", instrument: "instrument", clothes: "clothes",
};
const FILTERS = [
  ["all", "All"], ["weapon", "Weapons"], ["armor", "Armor"], ["clothes", "Clothes"], ["consumable", "Consumables"], ["material", "Materials"],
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
      (bagFilter === "material" && !["weapon", "armor", "clothes", "consumable"].includes(def.category));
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
            {(["helmet", "chest", "weapon", "offhand", "pants", "bag", "outfit"] as const).map(renderEquipSlot)}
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
