import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import { ELEMENT_COLORS, ITEM_DEFINITIONS, type CivicSnapshot } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { npcRenderTime } from "./NpcCombat";

function Flask({ flask, connection }: { flask: NonNullable<CivicSnapshot["projectiles"]>[number]; connection: RealmConnection }) {
  const root = useRef<Group>(null);
  const color = ELEMENT_COLORS[ITEM_DEFINITIONS[flask.itemId].element ?? "fire"];
  useFrame(() => {
    if (!root.current) return;
    const t = Math.max(0, Math.min(1, (npcRenderTime(connection) - flask.startedAt) / (flask.impactAt - flask.startedAt)));
    root.current.position.set(flask.from.x + (flask.to.x - flask.from.x) * t, flask.from.y + (flask.to.y - flask.from.y) * t + Math.sin(t * Math.PI), flask.from.z + (flask.to.z - flask.from.z) * t);
    root.current.rotation.z = t * Math.PI * 3;
  });
  return <group ref={root}>
    <mesh><sphereGeometry args={[0.09, 10, 8]} /><meshStandardMaterial color={color} roughness={0.2} /></mesh>
    <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[0.025, 0.03, 0.08, 8]} /><meshStandardMaterial color="#d1c3a2" /></mesh>
  </group>;
}
export default function CivicEffects({ connection, civic }: { connection: RealmConnection; civic: CivicSnapshot | null }) {
  if (!civic) return null;
  return <group>
    {civic.projectiles?.map((flask) => <Flask key={flask.id} flask={flask} connection={connection} />)}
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
}
