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
  isCastleGuardian,
  type Appearance,
  type NpcState,
  type PublicEquippedItems,
} from "@clash/shared";
import { G, PI, merged } from "./avatar-geo";
import type { GearMats } from "./avatar-gear";

export interface RoleGear {
  hat?: "straw_hat" | "wizard_hat" | "miner_helmet";
  tool?:
    | "hoe"
    | "hammer"
    | "pickaxe"
    | "staff"
    | "healing_staff"
    | "spear"
    | "club"
    | "dagger";
  apron?: "smith_apron" | "convict_rags";
  shackle?: boolean;
  skeleton?: boolean;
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
  tools: Record<"hoe" | "hammer" | "pickaxe" | "staff" | "healing_staff" | "spear" | "club" | "dagger", GearPartSpec[]>;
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

/** Convert any NPC in Clash & Conquer into a rich role-accurate appearance profile */
export function getNpcProfile(npc: NpcState): {
  appearance: Appearance;
  equipment: PublicEquippedItems;
  roleGear: RoleGear;
} {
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
        showCape: true,
        showTabard: true,
        showScabbard: true,
      },
    };
  }

  const guardTier = npc.tier ?? 1;

  switch (npc.job) {
    case "farmer":
      return {
        appearance: {
          skin: npc.id.includes("tomas") ? "umber" : "sunlit",
          hair: "ember",
          cape: "forest",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "leather_pants",
        }),
        roleGear: {
          hat: "straw_hat",
          tool: "hoe",
          showCape: false,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "smith":
      return {
        appearance: {
          skin: "umber",
          hair: "onyx",
          cape: "crimson",
        },
        equipment: equip({
          pants: "leather_pants",
        }),
        roleGear: {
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
          skin: "porcelain",
          hair: "silver",
          cape: "azure",
        },
        equipment: equip({
          chest: "leather_tunic",
          back: "leather_satchel",
        }),
        roleGear: {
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
          skin: npc.id.includes("sol") ? "sunlit" : "porcelain",
          hair: "onyx",
          cape: "azure",
        },
        equipment: equip({
          chest: "leather_tunic",
          back: "royal_pack",
        }),
        roleGear: {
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
          skin: npc.id.includes("voss") ? "umber" : "sunlit",
          hair: "ember",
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
          showCape: true,
          showTabard: true,
          showScabbard: true,
        },
      };

    case "merchant":
      return {
        appearance: {
          skin: "sunlit",
          hair: npc.id.includes("finn") ? "onyx" : "ember",
          cape: "crimson",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "leather_pants",
          back: "explorer_pack",
        }),
        roleGear: {
          showCape: true,
          showTabard: false,
          showScabbard: false,
        },
      };

    case "miner":
      return {
        appearance: {
          skin: "umber",
          hair: "ember",
          cape: "azure",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "iron_pants",
        }),
        roleGear: {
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
          skin: "porcelain",
          hair: "silver",
          cape: "forest",
        },
        equipment: equip({
          chest: "leather_tunic",
          back: "leather_satchel",
        }),
        roleGear: {
          tool: "healing_staff",
          showCape: true,
          showTabard: true,
          showScabbard: false,
        },
      };

    case "criminal":
      return {
        appearance: {
          skin: "umber",
          hair: "onyx",
          cape: "crimson",
        },
        equipment: equip({
          chest: "leather_tunic",
          pants: "leather_pants",
        }),
        roleGear: {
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
          skin: "umber",
          hair: "onyx",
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
          tool: guardTier >= 3 ? "spear" : guardTier === 1 ? "club" : undefined,
          showCape: guardTier >= 2,
          showTabard: true,
          showScabbard: guardTier >= 2,
        },
      };

    default:
      return {
        appearance: { skin: "sunlit", hair: "ember", cape: "azure" },
        equipment: equip({ chest: "leather_tunic" }),
        roleGear: {},
      };
  }
}
