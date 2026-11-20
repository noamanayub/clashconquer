import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  Bone,
  type BufferGeometry,
  Color,
  Euler,
  type ColorRepresentation,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Vector2,
  Vector3,
} from "three";
import {
  CAPE_COLORS,
  DRINK_TIME_MS,
  ELEMENT_COLORS,
  HAIR_COLORS,
  ITEM_DEFINITIONS,
  SKIN_COLORS,
  isArtisanGear,
  isPotion,
  isShield,
  weaponAbility,
  type Appearance,
  type PublicEquippedItems,
} from "@clash/shared";
import { ATTACK_TIME, REACH_TIME, combat, reach } from "./doors";
import { seated } from "./seats";
import { SCALE, gait, gaitPhaseDistance } from "./gait";
import { HIP_X, SHOULDER_X, body, type BodyMat } from "./avatar-body";
import { Cloth } from "./avatar-cloth";
import { PI, mix, type V3 } from "./avatar-geo";
import { armorParts, bagParts, flaskParts, gearMats, helmetParts, isSword, packProxies, shieldParts, swordMaterials, tonicMaterial, type SwordId } from "./avatar-gear";
import { EYE, eyeTexture, faceTexture, headParts } from "./avatar-head";
import { SHEATH, hands, shoes, sword } from "./avatar-parts";
import { canvasTexture, capeTexture, nrm, sharedTexture, strandTexture, tex } from "./avatar-textures";
import { buildNpcGear, type RoleGear } from "./npc-gear";
import { createGearModel } from "./GearModel";

export type { RoleGear };
export type AnimationName = "Idle" | "Walk" | "Run" | "Jump" | "Dodge" | "Punch" | "Kick" | "Block" | "Hit" | "KO" | "Victory";
export interface NpcAvatarPose {
  sitting: boolean;
  cheer: number;
  punch: number;
  leftPunch: boolean;
  recovery?: "bandaging" | "drinking";
}

export interface AvatarProps {
  appearance: Appearance;
  equipment?: PublicEquippedItems;
  animation?: AnimationName;
  animated?: boolean;
  reaching?: boolean;
  roleGear?: RoleGear;
  npcPose?: RefObject<NpcAvatarPose>;
}

// =============================================================================================
// Procedural hero & NPC avatar. Geometry lives in the avatar-* modules (head, skinned body and clothes,
// hands, shoes, sword); this file dresses them in materials, hangs them on the skeleton and animates it.
// The cape, cowl, scarf and tabard take the player's chosen "cape" colour.
// =============================================================================================

// ---- materials (cached per look) ----
const IRIS: Record<Appearance["skin"], string> = { sunlit: "#6a4526", umber: "#4a2f1c", porcelain: "#4f7fa8" };
type MatKey =
  | BodyMat
  | "face" | "flesh" | "eye" | "brow" | "scalp" | "hairCard"
  | "shoe" | "sole" | "blade" | "brass" | "grip" | "scabbard"
  | "cape";
type Mats = Record<MatKey, MeshStandardMaterial>;
type Surface = Parameters<typeof tex>[0];
const matCache = new Map<string, Mats>();

function getMats(a: Appearance, skeleton = false): Mats {
  const key = `${a.cape}|${a.hair}|${a.skin}|${skeleton}`;
  let m = matCache.get(key);
  if (m) return m;
  const skinHex = skeleton ? "#ded5be" : SKIN_COLORS[a.skin],
    hairHex = skeleton ? "#2b2623" : HAIR_COLORS[a.hair],
    capeHex = skeleton ? "#2b2623" : CAPE_COLORS[a.cape],
    // every avatar geometry carries vertex colours (seams, wear, contact shading)
    std = (color: ColorRepresentation, surface: Surface | null, roughness: number, extra: object = {}) =>
      new MeshStandardMaterial({ color, roughness, vertexColors: true, ...(surface ? { map: tex(surface), normalMap: nrm(surface) } : {}), ...extra }),
    skin = (extra: object = {}) =>
      new MeshPhysicalMaterial({
        color: skinHex,
        map: tex("skin"),
        normalMap: nrm("skin"),
        normalScale: new Vector2(0.45, 0.45),
        roughness: 0.56,
        sheen: 0.35,
        sheenRoughness: 0.45,
        sheenColor: new Color(skinHex).lerp(new Color("#ff9d7a"), 0.4),
        emissive: skinHex,
        emissiveIntensity: 0.04,
        vertexColors: true,
        ...extra,
      }),
    hair = (card: boolean) =>
      new MeshPhysicalMaterial({
        color: hairHex,
        map: strandTexture(card, card ? 2 : 1),
        alphaTest: 0.45,
        side: DoubleSide,
        roughness: 0.6,
        sheen: 0.3,
        sheenRoughness: 0.5,
        sheenColor: new Color(hairHex).lerp(new Color("#ffffff"), 0.2),
        vertexColors: true,
      }),
    pores = sharedTexture("skin:face-normal", () => {
      const t = nrm("skin").clone();
      t.repeat.set(18, 9);
      t.needsUpdate = true;
      return t;
    }),
    nap = sharedTexture("wool:cloth-normal", () => {
      const t = nrm("wool").clone();
      t.repeat.set(5, 9);
      t.needsUpdate = true;
      return t;
    });

  m = {
    skin: skin(),
    face: skeleton
      ? skin({ color: skinHex, normalMap: pores, normalScale: new Vector2(0.3, 0.3), alphaTest: 0.5 })
      : skin({ color: "#ffffff", map: faceTexture(skinHex), normalMap: pores, normalScale: new Vector2(0.3, 0.3), alphaTest: 0.5 }),
    flesh: skin({ side: DoubleSide }),
    eye: skeleton
      ? (new MeshPhysicalMaterial({ color: "#ff1100", emissive: new Color("#ff2200"), emissiveIntensity: 2.5, roughness: 0.2 }) as unknown as MeshStandardMaterial)
      : (new MeshPhysicalMaterial({ map: eyeTexture(IRIS[a.skin]), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, vertexColors: true }) as unknown as MeshStandardMaterial),
    brow: std(new Color(hairHex).lerp(new Color("#191411"), 0.45), null, 0.7, { side: DoubleSide }),
    scalp: hair(false) as unknown as MeshStandardMaterial,
    hairCard: hair(true) as unknown as MeshStandardMaterial,
    jerkin: std("#5a3c27", "leather", 0.6),
    mantle: std(capeHex, "wool", 0.95),
    shirt: std("#cfc3a9", "linen", 0.92),
    trousers: std("#3b3e47", "twill", 0.9),
    metal: std("#b9924f", "metal", 0.34, { metalness: 0.92 }),
    strap: std("#7c5230", "leather", 0.62),
    boot: std("#3e2b1f", "leather", 0.56),
    shoe: std("#3e2b1f", "leather", 0.56),
    sole: std("#4a3524", "leather", 0.85),
    blade: std("#cfd4dc", "metal", 0.2, { metalness: 0.96 }),
    brass: std("#b48a48", "metal", 0.32, { metalness: 0.92 }),
    grip: std("#3b2a1f", "wrap", 0.72),
    scabbard: std("#33251d", "leather", 0.58),
    cape: new MeshStandardMaterial({ map: capeTexture(capeHex), normalMap: nap, alphaTest: 0.5, side: DoubleSide, roughness: 0.94 }),
  };
  matCache.set(key, m);
  return m;
}

// ---- the rig ----
const S = 0.97;
const grp = (parent: Object3D, pos: V3 = [0, 0, 0]) => {
  const g = new Bone();
  g.position.set(...pos);
  parent.add(g);
  return g;
};
const add = (parent: Object3D, geo: BufferGeometry, mat: MeshStandardMaterial, cast = true) => {
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
};

// the sheathed sword hangs across the back; drawn, it lies across the palm with the blade leaving the
// thumb side of the fist, canted toward the knuckles the way a wrist holds a weapon
const _swing = new Quaternion(), _euler = new Euler();
const SHEATHED = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), SHEATH.dir),
  CANT = 0.5,
  HELD = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(new Vector3(0, -Math.cos(CANT), -Math.sin(CANT)), new Vector3(0, -Math.sin(CANT), Math.cos(CANT)), new Vector3(-1, 0, 0)),
  ),
  HELD_AT: V3 = [-0.019, -0.068, 0.004],
  HAIR_PIVOT = 0.15;

function buildRig(mats: Mats) {
  const root = new Group();
  root.scale.setScalar(S);
  const pivot = grp(root, [0, 0.93, 0]),
    hips = grp(pivot),
    chest = grp(hips, [0, 0.06, 0]),
    head = grp(chest, [0, 0.55, 0]);

  // head: sculpted face, real eyeballs behind the lids, ears, brows, layered hair
  const H = headParts();
  add(head, H.face, mats.face);
  add(head, H.flesh, mats.flesh);
  add(head, H.brows, mats.brow, false);
  const scalpMesh = add(head, H.scalp, mats.scalp);
  const eyes = [-1, 1].map((s) => {
      const eye = add(head, H.eye, mats.eye, false);
      eye.position.set(s * EYE.x, EYE.y, EYE.z);
      return eye;
    }),
    lids = [-1, 1].map((s, i) => {
      const lid = add(head, H.lid[i], mats.flesh, false);
      lid.position.set(s * EYE.x, EYE.y, EYE.z);
      return lid;
    }),
    // the longer hair sways about the crown
    hair = grp(head, [0, HAIR_PIVOT, 0]);
  for (const geo of [H.layers, H.locks]) add(hair, geo, mats.hairCard).position.y = -HAIR_PIVOT;

  const [handL, handR] = hands(), feet = shoes();
  const arm = (s: number) => {
    const shoulder = grp(chest, [s * SHOULDER_X, 0.43, 0]),
      elbow = grp(shoulder, [0, -0.29, 0]),
      hand = grp(elbow, [0, -0.26, 0]),
      fist = add(hand, s < 0 ? handL : handR, mats.skin);
    return { shoulder, elbow, hand, fist };
  };
  const leg = (s: number) => {
    const thigh = grp(hips, [s * HIP_X, -0.02, 0]),
      knee = grp(thigh, [0, -0.43, 0]),
      foot = grp(knee, [0, -0.42, 0]),
      i = s < 0 ? 0 : 1;
    add(foot, feet.shoe[i], mats.shoe);
    add(foot, feet.sole[i], mats.sole);
    return { thigh, knee, foot };
  };
  const aL = arm(-1), aR = arm(1), lL = leg(-1), lR = leg(1);

  // body and clothes: continuous skinned meshes, so joints bend without gaps
  root.updateWorldMatrix(true, true);
  const skeleton = new Skeleton([
    hips, chest, head,
    aL.shoulder, aL.elbow, aL.hand,
    aR.shoulder, aR.elbow, aR.hand,
    lL.thigh, lL.knee, lL.foot,
    lR.thigh, lR.knee, lR.foot,
  ]);
  for (const [m, geo] of Object.entries(body())) {
    const mesh = new SkinnedMesh(geo, mats[m as BodyMat]);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    mesh.bind(skeleton);
  }

  // scabbard strapped to the back; the sword itself moves between it and the hand
  const SW = sword(),
    scabbard = grp(chest, [SHEATH.at[0], SHEATH.at[1] - 0.99, SHEATH.at[2]]),
    blade = new Group();
  scabbard.quaternion.copy(SHEATHED);
  add(scabbard, SW.scabbard, mats.scabbard);
  add(scabbard, SW.fittings, mats.brass);
  const bladeMeshes = [add(blade, SW.blade, mats.blade), add(blade, SW.hilt, mats.brass), add(blade, SW.grip, mats.grip)];
  scabbard.add(blade);
  const wield = (armed: boolean) => {
    if (armed) {
      aR.hand.add(blade);
      blade.position.set(...HELD_AT);
      blade.quaternion.copy(HELD);
    } else {
      scabbard.add(blade);
      blade.position.set(0, 0, 0);
      blade.quaternion.identity();
    }
  };

  // ---- equipment: shown or hidden by the equipped items ----
  const gm = gearMats();
  const piece = (parent: Object3D, list: [BufferGeometry, MeshStandardMaterial][], pos: V3 = [0, 0, 0], rotY = 0) => {
    const g = grp(parent, pos);
    g.rotation.y = rotY;
    for (const [geo, mat] of list) add(g, geo, mat);
    g.visible = false;
    return g;
  };
  // swords held in either hand use the same grip as the hero's own blade (mirrored for the left)
  const heldSword = (hand: Object3D, side: number) => {
    const g = new Group(),
      meshes = [add(g, SW.blade, mats.blade), add(g, SW.hilt, mats.brass), add(g, SW.grip, mats.grip)];
    hand.add(g);
    g.position.set(side * HELD_AT[0], HELD_AT[1], HELD_AT[2]);
    g.quaternion.copy(HELD);
    g.visible = false;
    return { group: g, meshes };
  };
  const swordR = heldSword(aR.hand, 1), swordL = heldSword(aL.hand, -1);
  // shields are strapped to the outside of the left forearm, facing out; spares hang on the back
  const SH = shieldParts();
  const shieldLooks: Record<string, [BufferGeometry, MeshStandardMaterial][]> = {
    wooden_shield: [[SH.round.face, gm.wood], [SH.round.trim, gm.darkSteel]],
    iron_shield: [[SH.heater.face, gm.steel], [SH.heater.trim, gm.brass]],
    fire_shield: [[SH.heater.face, gm.fire], [SH.heater.trim, gm.darkSteel]],
    lightning_shield: [[SH.heater.face, gm.lightning], [SH.heater.trim, gm.steel]],
  };
  const shields: Record<string, Object3D> = {}, backShields: Record<string, Object3D> = {};
  for (const [id, look] of Object.entries(shieldLooks)) {
    shields[id] = piece(aL.hand, look, [-0.05, 0.08, 0], -PI / 2);
    backShields[id] = piece(chest, look, [0, 0.24, -0.25], PI);
  }
  // the flask is held by its neck: the neck runs through the fist and out past the thumb
  const FL = flaskParts(), tonic = tonicMaterial(),
    flask = piece(aL.hand, [[FL.tonic, tonic], [FL.glass, gm.glass]], [-HELD_AT[0], HELD_AT[1], -0.058]),
    cork = add(flask, FL.cork, gm.cork);
  flask.rotation.x = PI / 2;
  const HM = helmetParts(), AR = armorParts();
  const helmets: Record<string, Object3D> = {
    leather_helmet: piece(head, [[HM.leather, gm.leather]]),
    iron_helmet: piece(head, [[HM.iron, gm.steel], [HM.ironTrim, gm.brass]]),
  };
  const armor: Record<string, Object3D> = {
    leather_tunic: piece(chest, [[AR.tunic, gm.tan], [AR.tunicTrim, gm.leather]]),
    chest_armor: piece(chest, [[AR.cuirass, gm.steel], [AR.cuirassTrim, gm.brass]]),
    guard_uniform: piece(chest, [[AR.coat, gm.red], [AR.coatTrim, gm.steel]]),
  };
  const greaves: Record<string, Object3D[]> = {
    leather_pants: [lL, lR].map((leg) => piece(leg.thigh, [[AR.greave, gm.leather]])),
    iron_pants: [lL, lR].flatMap((leg) => [piece(leg.thigh, [[AR.greave, gm.steel]]), piece(leg.knee, [[AR.kneeCop, gm.steel]])]),
  };
  const BG = bagParts(), bag = piece(chest, [[BG.body, gm.leather], [BG.trim, gm.brass]], [0, 0.2, -0.235]);

  // NPC role gear (straw hat, wizard hat, miner helmet, aprons, shackle, specialized tools/weapons)
  const npc = buildNpcGear(gm);
  for (const hat of Object.values(npc.hats)) head.add(hat);
  for (const apron of Object.values(npc.aprons)) chest.add(apron);
  aL.hand.add(npc.shackle);
  for (const tool of Object.values(npc.tools)) {
    aR.hand.add(tool);
    tool.position.set(...HELD_AT);
    tool.quaternion.copy(HELD);
  }

  const proxy = (parent: Object3D, pos: V3, r: number) => ({ o: grp(parent, pos), r });
  // the cape drapes over whatever is carried on the back; these only push while something is there
  const pack = packProxies().map(([pos, r]) => ({ ...proxy(chest, pos, 0), base: r }));
  const colliders = [
    proxy(chest, [-0.075, 0.33, -0.005], 0.125), proxy(chest, [0.075, 0.33, -0.005], 0.125),
    proxy(chest, [-0.06, 0.14, 0], 0.118), proxy(chest, [0.06, 0.14, 0], 0.118), proxy(hips, [0, -0.02, 0], 0.147),
    proxy(lL.thigh, [0, -0.14, 0], 0.11), proxy(lR.thigh, [0, -0.14, 0], 0.11),
    proxy(lL.thigh, [0, -0.3, 0], 0.095), proxy(lR.thigh, [0, -0.3, 0], 0.095),
    proxy(lL.knee, [0, -0.08, 0], 0.085), proxy(lR.knee, [0, -0.08, 0], 0.085),
    proxy(lL.knee, [0, -0.26, 0], 0.08), proxy(lR.knee, [0, -0.26, 0], 0.08),
    proxy(aL.shoulder, [0, -0.08, 0], 0.085), proxy(aR.shoulder, [0, -0.08, 0], 0.085),
    proxy(aL.shoulder, [0, -0.22, 0], 0.06), proxy(aR.shoulder, [0, -0.22, 0], 0.06),
    proxy(aL.elbow, [0, -0.12, 0], 0.05), proxy(aR.elbow, [0, -0.12, 0], 0.05),
    proxy(aL.hand, [0, -0.05, 0], 0.045), proxy(aR.hand, [0, -0.05, 0], 0.045),
    ...[0.1, 0.25, 0.4, 0.55, 0.68].map((y) => proxy(scabbard, [0, y, 0], 0.024)),
    ...pack,
  ];

  // Simulated cloth: the cape hangs from under the cowl, a tabard from under the belt
  const cape = new Cloth(9, 13, (j) => 0.27 + j * 0.022, 0.9, S, mats.cape),
    tabard = new Cloth(5, 9, (j) => 0.15 + j * 0.003, 0.34, S, mats.cape);

  // anchors in chest space: the cape follows the curve of the upper back
  const capeA = Array.from({ length: 9 }, (_, i) => {
      const a = (i / 8 - 0.5) * 1.6;
      return new Vector3(Math.sin(a) * 0.172, 0.41, 0.01 - Math.cos(a) * 0.138);
    }),
    tabardA = Array.from({ length: 5 }, (_, i) => new Vector3((i / 4 - 0.5) * 0.15, 0.04, 0.119));

  // corners of the shoes (either foot), used to keep the lowest one on the ground
  const soleCorners: Vector3[] = [];
  for (const geometry of [...feet.shoe, ...feet.sole]) {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) soleCorners.push(new Vector3(x, y, z));
  }

  const contact = { inverse: new Matrix4(), transform: new Matrix4(), point: new Vector3() },
    backPlane = { point: new Vector3(), normal: new Vector3() };

  const shadowMap = sharedTexture("contactShadow", () =>
    canvasTexture(64, 64, (g) => {
      const gradient = g.createRadialGradient(32, 32, 3, 32, 32, 32);
      gradient.addColorStop(0, "rgba(0,0,0,0.6)");
      gradient.addColorStop(0.45, "rgba(0,0,0,0.3)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gradient;
      g.fillRect(0, 0, 64, 64);
    }, false),
  );
  const footShadows = [lL, lR].map(() => {
    const mesh = new Mesh(new PlaneGeometry(0.3, 0.4), new MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, toneMapped: false }));
    mesh.rotation.x = -PI / 2;
    root.add(mesh);
    return mesh;
  });

  const gear = { swordR, swordL, shields, backShields, flask, cork, tonic, helmets, armor, greaves, bag, pack };
  return {
    root, pivot, hips, chest, head, hair, scalpMesh, eyes, lids, blade, bladeMeshes,
    wield, scabbard, gear, npc, aL, aR, lL, lR, colliders, cape, tabard, capeA, tabardA,
    soleCorners, contact, backPlane, footShadows,
  };
}

// ---- animation ----
const K = ["tL", "tR", "kL", "kR", "sLx", "sLz", "sRx", "sRz", "eL", "eR", "chX", "chY", "chZ", "hipY", "hdX", "hdY", "bob", "lean", "fL", "fR", "hipZ", "sway"] as const;
type Pose = Record<(typeof K)[number], number>;
const LEG_KEYS = new Set<string>(["tL", "tR", "kL", "kR", "fL", "fR", "bob"]);
const zero = (): Pose => Object.fromEntries(K.map((k) => [k, 0])) as Pose;
const sm = (x: number) => x * x * (3 - 2 * x);

// Drinking, in chest space: two-bone IK puts the wrist in front of the chin with the elbow dropped
// out to the side, and the hand turns its thumb side (where the flask neck comes out) to the lips.
const DRINK = {
  down: new Vector3(0, -1, 0), wrist: new Vector3(), mouth: new Vector3(0, 0.6, 0.11), out: new Vector3(-0.5, -1, 0),
  dir: new Vector3(), bend: new Vector3(), elbow: new Vector3(), upper: new Vector3(), lower: new Vector3(), local: new Vector3(),
  x: new Vector3(), y: new Vector3(), z: new Vector3(), m: new Matrix4(),
  shoulderQ: new Quaternion(), elbowQ: new Quaternion(), handQ: new Quaternion(), parentQ: new Quaternion(),
};
function drinkingArm(arm: { shoulder: Object3D; elbow: Object3D; hand: Object3D }, blend: number, tip: number) {
  const p = DRINK, U = 0.29, L = 0.26;
  p.wrist.set(-0.05, 0.5 + 0.05 * tip, 0.19 - 0.02 * tip);
  p.dir.copy(p.wrist).sub(arm.shoulder.position);
  const dist = p.dir.length();
  p.dir.normalize();
  const along = (U * U - L * L + dist * dist) / (2 * dist);
  p.bend.copy(p.out).normalize().addScaledVector(p.dir, -p.out.dot(p.dir) / p.out.length()).normalize();
  p.elbow.copy(arm.shoulder.position).addScaledVector(p.dir, along).addScaledVector(p.bend, Math.sqrt(Math.max(0, U * U - along * along)));
  p.upper.copy(p.elbow).sub(arm.shoulder.position).normalize();
  p.lower.copy(p.wrist).sub(p.elbow).normalize();
  p.shoulderQ.setFromUnitVectors(p.down, p.upper);
  p.local.copy(p.lower).applyQuaternion(p.parentQ.copy(p.shoulderQ).invert());
  p.elbowQ.setFromUnitVectors(p.down, p.local);
  // hand frame: +y back along the forearm, +z (thumb) toward the lips, tipping down as it pours
  p.z.copy(p.mouth).sub(p.wrist).normalize();
  p.z.y -= 0.6 * tip;
  p.z.normalize();
  p.y.copy(p.lower).negate().addScaledVector(p.z, p.lower.dot(p.z)).normalize();
  p.x.crossVectors(p.y, p.z);
  p.handQ.setFromRotationMatrix(p.m.makeBasis(p.x, p.y, p.z)).premultiply(p.parentQ.copy(p.shoulderQ).multiply(p.elbowQ).invert());
  arm.shoulder.quaternion.slerp(p.shoulderQ, blend);
  arm.elbow.quaternion.slerp(p.elbowQ, blend);
  arm.hand.quaternion.slerp(p.handQ, blend);
}

export default function Avatar({
  appearance,
  equipment,
  animation = "Idle",
  animated = true,
  reaching = false,
  roleGear,
  npcPose,
}: AvatarProps) {
  const mats = useMemo(() => getMats(appearance, !!roleGear?.skeleton), [appearance, roleGear?.skeleton]),
    rig = useMemo(() => buildRig(mats), [mats]),
    outer = useRef<Group>(null),
    barrier = useRef<Mesh>(null),
    st = useRef({
      cur: zero(),
      time: Math.random() * 10,
      phase: 0,
      lastY: NaN,
      vy: 0,
      lastPos: new Vector3(),
      vel: new Vector3(),
      hair: { x: 0, z: 0 },
      anim: animation,
      animT: 0,
      settle: 40,
      blink: 2 + Math.random() * 2,
      gaze: { x: 0, y: 0, tx: 0, ty: 0, next: 1 },
      fist: [0.1, 0.1],
      land: { x: 0, v: 0 },
      minVy: 0,
      prev: animation as AnimationName,
      guard: 0,
      spd: 0,
      prevSpd: 0,
      accel: 0,
      contact: [0, 0],
      armPrev: [0, 0],
      wrist: [0, 0],
      lastPivot: NaN,
      pivotVy: 0,
      scab: { x: 0, v: 0, z: 0, vz: 0 },
      coast: 0,
      coastSpd: 0,
      impact: { x: 0, v: 0 },
      planted: [1, 1],
      look: 0,
      fidget: { next: 4 + Math.random() * 5, kind: 0, t: 9, pulse: 0 },
      yaw: NaN,
      bank: 0,
    });

  useEffect(() => {
    const parent = outer.current;
    if (!parent) return;
    parent.add(rig.root, rig.cape.mesh, rig.tabard.mesh);
    return () => {
      parent.remove(rig.root, rig.cape.mesh, rig.tabard.mesh);
    };
  }, [rig]);

  useEffect(
    () => () => {
      [rig.cape, rig.tabard].forEach((c) => c.geo.dispose());
      rig.footShadows.forEach((mesh) => { mesh.geometry.dispose(); mesh.material.dispose(); });
      rig.gear.tonic.dispose();
    },
    [rig],
  );

  useEffect(() => {
    const g = rig.gear, e = equipment, r = roleGear;
    const dress = (meshes: Mesh[], id: SwordId) => swordMaterials(id).forEach((m, i) => (meshes[i].material = m));
    const weapon = e?.weapon ?? null, off = e?.offhand ?? null, back = e?.back ?? null;

    // NPC role gear (custom hats, aprons, shackle, tools, skeleton styling)
    if (r) {
      for (const [id, o] of Object.entries(rig.npc.hats)) o.visible = r.hat === id;
      for (const [id, o] of Object.entries(rig.npc.aprons)) o.visible = r.apron === id;
      rig.npc.shackle.visible = !!r.shackle;
      for (const [id, o] of Object.entries(rig.npc.tools)) o.visible = r.tool === id;

      if (r.skeleton) {
        rig.hair.visible = false;
        rig.scalpMesh.visible = false;
      } else {
        rig.hair.visible = true;
        rig.scalpMesh.visible = true;
      }
      if (r.showScabbard === false) rig.scabbard.visible = false;
      if (r.showCape === false) rig.cape.mesh.visible = false;
      if (r.showTabard === false) rig.tabard.mesh.visible = false;
    } else {
      for (const o of Object.values(rig.npc.hats)) o.visible = false;
      for (const o of Object.values(rig.npc.aprons)) o.visible = false;
      rig.npc.shackle.visible = false;
      for (const o of Object.values(rig.npc.tools)) o.visible = false;
      rig.hair.visible = true;
      rig.scalpMesh.visible = true;
    }

    if (!r?.tool) {
      g.swordR.group.visible = isSword(weapon) || isArtisanGear(weapon);
      if (isSword(weapon)) dress(g.swordR.meshes, weapon);
    } else {
      g.swordR.group.visible = false;
    }
    g.swordL.group.visible = isSword(off) || isArtisanGear(off);
    if (isSword(off)) dress(g.swordL.meshes, off);
    g.swordR.meshes.forEach((mesh) => { mesh.visible = isSword(weapon); });
    g.swordL.meshes.forEach((mesh) => { mesh.visible = isSword(off); });
    for (const [id, o] of Object.entries(g.shields)) o.visible = off === id;
    for (const [id, o] of Object.entries(g.backShields)) o.visible = back === id;
    g.flask.visible = isPotion(off);
    const element = off ? ITEM_DEFINITIONS[off].element : undefined;
    g.tonic.color.set(element ? ELEMENT_COLORS[element] : "#be343b");
    g.tonic.emissive.copy(g.tonic.color);

    // the scabbard carries a spare sword from the back slot; without equipment data, the hero's own
    const sheathed: SwordId | null = (r?.showScabbard === false) ? null : (!e ? "sword" : isSword(back) ? back : null);
    rig.blade.visible = sheathed !== null;
    if (sheathed) dress(rig.bladeMeshes, sheathed);

    for (const [id, o] of Object.entries(g.helmets)) o.visible = (e?.helmet === id) && !r?.hat;
    for (const [id, o] of Object.entries(g.armor)) o.visible = e?.chest === id;
    for (const [id, list] of Object.entries(g.greaves)) list.forEach((o) => (o.visible = e?.pants === id));
    const bag = !!back && ITEM_DEFINITIONS[back].category === "bag";
    g.bag.visible = bag;
    g.bag.scale.setScalar(back === "leather_satchel" ? 0.8 : back === "royal_pack" || back === "infinite_bag" ? 1.12 : 1);
    const carried = bag || isShield(back);
    g.pack.forEach((p) => (p.r = carried ? p.base * g.bag.scale.x : 0));
  }, [rig, equipment, roleGear]);

  const mainGear = equipment?.weapon, offhandGear = equipment?.offhand, backGear = equipment?.back;
  useEffect(() => {
    const attachments: Group[] = [];
    for (const [item, holder] of [[mainGear, rig.gear.swordR.group], [offhandGear, rig.gear.swordL.group], [backGear, rig.scabbard]] as const) {
      if (!isArtisanGear(item)) continue;
      const model = createGearModel(item);
      model.scale.setScalar(0.84);
      holder.add(model);
      attachments.push(model);
    }
    return () => { for (const model of attachments) model.removeFromParent(); };
  }, [rig, mainGear, offhandGear, backGear]);

  const world = useRef({ inv: new Matrix4(), tmp: new Vector3(), airflow: new Vector3(), q: new Quaternion(), spheres: [] as { p: Vector3; r: number }[] });

  useEffect(() => {
    if (st.current.anim !== animation) {
      st.current.anim = animation;
      st.current.animT = 0;
    }
  }, [animation]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const s = st.current;
    if (!animated && s.settle <= 0) return;
    s.animT += dt;
    s.time += dt;
    if (!animated) s.settle--;
    const out = outer.current;
    if (!out) return;

    // ---- velocity (world) ----
    const wp = world.current.tmp;
    out.getWorldPosition(wp);
    if (Number.isNaN(s.lastY)) {
      s.lastY = wp.y;
      s.lastPos.copy(wp);
    }
    s.vel.copy(wp).sub(s.lastPos);
    s.vel.divideScalar(Math.max(delta, 1e-3));
    s.lastPos.copy(wp);
    s.vy += (s.vel.y - s.vy) * Math.min(1, dt * 12);
    out.getWorldQuaternion(world.current.q);
    const lv = s.vel.clone().applyQuaternion(world.current.q.clone().invert());

    // ---- target pose ----
    const t: Pose = zero(),
      a = s.anim,
      going = a === "Walk" || a === "Run";

    s.spd += (Math.min(9, Math.hypot(s.vel.x, s.vel.z)) - s.spd) * (1 - Math.exp(-delta * 18));
    if (going) {
      s.coastSpd = s.spd;
      s.coast = 0.3;
    } else if (a === "Idle" && s.coast > 0) {
      s.coast -= dt;
      s.coastSpd *= Math.exp(-dt * 3);
      const half = ((((s.phase / (2 * PI)) % 1) + 1) % 1) % 0.5;
      if (half < 0.05 || s.coastSpd < 0.8) s.coast = 0;
    } else s.coast = 0;
    const coasting = !going && s.coast > 0,
      moving = going || coasting;

    // Nominal speed fallback for remote players, preview and NPCs
    const nominalSpeed = a === "Run" ? 5.2 : 2.6;
    const effectiveSpeed = Math.max(s.spd, going ? nominalSpeed : 0);
    const v = Math.max(1.2, Math.min(9, coasting ? s.coastSpd : effectiveSpeed)),
      r = Math.max(0, Math.min(1, (v - 3.6) / 4.4));

    if (going) {
      const stepDist = (Math.max(s.spd, a === "Run" ? 4.8 : 2.4) * Math.min(delta, 0.1)) / (S / SCALE);
      s.phase += gaitPhaseDistance(stepDist, v);
    } else if (coasting) {
      s.phase += gaitPhaseDistance((Math.max(1.5, s.coastSpd) * dt) / (S / SCALE), v);
    }

    const p = s.phase,
      breathe = Math.sin(s.time * (a === "Run" ? 3.6 : a === "Walk" ? 2.2 : 1.7));
    s.accel += (Math.max(-12, Math.min(12, (s.spd - s.prevSpd) / Math.max(delta, 1e-3))) - s.accel) * (1 - Math.exp(-delta * 2.5));
    s.prevSpd = s.spd;
    let rollProgress = 0;

    const hasSwordR = isSword(equipment?.weapon) || !!weaponAbility(equipment?.weapon);
    const hasShieldL = isShield(equipment?.offhand);
    const hasSwordL = isSword(equipment?.offhand) || !!weaponAbility(equipment?.offhand);

    if (a === "Idle" && !moving) {
      const sh = Math.sin(s.time * 0.35),
        weightL = 0.5 + 0.5 * sh;
      // now and then a small fidget: roll the shoulders, glance aside, or flex the hands
      const f = s.fidget;
      f.next -= dt;
      if (f.next <= 0) {
        f.kind = Math.floor(Math.random() * 3);
        f.t = 0;
        f.next = 5 + Math.random() * 6;
      }
      f.t += dt;
      f.pulse = f.t < 1.6 ? Math.sin((PI * f.t) / 1.6) : 0;
      const roll = f.kind === 0 ? f.pulse : 0, glance = f.kind === 1 ? f.pulse * (f.next > 8 ? 1 : -1) : 0;
      t.bob = breathe * 0.008;
      t.sway = sh * 0.028;
      // the hip cocks over the standing leg and the free knee softens
      t.hipZ = -sh * 0.07;
      t.chZ = sh * 0.045;
      t.chX = breathe * 0.014;
      t.hdX = -breathe * 0.01 + Math.sin(s.time * 0.23) * 0.025;
      t.hdY = Math.sin(s.time * 0.31) * 0.07 + glance * 0.4;
      t.chY = glance * 0.08;
      t.chX -= roll * 0.04;
      t.tL = -0.03 - (1 - weightL) * 0.05;
      t.tR = -0.03 - weightL * 0.05;
      t.kL = 0.05 + (1 - weightL) * 0.14;
      t.kR = 0.05 + weightL * 0.14;

      if (hasShieldL) {
        t.sLx = -0.32 + breathe * 0.012;
        t.sLz = -0.16;
        t.eL = -0.78 + breathe * 0.015;
      } else if (hasSwordL) {
        t.sLx = -0.28 + breathe * 0.012;
        t.sLz = -0.12;
        t.eL = -0.55 + breathe * 0.015;
      } else {
        t.sLx = -0.06 + breathe * 0.015 + sh * 0.02;
        t.sLz = -0.06 - roll * 0.06;
        t.eL = -0.2 + breathe * 0.02;
      }

      if (roleGear?.tool) {
        // Natural ready stance holding the tool
        t.sRx = -0.42 + breathe * 0.012 - sh * 0.015;
        t.sRz = 0.14 + roll * 0.04;
        t.eR = -0.75 + breathe * 0.02;
      } else if (hasSwordR) {
        // Natural ready stance holding equipped weapon
        t.sRx = -0.28 + breathe * 0.012 - sh * 0.015;
        t.sRz = 0.12 + roll * 0.04;
        t.eR = -0.55 + breathe * 0.02;
      } else {
        t.sRx = -0.06 + breathe * 0.015 - sh * 0.02;
        t.sRz = 0.06 + roll * 0.06;
        t.sRx += roll * 0.05;
        t.eR = -0.2 + breathe * 0.02;
      }
      t.sLx += roll * 0.05;
    } else if (moving) {
      const g = gait(p, v), run = g.run;
      t.tL = g.left.thigh; t.kL = g.left.knee; t.fL = g.left.foot;
      t.tR = g.right.thigh; t.kR = g.right.knee; t.fR = g.right.foot;
      s.contact[0] = g.left.contact;
      s.contact[1] = g.right.contact;
      // the pelvis rides on the planted leg (hip joint sits 0.02 below the pivot)
      t.bob = g.hip + 0.02 - 0.925;
      // +1 with the weight over the left foot, -1 over the right
      const over = Math.cos(p - g.stance * PI);
      // Arms swing against the legs and trail them a little: the left arm is back as the left heel
      // lands. They reach further forward than back, and the elbow folds on the way forward.
      const ac = Math.cos(p - 0.3), fwdL = Math.max(0, -ac), fwdR = Math.max(0, ac);
      const swing = 0.38 + 0.3 * run, back = 0.85 + 0.25 * run, ahead = 1 - 0.2 * run;

      if (hasShieldL) {
        t.sLx = -0.36 - ac * 0.06;
        t.sLz = -0.18;
        t.eL = -0.82 + ac * 0.06;
      } else if (hasSwordL) {
        t.sLx = -0.32 - ac * 0.08;
        t.sLz = -0.14;
        t.eL = -0.6 + ac * 0.06;
      } else {
        t.sLx = ac * swing * (ac > 0 ? back : ahead) - 0.03 - 0.04 * run;
        t.sLz = -(0.075 + 0.03 * run) + fwdL * 0.07 * run;
        const bend = (fwd: number, b: number) => -(0.2 + 0.45 * fwd + run * (1.05 + 0.3 * fwd - 0.25 * b));
        t.eL = bend(fwdL, fwdR);
      }

      if (roleGear?.tool) {
        // Carry tool securely while moving: arm raised forward with elbow bent, slight cadence bob
        t.sRx = -0.52 + ac * 0.12;
        t.sRz = 0.16;
        t.eR = -0.85 + ac * 0.08;
      } else if (hasSwordR) {
        // Carry sword securely without swinging backward through torso or legs
        t.sRx = -0.32 + ac * 0.08;
        t.sRz = 0.14;
        t.eR = -0.65 + ac * 0.06;
      } else {
        t.sRx = -ac * swing * (ac < 0 ? back : ahead) - 0.03 - 0.04 * run;
        t.sRz = 0.075 + 0.03 * run - fwdR * 0.07 * run;
        const bend = (fwd: number, b: number) => -(0.2 + 0.45 * fwd + run * (1.05 + 0.3 * fwd - 0.25 * b));
        t.eR = bend(fwdR, fwdL);
      }

      // The pelvis turns toward the leading leg and the shoulders the other way; the head cancels
      // both so the face looks where it is going. The swing-side hip drops and the body shifts over
      // the planted foot.
      const pelvis = 0.11 + 0.04 * run, shoulders = 0.1 + 0.08 * run;
      t.hipY = Math.cos(p) * pelvis;
      t.chY = -Math.cos(p) * (pelvis + shoulders);
      t.hdY = -(t.hipY + t.chY);
      t.hipZ = -over * (0.06 - 0.035 * run);
      t.chZ = -t.hipZ * 0.75;
      t.sway = -over * (0.026 - 0.016 * run);
      // lean into the run and harder while speeding up; the trunk nods a little with every footfall
      t.lean = 0.03 + 0.13 * run + Math.max(-0.08, Math.min(0.1, s.accel * 0.012));
      t.chX = t.lean + (0.012 + 0.02 * run) * Math.cos(2 * p - 0.6);
      t.hdX = -t.lean * 0.85 - (0.008 + 0.015 * run) * Math.cos(2 * p - 0.6);
    } else if (a === "Jump") {
      const rising = s.vy > 1.4, falling = s.vy < -1.4;
      if (rising) {
        // gather under the body, arms reach up, toes pointed
        t.tL = -1.15; t.kL = 1.6; t.tR = -0.8; t.kR = 1.2;
        t.sLx = -2.55; t.sRx = -2.4; t.sLz = -0.12; t.sRz = 0.12; t.eL = -0.2; t.eR = -0.15;
        t.chX = -0.06; t.hdX = -0.14; t.fL = 0.4; t.fR = 0.3;
      } else if (falling) {
        // one leg reaches for the landing, toes come up, arms open for balance
        t.tL = -0.4; t.kL = 0.4; t.tR = 0.2; t.kR = 0.3;
        t.sLx = -0.3; t.sRx = -0.25; t.sLz = -0.75; t.sRz = 0.75; t.eL = -0.6; t.eR = -0.55;
        t.chX = 0.14; t.hdX = 0.1; t.fL = -0.4; t.fR = -0.32;
      } else {
        t.tL = -0.95; t.kL = 1.2; t.tR = -0.5; t.kR = 0.85;
        t.sLx = -1.6; t.sRx = -1.4; t.sLz = -0.3; t.sRz = 0.3; t.eL = -0.45; t.eR = -0.4;
        t.chX = 0.02; t.hdX = -0.06; t.fL = 0.15; t.fR = 0.1;
      }
    } else if (a === "Dodge") {
      rollProgress = Math.min(1, s.animT / 0.32);
      t.sLx = -1.2; t.sRx = -1.2; t.sLz = -0.4; t.sRz = 0.4; t.eL = -1.9; t.eR = -1.9;
      t.chX = 0.5; t.hdX = 0.4;
    } else if (a === "Punch") {
      if (roleGear?.tool) {
        // Rhythmic tool swing: chop / hammer downward strike
        const progress = (Math.sin(s.animT * 4.5) + 1) / 2;
        t.sRx = -2.1 + 1.4 * progress;
        t.sRz = 0.1;
        t.eR = -0.85 + 0.45 * progress;
        t.sLx = -0.4; t.eL = -0.6;
        t.chX = 0.08 + 0.16 * progress;
        t.tL = -0.12; t.kL = 0.18; t.tR = 0.14; t.kR = 0.2;
        t.bob = -0.03 * progress;
      } else if (hasSwordR) {
        // Dynamic sword slash cycle
        const progress = Math.min(1, (s.animT % 0.45) / 0.45);
        const slash = Math.sin(progress * PI);
        t.sRx = -2.4 + 1.8 * slash;
        t.sRz = 0.2 - 0.35 * slash;
        t.eR = -1.1 + 0.8 * slash;
        t.sLx = -0.6; t.sLz = -0.2; t.eL = -1.1;
        t.chX = 0.1 + 0.15 * slash;
        t.chY = 0.25 * slash;
        t.tL = -0.2; t.kL = 0.3; t.tR = 0.18; t.kR = 0.22;
        t.bob = -0.04 * slash;
      } else {
        // straight right, the left fist guarding the chin, the rear hip driving the turn
        t.sRx = -1.65; t.eR = -0.15; t.sLx = -0.95; t.eL = -1.45;
        t.chY = -0.36; t.hipY = -0.12; t.chX = 0.14; t.hdY = 0.3;
        t.tL = -0.28; t.kL = 0.38; t.tR = 0.22; t.kR = 0.25; t.fR = 0.25;
        t.bob = -0.04;
      }
    } else if (a === "Kick") {
      t.tR = -1.48; t.kR = 0.22; t.fR = 0.35; t.tL = 0.14; t.kL = 0.24;
      t.chX = -0.18; t.chY = 0.28; t.hdX = 0.1;
      t.sLx = -0.82; t.sRx = -0.52; t.sLz = -0.3; t.sRz = 0.35; t.eL = -1.1; t.eR = -0.9;
      t.bob = -0.02;
    } else if (a === "Block") {
      if (hasShieldL) {
        // High shield guard facing forward
        t.sLx = -1.15; t.sLz = 0.28; t.eL = -1.65;
        t.sRx = -0.85; t.sRz = 0.15; t.eR = -0.95;
        t.chX = 0.12; t.hdX = 0.08;
        t.tL = -0.32; t.kL = 0.52; t.tR = -0.22; t.kR = 0.42;
        t.bob = -0.07;
      } else {
        t.sLx = -1.25; t.sRx = -1.35; t.sLz = 0.25; t.sRz = -0.28;
        t.eL = -1.55; t.eR = -1.5; t.chX = 0.12; t.hdX = 0.08;
        t.tL = -0.32; t.kL = 0.52; t.tR = -0.22; t.kR = 0.42;
        t.bob = -0.07;
      }
      t.tL = -0.32; t.kL = 0.52; t.tR = -0.22; t.kR = 0.42;
      t.bob = -0.07;
    } else if (a === "Hit") {
      t.chX = -0.34; t.hdX = -0.38;
      t.sLx = -0.6; t.sRx = -0.6; t.sLz = -0.45; t.sRz = 0.45; t.eL = -0.5; t.eR = -0.5;
      t.tL = -0.25; t.kL = 0.45; t.tR = -0.15; t.kR = 0.35;
      t.bob = -0.05;
    } else if (a === "KO") {
      t.sRx = -2.85; t.sRz = 0.2; t.eR = -0.2;
      t.sLx = -0.4; t.sLz = -0.25; t.eL = -0.6;
      t.chX = -0.08; t.hdX = -0.12;
      t.bob = breathe * 0.004;
    }

    const kBlend = 1 - Math.exp(-dt * (a === "Dodge" ? 30 : 14)),
      c = s.cur;
    const legBlend = moving ? 1 - Math.exp(-delta * 55) : kBlend;
    for (const key of K) c[key] += (t[key] - c[key]) * (LEG_KEYS.has(key) ? legBlend : kBlend);
    if (!moving) s.contact[0] = s.contact[1] = 1;
    // every footfall sends a small jolt up the body: the chest dips, the head and hair nod after it
    for (let i = 0; i < 2; i++) {
      if (moving && s.contact[i] > 0.5 && s.planted[i] <= 0.5) s.impact.v += 1.4 + 2.6 * r;
      s.planted[i] = s.contact[i];
    }
    s.impact.v += (-280 * s.impact.x - 17 * s.impact.v) * dt;
    s.impact.x = Math.max(-0.4, Math.min(0.4, s.impact.x + s.impact.v * dt));

    const R = rig;
    R.lL.thigh.rotation.x = c.tL;
    R.lR.thigh.rotation.x = c.tR;
    // feet track closer to the midline at speed, and the swinging leg swings a little wide
    const narrow = moving ? 0.03 * Math.min(1, s.spd / 8) : 0;
    R.lL.thigh.rotation.z = -0.035 + narrow - 0.015 * (1 - s.contact[0]) * (moving ? 1 : 0);
    R.lR.thigh.rotation.z = 0.035 - narrow + 0.015 * (1 - s.contact[1]) * (moving ? 1 : 0);
    R.lL.knee.rotation.x = c.kL;
    R.lR.knee.rotation.x = c.kR;
    R.aL.shoulder.rotation.set(c.sLx, 0, c.sLz);
    R.aR.shoulder.rotation.set(c.sRx, 0, c.sRz);
    R.aL.shoulder.rotation.y = -c.sLx * 0.18;
    R.aR.shoulder.rotation.y = -c.sRx * 0.18;
    R.aL.shoulder.position.y = 0.43 + Math.max(0, -c.sLx) * 0.018;
    R.aR.shoulder.position.y = 0.43 + Math.max(0, -c.sRx) * 0.018;
    R.aL.elbow.rotation.x = c.eL;
    R.aR.elbow.rotation.x = c.eR;
    // Crucial: always set base chest, hips, and head rotations so they do not accumulate across frames!
    R.chest.rotation.set(c.chX, c.chY, c.chZ);
    R.hips.rotation.set(0, c.hipY, c.hipZ);
    R.head.rotation.set(c.hdX, c.hdY, 0);
    R.pivot.position.y = 0.925 + c.bob - (a === "Dodge" ? Math.sin(rollProgress * PI) * 0.3 : 0);
    R.pivot.rotation.x = a === "Dodge" ? sm(rollProgress) * PI * 2 : 0;
    R.pivot.position.x = c.sway;

    // Lean into turns
    const fw = world.current.tmp.set(0, 0, 1).applyQuaternion(world.current.q),
      yaw = Math.atan2(fw.x, fw.z),
      turn = Number.isNaN(s.yaw) ? 0 : Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw)) / Math.max(dt, 1e-3);
    s.yaw = yaw;
    s.bank += ((moving ? Math.max(-0.22, Math.min(0.22, turn * 0.035)) : 0) - s.bank) * Math.min(1, dt * 6);
    R.pivot.rotation.z = -s.bank;
    // the chest follows the lean, the head stays level, and it tips with an idle weight shift
    R.chest.rotation.z += s.bank * 0.4;
    R.head.rotation.z = s.bank * 0.6 + (a === "Idle" ? Math.sin(s.time * 0.35) * 0.04 : 0);
    // the head (and the eyes, further still) turns into a turn before the body follows
    s.look += ((moving ? Math.max(-0.4, Math.min(0.4, turn * 0.12)) : 0) - s.look) * Math.min(1, dt * 5);
    R.chest.rotation.y += s.look * 0.3;
    R.head.rotation.y += s.look * 0.7;
    R.chest.rotation.x += s.impact.x * 0.05;
    R.head.rotation.x -= s.impact.x * 0.035;

    // Landing impact
    if (a === "Jump") s.minVy = Math.min(s.minVy, s.vy);
    if (s.prev === "Jump" && a !== "Jump") {
      s.land.v += Math.min(10, -s.minVy) * 1.9;
      s.minVy = 0;
    }
    s.prev = a;
    s.land.v += (-170 * s.land.x - 13 * s.land.v) * dt;
    s.land.x = Math.max(-0.15, Math.min(1.2, s.land.x + s.land.v * dt));
    const L = Math.max(0, s.land.x);
    R.pivot.position.y -= L * 0.17;
    R.lL.thigh.rotation.x -= L * 0.95;
    R.lR.thigh.rotation.x -= L * 0.95;
    R.lL.knee.rotation.x += L * 1.6;
    R.lR.knee.rotation.x += L * 1.6;
    R.chest.rotation.x += L * 0.3;
    R.aL.shoulder.rotation.z -= L * 0.25;
    R.aR.shoulder.rotation.z += L * 0.25;
    const breath = a === "Run" ? 0.018 : 0.01;
    R.chest.scale.set(1 + breathe * breath, 1 + breathe * breath * 0.6, 1 + breathe * breath);

    R.lL.foot.rotation.x = c.fL - R.lL.thigh.rotation.x - R.lL.knee.rotation.x;
    R.lR.foot.rotation.x = c.fR - R.lR.thigh.rotation.x - R.lR.knee.rotation.x;
    // toes turned slightly out
    R.lL.foot.rotation.y = -0.08;
    R.lR.foot.rotation.y = 0.08;

    if (a === "Idle" || moving) {
      // Align the lowest sole with the collider's base after all pose offsets
      R.root.updateWorldMatrix(true, true);
      const { inverse, transform, point } = R.contact;
      inverse.copy(R.root.matrixWorld).invert();
      let lowest = Infinity;
      for (const leg of [R.lL, R.lR]) {
        transform.multiplyMatrices(inverse, leg.foot.matrixWorld);
        for (const corner of R.soleCorners)
          lowest = Math.min(lowest, point.copy(corner).applyMatrix4(transform).y);
      }
      R.pivot.position.y += 0.006 - lowest;
    }

    R.root.updateWorldMatrix(true, true);
    R.contact.inverse.copy(R.root.matrixWorld).invert();
    [R.lL, R.lR].forEach((leg, index) => {
      const shadow = R.footShadows[index];
      shadow.visible = a === "Idle" || moving;
      R.contact.transform.multiplyMatrices(R.contact.inverse, leg.foot.matrixWorld);
      const ankle = R.contact.point.set(0, 0, 0.05).applyMatrix4(R.contact.transform);
      shadow.position.set(ankle.x, 0.003, ankle.z);
      shadow.material.opacity = Math.max(0, 1 - Math.max(0, ankle.y - 0.065) * 5);
      shadow.rotation.z = -c.hipY;
    });

    // Local player actions: door reach, sword swings, blocking guard, drinking, sitting
    if (reaching) {
      const tt = (performance.now() - reach.start) / 1000;
      if (tt >= 0 && tt <= REACH_TIME) {
        const rise = Math.min(1, tt / 0.22), fall = Math.min(1, (REACH_TIME - tt) / 0.28),
          kk = Math.sin((Math.min(rise, fall) * PI) / 2);
        R.aR.shoulder.rotation.set(-1.35 * kk + c.sRx * (1 - kk), 0.18 * kk, c.sRz);
        R.aR.elbow.rotation.x = -0.25 * kk + c.eR * (1 - kk);
      }

      const at = (performance.now() - combat.attack) / 1000,
        swinging = at >= 0 && at < ATTACK_TIME;
      s.guard += ((combat.defend && !swinging ? 1 : 0) - s.guard) * (1 - Math.exp(-dt * 16));
      // with no equipment data the hero draws his own sword to fight; equipped weapons are always in hand
      const drawn = !equipment && (swinging || s.guard > 0.05);
      if (drawn !== (R.blade.parent === R.aR.hand)) R.wield(drawn);
      const gear = R.gear,
        rightHeld = drawn || gear.swordR.group.visible;
      if (swinging) {
        const w = Math.min(1, at / 0.1, (ATTACK_TIME - at) / 0.2),
          u = sm(Math.max(0, Math.min(1, (at - 0.15) / 0.13))),
          left = combat.attackHand === "offhand",
          arm = left ? R.aL : R.aR,
          side = left ? -1 : 1,
          armed = left ? gear.swordL.group.visible : rightHeld;
        if (armed) {
          // overhead wind-up, fast downward cut, then recover
          arm.shoulder.rotation.set(mix(left ? c.sLx : c.sRx, -2.7 + 2.1 * u, w), 0, mix(left ? c.sLz : c.sRz, side * 0.15, w));
          arm.elbow.rotation.x = mix(left ? c.eL : c.eR, -1.3 + 1.15 * u, w);
        } else {
          // bare fist: a straight punch thrown from the guard and pulled back
          const punch = Math.sin(PI * Math.min(1, at / 0.32));
          arm.shoulder.rotation.set(mix(left ? c.sLx : c.sRx, -1.55, punch), 0, mix(left ? c.sLz : c.sRz, -side * 0.12, punch));
          arm.elbow.rotation.x = mix(-1.3, -0.15, punch);
        }
        R.chest.rotation.y += side * (0.25 - 0.55 * u) * w;
        R.chest.rotation.x += 0.12 * u * w;
      } else if (s.guard > 0.001) {
        const g = s.guard;
        R.aR.shoulder.rotation.set(mix(c.sRx, -1.0, g), 0, mix(c.sRz, -0.3, g));
        R.aR.elbow.rotation.x = mix(c.eR, -0.9, g);
        R.aL.shoulder.rotation.set(mix(c.sLx, -1.1, g), 0, mix(c.sLz, 0.2, g));
        R.aL.elbow.rotation.x = mix(c.eL, -1.5, g);
        R.chest.rotation.x += 0.1 * g;
      }

      // Drinking: the flask comes up to the lips, the head tips back, the cork is out while it pours
      const drinking = (performance.now() - combat.drink) / DRINK_TIME_MS;
      if (drinking >= 0 && drinking < 1) {
        const lift = sm(Math.min(1, drinking / 0.28)) * sm(Math.min(1, (1 - drinking) / 0.25)),
          tip = Math.sin(PI * Math.min(1, Math.max(0, (drinking - 0.2) / 0.65)));
        R.gear.flask.visible = true;
        R.gear.cork.visible = drinking < 0.2 || drinking > 0.85;
        drinkingArm(R.aL, lift, tip);
        R.head.rotation.x -= (0.06 + 0.16 * tip) * lift;
      } else {
        R.gear.flask.visible = isPotion(equipment?.offhand);
        R.gear.cork.visible = true;
      }

    } else {
      R.gear.flask.visible = isPotion(equipment?.offhand);
      R.gear.cork.visible = true;
    }

    const seat = reaching ? seated.current : null;
    const pose = npcPose?.current;
    if (seat || pose?.sitting) {
        const hip = seat ? (seat.top - seat.base) / S + 0.09 : 0.59,
          lift = Math.asin(Math.max(-0.6, Math.min(0.9, (0.5 - (hip - 0.02)) / 0.43)));
        R.pivot.position.set(0, hip, 0);
        R.pivot.rotation.set(0, 0, 0);
        R.hips.rotation.set(0, 0, 0);
        for (const [leg, side] of [[R.lL, -1], [R.lR, 1]] as const) {
          leg.thigh.rotation.set(-PI / 2 - lift, 0, side * 0.12);
          leg.knee.rotation.x = PI / 2 + lift;
          leg.foot.rotation.x = 0;
        }
        R.aL.shoulder.rotation.set(-0.45, 0, -0.12);
        R.aR.shoulder.rotation.set(-0.45, 0, 0.12);
        R.aL.elbow.rotation.x = R.aR.elbow.rotation.x = -0.85;
        R.chest.rotation.set(-0.05, c.chY * 0.5, 0);
        R.footShadows.forEach((m) => (m.visible = false));
    }
    if (pose) {
      if (pose.cheer > 0) {
        R.aR.shoulder.rotation.x = -1.8 - 0.65 * pose.cheer;
        R.aL.shoulder.rotation.x = -1.5 - 0.65 * pose.cheer;
      }
      if (pose.punch > 0) {
        const arm = pose.leftPunch ? R.aL : R.aR;
        arm.shoulder.rotation.x -= 0.8 * pose.punch;
        arm.elbow.rotation.x *= 1 - pose.punch;
      }
      if (pose.recovery === "drinking") {
        R.gear.flask.visible = true;
        R.gear.cork.visible = false;
        drinkingArm(R.aL, 1, 0.75);
      } else if (pose.recovery === "bandaging") {
        R.chest.rotation.x += 0.16;
        R.aR.shoulder.rotation.x = -0.72;
        R.aL.shoulder.rotation.x = -0.58;
        R.aR.elbow.rotation.x = -1.3;
        R.aL.elbow.rotation.x = -1.05;
      }
    }

    if (barrier.current) barrier.current.visible = (a === "Block" || (reaching && s.guard > 0.12)) && isShield(equipment?.offhand);

    // Hands: fingers loosely curled at rest, clenching with effort and closed around the tool / sword.
    const effort = a === "Run" ? 0.42 + 0.4 * r : a === "Walk" ? 0.3 : a === "Dodge" || a === "Jump" ? 0.6
      : a === "Punch" || a === "Kick" || a === "Block" || a === "Victory" ? 0.95 : a === "Hit" || a === "KO" ? 0.15
      : 0.24 + (s.fidget.kind === 2 ? s.fidget.pulse * 0.45 : 0);
    const hasTool = !!roleGear?.tool;
    const gripR = hasTool || (reaching && !equipment && (s.guard > 0.05)) || R.gear.swordR.group.visible ? 1 : 0;
    const gripL = R.gear.swordL.group.visible || R.gear.flask.visible ? 1 : 0;
    const grip = [gripL, gripR];

    [R.aL, R.aR].forEach((arm, i) => {
      const side = i ? 1 : -1, swingX = arm.shoulder.rotation.x,
        vel = (swingX - s.armPrev[i]) / Math.max(dt, 1e-3);
      s.armPrev[i] = swingX;
      const loose = (moving ? 1 - 0.6 * r : 0.5) * (grip[1] && i ? 0 : 1);
      s.wrist[i] += (Math.max(-0.45, Math.min(0.45, -vel * 0.07)) * loose - s.wrist[i]) * (1 - Math.exp(-dt * 9));
      const ahead = Math.max(0, -swingX);
      arm.hand.rotation.set(s.wrist[i] + (grip[1] && i ? 0 : 0.06), -side * (0.22 + 0.3 * ahead) * loose, 0);
    });
    [R.aL, R.aR].forEach((arm, i) => {
      s.fist[i] += (Math.max(effort, grip[i]) - s.fist[i]) * (1 - Math.exp(-dt * 14));
      arm.fist.morphTargetInfluences![0] = s.fist[i];
    });

    // Eyes: the gaze darts between resting points, and the upper lids sweep down to blink
    const gaze = s.gaze;
    gaze.next -= dt;
    if (gaze.next <= 0) {
      gaze.next = 0.5 + Math.random() * 2.2;
      const ahead = Math.random() < 0.45;
      gaze.tx = ahead ? 0 : (Math.random() - 0.5) * 0.3;
      gaze.ty = ahead ? 0 : (Math.random() - 0.5) * 0.12;
    }
    const dart = 1 - Math.exp(-dt * 30);
    gaze.x += (gaze.tx - gaze.x) * dart;
    gaze.y += (gaze.ty - gaze.y) * dart;
    s.blink -= dt;
    if (s.blink <= 0) s.blink = 2.5 + Math.random() * 3;
    const closing = s.blink < 0.16 ? Math.sin((1 - s.blink / 0.16) * PI) : 0;
    R.eyes.forEach((eye) => eye.rotation.set(-gaze.y, Math.max(-0.35, Math.min(0.35, gaze.x + s.look * 0.6)), 0));
    // the lids ride the eyeball, dropping as the gaze lowers
    R.lids.forEach((lid) => (lid.rotation.x = closing * 0.74 + Math.max(0, -gaze.y) * 0.6));

    // Hair springs behind head motion
    s.hair.x += ((-lv.z * 0.012 - Math.max(0, s.vy) * 0.006 + Math.min(0, s.vy) * 0.008 + s.impact.x * 0.12) - s.hair.x) * Math.min(1, dt * 7);
    s.hair.z += (lv.x * 0.012 - s.hair.z) * Math.min(1, dt * 7);
    R.hair.rotation.set(Math.max(-0.07, Math.min(0.07, s.hair.x)) + Math.sin(s.time * 3) * 0.004, 0, Math.max(-0.07, Math.min(0.07, s.hair.z)));

    // The scabbard bounces on its strap with every footfall and swings out with the sway
    if (R.scabbard.visible) {
      const py = R.pivot.position.y, vy = Number.isNaN(s.lastPivot) ? 0 : (py - s.lastPivot) / Math.max(dt, 1e-3);
      const kick = Math.max(-25, Math.min(25, (vy - s.pivotVy) / Math.max(dt, 1e-3)));
      s.lastPivot = py;
      s.pivotVy = vy;
      const kScab = s.scab;
      kScab.v += (kick * 0.012 - 160 * kScab.x - 11 * kScab.v) * dt;
      kScab.x = Math.max(-0.14, Math.min(0.14, kScab.x + kScab.v * dt));
      kScab.vz += (-c.sway * 30 - s.bank * 4 - 120 * kScab.z - 9 * kScab.vz) * dt;
      kScab.z = Math.max(-0.1, Math.min(0.1, kScab.z + kScab.vz * dt));
      R.scabbard.quaternion.copy(SHEATHED).multiply(_swing.setFromEuler(_euler.set(kScab.x, 0, kScab.z)));
    }

    // Cloth simulation
    if (R.cape.mesh.visible || R.tabard.mesh.visible) {
      R.root.updateWorldMatrix(true, true);
      const w = world.current;
      w.inv.copy(out.matrixWorld).invert();
      w.spheres.length = 0;
      for (const col of R.colliders) {
        const v = new Vector3();
        col.o.getWorldPosition(v);
        w.spheres.push({ p: v, r: col.r * S * 1.02 });
      }
      const anchor = (list: Vector3[], from: Object3D) => list.map((v) => from.localToWorld(v.clone()));
      const speed = Math.min(1, s.vel.length() / 8),
        airborne = a === "Jump" ? 1 : 0;
      R.backPlane.point.set(0, 0, -0.163).applyMatrix4(R.chest.matrixWorld);
      R.backPlane.normal.set(0, 0, -1).transformDirection(R.chest.matrixWorld);
      (w.airflow ??= new Vector3()).set(
        Math.sin(s.time * 1.7) * 0.65 - Math.max(-4, Math.min(4, lv.x * 0.8 + turn * 0.45)),
        speed * 0.8,
        -(1 + speed * speed * 7 + airborne * 2)
      ).applyQuaternion(w.q);
      if (R.cape.mesh.visible) {
        R.cape.update(
          dt,
          w.inv,
          anchor(R.capeA, R.chest),
          w.spheres,
          s.time,
          { gravity: -9.5 - airborne * 2, wind: 1.2 + speed * 2.4, drag: 0.02, damp: 0.975, airflow: w.airflow, follow: 0.8 },
          R.backPlane,
          R.chest.matrixWorld
        );
      }
      if (R.tabard.mesh.visible) {
        R.tabard.update(
          dt,
          w.inv,
          anchor(R.tabardA, R.chest),
          w.spheres,
          s.time,
          { gravity: -9.5, wind: 0.5 + speed * 1.6, drag: 0.04, damp: 0.98, follow: 0.7 },
          undefined,
          R.hips.matrixWorld
        );
      }
    }
  });

  return (
    <group ref={outer}>
      <mesh ref={barrier} position={[0, 1.05, 0]} visible={false}>
        <sphereGeometry args={[1.05, 22, 16]} />
        <meshStandardMaterial color="#60efff" emissive="#0ea5e9" emissiveIntensity={1.5} transparent opacity={0.24} depthWrite={false} />
      </mesh>
    </group>
  );
}
