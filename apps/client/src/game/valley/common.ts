import { Vector3 } from "three";
import { DUNGEON_GATE_MONSTER_VALLEY, MONSTER_VALLEY_REGIONS, MONSTER_VALLEY_STRUCTURES, WORLD_HALF } from "@clash/shared";

export type Quality = "low" | "medium" | "high";

export const SUN_DIR = new Vector3(-0.48, 0.36, -0.8).normalize();

// Deterministic PRNG for repeatable instanced scatter.
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Distance from point (px, pz) to line segment (ax, az)-(bx, bz).
function segmentDist2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export const REGION_BY_ID = new Map(MONSTER_VALLEY_REGIONS.map((r) => [r.id, r]));

const TRAIL_TARGETS = [
  REGION_BY_ID.get("elven_glade")!,
  REGION_BY_ID.get("goblin_warren")!,
  REGION_BY_ID.get("orc_stronghold")!,
  REGION_BY_ID.get("dragon_spire")!,
  REGION_BY_ID.get("deos_rift")!,
];

export function isClearForProp(x: number, z: number, pad: number): boolean {
  if (Math.abs(x) > WORLD_HALF - 20 || Math.abs(z) > WORLD_HALF - 20) return false;
  if (Math.hypot(x - DUNGEON_GATE_MONSTER_VALLEY.x, z - DUNGEON_GATE_MONSTER_VALLEY.z) < 26 + pad) {
    return false;
  }
  for (const t of TRAIL_TARGETS) {
    if (segmentDist2D(x, z, 0, 0, t.x, t.z) < 10 + pad) return false;
  }
  for (const s of MONSTER_VALLEY_STRUCTURES) {
    if (Math.hypot(x - s.x, z - s.z) < s.radius + 3.2 + pad) return false;
  }
  // Keep inner race plazas open for NPCs and boss arenas.
  const elf = REGION_BY_ID.get("elven_glade")!;
  if (Math.hypot(x - elf.x, z - elf.z) < 20) return false;
  const gob = REGION_BY_ID.get("goblin_warren")!;
  if (Math.hypot(x - gob.x, z - gob.z) < 18) return false;
  const orc = REGION_BY_ID.get("orc_stronghold")!;
  if (Math.hypot(x - orc.x, z - orc.z) < 26) return false;
  const drg = REGION_BY_ID.get("dragon_spire")!;
  if (Math.hypot(x - drg.x, z - drg.z) < 28) return false;
  const deo = REGION_BY_ID.get("deos_rift")!;
  if (Math.hypot(x - deo.x, z - deo.z) < 42) return false;
  return true;
}
