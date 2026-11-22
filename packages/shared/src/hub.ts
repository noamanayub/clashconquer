// Shared layout for rendering, navigation, and authoritative collision.
// Greenvalley is the meadow core (HUB_HALF); the wilderness biomes fill the ring out to WORLD_HALF.
export const HUB_HALF = 240;
export const WORLD_HALF = 600;
export const OUTLAW_WARD = { x: 112, z: 512, radius: 76 } as const;
export const OUTLAW_CROSSING = { x: 112, z: 426 } as const;
export const BLACKGLASS_PIT = { id: "blackglass-pit", name: "Blackglass Fighting Pit", x: 164, z: 523, radius: 10.5 } as const;
export const BLACKGLASS_RESPAWN = { x: 112, y: 1.1, z: 562 } as const;
export const BLACKGLASS_GATE_PATHS = [
  [{ x: 112, z: 473 }, { x: 112, z: 481 }],
  [{ x: 112, z: 543 }, { x: 112, z: 551 }],
  [{ x: 73, z: 512 }, { x: 81, z: 512 }],
  [{ x: 143, z: 512 }, { x: 151, z: 512 }],
].flat();
export const BLACKGLASS_STREETS = [
  [58, 448, 58, 496], [58, 533, 58, 578],
  [168, 449, 168, 496], [168, 548, 168, 578],
  [63, 512, 148, 512], [58, 552, 164, 552],
] as const;
export const BLACKGLASS_HOMES = [
  [50, 456], [66, 456], [50, 482], [66, 482], [50, 526], [66, 526],
  [50, 563], [66, 563], [160, 466], [176, 466], [160, 562], [176, 562],
].map(([x, z], index) => ({ id: `blackglass-home-${index + 1}`, x, z }));
export const BLACKGLASS_BEDS = BLACKGLASS_HOMES.flatMap((home, index) => [-1, 1].map((side) => ({
  id: `${home.id}-bed-${side < 0 ? "west" : "east"}`,
  homeId: home.id,
  label: `Blackglass lodging ${index + 1}`,
  x: home.x + side * 3.1, z: home.z - 1.55,
  sleepPose: { x: home.x + side * 3.1, y: 0.72, z: home.z - 0.52, pitch: -Math.PI / 2 + 0.04 },
  approach: { x: home.x + side * 1.35, z: home.z - 1.55 },
  door: { x: home.x, z: home.z + 5.2 },
  hall: { x: home.x, z: home.z + 3.1 },
})));
export const BLACKGLASS_BED_BY_ID = new Map(BLACKGLASS_BEDS.map((bed) => [bed.id, bed]));
export const BLACKGLASS_BED_RANGE = 2.35;
export function nearBlackglassBed(point: { x: number; y: number; z: number }, bed: (typeof BLACKGLASS_BEDS)[number]) {
  return Math.abs(point.y - 1.1) <= 1.1 && Math.hypot(point.x - bed.x, point.z - bed.z) <= BLACKGLASS_BED_RANGE;
}
export function restingBlackglassBed(point: { x: number; y: number; z: number }, rest?: { restingBedId?: string; resting?: string }) {
  if (rest?.restingBedId) return BLACKGLASS_BED_BY_ID.get(rest.restingBedId);
  if (rest?.resting) return BLACKGLASS_BEDS.find((bed) => bed.label === rest.resting && nearBlackglassBed(point, bed));
}
export function inBlackglassPit(point: { x: number; z: number }) {
  return Math.hypot(point.x - BLACKGLASS_PIT.x, point.z - BLACKGLASS_PIT.z) <= BLACKGLASS_PIT.radius;
}
export function inOutlawWard(point: { x: number; z: number }) {
  return Math.max(Math.abs(point.x - OUTLAW_WARD.x), Math.abs(point.z - OUTLAW_WARD.z)) <= OUTLAW_WARD.radius;
}
export type Biome = "meadow" | "forest" | "desert" | "snow" | "highlands";
/** Ring weight 0 (core) .. 1 (wilderness) and north/south vs east/west weight. Mirrored in the ground shader (biomeGlsl). */
export function biomeMix(x: number, z: number) {
  const wobble = 12 * Math.sin(x * 0.031) + 10 * Math.sin(z * 0.027);
  const t = (Math.max(Math.abs(x), Math.abs(z)) + wobble - (HUB_HALF - 10)) / 40;
  const s = (Math.abs(z) - Math.abs(x) + 40) / 80;
  const smooth = (v: number) => { const c = Math.min(1, Math.max(0, v)); return c * c * (3 - 2 * c); };
  return { outer: smooth(t), ns: smooth(s) };
}
export function biomeAt(x: number, z: number): Biome {
  const { outer, ns } = biomeMix(x, z);
  if (outer < 0.5) return "meadow";
  return ns >= 0.5 ? (z < 0 ? "snow" : "desert") : x < 0 ? "forest" : "highlands";
}
export const biomeGlsl = `
vec4 biomeWeights(vec2 p){ // x snow, y desert, z forest, w highlands
  float wob = 12.0 * sin(p.x * 0.031) + 10.0 * sin(p.y * 0.027);
  float outer = smoothstep(0.0, 1.0, (max(abs(p.x), abs(p.y)) + wob - ${(HUB_HALF - 10).toFixed(1)}) / 40.0);
  float ns = smoothstep(0.0, 1.0, (abs(p.y) - abs(p.x) + 40.0) / 80.0);
  return outer * vec4(ns * step(p.y, 0.0), ns * step(0.0, p.y), (1.0 - ns) * step(p.x, 0.0), (1.0 - ns) * step(0.0, p.x));
}`;
export const HUB_ROADS = [-112, 0, 112] as const;
export const HUB_CROSSROADS = [-176, -96, 64, 144] as const;
export const ARENA_BENCH_ROWS = [0, 1, 2, 3].map((row) => ({ x: 14 + row * 1.6, height: 1 + row * 1.1, width: 1.6 }));
export type LandmarkKind = "fountain" | "tower" | "ruins" | "mine" | "shrine" | "arena" | "portal" | "spring" | "dock" | "camp" | "graveyard" | "outlaw" | "quarry";
export interface District {
  id: string;
  name: string;
  x: number;
  z: number;
  color: string;
  kind: LandmarkKind;
}
export const DISTRICTS: District[] = [
  { id: "market", name: "Grand Bazaar", x: -112, z: 32, color: "#d2a455", kind: "fountain" },
  { id: "guild", name: "Adventurers' Guild", x: -112, z: -112, color: "#678caa", kind: "fountain" },
  { id: "royal", name: "Crown Courtyard", x: 0, z: -160, color: "#bd9856", kind: "fountain" },
  { id: "academy", name: "Arcane Academy", x: 112, z: -112, color: "#a28bce", kind: "tower" },
  { id: "forest", name: "Moonwood Sanctuary", x: -184, z: -176, color: "#7fbcb1", kind: "shrine" },
  { id: "ruins", name: "Forgotten Temple", x: -184, z: -96, color: "#a1a58b", kind: "ruins" },
  { id: "mine", name: "Dragonstone Mine", x: 184, z: -176, color: "#b28f6c", kind: "mine" },
  { id: "shrine", name: "Dawnlight Shrine", x: 184, z: -96, color: "#e3c7a1", kind: "shrine" },
  { id: "farm", name: "Golden Acre Farmlands", x: 112, z: 80, color: "#b8b15c", kind: "fountain" },
  { id: "harbor", name: "Riverwatch Docks", x: 184, z: -16, color: "#7ea7b4", kind: "dock" },
  { id: "homes", name: "Hearthside Village", x: -112, z: 144, color: "#c79878", kind: "fountain" },
  { id: "craft", name: "Artisans' Quarter", x: -184, z: 64, color: "#bd8964", kind: "camp" },
  { id: "arena", name: "Champions' Arena", x: 0, z: 160, color: "#bc7864", kind: "arena" },
  { id: "caravan", name: "Wanderers' Caravan", x: -184, z: 144, color: "#c7ab7c", kind: "camp" },
  { id: "springs", name: "Jade Hot Springs", x: 112, z: 176, color: "#88b7a6", kind: "spring" },
  { id: "portal", name: "Wayfarer Portal Garden", x: 0, z: 80, color: "#91b8d3", kind: "portal" },
  // wilderness landmarks at the end of the main roads, one per biome
  { id: "frostfang", name: "Frostfang Watchtower", x: 0, z: -400, color: "#bcd3e6", kind: "tower" },
  { id: "sunscar", name: "Sunscar Ruins", x: 0, z: 400, color: "#d8b27a", kind: "ruins" },
  { id: "deepwood", name: "Deepwood Shrine", x: -400, z: 64, color: "#6fa27a", kind: "shrine" },
  { id: "stonecrest", name: "Stonecrest Camp", x: 400, z: 64, color: "#a7a08e", kind: "camp" },
  { id: "morrowfield", name: "Morrowfield Graves", x: -112, z: 324, color: "#91868a", kind: "graveyard" },
  { id: "winterrest", name: "Winterrest Necropolis", x: 0, z: -522, color: "#9aacc0", kind: "graveyard" },
  { id: "quarry", name: "Slatefall Quarry", x: -112, z: 270, color: "#9d9691", kind: "quarry" },
  { id: "blackglass", name: "Blackglass Ward", x: OUTLAW_WARD.x, z: OUTLAW_WARD.z, color: "#a86556", kind: "outlaw" },
  { ...BLACKGLASS_PIT, color: "#a35242", kind: "arena" },
  { id: "blackglass-lodgings", name: "Blackglass Lodgings", x: 57, z: 508, color: "#8b5c46", kind: "camp" },
  { id: "blackglass-market", name: "Blackglass Market", x: 94, z: 521, color: "#ac814c", kind: "fountain" },
];
export function districtAt(x: number, z: number) {
  let nearest: District | undefined, distance = 43;
  for (const district of DISTRICTS) {
    const d = Math.hypot(x - district.x, z - district.z);
    if (d < distance) { distance = d; nearest = district; }
  }
  return nearest;
}
export function onHubRoad(x: number, z: number, margin = 4) {
  return HUB_ROADS.some((r) => Math.abs(x - r) < margin) ||
    HUB_CROSSROADS.some((r) => Math.abs(z - r) < margin) ||
    BLACKGLASS_STREETS.some(([x1, z1, x2, z2]) =>
      Math.hypot(x - Math.max(x1, Math.min(x2, x)), z - Math.max(z1, Math.min(z2, z))) < margin);
}
export const HUB_STALLS = [-132, -122, -102, -92].flatMap((x) =>
  [16, 48].map((z) => [x, z, z === 16 ? 0 : Math.PI] as const),
);
export const HUB_TREES = Array.from({ length: 210 }, (_, i) => {
  const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
  return [(hash(i + 2) - 0.5) * (HUB_HALF - 16) * 2, (hash(i + 713) - 0.5) * (HUB_HALF - 16) * 2, 0.9 + hash(i + 51) * 0.8] as const;
}).filter(([x, z]) => (Math.abs(x) > 76 || Math.abs(z) > 76) &&
  !(z > -39 && z < -19) && !onHubRoad(x, z, 8) &&
  !DISTRICTS.some((d) => Math.hypot(x - d.x, z - d.z) < 35) &&
  !(x > 72 && x < 155 && z > 75 && z < 135));

export const PORTAL = { y: 4.7, radius: 3.3, tube: 0.22, surfaceRadius: 3.1 } as const;
export const SIGN_BOARD = {
  x: 10, z: 12, y: 2.8, width: 6, height: 1.5, depth: 0.18,
  frame: 0.14, frameDepth: 0.28, postX: 2.45, postHeight: 2.3, postWidth: 0.18,
} as const;
export const CAMP_LAYOUT = {
  ground: 0.02,
  benches: [{ x: -6, z: 0 }, { x: 6, z: 0 }],
  bench: { width: 0.9, length: 5, top: 0.5, thickness: 0.09 },
  tents: [{ x: -9, z: -7 }, { x: 9, z: -7 }],
  tent: { width: 5.1, depth: 8, height: 3.6, doorWidth: 1.44, doorHeight: 2.1 },
} as const;

// Local boxes are also used to construct the landmark geometry.
export interface LandmarkBox { x: number; y: number; z: number; w: number; h: number; d: number; color: string }
export function campBenchParts(): LandmarkBox[] {
  const { bench, ground } = CAMP_LAYOUT;
  const parts: LandmarkBox[] = [];
  for (let i = 0; i < 3; i++) parts.push({
    x: (i - 1) * 0.3, y: bench.top - bench.thickness / 2, z: 0,
    w: 0.28, h: bench.thickness, d: bench.length, color: ["#e2d4bd", "#cabb9f", "#d9c8ae"][i],
  });
  for (const z of [-1.7, 1.7]) {
    for (const x of [-0.3, 0.3]) parts.push({ x, y: (ground + bench.top - bench.thickness) / 2, z,
      w: 0.13, h: bench.top - bench.thickness - ground, d: 0.18, color: "#bdab90" });
    parts.push({ x: 0, y: 0.34, z, w: bench.width, h: 0.12, d: 0.2, color: "#cbbb9e" });
  }
  parts.push({ x: 0, y: 0.19, z: 0, w: 0.1, h: 0.1, d: 3.6, color: "#c3b195" });
  return parts;
}
export function landmarkBoxes(kind: LandmarkKind): LandmarkBox[] {
  const boxes: LandmarkBox[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color = "#a3a18c") => boxes.push({ x, y, z, w, h, d, color });
  if (kind === "fountain" || kind === "spring") {
    for (const side of [-1, 1]) {
      box(side * 4.5, 0.45, 0, 0.6, 0.9, 9.6);
      box(0, 0.45, side * 4.5, 8.4, 0.9, 0.6);
    }
    if (kind === "fountain") { box(0, 1.2, 0, 1.5, 2.4, 1.5); box(0, 2.5, 0, 3.6, 0.3, 3.6); }
  } else if (kind === "tower") {
    box(0, 9, 0, 8, 18, 8, "#88879d");
    for (const y of [1, 8, 16, 18]) box(0, y, 0, 9.2, 0.5, 9.2, "#b8b0cb");
  } else if (kind === "portal") {
    for (const x of [-4, 4]) box(x, 4.5, 0, 1.5, 9, 2, "#777f96");
    box(0, 9, 0, 9.5, 1.4, 2, "#b2abc2");
  } else if (kind === "shrine" || kind === "ruins") {
    for (const x of [-6, 6]) for (const z of [-5, 5]) {
      const h = kind === "ruins" && z > 0 ? 3 : 7;
      box(x, h / 2, z, 1.6, h, 1.6);
      box(x, h, z, 2.2, 0.5, 2.2, "#c4bea7");
    }
    box(0, 0.5, 0, 3, 1, 3, "#c4bea7");
    box(0, 7.5, -5, 14, 1, 2, "#b8b29b");
    if (kind === "shrine") box(0, 7.5, 5, 14, 1, 2, "#b8b29b");
  } else if (kind === "mine") {
    for (const x of [-5, 5]) box(x, 3.5, 0, 4, 7, 7, "#77766e");
    box(0, 7.5, 0, 14, 3, 8, "#77766e");
    box(0, 3, -3.5, 6, 6, 0.5, "#272d30");
    for (const x of [-2.8, 2.8]) box(x, 2.8, 1, 0.45, 5.6, 0.5, "#70523a");
    box(0, 5.5, 1, 6.4, 0.5, 0.5, "#70523a");
  } else if (kind === "arena") {
    for (const side of [-1, 1]) for (const [row, bench] of ARENA_BENCH_ROWS.entries()) {
      box(side * bench.x, bench.height / 2, 0, bench.width, bench.height, 30, "#9b998a");
      for (const half of [-1, 1]) box(half * 8.5, bench.height / 2, side * bench.x, 9, bench.height, bench.width, "#9b998a");
      const lower = ARENA_BENCH_ROWS[row - 1]?.height ?? 0;
      const rise = bench.height - lower;
      for (const z of [-10.5, 10.5]) for (let stair = 1; stair <= 2; stair++) {
        const h = rise * stair / 3;
        box(side * (bench.x - bench.width / 2 - (3 - stair) * 0.52 + 0.26), lower + h / 2, z, 0.52, h, 1.65, "#b1ab98");
      }
    }
  } else if (kind === "dock") {
    box(0, 0.12, -9, 12, 0.24, 18, "#95724e");
    for (const x of [-5, 5]) for (const z of [-16, -8, -1]) box(x, 0.8, z, 0.35, 1.6, 0.35, "#614b34");
  } else if (kind === "graveyard") {
    for (const side of [-1, 1]) {
      box(side * 15, 0.8, 0, 0.9, 1.6, 29, "#55555b");
      box(side * 9, 0.8, -14, 12, 1.6, 0.9, "#67616b");
      box(side * 9, 0.8, 14, 12, 1.6, 0.9, "#67616b");
      for (const x of [4.5, 8, 11.5]) for (const z of [-8, -4, 0, 4, 8]) {
        const height = 0.62 + (Math.abs(z + x) % 3) * 0.2;
        box(side * x, height / 2, z - 0.65, 0.8, height, 0.29, "#85848d");
        box(side * x, 0.115, z + 0.25, 0.86, 0.23, 1.58, "#6b646e");
      }
      box(side * 2.5, 1.75, -9, 1.1, 3.5, 3.7, "#89838e");
    }
    box(0, 3.5, -9, 6.1, 1, 4.1, "#55555f");
  } else if (kind === "outlaw") {
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        box(side * 35, 2, end * 20, 1.1, 4, 30, "#4e4846");
        box(side * 20, 2, end * 35, 30, 4, 1.1, "#5a4c4b");
        box(side * 5, 3.1, end * 35, 1.6, 6.2, 2.4, "#665251");
      }
      for (const z of [-7, 7]) box(side * 8.5, 0.5, z, 2.2, 1, 3.3, "#805a46");
    }
  } else if (kind === "quarry") {
    for (const side of [-1, 1]) for (const [index, z] of [-10, -3, 4, 11].entries()) {
      box(side * (7 + index % 2), 1.1, z, 3.8, 2.2, 3.9, "#77747b");
      box(side * (7 - index % 2), 2.6, z + 0.45, 2.1, 1.1, 2.35, "#a59c96");
    }
  } else {
    box(0, 0.3, 0, 1.8, 0.6, 1.8, "#6b665b");
    for (const bench of CAMP_LAYOUT.benches)
      boxes.push(...campBenchParts().map((part) => ({ ...part, x: part.x + bench.x, z: part.z + bench.z })));
  }
  return boxes;
}

// Decorative solids and the portal membrane participate in both physics worlds.
export function landmarkColliders(kind: LandmarkKind): LandmarkBox[] {
  const boxes = landmarkBoxes(kind);
  const box = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    boxes.push({ x, y, z, w, h, d, color: "#ffffff" });
  for (const side of [-1, 1]) box(SIGN_BOARD.x + side * SIGN_BOARD.postX, SIGN_BOARD.postHeight / 2, SIGN_BOARD.z,
    SIGN_BOARD.postWidth, SIGN_BOARD.postHeight, SIGN_BOARD.postWidth);
  box(SIGN_BOARD.x, SIGN_BOARD.y, SIGN_BOARD.z, SIGN_BOARD.width + SIGN_BOARD.frame * 2,
    SIGN_BOARD.height + SIGN_BOARD.frame * 2, SIGN_BOARD.frameDepth);
  if (kind === "portal") {
    // Thin horizontal slices follow the circular surface, leaving its corners clear.
    const steps = 24, height = PORTAL.surfaceRadius * 2 / steps;
    for (let i = 0; i < steps; i++) {
      const dy = -PORTAL.surfaceRadius + (i + 0.5) * height;
      const width = 2 * Math.sqrt(PORTAL.surfaceRadius ** 2 - dy ** 2);
      box(0, PORTAL.y + dy, 0, width, height, 0.18);
    }
    for (let i = 0; i < 48; i++) {
      const angle = i * Math.PI * 2 / 48;
      box(Math.cos(angle) * PORTAL.radius, PORTAL.y + Math.sin(angle) * PORTAL.radius,
        0, PORTAL.tube * 2, PORTAL.tube * 2, PORTAL.tube * 2);
    }
    for (const side of [-1, 1]) box(side * 6, 1.2, 3, 1.3, 1.3, 1.3);
  }
  if (kind === "fountain") box(0, 2.79, 0, 0.5, 0.28, 0.5);
  if (kind === "shrine" || kind === "ruins") box(0, 2.5, 0, 1.6, 2.4, 1.6);
  if (kind === "spring") for (const side of [-1, 1]) box(side * 6, 0.8, 2, 2.2, 2.2, 2.2);
  if (kind === "arena") for (const side of [-1, 1]) box(side * 22, 5, 0, 0.32, 10, 0.32);
  if (kind === "camp") for (const tent of CAMP_LAYOUT.tents) {
    const { width, depth, height, doorWidth, doorHeight } = CAMP_LAYOUT.tent;
    for (const side of [-1, 1]) box(tent.x + side * 0.95, CAMP_LAYOUT.ground + 1.1, tent.z + depth / 2 - 0.06, 0.08, 2.2, 0.08);
    // Follow the ridge tent's two canvas slopes and leave a real entrance at the front.
    for (let i = 0; i < 12; i++) {
      const localY = (i + 0.5) * height / 12;
      const y = CAMP_LAYOUT.ground + localY, span = width * (1 - localY / height);
      for (const side of [-1, 1]) box(tent.x + side * span / 2, y, tent.z, 0.12, height / 12, depth);
      box(tent.x, y, tent.z - depth / 2, span, height / 12, 0.12);
      const opening = localY < doorHeight ? doorWidth : doorWidth * (height - localY) / (height - doorHeight);
      const flap = (span - opening) / 2;
      if (flap > 0) for (const side of [-1, 1])
        box(tent.x + side * (opening + flap) / 2, y, tent.z + depth / 2, flap, height / 12, 0.12);
    }
  }
  return boxes;
}
