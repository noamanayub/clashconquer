import type { NpcDefinition } from "./civic.ts";

export type BiomeClimate = "snow" | "desert" | "forest" | "highlands";

export interface BiomeSettlement {
  id: string;
  name: string;
  climate: BiomeClimate;
  x: number;
  z: number;
  radius: number;
  color: string;
  weather: string;
}

export interface BiomeHouseDef {
  id: string;
  settlementId: string;
  climate: BiomeClimate;
  kind:
    | "snow_lodge"
    | "desert_adobe"
    | "desert_oasis"
    | "forest_cabin"
    | "highland_croft"
    | "hearth_fire";
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  yaw: number;
}

export const BIOME_SETTLEMENTS: readonly BiomeSettlement[] = [
  {
    id: "frosthaven",
    name: "Frosthaven Hamlet",
    climate: "snow",
    x: -56,
    z: -404,
    radius: 36,
    color: "#93c5fd",
    weather: "Blizzard Snowfields",
  },
  {
    id: "sunhaven",
    name: "Sunhaven Oasis",
    climate: "desert",
    x: -56,
    z: 404,
    radius: 36,
    color: "#f59e0b",
    weather: "Scorching Dunes",
  },
  {
    id: "timberhollow",
    name: "Timberhollow Village",
    climate: "forest",
    x: -404,
    z: 14,
    radius: 36,
    color: "#4ade80",
    weather: "Misty Pinewoods",
  },
  {
    id: "stonecrest-stead",
    name: "Stonecrest Stead",
    climate: "highlands",
    x: 404,
    z: 14,
    radius: 36,
    color: "#a8a29e",
    weather: "Windswept Highlands",
  },
];

// Four courtyard houses placed at cardinal inward yaws so AABB colliders match rendered walls.
const HOUSE_SLOTS: readonly { suffix: string; dx: number; dz: number; yaw: number }[] = [
  { suffix: "nw", dx: -14, dz: -13, yaw: 0 },
  { suffix: "ne", dx: 14, dz: -13, yaw: 0 },
  { suffix: "sw", dx: -14, dz: 13, yaw: Math.PI },
  { suffix: "se", dx: 14, dz: 13, yaw: Math.PI },
];

export const BIOME_SETTLEMENT_HOUSES: readonly BiomeHouseDef[] = [
  // Frosthaven Hamlet (snow): 4 timber snow lodges + central hearth fire
  ...HOUSE_SLOTS.map((slot): BiomeHouseDef => ({
    id: `frosthaven-lodge-${slot.suffix}`,
    settlementId: "frosthaven",
    climate: "snow",
    kind: "snow_lodge",
    x: -56 + slot.dx,
    z: -404 + slot.dz,
    w: 7.0,
    h: 4.4,
    d: 6.0,
    yaw: slot.yaw,
  })),
  {
    id: "frosthaven-hearth",
    settlementId: "frosthaven",
    climate: "snow",
    kind: "hearth_fire",
    x: -56,
    z: -404,
    w: 2.6,
    h: 0.7,
    d: 2.6,
    yaw: 0,
  },

  // Sunhaven Oasis (desert): 4 adobe homes + central oasis pool (walkable edge, no solid box)
  ...HOUSE_SLOTS.map((slot): BiomeHouseDef => ({
    id: `sunhaven-adobe-${slot.suffix}`,
    settlementId: "sunhaven",
    climate: "desert",
    kind: "desert_adobe",
    x: -56 + slot.dx,
    z: 404 + slot.dz,
    w: 6.8,
    h: 4.2,
    d: 6.0,
    yaw: slot.yaw,
  })),
  {
    id: "sunhaven-oasis",
    settlementId: "sunhaven",
    climate: "desert",
    kind: "desert_oasis",
    x: -56,
    z: 404,
    w: 8.5,
    h: 0.2,
    d: 8.5,
    yaw: 0,
  },

  // Timberhollow Village (forest): 4 pinewood cabins + central hearth fire
  ...HOUSE_SLOTS.map((slot): BiomeHouseDef => ({
    id: `timberhollow-cabin-${slot.suffix}`,
    settlementId: "timberhollow",
    climate: "forest",
    kind: "forest_cabin",
    x: -404 + slot.dx,
    z: 14 + slot.dz,
    w: 7.0,
    h: 4.2,
    d: 5.8,
    yaw: slot.yaw,
  })),
  {
    id: "timberhollow-hearth",
    settlementId: "timberhollow",
    climate: "forest",
    kind: "hearth_fire",
    x: -404,
    z: 14,
    w: 2.6,
    h: 0.7,
    d: 2.6,
    yaw: 0,
  },

  // Stonecrest Stead (highlands): 4 slate stone crofts + central hearth fire
  ...HOUSE_SLOTS.map((slot): BiomeHouseDef => ({
    id: `stonecrest-croft-${slot.suffix}`,
    settlementId: "stonecrest-stead",
    climate: "highlands",
    kind: "highland_croft",
    x: 404 + slot.dx,
    z: 14 + slot.dz,
    w: 7.0,
    h: 4.0,
    d: 5.8,
    yaw: slot.yaw,
  })),
  {
    id: "stonecrest-hearth",
    settlementId: "stonecrest-stead",
    climate: "highlands",
    kind: "hearth_fire",
    x: 404,
    z: 14,
    w: 2.6,
    h: 0.7,
    d: 2.6,
    yaw: 0,
  },
];

// Solid collision boxes for central hearth firepits; all 16 houses are enterable via BUILDINGS/DOORS.
export const BIOME_SETTLEMENT_OBSTACLES: {
  id: string;
  position: [number, number, number];
  size: [number, number, number];
}[] = BIOME_SETTLEMENT_HOUSES.flatMap((house) => {
  if (house.kind !== "hearth_fire") return [];
  return [
    {
      id: `biome-settlement-${house.id}`,
      position: [house.x, 0.45, house.z] as [number, number, number],
      size: [2.6, 0.9, 2.6] as [number, number, number],
    },
  ];
});

export const BIOME_NPC_ROSTER: NpcDefinition[] = [
  // Frosthaven Hamlet (snow): centered at (-56, -404)
  {
    id: "frosthaven-freya",
    name: "Freya Snowdrift",
    job: "farmer",
    title: "Winter Herder: tends hardy frost-root beds",
    zone: "village",
    climate: "snow",
    x: -56,
    z: -410.5,
    color: "#93c5fd",
    hp: 85,
    request: {
      item: "wood",
      quantity: 10,
      reason: "Reinforce the cold frames against snowdrifts",
      reward: "healing_potion",
      rewardQuantity: 1,
    },
  },
  {
    id: "frosthaven-bjorn",
    name: "Bjorn Frostforge",
    job: "smith",
    title: "Glacier Smith: tempers cold-forged iron",
    zone: "village",
    climate: "snow",
    x: -62.5,
    z: -404,
    color: "#64748b",
    hp: 130,
    request: {
      item: "iron",
      quantity: 10,
      reason: "Forge snow-cleats and hearth pokers for the hamlet",
      reward: "sword",
      rewardQuantity: 1,
    },
  },
  {
    id: "frosthaven-astrid",
    name: "Astrid Iceweaver",
    job: "merchant",
    title: "Fur Trader: outfits blizzard caravans",
    zone: "village",
    climate: "snow",
    x: -49.5,
    z: -404,
    color: "#bae6fd",
    hp: 90,
    request: {
      item: "wood",
      quantity: 10,
      reason: "Build sled crates for northern supply runs",
      reward: "leather_satchel",
      rewardQuantity: 1,
    },
  },
  {
    id: "frosthaven-torvald",
    name: "Torvald Winterwatch",
    job: "warrior",
    title: "Snowfield Sentinel: guards the northern hearth",
    zone: "village",
    climate: "snow",
    x: -56,
    z: -397.5,
    color: "#475569",
    hp: 185,
    request: {
      item: "iron",
      quantity: 10,
      reason: "Mend wind-scoured shield rims for the watch",
      reward: "iron_shield",
      rewardQuantity: 1,
    },
  },
  {
    id: "frosthaven-ingrid",
    name: "Ingrid Hearthkeeper",
    job: "healer",
    title: "Hearth Healer: brews warming spiced tonics",
    zone: "village",
    climate: "snow",
    x: -61.8,
    z: -398.5,
    color: "#cbd5e1",
    hp: 85,
    request: {
      item: "rare_gem",
      quantity: 1,
      reason: "Infuse a warming crystal draft for frostbite",
      reward: "healing_potion",
      rewardQuantity: 3,
    },
  },

  // Sunhaven Oasis (desert): centered at (-56, 404)
  {
    id: "sunhaven-tariq",
    name: "Tariq Sunweaver",
    job: "merchant",
    title: "Dune Merchant: deals in silk and desert spice",
    zone: "village",
    climate: "desert",
    x: -56,
    z: 397.5,
    color: "#f59e0b",
    hp: 90,
    request: {
      item: "wood",
      quantity: 10,
      reason: "Frame shaded awning stalls along the oasis",
      reward: "leather_satchel",
      rewardQuantity: 1,
    },
  },
  {
    id: "sunhaven-amira",
    name: "Amira Sandbloom",
    job: "healer",
    title: "Oasis Apothecary: distills cooling cactus balm",
    zone: "village",
    climate: "desert",
    x: -62.5,
    z: 404,
    color: "#fbbf24",
    hp: 85,
    request: {
      item: "rare_gem",
      quantity: 1,
      reason: "Prepare cooling restorative elixirs for travelers",
      reward: "healing_potion",
      rewardQuantity: 3,
    },
  },
  {
    id: "sunhaven-khalid",
    name: "Khalid Dunewarden",
    job: "warrior",
    title: "Oasis Warden: protects wells from dune raiders",
    zone: "village",
    climate: "desert",
    x: -49.5,
    z: 404,
    color: "#b45309",
    hp: 185,
    request: {
      item: "iron",
      quantity: 10,
      reason: "Patch sun-baked lamellar plates for the patrol",
      reward: "iron_shield",
      rewardQuantity: 1,
    },
  },
  {
    id: "sunhaven-nadia",
    name: "Nadia Oasiswright",
    job: "farmer",
    title: "Date Tender: channels irrigation from the pool",
    zone: "village",
    climate: "desert",
    x: -56,
    z: 410.5,
    color: "#d97706",
    hp: 85,
    request: {
      item: "wood",
      quantity: 10,
      reason: "Build lattice trellises to shade young palms",
      reward: "healing_potion",
      rewardQuantity: 1,
    },
  },
  {
    id: "sunhaven-zayn",
    name: "Zayn Mirageblade",
    job: "smith",
    title: "Sunforge Smith: hammers lean desert steel",
    zone: "village",
    climate: "desert",
    x: -50.2,
    z: 409.5,
    color: "#92400e",
    hp: 125,
    request: {
      item: "iron",
      quantity: 10,
      reason: "Refill the open-air kiln with desert iron ore",
      reward: "sword",
      rewardQuantity: 1,
    },
  },

  // Timberhollow Village (forest): centered at (-404, 14)
  {
    id: "timberhollow-rowan",
    name: "Rowan Fernbrook",
    job: "farmer",
    title: "Woodland Grower: cultivates moss-bed herbs",
    zone: "village",
    climate: "forest",
    x: -404,
    z: 7.5,
    color: "#4ade80",
    hp: 85,
    request: {
      item: "wood",
      quantity: 10,
      reason: "Stake raised garden beds beneath the pines",
      reward: "healing_potion",
      rewardQuantity: 1,
    },
  },
  {
    id: "timberhollow-sylvi",
    name: "Sylvi Mosscloak",
    job: "merchant",
    title: "Forest Peddler: barters resin, bark, and sap",
    zone: "village",
    climate: "forest",
    x: -410.5,
    z: 14,
    color: "#16a34a",
    hp: 90,
    request: {
      item: "wood",
      quantity: 10,
      reason: "Assemble dry pack frames for forest couriers",
      reward: "leather_satchel",
      rewardQuantity: 1,
    },
  },
  {
    id: "timberhollow-gareth",
    name: "Gareth Pineaxe",
    job: "woodcutter",
    title: "Timberwright: fells seasoned pine for cabins",
    zone: "village",
    climate: "forest",
    x: -397.5,
    z: 14,
    color: "#166534",
    hp: 105,
    request: {
      item: "stone",
      quantity: 4,
      reason: "Shore up the muddy log-hauling track",
      reward: "wood",
      rewardQuantity: 5,
    },
  },
  {
    id: "timberhollow-elena",
    name: "Elena Leafhealer",
    job: "healer",
    title: "Grove Herbalist: steeps pine-needle remedies",
    zone: "village",
    climate: "forest",
    x: -404,
    z: 20.5,
    color: "#86efac",
    hp: 85,
    request: {
      item: "rare_gem",
      quantity: 1,
      reason: "Grind clear crystal to purify mist-damp salves",
      reward: "healing_potion",
      rewardQuantity: 3,
    },
  },
  {
    id: "timberhollow-cedric",
    name: "Cedric Barkwarden",
    job: "warrior",
    title: "Deepwood Scout: watches the misty timberline",
    zone: "village",
    climate: "forest",
    x: -409.8,
    z: 19.5,
    color: "#14532d",
    hp: 185,
    request: {
      item: "iron",
      quantity: 10,
      reason: "Rivet forest-green bucklers for the scouts",
      reward: "iron_shield",
      rewardQuantity: 1,
    },
  },

  // Stonecrest Stead (highlands): centered at (404, 14)
  {
    id: "stonecrest-callum",
    name: "Callum Craghammer",
    job: "smith",
    title: "Highland Smith: shapes heavy ridge iron",
    zone: "village",
    climate: "highlands",
    x: 404,
    z: 7.5,
    color: "#a8a29e",
    hp: 130,
    request: {
      item: "iron",
      quantity: 10,
      reason: "Hammer wedge spikes for windy crag repairs",
      reward: "sword",
      rewardQuantity: 1,
    },
  },
  {
    id: "stonecrest-fiona",
    name: "Fiona Heatherloom",
    job: "merchant",
    title: "Wool Factor: trades thick highland weaves",
    zone: "village",
    climate: "highlands",
    x: 397.5,
    z: 14,
    color: "#d6d3d1",
    hp: 90,
    request: {
      item: "wood",
      quantity: 10,
      reason: "Repair the loom frames inside the wool store",
      reward: "leather_satchel",
      rewardQuantity: 1,
    },
  },
  {
    id: "stonecrest-duncan",
    name: "Duncan Slatepick",
    job: "stonebreaker",
    title: "Slate Mason: splits windbreak stone slabs",
    zone: "village",
    climate: "highlands",
    x: 410.5,
    z: 14,
    color: "#78716c",
    hp: 125,
    request: {
      item: "wood",
      quantity: 5,
      reason: "Brace hauling sleds for heavy ridge slate",
      reward: "stone",
      rewardQuantity: 5,
    },
  },
  {
    id: "stonecrest-maeve",
    name: "Maeve Windwatcher",
    job: "healer",
    title: "Ridge Mender: treats sprains and gale chills",
    zone: "village",
    climate: "highlands",
    x: 404,
    z: 20.5,
    color: "#a8a29e",
    hp: 85,
    request: {
      item: "rare_gem",
      quantity: 1,
      reason: "Set a calming stone tonic for highland fever",
      reward: "healing_potion",
      rewardQuantity: 3,
    },
  },
  {
    id: "stonecrest-lachlan",
    name: "Lachlan Stoneguard",
    job: "warrior",
    title: "Crag Warden: shields the stead from ridge storms",
    zone: "village",
    climate: "highlands",
    x: 409.8,
    z: 19.5,
    color: "#57534e",
    hp: 185,
    request: {
      item: "iron",
      quantity: 10,
      reason: "Strengthen tower shield bands for high winds",
      reward: "iron_shield",
      rewardQuantity: 1,
    },
  },
];
