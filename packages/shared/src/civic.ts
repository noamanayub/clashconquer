import { z } from "zod";
import type { ItemId } from "./inventory.ts";

export const CIVIC_HOLD_MS = 1800;
export const ATTACK_CANCEL_WINDOW_MS = 10_000;
export const CIVIC_RANGE = 3;
export const CIVIC_STRIKE_COOLDOWN_MS = 650;
export const npcFightsBack = (job: NpcJob) => job === "warrior" || job === "magician" || job === "criminal" || job === "jail_guard";
export const NPC_RESPAWN_MS = 60_000;
export const WANTED_CONCEAL_MS = 24 * 60 * 60 * 1000;
export const JOB_COOLDOWN_MS = 5 * 60_000;
export type CivicZone = "village" | "jail";
export type NpcJob = "farmer" | "smith" | "teacher" | "warrior" | "magician" | "merchant" | "miner" | "healer" | "criminal" | "jail_guard";
export interface NpcDefinition {
  id: string; name: string; job: NpcJob; title: string; zone: CivicZone;
  x: number; z: number; color: string; hp: number;
  request: { item: ItemId; quantity: number; reason: string; reward: ItemId; rewardQuantity: number };
}
const jobs: Record<NpcJob, Omit<NpcDefinition, "id" | "name" | "x" | "z" | "zone" | "job">> = {
  farmer: { title: "Farmer · tends fences and crops", color: "#7b8d43", hp: 80, request: { item: "wood", quantity: 10, reason: "Repair the orchard fences", reward: "healing_potion", rewardQuantity: 1 } },
  smith: { title: "Blacksmith · forges village equipment", color: "#885742", hp: 120, request: { item: "iron", quantity: 10, reason: "Restock the forge with iron ore", reward: "sword", rewardQuantity: 1 } },
  teacher: { title: "Teacher · teaches rune carving", color: "#695b98", hp: 80, request: { item: "stone", quantity: 10, reason: "Carve practice tablets for students", reward: "healing_potion", rewardQuantity: 2 } },
  warrior: { title: "Warrior guard · patrols and protects", color: "#536c8a", hp: 180, request: { item: "iron", quantity: 10, reason: "Repair the watch armour", reward: "iron_shield", rewardQuantity: 1 } },
  magician: { title: "Mage guard · watches the arcane wards", color: "#6559a0", hp: 140, request: { item: "rare_gem", quantity: 2, reason: "Restore the watch's crystal wards", reward: "healing_potion", rewardQuantity: 3 } },
  merchant: { title: "Merchant · equips travelling adventurers", color: "#ae8a42", hp: 90, request: { item: "wood", quantity: 10, reason: "Build shipping crates for the caravan", reward: "leather_satchel", rewardQuantity: 1 } },
  miner: { title: "Miner · reinforces the mine shafts", color: "#6d746d", hp: 110, request: { item: "wood", quantity: 10, reason: "Replace timber supports in the mine", reward: "iron", rewardQuantity: 5 } },
  healer: { title: "Healer · prepares crystal remedies", color: "#74958c", hp: 80, request: { item: "rare_gem", quantity: 1, reason: "Grind a crystal for restorative medicine", reward: "healing_potion", rewardQuantity: 3 } },
  criminal: { title: "Prisoner · trades contraband for keys & gear", color: "#96714b", hp: 100, request: { item: "stone", quantity: 2, reason: "Trade contraband for prison supplies", reward: "key_cell", rewardQuantity: 1 } },
  jail_guard: { title: "Prison Watch · attacks escaped prisoners", color: "#9c2b2b", hp: 160, request: { item: "iron", quantity: 10, reason: "Prison guard duty", reward: "healing_potion", rewardQuantity: 1 } },
};
const npc = (id: string, name: string, job: NpcJob, x: number, z: number, zone: CivicZone = "village"): NpcDefinition => ({ id, name, job, x, z, zone, ...jobs[job] });
/** Treasure & reliquary guardians: undead skeleton monsters that attack intruders, never trade or befriend. */
export const isCastleGuardian = (id: string) => id.startsWith("castle-watch-") || id.includes("reliquary");
const guardian = (id: string, name: string, x: number, z: number): NpcDefinition => ({ ...npc(id, name, "warrior", x, z), title: "Skeleton warrior · guards the castle vault", color: "#d8d0b8", hp: 200 });
export const NPC_ROSTER: NpcDefinition[] = [
  npc("farmer-ada", "Ada Wheatley", "farmer", 5, 17),
  npc("smith-borin", "Borin Ironhand", "smith", -6, 20),
  npc("teacher-elara", "Elara Quill", "teacher", 5, 25),
  npc("watch-rowan", "Captain Rowan", "warrior", -3, 12),
  npc("watch-lyra", "Warden Lyra", "magician", 4, 8),
  npc("market-mira", "Mira Goldleaf", "merchant", -110, 38),
  npc("craft-doran", "Doran Emberforge", "smith", -182, 71),
  npc("academy-iris", "Professor Iris", "teacher", 114, -100),
  npc("academy-sol", "Sentinel Sol", "magician", 110, -94),
  npc("farm-tomas", "Tomas Reed", "farmer", 110, 71),
  npc("farm-petra", "Petra Oakshield", "warrior", 114, 65),
  npc("mine-flint", "Flint Deepstone", "miner", 182, -164),
  npc("shrine-sage", "Sage Willow", "healer", 182, -84),
  npc("royal-alden", "Sir Alden", "warrior", 2, -148),
  guardian("castle-watch-west", "Skeleton Warrior Ashford", -17, -57),
  guardian("castle-watch-east", "Skeleton Warrior Vale", 17, -57),
  guardian("castle-watch-vault", "Skeleton Keeper of the Reliquary", -17, -67),
  guardian("castle-watch-rear", "Skeleton Warrior Selene", 17, -67),
  guardian("castle-watch-throne", "Skeleton Throne Guardian Orin", 0, -68),
  npc("guild-voss", "Marshal Voss", "warrior", -110, -100),
  npc("homes-rose", "Rose Meadow", "farmer", -110, 151),
  npc("harbor-finn", "Finn Tidewell", "merchant", 182, -4),
  npc("caravan-nell", "Nell Wayfarer", "merchant", -182, 155),
  // Prison Inmates across every room & cell block (yellow-labeled until attacked)
  npc("prison-tess", "Tess Redhand", "criminal", 8, 68.8, "jail"),
  npc("prison-bram", "Bram Quiet", "criminal", -8, 76, "jail"),
  npc("prison-jace", "Jace Ironlink", "criminal", -54, 66, "jail"),
  npc("prison-nora", "Nora Shackle", "criminal", -46, 76, "jail"),
  npc("prison-dax", "Dax Hollow", "criminal", -62, 74, "jail"),
  npc("prison-mira", "Mira Fen", "criminal", 54, 66, "jail"),
  npc("prison-kip", "Kip Tunneler", "criminal", 46, 76, "jail"),
  npc("prison-oren", "Oren Cold", "criminal", 62, 74, "jail"),
  npc("prison-ash", "Ash the Fox", "criminal", -18, 32, "jail"),
  npc("prison-rook", "Rook Stonefist", "criminal", 22, 24, "jail"),
  npc("prison-grit", "Grit Hammer", "criminal", 0, 14, "jail"),
  npc("prison-pip", "Pip Lockpick", "criminal", -24, 4, "jail"),
  npc("prison-vorn", "Vorn Forge", "criminal", -60, 10, "jail"),
  npc("prison-maeve", "Maeve Nightshade", "criminal", 24, -2, "jail"),
  npc("prison-sable", "Sable Ink", "criminal", 60, 10, "jail"),
  npc("prison-tarn", "Tarn Watch", "criminal", 0, -24, "jail"),
  // Prison Watch Guards (2+ guards in Courtyard, West Armory, North Corridor; 0 guards in Cell Block A & East Warden Archive)
  npc("jail-guard-courtyard-1", "Guard Vance", "jail_guard", -10, 36, "jail"),
  npc("jail-guard-courtyard-2", "Guard Marcus", "jail_guard", 10, 36, "jail"),
  npc("jail-guard-west-1", "Guard Thorne", "jail_guard", -62, 22, "jail"),
  npc("jail-guard-west-2", "Guard Rhea", "jail_guard", -62, -6, "jail"),
  { ...npc("jail-guard-reliquary", "Skeleton Reliquary Guardian", "jail_guard", -58, -2, "jail"), title: "Skeleton monster · guards the prison reliquary", color: "#d8d0b8", hp: 200 },
  npc("jail-guard-north-1", "Warden Garrick", "jail_guard", -8, -32, "jail"),
  npc("jail-guard-north-2", "Guard Kael", "jail_guard", 8, -32, "jail"),
  // 2 Elite Exit Gate Guards (dynamically higher level, HP & strength than the player)
  npc("jail-guard-exit-1", "Captain Ironclad", "jail_guard", -6, -48, "jail"),
  npc("jail-guard-exit-2", "Sentinel Magnus", "jail_guard", 6, -48, "jail"),
  // Prison Chamber Ring Fighters (spawn/rush when a prisoner is thrown into the chamber)
  npc("chamber-brawler-1", "Krag the Crusher", "criminal", -6, -144, "jail"),
  npc("chamber-brawler-2", "Vex Ironjaw", "criminal", 0, -142, "jail"),
  npc("chamber-brawler-3", "Sable the Viper", "criminal", 6, -144, "jail"),
];

export const NPC_TRADE_COOLDOWN_MS = 24 * 60 * 60_000;
export const JAIL_KEY_STYLES = {
  key_cell: { mark: "C", color: "#b9c6d0", opens: "Cell Block A", doorId: "door-cell" },
  key_armory: { mark: "A", color: "#e49b5d", opens: "West Armory", doorId: "door-armory" },
  key_warden: { mark: "W", color: "#bba3ee", opens: "East Warden Archive", doorId: "door-warden" },
  key_corridor: { mark: "S", color: "#90e0ef", opens: "North Checkpoint Gate", doorId: "door-corridor" },
  key_exit: { mark: "E", color: "#f7d16a", opens: "North Exit Gate", doorId: "door-exit" },
  key_chest_footlocker: { mark: "F", color: "#f4a261", opens: "Guard Uniform Footlocker", doorId: "" },
  key_chest_armory: { mark: "B", color: "#e76f51", opens: "Confiscated Blade Chest", doorId: "" },
  key_chest_coffer: { mark: "K", color: "#a8dadc", opens: "Seized Crystal Coffer", doorId: "" },
  key_chest_infirmary: { mark: "I", color: "#90be6d", opens: "Infirmary Chest", doorId: "" },
  treasure_key: { mark: "T", color: "#78d5c4", opens: "Locked treasure chests", doorId: "" },
} as const;
/** Keys that only work inside the prison; they are confiscated on escape. */
export const PRISON_KEY_IDS = (Object.keys(JAIL_KEY_STYLES) as (keyof typeof JAIL_KEY_STYLES)[]).filter((id) => id !== "treasure_key");
export interface PrisonTradeOffer { item: ItemId; quantity: number; reward: ItemId; rewardQuantity: number; reason: string }
const PRISON_NPC_TRADES: Record<string, { item: ItemId; quantity: number; reward: ItemId; rewardQuantity: number; reason: string }> = {
  "prison-tess": { item: "wood", quantity: 2, reward: "key_cell", rewardQuantity: 1, reason: "Trade Heartwood Timber for the Cell Block A Key." },
  "prison-bram": { item: "wood", quantity: 2, reward: "wooden_sword", rewardQuantity: 1, reason: "Trade Heartwood Timber for a Wooden Sword." },
  "prison-jace": { item: "stone", quantity: 2, reward: "key_armory", rewardQuantity: 1, reason: "Trade Granite Stone for the West Armory Key." },
  "prison-nora": { item: "wood", quantity: 2, reward: "healing_potion", rewardQuantity: 2, reason: "Trade Heartwood Timber for 2× Healing Potions." },
  "prison-dax": { item: "stone", quantity: 2, reward: "stone_sword", rewardQuantity: 1, reason: "Trade Granite Stone for a Stone Sword." },
  "prison-mira": { item: "iron", quantity: 2, reward: "key_warden", rewardQuantity: 1, reason: "Trade Ember Iron Ore for the Warden's Office Key." },
  "prison-kip": { item: "stone", quantity: 2, reward: "key_chest_armory", rewardQuantity: 1, reason: "Trade Granite Stone for the Blade Chest Key." },
  "prison-oren": { item: "iron", quantity: 2, reward: "leather_tunic", rewardQuantity: 1, reason: "Trade Ember Iron Ore for a Ranger Tunic." },
  "prison-ash": { item: "wood", quantity: 2, reward: "key_chest_footlocker", rewardQuantity: 1, reason: "Trade Heartwood Timber for the Footlocker Key." },
  "prison-rook": { item: "iron", quantity: 2, reward: "key_corridor", rewardQuantity: 1, reason: "Trade Ember Iron Ore for the North Checkpoint Key." },
  "prison-grit": { item: "stone", quantity: 2, reward: "wooden_shield", rewardQuantity: 1, reason: "Trade Granite Stone for a Wooden Shield." },
  "prison-pip": { item: "iron", quantity: 2, reward: "guard_uniform", rewardQuantity: 1, reason: "Trade Ember Iron Ore for a Watch Guard Uniform." },
  "prison-vorn": { item: "iron", quantity: 3, reward: "sword", rewardQuantity: 1, reason: "Trade Ember Iron Ore for an Embersteel Blade." },
  "prison-maeve": { item: "rare_gem", quantity: 1, reward: "key_exit", rewardQuantity: 1, reason: "Trade an Aether Crystal for the Prison Exit Gate Key." },
  "prison-sable": { item: "iron", quantity: 2, reward: "key_chest_coffer", rewardQuantity: 1, reason: "Trade Ember Iron Ore for the Crystal Coffer Key." },
  "prison-tarn": { item: "stone", quantity: 2, reward: "key_chest_infirmary", rewardQuantity: 1, reason: "Trade Granite Stone for the Infirmary Chest Key." },
};
export function prisonTradeOfferForNpc(npcId: string, feared = false): PrisonTradeOffer {
  const base = PRISON_NPC_TRADES[npcId] ?? {
    item: "wood" as ItemId,
    quantity: 2,
    reward: "healing_potion" as ItemId,
    rewardQuantity: 1,
    reason: "Trade supplies for a Healing Potion.",
  };
  return {
    ...base,
    quantity: feared ? 0 : base.quantity,
    reason: feared ? "Prisoners fear you! Claim this item for FREE." : base.reason,
  };
}
export function prisonTradeOffers(
  items: readonly { definitionId: ItemId; quantity: number }[], feared = false, unlockedDoors: readonly string[] = [],
): PrisonTradeOffer[] {
  const count = (id: ItemId) => items.reduce((sum, stack) => sum + (stack.definitionId === id ? stack.quantity : 0), 0);
  const offers: PrisonTradeOffer[] = [];
  for (const [reward, item, quantity] of [["key_exit", "rare_gem", 1], ["key_warden", "iron", 2], ["key_armory", "stone", 2], ["key_cell", "wood", 2]] as const) {
    if (count(reward) || unlockedDoors.includes(JAIL_KEY_STYLES[reward].doorId)) continue;
    offers.push({ item, quantity: feared ? 0 : quantity, reward, rewardQuantity: 1, reason: `Obtain the ${JAIL_KEY_STYLES[reward].mark} key for ${JAIL_KEY_STYLES[reward].opens}.` });
  }
  offers.push({ item: "wood", quantity: feared ? 0 : 2, reward: "treasure_key", rewardQuantity: 1, reason: "Obtain a T key to open one locked treasure chest." });
  offers.push({ item: "stone", quantity: feared ? 0 : 2, reward: "healing_potion", rewardQuantity: 2, reason: "Trade for two healing potions instead of another door key." });
  return offers;
}
export function resolvePrisonTradeForInventory(items: readonly { definitionId: ItemId; quantity: number }[], feared = false, unlockedDoors: readonly string[] = []): PrisonTradeOffer {
  const offers = prisonTradeOffers(items, feared, unlockedDoors);
  return offers.find((offer) => offer.quantity === 0 || items.reduce((sum, stack) => sum + (stack.definitionId === offer.item ? stack.quantity : 0), 0) >= offer.quantity) ?? offers[0];
}
export function wantedStarsForKills(kills: number): number {
  if (kills >= 50) return 5;
  if (kills >= 20) return 4;
  if (kills >= 10) return 3;
  if (kills >= 5) return 2;
  if (kills >= 1) return 1;
  return 0;
}

export function bountyRewardForStars(stars: number): {
  item: ItemId;
  quantity: number;
} | null {
  if (stars >= 5) return { item: "rare_gem", quantity: 3 };
  if (stars === 4) return { item: "rare_gem", quantity: 2 };
  if (stars === 3) return { item: "rare_gem", quantity: 1 };
  if (stars === 2) return { item: "iron", quantity: 2 };
  return null;
}

export const civicSaveSchema = z.object({
  stars: z.number().int().min(0).max(5).default(0),
  kills: z.number().int().min(0).default(0),
  concealedUntil: z.number().nonnegative().default(0),
  jailed: z.boolean().default(false),
  prisonFeared: z.boolean().default(false),
  friends: z.array(z.string().max(100)).max(100).default([]),
  jobs: z.record(z.string(), z.number()).default({}),
  prisonVisitId: z.string().default(""),
  lootedChests: z.array(z.string()).default([]),
  unlockedDoors: z.array(z.string()).default([]),
  returnPosition: z.object({ x: z.number().min(-240).max(240), y: z.number().min(0).max(8), z: z.number().min(-240).max(240) }).default({ x: 0, y: 1.1, z: 12 }),
});
export type CivicSave = z.infer<typeof civicSaveSchema>;
export const freshCivicSave = (): CivicSave => civicSaveSchema.parse({});
export interface NpcState extends NpcDefinition { health: number; respawnAt: number | null; facing: number; activity: string; friend: boolean; attackAgreed: boolean; tier?: number; level?: number; fightingPlayer?: boolean; attack?: import("./npc-combat.ts").NpcAttackState | null }
export interface CivicSnapshot {
  legendaryChests?: { id: string; opened: boolean }[];
  effects?: import("./elements.ts").ElementalEffectState[];
  projectiles?: { id: string; itemId: ItemId; from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; startedAt: number; impactAt: number }[];
  zone: CivicZone; stars: number; kills?: number; concealedUntil: number; npcs: NpcState[];
  friends: string[]; attackTargets: string[];
  attackCancelUntil?: Record<string, number>;
  unlockedJailDoors?: string[];
  lootedJailChests?: string[];
  jailAlert?: boolean;
  inPrisonChamber?: boolean;
  prisonFeared?: boolean;
  chamberRemaining?: number;
  pendingFight?: {
    initiatorId: string;
    targetId: string;
    opponentId: string;
    opponentName: string;
    expiresAt: number;
  } | null;
  tradeAvailableAt?: Record<string, number>;
  friendshipOffers: { userId: string; targetId: string; startedAt: number }[];
  hold: { action: "attack" | "friend" | "trade"; targetId: string; startedAt: number } | null;
}
export const civicCommandSchema = z.object({
  locationRevision: z.string().max(100),
  action: z.enum(["attack", "cancel_attack", "friend", "trade", "strike", "throw_potion", "loot_legendary", "exchange", "escape", "unlock_door", "loot_jail", "sleep"]),
  phase: z.enum(["begin", "pulse", "cancel", "complete"]),
  targetId: z.string().min(1).max(100),
  requestId: z.string().uuid(),
  hand: z.enum(["weapon", "offhand"]).optional(),
  offerId: z.enum(["key_cell", "key_armory", "key_warden", "key_corridor", "key_exit", "key_chest_footlocker", "key_chest_armory", "key_chest_coffer", "key_chest_infirmary", "treasure_key", "healing_potion"]).optional(),
}).strict();
export type CivicCommand = z.infer<typeof civicCommandSchema>;

export const JAIL_SPAWN = { x: 0, y: 1.1, z: 72 };
export const JAIL_ESCAPE = { x: 0, y: 1.1, z: -80 };
export const JAIL_CELL_MAX_Z = 54;
export const JAIL_CHAMBER_SPAWN = { x: 0, y: 1.1, z: -158 };
export const JAIL_CHAMBER_BOUNDS = { minX: -12, maxX: 12, minZ: -162, maxZ: -138 };

export interface JailDoorDef {
  id: string;
  label: string;
  keyId: ItemId;
  x: number;
  z: number;
  w: number;
  d: number;
}
export const JAIL_DOORS: readonly JailDoorDef[] = [
  { id: "door-cell", label: "Cell Block A Door", keyId: "key_cell", x: 0, z: 54, w: 6, d: 1.2 },
  { id: "door-armory", label: "West Armory Door", keyId: "key_armory", x: -45, z: 12, w: 1.2, d: 6 },
  { id: "door-warden", label: "East Warden Archive Door", keyId: "key_warden", x: 45, z: 12, w: 1.2, d: 6 },
  { id: "door-corridor", label: "North Checkpoint Gate", keyId: "key_corridor", x: 0, z: -10, w: 6, d: 1.2 },
  { id: "door-exit", label: "North Exit Gate", keyId: "key_exit", x: 0, z: -55, w: 6, d: 1.2 },
];

export interface JailChestDef {
  keyId?: ItemId;
  id: string;
  label: string;
  itemId: ItemId;
  quantity: number;
  x: number;
  z: number;
}
export const JAIL_CHESTS: readonly JailChestDef[] = [
  { id: "jchest-cell-key", label: "Loose Brick Stash", itemId: "key_cell", quantity: 1, x: -14, z: 80 },
  { id: "jchest-cell-wood", label: "Broken Crate", itemId: "wood", quantity: 3, x: 14, z: 78 },
  { id: "jchest-courtyard-stone", label: "Quarry Rubble Chest", itemId: "stone", quantity: 3, x: -34, z: 42 },
  { id: "jchest-courtyard-armory-key", label: "Hidden Watch Locker", itemId: "key_armory", quantity: 1, x: 36, z: 42 },
  { id: "jchest-armory-uniform", keyId: "key_chest_footlocker", label: "Guard Uniform Footlocker", itemId: "guard_uniform", quantity: 1, x: -70, z: 32 },
  { id: "jchest-armory-warden-key", label: "Armory Strongbox", itemId: "key_warden", quantity: 1, x: -70, z: -18 },
  { id: "jchest-armory-sword", keyId: "key_chest_armory", label: "Confiscated Blade Chest", itemId: "stone_sword", quantity: 1, x: -56, z: -18 },
  { id: "jchest-warden-exit-key", label: "Warden's Vault Box", itemId: "key_exit", quantity: 1, x: 70, z: -18 },
  { id: "jchest-warden-corridor-key", label: "Checkpoint Key Coffer", itemId: "key_corridor", quantity: 1, x: 60, z: -18 },
  { id: "jchest-warden-gem", keyId: "key_chest_coffer", label: "Seized Crystal Coffer", itemId: "rare_gem", quantity: 1, x: 70, z: 32 },
  { id: "jchest-north-iron", label: "Supply Locker", itemId: "iron", quantity: 3, x: -18, z: -36 },
  { id: "jchest-north-potion", keyId: "key_chest_infirmary", label: "Infirmary Chest", itemId: "healing_potion", quantity: 2, x: 18, z: -36 },
];

export interface JailBox { position: [number, number, number]; size: [number, number, number]; kind: "stone" | "bar" | "wood"; detail?: "bed" | "bench" | "crate" | "shelf" | "barrel" | "hearth" | "well" }
const jailBox = (x: number, y: number, z: number, w: number, h: number, d: number, kind: JailBox["kind"] = "stone", detail?: JailBox["detail"]): JailBox => ({ position: [x, y, z], size: [w, h, d], kind, ...(detail ? { detail } : {}) });
export const JAIL_CELLS = [-1, 1].flatMap((side) => [58, 63.4, 68.8, 74.2, 79.6, 85].map((z, index) => ({
  id: `${side < 0 ? "A" : "B"}${index + 1}`, side, x: side * 12.5, z, frontX: side * 5,
})));
export interface JailBedDef {
  id: string;
  label: string;
  owner: "prisoner" | "guard";
  x: number;
  z: number;
}
export const JAIL_BEDS: readonly JailBedDef[] = [
  ...JAIL_CELLS.map((cell) => ({
    id: `cell-bed-${cell.id}`,
    label: `Cell ${cell.id} Bed`,
    owner: "prisoner" as const,
    x: cell.side * 16.5,
    z: cell.z,
  })),
  { id: "cellb-bed-1", label: "Cell Block B Bed 1", owner: "prisoner", x: -68, z: 62 },
  { id: "cellb-bed-2", label: "Cell Block B Bed 2", owner: "prisoner", x: -68, z: 76 },
  { id: "cellb-bed-3", label: "Cell Block B Bed 3", owner: "prisoner", x: -40, z: 62 },
  { id: "cellb-bed-4", label: "Cell Block B Bed 4", owner: "prisoner", x: -40, z: 76 },
  { id: "cellc-bed-1", label: "Cell Block C Bed 1", owner: "prisoner", x: 68, z: 62 },
  { id: "cellc-bed-2", label: "Cell Block C Bed 2", owner: "prisoner", x: 68, z: 76 },
  { id: "cellc-bed-3", label: "Cell Block C Bed 3", owner: "prisoner", x: 40, z: 62 },
  { id: "cellc-bed-4", label: "Cell Block C Bed 4", owner: "prisoner", x: 40, z: 76 },
  { id: "guard-bed-1", label: "Guard Bunk 1", owner: "guard", x: -66, z: -76 },
  { id: "guard-bed-2", label: "Guard Bunk 2", owner: "guard", x: -66, z: -60 },
  { id: "guard-bed-3", label: "Guard Bunk 3", owner: "guard", x: -48, z: -76 },
  { id: "guard-bed-4", label: "Guard Bunk 4", owner: "guard", x: -48, z: -60 },
];
// 10x larger Greykeep Penitentiary (160 x 180m = 28,800 sq m) with Cell Block A, Main Courtyard, West Armory, East Warden Archive, and North Escape Tunnel.
export const JAIL_BOXES: JailBox[] = [
  // Floor & outer perimeter (160 x 180)
  jailBox(0, -0.3, 0, 160, 0.6, 180),
  jailBox(-80, 3.5, 0, 1.5, 7, 180),
  jailBox(80, 3.5, 0, 1.5, 7, 180),
  jailBox(0, 3.5, 90, 160, 7, 1.5),
  jailBox(0, 3.5, -90, 160, 7, 1.5),
  // Cell Block A walls (x: -20..20, z: 54..88) with 6m doorway at x=0, z=54
  jailBox(-20, 2.5, 71, 1, 5, 34),
  jailBox(20, 2.5, 71, 1, 5, 34),
  jailBox(-11.5, 2.5, 54, 17, 5, 1, "bar"),
  jailBox(11.5, 2.5, 54, 17, 5, 1, "bar"),
  // Stone cells face a clear central passage, with 1.8m openings in their iron fronts.
  ...JAIL_CELLS.flatMap((cell) => [
    jailBox(cell.x, 2.4, cell.z + 2.5, 15, 4.8, 0.4),
    jailBox(cell.frontX, 2.2, cell.z - 1.7, 0.2, 4.4, 1.6, "bar"),
    jailBox(cell.frontX, 2.2, cell.z + 1.7, 0.2, 4.4, 1.6, "bar"),
    jailBox(cell.frontX, 4.4, cell.z, 0.3, 0.25, 5.2, "bar"),
    jailBox(cell.side * 16.5, 0.45, cell.z, 2.1, 0.9, 3.3, "wood", "bed"),
  ]),
  jailBox(0, 5.5, 71, 40, 0.45, 34),
  // Cell Block B (x: -76..-32, z: 54..88) with 6m doorway at x=-54, z=54
  jailBox(-76, 2.5, 71, 1, 5, 34),
  jailBox(-32, 2.5, 71, 1, 5, 34),
  jailBox(-66.5, 2.5, 54, 19, 5, 1, "bar"),
  jailBox(-41.5, 2.5, 54, 19, 5, 1, "bar"),
  // Cell Block C (x: 32..76, z: 54..88) with 6m doorway at x=54, z=54
  jailBox(32, 2.5, 71, 1, 5, 34),
  jailBox(76, 2.5, 71, 1, 5, 34),
  jailBox(41.5, 2.5, 54, 19, 5, 1, "bar"),
  jailBox(66.5, 2.5, 54, 19, 5, 1, "bar"),
  // Guard Barracks Sleeping Room (x: -76..-32, z: -88..-44) with 6m doorway at x=-32, z=-66
  jailBox(-76, 2.5, -66, 1, 5, 44),
  jailBox(-54, 2.5, -44, 44, 5, 1),
  jailBox(-32, 2.5, -78.5, 1, 5, 19),
  jailBox(-32, 2.5, -53.5, 1, 5, 19),
  // West Armory Wing divider (x=-45, z=-30..45) with 6m doorway at z=12
  jailBox(-45, 2.5, 30, 1, 5, 30),
  jailBox(-45, 2.5, -10.5, 1, 5, 39),
  jailBox(-62.5, 2.5, 45, 35, 5, 1),
  jailBox(-62.5, 2.5, -30, 35, 5, 1),
  // East Warden Archive divider (x=45, z=-30..45) with 6m doorway at z=12
  jailBox(45, 2.5, 30, 1, 5, 30),
  jailBox(45, 2.5, -10.5, 1, 5, 39),
  jailBox(62.5, 2.5, 45, 35, 5, 1),
  jailBox(62.5, 2.5, -30, 35, 5, 1),
  // North Escape Corridor & Fighting Stage (x: -25..25, z: -90..-10) sealed to outer wall — no side entry!
  jailBox(-25, 3.5, -50, 1.5, 7, 80),
  jailBox(25, 3.5, -50, 1.5, 7, 80),
  jailBox(-14, 3.5, -10, 22, 7, 1.5, "bar"),
  jailBox(14, 3.5, -10, 22, 7, 1.5, "bar"),
  jailBox(-14, 3.5, -55, 22, 7, 1.5, "bar"),
  jailBox(14, 3.5, -55, 22, 7, 1.5, "bar"),
  // Gauntlet Fighting Stage Hurdles (z: -55..-10)
  jailBox(-10, 1.2, -22, 12, 2.4, 1.5),
  jailBox(10, 1.2, -34, 12, 2.4, 1.5),
  jailBox(-10, 1.2, -44, 10, 2.4, 1.5),
  // Mess Hall tables & Courtyard pillars
  jailBox(-18, 0.8, 18, 8, 1.6, 3, "wood"),
  jailBox(18, 0.8, 18, 8, 1.6, 3, "wood"),
  jailBox(0, 0.8, 0, 10, 1.6, 4, "wood"),
  jailBox(-62, 0.8, 12, 6, 1.6, 3, "wood"),
  jailBox(62, 0.8, 12, 6, 1.6, 3, "wood"),
  jailBox(-18, 0.75, -3, 3, 1.5, 3, "wood", "hearth"),
  jailBox(31, 0.75, -3, 3, 1.5, 3, "wood", "well"),
  ...[-1, 1].flatMap((side) => [
    ...[9, 27, 39].map((z) => jailBox(side * 18, 0.8, z, 8, 1.6, 3, "wood")),
    ...[6.5, 11.5, 24.5, 29.5, 36.5, 41.5].map((z) => jailBox(side * 18, 0.38, z, 8, 0.76, 0.65, "wood", "bench")),
    ...[-5, 10, 25, 40].map((z) => jailBox(side * 37, 3, z, 1.1, 6, 1.1)),
    ...[5, 22, 38].map((z) => jailBox(side * 33, 0.65, z, 2, 1.3, 1.8, "wood", "crate")),
    jailBox(side * 76, 1.7, 8, 1.2, 3.4, 17, "wood", "shelf"),
    ...[24, 28].map((z) => jailBox(side * 72, 0.7, z, 1.3, 1.4, 1.3, "wood", "barrel")),
  ]),
  // Enclosed Prison Chamber Fighting Ring (x: -12..12, z: -162..-138) — no exit
  jailBox(0, -0.3, -150, 24, 0.6, 24),
  jailBox(-12, 4, -150, 1.5, 8, 24),
  jailBox(12, 4, -150, 1.5, 8, 24),
  jailBox(0, 4, -138, 24, 8, 1.5, "bar"),
  jailBox(0, 4, -162, 24, 8, 1.5, "bar"),
];
export function civicLineOfSight(a: { x: number; z: number }, b: { x: number; z: number }, boxes: { position: readonly number[]; size: readonly number[] }[]) {
  return !boxes.some(({ position: p, size: s }) => {
    if (p[1] + s[1] / 2 < 0.95 || p[1] - s[1] / 2 > 1.8) return false;
    let lo = 0, hi = 1;
    for (const [start, delta, center, half] of [[a.x, b.x - a.x, p[0], s[0] / 2 + 0.2], [a.z, b.z - a.z, p[2], s[2] / 2 + 0.2]]) {
      if (Math.abs(delta) < 1e-8) { if (Math.abs(start - center) > half) return false; }
      else {
        const t1 = (center - half - start) / delta, t2 = (center + half - start) / delta;
        lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2));
        if (lo > hi) return false;
      }
    }
    return hi >= 0 && lo <= 1;
  });
}
