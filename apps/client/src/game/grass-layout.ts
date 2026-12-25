import { biomeMix, BUILDINGS, BUILD_PROJECTS, CAMP_LAYOUT, DECOR, DISTRICTS, FARM, HOUSES, onHubRoad, propBox, ROCKS, TREES, toWorld, WORLD_HALF, WORLD_SHOPS } from "@clash/shared";

export const GRASS_CELL = 8;
export const GRASS_SETTINGS = {
  low: { ring: 4, perCell: 40, blades: 2, fade: 28 },
  medium: { ring: 5, perCell: 104, blades: 4, fade: 36 },
  high: { ring: 6, perCell: 192, blades: 7, fade: 44 },
} as const;
export const DISTANT_GRASS_SETTINGS = {
  low: { ring: 3, perCell: 64, blades: 2, fade: 110, cell: 48 },
  medium: { ring: 4, perCell: 224, blades: 2, fade: 155, cell: 48 },
  high: { ring: 5, perCell: 384, blades: 2, fade: 210, cell: 48 },
} as const;
export const grassRandom = (n: number) => {
  let value = n | 0;
  value = Math.imul(value ^ value >>> 16, 0x45d9f3b);
  value = Math.imul(value ^ value >>> 16, 0x45d9f3b);
  return ((value ^ value >>> 16) >>> 0) / 4294967296;
};
const distanceSquared = (x: number, z: number, cx: number, cz: number) => (x - cx) ** 2 + (z - cz) ** 2;
const exteriorProps = BUILDINGS.flatMap((building) => building.props.filter((p) =>
  (p.floor ?? 0) === 0 && (p.y ?? 0) < 0.1 && p.solid !== false &&
  (p.x - p.w / 2 < building.foot.x0 || p.x + p.w / 2 > building.foot.x1 ||
    p.z - p.d / 2 < building.foot.z0 || p.z + p.d / 2 > building.foot.z1),
).map((p) => toWorld(building, propBox(building, p))));
const fields = FARM.fields;

// Spatial hash grid for O(1) grass obstacle exclusion — preserves exact deterministic rules
// while eliminating the O(N) scan over all buildings/trees/rocks/props per candidate blade.
type Exclusion =
  | { kind: "box"; x0: number; x1: number; z0: number; z1: number }
  | { kind: "circle"; x: number; z: number; r2: number };
const GRID_CELL = 16;
const exclusionGrid = new Map<number, Exclusion[]>();
const gridKey = (gx: number, gz: number) => ((gx + 2048) << 12) | (gz + 2048);
function indexExclusion(ex: Exclusion, x0: number, x1: number, z0: number, z1: number) {
  const gx0 = Math.floor(x0 / GRID_CELL), gx1 = Math.floor(x1 / GRID_CELL);
  const gz0 = Math.floor(z0 / GRID_CELL), gz1 = Math.floor(z1 / GRID_CELL);
  for (let gx = gx0; gx <= gx1; gx++)
    for (let gz = gz0; gz <= gz1; gz++) {
      const k = gridKey(gx, gz);
      let bucket = exclusionGrid.get(k);
      if (!bucket) exclusionGrid.set(k, (bucket = []));
      bucket.push(ex);
    }
}
const addBox = (x0: number, x1: number, z0: number, z1: number) =>
  indexExclusion({ kind: "box", x0, x1, z0, z1 }, x0, x1, z0, z1);
const addCircle = (x: number, z: number, r: number) =>
  indexExclusion({ kind: "circle", x, z, r2: r * r }, x - r, x + r, z - r, z + r);

addCircle(DECOR.campfire[0], DECOR.campfire[1], 3.2);
addCircle(0, -44, 3.6);
addBox(DECOR.waterfall[0] - 5.6, DECOR.waterfall[0] + 5.6, DECOR.waterfall[1] - 4, DECOR.waterfall[1] + 10.2); // plunge pool
addCircle(DECOR.windmill[0], DECOR.windmill[1], 3);
for (const h of HOUSES) addBox(h.x - h.width / 2 - 0.35, h.x + h.width / 2 + 0.35, h.z - h.depth / 2 - 0.35, h.z + h.depth / 2 + 0.35);
for (const p of exteriorProps) addBox(p.x - p.w / 2 - 0.2, p.x + p.w / 2 + 0.2, p.z - p.d / 2 - 0.2, p.z + p.d / 2 + 0.2);
for (const s of DECOR.stalls) addCircle(s[0], s[1], 2.6);
for (const c of DECOR.crates) addCircle(c[0], c[1], 1.6);
for (const f of fields) addBox(f.x0 - 0.3, f.x1 + 0.3, f.z0 - 0.3, f.z1 + 0.3);
for (const p of BUILD_PROJECTS) addBox(p.x - 4.5, p.x + 4.5, p.z - 4, p.z + 4);
for (const s of WORLD_SHOPS) addBox(s.x - 2.4, s.x + 2.4, s.z - 1.5 - 2, s.z - 1.5 + 2);
for (const r of ROCKS) addCircle(r[0], r[2], r[3] * 0.8);
for (const t of TREES) addCircle(t[0], t[1], t[2] * 0.45);
for (const d of DISTRICTS) {
  addCircle(d.x, d.z, d.kind === "arena" ? 23.4 : 12.4);
  if (d.kind === "camp") {
    for (const tent of CAMP_LAYOUT.tents) {
      const tx = d.x + tent.x, tz = d.z + tent.z;
      addBox(tx - CAMP_LAYOUT.tent.width / 2 - 0.4, tx + CAMP_LAYOUT.tent.width / 2 + 0.4, tz - CAMP_LAYOUT.tent.depth / 2 - 0.4, tz + CAMP_LAYOUT.tent.depth / 2 + 0.4);
    }
  }
}

export function grassAllowed(x: number, z: number) {
  if (Math.abs(x) > WORLD_HALF - 1 || Math.abs(z) > WORLD_HALF - 1 || (z > -35 && z < -23) || onHubRoad(x, z, 3.1)) return false;
  const biome = biomeMix(x, z);
  if (biome.outer * biome.ns > 0.45) return false; // no grass on desert sand or tundra snow
  const bucket = exclusionGrid.get(gridKey(Math.floor(x / GRID_CELL), Math.floor(z / GRID_CELL)));
  if (bucket) {
    for (let i = 0; i < bucket.length; i++) {
      const ex = bucket[i]!;
      if (ex.kind === "box") {
        if (x > ex.x0 && x < ex.x1 && z > ex.z0 && z < ex.z1) return false;
      } else if (distanceSquared(x, z, ex.x, ex.z) < ex.r2) {
        return false;
      }
    }
  }
  return true;
}
export interface GrassSample { x: number; z: number; scale: number; height: number; yaw: number; tint: number }
const sampleCache = new Map<string, GrassSample[]>();
const SAMPLE_CACHE_LIMIT = 320;
export function grassCellSamples(gx: number, gz: number, count: number, cellSize = GRASS_CELL): GrassSample[] {
  const cacheKey = `${gx},${gz},${count},${cellSize}`;
  const hit = sampleCache.get(cacheKey);
  if (hit) return hit;
  const samples: GrassSample[] = [];
  const seed = gx * 73856093 + gz * 19349663;
  for (let i = 0; i < count * 3 && samples.length < count; i++) {
    const n = seed + i * 17;
    const x = (gx + grassRandom(n + 1)) * cellSize, z = (gz + grassRandom(n + 2)) * cellSize;
    if (!grassAllowed(x, z)) continue;
    samples.push({ x, z, scale: 0.8 + grassRandom(n + 3) * 0.45, height: 0.7 + grassRandom(n + 4) * 0.65,
      yaw: grassRandom(n + 5) * Math.PI * 2, tint: grassRandom(n + 6) });
  }
  if (sampleCache.size >= SAMPLE_CACHE_LIMIT) {
    const oldest = sampleCache.keys().next().value;
    if (oldest !== undefined) sampleCache.delete(oldest);
  }
  sampleCache.set(cacheKey, samples);
  return samples;
}
export function grassPatchSlots(x: number, z: number, ring: number, cellSize = GRASS_CELL) {
  const width = ring * 2 + 1, cx = Math.floor(x / cellSize), cz = Math.floor(z / cellSize);
  const wrap = (n: number) => (n % width + width) % width;
  const patches = [];
  for (let gx = cx - ring; gx <= cx + ring; gx++) for (let gz = cz - ring; gz <= cz + ring; gz++)
    patches.push({ gx, gz, slot: wrap(gx) * width + wrap(gz), key: `${gx},${gz}` });
  return patches;
}
