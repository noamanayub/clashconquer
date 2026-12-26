import {
  ACESFilmicToneMapping,
  AmbientLight,
  Box3,
  BoxGeometry,
  CylinderGeometry,
  DirectionalLight,
  DodecahedronGeometry,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  ELEMENT_COLORS,
  ITEM_DEFINITIONS,
  JAIL_KEY_STYLES,
  isArtisanGear,
  isClothes,
  isPotion,
  isShield,
  type ItemId,
} from "@clash/shared";
import { clothesForm } from "./clothes-form";
import { createGearModel } from "./GearModel";
import {
  armorParts,
  bagParts,
  flaskParts,
  gearMats,
  helmetParts,
  isSword,
  shieldLooks,
  swordMaterials,
  tonicMaterial,
} from "./avatar-gear";
import { sword } from "./avatar-parts";
import { BOWL, BOWL_FILL, STEW, bowl, loaf } from "./held-gear";
import { getNormal, getTexture } from "./materials";

const thumbCache = new Map<ItemId, string>();
let renderer: WebGLRenderer | null = null;
let scene: Scene | null = null;
let camera: PerspectiveCamera | null = null;
let webglUnavailable = false;

function ensureRenderer() {
  if (webglUnavailable || typeof document === "undefined") return null;
  if (renderer && scene && camera) return { renderer, scene, camera };
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(128, 128, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;

    scene = new Scene();
    scene.add(new HemisphereLight("#e8f0ff", "#3b3022", 1.35));
    scene.add(new AmbientLight("#ffffff", 0.55));
    // metal is black without something to reflect
    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    const key = new DirectionalLight("#fff4dc", 2.8);
    key.position.set(2.4, 3.2, 3.6);
    scene.add(key);
    const rim = new DirectionalLight("#8ec5ff", 1.4);
    rim.position.set(-2.8, 1.4, -2.2);
    scene.add(rim);

    camera = new PerspectiveCamera(32, 1, 0.01, 50);
    return { renderer, scene, camera };
  } catch {
    webglUnavailable = true;
    return null;
  }
}

function buildItemModel(id: ItemId): Group {
  const g = new Group();
  const mats = gearMats();
  const def = ITEM_DEFINITIONS[id];

  if (isClothes(id)) {
    const form = clothesForm(id);
    form.rotation.set(0.05, 0.4, 0);
    g.add(form);
    return g;
  }

  if (isSword(id)) {
    const sw = sword();
    const m = swordMaterials(id);
    const pivot = new Group();
    pivot.add(new Mesh(sw.blade, m[0]), new Mesh(sw.hilt, m[1]), new Mesh(sw.grip, m[2]));
    pivot.rotation.set(0.25, -0.35, -0.78);
    g.add(pivot);
    return g;
  }

  if (isShield(id)) {
    const parts = shieldLooks()[id] ?? [];
    const shield = new Group();
    for (const [geo, mat] of parts) shield.add(new Mesh(geo, mat));
    shield.rotation.set(-0.2, 0.45, 0.08);
    g.add(shield);
    return g;
  }

  if (isArtisanGear(id)) {
    const model = createGearModel(id);
    model.rotation.set(0.22, -0.45, -0.35);
    g.add(model);
    return g;
  }

  if (id === "blackglass_bread" || id === "blackglass_stew") {
    const food = new Group();
    if (id === "blackglass_bread") {
      food.add(new Mesh(loaf()[0], mats.crust));
      food.rotation.set(0.35, -0.5, -0.95);
    } else {
      const { wood, stew } = bowl(), filling = new Mesh(stew, tonicMaterial(STEW, BOWL_FILL));
      filling.position.x = BOWL.out;
      food.add(new Mesh(wood, mats.timber), filling);
      food.rotation.set(0.75, 0.5, 0);
    }
    g.add(food);
    return g;
  }

  if (id === "leather" || id === "raw_meat") {
    const bundle = new Group(), hide = new Mesh(new CylinderGeometry(0.16, 0.16, 0.8, 20), mats.tan), cord = (x: number) => {
      const ring = new Mesh(new TorusGeometry(0.165, 0.016, 8, 24), mats.leather);
      ring.position.y = x;
      return ring;
    };
    if (id === "leather") {
      // a rolled hide tied with two cords
      const inner = new Mesh(new TorusGeometry(0.08, 0.016, 6, 20), mats.leather);
      inner.rotation.x = Math.PI / 2;
      inner.position.y = 0.4;
      bundle.add(hide, inner);
      for (const y of [-0.22, 0.22]) { const ring = cord(y); ring.rotation.x = Math.PI / 2; bundle.add(ring); }
      bundle.rotation.set(0.5, 0.2, -1.05);
    } else {
      // a joint on the bone, dressed for the counter
      const joint = new Mesh(new SphereGeometry(0.26, 24, 16), new MeshStandardMaterial({ color: "#a1473d", roughness: 0.5 })), bone = new MeshStandardMaterial({ color: "#e9dfc9", roughness: 0.6 });
      joint.scale.set(1, 1.25, 0.85);
      const shank = new Mesh(new CylinderGeometry(0.045, 0.055, 0.42, 12), bone), end = new Mesh(new SphereGeometry(0.075, 14, 10), bone);
      shank.position.y = 0.45; end.position.y = 0.66;
      bundle.add(joint, shank, end);
      bundle.rotation.set(0.2, 0.3, -0.7);
    }
    g.add(bundle);
    return g;
  }

  if (isPotion(id)) {
    const f = flaskParts();
    const color = def.element ? ELEMENT_COLORS[def.element] : id === "strong_healing_potion" ? "#ef4444" : "#c83232";
    const glass = new MeshStandardMaterial({
      color: "#e6f4f8",
      roughness: 0.12,
      metalness: 0.08,
      transparent: true,
      opacity: 0.38,
    });
    const flask = new Group();
    flask.add(
      new Mesh(f.tonic, tonicMaterial(color, [-0.04, 0.0145, 0.0425, 1])),
      new Mesh(f.glass, glass),
      new Mesh(f.cork, mats.leather),
    );
    flask.rotation.set(0.2, 0.3, -0.1);
    g.add(flask);
    return g;
  }

  if (id === "leather_helmet" || id === "iron_helmet") {
    const h = helmetParts();
    const helm = new Group();
    if (id === "iron_helmet") {
      helm.add(new Mesh(h.iron, mats.iron), new Mesh(h.ironTrim, mats.oldBrass));
    } else {
      helm.add(new Mesh(h.leather, mats.leather));
    }
    helm.rotation.set(0.18, 0.55, 0);
    g.add(helm);
    return g;
  }

  if (id === "leather_tunic" || id === "chest_armor" || id === "guard_uniform") {
    const a = armorParts();
    const plateMat =
      id === "chest_armor"
        ? mats.iron
        : id === "guard_uniform"
          ? new MeshStandardMaterial({ color: "#9e2a2b", roughness: 0.65, map: getTexture("canvas") })
          : mats.leather;
    const chest = new Group();
    chest.add(
      new Mesh(a.cuirass, plateMat),
      new Mesh(a.cuirassTrim, mats.oldBrass),
    );
    chest.rotation.set(0.16, 0.48, 0);
    g.add(chest);
    return g;
  }

  if (id === "leather_pants" || id === "iron_pants") {
    const a = armorParts();
    const legMat = id === "iron_pants" ? mats.iron : mats.leather;
    const legs = new Group();
    for (const side of [-1, 1]) {
      const leg = new Group();
      leg.add(new Mesh(a.greave, legMat), new Mesh(a.kneeCop, mats.oldBrass));
      leg.position.x = side * 0.095;
      legs.add(leg);
    }
    legs.rotation.set(0.18, 0.45, 0);
    g.add(legs);
    return g;
  }

  if (id === "leather_satchel" || id === "explorer_pack" || id === "royal_pack" || id === "infinite_bag") {
    const b = bagParts();
    const bagColor =
      id === "royal_pack"
        ? "#2c6490"
        : id === "explorer_pack"
          ? "#53684c"
          : id === "infinite_bag"
            ? "#6e4299"
            : "#7d5130";
    const bodyMat = new MeshStandardMaterial({
      color: bagColor,
      map: getTexture("canvas"),
      normalMap: getNormal("canvas"),
      roughness: 0.68,
    });
    const trimMat = id === "royal_pack" ? new MeshStandardMaterial({ color: "#3be8b0", metalness: 0.6, roughness: 0.25 }) : mats.oldBrass;
    const pack = new Group();
    pack.add(new Mesh(b.body, bodyMat), new Mesh(b.trim, trimMat));
    pack.rotation.set(0.22, Math.PI - 0.52, 0);
    g.add(pack);
    return g;
  }

  if (id === "wood") {
    const barkMat = new MeshStandardMaterial({ map: getTexture("bark"), normalMap: getNormal("bark"), roughness: 0.88 });
    const cutMat = new MeshStandardMaterial({ map: getTexture("oak"), roughness: 0.82 });
    const logGeo = new CylinderGeometry(0.12, 0.125, 0.52, 14);
    for (const [x, y, z] of [
      [-0.12, 0, 0],
      [0.12, 0, 0.02],
      [0, 0.19, 0.01],
    ]) {
      const log = new Mesh(logGeo, [barkMat, cutMat, cutMat]);
      log.rotation.z = Math.PI / 2;
      log.position.set(x, y, z);
      g.add(log);
    }
    g.rotation.set(0.42, 0.55, 0.1);
    return g;
  }

  if (id === "stone" || id === "iron") {
    const rockMat = new MeshStandardMaterial({
      color: id === "iron" ? "#6c7480" : "#b2b6ae",
      map: getTexture("rock"),
      normalMap: getNormal("rock"),
      roughness: id === "iron" ? 0.52 : 0.85,
      metalness: id === "iron" ? 0.45 : 0.05,
    });
    const ore = new Mesh(new DodecahedronGeometry(0.28, 1), rockMat);
    ore.scale.set(1.15, 0.88, 1);
    g.add(ore);
    if (id === "iron") {
      const veinMat = new MeshStandardMaterial({
        color: "#ff9b4a",
        emissive: "#d95d16",
        emissiveIntensity: 0.65,
        metalness: 0.7,
        roughness: 0.25,
      });
      for (const pos of [
        [0.16, 0.08, 0.18],
        [-0.14, -0.05, 0.2],
        [0.05, 0.18, -0.1],
      ]) {
        const vein = new Mesh(new BoxGeometry(0.09, 0.07, 0.09), veinMat);
        vein.position.set(pos[0]!, pos[1]!, pos[2]!);
        vein.rotation.set(0.5, 0.8, 0.3);
        g.add(vein);
      }
    }
    g.rotation.set(0.35, 0.6, 0.15);
    return g;
  }

  if (id === "rare_gem" || id === "fire_stone" || id === "lightning_stone" || id === "venom_stone") {
    const color =
      id === "rare_gem"
        ? "#1fe0ad"
        : id === "fire_stone"
          ? ELEMENT_COLORS.fire
          : id === "lightning_stone"
            ? ELEMENT_COLORS.lightning
            : ELEMENT_COLORS.poison;
    const gemMat = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.45,
      metalness: 0.25,
      roughness: 0.14,
      flatShading: true,
    });
    const crystal = new Mesh(new OctahedronGeometry(0.26, 0), gemMat);
    crystal.scale.set(0.82, 1.25, 0.82);
    crystal.rotation.set(0.25, 0.45, 0.15);
    g.add(crystal);
    return g;
  }

  if (id.startsWith("key_") || id === "treasure_key") {
    const style = JAIL_KEY_STYLES[id as keyof typeof JAIL_KEY_STYLES];
    const keyMat = new MeshStandardMaterial({
      color: style?.color ?? "#e6c667",
      metalness: 0.82,
      roughness: 0.24,
    });
    const ring = new Mesh(new TorusGeometry(0.11, 0.032, 10, 20), keyMat);
    ring.position.x = -0.18;
    const shaft = new Mesh(new CylinderGeometry(0.025, 0.025, 0.36, 10), keyMat);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.x = 0.09;
    const tooth1 = new Mesh(new BoxGeometry(0.04, 0.1, 0.04), keyMat);
    tooth1.position.set(0.18, -0.055, 0);
    const tooth2 = new Mesh(new BoxGeometry(0.04, 0.08, 0.04), keyMat);
    tooth2.position.set(0.25, -0.045, 0);
    const key = new Group();
    key.add(ring, shaft, tooth1, tooth2);
    key.rotation.set(0.25, -0.3, -0.55);
    g.add(key);
    return g;
  }

  // Fallback 3D crop props (wheat, corn, cabbage, pumpkin)
  const color =
    id === "cabbage"
      ? "#7da453"
      : id === "pumpkin"
        ? "#df7b32"
        : "#e1bc65";
  const foodMat = new MeshStandardMaterial({
    color,
    map: getTexture("canvas"),
    roughness: 0.65,
  });
  const orb = new Mesh(new SphereGeometry(0.24, 16, 12), foodMat);
  if (id === "pumpkin") orb.scale.set(1.12, 0.85, 1.12);
  g.add(orb);
  g.rotation.set(0.35, 0.4, 0);
  return g;
}

/** Lazily renders and caches a crisp 128x128 3D thumbnail PNG for the given ItemId. */
export function getItemThumbnail(id: ItemId): string | null {
  const cached = thumbCache.get(id);
  if (cached) return cached;
  const ctx = ensureRenderer();
  if (!ctx) return null;

  const model = buildItemModel(id);
  ctx.scene.add(model);
  model.updateMatrixWorld(true);

  const box = new Box3().setFromObject(model);
  const center = new Vector3();
  const size = new Vector3();
  box.getCenter(center);
  box.getSize(size);
  model.position.sub(center);
  model.updateMatrixWorld(true);

  const maxDim = Math.max(size.x, size.y, size.z, 0.05);
  const fovRad = (ctx.camera.fov * Math.PI) / 180;
  const dist = (maxDim / 2) / Math.tan(fovRad / 2) * 1.08 + size.z / 2;

  ctx.camera.position.set(0, maxDim * 0.04, dist);
  ctx.camera.lookAt(0, 0, 0);
  ctx.renderer.clear();
  ctx.renderer.render(ctx.scene, ctx.camera);

  const dataUrl = ctx.renderer.domElement.toDataURL("image/png");
  ctx.scene.remove(model);
  thumbCache.set(id, dataUrl);
  return dataUrl;
}
