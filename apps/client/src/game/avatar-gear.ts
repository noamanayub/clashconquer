// Equipment the hero can wear or hold: shields, helmets, armour over the jerkin, a pack and a potion.
// Each piece is rigid and rides on one bone. Equipped swords reuse the hero's own sword geometry
// (avatar-parts) and only change its materials.
import {
  type BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  BoxGeometry,
  Vector3,
} from "three";
import { ELEMENT_COLORS, type ItemId } from "@clash/shared";
import { G, PI, bump, clamp, colorize, merged, mix, smoothPath, tube, type V3 } from "./avatar-geo";
import { nrm, tex } from "./avatar-textures";

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

// =============================================================================================
// Materials: shared by every avatar (they do not depend on the player's look). All gear geometry
// carries vertex colours, like the rest of the hero.
// =============================================================================================
type Surface = Parameters<typeof tex>[0];
const std = (color: string, surface: Surface | null, roughness: number, extra: object = {}) =>
  new MeshStandardMaterial({ color, roughness, vertexColors: true, ...(surface ? { map: tex(surface), normalMap: nrm(surface) } : {}), ...extra });
const glow = (color: string, intensity: number, metalness = 0.6) =>
  std(color, "metal", 0.28, { metalness, emissive: new Color(color), emissiveIntensity: intensity });

let MATS: ReturnType<typeof makeMats> | null = null;
function makeMats() {
  return {
    wood: std("#946238", "leather", 0.8),
    darkWood: std("#5e3c22", "leather", 0.82),
    stone: std("#8b9189", "leather", 0.92),
    steel: std("#b8bec6", "metal", 0.3, { metalness: 0.9 }),
    darkSteel: std("#7d848c", "metal", 0.42, { metalness: 0.85 }),
    brass: std("#b48a48", "metal", 0.32, { metalness: 0.92 }),
    blade: std("#cfd4dc", "metal", 0.2, { metalness: 0.96 }),
    wrap: std("#3b2a1f", "wrap", 0.72),
    gem: glow("#3be8b0", 0.9, 0.35),
    fire: glow(ELEMENT_COLORS.fire, 0.45),
    lightning: glow(ELEMENT_COLORS.lightning, 0.45),
    leather: std("#6e4527", "leather", 0.62),
    tan: std("#8a5a34", "leather", 0.6),
    red: std("#8f2a2a", "wool", 0.9),
    cork: std("#a07a52", "leather", 0.9),
    glass: std("#ffffff", null, 0.12, { transparent: true, opacity: 0.55, metalness: 0.1 }),
  };
}
export type GearMats = ReturnType<typeof makeMats>;
export const gearMats = () => (MATS ??= makeMats());

/** the potion inside the flask takes the potion's element colour */
export function tonicMaterial() {
  return std("#be343b", null, 0.2, { emissive: new Color("#be343b"), emissiveIntensity: 0.25 });
}

// [blade, hilt, grip] materials for each sword the inventory knows
export const SWORDS = ["wooden_sword", "stone_sword", "sword", "gem_sword", "fire_sword", "lightning_sword"] as const;
export type SwordId = (typeof SWORDS)[number];
export const isSword = (id: ItemId | null | undefined): id is SwordId => !!id && (SWORDS as readonly string[]).includes(id);
export function swordMaterials(id: SwordId): [MeshStandardMaterial, MeshStandardMaterial, MeshStandardMaterial] {
  const m = gearMats();
  switch (id) {
    case "wooden_sword": return [m.wood, m.darkWood, m.leather];
    case "stone_sword": return [m.stone, m.darkWood, m.wrap];
    case "gem_sword": return [m.gem, m.brass, m.wrap];
    case "fire_sword": return [m.fire, m.darkSteel, m.wrap];
    case "lightning_sword": return [m.lightning, m.steel, m.wrap];
    default: return [m.blade, m.brass, m.wrap];
  }
}

// =============================================================================================
// Geometry
// =============================================================================================
/** a closed outline extruded along z, centred on z = 0 */
function slab(outline: [number, number][], depth: number, bevel: number) {
  const shape = new Shape();
  outline.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  const geo = new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 12 });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

// Shields are built facing +z with the grip at the origin; the rig turns them to face outward.
export interface ShieldParts { face: BufferGeometry; trim: BufferGeometry }
let SHIELDS: { round: ShieldParts; heater: ShieldParts } | null = null;
export function shieldParts() {
  if (SHIELDS) return SHIELDS;
  const R = 0.24;
  // round shield: vertical planks with dark seams, an iron rim and a domed boss
  const disc = G(new CylinderGeometry(R, R, 0.022, 40, 1), [0, 0, 0], [PI / 2, 0, 0]);
  colorize(disc, (x, _y, z) => {
    const seam = bump(((x + R) % 0.08) - 0.04, 0.004);
    return (0.92 + 0.08 * Math.sin(x * 31)) * (1 - 0.5 * seam) * (z < 0 ? 0.75 : 1);
  });
  // heater shield: flat top, sides drawing in to a point
  const heater: [number, number][] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, y = mix(0.23, -0.27, t), w = 0.18 * Math.sqrt(Math.max(0, 1 - Math.max(0, (0.05 - y) / 0.32) ** 2.2));
    heater.push([w, y]);
  }
  const outline = [...heater, ...heater.slice(0, -1).reverse().map(([x, y]) => [-x, y] as [number, number])];
  const plate = slab(outline, 0.018, 0.006);
  colorize(plate, (x, y) => 0.88 + 0.12 * clamp(1 - Math.hypot(x / 0.18, (y + 0.02) / 0.25)));
  return (SHIELDS = {
    round: {
      face: disc,
      trim: merged([
        G(new TorusGeometry(R, 0.012, 8, 48)),
        G(new SphereGeometry(0.055, 16, 10, 0, PI * 2, 0, PI / 2), [0, 0, 0.011], [PI / 2, 0, 0], [1, 0.55, 1]),
        ...[-1, 1].map((s) => G(new BoxGeometry(0.42, 0.018, 0.006), [0, s * 0.09, 0.013])),
      ]),
    },
    heater: {
      face: plate,
      trim: merged([
        G(new BoxGeometry(0.04, 0.44, 0.012), [0, -0.02, 0.016]),
        G(new BoxGeometry(0.3, 0.04, 0.012), [0, 0.09, 0.016]),
        G(new SphereGeometry(0.04, 14, 8, 0, PI * 2, 0, PI / 2), [0, 0.09, 0.02], [PI / 2, 0, 0], [1, 0.6, 1]),
      ]),
    },
  });
}

export function shieldLooks(): Record<string, [BufferGeometry, MeshStandardMaterial][]> {
  const { round, heater } = shieldParts(), mats = gearMats();
  return {
    wooden_shield: [[round.face, mats.wood], [round.trim, mats.darkSteel]],
    iron_shield: [[heater.face, mats.steel], [heater.trim, mats.brass]],
    fire_shield: [[heater.face, mats.fire], [heater.trim, mats.darkSteel]],
    lightning_shield: [[heater.face, mats.lightning], [heater.trim, mats.steel]],
  };
}

const shieldInteriors = new Map<boolean, ReturnType<typeof buildShieldInterior>>();
function buildShieldInterior(round: boolean) {
  const { face } = round ? shieldParts().round : shieldParts().heater;
  const lining = face.clone().scale(0.94, 0.94, 0.34).translate(0, 0, -0.013);
  const braces = [], straps = [], rivets = [];
  for (const y of [-0.11, 0.11]) {
    braces.push(G(new BoxGeometry(round ? 0.32 : 0.25, 0.025, 0.012), [0, y, -0.019]));
  }
  for (const [x, depth, width] of [[-0.07, 0.057, 0.016], [0.076, 0.083, 0.019]]) {
    const path = [-1, -0.78, -0.45, 0, 0.45, 0.78, 1].map((t) =>
      v3(x, t * 0.12, -0.028 - depth * (1 - Math.abs(t) ** 3)));
    straps.push(tube(smoothPath(path, 3), {
      seg: 8, up: v3(1, 0, 0), uRep: 2, vRep: 5, radius: () => [width, 0.005],
    }));
    for (const y of [-0.112, 0.112]) {
      rivets.push(G(new SphereGeometry(0.006, 12, 8), [x, y, -0.038], [0, 0, 0], [1, 1, 0.52]));
    }
  }
  return { lining, braces: merged(braces), straps: merged(straps), rivets: merged(rivets) };
}

export function shieldInterior(round: boolean) {
  const cached = shieldInteriors.get(round);
  if (cached) return cached;
  const interior = buildShieldInterior(round);
  shieldInteriors.set(round, interior);
  return interior;
}

// Helmets in head space: the skull is centred near y 0.13, the brow sits at y 0.15.
let HELMETS: { leather: BufferGeometry; iron: BufferGeometry; ironTrim: BufferGeometry } | null = null;
export function helmetParts() {
  if (HELMETS) return HELMETS;
  const C: V3 = [0, 0.135, -0.008], TILT: V3 = [-0.16, 0, 0], SHAPE: V3 = [1, 1, 1.17];
  const cap = (r: number, cut: number) => G(new SphereGeometry(r, 28, 16, 0, PI * 2, 0, PI * cut), C, TILT, SHAPE);
  // the rim follows the cap's lower edge
  const rim = (r: number, cut: number, k: number) => {
    const y = Math.cos(PI * cut) * r, w = Math.sin(PI * cut) * r;
    const ring = G(new TorusGeometry(w, k, 8, 48), [0, y, 0], [PI / 2, 0, 0], [1, SHAPE[2] / SHAPE[0], 1]);
    ring.scale(1, SHAPE[1], 1);
    ring.rotateX(TILT[0]);
    return ring.translate(...C);
  };
  const leather = merged([
    colorize(cap(0.122, 0.52), (_x, y) => (y > 0.2 ? 1 : 0.85)),
    // stitched seams over the crown and a rolled edge
    ...[0, PI / 2].map((a) => G(new TorusGeometry(0.1235, 0.003, 6, 40, PI), C, [TILT[0], a, 0], SHAPE, 0.7)),
    colorize(rim(0.122, 0.52, 0.006), 0.8),
  ]);
  const iron = merged([
    cap(0.126, 0.55),
    G(new BoxGeometry(0.02, 0.055, 0.01), [0, 0.118, 0.147], [-0.1, 0, 0]),
  ]);
  const ironTrim = merged([
    colorize(rim(0.126, 0.55, 0.007)),
    G(new BoxGeometry(0.014, 0.012, 0.27), [0, 0.258, -0.012], [-0.16, 0, 0]),
  ]);
  return (HELMETS = { leather, iron, ironTrim });
}

// Armour over the jerkin, in chest space (the chest bone sits at the waist; the jerkin runs up to
// y ~0.5 and the cowl covers it above ~0.35). Thigh pieces are in thigh space.
/** an open shell following a [height, half-width] profile, `depth` times as deep as it is wide */
function shell(profile: [number, number][], depth: number, seg = 36) {
  const from = profile[0][0], to = profile[profile.length - 1][0];
  const geo = new CylinderGeometry(1, 1, to - from, seg, 16, true);
  geo.translate(0, (from + to) / 2, 0);
  const p = geo.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    let k = 0;
    while (k < profile.length - 2 && profile[k + 1][0] < y) k++;
    const [y0, r0] = profile[k], [y1, r1] = profile[k + 1], r = mix(r0, r1, clamp((y - y0) / (y1 - y0)));
    p.setXYZ(i, p.getX(i) * r, y, p.getZ(i) * r * depth + 0.004);
  }
  geo.computeVertexNormals();
  return colorize(geo);
}
let ARMOR: ReturnType<typeof makeArmor> | null = null;
function makeArmor() {
  // breastplate: flares over the hips, pinches at the waist, swells over the chest
  const plate = shell([[0.09, 0.186], [0.14, 0.177], [0.22, 0.184], [0.3, 0.197], [0.37, 0.196]], 0.7);
  // a raised ridge down the breastbone and darker edges
  colorize(plate, (x, y, z) => (z > 0 ? 1 + 0.25 * bump(x, 0.02) : 0.85) * (1 - 0.25 * bump(y - 0.09, 0.02)));
  const tunic = shell([[0.05, 0.19], [0.1, 0.182], [0.16, 0.179], [0.26, 0.188], [0.37, 0.195]], 0.71);
  colorize(tunic, (x, y, z) => (z > 0 && Math.abs(x) < 0.012 ? 0.6 : 1) * (1 - 0.2 * bump(y - 0.05, 0.02)));
  const coat = shell([[0.04, 0.193], [0.1, 0.183], [0.16, 0.18], [0.26, 0.189], [0.37, 0.196]], 0.71);
  colorize(coat, (_x, y) => 1 - 0.3 * bump(y - 0.04, 0.02));
  const ring = (y: number, r: number, d: number, k = 0.008) => G(new TorusGeometry(r, k, 6, 40), [0, y, 0.004], [PI / 2, 0, 0], [1, d, 1]);
  // laces up the front of the tunic
  const laces = Array.from({ length: 5 }, (_, i) => {
    const y = 0.12 + i * 0.05;
    return G(new BoxGeometry(0.04, 0.005, 0.005), [0, y, (y < 0.16 ? 0.18 : mix(0.179, 0.195, (y - 0.16) / 0.21)) * 0.71 + 0.009], [0, 0, i % 2 ? 0.5 : -0.5]);
  });
  const greave = G(new CylinderGeometry(0.094, 0.076, 0.3, 20, 3, true), [0, -0.21, 0.004], [0, 0, 0], [1, 1, 1.14]);
  colorize(greave, (_x, y, z) => (z > 0 ? 1 : 0.85) * (1 - 0.25 * bump(y + 0.06, 0.015) - 0.25 * bump(y + 0.36, 0.015)));
  return {
    cuirass: plate,
    cuirassTrim: merged([ring(0.092, 0.187, 0.7), ring(0.365, 0.197, 0.7), G(new BoxGeometry(0.03, 0.012, 0.012), [0, 0.3, 0.142])]),
    tunic: merged([tunic, ...laces]),
    tunicTrim: ring(0.055, 0.19, 0.71, 0.007),
    coat,
    coatTrim: merged([ring(0.042, 0.193, 0.71, 0.009), ring(0.3, 0.193, 0.71, 0.011)]),
    greave,
    kneeCop: G(new SphereGeometry(0.05, 16, 10, 0, PI * 2, 0, PI / 2), [0, -0.005, 0.06], [PI / 2, 0, 0], [1, 0.5, 1.1]),
  };
}
export const armorParts = () => (ARMOR ??= makeArmor());

// A leather pack for the back, in chest space; and a flask for the off hand, upright in hand space.
let BAG: { body: BufferGeometry; trim: BufferGeometry } | null = null;
export function bagParts() {
  if (BAG) return BAG;
  return (BAG = {
    body: merged([
      G(new BoxGeometry(0.28, 0.3, 0.12, 2, 2, 2), [0, 0, 0]),
      G(new BoxGeometry(0.29, 0.11, 0.13), [0, 0.12, -0.004], [0, 0, 0], [1, 1, 1], 0.85), // flap
      G(new BoxGeometry(0.2, 0.12, 0.04), [0, -0.05, -0.075], [0, 0, 0], [1, 1, 1], 0.9), // front pocket
    ]),
    trim: merged([
      G(new BoxGeometry(0.045, 0.045, 0.016), [0, 0.07, -0.072]),
      ...[-1, 1].map((s) => G(new BoxGeometry(0.03, 0.32, 0.012), [s * 0.09, 0, 0.065], [0, 0, 0], [1, 1, 1], 0.6)),
    ]),
  });
}

const PACK_PROXIES: [V3, number][] = [[[-0.07, 0.12, -0.235], 0.1], [[0.07, 0.12, -0.235], 0.1], [[-0.07, 0.28, -0.235], 0.1], [[0.07, 0.28, -0.235], 0.1]];
/** spheres (in chest space) the cape drapes over when something is carried on the back */
export const packProxies = () => PACK_PROXIES;

let FLASK: { glass: BufferGeometry; tonic: BufferGeometry; cork: BufferGeometry } | null = null;
export function flaskParts() {
  if (FLASK) return FLASK;
  const neck = [v3(0, 0.035, 0), v3(0, 0.075, 0)];
  return (FLASK = {
    glass: merged([
      G(new SphereGeometry(0.046, 18, 12), [0, 0, 0], [0, 0, 0], [1, 0.95, 1]),
      tube(neck, { seg: 12, radius: (t) => [mix(0.016, 0.013, t), mix(0.016, 0.013, t)], caps: false }),
    ]),
    tonic: G(new SphereGeometry(0.041, 16, 10, 0, PI * 2, PI * 0.3, PI * 0.7)),
    cork: G(new CylinderGeometry(0.014, 0.012, 0.022, 10), [0, 0.083, 0]),
  });
}
