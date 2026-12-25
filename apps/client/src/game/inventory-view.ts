import { effectiveItemStats, equipmentVitalBonus, upgradeStepForItem, type InventorySnapshot, type ItemDefinition } from "@clash/shared";

export interface StatRow { label: string; value: number; delta: number | null }
type Piece = { def: ItemDefinition; level: number };

function stats({ def, level }: Piece) {
  const { attack, defense } = effectiveItemStats(def, level), vital = equipmentVitalBonus(def, level);
  return { Attack: attack, Defense: defense, Health: vital.health, Stamina: vital.stamina, Heals: def.stats.healHp, "Bag slots": def.stats.bagSlots ?? 0 };
}
/** What an item gives, with the difference to the worn piece it would replace (null when there is none). */
export function statRows(def: ItemDefinition, level = 1, worn?: Piece | null): StatRow[] {
  const mine = stats({ def, level }), other = worn ? stats(worn) : null;
  const rows: StatRow[] = (Object.keys(mine) as (keyof typeof mine)[])
    .map((label) => ({ label, value: mine[label], delta: other && mine[label] - other[label] }))
    .filter((row) => row.value > 0 || !!row.delta);
  const step = upgradeStepForItem(def);
  return step ? [...rows, { label: "Per level", value: step, delta: null }] : rows;
}

/** Slots worth drawing: the 24 basic ones, then whole blocks so that a 999 slot bag always shows at least 24 beyond its last item. */
export function visibleSlots({ capacity, items }: Pick<InventorySnapshot, "capacity" | "items">) {
  const last = Math.max(-1, ...items.map((item) => item.slot));
  return Math.max(24, Math.min(capacity, Math.ceil((last + 25) / 24) * 24));
}

/** The square an arrow key goes to, or null at the edge. */
export function arrowTarget(key: string, index: number, columns: number, count: number) {
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[key];
  const next = index + (step ?? 0);
  return step && next >= 0 && next < count ? next : null;
}
