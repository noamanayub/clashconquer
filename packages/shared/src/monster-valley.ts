import { WORLD_HALF } from "./hub.ts";
import type { NpcDefinition } from "./civic.ts";

export type MonsterRace = "deo" | "dragon" | "elf" | "goblin" | "orc";

export interface MonsterBox {
  position: [number, number, number];
  size: [number, number, number];
}

export const DUNGEON_GATE_VILLAGE = {
  x: 0,
  z: -44,
  radius: 5.5,
  triggerRadius: 4.0,
  spawn: { x: 0, y: 1.1, z: -38.5 },
} as const;

export const DUNGEON_GATE_MONSTER_VALLEY = {
  x: 0,
  z: 0,
  radius: 5.5,
  triggerRadius: 4.0,
  spawn: { x: 0, y: 1.1, z: 6.5 },
  safeRadius: 36,
} as const;

export interface MonsterRegion {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  radius: number;
  biome:
    | "sanctuary"
    | "elven_glade"
    | "goblin_warren"
    | "orc_stronghold"
    | "dragon_spire"
    | "deos_rift";
  color: string;
  danger: string;
}

export const MONSTER_VALLEY_REGIONS: readonly MonsterRegion[] = [
  {
    id: "sanctuary",
    name: "Threshold Sanctuary",
    subtitle: "Ancient Gate Courtyard",
    x: 0,
    z: 0,
    radius: 75,
    biome: "sanctuary",
    color: "#5eead4",
    danger: "Safe Zone",
  },
  {
    id: "elven_glade",
    name: "Sylvan Elven Glade",
    subtitle: "Arboreal Sanctuary of the Moonweavers",
    x: -210,
    z: -190,
    radius: 175,
    biome: "elven_glade",
    color: "#34d399",
    danger: "Neutral Guardians",
  },
  {
    id: "goblin_warren",
    name: "Bramble Karst Warrens",
    subtitle: "Scavenger Tunnels and Watchtowers",
    x: 210,
    z: -180,
    radius: 175,
    biome: "goblin_warren",
    color: "#a3e635",
    danger: "Hostile Packlands",
  },
  {
    id: "orc_stronghold",
    name: "Ironjaw Orc Stronghold",
    subtitle: "Fortified Ring of Tusk and Basalt",
    x: -220,
    z: 200,
    radius: 180,
    biome: "orc_stronghold",
    color: "#f97316",
    danger: "Warband Territory",
  },
  {
    id: "dragon_spire",
    name: "Crimson Dragon Spire",
    subtitle: "Obsidian Crags of the Wyrm Brood",
    x: 230,
    z: 200,
    radius: 185,
    biome: "dragon_spire",
    color: "#ef4444",
    danger: "Draconic Apex",
  },
  {
    id: "deos_rift",
    name: "Deo's Ashen Caldera",
    subtitle: "Volcanic Basin of the Ashborn Colossus",
    x: 0,
    z: -360,
    radius: 155,
    biome: "deos_rift",
    color: "#fb923c",
    danger: "World Boss Domain",
  },
];

export function monsterRegionAt(x: number, z: number): MonsterRegion | null {
  if (Math.hypot(x, z) <= 75) {
    return MONSTER_VALLEY_REGIONS[0];
  }
  let best: MonsterRegion | null = null;
  let bestDist = Infinity;
  for (const region of MONSTER_VALLEY_REGIONS) {
    if (region.id === "sanctuary") continue;
    const dist = Math.hypot(x - region.x, z - region.z);
    if (dist <= region.radius && dist < bestDist) {
      best = region;
      bestDist = dist;
    }
  }
  return best;
}

export type MonsterStructureKind =
  | "elven_lodge"
  | "elven_pavilion"
  | "goblin_hut"
  | "goblin_watchtower"
  | "goblin_campfire"
  | "orc_longhouse"
  | "orc_firepit"
  | "orc_palisade"
  | "dragon_crag"
  | "dragon_hoard"
  | "obsidian_monolith";

export interface MonsterStructure {
  id: string;
  kind: MonsterStructureKind;
  x: number;
  z: number;
  rotation: number;
  scale: number;
  radius: number;
  height: number;
  boxSize?: [number, number, number];
}

export const MONSTER_VALLEY_STRUCTURES: readonly MonsterStructure[] = [
  // Sylvan Elven Glade around (-210, -190): crescent of 6 lodges + 2 pavilions; center Moonstone Plaza stays clear.
  { id: "elf-lodge-1", kind: "elven_lodge", x: -240, z: -192, rotation: 1.5, scale: 1.0, radius: 5.2, height: 9.0 },
  { id: "elf-lodge-2", kind: "elven_lodge", x: -236, z: -214, rotation: 0.9, scale: 1.05, radius: 5.4, height: 9.5 },
  { id: "elf-lodge-3", kind: "elven_lodge", x: -218, z: -222, rotation: 0.25, scale: 1.1, radius: 5.6, height: 10.2 },
  { id: "elf-lodge-4", kind: "elven_lodge", x: -198, z: -220, rotation: -0.3, scale: 1.0, radius: 5.2, height: 9.2 },
  { id: "elf-lodge-5", kind: "elven_lodge", x: -182, z: -210, rotation: -0.95, scale: 1.05, radius: 5.4, height: 9.6 },
  { id: "elf-lodge-6", kind: "elven_lodge", x: -178, z: -188, rotation: -1.55, scale: 1.0, radius: 5.2, height: 9.0 },
  { id: "elf-pavilion-1", kind: "elven_pavilion", x: -232, z: -164, rotation: 2.4, scale: 1.0, radius: 3.4, height: 6.5 },
  { id: "elf-pavilion-2", kind: "elven_pavilion", x: -186, z: -164, rotation: -2.4, scale: 1.0, radius: 3.4, height: 6.5 },

  // Bramble Karst Warrens around (210, -180): 7 huts + 3 watchtowers + 3 campfires.
  { id: "gob-hut-1", kind: "goblin_hut", x: 184, z: -196, rotation: 0.6, scale: 1.0, radius: 3.6, height: 4.5 },
  { id: "gob-hut-2", kind: "goblin_hut", x: 204, z: -212, rotation: 0.1, scale: 1.05, radius: 3.8, height: 4.8 },
  { id: "gob-hut-3", kind: "goblin_hut", x: 226, z: -210, rotation: -0.3, scale: 0.95, radius: 3.4, height: 4.2 },
  { id: "gob-hut-4", kind: "goblin_hut", x: 244, z: -188, rotation: -1.2, scale: 1.0, radius: 3.6, height: 4.5 },
  { id: "gob-hut-5", kind: "goblin_hut", x: 238, z: -158, rotation: -2.2, scale: 0.95, radius: 3.4, height: 4.3 },
  { id: "gob-hut-6", kind: "goblin_hut", x: 210, z: -146, rotation: 3.1, scale: 1.1, radius: 4.0, height: 5.0 },
  { id: "gob-hut-7", kind: "goblin_hut", x: 178, z: -164, rotation: 1.9, scale: 1.0, radius: 3.6, height: 4.5 },
  { id: "gob-tower-1", kind: "goblin_watchtower", x: 168, z: -178, rotation: 1.6, scale: 1.0, radius: 2.8, height: 9.5 },
  { id: "gob-tower-2", kind: "goblin_watchtower", x: 254, z: -172, rotation: -1.4, scale: 1.0, radius: 2.8, height: 9.5 },
  { id: "gob-tower-3", kind: "goblin_watchtower", x: 214, z: -224, rotation: 0.0, scale: 1.0, radius: 2.8, height: 10.0 },
  { id: "gob-fire-1", kind: "goblin_campfire", x: 202, z: -172, rotation: 0.0, scale: 1.0, radius: 1.1, height: 0.9 },
  { id: "gob-fire-2", kind: "goblin_campfire", x: 222, z: -182, rotation: 0.0, scale: 1.0, radius: 1.1, height: 0.9 },
  { id: "gob-fire-3", kind: "goblin_campfire", x: 194, z: -186, rotation: 0.0, scale: 1.0, radius: 1.1, height: 0.9 },

  // Ironjaw Orc Stronghold around (-220, 200): 5 longhouses + central firepit + 6 outer palisade segments with open north (-z) and east (+x) gates.
  { id: "orc-long-1", kind: "orc_longhouse", x: -248, z: 186, rotation: 1.2, scale: 1.0, radius: 5.5, height: 7.8 },
  { id: "orc-long-2", kind: "orc_longhouse", x: -248, z: 218, rotation: 2.1, scale: 1.05, radius: 5.7, height: 8.2 },
  { id: "orc-long-3", kind: "orc_longhouse", x: -222, z: 232, rotation: 3.1, scale: 1.1, radius: 6.0, height: 8.6 },
  { id: "orc-long-4", kind: "orc_longhouse", x: -194, z: 222, rotation: -2.2, scale: 1.0, radius: 5.5, height: 7.8 },
  { id: "orc-long-5", kind: "orc_longhouse", x: -192, z: 176, rotation: -0.75, scale: 1.0, radius: 5.5, height: 7.8 },
  { id: "orc-firepit", kind: "orc_firepit", x: -220, z: 200, rotation: 0.0, scale: 1.0, radius: 2.0, height: 1.1 },
  { id: "orc-palisade-nw", kind: "orc_palisade", x: -252, z: 169, rotation: -2.35, scale: 1.0, radius: 6.5, height: 6.5, boxSize: [14, 6.5, 2.2] },
  { id: "orc-palisade-w1", kind: "orc_palisade", x: -264, z: 188, rotation: -1.65, scale: 1.0, radius: 6.5, height: 6.5, boxSize: [14, 6.5, 2.2] },
  { id: "orc-palisade-w2", kind: "orc_palisade", x: -264, z: 216, rotation: -1.45, scale: 1.0, radius: 6.5, height: 6.5, boxSize: [14, 6.5, 2.2] },
  { id: "orc-palisade-sw", kind: "orc_palisade", x: -246, z: 236, rotation: -0.68, scale: 1.0, radius: 6.5, height: 6.5, boxSize: [14, 6.5, 2.2] },
  { id: "orc-palisade-s", kind: "orc_palisade", x: -218, z: 244, rotation: 0.05, scale: 1.0, radius: 6.5, height: 6.5, boxSize: [14, 6.5, 2.2] },
  { id: "orc-palisade-se", kind: "orc_palisade", x: -188, z: 234, rotation: 0.85, scale: 1.0, radius: 6.5, height: 6.5, boxSize: [14, 6.5, 2.2] },

  // Crimson Dragon Spire around (230, 200): 6 jagged spires + 1 hoard altar.
  { id: "dragon-crag-1", kind: "dragon_crag", x: 184, z: 198, rotation: 0.4, scale: 1.15, radius: 6.2, height: 22.0 },
  { id: "dragon-crag-2", kind: "dragon_crag", x: 204, z: 158, rotation: 1.3, scale: 1.0, radius: 5.8, height: 19.0 },
  { id: "dragon-crag-3", kind: "dragon_crag", x: 252, z: 158, rotation: 2.2, scale: 1.2, radius: 6.5, height: 24.0 },
  { id: "dragon-crag-4", kind: "dragon_crag", x: 278, z: 202, rotation: 3.0, scale: 1.1, radius: 6.0, height: 21.0 },
  { id: "dragon-crag-5", kind: "dragon_crag", x: 258, z: 242, rotation: -1.6, scale: 1.25, radius: 6.8, height: 26.0 },
  { id: "dragon-crag-6", kind: "dragon_crag", x: 196, z: 238, rotation: -0.7, scale: 1.05, radius: 5.8, height: 20.0 },
  { id: "dragon-hoard-1", kind: "dragon_hoard", x: 244, z: 210, rotation: -0.6, scale: 1.0, radius: 3.0, height: 2.4 },

  // Deo's Ashen Caldera around (0, -360): 8 ringed obsidian monoliths at radius 48m.
  { id: "deo-mono-1", kind: "obsidian_monolith", x: 0, z: -408, rotation: 0.0, scale: 1.1, radius: 3.2, height: 16.0 },
  { id: "deo-mono-2", kind: "obsidian_monolith", x: 34, z: -394, rotation: -0.79, scale: 1.0, radius: 3.0, height: 14.5 },
  { id: "deo-mono-3", kind: "obsidian_monolith", x: 48, z: -360, rotation: -1.57, scale: 1.15, radius: 3.2, height: 16.5 },
  { id: "deo-mono-4", kind: "obsidian_monolith", x: 34, z: -326, rotation: -2.36, scale: 1.0, radius: 3.0, height: 14.5 },
  { id: "deo-mono-5", kind: "obsidian_monolith", x: 0, z: -312, rotation: 3.14, scale: 1.1, radius: 3.2, height: 16.0 },
  { id: "deo-mono-6", kind: "obsidian_monolith", x: -34, z: -326, rotation: 2.36, scale: 1.0, radius: 3.0, height: 14.5 },
  { id: "deo-mono-7", kind: "obsidian_monolith", x: -48, z: -360, rotation: 1.57, scale: 1.15, radius: 3.2, height: 16.5 },
  { id: "deo-mono-8", kind: "obsidian_monolith", x: -34, z: -394, rotation: 0.79, scale: 1.0, radius: 3.0, height: 14.5 },
];

function structureToBox(structure: MonsterStructure): MonsterBox | null {
  if (structure.kind === "goblin_campfire") {
    return null;
  }
  if (structure.boxSize) {
    const [bw, bh, bd] = structure.boxSize;
    const cos = Math.abs(Math.cos(structure.rotation));
    const sin = Math.abs(Math.sin(structure.rotation));
    const w = bw * cos + bd * sin;
    const d = bw * sin + bd * cos;
    return {
      position: [structure.x, bh / 2, structure.z],
      size: [Number(w.toFixed(2)), bh, Number(d.toFixed(2))],
    };
  }
  const footprint = structure.radius * 1.6;
  return {
    position: [structure.x, structure.height / 2, structure.z],
    size: [Number(footprint.toFixed(2)), structure.height, Number(footprint.toFixed(2))],
  };
}

const PERIMETER_WALL_HEIGHT = 18;
const PERIMETER_WALL_THICKNESS = 2;
const PERIMETER_BOXES: readonly MonsterBox[] = [
  { position: [0, PERIMETER_WALL_HEIGHT / 2, -WORLD_HALF], size: [WORLD_HALF * 2, PERIMETER_WALL_HEIGHT, PERIMETER_WALL_THICKNESS] },
  { position: [0, PERIMETER_WALL_HEIGHT / 2, WORLD_HALF], size: [WORLD_HALF * 2, PERIMETER_WALL_HEIGHT, PERIMETER_WALL_THICKNESS] },
  { position: [-WORLD_HALF, PERIMETER_WALL_HEIGHT / 2, 0], size: [PERIMETER_WALL_THICKNESS, PERIMETER_WALL_HEIGHT, WORLD_HALF * 2] },
  { position: [WORLD_HALF, PERIMETER_WALL_HEIGHT / 2, 0], size: [PERIMETER_WALL_THICKNESS, PERIMETER_WALL_HEIGHT, WORLD_HALF * 2] },
];

export const MONSTER_VALLEY_BOXES: readonly MonsterBox[] = [
  ...MONSTER_VALLEY_STRUCTURES.map(structureToBox).filter((box): box is MonsterBox => box !== null),
  ...PERIMETER_BOXES,
];

const monsterRequest = (reason: string) => ({
  item: "rare_gem" as const,
  quantity: 1,
  reason,
  reward: "healing_potion" as const,
  rewardQuantity: 2,
});

export const MONSTER_VALLEY_ROSTER: NpcDefinition[] = [
  // The Deo and Caldera Kin (deos_rift)
  {
    id: "mv-deo-boss",
    name: "The Deo, Ashborn Colossus",
    job: "warrior",
    title: "World Boss of the Ashen Caldera",
    zone: "monster_valley",
    race: "deo",
    hostile: true,
    scale: 1.0,
    x: 0,
    z: -360,
    color: "#c2410c",
    hp: 900,
    request: monsterRequest("Challenge the Ashborn Colossus"),
  },
  {
    id: "mv-deo-kin-1",
    name: "Emberborn Giant",
    job: "warrior",
    title: "Caldera Kin Guardian",
    zone: "monster_valley",
    race: "deo",
    hostile: true,
    scale: 0.72,
    x: -24,
    z: -346,
    color: "#ea580c",
    hp: 420,
    request: monsterRequest("Defend the caldera rim"),
  },
  {
    id: "mv-deo-kin-2",
    name: "Cinderborn Giant",
    job: "warrior",
    title: "Caldera Kin Guardian",
    zone: "monster_valley",
    race: "deo",
    hostile: true,
    scale: 0.72,
    x: 24,
    z: -348,
    color: "#dc2626",
    hp: 420,
    request: monsterRequest("Defend the caldera rim"),
  },

  // Dragons (dragon_spire)
  {
    id: "mv-dragon-elder",
    name: "Ignisrax, Crimson Elder",
    job: "magician",
    title: "Elder Wyrm of the Crimson Spire",
    zone: "monster_valley",
    race: "dragon",
    hostile: true,
    scale: 1.25,
    x: 224,
    z: 202,
    color: "#b91c1c",
    hp: 750,
    request: monsterRequest("Answer the Elder Wyrm"),
  },
  {
    id: "mv-dragon-wyrm-1",
    name: "Ashwing Drake",
    job: "magician",
    title: "Crimson Spire Brood",
    zone: "monster_valley",
    race: "dragon",
    hostile: true,
    scale: 0.9,
    x: 196,
    z: 178,
    color: "#dc2626",
    hp: 440,
    request: monsterRequest("Confront the Spire Brood"),
  },
  {
    id: "mv-dragon-wyrm-2",
    name: "Cinderfang Wyvern",
    job: "magician",
    title: "Crimson Spire Brood",
    zone: "monster_valley",
    race: "dragon",
    hostile: true,
    scale: 0.9,
    x: 260,
    z: 184,
    color: "#ef4444",
    hp: 440,
    request: monsterRequest("Confront the Spire Brood"),
  },
  {
    id: "mv-dragon-wyrm-3",
    name: "Pyrecrest Wyrm",
    job: "magician",
    title: "Crimson Spire Brood",
    zone: "monster_valley",
    race: "dragon",
    hostile: true,
    scale: 0.9,
    x: 226,
    z: 242,
    color: "#991b1b",
    hp: 440,
    request: monsterRequest("Confront the Spire Brood"),
  },

  // Sylvan Elves (elven_glade, neutral guardians)
  {
    id: "mv-elf-elder",
    name: "Elder Aelindra Moonweaver",
    job: "magician",
    title: "Keeper of the Moonstone Plaza",
    zone: "monster_valley",
    race: "elf",
    hostile: false,
    scale: 1.0,
    x: -210,
    z: -190,
    color: "#10b981",
    hp: 260,
    request: {
      item: "rare_gem",
      quantity: 1,
      reason: "Mend the Moonstone wards",
      reward: "healing_potion",
      rewardQuantity: 3,
    },
  },
  {
    id: "mv-elf-warden-1",
    name: "Warden Thalor Leafblade",
    job: "warrior",
    title: "Sylvan Glade Warden",
    zone: "monster_valley",
    race: "elf",
    hostile: false,
    scale: 1.0,
    x: -194,
    z: -176,
    color: "#059669",
    hp: 210,
    request: {
      item: "iron",
      quantity: 4,
      reason: "Reinforce moonsteel glaives",
      reward: "healing_potion",
      rewardQuantity: 2,
    },
  },
  {
    id: "mv-elf-warden-2",
    name: "Warden Lyriel Starbow",
    job: "magician",
    title: "Sylvan Glade Warden",
    zone: "monster_valley",
    race: "elf",
    hostile: false,
    scale: 1.0,
    x: -224,
    z: -174,
    color: "#34d399",
    hp: 210,
    request: {
      item: "rare_gem",
      quantity: 1,
      reason: "Attune the glade lanterns",
      reward: "healing_potion",
      rewardQuantity: 2,
    },
  },
  {
    id: "mv-elf-warden-3",
    name: "Warden Caelum Dawnshield",
    job: "warrior",
    title: "Sylvan Glade Warden",
    zone: "monster_valley",
    race: "elf",
    hostile: false,
    scale: 1.0,
    x: -196,
    z: -200,
    color: "#047857",
    hp: 210,
    request: {
      item: "wood",
      quantity: 6,
      reason: "Carve new sanctuary shields",
      reward: "healing_potion",
      rewardQuantity: 2,
    },
  },
  {
    id: "mv-elf-warden-4",
    name: "Warden Sylvara Moonspell",
    job: "magician",
    title: "Sylvan Glade Warden",
    zone: "monster_valley",
    race: "elf",
    hostile: false,
    scale: 1.0,
    x: -222,
    z: -202,
    color: "#6ee7b7",
    hp: 210,
    request: {
      item: "rare_gem",
      quantity: 1,
      reason: "Replenish the moonweave barrier",
      reward: "healing_potion",
      rewardQuantity: 2,
    },
  },
  {
    id: "mv-elf-villager-1",
    name: "Lirael Mossweaver",
    job: "healer",
    title: "Elven Herbalist",
    zone: "monster_valley",
    race: "elf",
    hostile: false,
    scale: 0.96,
    x: -208,
    z: -204,
    color: "#5eead4",
    hp: 150,
    request: {
      item: "wood",
      quantity: 4,
      reason: "Tend the drying racks for moonleaf tea",
      reward: "healing_potion",
      rewardQuantity: 2,
    },
  },
  {
    id: "mv-elf-villager-2",
    name: "Faelar Runescribe",
    job: "teacher",
    title: "Elven Archivist",
    zone: "monster_valley",
    race: "elf",
    hostile: false,
    scale: 0.98,
    x: -224,
    z: -188,
    color: "#2dd4bf",
    hp: 150,
    request: {
      item: "stone",
      quantity: 4,
      reason: "Etch valley maps onto slate",
      reward: "healing_potion",
      rewardQuantity: 2,
    },
  },
  {
    id: "mv-elf-villager-3",
    name: "Elowen Dewmender",
    job: "healer",
    title: "Elven Apothecary",
    zone: "monster_valley",
    race: "elf",
    hostile: false,
    scale: 0.95,
    x: -202,
    z: -162,
    color: "#14b8a6",
    hp: 150,
    request: {
      item: "rare_gem",
      quantity: 1,
      reason: "Distill a clear restorative tonic",
      reward: "healing_potion",
      rewardQuantity: 3,
    },
  },
  {
    id: "mv-elf-villager-4",
    name: "Orin Silverleaf",
    job: "teacher",
    title: "Elven Wayfinder",
    zone: "monster_valley",
    race: "elf",
    hostile: false,
    scale: 1.0,
    x: -216,
    z: -160,
    color: "#0d9488",
    hp: 150,
    request: {
      item: "wood",
      quantity: 5,
      reason: "Replace trail markers along the glade edge",
      reward: "healing_potion",
      rewardQuantity: 1,
    },
  },

  // Goblin Warren Pack (goblin_warren)
  {
    id: "mv-goblin-chief",
    name: "Chieftain Skritch Bonegnaw",
    job: "warrior",
    title: "Warren Pack Chieftain",
    zone: "monster_valley",
    race: "goblin",
    hostile: true,
    scale: 1.15,
    x: 210,
    z: -180,
    color: "#65a30d",
    hp: 240,
    request: monsterRequest("Challenge the pack chieftain"),
  },
  {
    id: "mv-goblin-shaman-1",
    name: "Hex-Shaman Zog",
    job: "magician",
    title: "Goblin Hex-Caster",
    zone: "monster_valley",
    race: "goblin",
    hostile: true,
    scale: 0.95,
    x: 196,
    z: -196,
    color: "#84cc16",
    hp: 150,
    request: monsterRequest("Break the hex totem"),
  },
  {
    id: "mv-goblin-shaman-2",
    name: "Hex-Shaman Vex",
    job: "magician",
    title: "Goblin Hex-Caster",
    zone: "monster_valley",
    race: "goblin",
    hostile: true,
    scale: 0.95,
    x: 228,
    z: -194,
    color: "#a3e635",
    hp: 150,
    request: monsterRequest("Break the hex totem"),
  },
  {
    id: "mv-goblin-raider-1",
    name: "Goblin Raider Snag",
    job: "criminal",
    title: "Warren Scavenger",
    zone: "monster_valley",
    race: "goblin",
    hostile: true,
    scale: 0.9,
    x: 192,
    z: -164,
    color: "#4d7c0f",
    hp: 120,
    request: monsterRequest("Drive off the raiders"),
  },
  {
    id: "mv-goblin-raider-2",
    name: "Goblin Raider Grip",
    job: "criminal",
    title: "Warren Scavenger",
    zone: "monster_valley",
    race: "goblin",
    hostile: true,
    scale: 0.88,
    x: 204,
    z: -158,
    color: "#4d7c0f",
    hp: 120,
    request: monsterRequest("Drive off the raiders"),
  },
  {
    id: "mv-goblin-raider-3",
    name: "Goblin Raider Runt",
    job: "criminal",
    title: "Warren Scavenger",
    zone: "monster_valley",
    race: "goblin",
    hostile: true,
    scale: 0.86,
    x: 224,
    z: -162,
    color: "#65a30d",
    hp: 120,
    request: monsterRequest("Drive off the raiders"),
  },
  {
    id: "mv-goblin-raider-4",
    name: "Goblin Raider Scab",
    job: "criminal",
    title: "Warren Scavenger",
    zone: "monster_valley",
    race: "goblin",
    hostile: true,
    scale: 0.92,
    x: 236,
    z: -174,
    color: "#4d7c0f",
    hp: 120,
    request: monsterRequest("Drive off the raiders"),
  },
  {
    id: "mv-goblin-raider-5",
    name: "Goblin Raider Twitch",
    job: "criminal",
    title: "Warren Scavenger",
    zone: "monster_valley",
    race: "goblin",
    hostile: true,
    scale: 0.88,
    x: 178,
    z: -182,
    color: "#65a30d",
    hp: 120,
    request: monsterRequest("Drive off the raiders"),
  },
  {
    id: "mv-goblin-raider-6",
    name: "Goblin Raider Muck",
    job: "criminal",
    title: "Warren Scavenger",
    zone: "monster_valley",
    race: "goblin",
    hostile: true,
    scale: 0.9,
    x: 244,
    z: -206,
    color: "#4d7c0f",
    hp: 120,
    request: monsterRequest("Drive off the raiders"),
  },

  // Orc Stronghold Warband (orc_stronghold)
  {
    id: "mv-orc-warlord",
    name: "Warlord Grog Ironjaw",
    job: "warrior",
    title: "Ironjaw Warband Leader",
    zone: "monster_valley",
    race: "orc",
    hostile: true,
    scale: 1.2,
    x: -220,
    z: 186,
    color: "#c2410c",
    hp: 480,
    request: monsterRequest("Challenge the warlord"),
  },
  {
    id: "mv-orc-warrior-1",
    name: "Ironjaw Berserker Krul",
    job: "warrior",
    title: "Stronghold Berserker",
    zone: "monster_valley",
    race: "orc",
    hostile: true,
    scale: 1.0,
    x: -208,
    z: 180,
    color: "#9a3412",
    hp: 260,
    request: monsterRequest("Stand against the warband"),
  },
  {
    id: "mv-orc-warrior-2",
    name: "Ironjaw Berserker Drok",
    job: "warrior",
    title: "Stronghold Berserker",
    zone: "monster_valley",
    race: "orc",
    hostile: true,
    scale: 1.02,
    x: -232,
    z: 180,
    color: "#9a3412",
    hp: 260,
    request: monsterRequest("Stand against the warband"),
  },
  {
    id: "mv-orc-warrior-3",
    name: "Ironjaw Berserker Thrak",
    job: "warrior",
    title: "Stronghold Berserker",
    zone: "monster_valley",
    race: "orc",
    hostile: true,
    scale: 1.0,
    x: -204,
    z: 198,
    color: "#7c2d12",
    hp: 260,
    request: monsterRequest("Stand against the warband"),
  },
  {
    id: "mv-orc-warrior-4",
    name: "Ironjaw Berserker Mog",
    job: "warrior",
    title: "Stronghold Berserker",
    zone: "monster_valley",
    race: "orc",
    hostile: true,
    scale: 1.04,
    x: -236,
    z: 204,
    color: "#9a3412",
    hp: 260,
    request: monsterRequest("Stand against the warband"),
  },
  {
    id: "mv-orc-warrior-5",
    name: "Ironjaw Berserker Skar",
    job: "warrior",
    title: "Stronghold Berserker",
    zone: "monster_valley",
    race: "orc",
    hostile: true,
    scale: 0.98,
    x: -210,
    z: 214,
    color: "#7c2d12",
    hp: 260,
    request: monsterRequest("Stand against the warband"),
  },
  {
    id: "mv-orc-warrior-6",
    name: "Ironjaw Berserker Uruk",
    job: "warrior",
    title: "Stronghold Berserker",
    zone: "monster_valley",
    race: "orc",
    hostile: true,
    scale: 1.05,
    x: -230,
    z: 216,
    color: "#9a3412",
    hp: 260,
    request: monsterRequest("Stand against the warband"),
  },
];

export const isMonsterNpc = (npc: {
  id?: string;
  zone?: string;
  race?: MonsterRace;
}): boolean =>
  npc.zone === "monster_valley" ||
  Boolean(npc.race) ||
  Boolean(npc.id?.startsWith("mv-"));

export const isHostileMonster = (npc: {
  id?: string;
  zone?: string;
  race?: MonsterRace;
  hostile?: boolean;
}): boolean => npc.hostile === true;
