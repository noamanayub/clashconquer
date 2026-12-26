import { AdditiveBlending, CylinderGeometry, DoubleSide, Mesh, MeshStandardMaterial, OctahedronGeometry, RingGeometry, ShaderMaterial, type Material } from "three";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { DUNGEON_GATE_MONSTER_VALLEY, MONSTER_VALLEY_STRUCTURES, type MonsterStructure, type MonsterStructureKind } from "@clash/shared";
import { barkMaterial, boulderMaterial, rubbleMaterial } from "../materials";
import { foliageWindTime, noiseTexture } from "../wind";
import { BUILDERS, gateModel, plazaModel, type Model, type Skin } from "./buildings";
import { Field, spot, type Part } from "./field";
import { basaltMaterial, elfRoofMaterial, elvenWood, flameMaterial, glowMaterial, goldMaterial, hideMaterial, ironMaterial, stainedWood, thatchMaterial } from "./valley-materials";

// Soft additive sky beam above the Return Dungeon Gate at (0, 0).
function createGateBeamMaterial(noiseTex: ReturnType<typeof noiseTexture>) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uNoise: { value: noiseTex },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal;
        vV = -p.xyz;
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uNoise;
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        float core = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
        float dust = 0.55 + 0.85 * texture2D(uNoise, vec2(vUv.x * 2.0, vUv.y * 5.0 - uTime * 0.08)).r;
        vec3 col = mix(vec3(0.22, 0.86, 0.94), vec3(0.62, 0.45, 0.96), smoothstep(0.0, 0.85, vUv.y));
        float alpha = core * dust * 0.36 * pow(1.0 - vUv.y, 1.35);
        gl_FragColor = vec4(col * alpha, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

type Folk = "elf" | "goblin" | "orc" | "dragon";
/** each folk has its own timber and stone; the rest they share */
function skin(name: Skin, folk: Folk): Material {
  switch (name) {
    case "wood": return folk === "elf" ? elvenWood() : stainedWood(folk === "goblin" ? "#8d7c66" : "#94826c");
    case "dark": return barkMaterial();
    case "stone": return folk === "elf" ? rubbleMaterial() : folk === "goblin" ? boulderMaterial() : basaltMaterial();
    case "metal": return ironMaterial();
    case "gold": return goldMaterial();
    case "glow": return glowMaterial();
    case "straw": return thatchMaterial();
    case "roof": return elfRoofMaterial();
    case "flame": return flameMaterial();
    default: return hideMaterial();
  }
}
const parts = (model: Model, folk: Folk): Part[] => Object.entries(model).map(([name, geometry]) => ({ geometry, material: skin(name as Skin, folk), shadow: name !== "flame" && name !== "glow" && name !== "gold" }));
const folkOf = (kind: MonsterStructureKind): Folk => kind.startsWith("elven") ? "elf" : kind.startsWith("goblin") ? "goblin" : kind.startsWith("orc") ? "orc" : "dragon";

const models = new Map<string, [Model, Model]>();
/** built the first time the valley opens and kept: near and far */
function modelsOf(kind: MonsterStructureKind, variant: number) {
  const key = `${kind}${variant}`;
  let m = models.get(key);
  if (!m) { const build = BUILDERS[kind].build[variant]!; models.set(key, (m = [build(true), build(false)])); }
  return m;
}
/** one field for each kind of structure: what stands there matches MONSTER_VALLEY_BOXES */
const settle = () => (Object.keys(BUILDERS) as MonsterStructureKind[]).flatMap((kind) => {
  const { radius, tall, build, range } = BUILDERS[kind], all = MONSTER_VALLEY_STRUCTURES.filter((s) => s.kind === kind);
  return build.map((_, variant) => {
    const [near, far] = modelsOf(kind, variant), folk = folkOf(kind);
    const stand = (s: MonsterStructure) => { const wide = (s.radius * s.scale) / radius; return spot(s.x, s.z, s.rotation, [wide, tall ? (s.height * s.scale) / tall : wide, wide]); };
    return new Field(all.filter((_s, i) => i % build.length === variant).map(stand), parts(near, folk), parts(far, folk), range);
  });
});
const FIRES: Partial<Record<MonsterStructureKind, { y: number; color: string; intensity: number; distance: number }>> = {
  goblin_campfire: { y: 1.5, color: "#fb923c", intensity: 9, distance: 14 },
  orc_firepit: { y: 3.2, color: "#f97316", intensity: 24, distance: 28 },
  dragon_hoard: { y: 2.8, color: "#fbbf24", intensity: 14, distance: 18 },
};

export function ValleyStructures({ reducedMotion }: { reducedMotion: boolean }) {
  const fields = useMemo(settle, []);
  useEffect(() => () => { for (const f of fields) f.dispose(); }, [fields]);
  useFrame(({ camera }, dt) => {
    // the clock of leaves, flames and glowing cracks; the village runs it in World.tsx
    if (!reducedMotion) foliageWindTime.value += Math.min(dt, 0.05);
    for (const f of fields) f.update(camera.position);
  });
  return (
    <group>
      {fields.map((f, i) => <primitive key={i} object={f.group} />)}
      {MONSTER_VALLEY_STRUCTURES.map((s) => {
        const fire = FIRES[s.kind];
        return fire && <pointLight key={s.id} position={[s.x, fire.y, s.z]} color={fire.color} intensity={fire.intensity} distance={fire.distance} decay={2} />;
      })}
    </group>
  );
}

let gate: Model | undefined, plaza: Model | undefined;
/** a model that stands once, one mesh per material */
function Standing({ model, folk }: { model: Model; folk: Folk }) {
  return <>{parts(model, folk).map((p, i) => <mesh key={i} geometry={p.geometry} material={p.material} castShadow={p.shadow} receiveShadow />)}</>;
}

export function ReturnDungeonGate({ reducedMotion }: { reducedMotion: boolean }) {
  const crystalRef = useRef<Mesh>(null);
  const ringInnerRef = useRef<Mesh>(null);
  const ringOuterRef = useRef<Mesh>(null);

  const mats = useMemo(() => ({
    rune: new MeshStandardMaterial({ color: "#5eead4", emissive: "#22d3ee", emissiveIntensity: 1.4, roughness: 0.2 }),
    runeViolet: new MeshStandardMaterial({ color: "#c4b5fd", emissive: "#8b5cf6", emissiveIntensity: 1.2, roughness: 0.2 }),
    crystal: new MeshStandardMaterial({ color: "#5fd3cb", emissive: "#1583a8", emissiveIntensity: 0.35, roughness: 0.12, metalness: 0.15, flatShading: true }),
    beam: createGateBeamMaterial(noiseTexture()),
  }), []);
  const geos = useMemo(() => ({
    crystal: new OctahedronGeometry(1.15, 0),
    ringInner: new RingGeometry(2.72, 2.86, 64),
    ringOuter: new RingGeometry(4.3, 4.42, 64),
    beam: new CylinderGeometry(0.65, 1.9, 120, 16, 1, true),
  }), []);
  useEffect(() => () => {
    Object.values(mats).forEach((m) => m.dispose());
    Object.values(geos).forEach((g) => g.dispose());
  }, [mats, geos]);

  useFrame(({ clock }, dt) => {
    if (reducedMotion) return;
    mats.beam.uniforms.uTime.value += Math.min(dt, 0.05);
    if (crystalRef.current) {
      crystalRef.current.rotation.y += dt * 0.65;
      crystalRef.current.position.y = 4.6 + Math.sin(clock.elapsedTime * 1.8) * 0.35;
    }
    if (ringInnerRef.current) ringInnerRef.current.rotation.z += dt * 0.45;
    if (ringOuterRef.current) ringOuterRef.current.rotation.z -= dt * 0.22;
  });

  return (
    <group position={[DUNGEON_GATE_MONSTER_VALLEY.x, 0, DUNGEON_GATE_MONSTER_VALLEY.z]}>
      <Standing model={(gate ??= gateModel())} folk="elf" />
      <mesh ref={ringInnerRef} geometry={geos.ringInner} material={mats.rune} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.43, 0]} />
      <mesh ref={ringOuterRef} geometry={geos.ringOuter} material={mats.runeViolet} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.43, 0]} />
      <mesh ref={crystalRef} geometry={geos.crystal} material={mats.crystal} position={[0, 4.6, 0]} scale={[0.9, 1.65, 0.9]} />
      {/* Towering shimmering beacon visible from every biome */}
      <mesh geometry={geos.beam} material={mats.beam} position={[0, 60, 0]} frustumCulled={false} />
      <pointLight position={[0, 4.2, 0]} color="#67e8f9" intensity={18} distance={26} decay={2} />
    </group>
  );
}

// Low walkable Elven Moonstone Mosaic Plaza centered at (-210, -190).
export function ElvenMoonstonePlaza({ reducedMotion }: { reducedMotion: boolean }) {
  const ringRef = useRef<Mesh>(null);
  const ring = useMemo(() => new RingGeometry(5.94, 6.06, 64), []);
  const glow = useMemo(() => new MeshStandardMaterial({ color: "#6ee7b7", emissive: "#2dd4bf", emissiveIntensity: 0.75, roughness: 0.2 }), []);
  useEffect(() => () => { ring.dispose(); glow.dispose(); }, [ring, glow]);
  useFrame((_, dt) => { if (!reducedMotion && ringRef.current) ringRef.current.rotation.z += dt * 0.16; });
  return (
    <group position={[-210, 0, -190]}>
      <Standing model={(plaza ??= plazaModel())} folk="elf" />
      <mesh ref={ringRef} geometry={ring} material={glow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.09, 0]} />
    </group>
  );
}
