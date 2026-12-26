import { WORLD_HALF, HUB_ROADS, HUB_TREES, DISTRICTS, landmarkColliders } from "./hub.ts";
export * from "./hub.ts";
export * from "./biomes.ts";
import { BIOME_OBSTACLES } from "./biomes.ts";
export * from "./biome-settlements.ts";
import { BIOME_SETTLEMENT_OBSTACLES } from "./biome-settlements.ts";
import { FARM, STREET_STALLS, WORLD_SHOPS, shopBoxes } from "./settlement-trade.ts";
export * from "./settlement-trade.ts";
export * from "./inventory.ts";
export * from "./gear.ts";
export * from "./clothes.ts";
import { STARTER_CLOTHES, type StarterClothes } from "./clothes.ts";
export * from "./combat.ts";
export * from "./civic.ts";
export * from "./monster-valley.ts";
export * from "./living-world.ts";
export * from "./npc-combat.ts";
export * from "./free-will.ts";
import { ITEM_DEFINITIONS, RESOURCE_NODES } from "./inventory.ts";
import { MOVE_FRAME_DATA } from "./combat.ts";
import { z } from "zod";
import { BUILDINGS, buildingObstacles, toWorld, type DoorState } from "./buildings.ts";
import { PROTOCOL_VERSION } from "./protocol.ts";
export { PROTOCOL_VERSION } from "./protocol.ts";

export const CONTENT_VERSION = "greenvalley-2.0.0";
export const FACE_CHOICES = 6;
export const SKIN_COLORS = {
  alabaster: "#feebe7",
  ivory: "#fee9ce",
  porcelain: "#f5cebd",
  cream: "#eadaba",
  rose: "#edd0ca",
  golden: "#d7bd96",
  sunlit: "#de9a6d",
  sand: "#d09c84",
  honey: "#bb9d75",
  caramel: "#a07e56",
  bronze: "#b17155",
  chestnut: "#8e563d",
  mocha: "#825c43",
  umber: "#71442d",
  espresso: "#604134",
  deep: "#5b3825",
  mahogany: "#482b1d",
  ebony: "#3a211a",
} as const;
export type SkinTone = keyof typeof SKIN_COLORS;
export const SKIN_TONE_LABELS: Record<SkinTone, string> = {
  alabaster: "Alabaster (Cool Fair)",
  ivory: "Ivory (Warm Fair)",
  porcelain: "Porcelain (Neutral Fair)",
  cream: "Cream (Warm Light)",
  rose: "Rose (Cool Light)",
  golden: "Golden (Light Olive)",
  sunlit: "Sunlit (Warm Peach)",
  sand: "Sand (Neutral Tan)",
  honey: "Honey (Olive Medium)",
  caramel: "Caramel (Golden Tan)",
  bronze: "Bronze (Warm Tan)",
  chestnut: "Chestnut (Rich Brown)",
  mocha: "Mocha (Neutral Brown)",
  umber: "Umber (Deep Brown)",
  espresso: "Espresso (Cool Deep)",
  deep: "Deep (Warm Deep)",
  mahogany: "Mahogany (Rich Ebony)",
  ebony: "Ebony (Deep Ebony)",
};
export const appearanceSchema = z
  .object({
    cape: z.enum(["crimson", "forest", "azure"]),
    hair: z.enum(["ember", "onyx", "silver", "chestnut", "golden", "copper"]),
    skin: z.enum(Object.keys(SKIN_COLORS) as [SkinTone, ...SkinTone[]]),
    // looks saved before these could be chosen do not have them
    body: z.enum(["man", "woman"]).default("man"),
    build: z.enum(["slim", "average", "athletic", "strong", "heavy"]).default("athletic"),
    // only a woman's body uses it
    bust: z.enum(["small", "medium", "full"]).default("medium"),
    face: z.number().int().min(0).max(FACE_CHOICES - 1).default(0),
    clothes: z.enum(Object.keys(STARTER_CLOTHES) as [StarterClothes, ...StarterClothes[]]).default("farmer"),
  })
  .strict();
export type Appearance = z.infer<typeof appearanceSchema>;
export const DEFAULT_APPEARANCE: Appearance = {
  cape: "crimson",
  hair: "ember",
  skin: "sunlit",
  body: "man",
  build: "athletic",
  bust: "medium",
  face: 0,
  clothes: "farmer",
};
export const CAPE_COLORS = {
  crimson: "#9f3029",
  forest: "#355d43",
  azure: "#335c91",
};
export const HAIR_COLORS = {
  ember: "#473021",
  onyx: "#1e2025",
  silver: "#bec3c9",
  chestnut: "#6a3f22",
  golden: "#a67f4a",
  copper: "#8c4323",
};

const key = z
  .string()
  .regex(
    /^(Key[A-Z]|Digit[0-9]|Space|ShiftLeft|AltLeft|ControlLeft|Arrow(Up|Down|Left|Right))$/,
  );
export const bindingsSchema = z
  .object({
    forward: key,
    backward: key,
    left: key,
    right: key,
    sprint: key,
    jump: key,
    dodge: key,
    walk: key.default("ControlLeft"),
  })
  .strict()
  .refine(
    (value) => new Set(Object.values(value)).size === Object.keys(value).length,
    { message: "Each action needs its own key." },
  );
export const preferencesSchema = z
  .object({
    volume: z.number().int().min(0).max(100),
    quality: z.enum(["low", "medium", "high"]),
    reducedMotion: z.boolean(),
    sensitivity: z.number().min(0.2).max(2),
    bindings: bindingsSchema,
  })
  .strict();
export type Preferences = z.infer<typeof preferencesSchema>;
export const DEFAULT_PREFERENCES: Preferences = {
  volume: 60,
  quality: "medium",
  reducedMotion: false,
  sensitivity: 1,
  bindings: {
    forward: "KeyW",
    backward: "KeyS",
    left: "KeyA",
    right: "KeyD",
    sprint: "ShiftLeft",
    jump: "Space",
    dodge: "AltLeft",
    walk: "ControlLeft",
  },
};

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();
export const registerSchema = loginSchema.extend({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(20)
    .regex(
      /^[a-z][a-z0-9_]*$/,
      "Use letters, numbers and underscores; start with a letter.",
    ),
  password: z.string().min(10).max(128),
});
export const appearanceUpdateSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    appearance: appearanceSchema,
  })
  .strict();
export const preferencesUpdateSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    preferences: preferencesSchema,
  })
  .strict();
export interface PlayerProgression {
  xp: number;
  level: number;
  skillPoints: number;
  revision: number;
  unlockedSkills?: string[];
  slotQ?: import("./expansion.ts").AbilityId | null;
  slotR?: import("./expansion.ts").AbilityId | null;
}
export interface PlayerProfile {
  id: string;
  username: string;
  email: string;
  createdAt: string;
  appearance: Appearance;
  preferences: Preferences;
  appearanceRevision: number;
  preferencesRevision: number;
  progression?: PlayerProgression;
}
export interface ApiEnvelope<T> {
  data: T;
  requestId: string;
}
export * from "./world-combat.ts";
export * from "./elements.ts";
export * from "./expansion.ts";
export interface GameInput {
  block?: boolean;
  walk?: boolean;
  doors?: DoorState;
  forward: number;
  right: number;
  sprint: boolean;
  jump: boolean;
  dodge: boolean;
  yaw: number;
}
export const MOVE = {
  walk: 3.6,
  run: 5,
  sprint: 8,
  dodge: 12,
  jump: 6.8,
  gravity: -20,
  bounds: WORLD_HALF - 4,
  maxStamina: 100,
};
export function movementVector(input: GameInput, stamina: number) {
  const length = Math.hypot(input.forward, input.right) || 1;
  const forward = input.forward / Math.max(1, length);
  const right = input.right / Math.max(1, length);
  const speed = input.walk
    ? MOVE.walk
    : input.sprint && stamina > 0
      ? MOVE.sprint
      : MOVE.run;
  return {
    x: (Math.sin(input.yaw) * forward - Math.cos(input.yaw) * right) * speed,
    z: (Math.cos(input.yaw) * forward + Math.sin(input.yaw) * right) * speed,
  };
}

export interface Obstacle {
  id: string;
  position: [number, number, number];
  size: [number, number, number];
}
export * from "./buildings.ts";
// world-space bounding box of each building (used to keep grass / props / trees clear of them)
export const HOUSES = BUILDINGS.map((d) => {
  const c = [
      [d.foot.x0, d.foot.z0],
      [d.foot.x1, d.foot.z1],
    ].map(([x, z]) => toWorld(d, { x, z, y: 0, w: 0, h: 0, d: 0 })),
    x0 = Math.min(c[0].x, c[1].x),
    x1 = Math.max(c[0].x, c[1].x),
    z0 = Math.min(c[0].z, c[1].z),
    z1 = Math.max(c[0].z, c[1].z);
  return {
    id: d.id,
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    width: x1 - x0,
    depth: z1 - z0,
    height: d.floors * d.floorH,
  };
});
export const ROCKS = [
  [-7, 1, 13, 1.4],
  [12, 1, 14, 1.8],
  [-22, 1, 9, 2],
  [20, 1, -21, 2.6],
  [-9, 0.6, -13, 1.3],
  [6, 0.5, -19, 1.1],
  [-28, 1, -30, 3],
  [30, 1, 4, 3],
] as const;
export const TREES = [
  ...HUB_TREES.filter(([x, z]) => !HOUSES.some((h) =>
    Math.abs(x - h.x) < h.width / 2 + 5 && Math.abs(z - h.z) < h.depth / 2 + 5)),
  [-20, 6, 1.3],
  [-24, -6, 1.4],
  [-9, -17, 1.1],
  [10, -23, 1.2],
  [21, -13, 1.5],
  [19, 8, 1.2],
  [25, 18, 1.4],
  [-20, 20, 1.5],
  [-30, 24, 1.2],
  [31, -29, 1.7],
  [-28, -23, 1.3],
  [8, 23, 1.1],
] as const;
// ---- decor: positions shared by the client meshes and the colliders ----
export const DECOR = {
  campfire: [9, 5],
  crates: [
    [11, 6.4],
    [-5.6, -12],
  ],
  stalls: STREET_STALLS,
  lanternX: [-3, 3],
  lanternZ: [28, 18, 8, -2, -12, -20],
  crystals: [
    [23, -22],
    [-27, -27],
    [-21, 15],
  ],
  waterfall: [-34, -60],
  windmill: [26, -39],
  sign: [-5, 7],
} as const;
export const CRYSTAL_PIECES = [
  [0, 0.9, 0, 0.5, 1.8, 0],
  [0.6, 0.55, 0.3, 0.32, 1.1, 0.4],
  [-0.5, 0.45, 0.2, 0.28, 0.9, -0.5],
  [0.1, 0.4, -0.6, 0.26, 0.8, 0.2],
] as const;
function crystalObstacles(x: number, z: number, id: string): Obstacle[] {
  return CRYSTAL_PIECES.map(([px, py, pz, radius, height, tilt], i) => {
    const vertices = [[radius, 0, 0], [-radius, 0, 0], [0, height, 0], [0, -height, 0], [0, 0, radius], [0, 0, -radius]].map(([vx, vy, vz]) => {
      const x1 = vx * Math.cos(tilt) - vy * Math.sin(tilt), y1 = vx * Math.sin(tilt) + vy * Math.cos(tilt);
      const x2 = x1 * Math.cos(i) + vz * Math.sin(i), z2 = -x1 * Math.sin(i) + vz * Math.cos(i);
      return [x2, y1 * Math.cos(tilt) - z2 * Math.sin(tilt), y1 * Math.sin(tilt) + z2 * Math.cos(tilt)];
    });
    const lo = [0, 1, 2].map((axis) => Math.min(...vertices.map((v) => v[axis])));
    const hi = [0, 1, 2].map((axis) => Math.max(...vertices.map((v) => v[axis])));
    return { id: `${id}-${i}`, position: [x + px + (lo[0] + hi[0]) / 2, py + (lo[1] + hi[1]) / 2, z + pz + (lo[2] + hi[2]) / 2],
      size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
  });
}
const hash = (n: number) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};
const at = (x: number, z: number, yaw: number, boxes: number[][], id: string) =>
  boxes.map((b, i) => {
    const w = toWorld({ x, z, yaw } as never, { x: b[0], y: b[1], z: b[2], w: b[3], h: b[4], d: b[5] });
    return {
      id: `${id}-${i}`,
      position: [w.x, w.y, w.z] as [number, number, number],
      size: [w.w, w.h, w.d] as [number, number, number],
    };
  });
export const CRATE_BOXES = [
  [0, 0.45, 0, 0.9, 0.9, 0.9],
  [1, 0.4, 0.2, 0.8, 0.8, 0.8],
  [0.4, 1.25, 0.1, 0.7, 0.7, 0.7],
];
export const STALL_BOXES = [
  [0, 0.55, 0.7, 3.2, 1.1, 0.9],
  [-1.7, 1.2, -1, 0.16, 2.4, 0.16],
  [1.7, 1.2, -1, 0.16, 2.4, 0.16],
  [-1.7, 1.2, 1, 0.16, 2.4, 0.16],
  [1.7, 1.2, 1, 0.16, 2.4, 0.16],
];
export const WATERFALL_BOXES = [
  [0, 5, 0, 16, 10, 6],
  [-9, 3, 1, 6, 6, 5],
  [9, 3.5, 1, 6, 7, 5],
  [-4, 10.4, -1, 9, 2.4, 4],
];
/** fence runs (axis aligned); each field has gaps in its north and south sides so you can walk in */
export const FENCES = FARM.fields.flatMap((f) => {
  const xm = (f.x0 + f.x1) / 2,
    g = 1.4;
  return [
    { x0: f.x0, x1: xm - g, z0: f.z0, z1: f.z0 },
    { x0: xm + g, x1: f.x1, z0: f.z0, z1: f.z0 },
    { x0: f.x0, x1: xm - g, z0: f.z1, z1: f.z1 },
    { x0: xm + g, x1: f.x1, z0: f.z1, z1: f.z1 },
    { x0: f.x0, x1: f.x0, z0: f.z0, z1: f.z1 },
    { x0: f.x1, x1: f.x1, z0: f.z0, z1: f.z1 },
  ];
});
const FARM_OBSTACLES: Obstacle[] = [
  ...FENCES.map((s, i) => ({
    id: `fence-${i}`,
    position: [(s.x0 + s.x1) / 2, 0.55, (s.z0 + s.z1) / 2] as [number, number, number],
    size: [Math.max(0.12, s.x1 - s.x0), 1.1, Math.max(0.12, s.z1 - s.z0)] as [number, number, number],
  })),
  ...FARM.hay.flatMap((h, i) => at(h[0], h[1], 0, [[0, 0.5, 0, 1.6, 1, 1.2]], `hay${i}`)),
  ...FARM.scarecrows.flatMap((s, i) => at(s[0], s[1], 0, [[0, 1, 0, 0.4, 2, 0.4]], `scarecrow${i}`)),
  ...at(FARM.well[0], FARM.well[1], 0, [[0, 0.6, 0, 2, 1.2, 2]], "well"),
  ...at(FARM.silo[0], FARM.silo[1], 0, [[0, 4.5, 0, 4.4, 9, 4.4]], "silo"),
];
const isClear = (x: number, z: number, margin: number) =>
  !FARM.fields.some((f) => x > f.x0 - 3 && x < f.x1 + 3 && z > f.z0 - 3 && z < f.z1 + 3) &&
  Math.abs(x) > 3.4 &&
  !HOUSES.some((h) => Math.abs(x - h.x) < h.width / 2 + margin && Math.abs(z - h.z) < h.depth / 2 + margin) &&
  !ROCKS.some((r) => Math.hypot(x - r[0], z - r[2]) < r[3] + margin) &&
  !TREES.some((r) => Math.hypot(x - r[0], z - r[1]) < 1.5 + margin) &&
  !DECOR.stalls.some((s) => Math.hypot(x - s[0], z - s[1]) < 3 + margin) &&
  !DECOR.crates.some((c) => Math.hypot(x - c[0], z - c[1]) < 2.5 + margin) &&
  !DECOR.crystals.some((c) => Math.hypot(x - c[0], z - c[1]) < 2 + margin) &&
  Math.hypot(x - DECOR.campfire[0], z - DECOR.campfire[1]) > 2.5 + margin;
/** low mossy stone slabs; short enough to hop onto (auto-step / jump) */
export const SLABS = Array.from({ length: 34 }, (_, i) => {
  const x = (hash(i + 300) - 0.5) * 90,
    z = -20 + hash(i + 400) * 62,
    w = 0.8 + hash(i + 5) * 1.4;
  return { x, z, w, h: 0.3 + hash(i + 6) * 0.45 };
}).filter((s) => isClear(s.x, s.z, 1.5));
export const OBSTACLES: Obstacle[] = [
  ...BUILDINGS.flatMap((d) => buildingObstacles(d)),
  ...ROCKS.map((r, i) => ({
    id: `rock-${i}`,
    position: [r[0], r[1] * 0.6, r[2]] as [number, number, number],
    size: [r[3] * 1.5, r[3] * 1.6, r[3] * 1.5] as [number, number, number],
  })),
  ...TREES.map((t, i) => ({
    id: `tree-${i}`,
    position: [t[0], 2, t[1]] as [number, number, number],
    size: [0.75, 4, 0.75] as [number, number, number],
  })),
  ...SLABS.map((s, i) => ({
    id: `slab-${i}`,
    position: [s.x, s.h / 2, s.z] as [number, number, number],
    size: [s.w, s.h, s.w * 0.8] as [number, number, number],
  })),
  ...at(DECOR.campfire[0], DECOR.campfire[1], 0, [[0, 0.3, 0, 1.8, 0.6, 1.8]], "campfire"),
  ...DECOR.crates.flatMap((c, i) => at(c[0], c[1], 0, CRATE_BOXES, `crates${i}`)),
  ...DECOR.stalls.flatMap((s, i) => at(s[0], s[1], s[2], STALL_BOXES, `stall${i}`)),
  ...DECOR.lanternZ.flatMap((z) =>
    DECOR.lanternX.flatMap((x) => at(x, z, 0, [[0, 1.4, 0, 0.2, 2.8, 0.2]], `lantern${x}_${z}`)),
  ),
  ...DECOR.crystals.flatMap((c, i) => crystalObstacles(c[0], c[1], `crystal${i}`)),
  ...at(DECOR.waterfall[0], DECOR.waterfall[1], 0, WATERFALL_BOXES, "cliff"),
  ...at(DECOR.windmill[0], DECOR.windmill[1], 0, [[0, 3.5, 0, 4.6, 7, 4.6]], "windmill"),
  ...at(DECOR.sign[0], DECOR.sign[1], 0, [[0, 1, 0, 0.3, 2, 0.3]], "sign"),
  ...FARM_OBSTACLES,
  ...BIOME_OBSTACLES,
  ...BIOME_SETTLEMENT_OBSTACLES,
  ...DISTRICTS.flatMap((district) => landmarkColliders(district.kind).map((box, i) => ({
    id: `landmark-${district.id}-${i}`,
    position: [district.x + box.x, box.y, district.z + box.z] as [number, number, number],
    size: [box.w, box.h, box.d] as [number, number, number],
  }))),
];
export const SPAWN: [number, number, number] = [0, 1.1, 12];
const GROUND_TILE = 120;
function groundTiles(id: string, z0: number, z1: number, y: number, h: number): Obstacle[] {
  const tiles: Obstacle[] = [];
  for (let x = -WORLD_HALF; x < WORLD_HALF; x += GROUND_TILE)
    for (let z = z0; z < z1; z += GROUND_TILE) {
      const zEnd = Math.min(z + GROUND_TILE, z1);
      tiles.push({ id: `${id}-${x}-${z}`, position: [x + GROUND_TILE / 2, y, (z + zEnd) / 2], size: [GROUND_TILE, h, zEnd - z] });
    }
  return tiles;
}
export const MAP_COLLIDERS: Obstacle[] = [
  // ground is tiled: one ~1 km box lets the character controller sink ~0.15 m into it (Rapier)
  ...groundTiles("south-ground", -24, WORLD_HALF, -0.5, 1),
  ...groundTiles("north-ground", -WORLD_HALF, -34, -0.5, 1),
  ...groundTiles("riverbed", -34, -24, -1.2, 1),
  // two shallow steps on each bank so you can walk out of the river
  ...groundTiles("bank-south", -25.6, -24, -0.525, 0.35),
  ...groundTiles("bank-north", -34, -32.4, -0.525, 0.35),
  { id: "bridge-deck", position: [0, 0.08, -29], size: [5.2, 0.45, 10.4] },
  { id: "bridge-west-rail", position: [-2.4, 0.8, -29], size: [0.32, 1, 10] },
  { id: "bridge-east-rail", position: [2.4, 0.8, -29], size: [0.32, 1, 10] },
  ...[0, 1].flatMap((tier) => Array.from({ length: 12 }, (_, i): Obstacle => {
    const radius = tier === 0 ? 3.1 : 2.9, depth = radius * 2 / 12;
    const z = -radius + (i + 0.5) * depth, edge = Math.abs(z);
    const width = edge < radius / Math.SQRT2 ? radius - edge * (Math.SQRT2 - 1) : (radius - edge) * (Math.SQRT2 + 1);
    return { id: `crystal-platform-${tier}-${i}`, position: [0, 0.125 + tier * 0.35, -44 + z], size: [width * 2, 0.35, depth] };
  })),
  ...HUB_ROADS.filter((x) => x !== 0).flatMap((x) => [
    { id: `hub-bridge-${x}`, position: [x, 0.08, -29] as [number, number, number], size: [7, 0.45, 10.4] as [number, number, number] },
    ...[-1, 1].map((side) => ({ id: `hub-rail-${x}-${side}`, position: [x + side * 3.4, 0.9, -29] as [number, number, number], size: [0.2, 1.2, 10] as [number, number, number] })),
  ]),
  { id: "altar-crystal", position: [0, 1.65, -44], size: [1.4, 1.8, 1.4] },
  ...OBSTACLES,
  ...WORLD_SHOPS.flatMap((shop) => shopBoxes(shop).map((box, index): Obstacle => ({
    id: `shop-${shop.id}-${index}`, position: [box.x, box.y, box.z], size: [box.w, box.h, box.d],
  }))),
];
export const MANIFEST = {
  version: CONTENT_VERSION,
  protocolVersion: PROTOCOL_VERSION,
  phase: 5,
  map: {
    id: "greenvalley",
    name: "Greenvalley",
    collisionVersion: "greenvalley-collision-v9",
    bounds: MOVE.bounds,
    spawn: SPAWN,
    obstacles: OBSTACLES,
    colliders: MAP_COLLIDERS,
    resourceNodes: RESOURCE_NODES,
  },
  items: Object.values(ITEM_DEFINITIONS),
  moves: Object.values(MOVE_FRAME_DATA),
  arena: {
    id: "ember-arena-v1",
    name: "Champions' Duel Arena",
    bounds: 7.2,
    roundSeconds: 60,
    suddenDeathSeconds: 15,
  },
  character: {
    id: "wayfarer-v1",
    model: "/assets/wayfarer-v1.glb",
    license: "Original project asset",
    rig: "hierarchical-rigid-mesh-v1",
    clips: ["Idle", "Walk", "Run", "Jump", "Dodge"],
  },
  cosmetics: {
    capes: Object.keys(CAPE_COLORS),
    hair: Object.keys(HAIR_COLORS),
    skin: Object.keys(SKIN_COLORS),
  },
  capabilities: {
    localExploration: false,
    multiplayer: true,
    inventory: true,
    combat: true,
  },
} as const;
