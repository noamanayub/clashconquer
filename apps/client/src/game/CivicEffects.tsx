import { memo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group, MeshBasicMaterial } from "three";
import { ELEMENT_COLORS, ITEM_DEFINITIONS, instrumentAbility, weaponAbility, type CivicSnapshot, type PerformanceCue } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { npcRenderTime } from "./NpcCombat";

function Projectile({ shot, connection }: { shot: NonNullable<CivicSnapshot["projectiles"]>[number]; connection: RealmConnection }) {
  const root = useRef<Group>(null);
  const kind = weaponAbility(shot.itemId)?.projectile?.kind;
  const color = ELEMENT_COLORS[ITEM_DEFINITIONS[shot.itemId].element ?? "fire"];
  useFrame(() => {
    if (!root.current) return;
    const { from, to, startedAt, impactAt } = shot;
    const t = Math.max(0, Math.min(1, (npcRenderTime(connection) - startedAt) / (impactAt - startedAt)));
    root.current.position.set(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t + (kind ? 0 : Math.sin(t * Math.PI)), from.z + (to.z - from.z) * t);
    if (kind) {
      root.current.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
      root.current.rotation.x = -Math.atan2(to.y - from.y, Math.hypot(to.x - from.x, to.z - from.z));
    } else root.current.rotation.z = t * Math.PI * 3;
  });
  if (kind) return <group ref={root}>
    {kind === "arrow" ? <>
      <mesh rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.018, 0.027, 0.58, 6]} /><meshBasicMaterial color="#92dfcb" /></mesh>
      <mesh position={[0, 0, 0.34]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[0.071, 0.18, 4]} /><meshBasicMaterial color="#efffcc" /></mesh>
    </> : <>
      <mesh scale={[0.64, 0.64, 2.4]}><octahedronGeometry args={[0.16]} /><meshBasicMaterial color={color} /></mesh>
      <mesh position={[0, 0, -0.29]} scale={[0.34, 0.34, 1.8]}><octahedronGeometry args={[0.13]} /><meshBasicMaterial color="#d4ecff" /></mesh>
    </>}
  </group>;
  return <group ref={root}>
    <mesh><sphereGeometry args={[0.09, 10, 8]} /><meshStandardMaterial color={color} roughness={0.2} /></mesh>
    <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[0.025, 0.03, 0.08, 8]} /><meshStandardMaterial color="#d1c3a2" /></mesh>
  </group>;
}

function PerformanceRing({ cue, connection }: { cue: PerformanceCue; connection: RealmConnection }) {
  const root = useRef<Group>(null);
  const material = useRef<MeshBasicMaterial>(null);
  const instrument = instrumentAbility(cue.itemId);
  useFrame(() => {
    if (!root.current || !material.current || !instrument) return;
    const t = Math.max(0, Math.min(1, (npcRenderTime(connection) - cue.at) / 1200));
    root.current.scale.setScalar(0.55 + (instrument.radius - 0.55) * (1 - (1 - t) ** 2));
    material.current.opacity = 0.8 * (1 - t);
  });
  if (!instrument) return null;
  return <group ref={root} position={[cue.x, cue.y - 0.96, cue.z]}>
    <mesh rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.972, 1, 40]} />
      <meshBasicMaterial ref={material} color={instrument.color} transparent depthWrite={false} />
    </mesh>
  </group>;
}
export default memo(function CivicEffects({ connection, civic }: { connection: RealmConnection; civic: CivicSnapshot | null }) {
  if (!civic) return null;
  return <group>
    {civic.projectiles?.map((shot) => <Projectile key={shot.id} shot={shot} connection={connection} />)}
    {civic.performances?.map((cue) => <PerformanceRing key={`${cue.sourceId}:${cue.at}`} cue={cue} connection={connection} />)}
    {civic.effects?.map((effect) => {
      const snapshot = connection.latest;
      const target = civic.npcs.find((n) => n.id === effect.targetId) ?? (effect.targetId === connection.userId ? snapshot?.self : snapshot?.players.find((p) => p.id === effect.targetId));
      if (!target) return null;
      const color = ELEMENT_COLORS[effect.element];
      return <group key={`${effect.targetId}:${effect.element}`} position={[target.x, "y" in target ? target.y - 1 : 0, target.z]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.07, 0]}><ringGeometry args={[0.4, 0.47, 20]} /><meshBasicMaterial color={color} transparent opacity={0.8} /></mesh>
        {[-1, 0, 1].map((side) => <mesh key={side} position={[side * 0.24, 0.55 + Math.abs(side) * 0.2, 0.12]}>
          {effect.element === "fire" ? <coneGeometry args={[0.08, 0.35, 5]} /> : <octahedronGeometry args={[0.09]} />}
          <meshBasicMaterial color={color} transparent opacity={0.75} />
        </mesh>)}
      </group>;
    })}
  </group>;
});
