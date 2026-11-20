import { biomeMix, BUILDINGS, BUILD_PROJECTS, CAMP_LAYOUT, CROP_PLOTS, DECOR, DISTRICTS, FARM, HOUSES, onHubRoad, propBox, ROCKS, TREES, toWorld, WORLD_HALF, WORLD_SHOPS } from "@clash/shared";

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
const fields = [...FARM.fields, ...CROP_PLOTS];
export function grassAllowed(x: number, z: number) {
  if (Math.abs(x) > WORLD_HALF - 1 || Math.abs(z) > WORLD_HALF - 1 || (z > -35 && z < -23) || onHubRoad(x, z, 3.1)) return false;
  const biome = biomeMix(x, z);
  if (biome.outer * biome.ns > 0.45) return false; // no grass on desert sand or tundra snow
  if (distanceSquared(x, z, DECOR.campfire[0], DECOR.campfire[1]) < 3.2 ** 2 || distanceSquared(x, z, 0, -44) < 3.6 ** 2) return false;
  if (distanceSquared(x, z, DECOR.windmill[0], DECOR.windmill[1]) < 9) return false;
  if (HOUSES.some((h) => Math.abs(x - h.x) < h.width / 2 + 0.35 && Math.abs(z - h.z) < h.depth / 2 + 0.35)) return false;
  if (exteriorProps.some((p) => Math.abs(x - p.x) < p.w / 2 + 0.2 && Math.abs(z - p.z) < p.d / 2 + 0.2)) return false;
  if (DECOR.stalls.some((s) => distanceSquared(x, z, s[0], s[1]) < 2.6 ** 2) ||
    DECOR.crates.some((c) => distanceSquared(x, z, c[0], c[1]) < 1.6 ** 2)) return false;
  if (fields.some((f) => x > f.x0 - 0.3 && x < f.x1 + 0.3 && z > f.z0 - 0.3 && z < f.z1 + 0.3)) return false;
  if (BUILD_PROJECTS.some((project) => Math.abs(x - project.x) < 4.5 && Math.abs(z - project.z) < 4) ||
    WORLD_SHOPS.some((shop) => Math.abs(x - shop.x) < 2.4 && Math.abs(z - shop.z + 1.5) < 2)) return false;
  if (ROCKS.some((r) => distanceSquared(x, z, r[0], r[2]) < (r[3] * 0.8) ** 2)) return false;
  if (TREES.some((t) => distanceSquared(x, z, t[0], t[1]) < (t[2] * 0.45) ** 2)) return false;
  for (const district of DISTRICTS) {
    if (distanceSquared(x, z, district.x, district.z) < (district.kind === "arena" ? 23.4 : 12.4) ** 2) return false;
    if (district.kind === "camp" && CAMP_LAYOUT.tents.some((tent) =>
      Math.abs(x - district.x - tent.x) < CAMP_LAYOUT.tent.width / 2 + 0.4 &&
      Math.abs(z - district.z - tent.z) < CAMP_LAYOUT.tent.depth / 2 + 0.4)) return false;
  }
  return true;
}
export interface GrassSample { x: number; z: number; scale: number; height: number; yaw: number; tint: number }
export function grassCellSamples(gx: number, gz: number, count: number, cellSize = GRASS_CELL): GrassSample[] {
  const samples: GrassSample[] = [];
  const seed = gx * 73856093 + gz * 19349663;
  for (let i = 0; i < count * 3 && samples.length < count; i++) {
    const n = seed + i * 17;
    const x = (gx + grassRandom(n + 1)) * cellSize, z = (gz + grassRandom(n + 2)) * cellSize;
    if (!grassAllowed(x, z)) continue;
    samples.push({ x, z, scale: 0.8 + grassRandom(n + 3) * 0.45, height: 0.7 + grassRandom(n + 4) * 0.65,
      yaw: grassRandom(n + 5) * Math.PI * 2, tint: grassRandom(n + 6) });
  }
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
