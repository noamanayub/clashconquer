import { memo, useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  Bone,
  type BufferGeometry,
  Color,
  Euler,
  type ColorRepresentation,
  DoubleSide,
  FrontSide,
  Group,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  ShaderChunk,
  Skeleton,
  SkinnedMesh,
  Vector2,
  Vector3,
} from "three";
import {
  CAPE_COLORS,
  DRINK_TIME_MS,
  ITEM_DEFINITIONS,
  SKIN_COLORS,
  STRIKE_CONTACT_MS,
  isArtisanGear,
  isPotion,
  isShield,
  weaponAbility,
  type PublicEquippedItems,
} from "@clash/shared";
import { DODGE_TIME } from "@clash/shared/motion";
import { SwordRibbon } from "./Vfx";
import { ATTACK_TIME, BOXING_STANCE_TIMEOUT_MS, REACH_TIME, combat, reach, type PunchKind } from "./doors";
import { seated } from "./seats";
import { SCALE, gait, gaitPhaseDistance } from "./gait";
import { HIP_X, SHOULDER_X, body, type BodyMat } from "./avatar-body";
import { FLESH, bodyShape, fitted, warpPoint, type BodyShape } from "./body-shape";
import { humanBody, linenMaterial } from "./human-body";
import { Cloth, skirtSkeleton, type ClothSurface } from "./avatar-cloth";
import { outfitBody } from "./outfit-cuts";
import { clothMaterial, outfitMaterials, type Outfit } from "./outfits";
import { simplified } from "./avatar-lod";
import { PI, clamp, mix, type V3 } from "./avatar-geo";
import { armorParts, bagParts, gearMats, helmetParts, isSword, shieldLooks, swordMaterials, type SwordId } from "./avatar-gear";
import { eyeTexture, faceSurface, headParts, neckGeometry } from "./avatar-head";
import { underHat } from "./head-hair";
import { playerLook, skinTone, type FaceLook } from "./face-looks";
import { skeletonMaterials, skeletonParts, type SkeletonPart } from "./skeleton-body";
import { SHEATH, SWORD_GRIP, shoes, sword } from "./avatar-parts";
import { bodyHands, handSkin } from "./hand-model";
import { canvasTexture, capeTexture, nrm, sharedTexture, skinRoughness, strandNormalTexture, strandTexture, bodyHairTexture, tex } from "./avatar-textures";
import { foliageWindTime } from "./wind";
import { levelBlade, lowestPart, rollParts, rollPose, type RollPart } from "./avatar-roll";
import { buildUsed, poseUsing } from "./avatar-using";
import { BACK, CORK_POP, SWAP, usingKind } from "./using";
import { buildNpcGear, type RoleGear } from "./npc-gear";
import { createGearModel } from "./GearModel";
import { ShieldBarrier } from "./ShieldBarrier";
import { playerBody, playerDress, type AvatarLook } from "./player-look";
import { isBackhand } from "./first-person-swing";

export type { RoleGear };
export type AnimationName = "Idle" | "Walk" | "Run" | "Jump" | "Dodge" | "Punch" | "Kick" | "Block" | "Hit" | "KO" | "Victory";
export interface NpcAvatarPose {
  sitting: boolean;
  cheer: number;
  punch: number;
  leftPunch: boolean;
  recovery?: "bandaging" | "drinking";
  /** how far the drink has come, from 0 to 1 */
  drink?: number;
  cropWork?: { action: "sow" | "water" | "cut"; amount: number };
}

export interface AvatarProps {
  appearance: AvatarLook;
  equipment?: PublicEquippedItems;
  animation?: AnimationName;
  sprinting?: boolean;
  animated?: boolean;
  reaching?: boolean;
  highDetail?: boolean;
  roleGear?: RoleGear;
  npcPose?: RefObject<NpcAvatarPose>;
  sleeping?: RefObject<boolean>;
  shieldStamina?: number | RefObject<number>;
  reducedMotion?: boolean;
}

// =============================================================================================
// Procedural hero & NPC avatar. Geometry lives in the avatar-* modules (head, skinned body and clothes,
// hands, shoes, sword); this file dresses them in enhanced PBR materials (subsurface skin warmth,
// silky rim-lit hair, crisp metallic specular), hangs them on the skeleton, and animates with zero GC.
// =============================================================================================

// Lightweight subsurface warmth & rim-highlight shader injection on MeshStandardMaterial:
// looks warmer and more heroic than heavy MeshPhysicalMaterial while running ~2x faster on GPU!
function applySkinRim(
  mat: MeshStandardMaterial,
  tintHex: string,
  bodyHair?: { hairHex: string; strength: number },
) {
  const base = new Color(tintHex);
  const luma = 0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b;
  const warmth = new Color("#c4784d").lerp(new Color("#ff9c7e"), clamp((luma - 0.04) / 0.42));
  const rimTint = base.clone().multiply(warmth);
  const bhMap = bodyHair && bodyHair.strength > 0 ? bodyHairTexture() : null;
  const bhColor = bodyHair ? new Color(bodyHair.hairHex).multiplyScalar(0.82) : null;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSkinWarm = { value: rimTint };
    if (bhMap && bhColor && bodyHair) {
      shader.uniforms.uBodyHairMap = { value: bhMap };
      shader.uniforms.uBodyHairColor = { value: bhColor };
      shader.uniforms.uBodyHairStrength = { value: bodyHair.strength };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vBodyLocal;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBodyLocal = position;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform sampler2D uBodyHairMap;\nuniform vec3 uBodyHairColor;\nuniform float uBodyHairStrength;\nvarying vec3 vBodyLocal;",
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float bhChest = smoothstep(1.03, 1.12, vBodyLocal.y) * smoothstep(1.42, 1.33, vBodyLocal.y)
            * smoothstep(0.025, 0.065, vBodyLocal.z) * smoothstep(0.145, 0.06, abs(vBodyLocal.x));
          float bhArm = smoothstep(0.87, 0.94, vBodyLocal.y) * smoothstep(1.22, 1.13, vBodyLocal.y)
            * smoothstep(0.155, 0.195, abs(vBodyLocal.x));
          float bhShin = smoothstep(0.10, 0.19, vBodyLocal.y) * smoothstep(0.54, 0.42, vBodyLocal.y)
            * smoothstep(0.03, 0.065, abs(vBodyLocal.x)) * smoothstep(-0.025, 0.025, vBodyLocal.z);
          float bhMask = clamp(bhChest * 0.78 + bhArm * 0.9 + bhShin * 0.72, 0.0, 1.0);
          if (bhMask > 0.01) {
            float bhAng = atan(vBodyLocal.x, vBodyLocal.z);
            float bhStrand = texture2D(uBodyHairMap, vec2(bhAng * 1.4, vBodyLocal.y * 7.5)).a;
            float bhBlend = bhMask * bhStrand * uBodyHairStrength;
            diffuseColor.rgb = mix(diffuseColor.rgb, uBodyHairColor, bhBlend);
          }`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor + 0.08 * bhMask * uBodyHairStrength, 0.0, 1.0);`,
        );
    }
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uSkinWarm;")
      // light scatters through skin: it reaches a little past the edge of the shade, red furthest, blue hardly
      .replace("#include <lights_physical_pars_fragment>", ShaderChunk.lights_physical_pars_fragment.replace(
        "vec3 irradiance = dotNL * directLight.color;",
        "vec3 scatter = vec3(0.3, 0.12, 0.07); vec3 irradiance = saturate((dot(geometryNormal, directLight.direction) + scatter) / (1.0 + scatter)) * directLight.color;",
      ))
      // at the thin edge of an ear or a finger the normal turns past the eye and mirrors the whole sky: hold it back
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec3 toEye = normalize(vViewPosition);
        normal = normalize(normal + max(0.0, 0.16 - dot(normal, toEye)) * toEye);`)
      .replace(
        "#include <tonemapping_fragment>",
        `// a breath of warmth and a gentle rim, as strong as the light on the skin and never on lashes or in the ear
        float rim = pow(1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0), 3.2);
        gl_FragColor.rgb += uSkinWarm * vColor.rgb * (0.02 + rim * 0.1) * min(1.0, 3.0 * dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.6)));
        #include <tonemapping_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => (bhMap ? "avatar-skin-sss-v7-bh" : "avatar-skin-sss-v7");
  return mat;
}
function applyHairSheen(mat: MeshStandardMaterial, hairHex: string, animateTips = false) {
  const base = new Color(hairHex);
  const sheenTint = base.clone().lerp(new Color("#fff2dd"), 0.32);
  const scatterTint = base.clone().lerp(new Color("#c87c4c"), 0.25);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHairSheen = { value: sheenTint };
    shader.uniforms.uHairTint = { value: scatterTint };
    if (animateTips) shader.uniforms.uHairTime = foliageWindTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        animateTips
          ? "#include <common>\nuniform float uHairTime;\nvarying vec2 vHairUv;"
          : "#include <common>\nvarying vec2 vHairUv;",
      )
      .replace(
        "#include <begin_vertex>",
        animateTips
          ? `#include <begin_vertex>
          vHairUv = uv;
          float tipW = uv.y * uv.y;
          vec4 hwp = modelMatrix * vec4(transformed, 1.0);
          float breeze = sin(uHairTime * 2.4 + hwp.x * 3.1 + hwp.z * 2.7 + position.y * 11.0);
          float flutter = cos(uHairTime * 4.8 + position.x * 26.0 + position.z * 19.0) * 0.35;
          float sway = (breeze + flutter) * 0.0045 * tipW;
          transformed.x += sway;
          transformed.z += sway * 0.65;`
          : "#include <begin_vertex>\nvHairUv = uv;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform vec3 uHairSheen;\nuniform vec3 uHairTint;\nvarying vec2 vHairUv;",
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // Root-to-tip ambient occlusion so roots nest naturally against the skull
        diffuseColor.rgb *= mix(0.76, 1.04, smoothstep(0.0, 0.45, vHairUv.y));`,
      )
      .replace(
        "#include <tonemapping_fragment>",
        `// Dual-lobe anisotropic Marschner/Kajiya-Kay hair sheen (R cuticle + TRT internal scatter + TT rim)
        vec3 nView = normalize(normal);
        vec3 vDir = normalize(vViewPosition);
        float lightGate = min(1.0, 2.8 * dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.6)));
        vec3 tPrimary = normalize(nView + vec3(0.0, 0.12, 0.0));
        vec3 tSecond = normalize(nView - vec3(0.0, 0.18, 0.0));
        float lobeR = pow(max(dot(tPrimary, vDir), 0.0), 14.0) * 0.075;
        float lobeTRT = pow(max(dot(tSecond, vDir), 0.0), 6.0) * 0.055;
        float rimTT = pow(1.0 - max(dot(nView, vDir), 0.0), 2.8) * 0.065;
        gl_FragColor.rgb += (uHairSheen * (lobeR + rimTT) + uHairTint * lobeTRT) * lightGate;
        #include <tonemapping_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => (animateTips ? "avatar-hair-sheen-v4-wind" : "avatar-hair-sheen-v4");
  return mat;
}

/** wool: loose fibres catch the light where the cloth turns away, and hold it a little in the folds */
function applyWoolNap(mat: MeshStandardMaterial, hex: string) {
  const fuzz = new Color(hex).lerp(new Color("#ffe9d2"), 0.3);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFuzz = { value: fuzz };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uFuzz;")
      .replace(
        "#include <opaque_fragment>",
        `// scaled by the light already falling on the cloth, so it never glows at night
        float nap = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.2);
        outgoingLight += uFuzz * nap * 0.55 * dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.6));
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => "avatar-wool-nap-v1";
  return mat;
}

// ---- materials (cached per look) ----
type MatKey =
  | BodyMat
  | "face" | "flesh" | "eye" | "brow" | "scalp" | "hairCard"
  | "shoe" | "sole" | "blade" | "brass" | "grip" | "scabbard"
  | "cape";
type Mats = Record<MatKey, MeshStandardMaterial>;
type Surface = Parameters<typeof tex>[0];
const matCache = new Map<string, Mats>();

export function avatarMaterials(a: AvatarLook, roleGear?: RoleGear): Mats {
  const skeleton = !!roleGear?.skeleton, look = roleGear?.face ?? playerLook(a);
  const outfit = roleGear?.outfit, wear = outfit && "cut" in outfit ? outfit : null;
  const skinHex = skeleton ? "#dcd2b4" : skinTone(roleGear?.skinHex ?? SKIN_COLORS[a.skin]);
  const outfitKey = outfit
    ? `${outfit.jerkin}|${outfit.shirt}|${outfit.trousers}|${outfit.boot}|${outfit.mantle}|${outfit.strap ?? ""}|${outfit.metal ?? ""}|${wear?.cut ?? ""}`
    : "hero";
  const key = `${a.cape}|${a.hair}|${a.skin}|${skinHex}|${skeleton}|${outfitKey}|${look.key}`;
  let m = matCache.get(key);
  if (m) return m;
  const hairHex = skeleton ? "#2b2623" : look.hairHex,
    capeHex = skeleton ? (outfit?.mantle ?? "#3b1717") : (outfit?.mantle ?? CAPE_COLORS[a.cape]),
    // every avatar geometry carries vertex colours (seams, wear, contact shading)
    std = (color: ColorRepresentation, surface: Surface | null, roughness: number, extra: object = {}) =>
      new MeshStandardMaterial({ color, roughness, vertexColors: true, ...(surface ? { map: tex(surface), normalMap: nrm(surface) } : {}), ...extra }),
    skin = (extra: object = {}, withBodyHair = false) =>
      applySkinRim(
        new MeshStandardMaterial({
          color: skinHex,
          map: tex("skin"),
          normalMap: nrm("skin"),
          normalScale: new Vector2(0.48, 0.48),
          roughnessMap: skinRoughness(),
          roughness: 0.86,
          vertexColors: true,
          shadowSide: FrontSide, // or the jaw would throw no shadow on the neck
          ...extra,
        }),
        skinHex,
        withBodyHair && !skeleton && !look.female
          ? { hairHex, strength: look.age >= 24 ? 0.58 : 0.36 }
          : undefined,
      ),
    hair = (card: boolean) =>
      applyHairSheen(
        new MeshStandardMaterial({
          color: hairHex,
          map: strandTexture(card, card ? 2 : 1),
          normalMap: strandNormalTexture(card),
          normalScale: new Vector2(card ? 0.65 : 0.45, card ? 0.65 : 0.45),
          alphaTest: 0.4,
          alphaToCoverage: true,
          side: DoubleSide,
          roughness: card ? 0.56 : 0.66,
          envMapIntensity: 0.52,
          vertexColors: true,
        }),
        hairHex,
        card,
      ),
    nap = sharedTexture("wool:cloth-normal", () => {
      const t = nrm("wool").clone();
      t.repeat.set(6, 13);
      t.needsUpdate = true;
      return t;
    });

  m = {
    skin: skin({}, true),
    face: skin({ color: "#ffffff", alphaTest: 0.5, ...faceSurface(look, roleGear && !roleGear.player ? 512 : 1024) }),
    flesh: skin({ side: DoubleSide }),
    eye: new MeshStandardMaterial({ map: eyeTexture(look.iris), roughness: 0.08, metalness: 0.12, vertexColors: true }),
    brow: std(look.browHex, null, 0.68, { side: DoubleSide }),
    scalp: hair(false),
    hairCard: hair(true),
    jerkin: std(outfit?.jerkin ?? "#5c3e28", "leather", 0.58),
    mantle: applyWoolNap(std(capeHex, "wool", 0.92), capeHex),
    shirt: std(outfit?.shirt ?? "#d4c7ac", "linen", 0.88),
    trousers: std(outfit?.trousers ?? "#3c404a", "twill", 0.88),
    metal: std(outfit?.metal ?? "#c49a52", "metal", 0.28, { metalness: 0.94 }),
    strap: std(outfit?.strap ?? "#7e5330", "leather", 0.58),
    boot: std(outfit?.boot ?? "#402c1f", "leather", 0.52),
    shoe: std(outfit?.boot ?? "#402c1f", "leather", 0.52),
    sole: std("#4a3524", "leather", 0.85),
    blade: std("#d5dbe4", "metal", 0.18, { metalness: 0.96 }),
    brass: std(outfit?.metal ?? "#be924b", "metal", 0.28, { metalness: 0.93 }),
    grip: std("#3b2a1f", "wrap", 0.72),
    scabbard: std("#35261e", "leather", 0.55),
    cape: applyWoolNap(new MeshStandardMaterial({ map: capeTexture(capeHex), normalMap: nap, normalScale: new Vector2(1.2, 1.2), alphaTest: 0.5, side: DoubleSide, roughness: 0.94 }), capeHex),
  };
  if (wear) { Object.assign(m, outfitMaterials(wear)); m.shoe = m.boot; }
  else if (!skeleton) {
    const cloth = { jerkin: "leather", mantle: "wool", shirt: "linen", trousers: "twill", strap: "leather", boot: "leather" } as const;
    for (const slot of Object.keys(cloth) as (keyof typeof cloth)[]) m[slot] = clothMaterial(cloth[slot], `#${m[slot].color.getHexString()}`, 0.36);
  }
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
  { at: HELD_AT, rotation: HELD } = SWORD_GRIP,
  HAIR_PIVOT = 0.15;

function buildRig(mats: Mats, look: FaceLook, includeNpcGear = false, undead = false, shape: BodyShape = bodyShape("average"), wear: Outfit | null = null, bare = false) {
  const root = new Group();
  root.scale.setScalar(S);
  const pivot = grp(root, [0, 0.93, 0]),
    hips = grp(pivot),
    chest = grp(hips, [0, 0.06, 0]),
    head = grp(chest, [0, 0.55, 0]);

  // head: sculpted face, real eyeballs behind the lids, ears, brows, layered hair
  const H = headParts(look, includeNpcGear);
  add(head, H.face, mats.face);
  add(head, H.flesh, mats.flesh);
  add(head, H.brows, mats.brow, false);
  const scalpMesh = add(head, H.scalp, mats.scalp);
  const eyes = [-1, 1].map((s) => {
      const eye = add(head, H.eye, mats.eye, false);
      eye.position.set(s * H.eyeAt[0], H.eyeAt[1], H.eyeAt[2]);
      eye.scale.setScalar(H.eyeScale);
      return eye;
    }),
    lids = [-1, 1].map((s, i) => {
      const lid = add(head, H.lid[i], mats.flesh, false);
      lid.position.set(s * H.eyeAt[0], H.eyeAt[1], H.eyeAt[2]);
      lid.scale.setScalar(H.eyeScale);
      return lid;
    }),
    // the longer hair sways about the crown
    hair = grp(head, [0, HAIR_PIVOT, 0]);
  for (const geo of [H.layers, H.locks]) add(hair, geo, mats.hairCard).position.y = -HAIR_PIVOT;

  const [handL, handR] = bodyHands(includeNpcGear, shape.female),
    handMat = handSkin(mats.skin, !shape.female && !undead ? look.hairHex : undefined),
    feet = shoes();
  const arm = (s: number) => {
    const shoulder = grp(chest, [s * (SHOULDER_X + shape.shoulder), 0.43, 0]),
      elbow = grp(shoulder, [0, -0.29, 0]),
      hand = grp(elbow, [0, -0.26, 0]),
      fist = add(hand, s < 0 ? handL : handR, handMat);
    fist.morphTargetInfluences![0] = 0.08; // loosely curled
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

  // the dead keep the rig but not the flesh; hands and head stay, unseen, so the poses need not know
  if (undead) root.traverse((o) => { if (o instanceof Mesh) o.visible = false; });

  // body and clothes: continuous skinned meshes, so joints bend without gaps
  root.updateWorldMatrix(true, true);
  const bones = [
    hips, chest, head,
    aL.shoulder, aL.elbow, aL.hand,
    aR.shoulder, aR.elbow, aR.hand,
    lL.thigh, lL.knee, lL.foot,
    lR.thigh, lR.knee, lR.foot,
  ], skeleton = wear?.skirt ? skirtSkeleton(bones) : new Skeleton(bones);
  // the build scales the neck only below the ring that holds the head; carry half of that on up
  const thick = 1 + ((shape.female ? shape.neck / 0.85 : shape.neck) - 1) * 0.55;
  const worn: [string, BufferGeometry, Material][] = undead
    ? Object.entries(skeletonParts()).map(([m, geo]) => [m, geo, skeletonMaterials()[m as SkeletonPart]])
    : bare
      // few fight at once, and the lighter linen lets skin through at the waist
      ? Object.entries(humanBody(shape)).map(([m, geo]) => [m, m === "neck" ? neckGeometry(geo, look, thick, shape.female) : geo, m === "shorts" || m === "top" ? linenMaterial() : mats.skin])
      // lighter first, then fitted, so the slow simplifier runs once for all builds
      : Object.entries(wear ? outfitBody(wear.cut) : body()).map(([m, geo]) => {
        const fit = fitted(simplified(geo, includeNpcGear), shape);
        return [m, m === "skin" ? neckGeometry(fit, look, thick) : fit, mats[m as BodyMat]];
      });
  for (const [m, geo, mat] of worn) {
    const mesh = new SkinnedMesh(geo, mat);
    mesh.name = m;
    mesh.castShadow = mesh.receiveShadow = m !== "glow";
    root.add(mesh);
    mesh.bind(skeleton);
  }
  // the head sits low on the neck and a little forward of it
  head.position.set(0, 0.54, 0.005);
  head.scale.setScalar(1.03);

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
  const shields: Record<string, Object3D> = {}, backShields: Record<string, Object3D> = {};
  for (const [id, look] of Object.entries(shieldLooks())) {
    shields[id] = piece(aL.hand, look, [-0.07, 0.08, 0], -PI / 2);
    backShields[id] = piece(chest, look, [0, 0.24, -0.178], PI);
  }
  const { used, cork } = buildUsed(aL, aR, !includeNpcGear);
  const HM = helmetParts(), AR = armorParts();
  const onChest = (g: BufferGeometry) => fitted(g, shape, [0, 0.99, 0]), onThigh = (g: BufferGeometry, i: number) => fitted(g, shape, [i ? HIP_X : -HIP_X, 0.91, 0]), onKnee = (g: BufferGeometry, i: number) => fitted(g, shape, [i ? HIP_X : -HIP_X, 0.48, 0]);
  // room for every skull and for a kerchief under it, measured from the brow
  const roomy = (hat: Object3D) => { hat.scale.multiplyScalar(1.05); hat.position.y -= 0.0035; return hat; };
  const helmets: Record<string, Object3D> = {
    leather_helmet: roomy(piece(head, [[HM.leather, gm.leather]])),
    iron_helmet: roomy(piece(head, [[HM.iron, gm.steel], [HM.ironTrim, gm.brass]])),
  };
  const armor: Record<string, Object3D> = {
    leather_tunic: piece(chest, [[onChest(AR.tunic), gm.tan], [onChest(AR.tunicTrim), gm.leather]]),
    chest_armor: piece(chest, [[onChest(AR.cuirass), gm.steel], [onChest(AR.cuirassTrim), gm.brass]]),
    guard_uniform: piece(chest, [[onChest(AR.coat), gm.red], [onChest(AR.coatTrim), gm.steel]]),
  };
  const greaves: Record<string, Object3D[]> = {
    leather_pants: [lL, lR].map((leg, i) => piece(leg.thigh, [[onThigh(AR.greave, i), gm.leather]])),
    iron_pants: [lL, lR].flatMap((leg, i) => [piece(leg.thigh, [[onThigh(AR.greave, i), gm.steel]]), piece(leg.knee, [[onKnee(AR.kneeCop, i), gm.steel]])]),
  };
  const BG = bagParts(), bag = piece(chest, [[BG.body, gm.leather], [BG.trim, gm.brass]], [0, 0.2, -0.235]);

  // NPC role gear (only instantiated for NPCs so player startup skips all 14 NPC props!)
  const npc = includeNpcGear ? buildNpcGear(gm) : null;
  if (npc) {
    for (const hat of Object.values(npc.hats)) head.add(roomy(hat));
    for (const apron of Object.values(npc.aprons)) chest.add(apron);
    aL.hand.add(npc.shackle);
    for (const tool of Object.values(npc.tools)) {
      aR.hand.add(tool);
      tool.position.set(...HELD_AT);
      tool.quaternion.copy(HELD);
    }
  }

  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    if (!(o instanceof SkinnedMesh) && !o.geometry.userData.final) o.geometry = simplified(o.geometry, includeNpcGear);
    // buckles, fingers and trims are lost inside the body's own shadow
    if (!(o instanceof SkinnedMesh) && o.castShadow) {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      o.castShadow = o.geometry.boundingSphere!.radius > 0.12;
    }
  });

  const proxy = (parent: Object3D, pos: V3, r: number, to?: V3) => ({ o: grp(parent, pos), end: to && grp(parent, to), r });
  const colliders = [
    proxy(chest, [-0.075, 0.33, -0.005], 0.125 * shape.chest[2], [0.075, 0.33, -0.005]),
    proxy(chest, [-0.06, 0.14, 0], 0.118 * Math.max(...shape.ribs), [0.06, 0.14, 0]), proxy(hips, [0, -0.02, 0], 0.147 * Math.max(...shape.hips)),
    ...[lL, lR].flatMap((l) => [proxy(l.thigh, [0, -0.1, 0], 0.11, [0, -0.2, 0]), proxy(l.thigh, [0, -0.2, 0], 0.1, [0, -0.43, 0]), proxy(l.knee, [0, 0, 0], 0.085, [0, -0.32, 0])]),
    ...[aL, aR].flatMap((a) => [proxy(a.shoulder, [0, -0.08, 0], 0.085), proxy(a.shoulder, [0, -0.08, 0], 0.065, [0, -0.29, 0]), proxy(a.elbow, [0, 0, 0], 0.055, [0, -0.3, 0])]),
  ];
  const sheathProxy = proxy(scabbard, [0, 0.07, 0], 0.03, [0, 0.71, 0]);
  colliders.push(sheathProxy);

  // Simulated cloth: the cape hangs from under the cowl, a tabard from under the belt. The cape is
  // cut wider than the line it hangs from, so it falls in folds instead of a flat sheet.
  const cape = new Cloth(13, 13, (j) => 0.34 + j * 0.013, 0.9, S, mats.cape),
    tabard = new Cloth(5, 9, (j) => 0.15 + j * 0.003, 0.34, S, mats.cape);

  // anchors in chest space: the cape follows the curve of the upper back, gathered into pleats, and
  // passes over the scabbard rather than through it
  const capeAnchors = (sheathed: boolean) => Array.from({ length: 13 }, (_, i) => {
      const a = (i / 12 - 0.5) * 1.6, x = Math.sin(a) * 0.172,
        over = sheathed ? 0.052 * Math.exp(-(((x - 0.098) / 0.045) ** 2)) : 0;
      return new Vector3(x, 0.41, 0.004 - Math.cos(a) * 0.138 + 0.012 * Math.cos((i * PI) / 2) - over);
    }),
    capeOverSheath = capeAnchors(true), capeOverBack = capeAnchors(false),
    tabardA = Array.from({ length: 5 }, (_, i) => new Vector3((i / 4 - 0.5) * 0.15, 0.04, 0.119));
  // the cloth hangs from the build it is worn on
  for (const p of [...capeOverSheath, ...capeOverBack, ...tabardA]) {
    const [x, , z] = warpPoint(p.x, p.y + 0.99, p.z, 0, shape, [0, 0, 0]);
    p.set(x, p.y, z);
  }

  // corners of the shoes (either foot), used to keep the lowest one on the ground
  const soleCorners: Vector3[] = [];
  for (const geometry of [...feet.shoe, ...feet.sole]) {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) soleCorners.push(new Vector3(x, y, z));
  }

  const contact = { low: [0, 0], inverse: new Matrix4(), transform: new Matrix4(), point: new Vector3() },
    backPlane = { point: new Vector3(), normal: new Vector3(), up: new Vector3(), cover: null as ClothSurface["cover"] },
    frontPlane = { point: new Vector3(), normal: new Vector3() };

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

  const gear = { swordR, swordL, shields, backShields, used, cork, helmets, armor, greaves, bag };
  // the body always meets the ground; the shield and what is on the back only while they are carried
  const bodyParts = rollParts({ root, hips, chest, head, aL, aR, lL, lR }),
    shieldRims: RollPart[] = [[aL.hand, -0.09, 0.36, 0, 0.02], [aL.hand, -0.09, -0.26, 0, 0.02], [aL.hand, -0.09, 0.08, 0.24, 0.02], [aL.hand, -0.09, 0.08, -0.24, 0.02]],
    packCorners = [-1, 1].flatMap((x): RollPart[] => [[bag, x * 0.13, 0.13, -0.05, 0.02], [bag, x * 0.13, -0.13, -0.05, 0.02]]),
    roll = { body: bodyParts, shield: [...bodyParts, ...shieldRims], pack: [...bodyParts, ...packCorners], both: [...bodyParts, ...shieldRims, ...packCorners] };
  return {
    root, pivot, hips, chest, head, hair, scalpMesh, eyes, lids, blade, bladeMeshes,
    wield, scabbard, gear, npc, aL, aR, lL, lR, colliders, cape, tabard, capeOverSheath, capeOverBack, tabardA,
    sheathProxy, soleCorners, roll, contact, backPlane, frontPlane, footShadows,
  };
}

// ---- animation ----
const K = ["tL", "tR", "kL", "kR", "sLx", "sLz", "sRx", "sRz", "eL", "eR", "chX", "chY", "chZ", "hipY", "hdX", "hdY", "bob", "lean", "fL", "fR", "hipZ", "sway", "yL", "yR"] as const;
type Pose = Record<(typeof K)[number], number>;
const LEG_KEYS = new Set<string>(["tL", "tR", "kL", "kR", "fL", "fR", "bob"]);
const zero = (): Pose => Object.fromEntries(K.map((k) => [k, 0])) as Pose;
const sm = (x: number) => x * x * (3 - 2 * x);

// Analytical two-bone boxing IK (zero GC): maps root-local wrist targets, elbow pole hints,
// and thumb direction directly into chest-local bone space so guard hands glue tightly to the
// chin/cheek and punches snap down the centerline with anatomical forearm corkscrew pronation.
const BOX_IK = {
  invChest: new Matrix4(),
  rootToChest: new Matrix4(),
  rotOnly: new Matrix4(),
  down: new Vector3(0, -1, 0),
  wrist: new Vector3(),
  hint: new Vector3(),
  thumb: new Vector3(),
  dir: new Vector3(),
  bend: new Vector3(),
  elbowPos: new Vector3(),
  upper: new Vector3(),
  lower: new Vector3(),
  local: new Vector3(),
  x: new Vector3(),
  y: new Vector3(),
  z: new Vector3(),
  m: new Matrix4(),
  shQ: new Quaternion(),
  elQ: new Quaternion(),
  haQ: new Quaternion(),
  parentQ: new Quaternion(),
  punchOut: { active: false, u: 0, coil: 0, ext: 0, hipExt: 0, retract: 0, dur: 0.44 },
};

function prepareBoxingIK(root: Object3D, chest: Object3D) {
  root.updateWorldMatrix(true, true);
  BOX_IK.invChest.copy(chest.matrixWorld).invert();
  BOX_IK.rootToChest.multiplyMatrices(BOX_IK.invChest, root.matrixWorld);
  BOX_IK.rotOnly.extractRotation(BOX_IK.rootToChest);
}

function solveBoxingArmIK(
  arm: { shoulder: Object3D; elbow: Object3D; hand: Object3D },
  side: number,
  tx: number, ty: number, tz: number,
  hx: number, hy: number, hz: number,
  thx: number, thy: number, thz: number,
  blend: number,
) {
  const p = BOX_IK, U = 0.29, L = 0.26;
  p.wrist.set(tx, ty, tz).applyMatrix4(p.rootToChest);
  p.hint.set(hx, hy, hz).applyMatrix4(p.rotOnly).normalize();
  p.thumb.set(thx, thy, thz).applyMatrix4(p.rotOnly).normalize();

  p.dir.copy(p.wrist).sub(arm.shoulder.position);
  let dist = p.dir.length();
  const maxReach = U + L - 0.008;
  const minReach = Math.abs(U - L) + 0.05;
  if (dist < 1e-5) {
    p.dir.set(0, -1, 0);
    dist = minReach;
  } else {
    p.dir.divideScalar(dist);
    dist = Math.max(minReach, Math.min(maxReach, dist));
  }
  const along = (U * U - L * L + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, U * U - along * along));
  p.bend.copy(p.hint).addScaledVector(p.dir, -p.hint.dot(p.dir));
  if (p.bend.lengthSq() < 1e-5) p.bend.set(side, -1, 0).addScaledVector(p.dir, -p.dir.y);
  p.bend.normalize();

  p.elbowPos.copy(arm.shoulder.position).addScaledVector(p.dir, along).addScaledVector(p.bend, h);
  p.upper.copy(p.elbowPos).sub(arm.shoulder.position).normalize();
  p.lower.copy(p.wrist).sub(p.elbowPos);
  if (p.lower.lengthSq() < 1e-6) p.lower.copy(p.upper);
  else p.lower.normalize();

  p.shQ.setFromUnitVectors(p.down, p.upper);
  p.local.copy(p.lower).applyQuaternion(p.parentQ.copy(p.shQ).invert());
  p.elQ.setFromUnitVectors(p.down, p.local);

  // Hand basis: +y = -lower (straight aligned boxer wrist), +z = thumb direction
  p.y.copy(p.lower).negate();
  p.z.copy(p.thumb).addScaledVector(p.y, -p.thumb.dot(p.y));
  if (p.z.lengthSq() < 1e-5) p.z.set(0, 0, 1).addScaledVector(p.y, -p.y.z);
  p.z.normalize();
  p.x.crossVectors(p.y, p.z).normalize();
  p.haQ.setFromRotationMatrix(p.m.makeBasis(p.x, p.y, p.z))
    .premultiply(p.parentQ.copy(p.shQ).multiply(p.elQ).invert());

  arm.shoulder.quaternion.slerp(p.shQ, blend);
  arm.elbow.quaternion.slerp(p.elQ, blend);
  arm.hand.quaternion.slerp(p.haQ, blend);
}

/** an eased step from 0 to 1 between two moments */
const during = (at: number, from: number, to: number) => sm(Math.max(0, Math.min(1, (at - from) / (to - from))));

// Asymmetric boxing punch kinematics: tight anticipation coil -> hip-led whip snap -> crisp impact hold -> tight guard retraction
function evalPunchPhases(at: number, kind: PunchKind) {
  const out = BOX_IK.punchOut;
  const dur = kind === "jab" ? 0.44 : 0.52;
  out.dur = dur;
  if (at < 0 || at >= dur) {
    out.active = false;
    out.u = out.coil = out.ext = out.hipExt = out.retract = 0;
    return out;
  }
  const u = at / dur;
  out.active = true;
  out.u = u;
  const loadPeak = (kind === "jab" ? 0.05 : 0.07) / dur;
  const launchEnd = STRIKE_CONTACT_MS / 1000 / dur; // the server lets the blow land at this moment
  const holdEnd = launchEnd + 0.09;

  out.coil =
    u < loadPeak
      ? sm(u / loadPeak)
      : u < launchEnd
        ? 1 - sm((u - loadPeak) / (launchEnd - loadPeak))
        : 0;

  if (u < loadPeak) {
    out.ext = 0;
    out.retract = 0;
  } else if (u < launchEnd) {
    const s = (u - loadPeak) / (launchEnd - loadPeak);
    out.ext = 1 - (1 - s) ** 3;
    out.retract = 0;
  } else if (u < holdEnd) {
    out.ext = 1;
    out.retract = 0;
  } else {
    const r = (u - holdEnd) / (1 - holdEnd);
    out.ext = 1 - sm(r);
    out.retract = sm(r);
  }

  // Hips initiate ~20ms before the fist whips out (realistic kinetic chain lag)
  const hipStart = Math.max(0.03, loadPeak - 0.045);
  const hipPeak = launchEnd - 0.02;
  if (u < hipStart) out.hipExt = 0;
  else if (u < hipPeak) {
    const s = (u - hipStart) / (hipPeak - hipStart);
    out.hipExt = 1 - (1 - s) ** 3;
  } else if (u < holdEnd + 0.03) {
    out.hipExt = 1;
  } else {
    out.hipExt = 1 - sm(Math.min(1, (u - (holdEnd + 0.03)) / (1 - (holdEnd + 0.03))));
  }
  return out;
}

const Avatar = memo(function Avatar({
  appearance,
  equipment,
  animation = "Idle",
  sprinting = false,
  animated = true,
  reaching = false,
  highDetail = true,
  roleGear: role,
  npcPose,
  sleeping,
  shieldStamina,
  reducedMotion,
}: AvatarProps) {
  const roleGear = role ?? playerDress(appearance, equipment), hasNpcGear = !roleGear.player;
  const undead = !!roleGear.skeleton, { shape, height } = roleGear.body ?? playerBody(appearance), face = roleGear.face ?? playerLook(appearance),
    own = !!roleGear.face, look = useMemo(() => (own ? face : { ...face, flesh: FLESH[shape.type] }), [face, own, shape]), tall = useMemo(() => [-height, height, height] as const, [height]);
  const mats = useMemo(() => avatarMaterials(appearance, roleGear), [appearance, roleGear]),
    wear = roleGear?.outfit && "cut" in roleGear.outfit ? roleGear.outfit : null,
    rig = useMemo(() => buildRig(mats, look, hasNpcGear, undead, shape, wear, roleGear?.bare), [mats, look, hasNpcGear, undead, shape, wear, roleGear?.bare]),
    // arms hang clear of wide hips and thick muscle, and heavy legs stand apart
    aside = clamp((Math.max(shape.waist[0] * 0.152, shape.hips[0] * 0.162) - 0.16 - shape.shoulder) / 0.36, 0, 0.16) + Math.max(0, shape.arm - 1.05) * 0.1,
    apart = clamp((shape.thigh - 1.05) * 0.14, 0, 0.04),
    outer = useRef<Group>(null),
    barrier = useRef<Mesh>(null),
    st = useRef({
      cur: zero(),
      time: Math.random() * 10,
      phase: hasNpcGear ? Math.random() * 2 * PI : 0,
      // how this person carries themselves, so a street of residents does not march in step
      style: hasNpcGear
        ? { swing: 0.75 + Math.random() * 0.45, hips: 0.75 + Math.random() * 0.6, stoop: (Math.random() - 0.4) * 0.09 }
        : { swing: 1, hips: 1, stoop: 0 },
      lastY: NaN,
      vy: 0,
      lastPos: new Vector3(),
      vel: new Vector3(),
      hair: { x: 0, z: 0, vx: 0, vz: 0, prevYaw: 0 },
      anim: animation,
      animT: 0,
      settle: 40,
      blink: 2 + Math.random() * 2,
      gaze: { x: 0, y: 0, tx: 0, ty: 0, next: 1, meet: true },
      fist: [0.1, 0.1],
      land: { x: 0, v: 0 },
      minVy: 0,
      prev: animation as AnimationName,
      guard: 0,
      shieldBrace: 0,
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
      sprintBlend: 0,
      boxingBlend: 0,
      /** 1 while rolling, fading once back on the feet; `turn` is how far the body has gone over */
      rolled: 0,
      turn: 0,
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
      rig.gear.used.dispose();
      rig.root.traverse((o) => { if (o instanceof SkinnedMesh) o.skeleton.dispose(); });
    },
    [rig],
  );

  useEffect(() => {
    const g = rig.gear, e = equipment, r = roleGear;
    const dress = (meshes: Mesh[], id: SwordId) => swordMaterials(id).forEach((m, i) => (meshes[i].material = m));
    const weapon = e?.weapon ?? null, off = e?.offhand ?? null, back = e?.back ?? null;

    // NPC role gear (custom hats, aprons, shackle, tools, skeleton styling)
    if (r && rig.npc) {
      for (const [id, o] of Object.entries(rig.npc.hats)) o.visible = r.hat === id;
      for (const [id, o] of Object.entries(rig.npc.aprons)) o.visible = r.apron === id;
      rig.npc.shackle.visible = !!r.shackle;
      for (const [id, o] of Object.entries(rig.npc.tools)) o.visible = r.tool === id;

      if (r.skeleton) {
        rig.hair.visible = false;
        rig.scalpMesh.visible = false;
      } else {
        rig.hair.visible = rig.scalpMesh.visible = !wear?.covers.includes("hair");
      }
      if (r.showCape === false) rig.cape.mesh.visible = false;
      if (r.showTabard === false) rig.tabard.mesh.visible = false;
    } else if (rig.npc) {
      for (const o of Object.values(rig.npc.hats)) o.visible = false;
      for (const o of Object.values(rig.npc.aprons)) o.visible = false;
      rig.npc.shackle.visible = false;
      for (const o of Object.values(rig.npc.tools)) o.visible = false;
      rig.hair.visible = true;
      rig.scalpMesh.visible = true;
    } else {
      rig.hair.visible = rig.scalpMesh.visible = !wear?.covers.includes("hair");
      rig.cape.mesh.visible = r.showCape !== false;
      rig.tabard.mesh.visible = r.showTabard !== false;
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

    // the scabbard carries a spare sword from the back slot; without equipment data, the hero's own
    const sheathed: SwordId | null = (r?.showScabbard === false) ? null : (!e ? (r?.player ? "wooden_sword" : "sword") : isSword(back) ? back : null);
    rig.blade.visible = sheathed !== null;
    if (sheathed) dress(rig.bladeMeshes, sheathed);

    for (const [id, o] of Object.entries(g.helmets)) o.visible = (e?.helmet === id) && !r?.hat;
    const covered = !!r?.hat || !!(e?.helmet && g.helmets[e.helmet]);
    for (const mesh of [rig.scalpMesh, ...rig.hair.children] as Mesh[]) {
      const loose = (mesh.userData.loose ??= mesh.geometry) as BufferGeometry;
      mesh.geometry = covered ? underHat(loose) : loose;
    }
    // a shop's clothes go over the armor, which would come through them
    const over = !!r?.player && !!wear;
    for (const [id, o] of Object.entries(g.armor)) o.visible = e?.chest === id && !over;
    for (const [id, list] of Object.entries(g.greaves)) list.forEach((o) => (o.visible = e?.pants === id && !over));
    const bag = !!back && ITEM_DEFINITIONS[back].category === "bag";
    g.bag.visible = bag;
    const size = back === "leather_satchel" ? 0.8 : back === "royal_pack" || back === "infinite_bag" ? 1.12 : 1;
    g.bag.scale.setScalar(size);
    g.bag.position.z = -0.157 - 0.071 * size; // its straps rest on the cape, whatever its size
    // a pack or shield takes the scabbard's place on the back and holds the cape flat beneath it
    const carried = bag || isShield(back);
    rig.scabbard.visible = r?.showScabbard !== false && !carried && !(over && !sheathed);
    rig.sheathProxy.r = rig.scabbard.visible ? 0.03 : 0;
    rig.backPlane.cover = bag ? { bottom: 0.2 - 0.16 * size, half: 0.145 * size, gap: 0.008 } : carried ? { bottom: 0.02, half: 0.17, gap: 0.008 } : null;
  }, [rig, equipment, roleGear, wear]);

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

  const world = useRef({
    inv: new Matrix4(),
    pos: new Vector3(),
    tmp: new Vector3(),
    lv: new Vector3(),
    airflow: new Vector3(),
    q: new Quaternion(),
    invQ: new Quaternion(),
    poseScratch: zero(),
    colliders: [] as { p: Vector3; q?: Vector3; r: number }[],
    capeWorld: Array.from({ length: 13 }, () => new Vector3()),
    tabardWorld: Array.from({ length: 5 }, () => new Vector3()),
  });

  useEffect(() => {
    if (st.current.anim !== animation) {
      st.current.anim = animation;
      st.current.animT = 0;
      st.current.settle = 40;
    }
  }, [animation]);

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const s = st.current;
    if (!animated && s.settle <= 0) return;
    s.animT += dt;
    s.time += dt;
    if (!animated) s.settle--;
    const out = outer.current;
    if (!out) return;

    // ---- velocity (world) with zero per-frame allocations ----
    const w = world.current;
    const wp = w.pos;
    out.getWorldPosition(wp);
    const camDistSq = wp.distanceToSquared(camera.position);
    const isSleeping = !!sleeping?.current;
    const nearDetail = isSleeping || reaching || (highDetail && camDistSq < 11 * 11);
    if (Number.isNaN(s.lastY)) {
      s.lastY = wp.y;
      s.lastPos.copy(wp);
    }
    s.vel.copy(wp).sub(s.lastPos);
    s.vel.divideScalar(Math.max(delta, 1e-3));
    s.lastPos.copy(wp);
    s.vy += (s.vel.y - s.vy) * Math.min(1, dt * 12);
    out.getWorldQuaternion(w.q);
    w.invQ.copy(w.q).invert();
    const lv = w.lv.copy(s.vel).applyQuaternion(w.invQ);
    lv.x = -lv.x; // into the mirrored rig, like `turn` below

    // ---- target pose (reuses scratch object — zero GC) ----
    const t = w.poseScratch;
    for (let i = 0; i < K.length; i++) t[K[i]!] = 0;
    const a = isSleeping ? "Idle" : s.anim,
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

    const isSprintTarget = going && (sprinting || s.spd > 6.1);
    s.sprintBlend += ((isSprintTarget ? 1 : 0) - s.sprintBlend) * (1 - Math.exp(-dt * 9.5));
    const sp = s.sprintBlend;

    const hasSwordR = isSword(equipment?.weapon) || !!weaponAbility(equipment?.weapon);
    const hasShieldL = isShield(equipment?.offhand);
    const hasSwordL = isSword(equipment?.offhand) || !!weaponAbility(equipment?.offhand);
    const nowMs = performance.now();
    // Boxing stance stays up for 4 seconds after the last bare-hand punch, then smoothly relaxes back to normal posture
    const inBoxingWindow = (combat.boxingStance || (hasShieldL && !equipment?.weapon)) && nowMs - combat.lastPunchAt < BOXING_STANCE_TIMEOUT_MS;
    if (reaching && combat.boxingStance && !inBoxingWindow) combat.boxingStance = false;
    const wantBoxing =
      reaching &&
      inBoxingWindow &&
      !hasSwordR &&
      !hasSwordL &&
      !seated.current &&
      a !== "Dodge" &&
      a !== "Jump" &&
      sp < 0.35;
    s.boxingBlend += ((wantBoxing ? 1 : 0) - s.boxingBlend) * (1 - Math.exp(-dt * (wantBoxing ? 15 : 4.2)));
    const bx = s.boxingBlend;

    // Nominal speed fallback for remote players, preview and NPCs; for local player scale gracefully if blocked by a wall
    // residents walk at any pace, and their feet must keep to it; the floor only covers the moment before they move
    const nominalSpeed = hasNpcGear ? 0.35 : isSprintTarget ? 7.8 : a === "Run" ? 5.2 : 2.6;
    const wallBlocked = reaching && going && s.spd < 0.12;
    const effectiveSpeed = wallBlocked ? Math.max(0.6, s.spd * 4) : Math.max(s.spd, going ? nominalSpeed : 0);
    const v = Math.max(1.2, Math.min(9.5, coasting ? s.coastSpd : effectiveSpeed)),
      r = Math.max(0, Math.min(1, (v - 3.6) / 4.4));

    if (going) {
      const baseStep = wallBlocked ? Math.max(0.5, s.spd * 3) : Math.max(s.spd, hasNpcGear ? 0.35 : isSprintTarget ? 7.6 : a === "Run" ? 4.8 : 2.4);
      const stepDist = (baseStep * Math.min(delta, 0.1)) / ((S / SCALE) * height); // short legs take more steps
      s.phase += gaitPhaseDistance(stepDist, v);
    } else if (coasting) {
      s.phase += gaitPhaseDistance((Math.max(hasNpcGear ? 0.35 : 1.5, s.coastSpd) * dt) / ((S / SCALE) * height), v);
    }

    const p = s.phase,
      breathe = Math.sin(s.time * (a === "Run" ? 3.6 : a === "Walk" ? 2.2 : 1.7));
    s.accel += (Math.max(-12, Math.min(12, (s.spd - s.prevSpd) / Math.max(delta, 1e-3))) - s.accel) * (1 - Math.exp(-delta * 2.5));
    s.prevSpd = s.spd;

    if (a === "Idle" && !moving) {
      // the weight rests on one leg for a while, then moves to the other
      const sh = Math.tanh(2.4 * Math.sin(s.time * 0.35)),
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
      t.sway = sh * 0.03;
      // the hip cocks over the standing leg and the free knee softens
      t.hipZ = -sh * 0.075;
      t.chZ = sh * 0.055;
      t.chX = breathe * 0.014;
      t.hdX = -breathe * 0.01 + Math.sin(s.time * 0.23) * 0.025;
      t.hdY = Math.sin(s.time * 0.31) * 0.07 + glance * 0.4;
      t.chY = glance * 0.08;
      t.chX -= roll * 0.04;
      t.tL = -0.03 - (1 - weightL) * 0.15;
      t.tR = -0.03 - weightL * 0.15;
      t.kL = 0.04 + (1 - weightL) * 0.28;
      t.kR = 0.04 + weightL * 0.28;
      t.yL = -(1 - weightL) * 0.24;
      t.yR = weightL * 0.24;

      if (hasShieldL) {
        t.sLx = -0.32 + breathe * 0.012;
        t.sLz = -0.16;
        t.eL = -0.78 + breathe * 0.015;
      } else if (hasSwordL) {
        t.sLx = -0.28 + breathe * 0.012;
        t.sLz = -0.12;
        t.eL = -0.55 + breathe * 0.015;
      } else {
        t.sLx = 0.03 + breathe * 0.015 + sh * 0.045;
        t.sLz = -0.095 - sh * 0.025 - roll * 0.06;
        t.eL = -0.32 + breathe * 0.02 + sh * 0.06;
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
        t.sRx = 0.03 + breathe * 0.015 - sh * 0.045;
        t.sRz = 0.095 - sh * 0.025 + roll * 0.06;
        t.sRx += roll * 0.05;
        t.eR = -0.32 + breathe * 0.02 - sh * 0.06;
      }
      t.sLx += roll * 0.05;
      // Orthodox boxing stance: bladed left-lead torso (+Y puts left shoulder & hip forward!), springy knees, subtle slip/weave rhythm
      if (bx > 0.005) {
        const bounce = Math.sin(s.time * 5.2) + Math.sin(s.time * 10.4) * 0.16;
        const weave = Math.sin(s.time * 2.1);
        t.bob = mix(t.bob, -0.072 + bounce * 0.013, bx);
        t.sway = mix(t.sway, weave * 0.026, bx);
        t.hipY = mix(t.hipY, 0.46 + weave * 0.05, bx);
        t.hipZ = mix(t.hipZ, -0.02 + weave * 0.025, bx);
        t.chY = mix(t.chY, 0.16 + weave * 0.06, bx);
        t.chX = mix(t.chX, 0.15 + bounce * 0.014, bx);
        t.chZ = mix(t.chZ, -0.02 - weave * 0.03, bx);
        // Eyes locked dead-on target (+Z), chin tucked behind lead left shoulder
        t.hdY = mix(t.hdY, -(0.60 + weave * 0.09), bx);
        t.hdX = mix(t.hdX, 0.09 - bounce * 0.012, bx);
        // Grounded orthodox footwork: lead left leg stepped forward, rear right leg planted back on light springy ball of foot
        t.tL = mix(t.tL, -0.31 - bounce * 0.018 + weave * 0.025, bx);
        t.kL = mix(t.kL, 0.43 + bounce * 0.028 - weave * 0.02, bx);
        t.fL = mix(t.fL, 0.08, bx);
        t.tR = mix(t.tR, 0.25 - bounce * 0.014 - weave * 0.02, bx);
        t.kR = mix(t.kR, 0.34 + bounce * 0.024 + weave * 0.02, bx);
        t.fR = mix(t.fR, 0.16 + Math.max(0, bounce) * 0.04, bx);
      }
    } else if (moving) {
      const g = gait(p, v), run = g.run;
      // Athletic sprint knee drive & stride extension
      const kneeDrive = sp * 0.14;
      t.tL = g.left.thigh - (g.left.contact < 0.5 ? kneeDrive : 0);
      t.kL = g.left.knee + (g.left.contact < 0.5 ? sp * 0.18 : 0);
      t.fL = g.left.foot;
      t.tR = g.right.thigh - (g.right.contact < 0.5 ? kneeDrive : 0);
      t.kR = g.right.knee + (g.right.contact < 0.5 ? sp * 0.18 : 0);
      t.fR = g.right.foot;
      s.contact[0] = g.left.contact;
      s.contact[1] = g.right.contact;
      // Lower explosive center of gravity when sprinting, riding dynamically over planted leg
      t.bob = g.hip + 0.02 - 0.925 - sp * 0.045;
      // +1 with the weight over the left foot, -1 over the right
      const over = Math.cos(p - g.stance * PI);
      // Vigorous athletic arm pump: tighter bent elbows and bigger forward/back drive during sprint
      const ac = Math.cos(p - 0.3), fwdL = Math.max(0, -ac), fwdR = Math.max(0, ac);
      // the forearm is dragged along by the upper arm, so the elbow folds a moment after the swing
      const drag = Math.cos(p - 0.3 - 0.55 + 0.2 * run), foldL = Math.max(0, -drag), foldR = Math.max(0, drag);
      const swing = (0.38 + 0.32 * run + 0.36 * sp) * s.style.swing, back = 0.85 + 0.25 * run + 0.22 * sp, ahead = 1 - 0.12 * run + 0.18 * sp;

      if (hasShieldL) {
        // the shield's weight damps the swing but does not stop it
        t.sLx = -0.26 + ac * swing * 0.36 - 0.18 * sp;
        t.sLz = -0.2 - 0.08 * sp;
        t.eL = -0.78 - 0.14 * foldL - 0.15 * run - 0.3 * sp;
      } else if (hasSwordL) {
        // Sweep left blade sleekly back while sprinting
        t.sLx = -0.16 - 0.08 * run + sp * 0.62 + ac * swing * 0.55 * (1 - 0.5 * sp);
        t.sLz = -0.17 - 0.16 * sp;
        t.eL = -0.42 - 0.2 * foldL - 0.22 * run + sp * 0.36;
      } else {
        t.sLx = ac * swing * (ac > 0 ? back : ahead) - 0.03 - 0.04 * run - 0.14 * sp;
        t.sLz = -(0.075 + 0.03 * run + 0.05 * sp) + fwdL * (0.07 * run + 0.09 * sp);
        const bend = (fwd: number, b: number) => -(0.2 + 0.45 * fwd + run * (1.05 + 0.3 * fwd - 0.25 * b) + sp * (0.38 + 0.24 * fwd));
        t.eL = bend(foldL, foldR);
      }

      if (roleGear?.tool) {
        t.sRx = -0.52 + ac * 0.12;
        t.sRz = 0.16;
        t.eR = -0.85 + ac * 0.08;
      } else if (hasSwordR) {
        // Heroic action-RPG sprint: sweep sword smoothly back & low while leaning forward
        t.sRx = -0.16 - 0.08 * run + sp * 0.62 - ac * swing * 0.55 * (1 - 0.5 * sp);
        t.sRz = 0.17 + 0.18 * sp;
        t.eR = -0.42 - 0.2 * foldR - 0.22 * run + sp * 0.36;
      } else {
        t.sRx = -ac * swing * (ac < 0 ? back : ahead) - 0.03 - 0.04 * run - 0.14 * sp;
        t.sRz = 0.075 + 0.03 * run + 0.05 * sp - fwdR * (0.07 * run + 0.09 * sp);
        const bend = (fwd: number, b: number) => -(0.2 + 0.45 * fwd + run * (1.05 + 0.3 * fwd - 0.25 * b) + sp * (0.38 + 0.24 * fwd));
        t.eR = bend(foldR, foldL);
      }

      // Dynamic counter-rotation between pelvis and shoulders, amplified when sprinting
      const pelvis = 0.11 + 0.04 * run + 0.07 * sp, shoulders = 0.1 + 0.08 * run + 0.12 * sp;
      t.hipY = Math.cos(p) * pelvis;
      t.chY = -Math.cos(p) * (pelvis + shoulders);
      t.hdY = -(t.hipY + t.chY);
      t.hipZ = -over * (0.075 - 0.045 * run) * s.style.hips;
      t.chZ = -t.hipZ * 0.75;
      t.sway = -over * (0.028 - 0.018 * run) * s.style.hips;
      // Pronounced, realistic athletic forward lean (~23 deg total) during sprinting, with head staying locked forward!
      t.lean = 0.04 + 0.14 * run + 0.24 * sp + Math.max(-0.08, Math.min(0.12, s.accel * 0.014));
      t.chX = t.lean + (0.014 + 0.024 * run + 0.022 * sp) * Math.cos(2 * p - 0.6);
      t.hdX = -t.lean * 0.88 - (0.01 + 0.016 * run) * Math.cos(2 * p - 0.6);
      t.chX += s.style.stoop;
      t.hdX -= s.style.stoop * 0.7;
      // Boxing footwork while moving: bladed upper body & tucked chin (fists are placed accurately by 2-bone IK below!)
      if (bx > 0.005) {
        t.chY = mix(t.chY, t.chY * 0.4 + 0.28, bx);
        t.hdY = mix(t.hdY, -(t.hipY + t.chY), bx);
        t.chX = mix(t.chX, Math.max(t.chX, 0.14), bx);
        t.hdX = mix(t.hdX, 0.06, bx);
      }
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
      // reduced motion ducks through instead of going over
      const q = rollPose(reducedMotion ? 0.87 : s.animT / DODGE_TIME), arm = q.shoulder, both = hasSwordL ? 0 : 1;
      s.turn = reducedMotion ? 0 : q.turn;
      t.chX = q.chest; t.hdX = q.head;
      t.tL = q.thigh - 0.12; t.kL = q.knee; t.tR = q.thigh + 0.1; t.kR = q.knee + 0.08;
      t.fL = q.foot + t.tL + t.kL; t.fR = q.foot + t.tR + t.kR;
      t.sRx = arm; t.eR = q.elbow; t.sRz = 0.14;
      // a shield stays against the shins instead of reaching for the ground
      t.sLx = hasShieldL ? mix(arm, -1.15, 0.75) : arm; t.eL = hasShieldL ? mix(q.elbow, -1.35, 0.75) : q.elbow; t.sLz = -0.14;
      t.hipY = q.twist * both;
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
        // Fast diagonal right-to-left sword slash cycle with full-body twist & lunge
        const p = Math.min(1, (s.animT % 0.48) / 0.48);
        const wind = p < 0.25 ? sm(p / 0.25) : 1;
        const cut = p < 0.25 ? 0 : p < 0.52 ? sm((p - 0.25) / 0.27) : 1;
        const rec = p < 0.52 ? 0 : sm((p - 0.52) / 0.48);
        const u = cut * (1 - rec * 0.82);
        const w = wind * (1 - rec * 0.9);
        t.sRx = mix(-1.05, mix(-2.25, -0.42, cut), w);
        t.sRz = mix(0.08, mix(0.48, -0.55, cut), w);
        t.eR = mix(-0.7, mix(-1.32, -0.22, cut), w);
        t.sLx = -0.68 - 0.22 * u; t.sLz = -0.24 - 0.14 * u; t.eL = -1.15 - 0.18 * u;
        t.chX = 0.08 + 0.16 * u;
        t.chY = (0.32 * wind - 0.78 * cut) * (1 - rec * 0.85);
        t.hipY = (0.14 * wind - 0.34 * cut) * (1 - rec * 0.85);
        t.hdY = -t.chY * 0.72;
        t.tL = -0.24 - 0.16 * u; t.kL = 0.34 + 0.22 * u; t.tR = 0.2 + 0.14 * u; t.kR = 0.22;
        t.bob = -0.06 * u;
      } else {
        // Fluid 2-hit boxing combination (Lead Left Jab -> Rear Right Cross) with hip/shoulder torque & guard tuck
        const p = (s.animT % 0.62) / 0.62;
        const isLeft = p < 0.5;
        const localP = isLeft ? p * 2 : (p - 0.5) * 2;
        const snap = localP < 0.25 ? sm(localP / 0.25) : 1 - sm((localP - 0.25) / 0.75);
        if (isLeft) {
          t.sLx = mix(-1.02, -1.64, snap);
          t.eL = mix(-1.52, -0.14, snap);
          t.sRx = -1.06; t.eR = -1.56;
          t.chY = 0.34 * snap;
          t.hipY = 0.14 * snap;
          t.hdY = -0.38 * snap;
        } else {
          t.sRx = mix(-1.06, -1.70, snap);
          t.eR = mix(-1.56, -0.12, snap);
          t.sLx = -1.02; t.eL = -1.54;
          t.chY = -0.42 * snap;
          t.hipY = -0.18 * snap;
          t.hdY = 0.44 * snap;
        }
        t.chX = 0.12 + 0.08 * snap;
        t.tL = -0.26 - 0.08 * snap; t.kL = 0.36 + 0.10 * snap;
        t.tR = 0.20 + 0.08 * snap; t.kR = 0.24; t.fR = 0.22 * snap;
        t.bob = -0.04 - 0.03 * snap;
      }
    } else if (a === "Kick") {
      t.tR = -1.48; t.kR = 0.22; t.fR = 0.35; t.tL = 0.14; t.kL = 0.24;
      t.chX = -0.18; t.chY = 0.28; t.hdX = 0.1;
      t.sLx = -0.82; t.sRx = -0.52; t.sLz = -0.3; t.sRz = 0.35; t.eL = -1.1; t.eR = -0.9;
      t.bob = -0.02;
    } else if (a === "Block") {
      if (hasShieldL) {
        t.sLx = -1.15; t.sLz = 0.28; t.eL = -1.65;
        t.sRx = -0.85; t.sRz = 0.15; t.eR = -0.95;
      } else {
        t.sLx = -1.25; t.sRx = -1.35; t.sLz = 0.25; t.sRz = -0.28;
        t.eL = -1.55; t.eR = -1.5; t.chX = 0.12; t.hdX = 0.08;
        t.tL = -0.32; t.kL = 0.52; t.tR = -0.22; t.kR = 0.42;
        t.bob = -0.07;
      }
    } else if (a === "Hit") {
      // Snappy impact recoil: rapid whip-back on strike, knee absorb, and stagger recovery
      const p = Math.min(1, s.animT / 0.34);
      const snap = p < 0.28 ? sm(p / 0.28) : 1 - sm((p - 0.28) / 0.72);
      t.chX = -0.44 * snap; t.chY = 0.26 * snap; t.hdX = -0.48 * snap; t.hipY = -0.1 * snap;
      t.sLx = -0.78 * snap; t.sRx = -0.78 * snap; t.sLz = -0.58 * snap; t.sRz = 0.58 * snap;
      t.eL = -0.85 * snap; t.eR = -0.85 * snap;
      t.tL = -0.28 * snap; t.kL = 0.52 * snap; t.tR = -0.18 * snap; t.kR = 0.38 * snap;
      t.bob = -0.07 * snap;
    } else if (a === "KO") {
      // Realistic death/KO collapse: knees buckle, torso & head slump, arms splay limply
      const collapse = sm(Math.min(1, s.animT / 0.48));
      t.tL = -0.58 * collapse; t.kL = 1.08 * collapse;
      t.tR = -0.44 * collapse; t.kR = 0.90 * collapse;
      t.sLx = -0.55 * collapse; t.sRx = -0.48 * collapse;
      t.sLz = -0.78 * collapse; t.sRz = 0.76 * collapse;
      t.eL = -0.45 * collapse; t.eR = -0.42 * collapse;
      t.chX = -0.18 * collapse; t.chZ = 0.14 * collapse;
      t.hdX = 0.30 * collapse;
      t.bob = -0.22 * collapse;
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
    // feet track closer to the midline at speed, wider athletic base in boxing stance
    const narrow = moving ? 0.03 * Math.min(1, s.spd / 8) : 0;
    const wideBox = bx * (moving ? 0.45 : 1) * 0.058 + (moving ? 0.4 : 1) * apart;
    R.lL.thigh.rotation.z = -0.035 - wideBox + narrow - 0.015 * (1 - s.contact[0]) * (moving ? 1 : 0);
    R.lR.thigh.rotation.z = 0.035 + wideBox - narrow + 0.015 * (1 - s.contact[1]) * (moving ? 1 : 0);
    R.lL.knee.rotation.x = c.kL;
    R.lR.knee.rotation.x = c.kR;
    R.aL.shoulder.rotation.set(c.sLx, 0, c.sLz - aside);
    R.aR.shoulder.rotation.set(c.sRx, 0, c.sRz + aside);
    R.aL.shoulder.rotation.y = -c.sLx * 0.18;
    R.aR.shoulder.rotation.y = -c.sRx * 0.18;
    R.aL.shoulder.position.set(-SHOULDER_X - shape.shoulder, 0.43 + Math.max(0, -c.sLx) * 0.018, 0);
    R.aR.shoulder.position.set(SHOULDER_X + shape.shoulder, 0.43 + Math.max(0, -c.sRx) * 0.018, 0);
    R.aL.elbow.rotation.x = c.eL;
    R.aR.elbow.rotation.x = c.eR;
    // Crucial: always set base chest, hips, head, and pivot transforms so nothing accumulates across frames!
    R.chest.rotation.set(c.chX + shape.stoop, c.chY, c.chZ);
    R.hips.rotation.set(sp * 0.09, c.hipY, c.hipZ);
    R.head.rotation.set(c.hdX - sp * 0.06 - shape.stoop * 0.8, c.hdY, -bx * 0.045);
    R.pivot.position.set(c.sway, 0.925 + c.bob, 0);
    if (a === "Dodge") s.rolled = 1;
    else {
      s.rolled *= Math.exp(-dt * 14);
      s.turn += ((s.turn > PI ? 2 * PI : 0) - s.turn) * (1 - Math.exp(-dt * 20)); // cut short, it still finishes the shorter way
    }
    R.pivot.rotation.x = s.turn;

    // Lean into turns
    const fw = world.current.tmp.set(0, 0, 1).applyQuaternion(world.current.q),
      yaw = Math.atan2(fw.x, fw.z),
      turn = Number.isNaN(s.yaw) ? 0 : Math.atan2(Math.sin(s.yaw - yaw), Math.cos(s.yaw - yaw)) / Math.max(dt, 1e-3);
    s.yaw = yaw;
    s.bank += ((moving ? Math.max(-0.22, Math.min(0.22, turn * 0.035)) : 0) - s.bank) * Math.min(1, dt * 6);
    R.pivot.rotation.z = -s.bank;
    // the chest follows the lean, the head stays level, and it tips with an idle weight shift
    R.chest.rotation.z += s.bank * 0.4;
    R.head.rotation.z = s.bank * 0.6 + (a === "Idle" ? c.sway : 0);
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

    // Local combat state evaluated before sole alignment so punch crouch, lunge, and rear-foot pivot keep boots solidly grounded!
    const at = reaching ? (nowMs - combat.attack) / 1000 : -1;
    const swinging = reaching && at >= 0 && at < ATTACK_TIME;
    if (reaching) {
      s.guard += ((combat.defend && !swinging ? 1 : 0) - s.guard) * (1 - Math.exp(-dt * 16));
      const drawn = !equipment && (swinging || s.guard > 0.05);
      if (drawn !== (R.blade.parent === R.aR.hand)) R.wield(drawn);
    }
    const shieldRaised = hasShieldL && !isSleeping && (reaching ? combat.defend && !swinging && !seated.current : a === "Block");
    const braceTarget = shieldRaised && a !== "Jump" ? 1 : 0;
    s.shieldBrace = mix(s.shieldBrace, braceTarget, reducedMotion ? 1 : 1 - Math.exp(-dt * 15));
    const brace = s.shieldBrace;
    if (brace > 0.001) {
      R.pivot.position.y = mix(R.pivot.position.y, 0.76, brace);
      R.pivot.position.z -= 0.055 * brace;
      R.aL.shoulder.rotation.y = mix(R.aL.shoulder.rotation.y, 0.6, brace); // the forearm comes across the body, so the shield faces the blow
      R.chest.rotation.x = mix(R.chest.rotation.x, 0.29, brace);
      R.head.rotation.x = mix(R.head.rotation.x, -0.07, brace);
      R.lL.thigh.rotation.x = mix(R.lL.thigh.rotation.x, -0.77, brace);
      R.lR.thigh.rotation.x = mix(R.lR.thigh.rotation.x, -0.42, brace);
      R.lL.thigh.rotation.z = mix(R.lL.thigh.rotation.z, -0.21, brace);
      R.lR.thigh.rotation.z = mix(R.lR.thigh.rotation.z, 0.21, brace);
      R.lL.knee.rotation.x = mix(R.lL.knee.rotation.x, 1.19, brace);
      R.lR.knee.rotation.x = mix(R.lR.knee.rotation.x, 1.19, brace);
    }
    const rightHeld = reaching && ((!equipment && (swinging || s.guard > 0.05)) || R.gear.swordR.group.visible);
    const leftAttack = combat.attackHand === "offhand";
    const attackArmed = leftAttack ? R.gear.swordL.group.visible : rightHeld;
    const barePunch = reaching && swinging && !attackArmed && s.rolled < 0.5 && (leftAttack ? !equipment?.offhand || hasShieldL : !equipment?.weapon);
    const punchKind: PunchKind = combat.punchKind;
    const pp = barePunch ? evalPunchPhases(at, punchKind) : evalPunchPhases(-1, punchKind);
    const bareGuard = reaching && !swinging && s.guard > 0.005 && !hasSwordR && !hasSwordL && !hasShieldL && !rightHeld;

    // Apply full-body boxing punch kinetic chain (weight drop -> hip drive -> chest torque -> head lock -> shoulder protraction)
    let punchFootLiftR = 0;
    if (pp.active) {
      const { coil, ext, hipExt } = pp;
      // without the boxing stance the knees still bend for the blow
      const crouch = moving ? 0 : (1 - bx) * Math.min(1, at / 0.06, (pp.dur - at) / 0.12);
      R.lL.thigh.rotation.x -= 0.3 * crouch;
      R.lL.knee.rotation.x += 0.42 * crouch;
      R.lR.thigh.rotation.x += 0.2 * crouch;
      R.lR.knee.rotation.x += 0.32 * crouch;
      if (punchKind === "jab") {
        R.pivot.position.z += 0.065 * ext;
        R.pivot.position.y += -0.015 * coil - 0.012 * ext;
        R.hips.rotation.y += -0.04 * coil + 0.12 * hipExt;
        R.chest.rotation.y += -0.06 * coil + 0.16 * ext;
        R.chest.rotation.x += 0.06 * ext;
        R.head.rotation.y -= -0.10 * coil + 0.25 * ext;
        R.head.rotation.x -= 0.03 * ext;
        R.chest.rotation.z -= 0.07 * ext;
        R.aL.shoulder.position.z += 0.04 * ext;
        R.lL.knee.rotation.x += 0.06 * ext;
      } else if (punchKind === "bash") {
        // the weight loads on the back leg, then the whole body drives the shield flat into the blow
        R.pivot.position.z += 0.17 * hipExt - 0.05 * coil;
        R.hips.rotation.y += -0.1 * coil + 0.2 * hipExt;
        R.chest.rotation.y += -0.12 * coil + 0.24 * ext;
        R.chest.rotation.x += 0.1 * coil + 0.14 * ext;
        R.head.rotation.y -= -0.22 * coil + 0.44 * ext;
        R.head.rotation.x -= 0.1 * ext;
        R.aL.shoulder.position.z += 0.04 * ext;
        R.lL.thigh.rotation.x += 0.1 * coil - 0.3 * hipExt;
        R.lL.knee.rotation.x += 0.3 * hipExt;
        R.lR.thigh.rotation.x += 0.26 * hipExt;
        R.lR.knee.rotation.x += 0.24 * coil + 0.05 * hipExt;
        punchFootLiftR = 0.34 * hipExt;
      } else if (punchKind === "cross") {
        R.pivot.position.z += 0.095 * ext - 0.015 * coil;
        R.pivot.position.y += -0.025 * coil - 0.018 * ext;
        R.hips.rotation.y += 0.12 * coil - 0.66 * hipExt;
        R.chest.rotation.y += 0.10 * coil - 0.54 * ext;
        R.chest.rotation.x += 0.10 * ext;
        R.chest.rotation.z += 0.09 * ext; // the head slips off the line of the counter
        R.head.rotation.y -= 0.20 * coil - 1.15 * ext;
        R.head.rotation.x -= 0.04 * ext;
        R.aR.shoulder.position.z += 0.045 * ext;
        // Rear leg drives and pivots onto the ball of the right foot
        R.lR.thigh.rotation.x += 0.10 * hipExt;
        R.lR.knee.rotation.x += 0.14 * hipExt;
        punchFootLiftR = 0.4 * hipExt;
      } else if (punchKind === "hook") {
        R.pivot.position.z += 0.065 * ext - 0.015 * coil;
        R.pivot.position.y += -0.04 * coil - 0.01 * ext;
        R.hips.rotation.y += 0.16 * coil - 0.54 * hipExt;
        R.chest.rotation.y += 0.14 * coil - 0.36 * ext;
        R.chest.rotation.x += 0.04 * coil + 0.04 * ext;
        R.chest.rotation.z += -0.08 * coil + 0.10 * ext;
        R.head.rotation.y -= 0.28 * coil - 0.86 * ext;
        R.head.rotation.x -= 0.02 * ext;
        R.aL.shoulder.position.z += 0.025 * ext;
        R.lL.knee.rotation.x += 0.10 * coil;
        R.lR.knee.rotation.x += 0.08 * hipExt;
      } else {
        // Rear uppercut: deep athletic dip on rear leg -> explosive upward leg/hip/chest drive!
        R.pivot.position.z += 0.075 * ext - 0.015 * coil;
        R.pivot.position.y += -0.075 * coil + 0.055 * ext;
        R.hips.rotation.y += 0.14 * coil - 0.68 * hipExt;
        R.chest.rotation.y += 0.10 * coil - 0.48 * ext;
        R.chest.rotation.x += 0.10 * coil - 0.11 * ext;
        R.chest.rotation.z += 0.14 * coil - 0.08 * ext;
        R.head.rotation.y -= 0.22 * coil - 1.12 * ext;
        R.head.rotation.x += -0.06 * coil + 0.04 * ext;
        R.aR.shoulder.position.z += 0.03 * ext;
        R.lL.knee.rotation.x += 0.18 * coil - 0.12 * ext;
        R.lR.knee.rotation.x += 0.22 * coil - 0.10 * ext;
        punchFootLiftR = 0.34 * hipExt;
      }
    }

    // A sword cut runs up the body: weight, trunk, shoulder, elbow, and the blade last. It stops dead and comes back slowly.
    const cutting = swinging && attackArmed && s.rolled < 0.5, cutSide = leftAttack ? -1 : 1, backhand = cutting && isBackhand();
    const cutRecover = during(at, 0.33, ATTACK_TIME), cutBlend = cutting ? during(at, 0, 0.08) * (1 - cutRecover) : 0;
    const cutWeight = during(at, 0.04, 0.15), cutTrunk = during(at, 0.07, 0.185);
    if (cutting) {
      const way = cutSide * (backhand ? -1 : 1), stand = cutBlend * (moving ? 0.35 : 1);
      const hipTurn = way * mix(0.2, -0.3, cutWeight) * cutBlend, chestTurn = way * mix(0.42, -0.5, cutTrunk) * cutBlend;
      R.pivot.position.z += mix(-0.05, 0.2, cutWeight) * stand;
      R.hips.rotation.y += hipTurn;
      R.chest.rotation.y += chestTurn;
      R.chest.rotation.x += mix(-0.1, 0.42, cutTrunk) * cutBlend;
      R.chest.rotation.z += way * mix(-0.08, 0.1, cutTrunk) * cutBlend;
      R.head.rotation.y -= (hipTurn + chestTurn) * 0.85;
      R.head.rotation.x -= mix(-0.06, 0.3, cutTrunk) * cutBlend;
      // a step into the cut: the hips sink between the feet and the back heel comes up
      R.lL.thigh.rotation.x -= mix(0.12, 0.74, cutWeight) * stand;
      R.lL.knee.rotation.x += mix(0.28, 0.82, cutWeight) * stand;
      R.lR.thigh.rotation.x += mix(-0.14, 0.4, cutWeight) * stand;
      R.lR.knee.rotation.x += mix(0.34, 0.42, cutWeight) * stand;
      punchFootLiftR = 0.35 * cutWeight * stand;
    }

    R.lL.foot.rotation.x = c.fL - R.lL.thigh.rotation.x - R.lL.knee.rotation.x;
    R.lR.foot.rotation.x = c.fR + punchFootLiftR - R.lR.thigh.rotation.x - R.lR.knee.rotation.x;
    // toes turned slightly out (orthodox stance: lead foot angled cleanly toward target, rear foot anchored out for drive)
    const boxFoot = Math.max(brace, bx * (moving ? 0.3 : 1));
    R.lL.foot.rotation.y = mix(-0.08 + c.yL, -0.22, boxFoot);
    R.lR.foot.rotation.y = mix(0.08 + c.yR, 0.28, boxFoot) - punchFootLiftR * 1.1; // the back heel turns out as the hip drives

    // Base resting wrist pose runs BEFORE IK so boxing & drinking IK slerp smoothly from natural hand orientation without popping
    const hasToolBase = !!roleGear?.tool;
    const gripRBase = hasToolBase || (reaching && !equipment && s.guard > 0.05) || R.gear.swordR.group.visible ? 1 : 0;
    if (nearDetail) {
      const armsBase = [R.aL, R.aR];
      for (let i = 0; i < 2; i++) {
        const arm = armsBase[i]!, side = i ? 1 : -1, swingX = arm.shoulder.rotation.x,
          vel = (swingX - s.armPrev[i]!) / Math.max(dt, 1e-3);
        s.armPrev[i] = swingX;
        // a fist round a hilt or in a shield's straps does not twist
        const loose = (moving ? 1 - 0.6 * r : 0.5) * ((i ? gripRBase : hasShieldL) ? 0 : 1);
        s.wrist[i] += (Math.max(-0.45, Math.min(0.45, -vel * 0.07)) * loose - s.wrist[i]!) * (1 - Math.exp(-dt * 9));
        const ahead = Math.max(0, -swingX);
        arm.hand.rotation.set(s.wrist[i]! + (gripRBase && i ? 0 : 0.06), -side * (0.22 + 0.3 * ahead) * loose, 0);
      }
    }

    if (nearDetail && (a === "Idle" || moving || (a === "Block" && hasShieldL))) {
      // Align the lowest sole with the collider's base after all pose offsets
      R.root.updateWorldMatrix(true, true);
      const { inverse, transform, point } = R.contact;
      inverse.copy(R.root.matrixWorld).invert();
      const legs = [R.lL, R.lR], low = R.contact.low;
      for (let li = 0; li < 2; li++) {
        low[li] = Infinity;
        transform.multiplyMatrices(inverse, legs[li]!.foot.matrixWorld);
        for (let ci = 0; ci < R.soleCorners.length; ci++)
          low[li] = Math.min(low[li]!, point.copy(R.soleCorners[ci]!).applyMatrix4(transform).y);
      }
      R.pivot.position.y += 0.006 - Math.min(low[0]!, low[1]!);
      // a fighter stands on both feet: the leg whose shin slopes more bends or reaches until both soles touch
      if (!moving) {
        const slopeL = Math.sin(R.lL.thigh.rotation.x + R.lL.knee.rotation.x), slopeR = Math.sin(R.lR.thigh.rotation.x + R.lR.knee.rotation.x),
          right = slopeR > slopeL, { knee, foot } = right ? R.lR : R.lL, above = right ? low[1]! - low[0]! : low[0]! - low[1]!, bend = knee.rotation.x;
        knee.rotation.x = Math.max(Math.min(bend, 0.02), bend - Math.max(-0.5, Math.min(0.5, above / (0.42 * Math.max(0.35, slopeL, slopeR)))));
        foot.rotation.x += bend - knee.rotation.x;
        if (above < 0) R.pivot.position.y += above;
      }
    }

    if (s.rolled > 0.02) {
      R.root.updateWorldMatrix(true, true);
      if (R.gear.swordR.group.visible) levelBlade(R.root, R.aR, 1, s.rolled);
      if (R.gear.swordL.group.visible) levelBlade(R.root, R.aL, -1, s.rolled);
      if (a === "Dodge") {
        // whatever is lowest carries the body: hands, shoulders, back, seat and feet in turn
        const { roll } = R, packed = R.gear.bag.visible;
        R.pivot.position.y -= lowestPart(R.root, hasShieldL ? (packed ? roll.both : roll.shield) : packed ? roll.pack : roll.body).y;
        c.bob = R.pivot.position.y - 0.925;
      }
    }

    // Single world-matrix pass shared by foot shadows and cloth simulation
    const needsWorldMatrix = nearDetail || R.cape.mesh.visible || R.tabard.mesh.visible;
    if (needsWorldMatrix) R.root.updateWorldMatrix(true, true);

    if (nearDetail) {
      R.contact.inverse.copy(R.root.matrixWorld).invert();
      const legs = [R.lL, R.lR];
      for (let index = 0; index < 2; index++) {
        const shadow = R.footShadows[index]!;
        shadow.visible = a === "Idle" || moving || (a === "Block" && hasShieldL);
        R.contact.transform.multiplyMatrices(R.contact.inverse, legs[index]!.foot.matrixWorld);
        const ankle = R.contact.point.set(0, 0, 0.05).applyMatrix4(R.contact.transform);
        shadow.position.set(ankle.x, 0.003, ankle.z);
        shadow.material.opacity = Math.max(0, 1 - Math.max(0, ankle.y - 0.065) * 5);
        shadow.rotation.z = -c.hipY;
      }
    } else {
      R.footShadows[0]!.visible = false;
      R.footShadows[1]!.visible = false;
    }

    // Local player actions: door reach, sword swings, analytical IK boxing stance/combos, blocking guard, drinking, sitting
    let localBoneDirty = false;
    if (reaching) {
      const tt = (nowMs - reach.start) / 1000;
      const doorReaching = tt >= 0 && tt <= REACH_TIME;
      if (doorReaching) {
        const rise = Math.min(1, tt / 0.22), fall = Math.min(1, (REACH_TIME - tt) / 0.28),
          kk = Math.sin((Math.min(rise, fall) * PI) / 2);
        R.aR.shoulder.rotation.set(-1.35 * kk + c.sRx * (1 - kk), 0.18 * kk, c.sRz);
        R.aR.elbow.rotation.x = -0.25 * kk + c.eR * (1 - kk);
        localBoneDirty = true;
      }

      if (cutting) {
        const arm = leftAttack ? R.aL : R.aR, otherArm = leftAttack ? R.aR : R.aL, side = cutSide, w = cutBlend,
          upper = during(at, 0.085, 0.2), fore = during(at, 0.105, 0.205), wrist = during(at, 0.12, 0.225);
        // forehand: from behind the head down across the body; backhand: from the far shoulder out to the sword side
        if (backhand) {
          arm.shoulder.rotation.set(mix(leftAttack ? c.sLx : c.sRx, mix(-1.75, -0.75, upper), w), mix(0, side * mix(-0.5, 0.35, upper), w), mix(leftAttack ? c.sLz : c.sRz, side * mix(-0.72, 0.72, upper), w));
          arm.elbow.rotation.x = mix(leftAttack ? c.eL : c.eR, mix(-1.95, -0.2, fore), w);
          arm.hand.rotation.set(mix(arm.hand.rotation.x, mix(-0.5, 0.45, wrist), w), mix(arm.hand.rotation.y, side * mix(0.5, -0.5, wrist), w), mix(arm.hand.rotation.z, side * mix(0.35, -0.3, wrist), w));
        } else {
          arm.shoulder.rotation.set(mix(leftAttack ? c.sLx : c.sRx, mix(-2.45, -0.78, upper), w), mix(0, side * mix(0.32, -0.42, upper), w), mix(leftAttack ? c.sLz : c.sRz, side * mix(0.5, -0.5, upper), w));
          arm.elbow.rotation.x = mix(leftAttack ? c.eL : c.eR, mix(-1.85, -0.16, fore), w);
          arm.hand.rotation.set(mix(arm.hand.rotation.x, mix(-0.55, 0.3, wrist), w), mix(arm.hand.rotation.y, side * mix(-0.22, 0.38, wrist), w), mix(arm.hand.rotation.z, side * mix(-0.35, 0.3, wrist), w));
        }
        // the other arm tucks in as a guard
        otherArm.shoulder.rotation.x = mix(otherArm.shoulder.rotation.x, -0.75 - 0.3 * cutTrunk, w * 0.7);
        otherArm.shoulder.rotation.z = mix(otherArm.shoulder.rotation.z, -side * (0.28 + 0.18 * cutTrunk), w * 0.7);
        otherArm.elbow.rotation.x = mix(otherArm.elbow.rotation.x, -1.15 - 0.2 * cutTrunk, w * 0.7);
        localBoneDirty = true;
      } else if (!bareGuard && s.guard > 0.001 && !swinging) {
        const g = s.guard;
        R.aR.shoulder.rotation.set(mix(c.sRx, -1.0, g), 0, mix(c.sRz, -0.3, g));
        R.aR.elbow.rotation.x = mix(c.eR, -0.9, g);
        R.aL.shoulder.rotation.set(mix(c.sLx, -1.1, g), 0, mix(c.sLz, 0.2, g));
        R.aL.elbow.rotation.x = mix(c.eL, -1.5, g);
        if (!hasShieldL) R.chest.rotation.x += 0.1 * g;
        localBoneDirty = true;
      } else if (!doorReaching && !seated.current && s.rolled < 0.5) {
        // Analytical 2-bone boxing IK for high orthodox guard, 4-punch combos (Jab / Cross / Lead Hook / Rear Uppercut), and bare-hand peek-a-boo guard
        const punchBlend = pp.active ? Math.min(1, at / 0.055, (pp.dur - at) / 0.08) : 0;
        const boxIkBlend = Math.max(bx, punchBlend, bareGuard ? s.guard : 0);
        if (boxIkBlend > 0.005) {
          if (bareGuard) R.chest.rotation.x += 0.08 * s.guard;
          prepareBoxingIK(R.root, R.chest);
          // Living micro-rhythm on guard fists (subtle rhythmic pump in idle, tight step bob while walking)
          const gBob = moving ? Math.cos(p) * 0.016 : Math.sin(s.time * 5.2) * 0.014;
          const gWeave = moving ? 0 : Math.sin(s.time * 2.1) * 0.018;
          const yOff = R.pivot.position.y - 0.925; // keeps fists locked relative to head/chin height across crouches & dips

          // Orthodox high guard targets in root space: lead left out protecting eyebrow/nose, rear right glued tight to cheek/jaw
          let lx = -0.082 + gWeave, ly = 1.505 + yOff + gBob, lz = 0.405 + gWeave * 0.3;
          let lhx = -0.45, lhy = -0.82, lhz = 0.35;
          let lthx = -0.72, lthy = 0.12, lthz = -0.68;

          let rx = 0.14 + gWeave * 0.6, ry = 1.475 + yOff - gBob * 0.7, rz = 0.24;
          let rhx = 0.45, rhy = -0.85, rhz = 0.15;
          let rthx = 0.72, rthy = 0.12, rthz = -0.68;

          if (bareGuard) {
            const g = s.guard;
            // Tight peek-a-boo shell: both fists high at eyebrows/temples, elbows tucked tight in front of ribs
            lx = mix(lx, -0.075, g); ly = mix(ly, 1.53 + yOff, g); lz = mix(lz, 0.30, g);
            lhx = mix(lhx, -0.25, g); lhy = mix(lhy, -0.92, g); lhz = mix(lhz, 0.28, g);
            rx = mix(rx, 0.08, g); ry = mix(ry, 1.53 + yOff, g); rz = mix(rz, 0.29, g);
            rhx = mix(rhx, 0.25, g); rhy = mix(rhy, -0.92, g); rhz = mix(rhz, 0.28, g);
          }

          if (pp.active) {
            const { coil, ext, retract } = pp;
            const fwd = ext * (1 - retract); // non-zero only on outgoing drive so retraction snaps straight back to guard!
            if (punchKind === "jab") {
              // Lightning straight lead jab down the pipe with 90-deg corkscrew forearm pronation!
              lx = mix(lx - 0.02 * coil, -0.015, ext);
              ly = mix(ly - 0.015 * coil, 1.505 + yOff, ext);
              lz = mix(lz - 0.03 * coil, 0.82, ext);
              lhx = mix(lhx, -0.78, ext); lhy = mix(lhy, -0.58, ext); lhz = mix(lhz, 0.08, ext);
              lthx = mix(lthx, 1.0, ext); lthy = mix(lthy, 0.0, ext); lthz = mix(lthz, 0.0, ext);
              // Rear fist stays glued tight to right jaw
              rx = 0.14; ry = 1.475 + yOff; rz = 0.24;
            } else if (punchKind === "bash") {
              rx = mix(0.14, 0.1, ext); ry = 1.475 + yOff; rz = mix(0.24, 0.52, ext); // it goes forward with the head
            } else if (punchKind === "cross") {
              // Explosive rear power cross straight down the centerline with full corkscrew pronation!
              rx = mix(rx + 0.03 * coil, 0.015, ext);
              ry = mix(ry - 0.02 * coil, 1.495 + yOff, ext);
              rz = mix(rz - 0.04 * coil, 0.85, ext);
              rhx = mix(rhx, 0.78, ext); rhy = mix(rhy, -0.56, ext); rhz = mix(rhz, 0.08, ext);
              rthx = mix(rthx, -1.0, ext); rthy = mix(rthy, 0.0, ext); rthz = mix(rthz, 0.0, ext);
              // Lead fist snaps tight back against left cheekbone
              lx = mix(lx, -0.11, ext); ly = mix(ly, 1.495 + yOff, ext); lz = mix(lz, 0.28, ext);
              lhx = -0.48; lhy = -0.85; lhz = 0.15;
            } else if (punchKind === "hook") {
              // Ripping horizontal lead hook: loads outside-left, arcs wide & flat across centerline with high horizontal elbow, retracts tight to chin!
              const arcOut = Math.sin(fwd * PI);
              const loadX = -0.32, loadY = 1.48 + yOff, loadZ = 0.34;
              const peakX = 0.09, peakY = 1.51 + yOff, peakZ = 0.49;
              const baseLx = mix(lx, loadX, coil);
              const baseLy = mix(ly, loadY, coil);
              const baseLz = mix(lz, loadZ, coil);
              lx = mix(baseLx, peakX, ext) - 0.09 * arcOut;
              ly = mix(baseLy, peakY, ext);
              lz = mix(baseLz, peakZ, ext) + 0.11 * arcOut;
              const elbowLift = Math.max(coil * 0.85, ext);
              lhx = mix(lhx, -0.95, elbowLift); lhy = mix(lhy, 0.24, elbowLift); lhz = mix(lhz, 0.18, elbowLift);
              // Vertical thumb-up pro hook fist
              lthx = mix(lthx, 0.12, elbowLift); lthy = mix(lthy, 0.99, elbowLift); lthz = mix(lthz, 0.0, elbowLift);
              // Rear fist stays glued to right jaw (tracks slight torso turn)
              rx = mix(rx, 0.14, ext); ry = 1.475 + yOff; rz = mix(rz, 0.32, ext);
            } else {
              // Devastating rear uppercut: dips low beneath chin, scoops forward-upward straight through centerline with palm facing back!
              const scoop = Math.sin(fwd * PI);
              const dipX = 0.21, dipY = 1.18 + yOff, dipZ = 0.26;
              const peakX = 0.02, peakY = 1.63 + yOff, peakZ = 0.52;
              const baseRx = mix(rx, dipX, coil);
              const baseRy = mix(ry, dipY, coil);
              const baseRz = mix(rz, dipZ, coil);
              rx = mix(baseRx, peakX, ext) + 0.04 * scoop;
              ry = mix(baseRy, peakY, ext) - 0.10 * scoop;
              rz = mix(baseRz, peakZ, ext) + 0.07 * scoop;
              const uc = Math.max(coil, ext);
              rhx = mix(rhx, 0.30, uc); rhy = mix(rhy, -0.95, uc); rhz = mix(rhz, mix(-0.32, 0.14, ext), uc);
              // Thumb outward (+X) -> palm faces directly back toward fighter at rising impact!
              rthx = mix(rthx, 1.0, uc); rthy = mix(rthy, 0.0, uc); rthz = mix(rthz, 0.0, uc);
              // Lead fist stays high & forward enough to keep lead elbow cleanly tucked
              lx = mix(lx, -0.10, uc); ly = mix(ly, 1.50 + yOff, uc); lz = mix(lz, mix(0.41, 0.29, ext), uc);
              lhx = -0.46; lhy = -0.85; lhz = 0.22;
            }
          }

          if (hasShieldL) {
            // the forearm lies across the body, so the shield faces the blow; a bash drives it straight out
            const bash = pp.active && punchKind === "bash" ? pp : null, z = bash ? mix(mix(0.36, 0.27, bash.coil), 0.66, bash.ext) : 0.36;
            lx = 0.08; ly = 1.27 + yOff + gBob; lz = z;
            lhx = -1; lhy = -0.35; lhz = 0.25; lthx = 0; lthy = 1; lthz = 0;
          }
          if (!equipment?.offhand || hasShieldL) solveBoxingArmIK(R.aL, -1, lx, ly, lz, lhx, lhy, lhz, lthx, lthy, lthz, boxIkBlend);
          if (!equipment?.weapon) solveBoxingArmIK(R.aR, 1, rx, ry, rz, rhx, rhy, rhz, rthx, rthy, rthz, boxIkBlend);
          localBoneDirty = true;
        }
      }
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
        localBoneDirty = true;
    }
    if (pose) {
      if (pose.cropWork) {
        const { action, amount } = pose.cropWork;
        R.chest.rotation.x += (action === "water" ? 0.35 : 0.72) * amount;
        R.aR.shoulder.rotation.x = -0.4 - amount * 0.8;
        R.aR.shoulder.rotation.z = (action === "cut" ? 0.65 : 0.25) * (1 - amount);
        R.aR.elbow.rotation.x = -0.85 + amount * 0.65;
        if (action === "water") {
          R.aL.shoulder.rotation.x = -0.4 - amount * 0.65;
          R.aL.elbow.rotation.x = -0.65;
        }
      }
      if (pose.cheer > 0) {
        R.aR.shoulder.rotation.x = -1.8 - 0.65 * pose.cheer;
        R.aL.shoulder.rotation.x = -1.5 - 0.65 * pose.cheer;
      }
      if (pose.punch > 0) {
        const arm = pose.leftPunch ? R.aL : R.aR;
        arm.shoulder.rotation.x -= 0.8 * pose.punch;
        arm.elbow.rotation.x *= 1 - pose.punch;
      }
      if (pose.recovery === "bandaging") {
        R.chest.rotation.x += 0.16;
        R.aR.shoulder.rotation.x = -0.72;
        R.aL.shoulder.rotation.x = -0.58;
        R.aR.elbow.rotation.x = -1.3;
        R.aL.elbow.rotation.x = -1.05;
      }
    }

    // Drinking and eating come after sitting, so they work on a bench too
    const drunk = pose?.recovery === "drinking", u = drunk ? pose.drink ?? 0 : reaching ? (nowMs - combat.drink) / DRINK_TIME_MS : 1,
      using = u >= 0 && u < 1 && !isSleeping ? (drunk ? "healing_potion" : combat.using) : null, kind = using && usingKind(using),
      handsFull = !!kind && u >= SWAP && u < BACK, off = equipment?.offhand ?? null, weapon = equipment?.weapon ?? null, back = equipment?.back ?? null;
    if (kind) {
      // only a near avatar's hand is posed afresh every frame
      if (!nearDetail) { R.aL.hand.rotation.set(0, 0, 0); R.aR.hand.rotation.set(0, 0, 0); }
      poseUsing(R, kind, u, reducedMotion);
      localBoneDirty = true;
    }
    R.gear.used.show(handsFull ? using : isPotion(off) ? off : null, handsFull ? u : 0);
    const uncorking = handsFull && kind === "drink";
    R.gear.cork.visible = uncorking && u > CORK_POP - 0.01 && u < 0.4;
    if (reaching) {
      // what the hands carried waits out of the way; a sword waits in the scabbard if that is free
      if (off && R.gear.shields[off]) R.gear.shields[off].visible = !handsFull;
      R.gear.swordL.group.visible = (isSword(off) || isArtisanGear(off)) && !handsFull;
      R.gear.swordR.group.visible = (isSword(weapon) || isArtisanGear(weapon)) && !uncorking;
      if (isSword(weapon) && !isSword(back) && R.blade.visible !== uncorking) {
        R.blade.visible = uncorking;
        if (uncorking) swordMaterials(weapon).forEach((m, i) => { R.bladeMeshes[i]!.material = m; });
      }
    }

    // Re-sync world matrices after local combat/IK edits so cloth (cape/tabard) & arm colliders whip cleanly with every punch!
    if (isSleeping) {
      R.pivot.position.set(0, 0.925, 0);
      R.pivot.rotation.set(0, 0, 0);
      R.hips.rotation.set(0, 0, 0);
      R.chest.rotation.set(0, 0, 0);
      R.head.rotation.set(0.06, 0, 0);
      for (const [leg, arm, side] of [[R.lL, R.aL, -1], [R.lR, R.aR, 1]] as const) {
        leg.thigh.rotation.set(0, 0, side * 0.045);
        leg.knee.rotation.x = 0.04;
        leg.foot.rotation.x = 0;
        arm.shoulder.rotation.set(0.05, 0, side * 0.09);
        arm.elbow.rotation.x = -0.12;
      }
      R.footShadows.forEach((shadow) => (shadow.visible = false));
      localBoneDirty = true;
    }
    if (localBoneDirty && (R.cape.mesh.visible || R.tabard.mesh.visible)) {
      R.root.updateWorldMatrix(true, true);
    }

    if (barrier.current) barrier.current.visible = shieldRaised;

    // Fine facial/finger/scabbard secondary motion only for close-up characters
    if (nearDetail) {
      const effort = bx > 0.1 || pp.active || bareGuard ? 1.0 : a === "Run" ? 0.3 + 0.6 * r : a === "Walk" ? 0.1 : a === "Dodge" || a === "Jump" ? 0.6
        : a === "Punch" || a === "Kick" || a === "Block" || a === "Victory" ? 0.95 : a === "Hit" || a === "KO" ? 0.15
        : 0.06 + (s.fidget.kind === 2 ? s.fidget.pulse * 0.6 : 0);
      const gripL = R.gear.swordL.group.visible || (handsFull && kind === "sup") ? 1 : handsFull || isPotion(off) ? 0.62 : 0;
      const arms = [R.aL, R.aR];
      const grip = [gripL, uncorking && u < 0.4 ? 1 : gripRBase];

      for (let i = 0; i < 2; i++) {
        const arm = arms[i]!;
        s.fist[i] += (Math.max(effort, grip[i]!) - s.fist[i]!) * (1 - Math.exp(-dt * 16));
        arm.fist.morphTargetInfluences![0] = s.fist[i]!;
      }

      // Eyes: the gaze darts between resting points, and the upper lids sweep down to blink
      const gaze = s.gaze;
      gaze.next -= dt;
      if (gaze.next <= 0) {
        gaze.next = 0.5 + Math.random() * 2.2;
        const ahead = Math.random() < 0.45;
        gaze.tx = ahead ? 0 : (Math.random() - 0.5) * 0.3;
        gaze.ty = ahead ? 0 : (Math.random() - 0.5) * 0.12;
        gaze.meet = Math.random() < 0.7;
      }
      // residents (only they can sleep) mostly meet the eyes of whoever stands before them; both eyes turn in to the same spot
      let near = 2.5;
      if (sleeping && gaze.meet) {
        const to = R.head.worldToLocal(w.tmp.copy(camera.position)), side = Math.atan2(to.x, to.z), high = Math.atan2(to.y - 0.12, to.z);
        if (to.z > 0.3 && to.z < 6 && Math.abs(side) < 0.5 && Math.abs(high) < 0.3) { gaze.tx = side; gaze.ty = high; near = to.z; }
      }
      const dart = 1 - Math.exp(-dt * 30);
      gaze.x += (gaze.tx - gaze.x) * dart;
      gaze.y += (gaze.ty - gaze.y) * dart;
      s.blink -= dt;
      if (s.blink <= 0) s.blink = 2.5 + Math.random() * 3;
      const closing = s.blink < 0.16 ? Math.sin((1 - s.blink / 0.16) * PI) : 0;
      const eyeYaw = Math.max(-0.35, Math.min(0.35, gaze.x + s.look * 0.6));
      const cross = 0.0315 / near;
      R.eyes[0]!.rotation.set(-gaze.y, eyeYaw + cross, 0);
      R.eyes[1]!.rotation.set(-gaze.y, eyeYaw - cross, 0);
      const lidRot = isSleeping ? 0.52 : closing * 0.52 + Math.max(0, -gaze.y) * 0.6;
      R.lids[0]!.rotation.x = lidRot;
      R.lids[1]!.rotation.x = lidRot;

      // Critically damped secondary spring-damper hair physics responding to movement, jumps, and turns
      const yawNow = out.rotation.y;
      let yawDelta = yawNow - s.hair.prevYaw;
      if (yawDelta > PI) yawDelta -= PI * 2;
      else if (yawDelta < -PI) yawDelta += PI * 2;
      s.hair.prevYaw = yawNow;
      const yawVel = Math.max(-6, Math.min(6, yawDelta / Math.max(dt, 1e-3)));
      const targetHx = Math.max(-0.14, Math.min(0.14, -lv.z * 0.018 - Math.max(0, s.vy) * 0.01 + Math.min(0, s.vy) * 0.014 + s.impact.x * 0.16));
      const targetHz = Math.max(-0.11, Math.min(0.11, lv.x * 0.018 - yawVel * 0.018));
      const kHair = 68, dampHair = 10.5;
      const stepDt = Math.min(dt, 0.04);
      s.hair.vx += ((targetHx - s.hair.x) * kHair - s.hair.vx * dampHair) * stepDt;
      s.hair.vz += ((targetHz - s.hair.z) * kHair - s.hair.vz * dampHair) * stepDt;
      s.hair.x = Math.max(-0.14, Math.min(0.14, s.hair.x + s.hair.vx * stepDt));
      s.hair.z = Math.max(-0.11, Math.min(0.11, s.hair.z + s.hair.vz * stepDt));
      const idleWave = Math.sin(s.time * 2.6) * 0.008;
      R.hair.rotation.set(s.hair.x + idleWave, 0, s.hair.z + Math.cos(s.time * 1.9) * 0.005);

      // The scabbard bounces on its strap with every footfall and swings out with the sway
      if (R.scabbard.visible) {
        const py = R.pivot.position.y, vy = Number.isNaN(s.lastPivot) ? 0 : (py - s.lastPivot) / Math.max(dt, 1e-3);
        const kick = Math.max(-25, Math.min(25, (vy - s.pivotVy) / Math.max(dt, 1e-3)));
        s.lastPivot = py;
        s.pivotVy = vy;
        const kScab = s.scab;
        kScab.v += (kick * 0.012 - 160 * kScab.x - 11 * kScab.v) * dt;
        kScab.x = Math.max(-0.05, Math.min(0.05, kScab.x + kScab.v * dt));
        kScab.vz += (-c.sway * 30 - s.bank * 4 - 120 * kScab.z - 9 * kScab.vz) * dt;
        kScab.z = Math.max(-0.06, Math.min(0.06, kScab.z + kScab.vz * dt));
        R.scabbard.quaternion.copy(SHEATHED).multiply(_swing.setFromEuler(_euler.set(kScab.x, 0, kScab.z)));
      }
    }

    // Cloth simulation (full Verlet for hero/close characters; lightweight flowing drape for distant NPCs)
    if (R.cape.mesh.visible || R.tabard.mesh.visible) {
      w.inv.copy(out.matrixWorld).invert();
      const fillAnchors = (src: Vector3[], dst: Vector3[], from: Object3D) => {
        for (let i = 0; i < src.length; i++) from.localToWorld(dst[i]!.copy(src[i]!));
        return dst;
      };
      const speed = Math.min(1, s.vel.length() / 8);
      const sheathed = R.scabbard.visible, capeA = sheathed ? R.capeOverSheath : R.capeOverBack;
      R.backPlane.point.set(0, 0, sheathed ? -0.17 : -0.145).applyMatrix4(R.chest.matrixWorld);
      R.backPlane.normal.set(0, 0, -1).transformDirection(R.chest.matrixWorld);
      R.backPlane.up.set(0, 1, 0).transformDirection(R.chest.matrixWorld);
      R.frontPlane.point.set(0, 0, 0.11).applyMatrix4(R.hips.matrixWorld);
      R.frontPlane.normal.set(0, 0, 1).transformDirection(R.hips.matrixWorld);

      if (isSleeping || reaching || (highDetail && camDistSq < 7 * 7)) {
        // Reuse collider objects in-place — zero per-frame Vector3 allocations!
        while (w.colliders.length < R.colliders.length) w.colliders.push({ p: new Vector3(), q: R.colliders[w.colliders.length]!.end && new Vector3(), r: 0 });
        for (let i = 0; i < R.colliders.length; i++) {
          const col = R.colliders[i]!;
          const target = w.colliders[i]!;
          target.p.setFromMatrixPosition(col.o.matrixWorld);
          if (col.end) target.q!.setFromMatrixPosition(col.end.matrixWorld);
          target.r = col.r * S * 1.02;
        }
        const airborne = a === "Jump" ? 1 : 0;
        w.airflow.set(
          Math.sin(s.time * 1.7) * 0.65 + Math.max(-4, Math.min(4, lv.x * 0.8 + turn * 0.45)),
          speed * 0.8 + sp * 0.75,
          -(1 + speed * speed * 7 + sp * 5.5 + airborne * 2),
        ).applyQuaternion(w.q);
        if (R.cape.mesh.visible) {
          R.cape.update(
            dt,
            w.inv,
            fillAnchors(capeA, w.capeWorld, R.chest),
            w.colliders,
            s.time,
            { gravity: -9.5 - airborne * 2, wind: 1.2 + speed * 2.4, drag: 0.02, damp: 0.975, airflow: w.airflow, follow: 0.8, floor: a === "Dodge" ? wp.y + 0.015 : undefined },
            R.backPlane,
            R.chest.matrixWorld,
          );
        }
        if (R.tabard.mesh.visible) {
          R.tabard.update(
            dt,
            w.inv,
            fillAnchors(R.tabardA, w.tabardWorld, R.chest),
            w.colliders,
            s.time,
            { gravity: -9.5, wind: 0.5 + speed * 1.6, drag: 0.04, damp: 0.98, follow: 0.7, floor: a === "Dodge" ? wp.y + 0.015 : undefined },
            R.frontPlane,
            R.hips.matrixWorld,
          );
        }
      } else {
        if (R.cape.mesh.visible) {
          R.cape.updateSimple(w.inv, fillAnchors(capeA, w.capeWorld, R.chest), R.backPlane, s.time, speed);
        }
        if (R.tabard.mesh.visible) {
          R.tabard.updateSimple(w.inv, fillAnchors(R.tabardA, w.tabardWorld, R.chest), R.frontPlane, s.time, speed * 0.6);
        }
      }
    }
  });

  // the hero's blade leaves an arc through the fast part of the swing
  const ribbon = useMemo(() => reaching && !reducedMotion ? new SwordRibbon() : null, [reaching, reducedMotion]);
  useEffect(() => {
    const parent = outer.current;
    if (!parent || !ribbon) return;
    parent.add(ribbon.mesh);
    return () => { parent.remove(ribbon.mesh); ribbon.dispose(); };
  }, [ribbon]);
  useFrame((_, delta) => {
    if (!ribbon) return;
    const at = (performance.now() - combat.attack) / 1000 / ATTACK_TIME, { swordL, swordR } = rig.gear;
    const held = combat.attackHand === "offhand" ? swordL : swordR;
    const blade = held.group.visible && held.meshes[0]!.visible ? held.group : combat.attackHand !== "offhand" && rig.blade.parent === rig.aR.hand ? rig.blade : null;
    ribbon.update(delta, at > 0.15 && at < 0.45 ? blade : null);
  });

  return (
    // the rig is built with its sword arm on +x, which is the left of someone who faces +z: this mirror makes it the right
    <group ref={outer} scale={tall}>
      {isShield(equipment?.offhand) && <ShieldBarrier meshRef={barrier} shield={equipment?.offhand}
        stamina={shieldStamina} reducedMotion={reducedMotion} />}
    </group>
  );
});
export default Avatar;
