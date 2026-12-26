import type { Appearance } from "./index.ts";
import type { ItemDefinition, PublicEquippedItems } from "./inventory.ts";

/** village clothes everybody owns: chosen with the face, worn whenever nothing better is */
export const STARTER_CLOTHES = {
  farmer: "Field waistcoat",
  braces: "Shirt and braces",
  labourer: "Work tunic",
  villager: "Bodice and skirt",
  kirtle: "Wool kirtle",
} as const;
export type StarterClothes = keyof typeof STARTER_CLOTHES;

/** `cut` and `look` name the garment and its colours in the client's outfits; `buy` is the price in Shadow */
export const CLOTHES = {
  clothes_tunic: { cut: "labourer", look: 1, buy: 12, rarity: "common", name: "Harvest Tunic", description: "Loose ochre wool for long days in the field." },
  clothes_braces: { cut: "braces", look: 1, buy: 14, rarity: "common", name: "Checked Shirt and Braces", description: "A brick-red check shirt, braces and turned-up trousers." },
  clothes_waistcoat: { cut: "farmer", look: 2, buy: 15, rarity: "common", name: "Woad Waistcoat", description: "Blue homespun over a linen shirt with rolled sleeves." },
  clothes_bodice: { cut: "villager", look: 1, buy: 16, rarity: "common", name: "Madder Bodice and Skirt", description: "A laced red bodice, a full skirt and a headscarf." },
  clothes_kirtle: { cut: "kirtle", look: 0, buy: 18, rarity: "common", name: "Woad Kirtle", description: "A long blue wool dress over linen sleeves." },
  clothes_kirtle_gold: { cut: "kirtle", look: 3, buy: 20, rarity: "common", name: "Goldenrod Kirtle", description: "The same long dress, dyed yellow with weld." },
  clothes_forester: { cut: "woodcutter", look: 2, buy: 24, rarity: "common", name: "Forester's Jacket", description: "Bottle-green wool, belted, made for wet woods." },
  clothes_forge: { cut: "smith", look: 0, buy: 26, rarity: "common", name: "Forge Apron", description: "Bare arms and a bull-hide apron that has seen sparks." },
  clothes_healer: { cut: "healer", look: 0, buy: 32, rarity: "rare", name: "Healer's Robe", description: "Teal wool and a heather mantle, as the healers wear." },
  clothes_scholar: { cut: "scholar", look: 3, buy: 34, rarity: "rare", name: "Scholar's Gown", description: "A slate gown with wide sleeves and ink on the cuffs." },
  clothes_merchant: { cut: "merchant", look: 0, buy: 42, rarity: "rare", name: "Merchant's Long Coat", description: "Madder-red wool worn open over a silk sash." },
  clothes_merchant_blue: { cut: "merchant", look: 1, buy: 42, rarity: "rare", name: "Harbor Long Coat", description: "Deep blue wool with a brick-red sash." },
  clothes_magician: { cut: "magician", look: 0, buy: 56, rarity: "epic", name: "Starwatcher's Robe", description: "Midnight wool with bell sleeves and a deep hood." },
  clothes_noble: { cut: "noble", look: 0, buy: 60, rarity: "epic", name: "Court Doublet in Red", description: "Fitted red velvet with a silk belt, cut for the court." },
  clothes_noble_blue: { cut: "noble", look: 1, buy: 60, rarity: "epic", name: "Court Doublet in Blue", description: "Fitted blue velvet with a silk belt, cut for the court." },
  clothes_warrior: { cut: "warrior", look: 0, buy: 90, rarity: "epic", name: "Wayfarer's War Garb", description: "Laced leather, bracers, pauldron and the cape in your own colour." },
} as const satisfies Record<string, { cut: string; look: number; buy: number; rarity: ItemDefinition["rarity"]; name: string; description: string }>;
export type ClothesId = keyof typeof CLOTHES;
export const CLOTHES_IDS = Object.keys(CLOTHES) as ClothesId[];
export const isClothes = (id: string | null | undefined): id is ClothesId => !!id && Object.hasOwn(CLOTHES, id);

/** cuts the village thinks of as men's or women's; every other cut is for anybody */
export const MENS_CUTS: readonly string[] = ["farmer", "braces"], WOMENS_CUTS: readonly string[] = ["villager", "kirtle", "healer"];
/** clothes the village will tease somebody about: a man in a skirt, a woman in braces. Armor covers them. */
export function drawsTeasing(look: Pick<Appearance, "body" | "clothes">, equipment: Pick<PublicEquippedItems, "outfit" | "chest" | "pants">) {
  const cut = isClothes(equipment.outfit) ? CLOTHES[equipment.outfit].cut : equipment.chest || equipment.pants ? "warrior" : look.clothes;
  return (look.body === "woman" ? MENS_CUTS : WOMENS_CUTS).includes(cut);
}

/** clothes change the look only; armor keeps its numbers underneath */
export const CLOTHES_DEFINITIONS = Object.fromEntries(CLOTHES_IDS.map((id): [ClothesId, ItemDefinition] => {
  const { name, rarity, description } = CLOTHES[id];
  return [id, { id, name, rarity, description, category: "clothes", maxStack: 1, equipmentSlot: "outfit", stats: { attack: 0, defense: 0, healHp: 0 } }];
})) as Record<ClothesId, ItemDefinition>;
