import { Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { CuboidCollider, Physics } from "@react-three/rapier";
import { Group, Mesh, Vector3 } from "three";
import { DEFAULT_APPEARANCE, DEFAULT_PREFERENCES, EMPTY_PUBLIC_EQUIPMENT } from "@clash/shared";
import { initialMotion } from "@clash/shared/motion";
import Player from "./src/game/Player";
import { combat } from "./src/game/doors";
import { sword } from "./src/game/avatar-parts";
import { shared } from "./src/game/materials";
const variant = new URLSearchParams(location.search).get("gear");
const gear = {
  ...EMPTY_PUBLIC_EQUIPMENT,
  weapon: variant === "bare" ? null : "sword",
  offhand: variant === "bare" ? null : variant === "shield" ? "iron_shield" : "wooden_sword",
} as const;
const state = { player: null, combat, frozen: null as number | null, inspect: null };
Object.assign(window, { preview: state });
let seq = 0;
const connection = {
  latest: { self: initialMotion({ x: 0, y: 0.93, z: 0 }), locationRevision: "preview", serverTick: 0, lastProcessedInputSeq: 0 },
  userId: "preview",
  getView: () => ({ inventory: { publicEquipment: gear, equipment: { weapon: "main", offhand: "off" } } }),
  sendInput: (input) => ({ inputSeq: ++seq, input }),
};
function Inspect() {
  const { camera, scene } = useThree();
  useFrame(() => { if (state.frozen !== null) combat.attack = performance.now() - state.frozen * 1000; }, -60);
  useEffect(() => { state.inspect = () => {
    const blades = [];
    scene.traverseVisible((obj) => {
      if (obj instanceof Mesh && obj.geometry === sword().blade) {
        const arm = obj.parent?.parent?.parent;
        if (arm instanceof Group && arm.parent?.parent === scene) {
          const tip = obj.localToWorld(new Vector3(0, 0.675, 0)).project(camera);
          blades.push({ wrist: arm.position.toArray(), tip: tip.toArray(), roll: arm.rotation.z });
        }
      }
    });
    return blades;
  }; }, [camera, scene]);
  return null;
}
createRoot(document.getElementById("root")!).render(
  <Canvas camera={{ fov: 52, near: 0.1, far: 380 }}>
    <color attach="background" args={["#8ca8bf"]} />
    <hemisphereLight args={["#cce2ff", "#5c6742", 0.56]} />
    <directionalLight position={[-18, 26, -8]} intensity={2.0} color="#ffe4b9" />
    <directionalLight position={[20, 12, 16]} intensity={0.5} color="#b4d2f4" />
    <mesh rotation={[-Math.PI / 2, 0, 0]} material={shared("grass", 2.3, "#afb398", 0.17)}>
      <planeGeometry args={[150, 150]} />
    </mesh>
    <Inspect />
    <Suspense><Physics timeStep={1 / 30} updatePriority={-100} gravity={[0, -20, 0]}>
      <CuboidCollider args={[70, 0.25, 70]} position={[0, -0.25, 0]} />
      <Player connection={connection} appearance={DEFAULT_APPEARANCE} equipment={gear}
        preferences={DEFAULT_PREFERENCES} blocked={false} onCapture={() => {}} onState={(s) => { state.player = s; }} />
    </Physics></Suspense>
  </Canvas>
);
