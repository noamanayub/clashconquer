import { Suspense, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { type Group } from "three";
import type { Appearance, PublicEquippedItems } from "@clash/shared";
import Avatar from "./Avatar";
function Turntable({
  appearance,
  equipment,
  reducedMotion,
}: {
  appearance: Appearance;
  equipment?: PublicEquippedItems;
  reducedMotion: boolean;
}) {
  const group = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (group.current)
      group.current.rotation.y = reducedMotion
        ? 0.4
        : Math.sin(clock.elapsedTime * 0.18) * 0.25 + 0.4;
  });
  return (
    <group ref={group}>
      <Avatar
        appearance={appearance}
        equipment={equipment}
        animated={!reducedMotion}
      />
    </group>
  );
}
export default function CharacterPreview({
  appearance,
  equipment,
  reducedMotion = false,
}: {
  appearance: Appearance;
  equipment?: PublicEquippedItems;
  reducedMotion?: boolean;
}) {
  return (
    <Canvas
      shadows
      camera={{ position: [2, 1.5, 3.7], fov: 34 }}
      dpr={[1, 1.5]}
      onCreated={({ camera }) => camera.lookAt(0, 1, 0)}
      aria-label="Animated 3D Wayfarer character"
    >
      <color attach="background" args={["#1c211f"]} />
      <fog attach="fog" args={["#1c211f", 7, 16]} />
      <ambientLight intensity={1.8} />
      <directionalLight
        position={[3, 6, 4]}
        intensity={3}
        color="#ffdfb6"
        castShadow
      />
      <pointLight position={[-2, 1, -2]} intensity={8} color="#ff713e" />
      <Suspense fallback={null}>
        <Turntable
          appearance={appearance}
          equipment={equipment}
          reducedMotion={
            reducedMotion ||
            window.matchMedia("(prefers-reduced-motion: reduce)").matches
          }
        />
      </Suspense>
      <mesh position={[0, -0.15, 0]} receiveShadow>
        <cylinderGeometry args={[1.25, 1.4, 0.25, 10]} />
        <meshStandardMaterial color="#42453e" roughness={0.85} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.29, 0]}
        receiveShadow
      >
        <planeGeometry args={[100, 100]} />
        <meshStandardMaterial color="#222a25" />
      </mesh>
    </Canvas>
  );
}
