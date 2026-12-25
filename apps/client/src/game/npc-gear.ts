// Specialized headwear, aprons, tools and role configurations for NPCs and Residents.
import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  ConeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
} from "three";
import {
  EMPTY_PUBLIC_EQUIPMENT,
  NPC_ROSTER,
  isCastleGuardian,
  type Appearance,
  type NpcState,
  type PublicEquippedItems,
} from "@clash/shared";
import { G, PI, merged } from "./avatar-geo";
import type { GearMats } from "./avatar-gear";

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
  hat?: "straw_hat" | "wizard_hat" | "miner_helmet";
  tool?:
    | "hoe"
    | "hammer"
    | "pickaxe"
    | "axe"
    | "staff"
    | "healing_staff"
    | "spear"
    | "club"
    | "dagger";
  apron?: "smith_apron" | "convict_rags";
  shackle?: boolean;
  skeleton?: boolean;
  skinHex?: string;
  outfit?: OutfitPalette;
  showScabbard?: boolean;
  showCape?: boolean;
  showTabard?: boolean;
}

export function makeNpcMaterials() {
  const std = (color: string, roughness = 0.7, extra: object = {}) =>
    new MeshStandardMaterial({ color, roughness, vertexColors: true, ...extra });
  const glow = (color: string, intensity = 2) =>
    std(color, 0.15, { metalness: 0.1, emissive: new Color(color), emissiveIntensity: intensity });

  return {
    straw: std("#cbb06d", 0.9),
    strawBand: std("#423223", 0.8),
    wizardIndigo: std("#373155", 0.85),
    wizardGold: std("#c29a4a", 0.35, { metalness: 0.9 }),
    minerIron: std("#4e5154", 0.45, { metalness: 0.75 }),
    lampGold: std("#bda055", 0.35, { metalness: 0.85 }),
    lampGlow: glow("#ffb433", 2.6),
    arcaneStaffWood: std("#3f281d", 0.75),
    arcaneCrystal: glow("#57d4ff", 2.4),
    healingCrystal: glow("#4ade80", 2.2),
    smithLeather: std("#442817", 0.65),
    ironTool: std("#8b969e", 0.35, { metalness: 0.8 }),
    rusticWood: std("#7a5234", 0.8),
    bone: std("#ded5be", 0.7),
    shackleIron: std("#45484c", 0.5, { metalness: 0.8 }),
    convictCloth: std("#8c7f73", 0.92),
  };
}

export type NpcMats = ReturnType<typeof makeNpcMaterials>;
let NPC_MATS: NpcMats | null = null;
export const npcMats = () => (NPC_MATS ??= makeNpcMaterials());

type GearPartSpec = [MeshStandardMaterial, import("three").BufferGeometry];
type CachedNpcGeos = {
  hats: Record<"straw_hat" | "wizard_hat" | "miner_helmet", GearPartSpec[]>;
  aprons: Record<"smith_apron" | "convict_rags", GearPartSpec[]>;
  shackle: GearPartSpec[];
  tools: Record<"hoe" | "hammer" | "pickaxe" | "axe" | "staff" | "healing_staff" | "spear" | "club" | "dagger", GearPartSpec[]>;
};
let NPC_GEAR_GEOS: CachedNpcGeos | null = null;
function getNpcGearGeos(gm: GearMats): CachedNpcGeos {
  if (NPC_GEAR_GEOS) return NPC_GEAR_GEOS;
  const nm = npcMats();
  const pack = (list: [MeshStandardMaterial, ...import("three").BufferGeometry[]][]): GearPartSpec[] =>
    list.map(([mat, ...geos]) => [mat, merged(geos)]);

  NPC_GEAR_GEOS = {
    hats: {
      straw_hat: pack([
        [
          nm.straw,
          G(new CylinderGeometry(0.34, 0.34, 0.015, 20), [0, 0.175, -0.01], [-0.15, 0, 0]),
          G(new TorusGeometry(0.34, 0.012, 6, 20), [0, 0.182, -0.01], [PI / 2 - 0.15, 0, 0]),
          G(new CylinderGeometry(0.14, 0.19, 0.11, 16), [0, 0.23, -0.02], [-0.15, 0, 0]),
          G(new SphereGeometry(0.14, 14, 8, 0, PI * 2, 0, PI / 2), [0, 0.285, -0.028], [-0.15, 0, 0], [1, 0.45, 1]),
        ],
        [nm.strawBand, G(new TorusGeometry(0.185, 0.01, 6, 20), [0, 0.19, -0.015], [PI / 2 - 0.15, 0, 0])],
      ]),
      wizard_hat: pack([
        [
          nm.wizardIndigo,
          G(new CylinderGeometry(0.32, 0.32, 0.012, 20), [0, 0.18, -0.01], [-0.12, 0, 0]),
          G(new CylinderGeometry(0.12, 0.2, 0.2, 14), [0, 0.275, -0.02], [-0.12, 0, 0]),
          G(new ConeGeometry(0.12, 0.3, 12), [0, 0.47, -0.07], [-0.32, 0, 0]),
        ],
        [
          nm.wizardGold,
          G(new TorusGeometry(0.195, 0.012, 6, 20), [0, 0.19, -0.012], [PI / 2 - 0.12, 0, 0]),
          G(new BoxGeometry(0.035, 0.028, 0.018), [0, 0.19, 0.182], [-0.12, 0, 0]),
        ],
      ]),
      miner_helmet: pack([
        [
          nm.minerIron,
          G(new SphereGeometry(0.18, 16, 10, 0, PI * 2, 0, PI * 0.52), [0, 0.15, -0.01], [-0.15, 0, 0], [1, 1, 1.14]),
          G(new TorusGeometry(0.18, 0.014, 6, 20), [0, 0.15, -0.01], [PI / 2 - 0.15, 0, 0], [1, 1.14, 1]),
          G(new BoxGeometry(0.03, 0.045, 0.03), [0, 0.17, 0.185], [-0.15, 0, 0]),
        ],
        [nm.lampGold, G(new CylinderGeometry(0.022, 0.022, 0.035, 10), [0, 0.17, 0.21], [0, 0, 0])],
        [nm.lampGlow, G(new SphereGeometry(0.018, 8, 8, 0, PI * 2, 0, PI / 2), [0, 0.17, 0.228], [PI / 2, 0, 0])],
      ]),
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
    tools: {
      hoe: pack([
        [nm.rusticWood, G(new CylinderGeometry(0.018, 0.018, 1.35, 8), [0, 0.38, 0])],
        [
          nm.ironTool,
          G(new CylinderGeometry(0.024, 0.024, 0.07, 8), [0, 0.98, 0]),
          G(new BoxGeometry(0.24, 0.14, 0.015), [0, 1.05, 0.08], [0.45, 0, 0]),
        ],
      ]),
      hammer: pack([
        [nm.rusticWood, G(new CylinderGeometry(0.022, 0.024, 0.48, 8), [0, 0.08, 0])],
        [
          nm.ironTool,
          G(new BoxGeometry(0.12, 0.1, 0.22), [0, 0.32, 0]),
          G(new ConeGeometry(0.08, 0.08, 4), [0, 0.32, -0.13], [-PI / 2, 0, 0]),
        ],
      ]),
      pickaxe: pack([
        [nm.rusticWood, G(new CylinderGeometry(0.02, 0.022, 0.88, 8), [0, 0.24, 0])],
        [
          nm.ironTool,
          G(new CylinderGeometry(0.028, 0.028, 0.09, 8), [0, 0.62, 0]),
          G(new BoxGeometry(0.07, 0.06, 0.52), [0, 0.64, 0], [0.15, 0, 0]),
          G(new ConeGeometry(0.035, 0.1, 4), [0, 0.61, 0.3], [PI / 2 + 0.15, 0, 0]),
          G(new ConeGeometry(0.035, 0.1, 4), [0, 0.67, -0.3], [-PI / 2 + 0.15, 0, 0]),
        ],
      ]),
      axe: pack([
        [nm.rusticWood, G(new CylinderGeometry(0.021, 0.024, 0.96, 8), [0, 0.28, 0])],
        [
          nm.ironTool,
          G(new CylinderGeometry(0.028, 0.028, 0.09, 8), [0, 0.7, 0]),
          G(new BoxGeometry(0.025, 0.14, 0.19), [0, 0.72, 0.08]),
          G(new BoxGeometry(0.012, 0.17, 0.05), [0, 0.72, 0.175]),
        ],
      ]),
      staff: pack([
        [nm.arcaneStaffWood, G(new CylinderGeometry(0.022, 0.025, 1.85, 8), [0, 0.6, 0])],
        [
          nm.wizardGold,
          G(new TorusGeometry(0.12, 0.018, 6, 18), [0, 1.5, 0], [PI / 2, 0, 0]),
          G(new CylinderGeometry(0.032, 0.022, 0.15, 8), [0, 1.45, 0]),
          G(new SphereGeometry(0.035, 8, 8), [0, 1.62, 0]),
        ],
        [nm.arcaneCrystal, G(new OctahedronGeometry(0.085, 0), [0, 1.5, 0])],
      ]),
      healing_staff: pack([
        [
          nm.rusticWood,
          G(new CylinderGeometry(0.022, 0.026, 1.8, 8), [0, 0.6, 0]),
          G(new TorusGeometry(0.1, 0.015, 6, 14), [0, 1.46, 0], [PI / 3, 0, 0]),
          G(new TorusGeometry(0.1, 0.015, 6, 14), [0, 1.46, 0], [-PI / 3, 0, 0]),
        ],
        [nm.healingCrystal, G(new OctahedronGeometry(0.075, 0), [0, 1.46, 0])],
      ]),
      spear: pack([
        [nm.rusticWood, G(new CylinderGeometry(0.022, 0.025, 2.15, 8), [0, 0.7, 0])],
        [
          nm.ironTool,
          G(new CylinderGeometry(0.032, 0.022, 0.12, 8), [0, 1.72, 0]),
          G(new BoxGeometry(0.08, 0.38, 0.018), [0, 1.95, 0]),
          G(new ConeGeometry(0.045, 0.12, 4), [0, 2.18, 0]),
        ],
        [gm.brass, G(new TorusGeometry(0.028, 0.008, 6, 14), [0, 1.7, 0], [PI / 2, 0, 0])],
      ]),
      club: pack([
        [nm.arcaneStaffWood, G(new CylinderGeometry(0.045, 0.026, 0.75, 8), [0, 0.25, 0])],
        [
          gm.darkSteel,
          G(new TorusGeometry(0.046, 0.012, 6, 14), [0, 0.52, 0], [PI / 2, 0, 0]),
          G(new CylinderGeometry(0.05, 0.05, 0.12, 8), [0, 0.58, 0]),
        ],
      ]),
      dagger: pack([
        [nm.rusticWood, G(new CylinderGeometry(0.018, 0.02, 0.15, 6), [0, -0.02, 0])],
        [
          nm.ironTool,
          G(new BoxGeometry(0.09, 0.022, 0.032), [0, 0.065, 0]),
          G(new BoxGeometry(0.032, 0.26, 0.012), [0, 0.2, 0]),
          G(new ConeGeometry(0.018, 0.06, 4), [0, 0.36, 0]),
        ],
      ]),
    },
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
  return {
    hats: {
      straw_hat: instantiate(cached.hats.straw_hat),
      wizard_hat: instantiate(cached.hats.wizard_hat),
      miner_helmet: instantiate(cached.hats.miner_helmet),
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
    },
  };
}

const equip = (items: Partial<PublicEquippedItems>): PublicEquippedItems => ({
  ...EMPTY_PUBLIC_EQUIPMENT,
  ...items,
});

// Diverse human skin tones across white, olive/tan, brown, and black/ebony complexions
const DIVERSE_SKINS: { hex: string; bucket: Appearance["skin"]; hair: Appearance["hair"] }[] = [
  { hex: "#f2d3bd", bucket: "porcelain", hair: "ember" }, // fair / white
  { hex: "#e6be9e", bucket: "porcelain", hair: "ember" }, // warm fair
  { hex: "#d7a279", bucket: "sunlit", hair: "ember" },    // sunlit olive
  { hex: "#c68b59", bucket: "sunlit", hair: "onyx" },     // golden tan
  { hex: "#a96f44", bucket: "umber", hair: "onyx" },      // amber brown
  { hex: "#8c5433", bucket: "umber", hair: "onyx" },      // warm chestnut
  { hex: "#6b3e26", bucket: "umber", hair: "onyx" },      // mahogany / black
  { hex: "#4f2c1c", bucket: "umber", hair: "onyx" },      // deep ebony / black
];

function npcHash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickSkin(id: string) {
  return DIVERSE_SKINS[npcHash(id) % DIVERSE_SKINS.length]!;
}

interface NpcProfile {
  appearance: Appearance;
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

/** Convert any NPC in Clash & Conquer into a rich role-accurate appearance profile */
export function getNpcProfile(npc: NpcState): NpcProfile {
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
    if (nth % 7 === 5) profile.roleGear.hat = "straw_hat";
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
        helmet: "iron_helmet",
        chest: "chest_armor",
        pants: "iron_pants",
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
