// Equipment the hero can wear or hold: shields, helmets, armour over the jerkin, a pack and a potion.
// Each piece is rigid and rides on one bone. Equipped swords reuse the hero's own sword geometry
// (avatar-parts) and only change its materials.
import {
  type BufferGeometry,
  Color,
  CustomBlending,
  CylinderGeometry,
  DoubleSide,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  SphereGeometry,
  TorusGeometry,
  BoxGeometry,
  Vector3,
} from "three";
import { type ItemId } from "@clash/shared";
import { G, PI, TAU, bump, clamp, colorize, merged, mix, type V3 } from "./avatar-geo";
import { nrm, tex } from "./avatar-textures";
import { beam, plate, turned, type PlateRing, type Point } from "./gear-geo";
import { fireBlade, fireFace, forgedTile, gemBlade, ironBlade, ironFace, lightningBlade, lightningFace, planks, stoneBlade, timberTile, woodBlade } from "./gear-textures";

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

// =============================================================================================
// Materials: shared by every avatar (they do not depend on the player's look). All gear geometry
// carries vertex colours, like the rest of the hero.
// =============================================================================================
type Surface = Parameters<typeof tex>[0];
const std = (color: string, surface: Surface | null, roughness: number, extra: object = {}) =>
  new MeshStandardMaterial({ color, roughness, vertexColors: true, ...(surface ? { map: tex(surface), normalMap: nrm(surface) } : {}), ...extra });

// Light mirrored by glass is added in full, however clear the glass is; only what lies behind it is dimmed.
const GLASS = { transparent: true, opacity: 0.16, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor };

let MATS: ReturnType<typeof makeMats> | null = null;
function makeMats() {
  const iron = forgedTile(), smithed = (hex: string, gain: number) => {
    const m = iron.clone();
    m.color.set(hex).multiplyScalar(gain);
    return m;
  };
  const cork = std("#a07a52", "leather", 0.9);
  for (const slot of ["map", "normalMap"] as const) {
    const fine = cork[slot] = cork[slot]!.clone();
    fine.repeat.setScalar(34);
    fine.needsUpdate = true;
  }
  return {
    iron,
    paleIron: smithed("#c6d0de", 2.3),
    oldBrass: smithed("#cf9a55", 3.4),
    timber: timberTile(),
    planks: planks(),
    ironFace: ironFace(), fireFace: fireFace(), lightningFace: lightningFace(),
    ironBlade: ironBlade(), fireBlade: fireBlade(), lightningBlade: lightningBlade(), gemBlade: gemBlade(), stoneBlade: stoneBlade(), woodBlade: woodBlade(),
    steel: std("#b8bec6", "metal", 0.3, { metalness: 0.9 }),
    darkSteel: std("#7d848c", "metal", 0.42, { metalness: 0.85 }),
    brass: std("#b48a48", "metal", 0.32, { metalness: 0.92 }),
    wrap: std("#4a3020", "leather", 0.6),
    leather: std("#6e4527", "leather", 0.62),
    tan: std("#8a5a34", "leather", 0.6),
    red: std("#8f2a2a", "wool", 0.9),
    cork,
    crust: std("#b8752f", "leather", 0.86),
    glass: std("#0c120f", null, 0.1, GLASS),
  };
}
export type GearMats = ReturnType<typeof makeMats>;
export const gearMats = () => (MATS ??= makeMats());

/**
 * Potion in a bottle, or stew in a bowl: it takes the element's colour, stays level however the vessel is tilted, and
 * lets the sky shine through. `fill` is the inside of the vessel along its own y axis: bottom, top, radius and the share
 * of it that is full. An `open` one never holds more than up to its lowest edge. `userData.left.value` is how much is left, from 1 to 0.
 */
export function tonicMaterial(color: string, fill: [number, number, number, number], open = false) {
  const m = std(color, null, 0.12, { emissive: new Color(color), emissiveIntensity: 0.12, side: DoubleSide });
  m.userData.left = { value: 1 };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uFill = { value: fill };
    shader.uniforms.uLeft = m.userData.left;
    shader.uniforms.uOpen = { value: open };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform vec4 uFill;\nuniform float uLeft;\nuniform bool uOpen;\nvarying float vOver;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        // how high each axis of the vessel points, and with it the lowest and highest place inside
        vec3 rise = vec3(modelMatrix[0].y, modelMatrix[1].y, modelMatrix[2].y);
        vec2 ends = rise.y * uFill.xy;
        float lean = length(rise.xz) * uFill.z;
        float level = mix(min(ends.x, ends.y) - lean, max(ends.x, ends.y) + lean, uFill.w * uLeft);
        vOver = dot(rise, position) - (uOpen ? min(level, ends.y - lean) : level);`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vOver;")
      .replace("#include <clipping_planes_fragment>", "if (vOver > 0.0) discard;")
      // cut open, the far wall shows: that is the surface of the potion, lying flat
      .replace("#include <normal_fragment_maps>", "if (!gl_FrontFacing) normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);")
      .replace("#include <opaque_fragment>", `
        float deep = gl_FrontFacing ? exp(vOver * 26.0) : 1.0;
        #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_PMREM)
          vec3 through = transformDirectionByInverseViewMatrix(refract(-geometryViewDir, normal, 0.75), viewMatrix);
          outgoingLight += diffuseColor.rgb * textureLod(envMap, envMapRotation * through, 2.0).rgb * envMapIntensity * (0.25 + 0.9 * deep);
        #endif
        outgoingLight *= (0.4 + 0.6 * deep) * (gl_FrontFacing ? 0.55 + 0.45 * abs(dot(normal, geometryViewDir)) + 0.8 * smoothstep(-0.0016, -0.0004, vOver) : 0.66);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "tonic";
  return m;
}

// [blade, hilt, grip] materials for each sword the inventory knows
export const SWORDS = ["wooden_sword", "stone_sword", "sword", "gem_sword", "fire_sword", "lightning_sword"] as const;
export type SwordId = (typeof SWORDS)[number];
export const isSword = (id: ItemId | null | undefined): id is SwordId => !!id && (SWORDS as readonly string[]).includes(id);
export function swordMaterials(id: SwordId): [MeshStandardMaterial, MeshStandardMaterial, MeshStandardMaterial] {
  const m = gearMats();
  switch (id) {
    case "wooden_sword": return [m.woodBlade, m.timber, m.leather];
    case "stone_sword": return [m.stoneBlade, m.timber, m.wrap];
    case "gem_sword": return [m.gemBlade, m.oldBrass, m.wrap];
    case "fire_sword": return [m.fireBlade, m.iron, m.wrap];
    case "lightning_sword": return [m.lightningBlade, m.paleIron, m.wrap];
    default: return [m.ironBlade, m.oldBrass, m.wrap];
  }
}

// =============================================================================================
// Geometry
// =============================================================================================
// Shields are built facing +z with the grip at the origin; the rig turns them to face outward.
const heaterWidth = (y: number) => 0.18 * (1 - clamp((0.05 - y) / 0.32) ** 2.1);
const heaterSide: Point[] = Array.from({ length: 13 }, (_, i) => { const y = mix(0.2, -0.27, i / 12); return [heaterWidth(y), y]; });
export const HEATER: Point[] = [
  [0, 0.23], [-0.06, 0.23], [-0.12, 0.23], [-0.169, 0.23], [-0.177, 0.227], [-0.18, 0.219],
  ...heaterSide.map(([x, y]): Point => [-x, y]), ...heaterSide.slice(0, -1).reverse(),
  [0.18, 0.219], [0.177, 0.227], [0.169, 0.23], [0.12, 0.23], [0.06, 0.23],
];
export const ROUND: Point[] = Array.from({ length: 40 }, (_, i) => [Math.cos(i / 40 * TAU) * 0.24, Math.sin(i / 40 * TAU) * 0.24]);
/** plates are not flat: the heater wraps round the body, the round shield is a shallow dish */
export const heaterBend = (x: number, _y: number) => -1.1 * x * x;
export const roundBend = (x: number, y: number) => -0.4 * (x * x + y * y);
type Bend = typeof roundBend;

// a band folded over the edge, bevelled and worn bright along its corners
const RIM: PlateRing[] = [
  [0.021, -0.006, 0.4], [0.0195, -0.0095, 1.5], [0.0195, -0.0095, 0.95], [0.0045, -0.0105, 0.95], [0.0045, -0.0105, 1.6], [0, -0.0065, 1.6], [0, -0.0065, 0.9],
  [0, 0.0065, 0.9], [0, 0.0065, 1.6], [0.0045, 0.0105, 1.6], [0.0045, 0.0105, 0.95], [0.0195, 0.0095, 0.95], [0.0195, 0.0095, 1.5], [0.021, 0.006, 0.4],
];
/** a hammered nail head lying on the plate; `out` -1 puts it on the back */
export const nail = (x: number, y: number, z: number, r = 0.005, out = 1) =>
  G(turned([[r, 0], [r * 0.9, r * 0.4], [r * 0.5, r * 0.75], [0, r * 0.85]], 7), [x, y, z], [out * PI / 2, 0, 0], [1, 1, 1], 1.35);
const nails = (outline: Point[], bend: Bend, every: number) =>
  outline.filter((_, i) => i % every === 0).map(([x, y]) => [x * 0.945, y * 0.945] as const).map(([x, y]) => nail(x, y, 0.0095 + bend(x, y)));
/** a strap across the plate that follows its curve */
export const across = (from: Point, to: Point, bend: Bend, z: number, width: number, depth: number, n = 6) =>
  beam(Array.from({ length: n + 1 }, (_, i) => { const x = mix(from[0], to[0], i / n), y = mix(from[1], to[1], i / n); return v3(x, y, z + bend(x, y)); }), width, depth, v3(0, 0, 1));

let SHIELDS: ReturnType<typeof makeShields> | null = null;
function makeShields() {
  const FRONT: PlateRing[] = [[0.012, 0.0065, 0.55], [0.012, 0.0065, 1, 0.86], [0.012, 0.0065, 1, 0.45], [0.012, 0.0065, 1, 0]],
    // sunk a little towards the middle, where a first-person lining lies over it
    BACK: PlateRing[] = [[0.012, -0.002, 0.8, 0], [0.012, -0.002, 0.8, 0.5], [0.012, -0.006, 0.6]];
  const boss = (r: number, z: number) => G(turned([[r * 1.5, 0], [r * 1.48, 0.003], [r * 1.05, 0.003], [r, 0.006], [r * 0.82, r * 0.42], [r * 0.45, r * 0.62], [0, r * 0.68]], 16), [0, 0, z], [PI / 2, 0, 0]);
  // the back belongs to the rim: an emblem glows on the front only
  const heaterRim = merged([plate(HEATER, RIM, heaterBend), plate(HEATER, BACK, heaterBend), ...nails(HEATER, heaterBend, 3)]);
  return {
    round: merged([plate(ROUND, BACK, roundBend), plate(ROUND, FRONT, roundBend)]),
    roundTrim: merged([
      plate(ROUND, RIM, roundBend), ...nails(ROUND, roundBend, 4), boss(0.052, 0.006),
      ...[-0.115, 0.115].map((y) => across([-0.2, y], [0.2, y], roundBend, 0.0075, 0.02, 0.005)),
      ...[-0.115, 0.115].flatMap((y) => [-0.15, -0.05, 0.05, 0.15].map((x) => nail(x, y, 0.0095 + roundBend(x, y), 0.004))),
    ]),
    heater: plate(HEATER, FRONT, heaterBend, (x, y) => [(x + 0.19) / 0.38, (y + 0.28) / 0.52]),
    heaterRim,
    heaterCross: merged([
      heaterRim, across([0, -0.245], [0, 0.215], heaterBend, 0.0085, 0.034, 0.006), across([-0.165, 0.075], [0.165, 0.075], heaterBend, 0.0085, 0.034, 0.006),
      boss(0.032, 0.0115).translate(0, 0.075, 0),
    ]),
  };
}

export function shieldLooks(): Record<string, [BufferGeometry, MeshStandardMaterial][]> {
  const s = (SHIELDS ??= makeShields()), m = gearMats();
  return {
    wooden_shield: [[s.round, m.planks], [s.roundTrim, m.iron]],
    iron_shield: [[s.heater, m.ironFace], [s.heaterCross, m.iron]],
    fire_shield: [[s.heater, m.fireFace], [s.heaterRim, m.iron]],
    lightning_shield: [[s.heater, m.lightningFace], [s.heaterRim, m.paleIron]],
  };
}

// Helmets in head space: skull rx 0.0775 m (~0.088 m with hair), rz 0.097 m (~0.110 m with hair), brow y 0.15 m, crown top y 0.238 m.
let HELMETS: { leather: BufferGeometry; iron: BufferGeometry; ironTrim: BufferGeometry } | null = null;
export function helmetParts() {
  if (HELMETS) return HELMETS;
  const C: V3 = [0, 0.142, -0.007], TILT: V3 = [-0.12, 0, 0], SHAPE: V3 = [1, 1, 1.2];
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
    colorize(cap(0.094, 0.5), (_x, y) => (y > 0.2 ? 1 : 0.85)),
    // stitched seams over the crown and a rolled edge
    ...[0, PI / 2].map((a) => G(new TorusGeometry(0.0952, 0.0024, 6, 40, PI), C, [TILT[0], a, 0], SHAPE, 0.7)),
    colorize(rim(0.094, 0.5, 0.0045), 0.8),
  ]);
  const iron = merged([
    cap(0.097, 0.52),
    G(new BoxGeometry(0.014, 0.044, 0.008), [0, 0.122, 0.115], [-0.08, 0, 0]),
  ]);
  const ironTrim = merged([
    colorize(rim(0.097, 0.52, 0.005)),
    // the ridge follows the dome from brow to nape
    G(new TorusGeometry(0.098, 0.0045, 6, 36, PI), C, [TILT[0], PI / 2, 0], [SHAPE[2], 1, 1]),
  ]);
  // snug oval fit hugging the skull and hair cleanly
  for (const g of [leather, iron, ironTrim]) g.translate(-C[0], -C[1], -C[2]).scale(0.95, 1.03, 0.99).translate(C[0], C[1] - 0.002, C[2]);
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

// A leather pack for the back, in chest space; and the flask in the pictures of the bag.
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

let FLASK: { glass: BufferGeometry; tonic: BufferGeometry; cork: BufferGeometry } | null = null;
export function flaskParts() {
  return (FLASK ??= {
    glass: turned([[0.001, -0.044], [0.022, -0.044], [0.028, -0.04], [0.041, -0.022], [0.046, -0.002], [0.042, 0.016], [0.028, 0.03], [0.016, 0.038], [0.0135, 0.05], [0.0135, 0.07], [0.0185, 0.073], [0.0185, 0.078], [0.013, 0.08]], 16),
    // filled to the shoulder; the last rings are the meniscus and the level surface
    tonic: turned([[0.001, -0.04, 0.4], [0.021, -0.039, 0.4], [0.037, -0.021, 0.6], [0.0425, -0.002, 0.9], [0.0395, 0.014, 1.15], [0.0395, 0.014, 1.5], [0.036, 0.0125, 1.3], [0, 0.0125, 1.2]], 14),
    cork: turned([[0.0115, 0.066, 0.7], [0.0125, 0.08, 1], [0.0145, 0.094, 1], [0.0145, 0.094, 1.15], [0, 0.095, 1.15]], 10),
  });
}
