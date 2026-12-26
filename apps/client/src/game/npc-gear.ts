// Specialized headwear, aprons, tools and role configurations for NPCs and Residents.
import {
  BoxGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  TorusGeometry,
  Vector2,
} from "three";
import {
  EMPTY_PUBLIC_EQUIPMENT,
  NPC_ROSTER,
  SKIN_COLORS,
  isCastleGuardian,
  type Appearance,
  type BiomeClimate,
  type NpcState,
  type PublicEquippedItems,
} from "@clash/shared";
import type { AvatarLook } from "./player-look";
import { G, PI, merged } from "./avatar-geo";
import type { GearMats } from "./avatar-gear";
import { nrm, sharedTexture, tex } from "./avatar-textures";
import { strawTexture } from "./furniture-atlas";
import { getNormal, getTexture } from "./materials";
import { HAT_SHAPES, TOOL_SHAPES, joined } from "./npc-tools";
import { FLESH, personBody } from "./body-shape";
import { clothMaterial, outfitFor, type Outfit } from "./outfits";
import { faceLook, isWoman, seedOf, type FaceLook } from "./face-looks";

export interface OutfitPalette {
  jerkin: string;
  shirt: string;
  trousers: string;
  boot: string;
  mantle: string;
  strap?: string;
  metal?: string;
}

export interface RoleGear {
  /** a player, not a villager: drawn at full detail */
  player?: boolean;
  hat?:
    | "straw_hat"
    | "wizard_hat"
    | "miner_helmet"
    | "fur_hat"
    | "desert_turban"
    | "ranger_hood"
    | "highland_cap";
  tool?:
    | "hoe"
    | "hammer"
    | "pickaxe"
    | "axe"
    | "staff"
    | "healing_staff"
    | "spear"
    | "club"
    | "dagger"
    | "bow";
  apron?: "smith_apron" | "convict_rags";
  shackle?: boolean;
  skeleton?: boolean;
  skinHex?: string;
  /** whose face, hair and build this is */
  face?: FaceLook;
  outfit?: OutfitPalette | Outfit;
  /** the build under the clothes, and how tall */
  body?: ReturnType<typeof personBody>;
  /** stripped to linen shorts (and top), for the fighting pit */
  bare?: boolean;
  showScabbard?: boolean;
  showCape?: boolean;
  showTabard?: boolean;
}

export function makeNpcMaterials() {
  const std = (color: string, roughness = 0.7, extra: object = {}) =>
    new MeshStandardMaterial({ color, roughness, vertexColors: true, ...extra });
  const glow = (color: string, intensity = 2) =>
    std(color, 0.15, { metalness: 0.1, emissive: new Color(color), emissiveIntensity: intensity });

  const oak = { map: getTexture("oak"), normalMap: getNormal("oak") };
  return {
    straw: std("#d9bd7c", 0.95, { map: sharedTexture("furniture-straw", strawTexture) }),
    strawBand: std("#423223", 0.8),
    wizardIndigo: std("#3b3560", 0.95, { map: tex("wool"), normalMap: nrm("wool") }),
    wizardGold: std("#c29a4a", 0.35, { metalness: 0.9 }),
    minerIron: std("#6a6864", 0.55, { metalness: 0.75, map: tex("metal"), normalMap: nrm("metal") }),
    lampGold: std("#bda055", 0.35, { metalness: 0.85 }),
    lampGlow: glow("#ffb433", 2.6),
    arcaneStaffWood: std("#6d4a33", 0.8, oak),
    arcaneCrystal: glow("#57d4ff", 2.4),
    healingCrystal: glow("#4ade80", 2.2),
    smithLeather: std("#4d2f1c", 0.75, { map: tex("leather"), normalMap: nrm("leather") }),
    ironTool: std("#8f9296", 0.42, { metalness: 0.85, map: tex("metal"), normalMap: nrm("metal") }),
    rusticWood: std("#b98a5e", 0.8, oak),
    bone: std("#ded5be", 0.7),
    shackleIron: std("#45484c", 0.5, { metalness: 0.8 }),
    convictCloth: std("#8c7f73", 0.92),
    furTrim: std("#7b6049", 0.96, { map: tex("wool"), normalMap: nrm("wool"), normalScale: new Vector2(1.4, 1.4) }),
    winterWool: std("#3e6385", 0.96, { map: tex("wool"), normalMap: nrm("wool") }),
    desertLinen: std("#ebe0c9", 0.92, { map: tex("linen"), normalMap: nrm("linen"), side: DoubleSide }),
    desertGold: std("#c99a3c", 0.65, { metalness: 0.25, map: tex("linen"), normalMap: nrm("linen") }),
    forestWool: std("#2d4a33", 0.95, { map: tex("wool"), normalMap: nrm("wool"), side: DoubleSide }),
    forestTrim: std("#543d2b", 0.78, { map: tex("leather"), normalMap: nrm("leather") }),
    highlandCheck: clothMaterial("check", "#6d556e", 0.55),
    highlandTrim: std("#a37936", 0.88, { map: tex("wool"), normalMap: nrm("wool") }),
  };
}

export type NpcMats = ReturnType<typeof makeNpcMaterials>;
let NPC_MATS: NpcMats | null = null;
export const npcMats = () => (NPC_MATS ??= makeNpcMaterials());

type HatKey = NonNullable<RoleGear["hat"]>;
const CLIMATE_HATS: Record<BiomeClimate, HatKey> = {
  snow: "fur_hat",
  desert: "desert_turban",
  forest: "ranger_hood",
  highlands: "highland_cap",
};
type GearPartSpec = [MeshStandardMaterial, import("three").BufferGeometry];
type CachedNpcGeos = {
  hats: Record<HatKey, GearPartSpec[]>;
  aprons: Record<"smith_apron" | "convict_rags", GearPartSpec[]>;
  shackle: GearPartSpec[];
  tools: Record<"hoe" | "hammer" | "pickaxe" | "axe" | "staff" | "healing_staff" | "spear" | "club" | "dagger" | "bow", GearPartSpec[]>;
};
let NPC_GEAR_GEOS: CachedNpcGeos | null = null;
function getNpcGearGeos(gm: GearMats): CachedNpcGeos {
  if (NPC_GEAR_GEOS) return NPC_GEAR_GEOS;
  const nm = npcMats();
  const pack = (list: [MeshStandardMaterial, ...import("three").BufferGeometry[]][]): GearPartSpec[] =>
    list.map(([mat, ...geos]) => [mat, merged(geos)]);

  const build = (piece: Parameters<typeof joined>[0], mats: Record<string, MeshStandardMaterial>): GearPartSpec[] => joined(piece).map(([slot, geo]) => { geo.userData.final = true; return [mats[slot]!, geo]; });

  NPC_GEAR_GEOS = {
    hats: {
      straw_hat: build(HAT_SHAPES.straw(), { straw: nm.straw, band: nm.strawBand }),
      wizard_hat: build(HAT_SHAPES.wizard(), { felt: nm.wizardIndigo, trim: nm.wizardGold }),
      miner_helmet: build(HAT_SHAPES.miner(), { iron: nm.minerIron, lamp: nm.lampGold, glow: nm.lampGlow }),
      fur_hat: build(HAT_SHAPES.fur_hat(), { fur: nm.furTrim, wool: nm.winterWool }),
      desert_turban: build(HAT_SHAPES.desert_turban(), { cloth: nm.desertLinen, band: nm.desertGold }),
      ranger_hood: build(HAT_SHAPES.ranger_hood(), { felt: nm.forestWool, trim: nm.forestTrim }),
      highland_cap: build(HAT_SHAPES.highland_cap(), { wool: nm.highlandCheck, trim: nm.highlandTrim }),
    },
    aprons: {
      smith_apron: pack([
        [
          nm.smithLeather,
          G(new BoxGeometry(0.26, 0.28, 0.014), [0, 0.28, 0.138]),
          G(new TorusGeometry(0.15, 0.008, 4, 16), [0, 0.44, 0.03], [PI / 2, 0, 0], [1, 1.3, 1]),
          G(new BoxGeometry(0.32, 0.38, 0.018), [0, -0.05, 0.145]),
          G(new BoxGeometry(0.16, 0.11, 0.02), [0, 0.22, 0.148]),
        ],
        [gm.brass, G(new BoxGeometry(0.04, 0.025, 0.015), [0, 0.13, 0.15])],
      ]),
      convict_rags: pack([
        [
          nm.convictCloth,
          G(new BoxGeometry(0.34, 0.36, 0.015), [0, 0.22, 0.138]),
          G(new BoxGeometry(0.32, 0.2, 0.015), [0, -0.02, 0.142]),
        ],
        [gm.darkSteel, ...[0.12, 0.22, 0.32].map((y) => G(new BoxGeometry(0.35, 0.035, 0.018), [0, y, 0.139]))],
      ]),
    },
    shackle: pack([
      [
        nm.shackleIron,
        G(new TorusGeometry(0.042, 0.011, 6, 14), [0, -0.04, 0]),
        G(new TorusGeometry(0.018, 0.006, 4, 10), [0, -0.075, 0.02], [PI / 2, 0, 0]),
        G(new TorusGeometry(0.018, 0.006, 4, 10), [0, -0.105, 0.03], [0, PI / 2, 0]),
      ],
    ]),
    tools: Object.fromEntries(Object.entries(TOOL_SHAPES).map(([name, shape]) => [name, build(shape(), {
      wood: nm.rusticWood, dark: nm.arcaneStaffWood, iron: nm.ironTool, gold: nm.wizardGold, cord: nm.smithLeather, crystal: nm.arcaneCrystal, heal: nm.healingCrystal,
    })])) as CachedNpcGeos["tools"],
  };
  return NPC_GEAR_GEOS;
}

export function buildNpcGear(gm: GearMats) {
  const cached = getNpcGearGeos(gm);
  const instantiate = (specs: GearPartSpec[]) => {
    const g = new Group();
    for (const [mat, geo] of specs) {
      const mesh = new Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    g.visible = false;
    return g;
  };
  const hood = instantiate(cached.hats.ranger_hood);
  // its brow falls back steeply: it has to stand higher and further forward to clear a forehead
  hood.scale.set(1.02, 1.17, 1.04);
  hood.position.set(0, -0.026, 0.008);
  return {
    hats: {
      straw_hat: instantiate(cached.hats.straw_hat),
      wizard_hat: instantiate(cached.hats.wizard_hat),
      miner_helmet: instantiate(cached.hats.miner_helmet),
      fur_hat: instantiate(cached.hats.fur_hat),
      desert_turban: instantiate(cached.hats.desert_turban),
      ranger_hood: hood,
      highland_cap: instantiate(cached.hats.highland_cap),
    },
    aprons: {
      smith_apron: instantiate(cached.aprons.smith_apron),
      convict_rags: instantiate(cached.aprons.convict_rags),
    },
    shackle: instantiate(cached.shackle),
    tools: {
      hoe: instantiate(cached.tools.hoe),
      hammer: instantiate(cached.tools.hammer),
      pickaxe: instantiate(cached.tools.pickaxe),
      axe: instantiate(cached.tools.axe),
      staff: instantiate(cached.tools.staff),
      healing_staff: instantiate(cached.tools.healing_staff),
      spear: instantiate(cached.tools.spear),
      club: instantiate(cached.tools.club),
      dagger: instantiate(cached.tools.dagger),
      bow: instantiate(cached.tools.bow),
    },
  };
}

const equip = (items: Partial<PublicEquippedItems>): PublicEquippedItems => ({
  ...EMPTY_PUBLIC_EQUIPMENT,
  ...items,
});

// Curated 18-tone real human skin palette across cool, neutral, warm, olive, brown, and deep complexions
// (sourced from zigurous/unity-skin-tone-materials [MIT] and Monk Skin Tone / Fitzpatrick references).
const DIVERSE_SKINS: { hex: string; bucket: Appearance["skin"]; hair: Appearance["hair"] }[] = [
  { hex: SKIN_COLORS.alabaster, bucket: "alabaster", hair: "golden" },
  { hex: SKIN_COLORS.ivory, bucket: "ivory", hair: "copper" },
  { hex: SKIN_COLORS.porcelain, bucket: "porcelain", hair: "ember" },
  { hex: SKIN_COLORS.cream, bucket: "cream", hair: "golden" },
  { hex: SKIN_COLORS.rose, bucket: "rose", hair: "chestnut" },
  { hex: SKIN_COLORS.golden, bucket: "golden", hair: "chestnut" },
  { hex: SKIN_COLORS.sunlit, bucket: "sunlit", hair: "ember" },
  { hex: SKIN_COLORS.sand, bucket: "sand", hair: "chestnut" },
  { hex: SKIN_COLORS.honey, bucket: "honey", hair: "onyx" },
  { hex: SKIN_COLORS.caramel, bucket: "caramel", hair: "onyx" },
  { hex: SKIN_COLORS.bronze, bucket: "bronze", hair: "onyx" },
  { hex: SKIN_COLORS.chestnut, bucket: "chestnut", hair: "onyx" },
  { hex: SKIN_COLORS.mocha, bucket: "mocha", hair: "onyx" },
  { hex: SKIN_COLORS.umber, bucket: "umber", hair: "onyx" },
  { hex: SKIN_COLORS.espresso, bucket: "espresso", hair: "onyx" },
  { hex: SKIN_COLORS.deep, bucket: "deep", hair: "onyx" },
  { hex: SKIN_COLORS.mahogany, bucket: "mahogany", hair: "onyx" },
  { hex: SKIN_COLORS.ebony, bucket: "ebony", hair: "onyx" },
];

function pickSkin(id: string) {
  return DIVERSE_SKINS[seedOf(id) % DIVERSE_SKINS.length]!;
}

interface NpcProfile {
  appearance: AvatarLook;
  equipment: PublicEquippedItems;
  roleGear: RoleGear;
}

// Townsfolk own clothes, not uniforms: [jerkin, shirt, trousers, boot, mantle]
const WARDROBE = [
  ["#6e2f2a", "#e8dcc2", "#3b4149", "#2e2119", "#8a4038"],
  ["#2f5a5e", "#d9c9a3", "#4e3b2c", "#3a281c", "#437a78"],
  ["#4a5b32", "#efe6d2", "#2f3440", "#4a3222", "#6d7c42"],
  ["#b08a3c", "#8d4a34", "#46392f", "#2b201a", "#6b4a26"],
  ["#3a4a78", "#e3ddd0", "#6a5844", "#33241b", "#54669a"],
  ["#5d3a5e", "#cdbfae", "#333038", "#241c22", "#7a4f78"],
  ["#8e8574", "#5b7280", "#55432f", "#4b3524", "#a59b86"],
  ["#a3542a", "#f0e4c8", "#3f4c3a", "#38271b", "#c0703a"],
  ["#3b2f28", "#a9453a", "#77684f", "#251b15", "#574438"],
  ["#7d9087", "#f2ebdc", "#5b3d34", "#3d2a20", "#5f7a70"],
] as const;
/** soldiers, guards and prisoners do wear uniforms; an outlaw at large does not */
const uniformed = ({ id, job }: NpcState) => job === "warrior" || job === "jail_guard" || (job === "criminal" && !/^(outlaw|chamber)-/.test(id));

// counted within the sex, so people met together never share a face
const TURN = new Map<string, number>();
for (const woman of [true, false]) NPC_ROSTER.filter(({ id, name }) => !isCastleGuardian(id) && isWoman(name) === woman).forEach(({ id }, i) => TURN.set(id, i));

/** Convert any NPC in Clash & Conquer into a rich role-accurate appearance profile */
export function getNpcProfile(npc: NpcState): NpcProfile {
  const profile = dress(npc), { roleGear, appearance } = profile;
  if (!roleGear.skeleton) roleGear.face = faceLook(npc.id, {
    female: isWoman(npc.name), skinHex: roleGear.skinHex ?? SKIN_COLORS[appearance.skin], nth: TURN.get(npc.id), elder: appearance.hair === "silver",
    fighter: ["warrior", "criminal", "jail_guard"].includes(npc.job),
  });
  if (!roleGear.skeleton) {
    const female = isWoman(npc.name);
    roleGear.body = personBody({ id: npc.id, job: npc.job, female, age: roleGear.face?.age, nth: TURN.get(npc.id) });
    if (roleGear.face) roleGear.face.flesh = FLESH[roleGear.body.shape.type];
    roleGear.outfit = outfitFor(npc.id, npc.job, female, npc.climate);
    // the outfit has its own apron, vest and plates; the rigid shells of the shop would go through it
    Object.assign(roleGear, { apron: undefined, showCape: false, showTabard: false });
    if (npc.job === "teacher") roleGear.hat = undefined;
    // Keep warriors, prison guards, miners, and magicians in their role-authentic helmets/hats
    const roleOwnsHead = npc.job === "warrior" || npc.job === "jail_guard" || npc.job === "miner" || npc.job === "magician";
    if (npc.climate && !roleOwnsHead) roleGear.hat = CLIMATE_HATS[npc.climate];
    profile.equipment = { ...profile.equipment, chest: null, pants: null };
  }
  // no bun fits under a helmet
  if (roleGear.face?.hair === "bun" && (roleGear.hat || profile.equipment.helmet)) roleGear.face.hair = "braid";
  return profile;
}
function dress(npc: NpcState): NpcProfile {
  const profile = roleProfile(npc);
  if (profile.roleGear.skeleton || uniformed(npc)) return profile;
  // counted within the trade, so two people of one trade never match; the first keeps its classic colours
  const nth = NPC_ROSTER.filter(({ job }) => job === npc.job).findIndex(({ id }) => id === npc.id);
  if (nth < 1) return profile;
  const top = WARDROBE[nth % WARDROBE.length]!, legs = WARDROBE[(nth * 3 + Math.floor(nth / WARDROBE.length)) % WARDROBE.length]!;
  profile.roleGear.outfit = { ...profile.roleGear.outfit, jerkin: top[0], shirt: top[1], trousers: legs[2], boot: legs[3], mantle: top[4] };
  if (npc.job === "criminal") profile.roleGear = { ...profile.roleGear, apron: undefined, shackle: false };
  if (npc.job === "merchant") {
    profile.roleGear.showCape = nth % 2 === 0;
    profile.roleGear.showTabard = nth % 5 === 3;
    // Straw hats belong on farmers and mysterious wanderers, not city shopkeepers
    if (npc.id.startsWith("caravan-")) profile.roleGear.hat = "straw_hat";
    else if (nth % 6 === 4) profile.roleGear.hat = "highland_cap";
    profile.equipment = equip({ chest: nth % 3 ? null : "leather_tunic", pants: nth % 4 ? null : "leather_pants", back: ([null, "leather_satchel", "explorer_pack"] as const)[nth % 3] });
  }
  return profile;
}

function roleProfile(npc: NpcState): NpcProfile {
  const isSkeleton = isCastleGuardian(npc.id);

  if (isSkeleton) {
    return {
      appearance: {
        skin: "sunlit",
        hair: "silver",
        cape: "crimson",
      },
      equipment: equip({
        // what armour is left hangs on the bones themselves, see skeleton-body.ts
        weapon: "sword",
        offhand: "iron_shield",
      }),
      roleGear: {
        skeleton: true,
        skinHex: "#dcd2b4",
        outfit: {
          jerkin: "#2c2a29",
          shirt: "#1f1d1c",
          trousers: "#262423",
          boot: "#1e1b18",
          mantle: "#4a1c1c",
          strap: "#3a332d",
          metal: "#6f747a",
        },
        showCape: true,
        showTabard: true,
        showScabbard: true,
      },
    };
  }

  const guardTier = npc.tier ?? 1;
  const race = pickSkin(npc.id);

  switch (npc.job) {
    case "farmer":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: "forest",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "leather_pants",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#5a6b35",
            shirt: "#dfd4b8",
            trousers: "#5c4936",
            boot: "#3d2b1d",
            mantle: "#7a6642",
          },
          hat: "straw_hat",
          tool: "hoe",
          showCape: false,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "woodcutter":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: "forest",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "leather_pants",
          back: "leather_satchel",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#7c3225",
            shirt: "#d1be9c",
            trousers: "#3f4f3c",
            boot: "#362519",
            mantle: "#4f3a27",
          },
          tool: "axe",
          showCape: false,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "hunter":
      return {
        appearance: { skin: race.bucket, hair: race.hair, cape: "forest" },
        equipment: equip({ back: "leather_satchel" }),
        roleGear: { skinHex: race.hex, hat: "ranger_hood", tool: "bow" },
      };

    case "fool":
      return {
        appearance: { skin: race.bucket, hair: "ember", cape: "crimson" },
        equipment: equip({}),
        roleGear: { skinHex: race.hex },
      };

    case "stonebreaker":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: "azure",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "leather_pants",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#68625c",
            shirt: "#bdb6ac",
            trousers: "#484542",
            boot: "#35312e",
            mantle: "#7d746b",
          },
          tool: "pickaxe",
          showCape: false,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "builder":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: "azure",
        },
        equipment: equip({
          pants: "leather_pants",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#8c6239",
            shirt: "#e3d6be",
            trousers: "#47515e",
            boot: "#3b2c20",
            mantle: "#9e7348",
          },
          apron: "smith_apron",
          tool: "hammer",
          showCape: false,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "smith":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: "crimson",
        },
        equipment: equip({
          pants: "leather_pants",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#3b2c25",
            shirt: "#8f8378",
            trousers: "#2d2926",
            boot: "#241d19",
            mantle: "#4a3326",
          },
          apron: "smith_apron",
          tool: "hammer",
          showCape: false,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "teacher":
      return {
        appearance: {
          skin: race.bucket,
          hair: "silver",
          cape: "azure",
        },
        equipment: equip({
          chest: "leather_tunic",
          back: "leather_satchel",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#342c5c",
            shirt: "#b9b0d9",
            trousers: "#231e42",
            boot: "#261f38",
            mantle: "#473b7d",
            metal: "#d4af5a",
          },
          hat: "wizard_hat",
          tool: "staff",
          showCape: true,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "magician":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: "azure",
        },
        equipment: equip({
          chest: "leather_tunic",
          back: "royal_pack",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#2d2459",
            shirt: "#a89dd4",
            trousers: "#1f193d",
            boot: "#221b33",
            mantle: "#42337d",
            metal: "#d4af5a",
          },
          hat: "wizard_hat",
          tool: "staff",
          showCape: true,
          showTabard: true,
          showScabbard: false,
        },
      };

    case "warrior":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: npc.id.includes("alden") ? "crimson" : "azure",
        },
        equipment: equip({
          helmet: "iron_helmet",
          chest: npc.id.includes("alden") ? "chest_armor" : "guard_uniform",
          pants: "iron_pants",
          weapon: "sword",
          offhand: "iron_shield",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#2e4866",
            shirt: "#cfd4dc",
            trousers: "#2b323d",
            boot: "#21242b",
            mantle: npc.id.includes("alden") ? "#9f3029" : "#35567d",
            metal: "#c9d0d8",
          },
          showCape: true,
          showTabard: true,
          showScabbard: true,
        },
      };

    case "merchant":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: "crimson",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "leather_pants",
          back: "explorer_pack",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#8a5a24",
            shirt: "#ede0c8",
            trousers: "#47352b",
            boot: "#3b2618",
            mantle: "#a6702e",
          },
          showCape: true,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "miner":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: "azure",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "iron_pants",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#474d54",
            shirt: "#9ea3a8",
            trousers: "#31353b",
            boot: "#26282b",
            mantle: "#596068",
          },
          hat: "miner_helmet",
          tool: "pickaxe",
          showCape: false,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "healer":
      return {
        appearance: {
          skin: race.bucket,
          hair: "silver",
          cape: "forest",
        },
        equipment: equip({
          chest: "leather_tunic",
          back: "leather_satchel",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#2f6b58",
            shirt: "#e6ebe6",
            trousers: "#284d41",
            boot: "#3a2e25",
            mantle: "#3e826c",
          },
          tool: "healing_staff",
          showCape: true,
          showTabard: true,
          showScabbard: false,
        },
      };

    case "criminal":
      return {
        appearance: {
          skin: race.bucket,
          hair: "onyx",
          cape: "crimson",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "leather_pants",
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#786c5e",
            shirt: "#9b8f80",
            trousers: "#5b5248",
            boot: "#383029",
            mantle: "#63584c",
          },
          apron: "convict_rags",
          shackle: true,
          tool: npc.id.includes("brawler") ? undefined : "dagger",
          showCape: false,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "jail_guard":
      return {
        appearance: {
          skin: race.bucket,
          hair: race.hair,
          cape: "crimson",
        },
        equipment: equip({
          helmet: "iron_helmet",
          chest: "guard_uniform",
          pants: guardTier >= 2 ? "iron_pants" : "leather_pants",
          weapon: guardTier === 2 ? "sword" : null,
          offhand: guardTier === 2 ? "iron_shield" : null,
        }),
        roleGear: {
          skinHex: race.hex,
          outfit: {
            jerkin: "#7a1f24",
            shirt: "#c7bdb3",
            trousers: "#2b2c33",
            boot: "#1e1d22",
            mantle: "#96242b",
            metal: "#b9c0c8",
          },
          tool: guardTier >= 3 ? "spear" : guardTier === 1 ? "club" : undefined,
          showCape: guardTier >= 2,
          showTabard: true,
          showScabbard: guardTier >= 2,
        },
      };

    default:
      return {
        appearance: { skin: race.bucket, hair: race.hair, cape: "azure" },
        equipment: equip({ chest: "leather_tunic" }),
        roleGear: { skinHex: race.hex },
      };
  }
}
