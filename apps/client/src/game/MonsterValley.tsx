import { useEffect, useLayoutEffect, useRef } from "react";
import { DirectionalLight } from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { MONSTER_VALLEY_BOXES, WORLD_HALF } from "@clash/shared";
import { SUN_DIR, type Quality } from "./valley/common";
import { SkyDome, VolcanicEmbers } from "./valley/ValleySky";
import { ValleyGround } from "./valley/ValleyGround";
import { ElvenMoonstonePlaza, ReturnDungeonGate, ValleyStructures } from "./valley/ValleyStructures";
import { InstancedBiomeProps } from "./valley/ValleyNature";
import { warmValleyFolk } from "./creatures/Elf";
import { warmBeasts } from "./creatures/dragon-orders";

interface MonsterValleyProps {
  quality: Quality;
  reducedMotion: boolean;
}

export const VALLEY_FOG: Record<Quality, [number, number]> = {
  low: [110, 310],
  medium: [155, 420],
  high: [200, 505],
};

const SHADOW_MAP_SIZE: Record<Quality, number> = {
  low: 512,
  medium: 1024,
  high: 2048,
};

function ValleyStaticColliders() {
  const { world, rapier } = useRapier();
  useLayoutEffect(() => {
    const body = world.createRigidBody(rapier.RigidBodyDesc.fixed());
    world.createCollider(
      rapier.ColliderDesc.cuboid(WORLD_HALF, 0.5, WORLD_HALF).setTranslation(0, -0.5, 0),
      body,
    );
    for (const b of MONSTER_VALLEY_BOXES) {
      world.createCollider(
        rapier.ColliderDesc.cuboid(b.size[0] / 2, b.size[1] / 2, b.size[2] / 2).setTranslation(
          b.position[0],
          b.position[1],
          b.position[2],
        ),
        body,
      );
    }
    return () => {
      world.removeRigidBody(body);
    };
  }, [world, rapier]);
  return null;
}

export default function MonsterValley({ quality, reducedMotion }: MonsterValleyProps) {
  const sunRef = useRef<DirectionalLight>(null);
  const shadowElapsed = useRef(1);
  const { scene } = useThree();

  const mapSize = SHADOW_MAP_SIZE[quality];
  const [fogNear, fogFar] = VALLEY_FOG[quality];

  useEffect(() => {
    scene.environmentIntensity = 1.9;
    return () => {
      scene.environmentIntensity = 1;
    };
  }, [scene]);

  useEffect(() => { warmValleyFolk(); warmBeasts(); }, []);

  // Texel-snapped directional shadow camera tracking player camera (shimmer-free).
  useFrame(({ camera }, dt) => {
    if (!sunRef.current) return;
    shadowElapsed.current += dt;
    const interval = quality === "high" ? 1 / 30 : quality === "medium" ? 1 / 15 : 1 / 10;
    if (shadowElapsed.current < interval) return;
    shadowElapsed.current = 0;

    const texel = 56 / mapSize;
    const sx = Math.round(camera.position.x / texel) * texel;
    const sz = Math.round(camera.position.z / texel) * texel;
    sunRef.current.position.set(sx + SUN_DIR.x * 90, SUN_DIR.y * 90, sz + SUN_DIR.z * 90);
    sunRef.current.target.position.set(sx, 0, sz);
    sunRef.current.target.updateMatrixWorld();
    sunRef.current.shadow.autoUpdate = false;
    sunRef.current.shadow.needsUpdate = true;
  });

  return (
    <>
      <color attach="background" args={["#5c3f3c"]} />
      <fog attach="fog" args={["#5c3f3c", fogNear, fogFar]} />

      <SkyDome quality={quality} reducedMotion={reducedMotion} />

      <hemisphereLight args={["#a9a0c4", "#6b5044", 1.1]} />
      <directionalLight
        ref={sunRef}
        position={[SUN_DIR.x * 90, SUN_DIR.y * 90, SUN_DIR.z * 90]}
        color="#ffbd8c"
        intensity={3.7}
        castShadow
        shadow-mapSize={[mapSize, mapSize]}
        shadow-camera-left={-28}
        shadow-camera-right={28}
        shadow-camera-top={28}
        shadow-camera-bottom={-28}
        shadow-camera-far={180}
        shadow-normalBias={0.022}
        shadow-bias={-0.00018}
      />
      <directionalLight position={[42, 22, 38]} color="#9fb0dc" intensity={1.7} />

      <ValleyGround quality={quality} reducedMotion={reducedMotion} />

      {/* Direct Rapier WASM static colliders on one fixed rigid body (no per-box React overhead) */}
      <ValleyStaticColliders />

      <ReturnDungeonGate reducedMotion={reducedMotion} />
      <ElvenMoonstonePlaza reducedMotion={reducedMotion} />
      <ValleyStructures reducedMotion={reducedMotion} />
      <InstancedBiomeProps quality={quality} />
      <VolcanicEmbers quality={quality} reducedMotion={reducedMotion} />
    </>
  );
}
