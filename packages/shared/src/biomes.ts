import { BUILDINGS } from "./buildings.ts";
import { biomeAt, DISTRICTS, onHubRoad, WORLD_HALF, type Biome } from "./hub.ts";
import { BIOME_SETTLEMENTS } from "./biome-settlements.ts";

export type BiomePropKind = "pine" | "snowpine" | "oak" | "cactus" | "boulder" | "deadbush";
export interface BiomeProp { kind: BiomePropKind; biome: Biome; x: number; z: number; scale: number; yaw: number }

const hash = (n: number) => { const s = Math.sin(n * 91.3458 + 12.9898) * 43758.5453; return s - Math.floor(s); };
// cumulative chance per 9 m cell of each prop in each biome
const TABLE: Record<Exclude<Biome, "meadow">, [BiomePropKind, number][]> = {
  forest: [["pine", 0.34], ["oak", 0.58], ["boulder", 0.62], ["deadbush", 0.66]],
  snow: [["snowpine", 0.3], ["boulder", 0.37]],
  desert: [["cactus", 0.07], ["deadbush", 0.12], ["boulder", 0.16]],
  highlands: [["boulder", 0.1], ["pine", 0.15], ["oak", 0.2], ["deadbush", 0.24]],
};
export const BIOME_CELL = 9;
const nearBuilding = (x: number, z: number, margin = 4.5) =>
  BUILDINGS.some((d) => {
    const c = Math.round(Math.cos(d.yaw)), s = Math.round(Math.sin(d.yaw));
    const dx = x - d.x, dz = z - d.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    return lx > d.foot.x0 - margin && lx < d.foot.x1 + margin &&
           lz > d.foot.z0 - margin && lz < d.foot.z1 + margin;
  });
/** Deterministic wilderness scatter (jittered grid), shared by the renderer and both physics worlds. */
export const BIOME_PROPS: readonly BiomeProp[] = (() => {
  const props: BiomeProp[] = [], n = Math.floor(WORLD_HALF / BIOME_CELL);
  for (let gx = -n; gx < n; gx++) for (let gz = -n; gz < n; gz++) {
    const seed = (gx + 200) * 1013 + (gz + 200) * 7;
    const x = (gx + 0.15 + hash(seed) * 0.7) * BIOME_CELL, z = (gz + 0.15 + hash(seed + 1) * 0.7) * BIOME_CELL;
    if (Math.abs(x) > WORLD_HALF - 6 || Math.abs(z) > WORLD_HALF - 6) continue;
    const biome = biomeAt(x, z);
    if (biome === "meadow" || onHubRoad(x, z, 7) || (z > -42 && z < -16)) continue;
    if (DISTRICTS.some((d) => Math.hypot(x - d.x, z - d.z) < 32)) continue;
    if (BIOME_SETTLEMENTS.some((s) => Math.hypot(x - s.x, z - s.z) < s.radius + 4)) continue;
    if (nearBuilding(x, z)) continue;
    const roll = hash(seed + 2), kind = TABLE[biome].find(([, p]) => roll < p)?.[0];
    if (kind) props.push({ kind, biome, x, z, scale: 0.75 + hash(seed + 3) * 0.6, yaw: hash(seed + 4) * Math.PI * 2 });
  }
  return props;
})();
/** solid part of each prop (bushes are walk-through) as [centre y, width, height] at scale 1 */
const SOLID: Partial<Record<BiomePropKind, [number, number, number]>> = {
  pine: [2, 0.7, 4], snowpine: [2, 0.7, 4], oak: [2, 0.75, 4], cactus: [1.6, 0.8, 3.2], boulder: [0.8, 2.4, 1.6],
};
export const BIOME_OBSTACLES = BIOME_PROPS.flatMap((p, i) => {
  const s = SOLID[p.kind];
  return s ? [{
    id: `biome-${p.kind}-${i}`,
    position: [p.x, s[0] * p.scale, p.z] as [number, number, number],
    size: [s[1] * p.scale, s[2] * p.scale, s[1] * p.scale] as [number, number, number],
  }] : [];
});
