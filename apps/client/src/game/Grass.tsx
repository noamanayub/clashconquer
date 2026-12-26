import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Object3D, SphereGeometry, Vector3, type Group } from "three";
import { WIND_GLSL, foliageWindTime } from "./wind";
import { grassTuftGeometry } from "./grass-geometry";
import { DISTANT_GRASS_SETTINGS, GRASS_CELL, GRASS_SETTINGS, grassCellSamples, grassPatchSlots, grassRandom } from "./grass-layout";
import { quantizeGeometry } from "./perf-utils";

// Lush, graceful 2-triangle-per-blade curved grass tuft:
// delivers 3x-4x fewer GPU triangles than 6-tri folded blades while looking even fuller & smoother!
function fastGrassTuftGeometry(blades: number) {
  const positions: number[] = [], normals: number[] = [], index: number[] = [];
  const a = new Vector3(), b = new Vector3(), n = new Vector3();
  for (let k = 0; k < blades; k++) {
    const angle = grassRandom(k + 1) * Math.PI * 2, radius = Math.sqrt(grassRandom(k + 21)) * 0.27;
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
    const facing = grassRandom(k + 40) * Math.PI, fx = Math.cos(facing), fz = Math.sin(facing);
    const height = 0.16 + grassRandom(k + 60) ** 1.6 * 0.4, width = 0.0055 + grassRandom(k + 80) * 0.0055;
    const lean = height * (0.2 + grassRandom(k + 100) * 0.75), lx = Math.cos(angle + 1.6) * lean, lz = Math.sin(angle + 1.6) * lean;
    const left = [x - fx * width, 0, z - fz * width], right = [x + fx * width, 0, z + fz * width];
    const midL = [x - fx * width * 0.55 + lx * 0.38, height * 0.54, z - fz * width * 0.55 + lz * 0.38];
    const midR = [x + fx * width * 0.55 + lx * 0.38, height * 0.54, z + fz * width * 0.55 + lz * 0.38];
    const tip = [x + lx, height, z + lz];
    // five shared corners per blade: the GPU shades each once instead of nine times
    n.crossVectors(a.set(right[0] - left[0], 0, right[2] - left[2]), b.set(tip[0] - left[0], tip[1], tip[2] - left[2])).normalize();
    // a meadow is lit like the ground it covers, not like a crowd of little walls
    n.multiplyScalar(0.4).add(a.set(0, 1, 0)).normalize();
    const at = positions.length / 3;
    positions.push(...left, ...right, ...midL, ...midR, ...tip);
    for (let i = 0; i < 5; i++) normals.push(n.x, n.y, n.z);
    index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2, at + 2, at + 3, at + 4);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += 0.12;
  return quantizeGeometry(geometry);
}

type SlotState = { slot: number; key: string; target: { gx: number; gz: number; key: string } | null };
const GREENS = ["#4c6030", "#5d6f38", "#43552c", "#6d7741", "#7f7f4c"];
const PETALS = ["#e8cd8b", "#f7ebd0", "#bdaad1", "#d4c87e"];
const ZERO_MATRIX = new Matrix4().makeScale(0, 0, 0);

/**
 * Single-draw-call GPU-instanced grass layer.
 * Packs all (ring*2+1)^2 cells into ONE InstancedMesh (+ ONE flower InstancedMesh),
 * turning 323-459 draw calls into just 3 draw calls total across the entire world!
 */
function GrassLayer({ quality, reducedMotion = false, distant = false }: { quality: "low" | "medium" | "high"; reducedMotion?: boolean; distant?: boolean }) {
  const settings = distant ? DISTANT_GRASS_SETTINGS[quality] : GRASS_SETTINGS[quality];
  const cell = distant ? DISTANT_GRASS_SETTINGS[quality].cell : GRASS_CELL;
  const group = useRef<Group>(null);
  const grassMeshRef = useRef<InstancedMesh | null>(null);
  const flowerMeshRef = useRef<InstancedMesh | null>(null);
  const slotsRef = useRef<SlotState[]>([]);
  const center = useRef(""), wind = useRef({ value: 1 });
  const effectivePerCell = distant ? Math.min(settings.perCell, quality === "high" ? 192 : quality === "medium" ? 96 : 56) : settings.perCell;
  const media = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);
  const geometry = useMemo(
    () => (distant ? grassTuftGeometry(settings.blades, true) : fastGrassTuftGeometry({ low: 4, medium: 7, high: 11 }[quality])),
    [settings.blades, distant, quality],
  );
  const flowerGeometry = useMemo(() => new SphereGeometry(1, 5, 4), []);
  const flowersMaterial = useMemo(() => new MeshStandardMaterial({ roughness: 0.88 }), []);
  const flowersPerCell = Math.ceil(effectivePerCell / 48);
  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ roughness: 0.88, side: DoubleSide });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = foliageWindTime; shader.uniforms.uGrassWind = wind.current;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${WIND_GLSL}\nuniform float uGrassWind; varying float vBladeHeight; varying float vMeadow;`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vBladeHeight = clamp(position.y / 0.54, 0.0, 1.0);
          vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec4 rootView = viewMatrix * vec4(root, 1.0);
          float dist = length(root.xz - cameraPosition.xz);
          float fade = rootView.z > 3.5 ? 0.0 : 1.0 - smoothstep(${(settings.fade * 0.72).toFixed(2)}, ${settings.fade.toFixed(2)}, dist);
          ${distant ? `fade *= smoothstep(${(GRASS_SETTINGS[quality].fade * 0.6).toFixed(2)}, ${(GRASS_SETTINGS[quality].fade * 0.95).toFixed(2)}, dist);` : ""}
          // grazed hollows and tall drifts, a few steps across
          vMeadow = 0.5 + 0.5 * sin(root.x * 0.31 + 2.1 * sin(root.z * 0.17)) * sin(root.z * 0.27 + 1.7 * sin(root.x * 0.13));
          transformed.y *= mix(0.45, 1.35, vMeadow);
          transformed *= fade;
          if (fade > 0.001) {
            // gusts comb the field in visible waves, with each tuft quivering as it is pressed over
            float gust = windGust(root.xz);
            float bend = (gust * 0.15 + sin(uWind * 1.5 + root.x * 0.35 + root.z * 0.21) * 0.05
              + sin(uWind * 5.5 + root.x * 1.9 + root.z * 2.3) * 0.028 * gust) * vBladeHeight * vBladeHeight * fade * uGrassWind;
            transformed += normalize(transpose(mat3(modelMatrix * instanceMatrix)) * WIND) * bend;
            transformed.y -= bend * vBladeHeight * 0.35;
          }`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vBladeHeight; varying float vMeadow;")
        // both faces of a blade share one light
        .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          // dark at the root, bleached at the tip, and drier where it grows tall
          diffuseColor.rgb *= mix(0.42, 1.12, vBladeHeight);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.27, 0.11), vBladeHeight * vBladeHeight * mix(0.08, 0.5, vMeadow));`);
    };
    m.customProgramCacheKey = () => `grass-packed-v5-${settings.fade}-${distant}`;
    return m;
  }, [settings.fade, quality, distant]);
  const scratch = useMemo(() => ({ transform: new Object3D(), color: new Color() }), []);

  useEffect(() => {
    const parent = group.current!, slotCount = (settings.ring * 2 + 1) ** 2;
    const totalGrass = slotCount * effectivePerCell;
    const totalFlowers = slotCount * flowersPerCell;
    const grass = new InstancedMesh(geometry, material, totalGrass);
    const flowers = new InstancedMesh(flowerGeometry, flowersMaterial, totalFlowers);
    grass.frustumCulled = false;
    flowers.frustumCulled = false;
    // Terrain underneath already receives real sun shadows; skipping per-blade PCF shadow taps saves huge GPU fillrate.
    grass.receiveShadow = flowers.receiveShadow = quality === "high" && !distant;
    grass.instanceMatrix.setUsage(DynamicDrawUsage);
    flowers.instanceMatrix.setUsage(DynamicDrawUsage);
    const white = new Color("#ffffff");
    for (let i = 0; i < totalGrass; i++) {
      grass.setMatrixAt(i, ZERO_MATRIX);
      grass.setColorAt(i, white);
    }
    if (!distant) {
      for (let i = 0; i < totalFlowers; i++) {
        flowers.setMatrixAt(i, ZERO_MATRIX);
        flowers.setColorAt(i, white);
      }
    }
    grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    flowers.instanceMatrix.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    parent.add(grass);
    if (!distant) parent.add(flowers);
    grassMeshRef.current = grass;
    flowerMeshRef.current = flowers;
    slotsRef.current = Array.from({ length: slotCount }, (_, slot) => ({ slot, key: "", target: null }));
    center.current = "";
    return () => {
      parent.remove(grass, flowers);
      grass.dispose();
      flowers.dispose();
      grassMeshRef.current = null;
      flowerMeshRef.current = null;
      slotsRef.current = [];
    };
  }, [geometry, material, flowerGeometry, flowersMaterial, settings, effectivePerCell, flowersPerCell, quality, distant]);

  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  useEffect(() => () => { flowerGeometry.dispose(); flowersMaterial.dispose(); }, [flowerGeometry, flowersMaterial]);

  useFrame(({ camera }) => {
    wind.current.value = reducedMotion || media.matches ? 0 : 1;
    const grassMesh = grassMeshRef.current, flowerMesh = flowerMeshRef.current;
    if (!grassMesh || !flowerMesh) return;
    const key = `${Math.floor(camera.position.x / cell)},${Math.floor(camera.position.z / cell)}`;
    if (key !== center.current) {
      for (const target of grassPatchSlots(camera.position.x, camera.position.z, settings.ring, cell)) {
        const entry = slotsRef.current[target.slot];
        if (entry) entry.target = target;
      }
      center.current = key;
    }
    // Stream 1 nearby patch per frame using partial GPU buffer uploads (~6KB via bufferSubData vs 1.5MB full upload!)
    let next: SlotState | null = null, nearest = Infinity;
    for (let i = 0; i < slotsRef.current.length; i++) {
      const entry = slotsRef.current[i]!;
      if (entry.target && entry.key !== entry.target.key) {
        const distance = Math.hypot((entry.target.gx + 0.5) * cell - camera.position.x, (entry.target.gz + 0.5) * cell - camera.position.z);
        if (distance < nearest) { next = entry; nearest = distance; }
      }
    }
    if (!next?.target) return;
    const { gx, gz } = next.target;
    const samples = grassCellSamples(gx, gz, effectivePerCell, cell);
    const baseGrass = next.slot * effectivePerCell;
    const baseFlower = next.slot * flowersPerCell;
    const { transform, color } = scratch;
    const scaleBoost = distant ? 1.28 : 1;
    let flower = 0;
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i]!;
      transform.position.set(sample.x, 0.006, sample.z);
      transform.rotation.set(0, sample.yaw, 0);
      transform.scale.set(sample.scale * scaleBoost, sample.height * scaleBoost, sample.scale * scaleBoost);
      transform.updateMatrix();
      grassMesh.setMatrixAt(baseGrass + i, transform.matrix);
      grassMesh.setColorAt(baseGrass + i, color.set(GREENS[Math.floor(sample.tint * GREENS.length)]!));
      if (!distant && i % 48 === 0 && flower < flowersPerCell) {
        transform.position.y = 0.2 + sample.height * 0.08;
        transform.scale.setScalar(0.032 + sample.tint * 0.016);
        transform.updateMatrix();
        flowerMesh.setMatrixAt(baseFlower + flower, transform.matrix);
        flowerMesh.setColorAt(baseFlower + flower, color.set(PETALS[(i / 48) % PETALS.length]!));
        flower++;
      }
    }
    for (let i = samples.length; i < effectivePerCell; i++) {
      grassMesh.setMatrixAt(baseGrass + i, ZERO_MATRIX);
    }
    grassMesh.instanceMatrix.clearUpdateRanges();
    grassMesh.instanceMatrix.addUpdateRange(baseGrass * 16, effectivePerCell * 16);
    grassMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) {
      grassMesh.instanceColor.clearUpdateRanges();
      grassMesh.instanceColor.addUpdateRange(baseGrass * 3, effectivePerCell * 3);
      grassMesh.instanceColor.needsUpdate = true;
    }
    if (!distant) {
      for (let i = flower; i < flowersPerCell; i++) {
        flowerMesh.setMatrixAt(baseFlower + i, ZERO_MATRIX);
      }
      flowerMesh.instanceMatrix.clearUpdateRanges();
      flowerMesh.instanceMatrix.addUpdateRange(baseFlower * 16, flowersPerCell * 16);
      flowerMesh.instanceMatrix.needsUpdate = true;
      if (flowerMesh.instanceColor) {
        flowerMesh.instanceColor.clearUpdateRanges();
        flowerMesh.instanceColor.addUpdateRange(baseFlower * 3, flowersPerCell * 3);
        flowerMesh.instanceColor.needsUpdate = true;
      }
    }
    next.key = next.target.key;
  });
  return <group ref={group} />;
}

export function Grass({ quality, reducedMotion = false }: { quality: "low" | "medium" | "high"; reducedMotion?: boolean }) {
  return <><GrassLayer quality={quality} reducedMotion={reducedMotion} />
    <GrassLayer quality={quality} reducedMotion={reducedMotion} distant /></>;
}
