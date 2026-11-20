import type { ItemId } from "./inventory.ts";

export const ARTISAN_GEAR_IDS = [
  "quickstep_knife", "reedsteel_glaive", "hearthbreaker_maul", "galeweave_bow", "stormglass_scepter",
  "hearthsong_lute", "wayfarer_flute", "ironbeat_drum",
] as const;
export type ArtisanGearId = (typeof ARTISAN_GEAR_IDS)[number];

type WeaponAbility = { range: number; cooldownMs: number; contactMs: number; minimumDot: number; guardPressure?: number; projectile?: { kind: "arrow" | "bolt"; speed: number; stamina: number } };
const weapons: Partial<Record<ItemId, WeaponAbility>> = {
  quickstep_knife: { range: 2.15, cooldownMs: 420, contactMs: 115, minimumDot: 0.25 },
  reedsteel_glaive: { range: 4.6, cooldownMs: 790, contactMs: 225, minimumDot: 0.63 },
  hearthbreaker_maul: { range: 3.1, cooldownMs: 1150, contactMs: 320, minimumDot: 0.25, guardPressure: 1.6 },
  galeweave_bow: { range: 16, cooldownMs: 1000, contactMs: 290, minimumDot: 0.88, projectile: { kind: "arrow", speed: 24, stamina: 10 } },
  stormglass_scepter: { range: 12, cooldownMs: 1250, contactMs: 330, minimumDot: 0.84, projectile: { kind: "bolt", speed: 18, stamina: 16 } },
};
export const weaponAbility = (id: ItemId | null | undefined) => id ? weapons[id] : undefined;

type InstrumentAbility = { cooldownMs: number; color: string; radius: number; health?: number; stamina?: number; ward?: { reduction: number; durationMs: number } };
const instruments: Partial<Record<ItemId, InstrumentAbility>> = {
  hearthsong_lute: { cooldownMs: 16_000, radius: 6, color: "#9fe8a0", health: 18 },
  wayfarer_flute: { cooldownMs: 12_000, radius: 6, color: "#97dcec", stamina: 24 },
  ironbeat_drum: { cooldownMs: 18_000, radius: 6, color: "#e9bb7c", ward: { reduction: 0.25, durationMs: 6000 } },
};
export const instrumentAbility = (id: ItemId | null | undefined) => id ? instruments[id] : undefined;
export const isArtisanGear = (id: ItemId | null | undefined): id is ArtisanGearId => ARTISAN_GEAR_IDS.some((gear) => gear === id);
export interface PerformanceCue { sourceId: string; itemId: ItemId; x: number; y: number; z: number; at: number }
