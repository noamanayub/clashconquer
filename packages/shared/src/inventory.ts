import { hasWallLineOfSight } from "./buildings.ts";
import type { CivicZone } from "./civic.ts";
import { ARTISAN_GEAR_IDS } from "./gear.ts";
import { CLOTHES_DEFINITIONS, CLOTHES_IDS } from "./clothes.ts";

export const BASE_INVENTORY_SLOTS = 10;
export const INVENTORY_SLOTS = 999; // the Infinity Pack's practically unlimited storage
export const CRAFTING_GRID_SIZE = 8;
export const CRAFTING_CELL_COUNT = CRAFTING_GRID_SIZE * CRAFTING_GRID_SIZE;
export const GATHER_RANGE = 2.5;
export const NODE_RESPAWN_MS = 30_000;
export const RESOURCE_BASE_COOLDOWN_MS = 5_000;
export const RESOURCE_COOLDOWN_STEP_MS = 2_000;
export const RESOURCE_COOLDOWN_STEPS = 10;
export const POTION_COOLDOWN_MS = 1_500;
export const DEFEAT_PENALTY_MS = 60 * 60 * 1000;
export const DEFEAT_ITEM_LOSS_RATE = 0.2;
export const MAX_HP = 100;
export const MAX_STAMINA = 100;
export const MAX_ENERGY = 100;
export const POTION_HEAL_HP = 30;
export const CAMPFIRE_HAZARD_RADIUS = 1.25;
export const CAMPFIRE_DAMAGE_PER_SEC = 15;

export function computeResourceCooldownMs(gatherCount: number): number {
  const step =
    ((gatherCount % RESOURCE_COOLDOWN_STEPS) + RESOURCE_COOLDOWN_STEPS) %
    RESOURCE_COOLDOWN_STEPS;
  return RESOURCE_BASE_COOLDOWN_MS + step * RESOURCE_COOLDOWN_STEP_MS;
}

export const ITEM_IDS = [
  ...ARTISAN_GEAR_IDS,
  ...CLOTHES_IDS,
  "wheat",
  "corn",
  "cabbage",
  "pumpkin",
  "blackglass_bread",
  "blackglass_stew",
  "raw_meat",
  "leather",
  "wood",
  "stone",
  "iron",
  "rare_gem",
  "wooden_sword",
  "stone_sword",
  "sword",
  "gem_sword",
  "wooden_shield",
  "iron_shield",
  "leather_helmet",
  "iron_helmet",
  "leather_tunic",
  "chest_armor",
  "guard_uniform",
  "leather_pants",
  "iron_pants",
  "leather_satchel",
  "explorer_pack",
  "royal_pack",
  "infinite_bag",
  "healing_potion",
  "key_cell",
  "key_armory",
  "key_warden",
  "key_corridor",
  "key_exit",
  "key_chest_footlocker",
  "key_chest_armory",
  "key_chest_coffer",
  "key_chest_infirmary",
  "treasure_key",
  "fire_stone", "lightning_stone", "venom_stone",
  "fire_sword", "lightning_sword", "fire_shield", "lightning_shield",
  "strong_healing_potion", "poison_potion", "fire_potion", "lightning_potion",
] as const;
export type ItemId = (typeof ITEM_IDS)[number];
export type ItemCategory = "resource" | "weapon" | "armor" | "consumable" | "bag" | "instrument" | "clothes";
export type ItemRarity = "common" | "rare" | "epic" | "legendary";
export const EQUIPMENT_SLOT_NAMES = [
  "weapon",
  "offhand",
  "helmet",
  "chest",
  "pants",
  "bag",
  "outfit",
] as const;
export function canEquipInSlot(def: Pick<ItemDefinition, "equipmentSlot">, slot: EquipmentSlotName) {
  return def.equipmentSlot === slot || (slot === "offhand" && def.equipmentSlot === "weapon");
}
export type EquipmentSlotName = (typeof EQUIPMENT_SLOT_NAMES)[number];
export type InventoryScope = "PUBLIC" | "MATCH";

export interface ItemStats {
  attack: number;
  defense: number;
  healHp: number;
  bagSlots?: number;
}
export interface ItemDefinition {
  element?: "fire" | "lightning" | "poison";
  id: ItemId;
  name: string;
  category: ItemCategory;
  rarity: ItemRarity;
  maxStack: number;
  equipmentSlot: EquipmentSlotName | null;
  description: string;
  stats: ItemStats;
}

export const ITEM_DEFINITIONS: Record<ItemId, ItemDefinition> = {
  ...CLOTHES_DEFINITIONS,
  quickstep_knife: { id: "quickstep_knife", name: "Quickstep Knife", category: "weapon", rarity: "common", maxStack: 1, equipmentSlot: "weapon", description: "Rapid close strikes every 0.42 seconds within 2.15 m in world combat.", stats: { attack: 7, defense: 0, healHp: 0 } },
  reedsteel_glaive: { id: "reedsteel_glaive", name: "Reedsteel Glaive", category: "weapon", rarity: "rare", maxStack: 1, equipmentSlot: "weapon", description: "A focused sweeping thrust reaches 4.6 m in world combat.", stats: { attack: 11, defense: 0, healHp: 0 } },
  hearthbreaker_maul: { id: "hearthbreaker_maul", name: "Hearthbreaker Maul", category: "weapon", rarity: "rare", maxStack: 1, equipmentSlot: "weapon", description: "A slow, heavy world strike costs a defending shield 60% more stamina to block.", stats: { attack: 17, defense: 0, healHp: 0 } },
  galeweave_bow: { id: "galeweave_bow", name: "Galeweave Bow", category: "weapon", rarity: "rare", maxStack: 1, equipmentSlot: "weapon", description: "Fires a conjured wind arrow up to 16 m for 10 stamina in world combat. Targets can move out of its path.", stats: { attack: 10, defense: 0, healHp: 0 } },
  stormglass_scepter: { id: "stormglass_scepter", name: "Stormglass Scepter", category: "weapon", rarity: "epic", maxStack: 1, equipmentSlot: "weapon", element: "lightning", description: "Casts a shock bolt up to 12 m for 16 stamina in world combat. Impact inflicts lingering lightning damage.", stats: { attack: 13, defense: 0, healHp: 0 } },
  hearthsong_lute: { id: "hearthsong_lute", name: "Hearthsong Lute", category: "instrument", rarity: "common", maxStack: 1, equipmentSlot: "offhand", description: "Play with left click in the world to restore 18 HP to you and mutual friends within 6 m. Shared instrument cooldown of 16 seconds.", stats: { attack: 0, defense: 0, healHp: 0 } },
  wayfarer_flute: { id: "wayfarer_flute", name: "Wayfarer Flute", category: "instrument", rarity: "rare", maxStack: 1, equipmentSlot: "offhand", description: "Play with left click in the world to restore 24 stamina to you and mutual friends within 6 m. Shared instrument cooldown of 12 seconds.", stats: { attack: 0, defense: 0, healHp: 0 } },
  ironbeat_drum: { id: "ironbeat_drum", name: "Ironbeat Drum", category: "instrument", rarity: "rare", maxStack: 1, equipmentSlot: "offhand", description: "Play with left click in the world to reduce direct damage by 25% for 6 seconds for you and mutual friends within 6 m. Shared instrument cooldown of 18 seconds.", stats: { attack: 0, defense: 0, healHp: 0 } },
  wheat: { id: "wheat", name: "Golden Acre Wheat", category: "resource", rarity: "common", maxStack: 30, equipmentSlot: null, description: "Fresh grain sold at the farmstand or Blackglass market.", stats: { attack: 0, defense: 0, healHp: 0 } },
  corn: { id: "corn", name: "Sweet Corn", category: "resource", rarity: "common", maxStack: 30, equipmentSlot: null, description: "A staple from the Golden Acre crop rows.", stats: { attack: 0, defense: 0, healHp: 0 } },
  cabbage: { id: "cabbage", name: "Greenvalley Cabbage", category: "resource", rarity: "common", maxStack: 30, equipmentSlot: null, description: "Fresh produce for villagers and market traders.", stats: { attack: 0, defense: 0, healHp: 0 } },
  pumpkin: { id: "pumpkin", name: "Autumn Pumpkin", category: "resource", rarity: "common", maxStack: 20, equipmentSlot: null, description: "A heavy crop worth more at the farmstand.", stats: { attack: 0, defense: 0, healHp: 0 } },
  raw_meat: { id: "raw_meat", name: "Fresh Game", category: "resource", rarity: "common", maxStack: 20, equipmentSlot: null, description: "Venison or rabbit straight from the hunters. Cooks turn it into stew.", stats: { attack: 0, defense: 0, healHp: 0 } },
  leather: { id: "leather", name: "Cured Leather", category: "resource", rarity: "common", maxStack: 30, equipmentSlot: null, description: "Hide from the hunting grounds, cured soft. Smiths and saddlers stitch it into tunics and satchels.", stats: { attack: 0, defense: 0, healHp: 0 } },
  blackglass_bread: { id: "blackglass_bread", name: "Blackglass Flatbread", category: "consumable", rarity: "common", maxStack: 12, equipmentSlot: null, description: "Eat to restore 12 health.", stats: { attack: 0, defense: 0, healHp: 12 } },
  blackglass_stew: { id: "blackglass_stew", name: "Blackglass Hearth Stew", category: "consumable", rarity: "common", maxStack: 8, equipmentSlot: null, description: "Eat to restore 24 health.", stats: { attack: 0, defense: 0, healHp: 24 } },
  fire_stone: { id: "fire_stone", name: "Emberheart Stone", category: "resource", rarity: "legendary", maxStack: 99, equipmentSlot: null, description: "An ancient fire stone found only in a first-claim legendary chest.", stats: { attack: 0, defense: 0, healHp: 0 } },
  lightning_stone: { id: "lightning_stone", name: "Stormglass Stone", category: "resource", rarity: "legendary", maxStack: 99, equipmentSlot: null, description: "A captured lightning crystal from a guarded legendary chest.", stats: { attack: 0, defense: 0, healHp: 0 } },
  venom_stone: { id: "venom_stone", name: "Nightshade Stone", category: "resource", rarity: "legendary", maxStack: 99, equipmentSlot: null, description: "Rare alchemical stone recovered from a legendary cache.", stats: { attack: 0, defense: 0, healHp: 0 } },
  fire_sword: { id: "fire_sword", name: "Emberbrand Sword", category: "weapon", rarity: "legendary", maxStack: 1, equipmentSlot: "weapon", element: "fire", description: "Burns its target for 1 second. Each level above 10 adds another second.", stats: { attack: 18, defense: 0, healHp: 0 } },
  lightning_sword: { id: "lightning_sword", name: "Stormcaller Sword", category: "weapon", rarity: "legendary", maxStack: 1, equipmentSlot: "weapon", element: "lightning", description: "Shocks its target. The lingering effect grows by 1 second per level above 10.", stats: { attack: 18, defense: 0, healHp: 0 } },
  fire_shield: { id: "fire_shield", name: "Emberguard Shield", category: "armor", rarity: "legendary", maxStack: 1, equipmentSlot: "offhand", element: "fire", description: "Blocking burns the attacker for 1 second; each level above 10 adds 1 second.", stats: { attack: 0, defense: 12, healHp: 0 } },
  lightning_shield: { id: "lightning_shield", name: "Stormwall Shield", category: "armor", rarity: "legendary", maxStack: 1, equipmentSlot: "offhand", element: "lightning", description: "A successful block shocks the attacker. Duration increases after level 10.", stats: { attack: 0, defense: 12, healHp: 0 } },
  strong_healing_potion: { id: "strong_healing_potion", name: "Greater Mending Draught", category: "consumable", rarity: "rare", maxStack: 5, equipmentSlot: "offhand", description: "Drink to restore 60 HP, or throw for 12 impact damage.", stats: { attack: 0, defense: 0, healHp: 60 } },
  poison_potion: { id: "poison_potion", name: "Nightshade Flask", category: "consumable", rarity: "epic", maxStack: 5, equipmentSlot: "offhand", element: "poison", description: "Thrown flask deals 14 damage and poisons for 5 seconds.", stats: { attack: 0, defense: 0, healHp: 0 } },
  fire_potion: { id: "fire_potion", name: "Wildfire Flask", category: "consumable", rarity: "epic", maxStack: 5, equipmentSlot: "offhand", element: "fire", description: "Thrown flask deals 14 damage and burns for 3 seconds.", stats: { attack: 0, defense: 0, healHp: 0 } },
  lightning_potion: { id: "lightning_potion", name: "Bottled Tempest", category: "consumable", rarity: "epic", maxStack: 5, equipmentSlot: "offhand", element: "lightning", description: "Thrown flask deals 16 damage and shocks for 2 seconds.", stats: { attack: 0, defense: 0, healHp: 0 } },
  wood: {
    id: "wood",
    name: "Heartwood Timber",
    category: "resource",
    rarity: "common",
    maxStack: 99,
    equipmentSlot: null,
    description:
      "Seasoned timber gathered from fallen trunks around Greenvalley.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  stone: {
    id: "stone",
    name: "Granite Stone",
    category: "resource",
    rarity: "common",
    maxStack: 99,
    equipmentSlot: null,
    description:
      "Dense river and quarry stone suited for basic forging and fortification.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  iron: {
    id: "iron",
    name: "Ember Iron Ore",
    category: "resource",
    rarity: "common",
    maxStack: 99,
    equipmentSlot: null,
    description:
      "Unrefined metallic ore rich with the warmth of the Ember Kingdom.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  rare_gem: {
    id: "rare_gem",
    name: "Aether Crystal",
    category: "resource",
    rarity: "rare",
    maxStack: 99,
    equipmentSlot: null,
    description:
      "Luminous rare gemstone found only in secluded caverns, groves, and cliffside shrines.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  wooden_sword: {
    id: "wooden_sword",
    name: "Wooden Sword",
    category: "weapon",
    rarity: "common",
    maxStack: 1,
    equipmentSlot: "weapon",
    description:
      "Carved oak training blade crafted from timber (+5 Attack).",
    stats: { attack: 5, defense: 0, healHp: 0 },
  },
  stone_sword: {
    id: "stone_sword",
    name: "Stone Broadsword",
    category: "weapon",
    rarity: "common",
    maxStack: 1,
    equipmentSlot: "weapon",
    description:
      "Chipped granite blade lashed to a timber hilt (+8 Attack).",
    stats: { attack: 8, defense: 0, healHp: 0 },
  },
  sword: {
    id: "sword",
    name: "Wayfarer Ironblade",
    category: "weapon",
    rarity: "common",
    maxStack: 1,
    equipmentSlot: "weapon",
    description:
      "Balanced steel longsword forged for frontier duels (+12 Attack).",
    stats: { attack: 12, defense: 0, healHp: 0 },
  },
  gem_sword: {
    id: "gem_sword",
    name: "Aether Crystal Blade",
    category: "weapon",
    rarity: "epic",
    maxStack: 1,
    equipmentSlot: "weapon",
    description:
      "Radiant gemstone-edged longsword forged with Aether Crystals (+18 Attack).",
    stats: { attack: 18, defense: 0, healHp: 0 },
  },
  wooden_shield: {
    id: "wooden_shield",
    name: "Oak Buckler",
    category: "armor",
    rarity: "common",
    maxStack: 1,
    equipmentSlot: "offhand",
    description:
      "Sturdy left-hand timber shield (+5 Defense).",
    stats: { attack: 0, defense: 5, healHp: 0 },
  },
  iron_shield: {
    id: "iron_shield",
    name: "Iron Kite Shield",
    category: "armor",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: "offhand",
    description:
      "Forged steel kite shield for the left hand (+10 Defense).",
    stats: { attack: 0, defense: 10, healHp: 0 },
  },
  leather_helmet: {
    id: "leather_helmet",
    name: "Traveler's Hood",
    category: "armor",
    rarity: "common",
    maxStack: 1,
    equipmentSlot: "helmet",
    description:
      "Supple stitched leather hood (+3 Defense).",
    stats: { attack: 0, defense: 3, healHp: 0 },
  },
  iron_helmet: {
    id: "iron_helmet",
    name: "Vanguard Iron Helm",
    category: "armor",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: "helmet",
    description:
      "Tempered steel helm with noseguard (+7 Defense).",
    stats: { attack: 0, defense: 7, healHp: 0 },
  },
  leather_tunic: {
    id: "leather_tunic",
    name: "Ranger Tunic",
    category: "armor",
    rarity: "common",
    maxStack: 1,
    equipmentSlot: "chest",
    description:
      "Layered brown leather tunic worn over travel clothes (+5 Defense).",
    stats: { attack: 0, defense: 5, healHp: 0 },
  },
  chest_armor: {
    id: "chest_armor",
    name: "Vanguard Cuirass",
    category: "armor",
    rarity: "common",
    maxStack: 1,
    equipmentSlot: "chest",
    description:
      "Reinforced iron-and-leather breastplate (+15 Defense).",
    stats: { attack: 0, defense: 15, healHp: 0 },
  },
  guard_uniform: {
    id: "guard_uniform",
    name: "Watch Guard Uniform",
    category: "armor",
    rarity: "epic",
    maxStack: 1,
    equipmentSlot: "chest",
    description:
      "Prison Watch disguise (+10 Defense). Guards won't attack while worn, but hitting anyone blows your cover and destroys the uniform.",
    stats: { attack: 0, defense: 10, healHp: 0 },
  },
  leather_pants: {
    id: "leather_pants",
    name: "Ranger Trousers",
    category: "armor",
    rarity: "common",
    maxStack: 1,
    equipmentSlot: "pants",
    description:
      "Reinforced leather legwear for rough terrain (+4 Defense).",
    stats: { attack: 0, defense: 4, healHp: 0 },
  },
  iron_pants: {
    id: "iron_pants",
    name: "Iron Greaves",
    category: "armor",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: "pants",
    description:
      "Plated steel leg armor (+8 Defense).",
    stats: { attack: 0, defense: 8, healHp: 0 },
  },
  leather_satchel: {
    id: "leather_satchel",
    name: "Leather Satchel",
    category: "bag",
    rarity: "common",
    maxStack: 1,
    equipmentSlot: "bag",
    description:
      "Expands your backpack capacity from 10 to 16 slots.",
    stats: { attack: 0, defense: 0, healHp: 0, bagSlots: 16 },
  },
  explorer_pack: {
    id: "explorer_pack",
    name: "Explorer Pack",
    category: "bag",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: "bag",
    description:
      "Expands your backpack capacity to 20 slots.",
    stats: { attack: 0, defense: 0, healHp: 0, bagSlots: 20 },
  },
  royal_pack: {
    id: "royal_pack",
    name: "Royal Pack",
    category: "bag",
    rarity: "epic",
    maxStack: 1,
    equipmentSlot: "bag",
    description:
      "Masterwork pack that unlocks the full 24 backpack slots.",
    stats: { attack: 0, defense: 0, healHp: 0, bagSlots: 24 },
  },
  infinite_bag: {
    id: "infinite_bag",
    name: "Aetherial Infinity Pack",
    category: "bag",
    rarity: "legendary",
    maxStack: 1,
    equipmentSlot: "bag",
    description:
      "Mythic dimensional pack that stores practically anything (999 slots). Forging it takes 10 of each elemental stone, 9 Aether Crystals, 8 iron and a Royal Pack.",
    stats: { attack: 0, defense: 0, healHp: 0, bagSlots: 999 },
  },
  treasure_key: {
    id: "treasure_key", name: "Treasure Chest Key", category: "resource", rarity: "rare", maxStack: 20, equipmentSlot: null,
    description: "Key stamped T. Opens one locked prison treasure chest and is consumed when its loot is claimed.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  key_cell: {
    id: "key_cell",
    name: "Cell Block Key",
    category: "resource",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: null,
    description:
      "Iron key stamped 'CELL A'. Opens the Cell Block Door to enter the Prison Courtyard.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  key_armory: {
    id: "key_armory",
    name: "Armory Key",
    category: "resource",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: null,
    description:
      "Brass key stamped 'ARMORY'. Opens the West Armory Door (Guard Uniform & weapons inside).",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  key_warden: {
    id: "key_warden",
    name: "Warden's Office Key",
    category: "resource",
    rarity: "epic",
    maxStack: 1,
    equipmentSlot: null,
    description:
      "Silver key stamped 'WARDEN'. Opens the East Warden Archive Door (Exit Gate Key inside).",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  key_corridor: {
    id: "key_corridor",
    name: "North Checkpoint Key",
    category: "resource",
    rarity: "epic",
    maxStack: 1,
    equipmentSlot: null,
    description:
      "Heavy iron key stamped 'STAGE'. Opens the North Checkpoint Gate into the Gauntlet Fighting Stage.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  key_chest_footlocker: {
    id: "key_chest_footlocker",
    name: "Footlocker Key",
    category: "resource",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: null,
    description: "Brass key that opens the Guard Uniform Footlocker in the West Armory.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  key_chest_armory: {
    id: "key_chest_armory",
    name: "Blade Chest Key",
    category: "resource",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: null,
    description: "Iron key that opens the Confiscated Blade Chest in the West Armory.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  key_chest_coffer: {
    id: "key_chest_coffer",
    name: "Crystal Coffer Key",
    category: "resource",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: null,
    description: "Silver key that opens the Seized Crystal Coffer in the East Warden Archive.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  key_chest_infirmary: {
    id: "key_chest_infirmary",
    name: "Infirmary Chest Key",
    category: "resource",
    rarity: "rare",
    maxStack: 1,
    equipmentSlot: null,
    description: "Copper key that opens the Infirmary Chest in the North Corridor.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  key_exit: {
    id: "key_exit",
    name: "Exit Gate Key",
    category: "resource",
    rarity: "legendary",
    maxStack: 1,
    equipmentSlot: null,
    description:
      "Heavy gold key stamped 'EXIT'. Opens the North Outer Exit Gate to escape Greykeep Penitentiary.",
    stats: { attack: 0, defense: 0, healHp: 0 },
  },
  healing_potion: {
    id: "healing_potion",
    name: "Draught of Mending",
    category: "consumable",
    rarity: "common",
    maxStack: 5,
    equipmentSlot: "offhand",
    description:
      "Herbal tonic that immediately restores 30 Health in the open world.",
    stats: { attack: 0, defense: 0, healHp: POTION_HEAL_HP },
  },
};

export type ResourceNodeKind = "wood" | "stone" | "iron" | "rare_gem" | "chest";
export interface ResourceNodeDef {
  legendary?: boolean;
  loot?: readonly { definitionId: ItemId; quantity: number }[];
  id: string;
  definitionId: ItemId;
  quantity: number;
  label: string;
  kind: ResourceNodeKind;
  x: number;
  y: number;
  z: number;
  infinite?: boolean;
  maxClaims?: number;
}
export interface WorldNodeState extends ResourceNodeDef {
  available: boolean;
  respawnAt: number | null;
  opened?: boolean;
  remainingClaims?: number;
  maxClaims?: number;
  cooldownUntil?: number | null;
  gatherCount?: number;
}

export const RESOURCE_NODES: readonly ResourceNodeDef[] = [
  { id: "node-slatefall-stone", definitionId: "stone", quantity: 4, label: "Slatefall Stone", kind: "stone", x: -110, y: 0.45, z: 273, infinite: true },
  { id: "node-deepstone-iron", definitionId: "iron", quantity: 3, label: "Deepstone Iron Vein", kind: "iron", x: 187, y: 0.5, z: -157, infinite: true },
  { id: "node-barkwell-wood", definitionId: "wood", quantity: 4, label: "Barkwell Timber", kind: "wood", x: -102, y: 0.45, z: 63, infinite: true },
  // Infinite tree-log nodes placed beside actual TREES
  {
    id: "node-wood-village",
    definitionId: "wood",
    quantity: 3,
    label: "Fallen Timber",
    kind: "wood",
    x: -22.2,
    y: 0.45,
    z: 6.0,
    infinite: true,
  },
  {
    id: "node-wood-lodge",
    definitionId: "wood",
    quantity: 4,
    label: "Felled Pine",
    kind: "wood",
    x: -11.2,
    y: 0.45,
    z: -17.0,
    infinite: true,
  },
  {
    id: "node-wood-east",
    definitionId: "wood",
    quantity: 3,
    label: "Grove Logs",
    kind: "wood",
    x: 16.8,
    y: 0.45,
    z: 8.0,
    infinite: true,
  },
  {
    id: "node-wood-south",
    definitionId: "wood",
    quantity: 3,
    label: "Southwood Timber",
    kind: "wood",
    x: 8.0,
    y: 0.45,
    z: 20.8,
    infinite: true,
  },
  // Infinite stone nodes placed beside actual ROCKS
  {
    id: "node-stone-village",
    definitionId: "stone",
    quantity: 3,
    label: "Granite Boulder",
    kind: "stone",
    x: -9.5,
    y: 0.45,
    z: 13.0,
    infinite: true,
  },
  {
    id: "node-stone-river",
    definitionId: "stone",
    quantity: 4,
    label: "Riverbank Stone",
    kind: "stone",
    x: 6.0,
    y: 0.45,
    z: -21.5,
    infinite: true,
  },
  {
    id: "node-stone-east",
    definitionId: "stone",
    quantity: 3,
    label: "Quarry Outcrop",
    kind: "stone",
    x: 14.8,
    y: 0.45,
    z: 14.0,
    infinite: true,
  },
  {
    id: "node-stone-north",
    definitionId: "stone",
    quantity: 4,
    label: "Ridge Stone",
    kind: "stone",
    x: 20.0,
    y: 0.45,
    z: -17.2,
    infinite: true,
  },
  // Rare ore & rare gem nodes in secluded / rare places (infinite with escalating cooldown)
  {
    id: "node-iron-forge",
    definitionId: "iron",
    quantity: 2,
    label: "Forge Iron Vein",
    kind: "iron",
    x: 8.2,
    y: 0.5,
    z: -8.0,
    infinite: true,
  },
  {
    id: "node-iron-overlook",
    definitionId: "iron",
    quantity: 3,
    label: "Crystal-Vein Ore",
    kind: "iron",
    x: 5.5,
    y: 0.5,
    z: -42.0,
    infinite: true,
  },
  {
    id: "node-iron-mine",
    definitionId: "iron",
    quantity: 5,
    label: "Dragonstone Ore Deposit",
    kind: "iron",
    x: 184,
    y: 0.5,
    z: -162,
    infinite: true,
  },
  {
    id: "node-gem-moonwood",
    definitionId: "rare_gem",
    quantity: 1,
    label: "Moonwood Aether Gem",
    kind: "rare_gem",
    x: -162,
    y: 0.5,
    z: -148,
    infinite: true,
  },
  {
    id: "node-gem-temple",
    definitionId: "rare_gem",
    quantity: 1,
    label: "Temple Aether Gem",
    kind: "rare_gem",
    x: 172,
    y: 0.5,
    z: 168,
    infinite: true,
  },
  {
    id: "node-gem-waterfall",
    definitionId: "rare_gem",
    quantity: 1,
    label: "Waterfall Crystal",
    kind: "rare_gem",
    x: -174,
    y: 0.5,
    z: 152,
    infinite: true,
  },
  {
    id: "node-gem-mine",
    definitionId: "rare_gem",
    quantity: 2,
    label: "Dragonstone Aether Vein",
    kind: "rare_gem",
    x: 190,
    y: 0.5,
    z: -158,
    infinite: true,
  },
  // Treasure boxes in rare/hidden places (only source of weapons, armor, potions)
  {
    id: "node-potion-hearth",
    definitionId: "healing_potion",
    quantity: 2,
    label: "Hidden Hearth Chest",
    kind: "chest",
    x: -9.1,
    y: 0.45,
    z: 3.0,
    maxClaims: 1,
  },
  {
    id: "node-sword-cache",
    definitionId: "sword",
    quantity: 1,
    label: "Hidden Blade Chest",
    kind: "chest",
    x: -26.5,
    y: 0.55,
    z: 14.5,
    maxClaims: 1,
  },
  {
    id: "node-armor-cache",
    definitionId: "chest_armor",
    quantity: 1,
    label: "Vanguard Relic Chest",
    kind: "chest",
    x: 24.5,
    y: 0.55,
    z: -24.5,
    maxClaims: 5,
  },
  {
    id: "node-potion-cache",
    definitionId: "healing_potion",
    quantity: 2,
    label: "Alchemist's Coffer",
    kind: "chest",
    x: -25.5,
    y: 0.55,
    z: -10.5,
    maxClaims: 5,
  },
  {
    id: "node-sword-forge",
    definitionId: "sword",
    quantity: 1,
    label: "Temple Vault Chest",
    kind: "chest",
    x: 168,
    y: 0.55,
    z: 162,
    maxClaims: 1,
  },
  {
    id: "node-armor-castle",
    definitionId: "chest_armor",
    quantity: 1,
    label: "Royal Guard Chest",
    kind: "chest",
    x: -5.5,
    y: 0.55,
    z: -48.5,
    maxClaims: 1,
  },
] as const;

export interface PlayerVitals {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  energy: number;
  maxEnergy: number;
}
export const INITIAL_VITALS: PlayerVitals = {
  hp: MAX_HP,
  maxHp: MAX_HP,
  stamina: MAX_STAMINA,
  maxStamina: MAX_STAMINA,
  energy: MAX_ENERGY,
  maxEnergy: MAX_ENERGY,
};

export interface InventorySlotItem {
  id: string;
  slot: number;
  definitionId: ItemId;
  quantity: number;
  upgradeLevel?: number;
}

export function upgradeStepForItem(def: ItemDefinition): number {
  if (def.maxStack !== 1 || (def.stats.attack <= 0 && def.stats.defense <= 0)) return 0;
  if (def.id === "gem_sword" || def.rarity === "epic" || def.rarity === "legendary") return 4;
  if (def.id === "sword" || def.rarity === "rare") return 2;
  return 1;
}

export function effectiveItemStats(
  def: ItemDefinition,
  upgradeLevel = 1,
): { attack: number; defense: number } {
  const step = upgradeStepForItem(def);
  const bonus = Math.max(0, upgradeLevel - 1) * step;
  return {
    attack: def.stats.attack > 0 ? def.stats.attack + bonus : 0,
    defense: def.stats.defense > 0 ? def.stats.defense + bonus : 0,
  };
}
export function equipmentVitalBonus(def: ItemDefinition, level = 1) {
  if (def.category !== "armor" || !def.equipmentSlot) return { health: 0, stamina: 0 };
  const rarity = { common: 1, rare: 1.5, epic: 2, legendary: 3 }[def.rarity];
  const slot = def.equipmentSlot === "chest" ? 1.5 : def.equipmentSlot === "pants" ? 1 : 0.75;
  const power = 1 + Math.max(0, Math.floor(level) - 1) * 0.1;
  return { health: Math.round(10 * rarity * slot * power), stamina: Math.round(6 * rarity * slot * power) };
}
export function loadoutVitalLimits(stats: LoadoutStats) {
  return { maxHp: MAX_HP + (stats.healthBonus ?? 0), maxStamina: MAX_STAMINA + (stats.staminaBonus ?? 0) };
}
export interface EquippedItems {
  weapon: string | null; // ItemStack.id (Right hand)
  offhand: string | null; // ItemStack.id (Left hand)
  helmet: string | null; // ItemStack.id
  chest: string | null; // ItemStack.id
  pants: string | null; // ItemStack.id
  bag: string | null; // ItemStack.id
  outfit: string | null; // ItemStack.id
}
export interface PublicEquippedItems {
  weapon: ItemId | null;
  offhand: ItemId | null;
  helmet: ItemId | null;
  chest: ItemId | null;
  pants: ItemId | null;
  back: ItemId | null; // shown on the back: the bag, else one unequipped weapon/shield
  outfit: ItemId | null; // clothes, worn over everything; null shows the starter clothes or the armor
}
export function sparringEquipment(equipment: PublicEquippedItems): PublicEquippedItems {
  return { ...equipment, weapon: null, offhand: null, back: equipment.back && ITEM_DEFINITIONS[equipment.back].category === "bag" ? equipment.back : null };
}

export const EMPTY_EQUIPPED_ITEMS: EquippedItems = {
  weapon: null,
  offhand: null,
  helmet: null,
  chest: null,
  pants: null,
  bag: null,
  outfit: null,
};
export const EMPTY_PUBLIC_EQUIPMENT: PublicEquippedItems = {
  weapon: null,
  offhand: null,
  helmet: null,
  chest: null,
  pants: null,
  back: null,
  outfit: null,
};
export interface LoadoutStats {
  healthBonus?: number;
  staminaBonus?: number;
  attack: number;
  defense: number;
}
export const SPARRING_STATS: LoadoutStats = { attack: 10, defense: 0 };
export const DEATH_DROP_EXPIRY_MS = 2 * 24 * 60 * 60 * 1000;

export interface GroundDropView {
  id: string;
  definitionId: ItemId;
  quantity: number;
  upgradeLevel: number;
  x: number;
  y: number;
  z: number;
  zone: CivicZone;
  expiresAt: number | null;
  droppedBy?: string;
}

export interface InventorySnapshot {
  shadow?: number;
  containerId: string;
  scope: InventoryScope;
  scopeId: string;
  revision: number;
  capacity: number;
  locked: boolean;
  items: InventorySlotItem[];
  equipment: EquippedItems;
  publicEquipment: PublicEquippedItems;
  stats: LoadoutStats;
}

export function deriveLoadoutStats(
  items: readonly InventorySlotItem[],
  equipment: EquippedItems,
): {
  publicEquipment: PublicEquippedItems;
  stats: LoadoutStats;
  capacity: number;
} {
  const resolvedIds = new Set<string>();
  const resolveSlot = (slot: EquipmentSlotName): { def: ItemDefinition; upgradeLevel: number } | null => {
    const stackId = equipment[slot];
    if (!stackId) return null;
    if (resolvedIds.has(stackId)) return null;
    const stack = items.find((item) => item.id === stackId);
    if (!stack) return null;
    const def = ITEM_DEFINITIONS[stack.definitionId];
    if (!def || !canEquipInSlot(def, slot)) return null;
    resolvedIds.add(stackId);
    return { def, upgradeLevel: stack.upgradeLevel ?? 1 };
  };
  const weaponEntry = resolveSlot("weapon");
  const offhandEntry = resolveSlot("offhand");
  const helmetEntry = resolveSlot("helmet");
  const chestEntry = resolveSlot("chest");
  const pantsEntry = resolveSlot("pants");
  const bagEntry = resolveSlot("bag");
  const outfitEntry = resolveSlot("outfit");
  const equippedEntries = [weaponEntry, offhandEntry, helmetEntry, chestEntry, pantsEntry];
  let attack = 10;
  let defense = 0;
  let healthBonus = 0, staminaBonus = 0;
  for (const entry of equippedEntries) {
    if (!entry) continue;
    const effective = effectiveItemStats(entry.def, entry.upgradeLevel);
    attack += effective.attack;
    defense += effective.defense;
    const vital = equipmentVitalBonus(entry.def, entry.upgradeLevel);
    healthBonus += vital.health; staminaBonus += vital.stamina;
  }
  const capacity = Math.min(
    INVENTORY_SLOTS,
    Math.max(BASE_INVENTORY_SLOTS, bagEntry?.def.stats.bagSlots ?? BASE_INVENTORY_SLOTS),
  );
  return {
    publicEquipment: {
      weapon: weaponEntry?.def.id ?? null,
      offhand: offhandEntry?.def.id ?? null,
      helmet: helmetEntry?.def.id ?? null,
      chest: chestEntry?.def.id ?? null,
      pants: pantsEntry?.def.id ?? null,
      back: bagEntry?.def.id ?? items.find((item) => {
        const def = ITEM_DEFINITIONS[item.definitionId];
        return def && !resolvedIds.has(item.id) && (def.category === "weapon" || (def.category === "armor" && def.equipmentSlot === "offhand"));
      })?.definitionId ?? null,
      outfit: outfitEntry?.def.id ?? null,
    },
    stats: { attack, defense, ...(healthBonus ? { healthBonus, staminaBonus } : {}) },
    capacity,
  };
}

export function applyPenaltyToStats(
  stats: LoadoutStats,
  penaltyUntil: number | null | undefined,
  now = Date.now(),
): LoadoutStats {
  if (!penaltyUntil || penaltyUntil <= now) return stats;
  return {
    ...stats,
    attack: Math.max(5, Math.round(stats.attack * 0.75)),
    defense: Math.round(stats.defense * 0.75),
  };
}

export interface CraftingRecipe {
  id: string;
  name: string;
  outputId: ItemId;
  outputQuantity: number;
  pattern: readonly string[];
  legend: Readonly<Record<string, ItemId>>;
}

export const CRAFTING_RECIPES: readonly CraftingRecipe[] = [
  { id: "craft-quickstep-knife", name: "Quickstep Knife", outputId: "quickstep_knife", outputQuantity: 1, pattern: ["I", "I", "W"], legend: { I: "iron", W: "wood" } },
  { id: "craft-reedsteel-glaive", name: "Reedsteel Glaive", outputId: "reedsteel_glaive", outputQuantity: 1, pattern: ["II", "I ", "W ", "W "], legend: { I: "iron", W: "wood" } },
  { id: "craft-hearthbreaker-maul", name: "Hearthbreaker Maul", outputId: "hearthbreaker_maul", outputQuantity: 1, pattern: ["SSS", " I ", " I ", " W "], legend: { I: "iron", W: "wood", S: "stone" } },
  { id: "craft-galeweave-bow", name: "Galeweave Bow", outputId: "galeweave_bow", outputQuantity: 1, pattern: [" WG", "W H", "W H", " W "], legend: { W: "wood", H: "wheat", G: "rare_gem" } },
  { id: "craft-stormglass-scepter", name: "Stormglass Scepter", outputId: "stormglass_scepter", outputQuantity: 1, pattern: [" L ", "WGW", " W "], legend: { L: "lightning_stone", W: "wood", G: "rare_gem" } },
  { id: "craft-hearthsong-lute", name: "Hearthsong Lute", outputId: "hearthsong_lute", outputQuantity: 1, pattern: [" W ", " H ", "WHW", " W "], legend: { W: "wood", H: "wheat" } },
  { id: "craft-wayfarer-flute", name: "Wayfarer Flute", outputId: "wayfarer_flute", outputQuantity: 1, pattern: ["W", "H", "G", "W"], legend: { W: "wood", H: "wheat", G: "rare_gem" } },
  { id: "craft-ironbeat-drum", name: "Ironbeat Drum", outputId: "ironbeat_drum", outputQuantity: 1, pattern: ["WIW", " S ", "IW "], legend: { W: "wood", I: "iron", S: "stone" } },
  { id: "craft-fire-sword", name: "Emberbrand Sword", outputId: "fire_sword", outputQuantity: 1, pattern: ["F", "I", "W"], legend: { F: "fire_stone", I: "iron", W: "wood" } },
  { id: "craft-lightning-sword", name: "Stormcaller Sword", outputId: "lightning_sword", outputQuantity: 1, pattern: ["L", "I", "W"], legend: { L: "lightning_stone", I: "iron", W: "wood" } },
  { id: "craft-fire-shield", name: "Emberguard Shield", outputId: "fire_shield", outputQuantity: 1, pattern: ["IFI", "III"], legend: { F: "fire_stone", I: "iron" } },
  { id: "craft-lightning-shield", name: "Stormwall Shield", outputId: "lightning_shield", outputQuantity: 1, pattern: ["ILI", "III"], legend: { L: "lightning_stone", I: "iron" } },
  { id: "craft-strong-potion", name: "Greater Mending Draught", outputId: "strong_healing_potion", outputQuantity: 1, pattern: ["G", "G", "S"], legend: { G: "rare_gem", S: "stone" } },
  { id: "craft-poison-potion", name: "Nightshade Flask", outputId: "poison_potion", outputQuantity: 2, pattern: ["V", "S"], legend: { V: "venom_stone", S: "stone" } },
  { id: "craft-fire-potion", name: "Wildfire Flask", outputId: "fire_potion", outputQuantity: 2, pattern: ["F", "S"], legend: { F: "fire_stone", S: "stone" } },
  { id: "craft-lightning-potion", name: "Bottled Tempest", outputId: "lightning_potion", outputQuantity: 2, pattern: ["L", "S"], legend: { L: "lightning_stone", S: "stone" } },
  {
    id: "craft-wooden-sword",
    name: "Wooden Sword",
    outputId: "wooden_sword",
    outputQuantity: 1,
    pattern: [" W ", " W ", "WWW", " W "],
    legend: { W: "wood" },
  },
  {
    id: "craft-stone-sword",
    name: "Stone Broadsword",
    outputId: "stone_sword",
    outputQuantity: 1,
    pattern: [" S ", " S ", " S ", "WSW", " W "],
    legend: { W: "wood", S: "stone" },
  },
  {
    id: "craft-iron-sword",
    name: "Wayfarer Ironblade",
    outputId: "sword",
    outputQuantity: 1,
    pattern: [" I ", " I ", " I ", "WIW", " W "],
    legend: { W: "wood", I: "iron" },
  },
  {
    id: "craft-gem-sword",
    name: "Aether Crystal Blade",
    outputId: "gem_sword",
    outputQuantity: 1,
    pattern: [" G ", " I ", " I ", "GIG", " W "],
    legend: { W: "wood", I: "iron", G: "rare_gem" },
  },
  {
    id: "craft-wooden-shield",
    name: "Oak Buckler",
    outputId: "wooden_shield",
    outputQuantity: 1,
    pattern: ["WWW", "WWW", " W "],
    legend: { W: "wood" },
  },
  {
    id: "craft-iron-shield",
    name: "Iron Kite Shield",
    outputId: "iron_shield",
    outputQuantity: 1,
    pattern: ["III", "IWI", " I "],
    legend: { W: "wood", I: "iron" },
  },
  {
    id: "craft-leather-helmet",
    name: "Traveler's Hood",
    outputId: "leather_helmet",
    outputQuantity: 1,
    pattern: ["WWW", "W W"],
    legend: { W: "wood" },
  },
  {
    id: "craft-iron-helmet",
    name: "Vanguard Iron Helm",
    outputId: "iron_helmet",
    outputQuantity: 1,
    pattern: ["III", "I I"],
    legend: { I: "iron" },
  },
  {
    id: "craft-leather-tunic",
    name: "Ranger Tunic",
    outputId: "leather_tunic",
    outputQuantity: 1,
    pattern: ["W W", "WWW", "WWW"],
    legend: { W: "wood" },
  },
  { id: "craft-hide-tunic", name: "Ranger Tunic (leather)", outputId: "leather_tunic", outputQuantity: 1, pattern: ["L L", "LLL"], legend: { L: "leather" } },
  {
    id: "craft-chest-armor",
    name: "Vanguard Cuirass",
    outputId: "chest_armor",
    outputQuantity: 1,
    pattern: ["I I", "III", "III"],
    legend: { I: "iron" },
  },
  {
    id: "craft-leather-pants",
    name: "Ranger Trousers",
    outputId: "leather_pants",
    outputQuantity: 1,
    pattern: ["WWW", "W W", "W W"],
    legend: { W: "wood" },
  },
  {
    id: "craft-iron-pants",
    name: "Iron Greaves",
    outputId: "iron_pants",
    outputQuantity: 1,
    pattern: ["III", "I I", "I I"],
    legend: { I: "iron" },
  },
  {
    id: "craft-leather-satchel",
    name: "Leather Satchel (16 Slots)",
    outputId: "leather_satchel",
    outputQuantity: 1,
    pattern: ["W W", "WSW", "WWW"],
    legend: { W: "wood", S: "stone" },
  },
  {
    id: "craft-explorer-pack",
    name: "Explorer Pack (20 Slots)",
    outputId: "explorer_pack",
    outputQuantity: 1,
    pattern: ["S S", "WIW", "SSS"],
    legend: { W: "wood", S: "stone", I: "iron" },
  },
  {
    id: "craft-royal-pack",
    name: "Royal Pack (24 Slots)",
    outputId: "royal_pack",
    outputQuantity: 1,
    pattern: ["I I", "WGW", "III"],
    legend: { W: "wood", I: "iron", G: "rare_gem" },
  },
  {
    id: "craft-infinite-bag",
    name: "Aetherial Infinity Pack (999 Slots)",
    outputId: "infinite_bag",
    outputQuantity: 1,
    // deliberately brutal: 30 legendary stones (most of a world's supply) + 8 crystals
    pattern: [
      "FFFFFFFF",
      "FFLLLLLL",
      "LLLLVVVV",
      "VVVVVVGG",
      "GGIRIGGG",
      "GIIIIIIG",
    ],
    legend: {
      F: "fire_stone",
      L: "lightning_stone",
      V: "venom_stone",
      G: "rare_gem",
      R: "royal_pack",
      I: "iron",
    },
  },
  {
    id: "craft-healing-potion",
    name: "Draught of Mending",
    outputId: "healing_potion",
    outputQuantity: 1,
    pattern: [" G ", "WSW"],
    legend: { W: "wood", S: "stone", G: "rare_gem" },
  },
] as const;

export function getRecipeIngredients(
  recipe: CraftingRecipe,
): Partial<Record<ItemId, number>> {
  const counts: Partial<Record<ItemId, number>> = {};
  for (const row of recipe.pattern) {
    for (const ch of row) {
      if (ch === " ") continue;
      const itemId = recipe.legend[ch];
      if (!itemId) continue;
      counts[itemId] = (counts[itemId] ?? 0) + 1;
    }
  }
  return counts;
}

export function buildPatternGrid(recipe: CraftingRecipe): (ItemId | null)[] {
  const grid: (ItemId | null)[] = Array.from(
    { length: CRAFTING_CELL_COUNT },
    () => null,
  );
  const rows = recipe.pattern.length;
  const cols = recipe.pattern[0]?.length ?? 0;
  const startRow = Math.max(0, Math.floor((CRAFTING_GRID_SIZE - rows) / 2));
  const startCol = Math.max(0, Math.floor((CRAFTING_GRID_SIZE - cols) / 2));
  for (let r = 0; r < rows; r++) {
    const line = recipe.pattern[r]!;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c]!;
      if (ch === " ") continue;
      const itemId = recipe.legend[ch] ?? null;
      grid[(startRow + r) * CRAFTING_GRID_SIZE + (startCol + c)] = itemId;
    }
  }
  return grid;
}

export function matchCraftingGrid(
  cells: readonly (ItemId | null)[],
): CraftingRecipe | null {
  if (cells.length !== CRAFTING_CELL_COUNT) return null;
  let minR = CRAFTING_GRID_SIZE;
  let maxR = -1;
  let minC = CRAFTING_GRID_SIZE;
  let maxC = -1;
  for (let r = 0; r < CRAFTING_GRID_SIZE; r++) {
    for (let c = 0; c < CRAFTING_GRID_SIZE; c++) {
      if (cells[r * CRAFTING_GRID_SIZE + c] !== null) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }
  if (maxR < minR || maxC < minC) return null;
  const height = maxR - minR + 1;
  const width = maxC - minC + 1;

  for (const recipe of CRAFTING_RECIPES) {
    const pHeight = recipe.pattern.length;
    const pWidth = recipe.pattern[0]?.length ?? 0;
    if (height !== pHeight || width !== pWidth) continue;
    let matched = true;
    for (let r = 0; r < pHeight && matched; r++) {
      const row = recipe.pattern[r]!;
      for (let c = 0; c < pWidth; c++) {
        const ch = row[c] ?? " ";
        const expected = ch === " " ? null : (recipe.legend[ch] ?? null);
        const actual = cells[(minR + r) * CRAFTING_GRID_SIZE + (minC + c)] ?? null;
        if (actual !== expected) {
          matched = false;
          break;
        }
      }
    }
    if (matched) return recipe;
  }
  return null;
}

export const JAIL_RESOURCE_NODES: readonly ResourceNodeDef[] = [
  {
    id: "jail-node-wood-cell",
    definitionId: "wood",
    quantity: 3,
    label: "Cell Scrap Timber",
    kind: "wood",
    x: -12,
    y: 0.45,
    z: 70,
    infinite: true,
  },
  {
    id: "jail-node-stone-cell",
    definitionId: "stone",
    quantity: 3,
    label: "Loose Cell Stone",
    kind: "stone",
    x: 12,
    y: 0.45,
    z: 68,
    infinite: true,
  },
  {
    id: "jail-node-wood-courtyard",
    definitionId: "wood",
    quantity: 4,
    label: "Courtyard Timber Pile",
    kind: "wood",
    x: -28,
    y: 0.45,
    z: 28,
    infinite: true,
  },
  {
    id: "jail-node-stone-courtyard",
    definitionId: "stone",
    quantity: 4,
    label: "Quarry Stone Heap",
    kind: "stone",
    x: 28,
    y: 0.45,
    z: 28,
    infinite: true,
  },
  {
    id: "jail-node-iron-west",
    definitionId: "iron",
    quantity: 3,
    label: "Armory Scrap Iron",
    kind: "iron",
    x: -66,
    y: 0.45,
    z: 4,
    infinite: true,
  },
  {
    id: "jail-node-iron-east",
    definitionId: "iron",
    quantity: 3,
    label: "Archive Iron Ore",
    kind: "iron",
    x: 66,
    y: 0.45,
    z: 4,
    infinite: true,
  },
  {
    id: "jail-node-gem-east",
    definitionId: "rare_gem",
    quantity: 1,
    label: "Hidden Vault Crystal",
    kind: "rare_gem",
    x: 68,
    y: 0.45,
    z: -10,
    infinite: true,
  },
];

export function canGatherNode(
  node: Pick<ResourceNodeDef, "x" | "y" | "z">,
  x: number,
  y: number,
  z: number,
  maxRange = GATHER_RANGE,
  checkVillageWalls = true,
): boolean {
  if (Math.abs(y - (node.y + 0.65)) > 1.8) return false;
  const dist = Math.hypot(node.x - x, node.z - z);
  if (dist > maxRange) return false;
  return checkVillageWalls
    ? hasWallLineOfSight([x, y, z], [node.x, node.y + 0.35, node.z])
    : true;
}

export function nearestResourceNode<T extends Pick<WorldNodeState, "id" | "x" | "y" | "z" | "available">>(
  nodes: readonly T[],
  x: number,
  y: number,
  z: number,
  maxRange = GATHER_RANGE,
  checkVillageWalls = true,
): T | null {
  let best: T | null = null;
  let bestDist = maxRange;
  for (const node of nodes) {
    if (!node.available) continue;
    if (!canGatherNode(node, x, y, z, maxRange, checkVillageWalls)) continue;
    const dist = Math.hypot(node.x - x, node.z - z);
    if (dist <= bestDist) {
      bestDist = dist;
      best = node;
    }
  }
  return best;
}
