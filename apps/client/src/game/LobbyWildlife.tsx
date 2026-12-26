import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Group,
  type Material,
} from "three";

type Quality = "low" | "medium" | "high";

type LandSpecies =
  | "cat"
  | "dog"
  | "deer"
  | "wolf"
  | "bear"
  | "lion"
  | "polarBear"
  | "penguin"
  | "fox"
  | "goat"
  | "camel"
  | "rabbit";

interface LandAnimalSpec {
  id: string;
  species: LandSpecies;
  variant: number;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
  scale: number;
  hasAntlersOrMane?: boolean;
  doubleHump?: boolean;
  arctic?: boolean;
}

interface RiverFishSpec {
  id: string;
  species: "trout" | "koi" | "bass";
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  y: number;
  yAmp: number;
  speed: number;
  phase: number;
  scale: number;
}

interface SeaFishSpec {
  id: string;
  species: "tang" | "reef" | "mackerel";
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  y: number;
  speed: number;
  phase: number;
  scale: number;
}

interface DolphinSpec {
  id: string;
  cx: number;
  cz: number;
  radius: number;
  speed: number;
  phase: number;
  leapFreq: number;
  scale: number;
}

interface RaySpec {
  id: string;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  y: number;
  speed: number;
  phase: number;
  scale: number;
}

interface TurtleSpec {
  id: string;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  y: number;
  speed: number;
  phase: number;
  scale: number;
}

interface LandRigRefs {
  root: Group | null;
  body: Group | null;
  head: Group | null;
  neck: Group | null;
  tail: Group | null;
  tailTip: Group | null;
  earL: Group | null;
  earR: Group | null;
  fl: Group | null;
  fr: Group | null;
  bl: Group | null;
  br: Group | null;
  flipL: Group | null;
  flipR: Group | null;
}

interface FishRigRefs {
  root: Group | null;
  tail: Group | null;
  finL: Group | null;
  finR: Group | null;
}

interface DolphinRigRefs {
  root: Group | null;
  tail: Group | null;
}

interface RayRigRefs {
  root: Group | null;
  wingL: Group | null;
  wingR: Group | null;
  tail: Group | null;
}

interface TurtleRigRefs {
  root: Group | null;
  head: Group | null;
  flipFL: Group | null;
  flipFR: Group | null;
  flipBL: Group | null;
  flipBR: Group | null;
}

const LAND_CULL_DIST_SQ = 105 * 105;
const RIVER_CULL_DIST_SQ = 115 * 115;
const SEA_GATE_X = 180;
const SEA_SURFACE_Y = -2.6;
const RIVER_Z_MIN = -32.0;
const RIVER_Z_MAX = -26.0;
const RIVER_Y_MIN = -0.74;
const RIVER_Y_MAX = -0.46;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function keepForQuality(index: number, total: number, quality: Quality): boolean {
  if (quality === "high") return true;
  const ratio = quality === "medium" ? 0.85 : 0.6;
  const limit = Math.max(1, Math.round(total * ratio));
  return index < limit;
}

function makeEmptyLandRefs(): LandRigRefs {
  return {
    root: null,
    body: null,
    head: null,
    neck: null,
    tail: null,
    tailTip: null,
    earL: null,
    earR: null,
    fl: null,
    fr: null,
    bl: null,
    br: null,
    flipL: null,
    flipR: null,
  };
}

function makeEmptyFishRefs(): FishRigRefs {
  return { root: null, tail: null, finL: null, finR: null };
}

function makeEmptyDolphinRefs(): DolphinRigRefs {
  return { root: null, tail: null };
}

function makeEmptyRayRefs(): RayRigRefs {
  return { root: null, wingL: null, wingR: null, tail: null };
}

function makeEmptyTurtleRefs(): TurtleRigRefs {
  return { root: null, head: null, flipFL: null, flipFR: null, flipBL: null, flipBR: null };
}

// Deterministic pseudo-random helper for spawning aquatic placements cleanly.
function seeded(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// All land wildlife: 64 animals total on high.
// Verified clear of river z in [-36, -22], village inner plaza buildings,
// frosthaven (-56, -404), sunhaven (-56, 404), timberhollow (-404, 14),
// stonecrest-stead (404, 14), and Blackglass Ward (112, 512, radius 76).
const LAND_ANIMALS: LandAnimalSpec[] = [
  // 1. Cats (6): Greenvalley village lanes (z in [4, 24], x in [-18, 18]) and outer Bazaar edge.
  { id: "cat-1", species: "cat", variant: 0, cx: -11, cz: 10, rx: 3.2, rz: 2.0, speed: 0.42, phase: 0.2, scale: 1.0 },
  { id: "cat-2", species: "cat", variant: 1, cx: 4, cz: 17, rx: 3.8, rz: 1.8, speed: 0.36, phase: 1.4, scale: 0.96 },
  { id: "cat-3", species: "cat", variant: 2, cx: 13, cz: 8, rx: 2.8, rz: 2.4, speed: 0.39, phase: 2.5, scale: 1.04 },
  { id: "cat-4", species: "cat", variant: 3, cx: -5, cz: 21, rx: 3.4, rz: 1.6, speed: 0.34, phase: 3.8, scale: 0.94 },
  { id: "cat-5", species: "cat", variant: 0, cx: -138, cz: 28, rx: 3.5, rz: 4.5, speed: 0.40, phase: 4.7, scale: 1.02 },
  { id: "cat-6", species: "cat", variant: 1, cx: -86, cz: 42, rx: 3.2, rz: 4.2, speed: 0.37, phase: 5.5, scale: 0.98 },

  // 2. Dogs (6): Greenvalley village lanes, Hearthside perimeter, Farmlands edge.
  { id: "dog-1", species: "dog", variant: 0, cx: -14, cz: 16, rx: 3.6, rz: 2.2, speed: 0.56, phase: 0.6, scale: 1.0 },
  { id: "dog-2", species: "dog", variant: 1, cx: 10, cz: 19, rx: 3.8, rz: 2.0, speed: 0.62, phase: 1.9, scale: 1.05 },
  { id: "dog-3", species: "dog", variant: 2, cx: -88, cz: 122, rx: 5.2, rz: 4.0, speed: 0.52, phase: 2.8, scale: 1.02 },
  { id: "dog-4", species: "dog", variant: 0, cx: -138, cz: 162, rx: 5.5, rz: 4.2, speed: 0.58, phase: 3.9, scale: 0.96 },
  { id: "dog-5", species: "dog", variant: 1, cx: 88, cz: 104, rx: 5.5, rz: 4.5, speed: 0.54, phase: 4.9, scale: 1.0 },
  { id: "dog-6", species: "dog", variant: 2, cx: 138, cz: 74, rx: 4.8, rz: 4.8, speed: 0.50, phase: 5.7, scale: 0.98 },

  // 3. Deer (8): Greenvalley outer meadows and Western Woodlands (x < -195). Half are stags with antlers.
  { id: "deer-1", species: "deer", variant: 0, cx: -215, cz: 58, rx: 10, rz: 7, speed: 0.24, phase: 0.1, scale: 1.06, hasAntlersOrMane: true },
  { id: "deer-2", species: "deer", variant: 1, cx: -228, cz: 72, rx: 9, rz: 8, speed: 0.22, phase: 1.1, scale: 0.95, hasAntlersOrMane: false },
  { id: "deer-3", species: "deer", variant: 0, cx: -218, cz: -72, rx: 11, rz: 8, speed: 0.25, phase: 2.0, scale: 1.08, hasAntlersOrMane: true },
  { id: "deer-4", species: "deer", variant: 1, cx: -236, cz: -84, rx: 9, rz: 7, speed: 0.21, phase: 3.1, scale: 0.94, hasAntlersOrMane: false },
  { id: "deer-5", species: "deer", variant: 0, cx: -68, cz: -66, rx: 9, rz: 7, speed: 0.23, phase: 4.0, scale: 1.05, hasAntlersOrMane: true },
  { id: "deer-6", species: "deer", variant: 1, cx: -54, cz: -74, rx: 8, rz: 6, speed: 0.22, phase: 4.9, scale: 0.96, hasAntlersOrMane: false },
  { id: "deer-7", species: "deer", variant: 0, cx: 68, cz: -62, rx: 9, rz: 7, speed: 0.24, phase: 5.4, scale: 1.04, hasAntlersOrMane: true },
  { id: "deer-8", species: "deer", variant: 1, cx: 62, cz: 46, rx: 8, rz: 6, speed: 0.22, phase: 6.0, scale: 0.95, hasAntlersOrMane: false },

  // 4. Wolves (6): Western Woodlands (x < -215) and northern frost edge (z < -230).
  { id: "wolf-1", species: "wolf", variant: 0, cx: -248, cz: 112, rx: 12, rz: 9, speed: 0.34, phase: 0.4, scale: 1.02 },
  { id: "wolf-2", species: "wolf", variant: 1, cx: -268, cz: 98, rx: 11, rz: 8, speed: 0.36, phase: 1.5, scale: 0.96 },
  { id: "wolf-3", species: "wolf", variant: 2, cx: -255, cz: -120, rx: 12, rz: 9, speed: 0.33, phase: 2.7, scale: 1.05 },
  { id: "wolf-4", species: "wolf", variant: 0, cx: -282, cz: -135, rx: 11, rz: 8, speed: 0.35, phase: 3.6, scale: 0.98 },
  { id: "wolf-5", species: "wolf", variant: 1, cx: -88, cz: -255, rx: 13, rz: 8, speed: 0.34, phase: 4.5, scale: 1.04 },
  { id: "wolf-6", species: "wolf", variant: 2, cx: 76, cz: -252, rx: 12, rz: 8, speed: 0.32, phase: 5.3, scale: 1.0 },

  // 5. Brown Bears (4): Western Woodlands x in [-360, -230] and Eastern Highlands x in [230, 360].
  { id: "bear-1", species: "bear", variant: 0, cx: -292, cz: 148, rx: 10, rz: 8, speed: 0.18, phase: 0.3, scale: 1.05 },
  { id: "bear-2", species: "bear", variant: 1, cx: -328, cz: -92, rx: 11, rz: 8, speed: 0.16, phase: 2.2, scale: 0.98 },
  { id: "bear-3", species: "bear", variant: 0, cx: 286, cz: -145, rx: 10, rz: 8, speed: 0.17, phase: 3.8, scale: 1.08 },
  { id: "bear-4", species: "bear", variant: 1, cx: 318, cz: 118, rx: 10, rz: 8, speed: 0.19, phase: 5.1, scale: 1.0 },

  // 6. Lions (5): Southern Dunes (z in [250, 480]), clear of Sunhaven (-56, 404) & Blackglass Ward (112, 512, r=76).
  { id: "lion-1", species: "lion", variant: 0, cx: -188, cz: 332, rx: 11, rz: 9, speed: 0.25, phase: 0.5, scale: 1.06, hasAntlersOrMane: true },
  { id: "lion-2", species: "lion", variant: 1, cx: -196, cz: 416, rx: 12, rz: 8, speed: 0.27, phase: 1.8, scale: 0.96, hasAntlersOrMane: false },
  { id: "lion-3", species: "lion", variant: 0, cx: -128, cz: 462, rx: 11, rz: 7, speed: 0.24, phase: 2.9, scale: 1.08, hasAntlersOrMane: true },
  { id: "lion-4", species: "lion", variant: 1, cx: -18, cz: 306, rx: 11, rz: 8, speed: 0.26, phase: 4.1, scale: 0.95, hasAntlersOrMane: false },
  { id: "lion-5", species: "lion", variant: 0, cx: 18, cz: 342, rx: 10, rz: 8, speed: 0.24, phase: 5.2, scale: 1.04, hasAntlersOrMane: true },

  // 7. Polar Bears (4): Northern Snowfields (z in [-470, -250]), clear of Frosthaven (-56, -404).
  { id: "pbear-1", species: "polarBear", variant: 0, cx: -165, cz: -312, rx: 11, rz: 9, speed: 0.16, phase: 0.8, scale: 1.06 },
  { id: "pbear-2", species: "polarBear", variant: 0, cx: 138, cz: -318, rx: 12, rz: 8, speed: 0.17, phase: 2.4, scale: 1.02 },
  { id: "pbear-3", species: "polarBear", variant: 0, cx: -135, cz: -446, rx: 11, rz: 8, speed: 0.15, phase: 4.0, scale: 1.08 },
  { id: "pbear-4", species: "polarBear", variant: 0, cx: 112, cz: -442, rx: 12, rz: 8, speed: 0.16, phase: 5.6, scale: 1.0 },

  // 8. Penguins (8): Two cozy waddling colonies near (-15, -310) and (85, -365).
  { id: "peng-1", species: "penguin", variant: 0, cx: -17, cz: -308, rx: 2.2, rz: 1.8, speed: 0.42, phase: 0.2, scale: 1.0 },
  { id: "peng-2", species: "penguin", variant: 0, cx: -12, cz: -312, rx: 2.0, rz: 2.2, speed: 0.39, phase: 1.6, scale: 0.94 },
  { id: "peng-3", species: "penguin", variant: 0, cx: -14, cz: -305, rx: 1.9, rz: 1.9, speed: 0.44, phase: 3.1, scale: 1.04 },
  { id: "peng-4", species: "penguin", variant: 0, cx: -20, cz: -314, rx: 2.4, rz: 1.7, speed: 0.37, phase: 4.5, scale: 0.92 },
  { id: "peng-5", species: "penguin", variant: 0, cx: 83, cz: -363, rx: 2.3, rz: 1.8, speed: 0.41, phase: 0.9, scale: 1.02 },
  { id: "peng-6", species: "penguin", variant: 0, cx: 88, cz: -367, rx: 2.1, rz: 2.1, speed: 0.38, phase: 2.3, scale: 0.95 },
  { id: "peng-7", species: "penguin", variant: 0, cx: 86, cz: -360, rx: 1.8, rz: 2.0, speed: 0.43, phase: 3.8, scale: 1.0 },
  { id: "peng-8", species: "penguin", variant: 0, cx: 80, cz: -369, rx: 2.4, rz: 1.9, speed: 0.36, phase: 5.2, scale: 0.93 },

  // 9. Foxes (4): 2 red foxes in Western Woodlands/meadow fringes, 2 arctic white foxes in Snowfields.
  { id: "fox-1", species: "fox", variant: 0, cx: -224, cz: 94, rx: 8, rz: 6, speed: 0.44, phase: 0.7, scale: 1.0, arctic: false },
  { id: "fox-2", species: "fox", variant: 0, cx: -208, cz: -66, rx: 7, rz: 6, speed: 0.46, phase: 2.6, scale: 0.96, arctic: false },
  { id: "fox-3", species: "fox", variant: 1, cx: -116, cz: -292, rx: 8, rz: 7, speed: 0.45, phase: 4.1, scale: 1.0, arctic: true },
  { id: "fox-4", species: "fox", variant: 1, cx: 48, cz: -282, rx: 8, rz: 6, speed: 0.42, phase: 5.4, scale: 0.97, arctic: true },

  // 10. Mountain Goats / Rams (4): Eastern Highlands (x in [240, 385]).
  { id: "goat-1", species: "goat", variant: 0, cx: 258, cz: 92, rx: 8, rz: 7, speed: 0.30, phase: 0.5, scale: 1.02 },
  { id: "goat-2", species: "goat", variant: 1, cx: 314, cz: 140, rx: 9, rz: 6, speed: 0.28, phase: 2.1, scale: 0.98 },
  { id: "goat-3", species: "goat", variant: 0, cx: 280, cz: -108, rx: 8, rz: 7, speed: 0.31, phase: 3.7, scale: 1.05 },
  { id: "goat-4", species: "goat", variant: 1, cx: 352, cz: -78, rx: 8, rz: 6, speed: 0.27, phase: 5.0, scale: 1.0 },

  // 11. Camels (3): Southern Dunes near Sunhaven Oasis perimeter.
  { id: "camel-1", species: "camel", variant: 0, cx: -90, cz: 392, rx: 6, rz: 5, speed: 0.19, phase: 0.4, scale: 1.04, doubleHump: false },
  { id: "camel-2", species: "camel", variant: 1, cx: -22, cz: 418, rx: 6, rz: 5, speed: 0.18, phase: 2.3, scale: 1.0, doubleHump: true },
  { id: "camel-3", species: "camel", variant: 0, cx: -80, cz: 430, rx: 5.5, rz: 5, speed: 0.17, phase: 4.2, scale: 0.97, doubleHump: false },

  // 12. Wild Rabbits (6): Golden Acre Farmlands and Greenvalley meadow edges.
  { id: "rabbit-1", species: "rabbit", variant: 0, cx: 88, cz: 118, rx: 4.2, rz: 3.2, speed: 0.36, phase: 0.3, scale: 1.0 },
  { id: "rabbit-2", species: "rabbit", variant: 1, cx: 136, cz: 98, rx: 3.8, rz: 3.6, speed: 0.38, phase: 1.4, scale: 0.95 },
  { id: "rabbit-3", species: "rabbit", variant: 2, cx: 124, cz: 62, rx: 4.0, rz: 3.0, speed: 0.35, phase: 2.6, scale: 1.02 },
  { id: "rabbit-4", species: "rabbit", variant: 0, cx: -48, cz: 42, rx: 4.5, rz: 3.5, speed: 0.37, phase: 3.7, scale: 0.96 },
  { id: "rabbit-5", species: "rabbit", variant: 1, cx: 52, cz: 34, rx: 4.2, rz: 3.4, speed: 0.34, phase: 4.8, scale: 1.0 },
  { id: "rabbit-6", species: "rabbit", variant: 2, cx: -58, cz: -68, rx: 4.4, rz: 3.2, speed: 0.36, phase: 5.9, scale: 0.98 },
];

// 28 River Fish across x in [-220, 220], z in [-32.0, -26.0], strictly submerged y in [-0.74, -0.46].
const RIVER_FISH: RiverFishSpec[] = Array.from({ length: 28 }, (_, i) => {
  const speciesOrder: readonly ("trout" | "koi" | "bass")[] = ["trout", "koi", "bass"];
  const species = speciesOrder[i % 3]!;
  const span = 420 / 28;
  const cx = -210 + i * span + (seeded(i + 1) - 0.5) * 6;
  const rz = 0.8 + seeded(i + 41) * 0.95;
  const czBase = -29.0 + (seeded(i + 17) - 0.5) * 2.2;
  const cz = clamp(czBase, RIVER_Z_MIN + rz + 0.05, RIVER_Z_MAX - rz - 0.05);
  const rx = 3.5 + seeded(i + 73) * 5.0;
  const y = RIVER_Y_MIN + 0.05 + seeded(i + 99) * (RIVER_Y_MAX - RIVER_Y_MIN - 0.1);
  return {
    id: `rfish-${i}`,
    species,
    cx,
    cz,
    rx,
    rz,
    y,
    yAmp: 0.03 + seeded(i + 123) * 0.02,
    speed: 0.28 + seeded(i + 149) * 0.22,
    phase: seeded(i + 181) * Math.PI * 2,
    scale: 0.78 + seeded(i + 211) * 0.48,
  };
});

// 36 Ocean Fish in 6 schooling clusters of 6 inside x in [622, 748], z in [-220, 220], y in [-3.15, -2.76].
const OCEAN_SCHOOL_CENTERS: readonly [number, number, "tang" | "reef" | "mackerel", number][] = [
  [652, -165, "tang", -2.92],
  [712, -95, "mackerel", -2.98],
  [644, -12, "reef", -2.86],
  [724, 52, "tang", -3.02],
  [668, 128, "reef", -2.90],
  [708, 185, "mackerel", -2.96],
];

const OCEAN_FISH: SeaFishSpec[] = OCEAN_SCHOOL_CENTERS.flatMap(([scx, scz, species, sy], sIdx) =>
  Array.from({ length: 6 }, (_, fIdx) => {
    const idx = sIdx * 6 + fIdx;
    const rx = 8 + seeded(idx + 301) * 10;
    const rz = 12 + seeded(idx + 337) * 14;
    return {
      id: `ofish-${idx}`,
      species,
      cx: clamp(scx + (fIdx - 2.5) * 2.2, 622 + rx, 748 - rx),
      cz: clamp(scz + (seeded(idx + 373) - 0.5) * 8, -220 + rz, 220 - rz),
      rx,
      rz,
      y: clamp(sy + (seeded(idx + 409) - 0.5) * 0.22, -3.14, -2.78),
      speed: 0.28 + seeded(idx + 431) * 0.14,
      phase: sIdx * 1.1 + fIdx * 0.34,
      scale: 0.85 + seeded(idx + 467) * 0.45,
    };
  }),
);

// 4 Leaping Dolphins around (665, -2.6, -40) and (680, -2.6, 85).
const DOLPHINS: DolphinSpec[] = [
  { id: "dolphin-1", cx: 665, cz: -40, radius: 16, speed: 0.28, phase: 0.0, leapFreq: 2.0, scale: 1.08 },
  { id: "dolphin-2", cx: 665, cz: -40, radius: 19, speed: 0.28, phase: 0.55, leapFreq: 2.0, scale: 0.96 },
  { id: "dolphin-3", cx: 680, cz: 85, radius: 18, speed: 0.25, phase: 1.8, leapFreq: 2.0, scale: 1.12 },
  { id: "dolphin-4", cx: 680, cz: 85, radius: 15, speed: 0.25, phase: 2.38, leapFreq: 2.0, scale: 1.0 },
];

// 4 Manta Rays gliding smoothly just under y = -2.92.
const MANTA_RAYS: RaySpec[] = [
  { id: "ray-1", cx: 646, cz: -128, rx: 14, rz: 18, y: -2.92, speed: 0.13, phase: 0.3, scale: 1.1 },
  { id: "ray-2", cx: 702, cz: -18, rx: 16, rz: 20, y: -2.92, speed: 0.11, phase: 2.1, scale: 1.2 },
  { id: "ray-3", cx: 654, cz: 108, rx: 13, rz: 17, y: -2.92, speed: 0.12, phase: 3.9, scale: 1.0 },
  { id: "ray-4", cx: 722, cz: 158, rx: 15, rz: 18, y: -2.92, speed: 0.10, phase: 5.0, scale: 1.15 },
];

// 4 Sea Turtles paddling gracefully at y = -2.84.
const SEA_TURTLES: TurtleSpec[] = [
  { id: "turtle-1", cx: 636, cz: -82, rx: 9, rz: 12, y: -2.84, speed: 0.10, phase: 0.6, scale: 1.05 },
  { id: "turtle-2", cx: 688, cz: 18, rx: 11, rz: 13, y: -2.84, speed: 0.09, phase: 2.4, scale: 1.15 },
  { id: "turtle-3", cx: 648, cz: 62, rx: 10, rz: 11, y: -2.84, speed: 0.11, phase: 4.1, scale: 0.96 },
  { id: "turtle-4", cx: 708, cz: -146, rx: 12, rz: 12, y: -2.84, speed: 0.095, phase: 5.5, scale: 1.08 },
];

interface ResourceBank {
  geos: {
    sphereLow: SphereGeometry;
    sphereMed: SphereGeometry;
    box: BoxGeometry;
    cyl8: CylinderGeometry;
    cyl6: CylinderGeometry;
    cone6: ConeGeometry;
    cone8: ConeGeometry;
    torusHorn: TorusGeometry;
    finTri: ConeGeometry;
  };
  mats: {
    eyeDark: MeshStandardMaterial;
    eyeAmber: MeshStandardMaterial;
    noseDark: MeshStandardMaterial;
    ivory: MeshStandardMaterial;
    hoofDark: MeshStandardMaterial;
    antlerBone: MeshStandardMaterial;
    catCoats: MeshStandardMaterial[];
    catBelly: MeshStandardMaterial;
    catDark: MeshStandardMaterial;
    dogCoats: MeshStandardMaterial[];
    dogSnoutLight: MeshStandardMaterial;
    dogSnoutDark: MeshStandardMaterial;
    deerCoat: MeshStandardMaterial;
    deerDoeCoat: MeshStandardMaterial;
    wolfCoats: MeshStandardMaterial[];
    wolfBelly: MeshStandardMaterial;
    bearCoats: MeshStandardMaterial[];
    lionCoat: MeshStandardMaterial;
    lionessCoat: MeshStandardMaterial;
    lionMane: MeshStandardMaterial;
    polarCoat: MeshStandardMaterial;
    pengBack: MeshStandardMaterial;
    pengBelly: MeshStandardMaterial;
    pengOrange: MeshStandardMaterial;
    foxRed: MeshStandardMaterial;
    foxArctic: MeshStandardMaterial;
    goatCoats: MeshStandardMaterial[];
    goatHorn: MeshStandardMaterial;
    camelCoats: MeshStandardMaterial[];
    rabbitCoats: MeshStandardMaterial[];
    troutBody: MeshStandardMaterial;
    troutFin: MeshStandardMaterial;
    koiBody: MeshStandardMaterial;
    koiFin: MeshStandardMaterial;
    bassBody: MeshStandardMaterial;
    bassFin: MeshStandardMaterial;
    tangBody: MeshStandardMaterial;
    tangTail: MeshStandardMaterial;
    reefBody: MeshStandardMaterial;
    reefFin: MeshStandardMaterial;
    mackerelBody: MeshStandardMaterial;
    dolphinBack: MeshStandardMaterial;
    dolphinBelly: MeshStandardMaterial;
    rayTop: MeshStandardMaterial;
    rayBottom: MeshStandardMaterial;
    turtleShell: MeshStandardMaterial;
    turtleRim: MeshStandardMaterial;
    turtleSkin: MeshStandardMaterial;
  };
  dispose: () => void;
}

function createResources(): ResourceBank {
  const mat = (color: string, roughness = 0.78, metalness = 0.04) =>
    new MeshStandardMaterial({ color, roughness, metalness });

  const geos = {
    sphereLow: new SphereGeometry(1, 10, 8),
    sphereMed: new SphereGeometry(1, 12, 10),
    box: new BoxGeometry(1, 1, 1),
    cyl8: new CylinderGeometry(0.85, 1.0, 1, 8),
    cyl6: new CylinderGeometry(0.8, 1.0, 1, 6),
    cone6: new ConeGeometry(1, 1, 6),
    cone8: new ConeGeometry(1, 1, 8),
    torusHorn: new TorusGeometry(1, 0.28, 6, 10, Math.PI * 1.15),
    finTri: new ConeGeometry(1, 1, 4),
  };

  const mats = {
    eyeDark: mat("#16181c", 0.22, 0.12),
    eyeAmber: mat("#d6a33a", 0.2, 0.1),
    noseDark: mat("#1f1d1d", 0.45, 0.05),
    ivory: mat("#f2efe8", 0.85, 0.02),
    hoofDark: mat("#2e2925", 0.65, 0.06),
    antlerBone: mat("#b7a180", 0.72, 0.03),
    catCoats: [
      mat("#d4833d", 0.82),
      mat("#26282e", 0.8),
      mat("#8d9299", 0.82),
      mat("#e7dcc8", 0.84),
    ],
    catBelly: mat("#efe9df", 0.86),
    catDark: mat("#4b3426", 0.84),
    dogCoats: [
      mat("#d5a254", 0.84),
      mat("#737a84", 0.82),
      mat("#7d4c2c", 0.84),
    ],
    dogSnoutLight: mat("#dfd8cc", 0.86),
    dogSnoutDark: mat("#3a2b22", 0.82),
    deerCoat: mat("#a5774b", 0.82),
    deerDoeCoat: mat("#b58a5e", 0.84),
    wolfCoats: [
      mat("#6d7278", 0.85),
      mat("#90969c", 0.84),
      mat("#4f545a", 0.86),
    ],
    wolfBelly: mat("#c8ccd0", 0.88),
    bearCoats: [
      mat("#5d3e28", 0.9),
      mat("#4a301e", 0.9),
    ],
    lionCoat: mat("#c89b55", 0.8),
    lionessCoat: mat("#cfa667", 0.82),
    lionMane: mat("#5c3618", 0.92),
    polarCoat: mat("#eaedf0", 0.86),
    pengBack: mat("#1d232b", 0.62),
    pengBelly: mat("#f2f5f8", 0.7),
    pengOrange: mat("#e47c24", 0.55),
    foxRed: mat("#c95c24", 0.8),
    foxArctic: mat("#ecf0f4", 0.86),
    goatCoats: [
      mat("#dad4c8", 0.88),
      mat("#8d8f93", 0.88),
    ],
    goatHorn: mat("#6d6252", 0.68),
    camelCoats: [
      mat("#c9a270", 0.88),
      mat("#b38b59", 0.88),
    ],
    rabbitCoats: [
      mat("#8d7158", 0.88),
      mat("#9c9892", 0.88),
      mat("#d2c6b4", 0.88),
    ],
    troutBody: mat("#82a9be", 0.34, 0.28),
    troutFin: mat("#b5c9d1", 0.42, 0.14),
    koiBody: mat("#e6822b", 0.32, 0.2),
    koiFin: mat("#f3c56e", 0.4, 0.12),
    bassBody: mat("#4d7d62", 0.35, 0.22),
    bassFin: mat("#9cb698", 0.42, 0.12),
    tangBody: mat("#1f6fe5", 0.28, 0.22),
    tangTail: mat("#f2c94c", 0.32, 0.16),
    reefBody: mat("#ea6f3c", 0.32, 0.18),
    reefFin: mat("#f4b56a", 0.38, 0.12),
    mackerelBody: mat("#b8c8d6", 0.22, 0.42),
    dolphinBack: mat("#6d87a1", 0.28, 0.22),
    dolphinBelly: mat("#d6e0ea", 0.32, 0.16),
    rayTop: mat("#243043", 0.36, 0.18),
    rayBottom: mat("#b4bfc9", 0.42, 0.12),
    turtleShell: mat("#486940", 0.56, 0.08),
    turtleRim: mat("#6f844c", 0.62, 0.06),
    turtleSkin: mat("#89a068", 0.58, 0.06),
  };

  const dispose = () => {
    const geoValues = Object.values(geos) as BufferGeometry[];
    for (let i = 0; i < geoValues.length; i++) geoValues[i]!.dispose();
    const matValues = Object.values(mats);
    for (let i = 0; i < matValues.length; i++) {
      const entry = matValues[i]!;
      if (Array.isArray(entry)) {
        for (let j = 0; j < entry.length; j++) entry[j]!.dispose();
      } else {
        (entry as Material).dispose();
      }
    }
  };

  return { geos, mats, dispose };
}

function QuadLegs({
  refs,
  geos,
  legMat,
  pawMat,
  xSpread,
  frontZ,
  backZ,
  pivotY,
  upperH,
  pawH,
  radius,
  pawScale,
}: {
  refs: LandRigRefs;
  geos: ResourceBank["geos"];
  legMat: Material;
  pawMat: Material;
  xSpread: number;
  frontZ: number;
  backZ: number;
  pivotY: number;
  upperH: number;
  pawH: number;
  radius: number;
  pawScale: [number, number, number];
}) {
  const legCenterY = -upperH * 0.5;
  const pawCenterY = -pivotY + pawH * 0.5;
  return (
    <>
      <group ref={(el) => { refs.fl = el; }} position={[xSpread, pivotY, frontZ]}>
        <mesh geometry={geos.cyl6} material={legMat} position={[0, legCenterY, 0]} scale={[radius, upperH, radius]} castShadow />
        <mesh geometry={geos.sphereLow} material={pawMat} position={[0, pawCenterY, pawScale[2] * 0.25]} scale={[pawScale[0], pawH * 0.5, pawScale[2]]} />
      </group>
      <group ref={(el) => { refs.fr = el; }} position={[-xSpread, pivotY, frontZ]}>
        <mesh geometry={geos.cyl6} material={legMat} position={[0, legCenterY, 0]} scale={[radius, upperH, radius]} castShadow />
        <mesh geometry={geos.sphereLow} material={pawMat} position={[0, pawCenterY, pawScale[2] * 0.25]} scale={[pawScale[0], pawH * 0.5, pawScale[2]]} />
      </group>
      <group ref={(el) => { refs.bl = el; }} position={[xSpread, pivotY, backZ]}>
        <mesh geometry={geos.cyl6} material={legMat} position={[0, legCenterY, 0]} scale={[radius * 1.08, upperH, radius * 1.1]} castShadow />
        <mesh geometry={geos.sphereLow} material={pawMat} position={[0, pawCenterY, pawScale[2] * 0.25]} scale={[pawScale[0], pawH * 0.5, pawScale[2]]} />
      </group>
      <group ref={(el) => { refs.br = el; }} position={[-xSpread, pivotY, backZ]}>
        <mesh geometry={geos.cyl6} material={legMat} position={[0, legCenterY, 0]} scale={[radius * 1.08, upperH, radius * 1.1]} castShadow />
        <mesh geometry={geos.sphereLow} material={pawMat} position={[0, pawCenterY, pawScale[2] * 0.25]} scale={[pawScale[0], pawH * 0.5, pawScale[2]]} />
      </group>
    </>
  );
}

function LandAnimalMesh({
  spec,
  bank,
  refs,
}: {
  spec: LandAnimalSpec;
  bank: ResourceBank;
  refs: LandRigRefs;
}) {
  const { geos, mats } = bank;

  if (spec.species === "cat") {
    const coat = mats.catCoats[spec.variant % mats.catCoats.length]!;
    const belly = spec.variant === 1 ? mats.catBelly : coat;
    const paw = spec.variant === 1 || spec.variant === 3 ? mats.catBelly : coat;
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        <QuadLegs refs={refs} geos={geos} legMat={coat} pawMat={paw} xSpread={0.08} frontZ={0.18} backZ={-0.17} pivotY={0.25} upperH={0.21} pawH={0.04} radius={0.028} pawScale={[0.032, 0.02, 0.04]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 0.30, 0]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.115, 0.105, 0.26]} castShadow />
          <mesh geometry={geos.sphereLow} material={belly} position={[0, -0.045, 0.04]} scale={[0.085, 0.06, 0.17]} />
          {spec.variant === 3 && (
            <mesh geometry={geos.sphereLow} material={mats.catDark} position={[0.05, 0.05, -0.04]} scale={[0.065, 0.055, 0.09]} />
          )}
          <group ref={(el) => { refs.head = el; }} position={[0, 0.095, 0.25]}>
            <mesh geometry={geos.sphereMed} material={coat} scale={[0.095, 0.085, 0.095]} castShadow />
            <mesh geometry={geos.sphereLow} material={belly} position={[0, -0.024, 0.075]} scale={[0.045, 0.032, 0.04]} />
            <mesh geometry={geos.sphereLow} material={mats.noseDark} position={[0, -0.012, 0.11]} scale={[0.015, 0.012, 0.012]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeAmber} position={[0.042, 0.02, 0.08]} scale={[0.015, 0.016, 0.012]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeAmber} position={[-0.042, 0.02, 0.08]} scale={[0.015, 0.016, 0.012]} />
            <group ref={(el) => { refs.earL = el; }} position={[0.055, 0.075, 0.01]} rotation={[0.12, 0, -0.25]}>
              <mesh geometry={geos.cone6} material={coat} scale={[0.03, 0.075, 0.025]} />
            </group>
            <group ref={(el) => { refs.earR = el; }} position={[-0.055, 0.075, 0.01]} rotation={[0.12, 0, 0.25]}>
              <mesh geometry={geos.cone6} material={coat} scale={[0.03, 0.075, 0.025]} />
            </group>
          </group>
          <group ref={(el) => { refs.tail = el; }} position={[0, 0.055, -0.24]} rotation={[0.5, 0, 0]}>
            <mesh geometry={geos.cyl6} material={coat} position={[0, 0.11, -0.03]} rotation={[0.25, 0, 0]} scale={[0.022, 0.22, 0.022]} />
            <group ref={(el) => { refs.tailTip = el; }} position={[0, 0.21, -0.06]} rotation={[0.45, 0, 0]}>
              <mesh geometry={geos.cyl6} material={spec.variant === 1 ? mats.catBelly : coat} position={[0, 0.08, 0]} scale={[0.018, 0.16, 0.018]} />
            </group>
          </group>
        </group>
      </group>
    );
  }

  if (spec.species === "dog") {
    const coat = mats.dogCoats[spec.variant % mats.dogCoats.length]!;
    const muzzle = spec.variant === 2 ? mats.dogSnoutDark : mats.dogSnoutLight;
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        <QuadLegs refs={refs} geos={geos} legMat={coat} pawMat={muzzle} xSpread={0.125} frontZ={0.26} backZ={-0.25} pivotY={0.36} upperH={0.31} pawH={0.05} radius={0.042} pawScale={[0.048, 0.025, 0.062]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 0.44, 0]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.17, 0.155, 0.36]} castShadow />
          <mesh geometry={geos.sphereLow} material={muzzle} position={[0, -0.05, 0.18]} scale={[0.12, 0.11, 0.16]} />
          <group ref={(el) => { refs.neck = el; }} position={[0, 0.09, 0.30]}>
            <mesh geometry={geos.cyl6} material={coat} position={[0, 0.07, 0.04]} rotation={[0.48, 0, 0]} scale={[0.095, 0.18, 0.095]} />
            <group ref={(el) => { refs.head = el; }} position={[0, 0.16, 0.10]}>
              <mesh geometry={geos.sphereMed} material={coat} scale={[0.12, 0.105, 0.13]} castShadow />
              <mesh geometry={geos.sphereLow} material={muzzle} position={[0, -0.025, 0.12]} scale={[0.058, 0.048, 0.088]} />
              <mesh geometry={geos.sphereLow} material={mats.noseDark} position={[0, -0.005, 0.20]} scale={[0.024, 0.018, 0.018]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[0.055, 0.032, 0.105]} scale={[0.017, 0.017, 0.014]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[-0.055, 0.032, 0.105]} scale={[0.017, 0.017, 0.014]} />
              <group ref={(el) => { refs.earL = el; }} position={[0.105, 0.015, -0.01]} rotation={[0.15, 0, -0.35]}>
                <mesh geometry={geos.box} material={spec.variant === 1 ? coat : mats.dogSnoutDark} position={[0, -0.06, 0]} scale={[0.032, 0.13, 0.085]} />
              </group>
              <group ref={(el) => { refs.earR = el; }} position={[-0.105, 0.015, -0.01]} rotation={[0.15, 0, 0.35]}>
                <mesh geometry={geos.box} material={spec.variant === 1 ? coat : mats.dogSnoutDark} position={[0, -0.06, 0]} scale={[0.032, 0.13, 0.085]} />
              </group>
            </group>
          </group>
          <group ref={(el) => { refs.tail = el; }} position={[0, 0.08, -0.34]} rotation={[-0.65, 0, 0]}>
            <mesh geometry={geos.cyl6} material={coat} position={[0, 0.14, 0]} scale={[0.032, 0.28, 0.032]} />
          </group>
        </group>
      </group>
    );
  }

  if (spec.species === "deer") {
    const coat = spec.hasAntlersOrMane ? mats.deerCoat : mats.deerDoeCoat;
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        <QuadLegs refs={refs} geos={geos} legMat={coat} pawMat={mats.hoofDark} xSpread={0.175} frontZ={0.44} backZ={-0.44} pivotY={0.78} upperH={0.72} pawH={0.06} radius={0.04} pawScale={[0.042, 0.03, 0.055]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 0.90, 0]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.24, 0.23, 0.56]} castShadow />
          <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, -0.10, 0.02]} scale={[0.18, 0.13, 0.42]} />
          <group ref={(el) => { refs.neck = el; }} position={[0, 0.12, 0.44]}>
            <mesh geometry={geos.cyl8} material={coat} position={[0, 0.26, 0.10]} rotation={[0.36, 0, 0]} scale={[0.11, 0.56, 0.11]} castShadow />
            <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, 0.14, 0.16]} scale={[0.085, 0.19, 0.06]} />
            <group ref={(el) => { refs.head = el; }} position={[0, 0.52, 0.22]}>
              <mesh geometry={geos.sphereMed} material={coat} scale={[0.115, 0.105, 0.16]} castShadow />
              <mesh geometry={geos.sphereLow} material={coat} position={[0, -0.025, 0.15]} scale={[0.058, 0.052, 0.12]} />
              <mesh geometry={geos.sphereLow} material={mats.noseDark} position={[0, -0.015, 0.26]} scale={[0.028, 0.022, 0.02]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[0.075, 0.03, 0.11]} scale={[0.02, 0.02, 0.016]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[-0.075, 0.03, 0.11]} scale={[0.02, 0.02, 0.016]} />
              <group ref={(el) => { refs.earL = el; }} position={[0.095, 0.085, -0.02]} rotation={[-0.25, 0.25, -0.7]}>
                <mesh geometry={geos.sphereLow} material={coat} scale={[0.032, 0.095, 0.055]} />
              </group>
              <group ref={(el) => { refs.earR = el; }} position={[-0.095, 0.085, -0.02]} rotation={[-0.25, -0.25, 0.7]}>
                <mesh geometry={geos.sphereLow} material={coat} scale={[0.032, 0.095, 0.055]} />
              </group>
              {spec.hasAntlersOrMane && (
                <>
                  <group position={[0.055, 0.09, -0.02]} rotation={[-0.25, 0, -0.35]}>
                    <mesh geometry={geos.cyl6} material={mats.antlerBone} position={[0, 0.19, 0]} scale={[0.018, 0.38, 0.018]} />
                    <mesh geometry={geos.cyl6} material={mats.antlerBone} position={[0.07, 0.25, 0.05]} rotation={[0.45, 0, -0.65]} scale={[0.013, 0.22, 0.013]} />
                    <mesh geometry={geos.cyl6} material={mats.antlerBone} position={[0.05, 0.35, -0.06]} rotation={[-0.4, 0, -0.5]} scale={[0.012, 0.20, 0.012]} />
                  </group>
                  <group position={[-0.055, 0.09, -0.02]} rotation={[-0.25, 0, 0.35]}>
                    <mesh geometry={geos.cyl6} material={mats.antlerBone} position={[0, 0.19, 0]} scale={[0.018, 0.38, 0.018]} />
                    <mesh geometry={geos.cyl6} material={mats.antlerBone} position={[-0.07, 0.25, 0.05]} rotation={[0.45, 0, 0.65]} scale={[0.013, 0.22, 0.013]} />
                    <mesh geometry={geos.cyl6} material={mats.antlerBone} position={[-0.05, 0.35, -0.06]} rotation={[-0.4, 0, 0.5]} scale={[0.012, 0.20, 0.012]} />
                  </group>
                </>
              )}
            </group>
          </group>
          <group ref={(el) => { refs.tail = el; }} position={[0, 0.05, -0.54]} rotation={[-0.35, 0, 0]}>
            <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, -0.04, -0.04]} scale={[0.07, 0.09, 0.05]} />
          </group>
        </group>
      </group>
    );
  }

  if (spec.species === "wolf") {
    const coat = mats.wolfCoats[spec.variant % mats.wolfCoats.length]!;
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        <QuadLegs refs={refs} geos={geos} legMat={coat} pawMat={mats.wolfBelly} xSpread={0.145} frontZ={0.34} backZ={-0.34} pivotY={0.44} upperH={0.38} pawH={0.06} radius={0.046} pawScale={[0.052, 0.03, 0.068]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 0.52, 0]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.19, 0.175, 0.45]} castShadow />
          <mesh geometry={geos.sphereLow} material={mats.wolfBelly} position={[0, -0.06, 0.12]} scale={[0.14, 0.12, 0.32]} />
          <group ref={(el) => { refs.neck = el; }} position={[0, 0.08, 0.37]}>
            <mesh geometry={geos.cyl6} material={coat} position={[0, 0.06, 0.06]} rotation={[0.72, 0, 0]} scale={[0.12, 0.22, 0.11]} />
            <group ref={(el) => { refs.head = el; }} position={[0, 0.11, 0.18]}>
              <mesh geometry={geos.sphereMed} material={coat} scale={[0.125, 0.105, 0.14]} castShadow />
              <mesh geometry={geos.cone6} material={coat} position={[0, -0.02, 0.17]} rotation={[Math.PI / 2, 0, 0]} scale={[0.072, 0.20, 0.058]} />
              <mesh geometry={geos.sphereLow} material={mats.noseDark} position={[0, -0.012, 0.26]} scale={[0.024, 0.02, 0.018]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeAmber} position={[0.058, 0.032, 0.115]} scale={[0.018, 0.016, 0.014]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeAmber} position={[-0.058, 0.032, 0.115]} scale={[0.018, 0.016, 0.014]} />
              <group ref={(el) => { refs.earL = el; }} position={[0.068, 0.095, -0.01]} rotation={[0.15, 0, -0.18]}>
                <mesh geometry={geos.cone6} material={coat} scale={[0.036, 0.095, 0.032]} />
              </group>
              <group ref={(el) => { refs.earR = el; }} position={[-0.068, 0.095, -0.01]} rotation={[0.15, 0, 0.18]}>
                <mesh geometry={geos.cone6} material={coat} scale={[0.036, 0.095, 0.032]} />
              </group>
            </group>
          </group>
          <group ref={(el) => { refs.tail = el; }} position={[0, 0.04, -0.43]} rotation={[1.15, 0, 0]}>
            <mesh geometry={geos.sphereLow} material={coat} position={[0, -0.18, 0]} scale={[0.065, 0.24, 0.065]} />
          </group>
        </group>
      </group>
    );
  }

  if (spec.species === "bear" || spec.species === "polarBear") {
    const coat = spec.species === "polarBear" ? mats.polarCoat : mats.bearCoats[spec.variant % mats.bearCoats.length]!;
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        <QuadLegs refs={refs} geos={geos} legMat={coat} pawMat={coat} xSpread={0.30} frontZ={0.48} backZ={-0.46} pivotY={0.52} upperH={0.42} pawH={0.10} radius={0.135} pawScale={[0.14, 0.05, 0.18]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 0.72, 0]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.46, 0.42, 0.72]} castShadow />
          {/* hunched massive shoulders */}
          <mesh geometry={geos.sphereMed} material={coat} position={[0, 0.19, 0.28]} scale={[0.38, 0.34, 0.38]} castShadow />
          <group ref={(el) => { refs.head = el; }} position={[0, 0.12, 0.74]}>
            <mesh geometry={geos.sphereMed} material={coat} scale={[0.25, 0.22, 0.26]} castShadow />
            <mesh geometry={geos.sphereLow} material={coat} position={[0, -0.05, 0.22]} scale={[0.12, 0.10, 0.16]} />
            <mesh geometry={geos.sphereLow} material={mats.noseDark} position={[0, -0.015, 0.37]} scale={[0.045, 0.036, 0.032]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[0.105, 0.06, 0.22]} scale={[0.025, 0.025, 0.02]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[-0.105, 0.06, 0.22]} scale={[0.025, 0.025, 0.02]} />
            <mesh geometry={geos.sphereLow} material={coat} position={[0.17, 0.18, -0.02]} scale={[0.072, 0.072, 0.045]} />
            <mesh geometry={geos.sphereLow} material={coat} position={[-0.17, 0.18, -0.02]} scale={[0.072, 0.072, 0.045]} />
          </group>
          <group ref={(el) => { refs.tail = el; }} position={[0, 0.02, -0.68]}>
            <mesh geometry={geos.sphereLow} material={coat} scale={[0.075, 0.075, 0.085]} />
          </group>
        </group>
      </group>
    );
  }

  if (spec.species === "lion") {
    const coat = spec.hasAntlersOrMane ? mats.lionCoat : mats.lionessCoat;
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        <QuadLegs refs={refs} geos={geos} legMat={coat} pawMat={coat} xSpread={0.21} frontZ={0.44} backZ={-0.44} pivotY={0.54} upperH={0.46} pawH={0.08} radius={0.075} pawScale={[0.085, 0.04, 0.105]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 0.64, 0]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.28, 0.25, 0.62]} castShadow />
          <mesh geometry={geos.sphereMed} material={coat} position={[0, 0.04, 0.30]} scale={[0.27, 0.27, 0.28]} castShadow />
          <group ref={(el) => { refs.head = el; }} position={[0, 0.15, 0.62]}>
            {spec.hasAntlersOrMane && (
              <>
                <mesh geometry={geos.sphereMed} material={mats.lionMane} position={[0, 0.02, -0.06]} scale={[0.28, 0.29, 0.24]} castShadow />
                <mesh geometry={geos.sphereLow} material={mats.lionMane} position={[0, -0.10, -0.12]} scale={[0.24, 0.22, 0.20]} />
              </>
            )}
            <mesh geometry={geos.sphereMed} material={coat} position={[0, 0.0, 0.08]} scale={[0.165, 0.145, 0.175]} castShadow />
            <mesh geometry={geos.sphereLow} material={coat} position={[0, -0.045, 0.22]} scale={[0.095, 0.078, 0.095]} />
            <mesh geometry={geos.sphereLow} material={mats.noseDark} position={[0, -0.02, 0.31]} scale={[0.036, 0.025, 0.022]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeAmber} position={[0.072, 0.042, 0.22]} scale={[0.022, 0.018, 0.015]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeAmber} position={[-0.072, 0.042, 0.22]} scale={[0.022, 0.018, 0.015]} />
            <mesh geometry={geos.sphereLow} material={coat} position={[0.12, 0.12, 0.04]} scale={[0.048, 0.052, 0.032]} />
            <mesh geometry={geos.sphereLow} material={coat} position={[-0.12, 0.12, 0.04]} scale={[0.048, 0.052, 0.032]} />
          </group>
          <group ref={(el) => { refs.tail = el; }} position={[0, 0.05, -0.58]} rotation={[-0.7, 0, 0]}>
            <mesh geometry={geos.cyl6} material={coat} position={[0, -0.26, 0]} scale={[0.026, 0.52, 0.026]} />
            <group ref={(el) => { refs.tailTip = el; }} position={[0, -0.54, 0]}>
              <mesh geometry={geos.sphereLow} material={mats.lionMane} scale={[0.058, 0.095, 0.058]} />
            </group>
          </group>
        </group>
      </group>
    );
  }

  if (spec.species === "penguin") {
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        {/* webbed feet strictly resting at y = 0.0 */}
        <mesh geometry={geos.box} material={mats.pengOrange} position={[0.09, 0.02, 0.06]} scale={[0.09, 0.04, 0.14]} />
        <mesh geometry={geos.box} material={mats.pengOrange} position={[-0.09, 0.02, 0.06]} scale={[0.09, 0.04, 0.14]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 0.36, 0]}>
          <mesh geometry={geos.sphereMed} material={mats.pengBack} scale={[0.21, 0.33, 0.18]} castShadow />
          <mesh geometry={geos.sphereMed} material={mats.pengBelly} position={[0, -0.02, 0.065]} scale={[0.155, 0.275, 0.13]} />
          <group ref={(el) => { refs.head = el; }} position={[0, 0.31, 0.02]}>
            <mesh geometry={geos.sphereMed} material={mats.pengBack} scale={[0.135, 0.13, 0.135]} castShadow />
            <mesh geometry={geos.cone6} material={mats.pengOrange} position={[0, -0.015, 0.17]} rotation={[Math.PI / 2, 0, 0]} scale={[0.042, 0.12, 0.036]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[0.068, 0.028, 0.105]} scale={[0.02, 0.02, 0.018]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[-0.068, 0.028, 0.105]} scale={[0.02, 0.02, 0.018]} />
          </group>
          <group ref={(el) => { refs.flipL = el; }} position={[0.19, 0.13, 0.0]} rotation={[0.08, 0, -0.25]}>
            <mesh geometry={geos.sphereLow} material={mats.pengBack} position={[0.02, -0.14, 0]} scale={[0.035, 0.18, 0.075]} castShadow />
          </group>
          <group ref={(el) => { refs.flipR = el; }} position={[-0.19, 0.13, 0.0]} rotation={[0.08, 0, 0.25]}>
            <mesh geometry={geos.sphereLow} material={mats.pengBack} position={[-0.02, -0.14, 0]} scale={[0.035, 0.18, 0.075]} castShadow />
          </group>
          <mesh geometry={geos.cone6} material={mats.pengBack} position={[0, -0.24, -0.16]} rotation={[-0.9, 0, 0]} scale={[0.07, 0.14, 0.04]} />
        </group>
      </group>
    );
  }

  if (spec.species === "fox") {
    const coat = spec.arctic ? mats.foxArctic : mats.foxRed;
    const paw = spec.arctic ? mats.foxArctic : mats.noseDark;
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        <QuadLegs refs={refs} geos={geos} legMat={coat} pawMat={paw} xSpread={0.095} frontZ={0.22} backZ={-0.21} pivotY={0.28} upperH={0.24} pawH={0.04} radius={0.03} pawScale={[0.036, 0.02, 0.045]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 0.34, 0]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.125, 0.115, 0.30]} castShadow />
          <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, -0.045, 0.09]} scale={[0.095, 0.075, 0.18]} />
          <group ref={(el) => { refs.head = el; }} position={[0, 0.09, 0.28]}>
            <mesh geometry={geos.sphereMed} material={coat} scale={[0.105, 0.09, 0.11]} castShadow />
            <mesh geometry={geos.cone6} material={coat} position={[0, -0.02, 0.13]} rotation={[Math.PI / 2, 0, 0]} scale={[0.055, 0.15, 0.048]} />
            <mesh geometry={geos.sphereLow} material={mats.noseDark} position={[0, -0.014, 0.20]} scale={[0.018, 0.015, 0.014]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[0.048, 0.022, 0.09]} scale={[0.015, 0.015, 0.013]} />
            <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[-0.048, 0.022, 0.09]} scale={[0.015, 0.015, 0.013]} />
            <group ref={(el) => { refs.earL = el; }} position={[0.062, 0.09, -0.01]} rotation={[0.12, 0, -0.22]}>
              <mesh geometry={geos.cone6} material={spec.arctic ? coat : mats.noseDark} scale={[0.036, 0.105, 0.028]} />
            </group>
            <group ref={(el) => { refs.earR = el; }} position={[-0.062, 0.09, -0.01]} rotation={[0.12, 0, 0.22]}>
              <mesh geometry={geos.cone6} material={spec.arctic ? coat : mats.noseDark} scale={[0.036, 0.105, 0.028]} />
            </group>
          </group>
          <group ref={(el) => { refs.tail = el; }} position={[0, 0.03, -0.28]} rotation={[1.28, 0, 0]}>
            <mesh geometry={geos.sphereMed} material={coat} position={[0, -0.17, 0]} scale={[0.085, 0.22, 0.085]} castShadow />
            <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, -0.36, 0]} scale={[0.062, 0.085, 0.062]} />
          </group>
        </group>
      </group>
    );
  }

  if (spec.species === "goat") {
    const coat = mats.goatCoats[spec.variant % mats.goatCoats.length]!;
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        <QuadLegs refs={refs} geos={geos} legMat={coat} pawMat={mats.hoofDark} xSpread={0.16} frontZ={0.30} backZ={-0.30} pivotY={0.46} upperH={0.40} pawH={0.06} radius={0.048} pawScale={[0.048, 0.03, 0.06]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 0.56, 0]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.25, 0.23, 0.44]} castShadow />
          <group ref={(el) => { refs.neck = el; }} position={[0, 0.11, 0.34]}>
            <mesh geometry={geos.cyl6} material={coat} position={[0, 0.13, 0.06]} rotation={[0.42, 0, 0]} scale={[0.11, 0.28, 0.105]} />
            <group ref={(el) => { refs.head = el; }} position={[0, 0.26, 0.14]}>
              <mesh geometry={geos.sphereMed} material={coat} scale={[0.125, 0.11, 0.15]} castShadow />
              <mesh geometry={geos.sphereLow} material={coat} position={[0, -0.03, 0.14]} scale={[0.072, 0.062, 0.095]} />
              <mesh geometry={geos.sphereLow} material={mats.noseDark} position={[0, -0.018, 0.22]} scale={[0.025, 0.02, 0.018]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[0.075, 0.032, 0.11]} scale={[0.019, 0.019, 0.015]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[-0.075, 0.032, 0.11]} scale={[0.019, 0.019, 0.015]} />
              {/* curved swept ram horns */}
              <mesh geometry={geos.torusHorn} material={mats.goatHorn} position={[0.10, 0.08, -0.05]} rotation={[0.35, -Math.PI * 0.42, -0.35]} scale={[0.13, 0.13, 0.13]} />
              <mesh geometry={geos.torusHorn} material={mats.goatHorn} position={[-0.10, 0.08, -0.05]} rotation={[0.35, Math.PI * 0.42, 0.35]} scale={[0.13, 0.13, 0.13]} />
            </group>
          </group>
          <group ref={(el) => { refs.tail = el; }} position={[0, 0.06, -0.43]}>
            <mesh geometry={geos.sphereLow} material={coat} scale={[0.055, 0.065, 0.08]} />
          </group>
        </group>
      </group>
    );
  }

  if (spec.species === "camel") {
    const coat = mats.camelCoats[spec.variant % mats.camelCoats.length]!;
    return (
      <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
        <QuadLegs refs={refs} geos={geos} legMat={coat} pawMat={mats.hoofDark} xSpread={0.28} frontZ={0.62} backZ={-0.62} pivotY={1.08} upperH={1.0} pawH={0.08} radius={0.072} pawScale={[0.095, 0.04, 0.11]} />
        <group ref={(el) => { refs.body = el; }} position={[0, 1.32, 0]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.42, 0.38, 0.86]} castShadow />
          {spec.doubleHump ? (
            <>
              <mesh geometry={geos.sphereMed} material={coat} position={[0, 0.42, 0.28]} scale={[0.24, 0.34, 0.28]} castShadow />
              <mesh geometry={geos.sphereMed} material={coat} position={[0, 0.40, -0.28]} scale={[0.24, 0.32, 0.28]} castShadow />
            </>
          ) : (
            <mesh geometry={geos.sphereMed} material={coat} position={[0, 0.46, 0.02]} scale={[0.28, 0.38, 0.38]} castShadow />
          )}
          <group ref={(el) => { refs.neck = el; }} position={[0, 0.02, 0.72]}>
            <mesh geometry={geos.cyl8} material={coat} position={[0, 0.18, 0.32]} rotation={[1.05, 0, 0]} scale={[0.145, 0.68, 0.145]} castShadow />
            <mesh geometry={geos.cyl8} material={coat} position={[0, 0.56, 0.60]} rotation={[0.22, 0, 0]} scale={[0.125, 0.58, 0.125]} castShadow />
            <group ref={(el) => { refs.head = el; }} position={[0, 0.86, 0.70]}>
              <mesh geometry={geos.sphereMed} material={coat} scale={[0.145, 0.135, 0.24]} castShadow />
              <mesh geometry={geos.sphereLow} material={coat} position={[0, -0.04, 0.22]} scale={[0.095, 0.088, 0.16]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[0.105, 0.04, 0.12]} scale={[0.022, 0.022, 0.018]} />
              <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[-0.105, 0.04, 0.12]} scale={[0.022, 0.022, 0.018]} />
              <mesh geometry={geos.sphereLow} material={coat} position={[0.11, 0.12, -0.06]} scale={[0.045, 0.055, 0.032]} />
              <mesh geometry={geos.sphereLow} material={coat} position={[-0.11, 0.12, -0.06]} scale={[0.045, 0.055, 0.032]} />
            </group>
          </group>
          <group ref={(el) => { refs.tail = el; }} position={[0, 0.02, -0.82]} rotation={[0.25, 0, 0]}>
            <mesh geometry={geos.cyl6} material={coat} position={[0, -0.26, 0]} scale={[0.032, 0.52, 0.032]} />
          </group>
        </group>
      </group>
    );
  }

  // Rabbit
  const coat = mats.rabbitCoats[spec.variant % mats.rabbitCoats.length]!;
  return (
    <group ref={(el) => { refs.root = el; }} scale={spec.scale}>
      <group ref={(el) => { refs.fl = el; }} position={[0.055, 0.09, 0.10]}>
        <mesh geometry={geos.cyl6} material={coat} position={[0, -0.045, 0]} scale={[0.022, 0.09, 0.022]} />
        <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, -0.075, 0.02]} scale={[0.025, 0.015, 0.032]} />
      </group>
      <group ref={(el) => { refs.fr = el; }} position={[-0.055, 0.09, 0.10]}>
        <mesh geometry={geos.cyl6} material={coat} position={[0, -0.045, 0]} scale={[0.022, 0.09, 0.022]} />
        <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, -0.075, 0.02]} scale={[0.025, 0.015, 0.032]} />
      </group>
      <group ref={(el) => { refs.bl = el; }} position={[0.08, 0.09, -0.08]}>
        <mesh geometry={geos.sphereLow} material={coat} position={[0, -0.02, 0]} scale={[0.052, 0.068, 0.075]} />
        <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, -0.068, 0.05]} scale={[0.035, 0.022, 0.072]} />
      </group>
      <group ref={(el) => { refs.br = el; }} position={[-0.08, 0.09, -0.08]}>
        <mesh geometry={geos.sphereLow} material={coat} position={[0, -0.02, 0]} scale={[0.052, 0.068, 0.075]} />
        <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, -0.068, 0.05]} scale={[0.035, 0.022, 0.072]} />
      </group>
      <group ref={(el) => { refs.body = el; }} position={[0, 0.145, 0]}>
        <mesh geometry={geos.sphereMed} material={coat} scale={[0.105, 0.098, 0.145]} castShadow />
        <mesh geometry={geos.sphereLow} material={mats.ivory} position={[0, -0.005, -0.155]} scale={[0.052, 0.052, 0.052]} />
        <group ref={(el) => { refs.head = el; }} position={[0, 0.075, 0.12]}>
          <mesh geometry={geos.sphereMed} material={coat} scale={[0.075, 0.068, 0.08]} castShadow />
          <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[0.042, 0.015, 0.055]} scale={[0.012, 0.012, 0.01]} />
          <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[-0.042, 0.015, 0.055]} scale={[0.012, 0.012, 0.01]} />
          <mesh geometry={geos.sphereLow} material={mats.noseDark} position={[0, -0.008, 0.078]} scale={[0.012, 0.01, 0.01]} />
          <group ref={(el) => { refs.earL = el; }} position={[0.032, 0.055, -0.01]} rotation={[-0.18, 0, -0.18]}>
            <mesh geometry={geos.sphereLow} material={coat} position={[0, 0.075, 0]} scale={[0.02, 0.09, 0.032]} />
          </group>
          <group ref={(el) => { refs.earR = el; }} position={[-0.032, 0.055, -0.01]} rotation={[-0.18, 0, 0.18]}>
            <mesh geometry={geos.sphereLow} material={coat} position={[0, 0.075, 0]} scale={[0.02, 0.09, 0.032]} />
          </group>
        </group>
      </group>
    </group>
  );
}

function FishMesh({
  bank,
  bodyMat,
  finMat,
  scale,
  refs,
}: {
  bank: ResourceBank;
  bodyMat: Material;
  finMat: Material;
  scale: number;
  refs: FishRigRefs;
}) {
  const { geos } = bank;
  return (
    <group ref={(el) => { refs.root = el; }} scale={scale}>
      {/* tapered fish body facing +Z */}
      <mesh geometry={geos.sphereMed} material={bodyMat} scale={[0.072, 0.125, 0.28]} />
      {/* dorsal fin */}
      <mesh geometry={geos.finTri} material={finMat} position={[0, 0.14, -0.02]} rotation={[-0.35, 0, 0]} scale={[0.018, 0.13, 0.10]} />
      {/* pectoral fins */}
      <group ref={(el) => { refs.finL = el; }} position={[0.068, -0.02, 0.07]}>
        <mesh geometry={geos.finTri} material={finMat} position={[0.045, -0.01, -0.04]} rotation={[0.4, 0, -1.25]} scale={[0.015, 0.11, 0.055]} />
      </group>
      <group ref={(el) => { refs.finR = el; }} position={[-0.068, -0.02, 0.07]}>
        <mesh geometry={geos.finTri} material={finMat} position={[-0.045, -0.01, -0.04]} rotation={[0.4, 0, 1.25]} scale={[0.015, 0.11, 0.055]} />
      </group>
      {/* hinged forked tail fin */}
      <group ref={(el) => { refs.tail = el; }} position={[0, 0, -0.25]}>
        <mesh geometry={geos.finTri} material={finMat} position={[0, 0.045, -0.085]} rotation={[-1.15, 0, 0]} scale={[0.016, 0.16, 0.06]} />
        <mesh geometry={geos.finTri} material={finMat} position={[0, -0.045, -0.085]} rotation={[-1.99, 0, 0]} scale={[0.016, 0.16, 0.06]} />
      </group>
    </group>
  );
}

function DolphinMesh({
  bank,
  scale,
  refs,
}: {
  bank: ResourceBank;
  scale: number;
  refs: DolphinRigRefs;
}) {
  const { geos, mats } = bank;
  return (
    <group ref={(el) => { refs.root = el; }} scale={scale}>
      {/* sleek arched torso */}
      <mesh geometry={geos.sphereMed} material={mats.dolphinBack} scale={[0.32, 0.34, 1.18]} />
      <mesh geometry={geos.sphereMed} material={mats.dolphinBelly} position={[0, -0.10, 0.12]} scale={[0.26, 0.22, 0.92]} />
      {/* rostrum / beak */}
      <mesh geometry={geos.cone8} material={mats.dolphinBack} position={[0, -0.06, 1.26]} rotation={[Math.PI / 2, 0, 0]} scale={[0.14, 0.56, 0.12]} />
      {/* dorsal fin */}
      <mesh geometry={geos.finTri} material={mats.dolphinBack} position={[0, 0.38, -0.08]} rotation={[-0.45, 0, 0]} scale={[0.055, 0.44, 0.24]} />
      {/* pectoral flippers */}
      <mesh geometry={geos.finTri} material={mats.dolphinBack} position={[0.32, -0.12, 0.36]} rotation={[0.55, 0, -1.25]} scale={[0.05, 0.56, 0.22]} />
      <mesh geometry={geos.finTri} material={mats.dolphinBack} position={[-0.32, -0.12, 0.36]} rotation={[0.55, 0, 1.25]} scale={[0.05, 0.56, 0.22]} />
      {/* tail stock + horizontal fluke */}
      <group ref={(el) => { refs.tail = el; }} position={[0, 0, -1.06]}>
        <mesh geometry={geos.cyl8} material={mats.dolphinBack} position={[0, 0, -0.38]} rotation={[Math.PI / 2, 0, 0]} scale={[0.12, 0.78, 0.14]} />
        <mesh geometry={geos.finTri} material={mats.dolphinBack} position={[0.26, 0, -0.82]} rotation={[-Math.PI / 2, 0, -0.9]} scale={[0.05, 0.62, 0.24]} />
        <mesh geometry={geos.finTri} material={mats.dolphinBack} position={[-0.26, 0, -0.82]} rotation={[-Math.PI / 2, 0, 0.9]} scale={[0.05, 0.62, 0.24]} />
      </group>
    </group>
  );
}

function MantaRayMesh({
  bank,
  scale,
  refs,
}: {
  bank: ResourceBank;
  scale: number;
  refs: RayRigRefs;
}) {
  const { geos, mats } = bank;
  return (
    <group ref={(el) => { refs.root = el; }} scale={scale}>
      <mesh geometry={geos.sphereMed} material={mats.rayTop} scale={[0.72, 0.14, 0.95]} />
      <mesh geometry={geos.sphereLow} material={mats.rayBottom} position={[0, -0.04, 0]} scale={[0.58, 0.08, 0.78]} />
      {/* cephalic lobes */}
      <mesh geometry={geos.box} material={mats.rayTop} position={[0.28, -0.02, 0.96]} scale={[0.10, 0.08, 0.34]} />
      <mesh geometry={geos.box} material={mats.rayTop} position={[-0.28, -0.02, 0.96]} scale={[0.10, 0.08, 0.34]} />
      {/* diamond flapping wings */}
      <group ref={(el) => { refs.wingL = el; }} position={[0.54, 0, 0.04]}>
        <mesh geometry={geos.finTri} material={mats.rayTop} position={[0.56, 0, -0.08]} rotation={[0, 0, -Math.PI / 2]} scale={[0.09, 1.38, 0.76]} />
      </group>
      <group ref={(el) => { refs.wingR = el; }} position={[-0.54, 0, 0.04]}>
        <mesh geometry={geos.finTri} material={mats.rayTop} position={[-0.56, 0, -0.08]} rotation={[0, 0, Math.PI / 2]} scale={[0.09, 1.38, 0.76]} />
      </group>
      {/* whip tail */}
      <group ref={(el) => { refs.tail = el; }} position={[0, 0, -0.88]}>
        <mesh geometry={geos.cyl6} material={mats.rayTop} position={[0, 0, -0.85]} rotation={[Math.PI / 2, 0, 0]} scale={[0.032, 1.72, 0.032]} />
      </group>
    </group>
  );
}

function SeaTurtleMesh({
  bank,
  scale,
  refs,
}: {
  bank: ResourceBank;
  scale: number;
  refs: TurtleRigRefs;
}) {
  const { geos, mats } = bank;
  return (
    <group ref={(el) => { refs.root = el; }} scale={scale}>
      {/* carapace dome */}
      <mesh geometry={geos.sphereMed} material={mats.turtleShell} position={[0, 0.06, 0]} scale={[0.46, 0.19, 0.56]} />
      <mesh geometry={geos.sphereLow} material={mats.turtleRim} position={[0, -0.02, 0]} scale={[0.49, 0.08, 0.59]} />
      <group ref={(el) => { refs.head = el; }} position={[0, 0.02, 0.58]}>
        <mesh geometry={geos.sphereLow} material={mats.turtleSkin} position={[0, 0, 0.09]} scale={[0.13, 0.10, 0.17]} />
        <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[0.078, 0.03, 0.18]} scale={[0.018, 0.018, 0.016]} />
        <mesh geometry={geos.sphereLow} material={mats.eyeDark} position={[-0.078, 0.03, 0.18]} scale={[0.018, 0.018, 0.016]} />
      </group>
      {/* front paddling flippers */}
      <group ref={(el) => { refs.flipFL = el; }} position={[0.38, -0.01, 0.30]}>
        <mesh geometry={geos.sphereLow} material={mats.turtleSkin} position={[0.28, 0, -0.06]} rotation={[0, -0.35, 0]} scale={[0.34, 0.04, 0.12]} />
      </group>
      <group ref={(el) => { refs.flipFR = el; }} position={[-0.38, -0.01, 0.30]}>
        <mesh geometry={geos.sphereLow} material={mats.turtleSkin} position={[-0.28, 0, -0.06]} rotation={[0, 0.35, 0]} scale={[0.34, 0.04, 0.12]} />
      </group>
      {/* rear steering flippers */}
      <group ref={(el) => { refs.flipBL = el; }} position={[0.26, -0.02, -0.46]}>
        <mesh geometry={geos.sphereLow} material={mats.turtleSkin} position={[0.10, 0, -0.10]} rotation={[0, -0.7, 0]} scale={[0.14, 0.035, 0.09]} />
      </group>
      <group ref={(el) => { refs.flipBR = el; }} position={[-0.26, -0.02, -0.46]}>
        <mesh geometry={geos.sphereLow} material={mats.turtleSkin} position={[-0.10, 0, -0.10]} rotation={[0, 0.7, 0]} scale={[0.14, 0.035, 0.09]} />
      </group>
    </group>
  );
}

export default function LobbyWildlife({
  quality,
  reducedMotion,
}: {
  quality: Quality;
  reducedMotion: boolean;
}) {
  const bank = useMemo(() => createResources(), []);

  useEffect(() => () => bank.dispose(), [bank]);

  const seaGroupRef = useRef<Group>(null);
  const clockRef = useRef(0);

  const visibleLand = useMemo(() => {
    const counts: Record<LandSpecies, number> = {
      cat: 0, dog: 0, deer: 0, wolf: 0, bear: 0, lion: 0,
      polarBear: 0, penguin: 0, fox: 0, goat: 0, camel: 0, rabbit: 0,
    };
    const seen: Record<LandSpecies, number> = {
      cat: 0, dog: 0, deer: 0, wolf: 0, bear: 0, lion: 0,
      polarBear: 0, penguin: 0, fox: 0, goat: 0, camel: 0, rabbit: 0,
    };
    for (let i = 0; i < LAND_ANIMALS.length; i++) counts[LAND_ANIMALS[i]!.species]++;
    const out: LandAnimalSpec[] = [];
    for (let i = 0; i < LAND_ANIMALS.length; i++) {
      const a = LAND_ANIMALS[i]!;
      const idx = seen[a.species]++;
      if (keepForQuality(idx, counts[a.species], quality)) out.push(a);
    }
    return out;
  }, [quality]);

  const visibleRiverFish = useMemo(
    () => RIVER_FISH.filter((_, i) => keepForQuality(i, RIVER_FISH.length, quality)),
    [quality],
  );
  const visibleOceanFish = useMemo(
    () => OCEAN_FISH.filter((_, i) => keepForQuality(i, OCEAN_FISH.length, quality)),
    [quality],
  );
  const visibleDolphins = useMemo(
    () => DOLPHINS.filter((_, i) => keepForQuality(i, DOLPHINS.length, quality)),
    [quality],
  );
  const visibleRays = useMemo(
    () => MANTA_RAYS.filter((_, i) => keepForQuality(i, MANTA_RAYS.length, quality)),
    [quality],
  );
  const visibleTurtles = useMemo(
    () => SEA_TURTLES.filter((_, i) => keepForQuality(i, SEA_TURTLES.length, quality)),
    [quality],
  );

  // Pre-allocated ref containers and elapsed progress arrays (zero per-frame allocations).
  const landRefs = useMemo(() => LAND_ANIMALS.map(() => makeEmptyLandRefs()), []);
  const landAngles = useMemo(() => new Float64Array(LAND_ANIMALS.length), []);
  const riverRefs = useMemo(() => RIVER_FISH.map(() => makeEmptyFishRefs()), []);
  const oceanRefs = useMemo(() => OCEAN_FISH.map(() => makeEmptyFishRefs()), []);
  const dolphinRefs = useMemo(() => DOLPHINS.map(() => makeEmptyDolphinRefs()), []);
  const rayRefs = useMemo(() => MANTA_RAYS.map(() => makeEmptyRayRefs()), []);
  const turtleRefs = useMemo(() => SEA_TURTLES.map(() => makeEmptyTurtleRefs()), []);

  const landIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    for (let i = 0; i < LAND_ANIMALS.length; i++) m.set(LAND_ANIMALS[i]!.id, i);
    return m;
  }, []);
  const riverIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    for (let i = 0; i < RIVER_FISH.length; i++) m.set(RIVER_FISH[i]!.id, i);
    return m;
  }, []);
  const oceanIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    for (let i = 0; i < OCEAN_FISH.length; i++) m.set(OCEAN_FISH[i]!.id, i);
    return m;
  }, []);
  const dolphinIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    for (let i = 0; i < DOLPHINS.length; i++) m.set(DOLPHINS[i]!.id, i);
    return m;
  }, []);
  const rayIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    for (let i = 0; i < MANTA_RAYS.length; i++) m.set(MANTA_RAYS[i]!.id, i);
    return m;
  }, []);
  const turtleIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    for (let i = 0; i < SEA_TURTLES.length; i++) m.set(SEA_TURTLES[i]!.id, i);
    return m;
  }, []);

  useFrame(({ camera }, delta) => {
    const dt = delta > 0.05 ? 0.05 : delta;
    clockRef.current += dt;
    const t = clockRef.current;
    const camX = camera.position.x;
    const camZ = camera.position.z;

    // --- Land & Biome Wildlife ---
    for (let i = 0; i < visibleLand.length; i++) {
      const a = visibleLand[i]!;
      const idx = landIndexMap.get(a.id)!;
      const r = landRefs[idx]!;
      const root = r.root;
      if (!root) continue;

      if (reducedMotion) {
        const theta = a.phase;
        const x = a.cx + Math.cos(theta) * a.rx;
        const z = a.cz + Math.sin(theta) * a.rz;
        const dx = -Math.sin(theta) * a.rx;
        const dz = Math.cos(theta) * a.rz;
        const dSq = (x - camX) * (x - camX) + (z - camZ) * (z - camZ);
        root.visible = dSq <= LAND_CULL_DIST_SQ;
        if (!root.visible) continue;
        root.position.set(x, 0, z);
        root.rotation.set(0, Math.atan2(dx, dz), 0);
        if (r.fl) r.fl.rotation.x = 0;
        if (r.fr) r.fr.rotation.x = 0;
        if (r.bl) r.bl.rotation.x = 0;
        if (r.br) r.br.rotation.x = 0;
        if (r.body) {
          r.body.rotation.x = 0;
          r.body.rotation.z = 0;
        }
        if (r.neck) r.neck.rotation.x = 0;
        if (r.head) r.head.rotation.x = Math.sin(t * 0.8 + a.phase) * 0.04;
        if (r.tail) r.tail.rotation.z = Math.sin(t * 0.9 + a.phase) * 0.06;
        if (r.flipL) r.flipL.rotation.z = -0.25;
        if (r.flipR) r.flipR.rotation.z = 0.25;
        continue;
      }

      // Rough cull check centered around animal orbit to avoid advancing distant ticks.
      const orbitDistSq = (a.cx - camX) * (a.cx - camX) + (a.cz - camZ) * (a.cz - camZ);
      const maxCull = (105 + Math.max(a.rx, a.rz));
      if (orbitDistSq > maxCull * maxCull) {
        root.visible = false;
        continue;
      }

      const sp = a.species;
      let moveFactor = 1.0;
      let grazeBlend = 0.0;
      let sniffBlend = 0.0;
      let hopY = 0.0;
      let hopPitch = 0.0;
      let gaitAmp = 0.42;
      let gaitFreq = 6.5;

      if (sp === "deer") {
        // Periodic head-dip grazing cycle.
        const cycle = (t * 0.16 + a.phase) % 1;
        if (cycle > 0.62 && cycle < 0.94) {
          const u = (cycle - 0.62) / 0.32;
          grazeBlend = Math.sin(u * Math.PI);
          moveFactor = 1.0 - grazeBlend * 0.95;
        }
        gaitAmp = 0.46;
        gaitFreq = 5.4;
      } else if (sp === "dog") {
        // Occasional sniff dip.
        const cycle = (t * 0.22 + a.phase * 1.3) % 1;
        if (cycle > 0.72 && cycle < 0.92) {
          const u = (cycle - 0.72) / 0.20;
          sniffBlend = Math.sin(u * Math.PI);
          moveFactor = 1.0 - sniffBlend * 0.65;
        }
        gaitAmp = 0.56;
        gaitFreq = 9.2;
      } else if (sp === "cat") {
        gaitAmp = 0.38;
        gaitFreq = 6.8;
      } else if (sp === "wolf") {
        gaitAmp = 0.54;
        gaitFreq = 8.4;
      } else if (sp === "bear" || sp === "polarBear") {
        gaitAmp = 0.36;
        gaitFreq = 3.8;
      } else if (sp === "lion") {
        gaitAmp = 0.42;
        gaitFreq = 4.6;
      } else if (sp === "fox") {
        gaitAmp = 0.52;
        gaitFreq = 9.8;
      } else if (sp === "goat") {
        gaitAmp = 0.46;
        gaitFreq = 7.0;
      } else if (sp === "camel") {
        gaitAmp = 0.32;
        gaitFreq = 3.4;
      } else if (sp === "rabbit") {
        const hopCycle = (t * 1.35 + a.phase * 2.0) % 1;
        if (hopCycle < 0.58) {
          const u = hopCycle / 0.58;
          hopY = Math.sin(u * Math.PI) * 0.24 * a.scale;
          hopPitch = -Math.cos(u * Math.PI) * 0.32;
          moveFactor = 1.45;
        } else {
          moveFactor = 0.08;
        }
        gaitAmp = 0.55;
        gaitFreq = 9.0;
      }

      const prevAng = landAngles[idx]!;
      const angVel = (a.speed / Math.max(a.rx, a.rz, 1)) * 2.2 * moveFactor;
      const ang = prevAng + dt * angVel;
      landAngles[idx] = ang;

      const theta = a.phase + ang;
      const x = a.cx + Math.cos(theta) * a.rx;
      const z = a.cz + Math.sin(theta) * a.rz;
      const dSq = (x - camX) * (x - camX) + (z - camZ) * (z - camZ);
      if (dSq > LAND_CULL_DIST_SQ) {
        root.visible = false;
        continue;
      }
      root.visible = true;

      const dx = -Math.sin(theta) * a.rx;
      const dz = Math.cos(theta) * a.rz;
      const yaw = Math.atan2(dx, dz);

      root.position.set(x, hopY, z);
      root.rotation.set(hopPitch, yaw, 0);

      const stridePhase = t * gaitFreq + a.phase * 3.1;
      const swing = Math.sin(stridePhase) * gaitAmp * moveFactor;

      if (sp === "penguin") {
        const waddle = Math.sin(t * 7.4 + a.phase * 2.7);
        if (r.body) {
          r.body.rotation.z = waddle * 0.19;
          r.body.rotation.x = 0.05 + Math.abs(waddle) * 0.04;
        }
        if (r.head) r.head.rotation.y = Math.sin(t * 2.1 + a.phase) * 0.18;
        const flap = Math.sin(t * 8.6 + a.phase * 1.9);
        if (r.flipL) r.flipL.rotation.z = -0.35 - (flap * 0.5 + 0.5) * 0.55;
        if (r.flipR) r.flipR.rotation.z = 0.35 + (flap * 0.5 + 0.5) * 0.55;
        continue;
      }

      if (sp === "rabbit") {
        const kick = hopY > 0.01 ? 0.65 : 0.0;
        if (r.fl) r.fl.rotation.x = -kick * 0.5;
        if (r.fr) r.fr.rotation.x = -kick * 0.5;
        if (r.bl) r.bl.rotation.x = kick;
        if (r.br) r.br.rotation.x = kick;
        if (r.earL) r.earL.rotation.x = -0.18 + Math.sin(t * 5.2 + a.phase) * 0.12;
        if (r.earR) r.earR.rotation.x = -0.18 + Math.sin(t * 5.7 + a.phase + 0.7) * 0.12;
        continue;
      }

      // Quadruped diagonal gait (camel uses pacing ipsilateral gait).
      if (sp === "camel") {
        if (r.fl) r.fl.rotation.x = swing;
        if (r.bl) r.bl.rotation.x = swing * 0.92;
        if (r.fr) r.fr.rotation.x = -swing;
        if (r.br) r.br.rotation.x = -swing * 0.92;
      } else {
        if (r.fl) r.fl.rotation.x = swing;
        if (r.br) r.br.rotation.x = swing;
        if (r.fr) r.fr.rotation.x = -swing;
        if (r.bl) r.bl.rotation.x = -swing;
      }

      if (r.body) {
        if (sp === "bear" || sp === "polarBear") {
          r.body.rotation.z = Math.sin(stridePhase) * 0.065;
        } else {
          r.body.rotation.z = Math.sin(stridePhase) * 0.025 * moveFactor;
        }
        r.body.rotation.x = Math.sin(stridePhase * 2) * 0.02 * moveFactor;
      }

      if (r.neck) {
        if (sp === "deer") {
          r.neck.rotation.x = grazeBlend * 1.12;
        } else if (sp === "dog") {
          r.neck.rotation.x = sniffBlend * 0.72;
        } else if (sp === "camel") {
          r.neck.rotation.x = Math.sin(stridePhase) * 0.07;
        } else if (sp === "goat") {
          r.neck.rotation.x = Math.sin(t * 1.7 + a.phase) * 0.09;
        } else {
          r.neck.rotation.x = Math.sin(stridePhase * 2) * 0.03 * moveFactor;
        }
      }

      if (r.head) {
        const bob = Math.sin(stridePhase * 2) * 0.04 * moveFactor;
        r.head.rotation.x = bob + grazeBlend * 0.25 + sniffBlend * 0.3;
        r.head.rotation.y = Math.sin(t * 0.9 + a.phase * 1.7) * (sp === "cat" ? 0.16 : 0.1);
      }

      if (r.tail) {
        if (sp === "dog") {
          r.tail.rotation.z = Math.sin(t * 13.5 + a.phase * 2.0) * 0.62;
        } else if (sp === "cat") {
          r.tail.rotation.z = Math.sin(t * 2.6 + a.phase) * 0.28;
          if (r.tailTip) r.tailTip.rotation.z = Math.sin(t * 3.1 + a.phase) * 0.24;
        } else if (sp === "lion") {
          r.tail.rotation.z = Math.sin(t * 2.4 + a.phase) * 0.32;
        } else if (sp === "fox" || sp === "wolf") {
          r.tail.rotation.z = Math.sin(t * 3.8 + a.phase) * 0.20;
        } else {
          r.tail.rotation.z = Math.sin(t * 2.0 + a.phase) * 0.14;
        }
      }

      if (r.earL && r.earR && (sp === "cat" || sp === "fox" || sp === "deer")) {
        const twitch = Math.sin(t * 4.2 + a.phase * 3.7) > 0.92 ? 0.18 : 0.0;
        r.earL.rotation.x = twitch;
        r.earR.rotation.x = Math.sin(t * 3.9 + a.phase * 2.3) > 0.94 ? 0.16 : 0.0;
      }
    }

    // --- River Fish ---
    for (let i = 0; i < visibleRiverFish.length; i++) {
      const f = visibleRiverFish[i]!;
      const idx = riverIndexMap.get(f.id)!;
      const r = riverRefs[idx]!;
      const root = r.root;
      if (!root) continue;

      const dSq = (f.cx - camX) * (f.cx - camX) + (f.cz - camZ) * (f.cz - camZ);
      if (dSq > RIVER_CULL_DIST_SQ) {
        root.visible = false;
        continue;
      }
      root.visible = true;

      const theta = reducedMotion ? f.phase : t * f.speed + f.phase;
      const x = f.cx + Math.cos(theta) * f.rx;
      const z = clamp(f.cz + Math.sin(theta * 2) * f.rz, RIVER_Z_MIN, RIVER_Z_MAX);
      const y = clamp(f.y + (reducedMotion ? 0 : Math.sin(t * 1.4 + f.phase) * f.yAmp), RIVER_Y_MIN, RIVER_Y_MAX);
      const dx = -Math.sin(theta) * f.rx;
      const dz = Math.cos(theta * 2) * 2 * f.rz;
      const swim = reducedMotion ? 0 : Math.sin(t * 11.5 + f.phase * 4.0);

      root.position.set(x, y, z);
      root.rotation.set(0, Math.atan2(dx, dz) + swim * 0.04, 0);
      if (r.tail) r.tail.rotation.y = swim * 0.52;
      if (r.finL) r.finL.rotation.z = swim * 0.16;
      if (r.finR) r.finR.rotation.z = -swim * 0.16;
    }

    // --- Eastern Sea Marine Life (gated behind camera.position.x > 180) ---
    const showSea = camX > SEA_GATE_X;
    if (seaGroupRef.current) seaGroupRef.current.visible = showSea;
    if (!showSea) return;

    for (let i = 0; i < visibleOceanFish.length; i++) {
      const f = visibleOceanFish[i]!;
      const idx = oceanIndexMap.get(f.id)!;
      const r = oceanRefs[idx]!;
      const root = r.root;
      if (!root) continue;

      const theta = reducedMotion ? f.phase : t * f.speed + f.phase;
      const x = clamp(f.cx + Math.cos(theta) * f.rx, 622, 748);
      const z = clamp(f.cz + Math.sin(theta) * f.rz, -220, 220);
      const y = clamp(f.y + (reducedMotion ? 0 : Math.sin(t * 1.6 + f.phase) * 0.05), -3.15, -2.76);
      const dx = -Math.sin(theta) * f.rx;
      const dz = Math.cos(theta) * f.rz;
      const swim = reducedMotion ? 0 : Math.sin(t * 10.5 + f.phase * 3.0);

      root.position.set(x, y, z);
      root.rotation.set(0, Math.atan2(dx, dz) + swim * 0.035, 0);
      if (r.tail) r.tail.rotation.y = swim * 0.48;
      if (r.finL) r.finL.rotation.z = swim * 0.14;
      if (r.finR) r.finR.rotation.z = -swim * 0.14;
    }

    for (let i = 0; i < visibleDolphins.length; i++) {
      const d = visibleDolphins[i]!;
      const idx = dolphinIndexMap.get(d.id)!;
      const r = dolphinRefs[idx]!;
      const root = r.root;
      if (!root) continue;

      if (reducedMotion) {
        const x = d.cx + Math.cos(d.phase) * d.radius;
        const z = d.cz + Math.sin(d.phase) * d.radius;
        root.position.set(x, SEA_SURFACE_Y - 0.18, z);
        root.rotation.set(0, Math.atan2(-Math.sin(d.phase), Math.cos(d.phase)), 0);
        if (r.tail) r.tail.rotation.x = 0;
        continue;
      }

      const theta = t * d.speed + d.phase;
      const x = d.cx + Math.cos(theta) * d.radius;
      const z = d.cz + Math.sin(theta) * d.radius;
      const dx = -Math.sin(theta) * d.radius * d.speed;
      const dz = Math.cos(theta) * d.radius * d.speed;

      // Graceful leap wave peaking at y around -1.05 and diving down to y around -3.4.
      const leapPhase = theta * d.leapFreq;
      const sWave = Math.sin(leapPhase);
      const y = -2.225 + sWave * 1.175;
      const dy = Math.cos(leapPhase) * 1.175 * d.speed * d.leapFreq;
      const vh = Math.hypot(dx, dz);
      const pitch = -Math.atan2(dy, vh);
      const yaw = Math.atan2(dx, dz);

      root.position.set(x, y, z);
      root.rotation.set(pitch, yaw, Math.sin(leapPhase) * 0.06, "YXZ");
      if (r.tail) r.tail.rotation.x = Math.sin(t * 7.2 + d.phase * 2.0) * 0.34;
    }

    for (let i = 0; i < visibleRays.length; i++) {
      const m = visibleRays[i]!;
      const idx = rayIndexMap.get(m.id)!;
      const r = rayRefs[idx]!;
      const root = r.root;
      if (!root) continue;

      const theta = reducedMotion ? m.phase : t * m.speed + m.phase;
      const x = m.cx + Math.cos(theta) * m.rx;
      const z = m.cz + Math.sin(theta) * m.rz;
      const dx = -Math.sin(theta) * m.rx;
      const dz = Math.cos(theta) * m.rz;
      const flap = reducedMotion ? 0 : Math.sin(t * 2.6 + m.phase * 1.7);

      root.position.set(x, m.y + flap * 0.04, z);
      root.rotation.set(0, Math.atan2(dx, dz), flap * 0.04);
      if (r.wingL) r.wingL.rotation.z = flap * 0.24;
      if (r.wingR) r.wingR.rotation.z = -flap * 0.24;
      if (r.tail) r.tail.rotation.y = reducedMotion ? 0 : Math.sin(t * 2.2 + m.phase) * 0.14;
    }

    for (let i = 0; i < visibleTurtles.length; i++) {
      const tr = visibleTurtles[i]!;
      const idx = turtleIndexMap.get(tr.id)!;
      const r = turtleRefs[idx]!;
      const root = r.root;
      if (!root) continue;

      const theta = reducedMotion ? tr.phase : t * tr.speed + tr.phase;
      const x = tr.cx + Math.cos(theta) * tr.rx;
      const z = tr.cz + Math.sin(theta) * tr.rz;
      const dx = -Math.sin(theta) * tr.rx;
      const dz = Math.cos(theta) * tr.rz;
      const paddle = reducedMotion ? 0 : Math.sin(t * 3.1 + tr.phase * 2.1);
      const lift = reducedMotion ? 0 : Math.cos(t * 3.1 + tr.phase * 2.1);

      root.position.set(x, tr.y + paddle * 0.03, z);
      root.rotation.set(0, Math.atan2(dx, dz), 0);
      if (r.flipFL) {
        r.flipFL.rotation.y = paddle * 0.42;
        r.flipFL.rotation.z = lift * 0.22;
      }
      if (r.flipFR) {
        r.flipFR.rotation.y = -paddle * 0.42;
        r.flipFR.rotation.z = -lift * 0.22;
      }
      if (r.flipBL) r.flipBL.rotation.y = -paddle * 0.18;
      if (r.flipBR) r.flipBR.rotation.y = paddle * 0.18;
      if (r.head) r.head.rotation.x = paddle * 0.08;
    }
  });

  return (
    <group name="lobby-wildlife">
      {visibleLand.map((spec) => {
        const idx = landIndexMap.get(spec.id)!;
        return (
          <LandAnimalMesh
            key={spec.id}
            spec={spec}
            bank={bank}
            refs={landRefs[idx]!}
          />
        );
      })}

      {visibleRiverFish.map((spec) => {
        const idx = riverIndexMap.get(spec.id)!;
        const bodyMat =
          spec.species === "koi"
            ? bank.mats.koiBody
            : spec.species === "bass"
              ? bank.mats.bassBody
              : bank.mats.troutBody;
        const finMat =
          spec.species === "koi"
            ? bank.mats.koiFin
            : spec.species === "bass"
              ? bank.mats.bassFin
              : bank.mats.troutFin;
        return (
          <FishMesh
            key={spec.id}
            bank={bank}
            bodyMat={bodyMat}
            finMat={finMat}
            scale={spec.scale}
            refs={riverRefs[idx]!}
          />
        );
      })}

      <group ref={seaGroupRef} name="eastern-sea-wildlife" visible={false}>
        {visibleOceanFish.map((spec) => {
          const idx = oceanIndexMap.get(spec.id)!;
          const bodyMat =
            spec.species === "tang"
              ? bank.mats.tangBody
              : spec.species === "reef"
                ? bank.mats.reefBody
                : bank.mats.mackerelBody;
          const finMat =
            spec.species === "tang"
              ? bank.mats.tangTail
              : spec.species === "reef"
                ? bank.mats.reefFin
                : bank.mats.troutFin;
          return (
            <FishMesh
              key={spec.id}
              bank={bank}
              bodyMat={bodyMat}
              finMat={finMat}
              scale={spec.scale}
              refs={oceanRefs[idx]!}
            />
          );
        })}

        {visibleDolphins.map((spec) => {
          const idx = dolphinIndexMap.get(spec.id)!;
          return (
            <DolphinMesh
              key={spec.id}
              bank={bank}
              scale={spec.scale}
              refs={dolphinRefs[idx]!}
            />
          );
        })}

        {visibleRays.map((spec) => {
          const idx = rayIndexMap.get(spec.id)!;
          return (
            <MantaRayMesh
              key={spec.id}
              bank={bank}
              scale={spec.scale}
              refs={rayRefs[idx]!}
            />
          );
        })}

        {visibleTurtles.map((spec) => {
          const idx = turtleIndexMap.get(spec.id)!;
          return (
            <SeaTurtleMesh
              key={spec.id}
              bank={bank}
              scale={spec.scale}
              refs={turtleRefs[idx]!}
            />
          );
        })}
      </group>
    </group>
  );
}
