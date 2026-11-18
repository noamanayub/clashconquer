import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, DoubleSide, DynamicDrawUsage, InstancedMesh, MeshStandardMaterial, Object3D, SphereGeometry, type Group } from "three";
import { grassTuftGeometry } from "./grass-geometry";
import { DISTANT_GRASS_SETTINGS, GRASS_CELL, GRASS_SETTINGS, grassCellSamples, grassPatchSlots } from "./grass-layout";

type Patch = { grass: InstancedMesh; flowers: InstancedMesh; key: string; target: { gx: number; gz: number; key: string } | null };
const GREENS = ["#647a39", "#748b42", "#566f32", "#87964f", "#959757"];
const PETALS = ["#d9c18a", "#eadfbc", "#aa9db8", "#b5ad74"];
function GrassLayer({ quality, reducedMotion = false, distant = false }: { quality: "low" | "medium" | "high"; reducedMotion?: boolean; distant?: boolean }) {
  const settings = distant ? DISTANT_GRASS_SETTINGS[quality] : GRASS_SETTINGS[quality];
  const cell = distant ? DISTANT_GRASS_SETTINGS[quality].cell : GRASS_CELL;
  const group = useRef<Group>(null), patches = useRef<Patch[]>([]);
  const center = useRef(""), time = useRef({ value: 0 }), wind = useRef({ value: 1 });
  const media = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);
  const geometry = useMemo(() => grassTuftGeometry(settings.blades, distant), [settings.blades, distant]);
  const flowerGeometry = useMemo(() => new SphereGeometry(1, 6, 4), []);
  const flowersMaterial = useMemo(() => new MeshStandardMaterial({ roughness: 1 }), []);
  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ roughness: 0.95, side: DoubleSide });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uGrassTime = time.current; shader.uniforms.uGrassWind = wind.current;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float uGrassTime; uniform float uGrassWind; varying float vBladeHeight;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vBladeHeight = clamp(position.y / 0.54, 0.0, 1.0);
          vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float fade = 1.0 - smoothstep(${(settings.fade * 0.72).toFixed(2)}, ${settings.fade.toFixed(2)}, length(root.xz - cameraPosition.xz));
          ${distant ? `fade *= smoothstep(${(GRASS_SETTINGS[quality].fade * 0.6).toFixed(2)}, ${(GRASS_SETTINGS[quality].fade * 0.95).toFixed(2)}, length(root.xz - cameraPosition.xz));` : ""}
          transformed *= fade;
          float sway = sin(uGrassTime * 1.3 + root.x * 0.37 + root.z * 0.21) + 0.35 * sin(uGrassTime * 2.1 + root.z * 0.63);
          transformed.x += sway * vBladeHeight * vBladeHeight * 0.055 * fade * uGrassWind;
          transformed.z += sway * vBladeHeight * vBladeHeight * 0.035 * fade * uGrassWind;`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vBladeHeight;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          diffuseColor.rgb *= mix(0.56, 1.08, vBladeHeight);
          diffuseColor.rgb += vec3(0.025, 0.035, 0.008) * vBladeHeight;`);
    };
    m.customProgramCacheKey = () => `grass-${settings.fade}-${distant}`;
    return m;
  }, [settings.fade, quality, distant]);
  const scratch = useMemo(() => ({ transform: new Object3D(), color: new Color() }), []);
  useEffect(() => {
    const parent = group.current!, count = (settings.ring * 2 + 1) ** 2;
    const pool = Array.from({ length: count }, (): Patch => {
      const grass = new InstancedMesh(geometry, material, settings.perCell);
      const flowers = new InstancedMesh(flowerGeometry, flowersMaterial, Math.ceil(settings.perCell / 48));
      grass.count = flowers.count = 0;
      grass.receiveShadow = flowers.receiveShadow = quality !== "low" && !distant;
      grass.instanceMatrix.setUsage(DynamicDrawUsage); flowers.instanceMatrix.setUsage(DynamicDrawUsage);
      parent.add(grass); if (!distant) parent.add(flowers);
      return { grass, flowers, key: "", target: null };
    });
    patches.current = pool; center.current = "";
    return () => { for (const patch of pool) { parent.remove(patch.grass, patch.flowers); patch.grass.dispose(); patch.flowers.dispose(); } patches.current = []; };
  }, [geometry, material, flowerGeometry, flowersMaterial, settings, quality, distant]);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  useEffect(() => () => { flowerGeometry.dispose(); flowersMaterial.dispose(); }, [flowerGeometry, flowersMaterial]);
  useFrame(({ camera }, delta) => {
    time.current.value += Math.min(delta, 0.05); wind.current.value = reducedMotion || media.matches ? 0 : 1;
    const key = `${Math.floor(camera.position.x / cell)},${Math.floor(camera.position.z / cell)}`;
    if (key !== center.current) {
      for (const target of grassPatchSlots(camera.position.x, camera.position.z, settings.ring, cell)) {
        const patch = patches.current[target.slot]; if (patch) patch.target = target;
      }
      center.current = key;
    }
    let next: Patch | null = null, nearest = Infinity;
    for (const patch of patches.current) if (patch.target && patch.key !== patch.target.key) {
      const distance = Math.hypot((patch.target.gx + 0.5) * cell - camera.position.x, (patch.target.gz + 0.5) * cell - camera.position.z);
      if (distance < nearest) { next = patch; nearest = distance; }
    }
    // Recycle one small patch per frame; no full-map allocation or rebuild while walking.
    if (!next?.target) return;
    const { gx, gz } = next.target, samples = grassCellSamples(gx, gz, settings.perCell, cell);
    next.grass.position.set(gx * cell, 0.006, gz * cell);
    next.flowers.position.copy(next.grass.position);
    let flower = 0;
    samples.forEach((sample, i) => {
      const { transform, color } = scratch;
      transform.position.set(sample.x - gx * cell, 0, sample.z - gz * cell);
      transform.rotation.set(0, sample.yaw, 0); transform.scale.set(sample.scale, sample.height, sample.scale); transform.updateMatrix();
      next!.grass.setMatrixAt(i, transform.matrix);
      next!.grass.setColorAt(i, color.set(GREENS[Math.floor(sample.tint * GREENS.length)]));
      if (!distant && i % 48 === 0) {
        transform.position.y = 0.2 + sample.height * 0.08; transform.scale.setScalar(0.032 + sample.tint * 0.016); transform.updateMatrix();
        next!.flowers.setMatrixAt(flower, transform.matrix);
        next!.flowers.setColorAt(flower++, color.set(PETALS[i / 48 % PETALS.length]));
      }
    });
    next.grass.count = samples.length; next.flowers.count = flower;
    for (const mesh of [next.grass, next.flowers]) {
      mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    next.key = next.target.key;
  });
  return <group ref={group} />;
}

export function Grass({ quality, reducedMotion = false }: { quality: "low" | "medium" | "high"; reducedMotion?: boolean }) {
  return <><GrassLayer quality={quality} reducedMotion={reducedMotion} />
    <GrassLayer quality={quality} reducedMotion={reducedMotion} distant /></>;
}
