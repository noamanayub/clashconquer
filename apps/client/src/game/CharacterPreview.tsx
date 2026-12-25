import { Suspense, useLayoutEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { type Group, type PerspectiveCamera } from "three";
import type { Appearance, PublicEquippedItems } from "@clash/shared";
import Avatar from "./Avatar";
/** Fits the whole figure, head to pedestal, into a stage of any shape, clear of the gear slots at its sides. */
function FitCamera() {
  const { camera, size } = useThree();
  useLayoutEffect(() => {
    const lens = camera as PerspectiveCamera, free = Math.max(120, size.width - 184);
    const height = Math.max(2.15, (0.74 * size.height) / free);
    lens.fov = 24;
    lens.position.set(0, 1.25, height / (2 * Math.tan((12 * Math.PI) / 180)));
    lens.lookAt(0, 0.86, 0);
    lens.updateProjectionMatrix();
  }, [camera, size]);
  return null;
}
function Turntable({
  appearance,
  equipment,
  reducedMotion,
  facing,
}: {
  appearance: Appearance;
  equipment?: PublicEquippedItems;
  reducedMotion: boolean;
  facing: number;
}) {
  const group = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (group.current)
      group.current.rotation.y = reducedMotion
        ? facing
        : Math.sin(clock.elapsedTime * 0.18) * 0.25 + facing;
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
  framed = false,
}: {
  appearance: Appearance;
  equipment?: PublicEquippedItems;
  reducedMotion?: boolean;
  /** Inventory stage: the figure fills the height, faces us and stands on the panel's own background. */
  framed?: boolean;
}) {
  return (
    <Canvas
      shadows
      camera={{ position: [2, 1.5, 3.7], fov: 34 }}
      dpr={[1, 1.5]}
      onCreated={({ camera }) => camera.lookAt(0, 1, 0)}
      aria-label="Animated 3D Wayfarer character"
    >
      {framed ? (
        <FitCamera />
      ) : (
        <>
          <color attach="background" args={["#1c211f"]} />
          <fog attach="fog" args={["#1c211f", 7, 16]} />
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, -0.29, 0]}
            receiveShadow
          >
            <planeGeometry args={[100, 100]} />
            <meshStandardMaterial color="#222a25" />
          </mesh>
        </>
      )}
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
          // framed: half turned, so that the shield shows its face and the blade its length
          facing={framed ? -0.45 : 0.4}
        />
      </Suspense>
      <mesh position={[0, -0.15, 0]} receiveShadow>
        <cylinderGeometry args={framed ? [0.5, 0.54, 0.25, 40] : [1.25, 1.4, 0.25, 10]} />
        <meshStandardMaterial color="#42453e" roughness={0.85} />
      </mesh>
    </Canvas>
  );
}
