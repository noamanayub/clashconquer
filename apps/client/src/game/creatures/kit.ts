import { Color, MeshStandardMaterial } from "three";
import { useRef } from "react";
import type { NpcState } from "@clash/shared";


export function seedFromId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// ============================================================================
// Hit Flash & Shared Material Helpers
// ============================================================================

const FLASH_COLOR = new Color("#ff5028");

const TEMP_COLOR = new Color();

export function useHitAndDeath(hit: boolean, dead: boolean, reduced: boolean) {
  const hitFlash = useRef(0);
  const deadT = useRef(dead ? 1 : 0);
  const prevHit = useRef(false);

  if (hit && !prevHit.current) {
    hitFlash.current = 1;
  }
  prevHit.current = hit;

  return {
    hitFlash,
    deadT,
    step(dt: number) {
      if (hit) hitFlash.current = Math.max(hitFlash.current, 0.85);
      hitFlash.current *= Math.exp(-Math.min(dt, 0.1) * 9);
      if (hitFlash.current < 0.01) hitFlash.current = 0;

      const targetDead = dead ? 1 : 0;
      if (reduced) {
        deadT.current = targetDead;
      } else {
        const rate = dead ? 3.2 : 6;
        deadT.current += (targetDead - deadT.current) * (1 - Math.exp(-Math.min(dt, 0.1) * rate));
      }
    },
  };
}

export function applyEmissiveFlash(
  mat: MeshStandardMaterial,
  baseHex: string,
  baseIntensity: number,
  flash: number,
  deadT: number,
): void {
  const alive = 1 - clamp01(deadT);
  if (flash > 0.01) {
    TEMP_COLOR.set(baseHex).lerp(FLASH_COLOR, flash);
    mat.emissive.copy(TEMP_COLOR);
    mat.emissiveIntensity = baseIntensity * alive + flash * 1.45;
  } else {
    mat.emissive.set(baseHex);
    mat.emissiveIntensity = baseIntensity * alive;
  }
}

export interface CreatureProps {
  npc: NpcState;
  moving: boolean;
  attacking: boolean;
  hit: boolean;
  dead: boolean;
  reduced: boolean;
}
