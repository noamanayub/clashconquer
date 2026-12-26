import type { NpcJob } from "./civic.ts";
import type { MonsterRace } from "./monster-valley.ts";

export type NpcWeapon = "staff" | "sword" | "club" | "spear" | "dagger" | "fists" | "throwing_knife";
export interface NpcCombatProfile {
  id: string; name: string; weapon: NpcWeapon; color: string;
  range: number; windupMs: number; cooldownMs: number; damage: number;
  projectileSpeed: number;
}
const profiles = {
  arcane: { id: "arcane_bolt", name: "Arcane Bolt", weapon: "staff", color: "#8ddfff", range: 16, windupMs: 650, cooldownMs: 1750, damage: 22, projectileSpeed: 14 },
  sword: { id: "sword_cleave", name: "Sword Cleave", weapon: "sword", color: "#dce8f1", range: 2.5, windupMs: 400, cooldownMs: 1300, damage: 18, projectileSpeed: 0 },
  baton: { id: "watch_baton", name: "Watchman's Strike", weapon: "club", color: "#dcad6e", range: 2.2, windupMs: 450, cooldownMs: 1300, damage: 18, projectileSpeed: 0 },
  spear: { id: "spear_thrust", name: "Sentinel's Thrust", weapon: "spear", color: "#c1d6e3", range: 3.8, windupMs: 600, cooldownMs: 1550, damage: 20, projectileSpeed: 0 },
  shiv: { id: "shiv_slash", name: "Shiv Slash", weapon: "dagger", color: "#d7bca0", range: 1.9, windupMs: 250, cooldownMs: 900, damage: 9, projectileSpeed: 0 },
  brawler: { id: "crusher_blow", name: "Crusher's Blow", weapon: "fists", color: "#dfaf79", range: 2, windupMs: 550, cooldownMs: 1500, damage: 14, projectileSpeed: 0 },
  knife: { id: "viper_knife", name: "Viper's Throw", weapon: "throwing_knife", color: "#b5d578", range: 8, windupMs: 450, cooldownMs: 1800, damage: 12, projectileSpeed: 13 },
  deo: { id: "magma_slam", name: "Magma Slam", weapon: "club", color: "#ff6a26", range: 4.5, windupMs: 750, cooldownMs: 1900, damage: 42, projectileSpeed: 0 },
  dragon: { id: "dragonfire", name: "Dragonfire Breath", weapon: "staff", color: "#ff5418", range: 18, windupMs: 800, cooldownMs: 2400, damage: 34, projectileSpeed: 14 },
  orc: { id: "ironjaw_cleave", name: "Ironjaw Cleave", weapon: "sword", color: "#d67a48", range: 3.1, windupMs: 550, cooldownMs: 1500, damage: 28, projectileSpeed: 0 },
  goblin_shaman: { id: "hex_bolt", name: "Hex Bolt", weapon: "staff", color: "#76e85c", range: 11, windupMs: 550, cooldownMs: 1900, damage: 16, projectileSpeed: 11 },
  goblin_raider: { id: "jagged_shank", name: "Jagged Shank", weapon: "dagger", color: "#9ee86f", range: 2.1, windupMs: 280, cooldownMs: 950, damage: 13, projectileSpeed: 0 },
  elf: { id: "sylvan_bolt", name: "Sylvan Bolt", weapon: "staff", color: "#7cf5d4", range: 14, windupMs: 520, cooldownMs: 1700, damage: 24, projectileSpeed: 15 },
} satisfies Record<string, NpcCombatProfile>;
export function npcCombatProfile(npc: { job: NpcJob; id?: string; tier?: number; race?: MonsterRace }): NpcCombatProfile | null {
  if (npc.race === "deo") return profiles.deo;
  if (npc.race === "dragon") return profiles.dragon;
  if (npc.race === "orc") return profiles.orc;
  if (npc.race === "goblin") return npc.job === "magician" ? profiles.goblin_shaman : profiles.goblin_raider;
  if (npc.race === "elf") return profiles.elf;
  if (npc.job === "magician") return profiles.arcane;
  if (npc.job === "warrior") return profiles.sword;
  if (npc.job === "jail_guard") return (npc.tier ?? 1) >= 3 ? profiles.spear : (npc.tier ?? 1) === 2 ? profiles.sword : profiles.baton;
  if (npc.job === "criminal") {
    if (npc.id === "chamber-brawler-3") return profiles.knife;
    if (npc.id === "chamber-brawler-1" || npc.id === "chamber-brawler-2") return profiles.brawler;
    return profiles.shiv;
  }
  return null;
}
export interface NpcAttackState {
  sequence: number; abilityId: string; targetId: string;
  startedAt: number; releasedAt: number; impactAt: number; finishedAt: number | null;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  outcome: "pending" | "hit" | "miss";
}
export function npcAttackProgress(attack: NpcAttackState, now: number) {
  const windup = Math.max(0, Math.min(1, (now - attack.startedAt) / Math.max(1, attack.releasedAt - attack.startedAt)));
  const flight = Math.max(0, Math.min(1, (now - attack.releasedAt) / Math.max(1, attack.impactAt - attack.releasedAt)));
  return { windup, flight };
}
export function segmentDistance(point: { x: number; y: number; z: number }, a: typeof point, b: typeof point) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy + (point.z - a.z) * dz) / Math.max(1e-8, dx * dx + dy * dy + dz * dz)));
  return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t, point.z - a.z - dz * t);
}
