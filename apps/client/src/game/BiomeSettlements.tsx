import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BIOME_SETTLEMENTS,
  BIOME_SETTLEMENT_HOUSES,
  type BiomeClimate,
  type BiomeHouseDef,
  type BiomeSettlement,
} from "@clash/shared";
import {
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { SignPanel } from "./DistrictSign";
import { bakedGlowMaterial } from "./light-bake";
import { getTexture } from "./materials";
import { isSphereVisible, quantizeGeometry, syncFrustum } from "./perf-utils";
import { usePooledPointLight } from "./Props";

const CULL_DISTANCE = 240;
const CULL_DISTANCE_SQ = CULL_DISTANCE * CULL_DISTANCE;

const SIGN_DIMENSIONS = {
  width: 3.6,
  height: 0.72,
  depth: 0.12,
  frame: 0.08,
  frameDepth: 0.16,
};

const SETTLEMENT_SIGNS: Record<string, { dx: number; dz: number; yaw: number }> = {
  // Between x=-112 and x=0 roads; face +x toward the main north/south road.
  frosthaven: { dx: 28, dz: 0, yaw: Math.PI / 2 },
  sunhaven: { dx: 28, dz: 0, yaw: Math.PI / 2 },
  // Crossroad at z=64; face +z toward the Deepwood Shrine / Stonecrest Camp road.
  timberhollow: { dx: 0, dz: 28, yaw: 0 },
  "stonecrest-stead": { dx: 0, dz: 28, yaw: 0 },
};

const SETTLEMENT_GROUND_MAT_KEY: Record<BiomeClimate, "snowPad" | "desertPad" | "forestPad" | "highlandPad"> = {
  snow: "snowPad",
  desert: "desertPad",
  forest: "forestPad",
  highlands: "highlandPad",
};

const HOUSES_BY_SETTLEMENT = new Map<string, BiomeHouseDef[]>();
for (const house of BIOME_SETTLEMENT_HOUSES) {
  const list = HOUSES_BY_SETTLEMENT.get(house.settlementId) ?? [];
  list.push(house);
  HOUSES_BY_SETTLEMENT.set(house.settlementId, list);
}

function makeStripedAwningTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const stripes = 8;
  const sw = canvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#e09f2d" : "#228b8d";
    ctx.fillRect(i * sw, 0, sw, canvas.height);
    // Subtle woven crease shading near stripe borders.
    ctx.fillStyle = "rgba(255, 248, 224, 0.14)";
    ctx.fillRect(i * sw + 2, 0, 3, canvas.height);
    ctx.fillStyle = "rgba(22, 18, 12, 0.12)";
    ctx.fillRect((i + 1) * sw - 3, 0, 3, canvas.height);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeGableGeometry(span: number, rise: number, thickness: number): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(-span / 2, 0);
  shape.lineTo(span / 2, 0);
  shape.lineTo(0, rise);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  // Extrude runs along +Z by default; rotate so thickness aligns along X and span along Z.
  geo.translate(0, 0, -thickness / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function makeAmphoraGeometry(): LatheGeometry {
  const profile = [
    new Vector2(0.0, 0.0),
    new Vector2(0.14, 0.0),
    new Vector2(0.24, 0.18),
    new Vector2(0.27, 0.36),
    new Vector2(0.18, 0.56),
    new Vector2(0.1, 0.68),
    new Vector2(0.14, 0.78),
    new Vector2(0.11, 0.8),
  ];
  const geo = new LatheGeometry(profile, 10);
  geo.computeVertexNormals();
  return geo;
}

function makeOasisRimShape(radius: number): ExtrudeGeometry {
  const shape = new Shape();
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = radius + Math.sin(a * 5) * 0.28 + Math.cos(a * 3 + 0.6) * 0.22;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const hole = new Shape();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = radius - 0.88 + Math.sin(a * 5 + 0.2) * 0.2 + Math.cos(a * 4) * 0.15;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  shape.holes.push(hole);
  const geo = new ExtrudeGeometry(shape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function makeOasisWaterGeometry(radius: number): Shape {
  const shape = new Shape();
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = radius + Math.sin(a * 5 + 0.2) * 0.2 + Math.cos(a * 4) * 0.15;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  return shape;
}

function makePalmFrondGeometry(): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.9, 0.26, 2.3, 0.0);
  shape.quadraticCurveTo(0.9, -0.26, 0, 0);
  const geo = new ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false, curveSegments: 8 });
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const droop = -0.14 * x * x + 0.18 * x;
    pos.setY(i, y + droop);
  }
  geo.computeVertexNormals();
  return geo;
}

interface LocalAssets {
  geos: {
    box: BoxGeometry;
    roundedBox: RoundedBoxGeometry;
    cyl: CylinderGeometry;
    taperCyl: CylinderGeometry;
    cone: ConeGeometry;
    sphere: SphereGeometry;
    icicle: ConeGeometry;
    padCircle: CircleGeometry;
    padRing: CircleGeometry;
    snowGable: ExtrudeGeometry;
    forestGable: ExtrudeGeometry;
    highlandGable: ExtrudeGeometry;
    amphora: LatheGeometry;
    oasisRim: ExtrudeGeometry;
    oasisWater: ExtrudeGeometry;
    palmFrond: ExtrudeGeometry;
    reedBlade: ConeGeometry;
    flameOuter: ConeGeometry;
    flameMid: ConeGeometry;
    flameCore: ConeGeometry;
    signPost: RoundedBoxGeometry;
  };
  mats: {
    snowPad: MeshStandardMaterial;
    desertPad: MeshStandardMaterial;
    forestPad: MeshStandardMaterial;
    highlandPad: MeshStandardMaterial;
    snowBlanket: MeshStandardMaterial;
    iceEave: MeshStandardMaterial;
    darkTimber: MeshStandardMaterial;
    pineTimber: MeshStandardMaterial;
    oakDoor: MeshStandardMaterial;
    windowFrame: MeshStandardMaterial;
    windowGlowWarm: MeshStandardMaterial;
    windowGlowFrost: MeshStandardMaterial;
    lanternGlow: MeshStandardMaterial;
    emberCap: MeshStandardMaterial;
    smoke: MeshBasicMaterial;
    awning: MeshStandardMaterial;
    terracotta: MeshStandardMaterial;
    oasisStone: MeshStandardMaterial;
    oasisWater: MeshStandardMaterial;
    reed: MeshStandardMaterial;
    palmTrunk: MeshStandardMaterial;
    palmFrond: MeshStandardMaterial;
    palmDate: MeshStandardMaterial;
    mossRoof: MeshStandardMaterial;
    slateCap: MeshStandardMaterial;
    quoinDark: MeshStandardMaterial;
    crateWood: MeshStandardMaterial;
    herbGreen: MeshStandardMaterial;
    iron: MeshStandardMaterial;
    hearthStone: MeshStandardMaterial;
    charredLog: MeshStandardMaterial;
    emberBed: MeshStandardMaterial;
    flameOuter: MeshBasicMaterial;
    flameMid: MeshBasicMaterial;
    flameCore: MeshBasicMaterial;
    signPost: MeshStandardMaterial;
  };
  textures: CanvasTexture[];
}

function buildLocalAssets(): LocalAssets {
  const awningTex = makeStripedAwningTexture();
  const oakTex = getTexture("oak");

  const waterShape = makeOasisWaterGeometry(3.48);
  const oasisWaterGeo = new ExtrudeGeometry(waterShape, { depth: 0.04, bevelEnabled: false });
  oasisWaterGeo.rotateX(-Math.PI / 2);
  oasisWaterGeo.computeVertexNormals();

  return {
    geos: {
      box: new BoxGeometry(1, 1, 1),
      roundedBox: new RoundedBoxGeometry(1, 1, 1, 2, 0.06),
      cyl: new CylinderGeometry(0.5, 0.5, 1, 10),
      taperCyl: new CylinderGeometry(0.36, 0.52, 1, 8),
      cone: new ConeGeometry(0.5, 1, 8),
      sphere: new SphereGeometry(0.5, 12, 10),
      icicle: new ConeGeometry(0.055, 0.34, 5),
      padCircle: new CircleGeometry(1, 40),
      padRing: new CircleGeometry(1, 32),
      snowGable: makeGableGeometry(6.0, 2.45, 0.28),
      forestGable: makeGableGeometry(5.8, 1.9, 0.28),
      highlandGable: makeGableGeometry(5.8, 1.85, 0.3),
      amphora: makeAmphoraGeometry(),
      oasisRim: makeOasisRimShape(4.15),
      oasisWater: oasisWaterGeo,
      palmFrond: makePalmFrondGeometry(),
      reedBlade: new ConeGeometry(0.045, 0.9, 4),
      flameOuter: new ConeGeometry(0.58, 1.32, 7),
      flameMid: new ConeGeometry(0.38, 1.02, 7),
      flameCore: new ConeGeometry(0.22, 0.66, 6),
      signPost: new RoundedBoxGeometry(0.18, 2.55, 0.18, 2, 0.03),
    },
    mats: {
      snowPad: new MeshStandardMaterial({
        color: "#dce8f5",
        roughness: 0.94,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      desertPad: new MeshStandardMaterial({
        color: "#d8be92",
        roughness: 0.95,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      forestPad: new MeshStandardMaterial({
        color: "#615b40",
        roughness: 0.97,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      highlandPad: new MeshStandardMaterial({
        color: "#7f7d77",
        roughness: 0.95,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      snowBlanket: new MeshStandardMaterial({
        color: "#eef4fb",
        roughness: 0.88,
        metalness: 0.02,
      }),
      iceEave: new MeshStandardMaterial({
        color: "#b8e1ff",
        roughness: 0.18,
        metalness: 0.05,
        transparent: true,
        opacity: 0.72,
      }),
      darkTimber: new MeshStandardMaterial({
        color: "#4d3422",
        roughness: 0.86,
      }),
      pineTimber: new MeshStandardMaterial({
        color: "#6e4b2e",
        roughness: 0.85,
      }),
      oakDoor: new MeshStandardMaterial({
        color: "#5b3b24",
        roughness: 0.82,
      }),
      windowFrame: new MeshStandardMaterial({
        color: "#3b291c",
        roughness: 0.84,
      }),
      windowGlowWarm: new MeshStandardMaterial({
        color: "#ffd08a",
        emissive: "#f59e0b",
        emissiveIntensity: 1.45,
        roughness: 0.28,
      }),
      windowGlowFrost: new MeshStandardMaterial({
        color: "#ffe2b0",
        emissive: "#fb923c",
        emissiveIntensity: 1.65,
        roughness: 0.35,
      }),
      lanternGlow: new MeshStandardMaterial({
        color: "#ffe4b5",
        emissive: "#f59e0b",
        emissiveIntensity: 2.1,
        roughness: 0.2,
      }),
      emberCap: new MeshStandardMaterial({
        color: "#ff9b42",
        emissive: "#ea580c",
        emissiveIntensity: 1.25,
        roughness: 0.65,
      }),
      smoke: new MeshBasicMaterial({
        color: "#e2e8f0",
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
      awning: new MeshStandardMaterial({
        map: awningTex,
        roughness: 0.88,
        side: DoubleSide,
      }),
      terracotta: new MeshStandardMaterial({
        color: "#b85c3c",
        roughness: 0.78,
      }),
      oasisStone: new MeshStandardMaterial({
        color: "#c2ab86",
        roughness: 0.9,
      }),
      oasisWater: new MeshStandardMaterial({
        color: "#1ea6b0",
        emissive: "#0d5d66",
        emissiveIntensity: 0.28,
        roughness: 0.1,
        metalness: 0.18,
        transparent: true,
        opacity: 0.82,
      }),
      reed: new MeshStandardMaterial({
        color: "#5d7c3f",
        roughness: 0.9,
      }),
      palmTrunk: new MeshStandardMaterial({
        color: "#7b583a",
        roughness: 0.92,
      }),
      palmFrond: new MeshStandardMaterial({
        color: "#3f7d3a",
        roughness: 0.78,
        side: DoubleSide,
      }),
      palmDate: new MeshStandardMaterial({
        color: "#7c3f1d",
        roughness: 0.7,
      }),
      mossRoof: new MeshStandardMaterial({
        color: "#4a5d3b",
        roughness: 0.94,
      }),
      slateCap: new MeshStandardMaterial({
        color: "#575658",
        roughness: 0.86,
      }),
      quoinDark: new MeshStandardMaterial({
        color: "#52504d",
        roughness: 0.9,
      }),
      crateWood: new MeshStandardMaterial({
        color: "#8b6440",
        roughness: 0.86,
      }),
      herbGreen: new MeshStandardMaterial({
        color: "#4f7c43",
        roughness: 0.9,
      }),
      iron: new MeshStandardMaterial({
        color: "#2c2c30",
        metalness: 0.65,
        roughness: 0.48,
      }),
      hearthStone: new MeshStandardMaterial({
        color: "#6b6862",
        roughness: 0.93,
      }),
      charredLog: new MeshStandardMaterial({
        color: "#2b2019",
        roughness: 0.96,
      }),
      emberBed: new MeshStandardMaterial({
        color: "#c2410c",
        emissive: "#ea580c",
        emissiveIntensity: 1.5,
        roughness: 0.7,
      }),
      flameOuter: new MeshBasicMaterial({
        color: "#f97316",
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      }),
      flameMid: new MeshBasicMaterial({
        color: "#fbbf24",
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
      flameCore: new MeshBasicMaterial({
        color: "#fef3c7",
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      }),
      signPost: new MeshStandardMaterial({
        map: oakTex,
        color: "#8f6b47",
        roughness: 0.84,
      }),
    },
    textures: [awningTex],
  };
}

function disposeLocalAssets(assets: LocalAssets) {
  for (const geo of Object.values(assets.geos)) geo.dispose();
  for (const mat of Object.values(assets.mats)) mat.dispose();
  for (const tex of assets.textures) tex.dispose();
}

const PalmTree = memo(function PalmTree({
  position,
  yaw,
  lean,
  height,
  assets,
}: {
  position: [number, number, number];
  yaw: number;
  lean: number;
  height: number;
  assets: LocalAssets;
}) {
  const segs = 5;
  const segH = height / segs;
  const frondAngles = [0, 0.9, 1.8, 2.7, 3.6, 4.5, 5.4];
  const crownX = Math.sin(lean) * height * 0.55;
  const crownY = Math.cos(lean * 0.5) * height;
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      {Array.from({ length: segs }, (_, i) => {
        const t = i / (segs - 1);
        const s0 = 1 - t * 0.42;
        const x = Math.sin(lean) * height * 0.55 * (t * t);
        const y = segH * (i + 0.5) * Math.cos(lean * 0.45);
        return (
          <mesh
            key={i}
            geometry={assets.geos.taperCyl}
            material={assets.mats.palmTrunk}
            position={[x, y, 0]}
            rotation={[0, 0, -lean * (0.3 + t * 0.7)]}
            scale={[0.3 * s0, segH * 1.15, 0.3 * s0]}
            castShadow
            receiveShadow
          />
        );
      })}
      <group position={[crownX, crownY, 0]}>
        {frondAngles.map((a, idx) => (
          <mesh
            key={idx}
            geometry={assets.geos.palmFrond}
            material={assets.mats.palmFrond}
            rotation={[0.25 + (idx % 2) * 0.14, a, 0]}
            scale={[1, 1, 0.95 + (idx % 3) * 0.12]}
            castShadow
          />
        ))}
        {[0, 2.1, 4.2].map((a, idx) => (
          <mesh
            key={`d-${idx}`}
            geometry={assets.geos.sphere}
            material={assets.mats.palmDate}
            position={[Math.cos(a) * 0.28, -0.22, Math.sin(a) * 0.28]}
            scale={[0.14, 0.2, 0.14]}
          />
        ))}
      </group>
    </group>
  );
});

const DesertOasis = memo(function DesertOasis({
  house,
  reducedMotion,
  assets,
}: {
  house: BiomeHouseDef;
  reducedMotion: boolean;
  assets: LocalAssets;
}) {
  const waterRef = useRef<Mesh | null>(null);

  useFrame(({ clock }) => {
    if (reducedMotion || !waterRef.current) return;
    const t = clock.getElapsedTime();
    waterRef.current.position.y = 0.03 + Math.sin(t * 1.6) * 0.012;
  });

  const reedAngles = [0.3, 0.55, 1.65, 2.4, 2.65, 3.8, 4.5, 5.45, 5.7];
  const mergedReeds = useMemo(() => {
    const parts: BufferGeometry[] = [];
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const p = new Vector3();
    const s = new Vector3();
    const base = assets.geos.reedBlade;
    reedAngles.forEach((a, i) => {
      const r = 3.72 + (i % 2) * 0.26;
      const g1 = base.index ? base.toNonIndexed() : base.clone();
      m.compose(
        p.set(Math.cos(a) * r + Math.sin(a) * 0, 0.42, Math.sin(a) * r),
        q.setFromEuler(e.set(0.14, a, -0.08)),
        s.set(1, 0.9 + (i % 3) * 0.18, 1),
      );
      g1.applyMatrix4(m);
      parts.push(g1);
      const g2 = base.index ? base.toNonIndexed() : base.clone();
      const ox = Math.cos(a) * 0.12 + Math.sin(a) * 0.08;
      const oz = -Math.sin(a) * 0.12 + Math.cos(a) * 0.08;
      m.compose(
        p.set(Math.cos(a) * r + ox, 0.36, Math.sin(a) * r + oz),
        q.setFromEuler(e.set(-0.12, a + 0.6, 0.16)),
        s.set(0.85, 0.72 + (i % 2) * 0.2, 0.85),
      );
      g2.applyMatrix4(m);
      parts.push(g2);
    });
    const merged = mergeGeometries(parts)!;
    parts.forEach((g) => g.dispose());
    return quantizeGeometry(merged);
  }, [assets.geos.reedBlade]);
  useEffect(() => () => mergedReeds.dispose(), [mergedReeds]);

  return (
    <group position={[house.x, 0, house.z]}>
      {/* Organic scalloped sandstone rock rim matching 8.5x8.5 footprint */}
      <mesh
        geometry={assets.geos.oasisRim}
        material={assets.mats.oasisStone}
        position={[0, 0, 0]}
        castShadow
        receiveShadow
      />
      {/* Shimmering translucent turquoise desert oasis pool */}
      <mesh
        ref={waterRef}
        geometry={assets.geos.oasisWater}
        material={assets.mats.oasisWater}
        position={[0, 0.03, 0]}
        receiveShadow
      />
      {/* Batched desert reeds around damp rim (18 blades -> 1 draw call) */}
      <mesh geometry={mergedReeds} material={assets.mats.reed} />
      {/* 3 curved leaning desert date-palm trees around the pool edge */}
      <PalmTree position={[-3.3, 0, -2.5]} yaw={0.75} lean={0.34} height={6.2} assets={assets} />
      <PalmTree position={[3.6, 0, -1.7]} yaw={-1.95} lean={0.38} height={5.6} assets={assets} />
      <PalmTree position={[-0.8, 0, 3.85]} yaw={2.95} lean={0.32} height={6.7} assets={assets} />
    </group>
  );
});

const HearthFire = memo(function HearthFire({
  house,
  quality,
  reducedMotion,
  assets,
}: {
  house: BiomeHouseDef;
  quality: "low" | "medium" | "high";
  reducedMotion: boolean;
  assets: LocalAssets;
}) {
  const outerRef = useRef<Mesh | null>(null);
  const midRef = useRef<Mesh | null>(null);
  const coreRef = useRef<Mesh | null>(null);
  const seed = house.x * 0.17 + house.z * 0.11;

  const baseIntensity = quality === "low" ? 2.6 : 3.8;
  // Pooled dynamic light eliminates NUM_POINT_LIGHTS shader recompiles across the whole scene.
  usePooledPointLight({
    x: house.x,
    y: 1.65,
    z: house.z,
    color: "#ffab52",
    intensity: baseIntensity * 4.5,
    distance: 16,
    flicker: !reducedMotion,
  });

  const glowMat = useMemo(() => bakedGlowMaterial("#ff9a3c", 0.42), []);
  const stoneRingGeo = useMemo(() => {
    const parts: BufferGeometry[] = [];
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const p = new Vector3();
    const s = new Vector3();
    const stones = 12;
    for (let i = 0; i < stones; i++) {
      const a = (i / stones) * Math.PI * 2;
      const r = 1.08;
      const g = assets.geos.roundedBox.index ? assets.geos.roundedBox.toNonIndexed() : assets.geos.roundedBox.clone();
      m.compose(
        p.set(Math.cos(a) * r, 0.22, Math.sin(a) * r),
        q.setFromEuler(e.set(0, -a, (i % 3 - 1) * 0.08)),
        s.set(0.48, 0.44 + (i % 2) * 0.08, 0.56),
      );
      g.applyMatrix4(m);
      parts.push(g);
    }
    const merged = mergeGeometries(parts)!;
    parts.forEach((g) => g.dispose());
    return quantizeGeometry(merged);
  }, [assets.geos.roundedBox]);
  const logsGeo = useMemo(() => {
    const parts: BufferGeometry[] = [];
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const p = new Vector3();
    const s = new Vector3();
    for (const ang of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
      const g = assets.geos.cyl.index ? assets.geos.cyl.toNonIndexed() : assets.geos.cyl.clone();
      m.compose(
        p.set(0, 0.34, 0),
        q.setFromEuler(e.set(0.26, ang, Math.PI / 2 - 0.18)),
        s.set(0.18, 1.38, 0.18),
      );
      g.applyMatrix4(m);
      parts.push(g);
    }
    const merged = mergeGeometries(parts)!;
    parts.forEach((g) => g.dispose());
    return quantizeGeometry(merged);
  }, [assets.geos.cyl]);
  useEffect(() => () => { stoneRingGeo.dispose(); logsGeo.dispose(); }, [stoneRingGeo, logsGeo]);

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.getElapsedTime() + seed;
    const f1 = 1 + Math.sin(t * 7.2) * 0.09 + Math.cos(t * 11.4) * 0.05;
    const f2 = 1 + Math.sin(t * 8.6 + 1.2) * 0.11;
    const sway = Math.sin(t * 5.5) * 0.05;

    if (outerRef.current) {
      outerRef.current.scale.set(0.96 + (f1 - 1) * 0.4, f1, 0.96 + (f1 - 1) * 0.4);
      outerRef.current.rotation.z = sway;
    }
    if (midRef.current) {
      midRef.current.scale.set(0.95 + (f2 - 1) * 0.45, f2, 0.95 + (f2 - 1) * 0.45);
      midRef.current.rotation.z = -sway * 0.8;
    }
    if (coreRef.current) {
      coreRef.current.scale.set(1, 0.95 + Math.sin(t * 13.0) * 0.08, 1);
    }
  });

  return (
    <group position={[house.x, 0, house.z]}>
      {/* Pre-baked warm radial ground glow disc */}
      <mesh
        geometry={assets.geos.padCircle}
        material={glowMat}
        position={[0, 0.032, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[6.5, 6.5, 1]}
      />
      {/* Batched ring of 12 rough fieldstones (1 draw call) */}
      <mesh
        geometry={stoneRingGeo}
        material={assets.mats.hearthStone}
        castShadow
        receiveShadow
      />
      {/* Glowing ember bed */}
      <mesh
        geometry={assets.geos.cyl}
        material={assets.mats.emberBed}
        position={[0, 0.14, 0]}
        scale={[1.82, 0.22, 1.82]}
      />
      {/* Batched crossed charred timber logs (1 draw call) */}
      <mesh
        geometry={logsGeo}
        material={assets.mats.charredLog}
        castShadow
      />
      {/* Layered animated flame cones */}
      <mesh
        ref={outerRef}
        geometry={assets.geos.flameOuter}
        material={assets.mats.flameOuter}
        position={[0, 0.92, 0]}
      />
      <mesh
        ref={midRef}
        geometry={assets.geos.flameMid}
        material={assets.mats.flameMid}
        position={[0, 0.82, 0]}
      />
      <mesh
        ref={coreRef}
        geometry={assets.geos.flameCore}
        material={assets.mats.flameCore}
        position={[0, 0.68, 0]}
      />
    </group>
  );
});

const WelcomeSignpost = memo(function WelcomeSignpost({
  settlement,
  assets,
}: {
  settlement: BiomeSettlement;
  assets: LocalAssets;
}) {
  const placement = SETTLEMENT_SIGNS[settlement.id];
  if (!placement) return null;

  return (
    <group
      position={[settlement.x + placement.dx, 0, settlement.z + placement.dz]}
      rotation={[0, placement.yaw, 0]}
      userData={{ cameraObstacle: true }}
    >
      {[-1.97, 1.97].map((px) => (
        <group key={px} position={[px, 0, 0]}>
          <mesh
            geometry={assets.geos.signPost}
            material={assets.mats.signPost}
            position={[0, 1.275, 0]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={assets.geos.roundedBox}
            material={assets.mats.hearthStone}
            position={[0, 0.12, 0]}
            scale={[0.38, 0.24, 0.38]}
            receiveShadow
          />
        </group>
      ))}
      <group position={[0, 2.02, 0]}>
        <SignPanel name={settlement.name} dimensions={SIGN_DIMENSIONS} doubleSided />
      </group>
    </group>
  );
});

const SettlementGroup = memo(function SettlementGroup({
  settlement,
  quality,
  reducedMotion,
  assets,
}: {
  settlement: BiomeSettlement;
  quality: "low" | "medium" | "high";
  reducedMotion: boolean;
  assets: LocalAssets;
}) {
  const groupRef = useRef<Group | null>(null);
  const { camera } = useThree();
  const houses = HOUSES_BY_SETTLEMENT.get(settlement.id) ?? [];
  const padMat = assets.mats[SETTLEMENT_GROUND_MAT_KEY[settlement.climate]];

  const flagstoneGeo = useMemo(() => {
    if (settlement.climate !== "highlands") return null;
    const spots = [
      [-3.8, -1.2, 2.2, 1.4],
      [4.1, 0.6, 1.9, 1.5],
      [-1.4, 4.6, 2.4, 1.3],
      [2.3, -4.4, 2.1, 1.5],
      [-5.2, 3.2, 1.7, 1.3],
      [5.6, -2.6, 1.8, 1.4],
    ];
    const m = new Matrix4(), q = new Quaternion(), e = new Euler(), p = new Vector3(), s = new Vector3();
    const parts = spots.map(([sx, sz, sw, sd], idx) => {
      const g = assets.geos.box.index ? assets.geos.box.toNonIndexed() : assets.geos.box.clone();
      m.compose(p.set(sx!, 0, sz!), q.setFromEuler(e.set(0, idx * 0.55, 0)), s.set(sw!, 0.02, sd!));
      g.applyMatrix4(m);
      return g;
    });
    const merged = mergeGeometries(parts)!;
    parts.forEach((g) => g.dispose());
    return quantizeGeometry(merged);
  }, [settlement.climate, assets.geos.box]);
  useEffect(() => () => flagstoneGeo?.dispose(), [flagstoneGeo]);

  useFrame(() => {
    const g = groupRef.current;
    if (!g) return;
    const dx = camera.position.x - settlement.x;
    const dz = camera.position.z - settlement.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= CULL_DISTANCE_SQ) {
      g.visible = false;
      return;
    }
    syncFrustum(camera);
    g.visible = d2 < 34 * 34 || isSphereVisible(settlement.x, 6, settlement.z, 34);
  });

  return (
    <group ref={groupRef} name={`biome-settlement-${settlement.id}`}>
      {/* Courtyard ground pad at y=0.015 with polygonOffset to avoid Z-fighting */}
      <mesh
        geometry={assets.geos.padCircle}
        material={padMat}
        position={[settlement.x, 0.015, settlement.z]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[22, 22, 1]}
        receiveShadow
      />
      {settlement.climate === "desert" && (
        <mesh
          geometry={assets.geos.padRing}
          material={assets.mats.oasisStone}
          position={[settlement.x, 0.02, settlement.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[10.5, 10.5, 1]}
          receiveShadow
        />
      )}
      {flagstoneGeo && (
        <mesh
          geometry={flagstoneGeo}
          material={assets.mats.hearthStone}
          position={[settlement.x, 0.022, settlement.z]}
          receiveShadow
        />
      )}
      {/* Central settlement features; all 16 houses are rendered by World.tsx as enterable Buildings */}
      {houses.map((house) => {
        switch (house.kind) {
          case "desert_oasis":
            return (
              <DesertOasis
                key={house.id}
                house={house}
                reducedMotion={reducedMotion}
                assets={assets}
              />
            );
          case "hearth_fire":
            return (
              <HearthFire
                key={house.id}
                house={house}
                quality={quality}
                reducedMotion={reducedMotion}
                assets={assets}
              />
            );
          default:
            return null;
        }
      })}
      {/* Road-facing welcome signpost */}
      <WelcomeSignpost settlement={settlement} assets={assets} />
    </group>
  );
});

export default function BiomeSettlements({
  quality,
  reducedMotion,
}: {
  quality: "low" | "medium" | "high";
  reducedMotion: boolean;
}) {
  const assets = useMemo(() => buildLocalAssets(), []);

  useEffect(() => {
    return () => disposeLocalAssets(assets);
  }, [assets]);

  return (
    <group name="biome-settlements">
      {BIOME_SETTLEMENTS.map((settlement) => (
        <SettlementGroup
          key={settlement.id}
          settlement={settlement}
          quality={quality}
          reducedMotion={reducedMotion}
          assets={assets}
        />
      ))}
    </group>
  );
}
