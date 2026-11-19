import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, type Group } from "three";
import { npcAttackProgress, npcCombatProfile, type NpcState } from "@clash/shared";
import type { RealmConnection } from "../network/connection";

export function npcRenderTime(connection: RealmConnection) {
  const receivedAt = connection.frames.at(-1)?.receivedAt;
  return (connection.latest?.serverTime ?? 0) + (receivedAt === undefined ? 0 : Math.max(0, performance.now() - receivedAt));
}
function Blade({ length }: { length: number }) {
  return <>
    <mesh position={[0, length / 2 + 0.1, 0]}><boxGeometry args={[0.12, length, 0.045]} /><meshStandardMaterial color="#cbd8df" metalness={0.8} roughness={0.28} /></mesh>
    <mesh position={[0, length + 0.14, 0]}><coneGeometry args={[0.065, 0.18, 4]} /><meshStandardMaterial color="#dce5e8" metalness={0.8} roughness={0.28} /></mesh>
    <mesh position={[0, 0.1, 0]}><boxGeometry args={[0.38, 0.07, 0.12]} /><meshStandardMaterial color="#ad8b4e" metalness={0.6} /></mesh>
    <mesh position={[0, -0.06, 0]}><cylinderGeometry args={[0.055, 0.055, 0.26, 6]} /><meshStandardMaterial color="#604631" /></mesh>
  </>;
}
export function NpcWeaponModel({ npc }: { npc: NpcState }) {
  const profile = npcCombatProfile(npc);
  const weapon = profile?.weapon ?? ({ farmer: "hoe", smith: "hammer", miner: "pickaxe", healer: "healing_staff", merchant: "satchel" } as Record<string, string>)[npc.job];
  if (!weapon) return null;
  const staff = weapon === "staff" || weapon === "healing_staff";
  return <group position={[0, -0.4, 0.13]}>
    {(weapon === "sword" || weapon === "dagger" || weapon === "throwing_knife") && <Blade length={weapon === "sword" ? 1.05 : 0.37} />}
    {weapon === "fists" && <mesh position={[0, -0.04, 0.03]}><boxGeometry args={[0.22, 0.16, 0.15]} /><meshStandardMaterial color="#c8b995" roughness={0.9} /></mesh>}
    {weapon === "club" && <><mesh position={[0, 0.25, 0]}><cylinderGeometry args={[0.09, 0.055, 0.85, 8]} /><meshStandardMaterial color="#63432c" /></mesh><mesh position={[0, 0.59, 0]}><cylinderGeometry args={[0.13, 0.13, 0.35, 8]} /><meshStandardMaterial color="#68747a" metalness={0.65} /></mesh></>}
    {staff && <>
      <mesh position={[0, 0.45, 0]}><cylinderGeometry args={[0.045, 0.045, 2, 8]} /><meshStandardMaterial color="#755535" /></mesh>
      <mesh position={[0, 1.52, 0]}><octahedronGeometry args={[0.17]} /><meshStandardMaterial color={weapon === "healing_staff" ? "#a8e6b4" : "#9edfff"} emissive={weapon === "healing_staff" ? "#3e885c" : "#397eaa"} emissiveIntensity={1.4} /></mesh>
      <mesh position={[0, 1.5, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.24, 0.025, 4, 12]} /><meshStandardMaterial color="#c4a266" metalness={0.7} /></mesh>
    </>}
    {weapon === "spear" && <><mesh position={[0, 0.45, 0]}><cylinderGeometry args={[0.035, 0.045, 2.15, 8]} /><meshStandardMaterial color="#785a38" /></mesh><mesh position={[0, 1.7, 0]}><coneGeometry args={[0.12, 0.55, 4]} /><meshStandardMaterial color="#c4d3dc" metalness={0.8} roughness={0.25} /></mesh></>}
    {(weapon === "hoe" || weapon === "hammer" || weapon === "pickaxe") && <>
      <mesh position={[0, weapon === "hammer" ? 0.12 : 0.35, 0]}><cylinderGeometry args={[0.035, 0.035, weapon === "hammer" ? 0.6 : 1.65, 6]} /><meshStandardMaterial color="#795436" /></mesh>
      <mesh position={[0, weapon === "hammer" ? 0.46 : 1.15, 0]} rotation={[0, 0, weapon === "pickaxe" ? -0.2 : 0]}><boxGeometry args={[weapon === "hammer" ? 0.3 : 0.65, weapon === "hammer" ? 0.22 : 0.12, weapon === "hoe" ? 0.3 : 0.15]} /><meshStandardMaterial color="#8f9c9f" metalness={0.6} /></mesh>
    </>}
    {weapon === "satchel" && <mesh position={[0, -0.15, 0]}><boxGeometry args={[0.35, 0.42, 0.24]} /><meshStandardMaterial color="#835b3c" /></mesh>}
  </group>;
}
export function NpcAttackEffects({ npc, connection }: { npc: NpcState; connection: RealmConnection }) {
  const charge = useRef<Group>(null), projectile = useRef<Group>(null), impact = useRef<Group>(null);
  const profile = npcCombatProfile(npc);
  useFrame(() => {
    if (!charge.current || !projectile.current || !impact.current) return;
    const attack = connection.latest?.civic?.npcs.find((n) => n.id === npc.id)?.attack;
    charge.current.visible = projectile.current.visible = impact.current.visible = false;
    if (!attack || !profile) return;
    const now = npcRenderTime(connection), progress = npcAttackProgress(attack, now);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    charge.current.visible = attack.outcome === "pending" && now < attack.releasedAt;
    charge.current.position.set(attack.from.x, attack.from.y, attack.from.z);
    charge.current.scale.setScalar(0.5 + progress.windup * 0.5);
    charge.current.rotation.y = reduced ? 0 : progress.windup * Math.PI;
    projectile.current.visible = !!profile.projectileSpeed && attack.outcome === "pending" && now >= attack.releasedAt && now <= attack.impactAt;
    projectile.current.position.set(
      attack.from.x + (attack.to.x - attack.from.x) * progress.flight,
      attack.from.y + (attack.to.y - attack.from.y) * progress.flight,
      attack.from.z + (attack.to.z - attack.from.z) * progress.flight,
    );
    projectile.current.lookAt(attack.to.x, attack.to.y, attack.to.z);
    const impactAge = attack.finishedAt === null ? -1 : now - attack.finishedAt;
    const meleeAge = now - attack.releasedAt;
    impact.current.visible = attack.outcome === "hit" && impactAge >= 0 && impactAge < 300 || !profile.projectileSpeed && attack.outcome === "pending" && meleeAge >= 0 && meleeAge < 180;
    impact.current.position.set(attack.to.x, attack.to.y + 0.2, attack.to.z);
    impact.current.scale.setScalar(reduced ? 0.75 : 0.3 + Math.max(0, impactAge) / 300);
  });
  if (!profile) return null;
  return <>
    <group ref={charge} visible={false}>
      <mesh position={[0, -1.35, 0]} rotation={[-Math.PI / 2, 0, 0]}><torusGeometry args={[profile.projectileSpeed ? 0.7 : 0.45, 0.025, 4, 20]} /><meshBasicMaterial color={profile.color} transparent opacity={0.75} depthWrite={false} /></mesh>
      {profile.projectileSpeed > 0 && <mesh position={[0.35, 0.2, 0.3]}><icosahedronGeometry args={[0.22, 0]} /><meshBasicMaterial color={profile.color} wireframe transparent opacity={0.8} /></mesh>}
    </group>
    <group ref={projectile} visible={false}>
      {profile.weapon === "throwing_knife" ? <group rotation={[Math.PI / 2, 0, 0]}><Blade length={0.35} /></group> : <>
        <mesh><sphereGeometry args={[0.18, 8, 8]} /><meshBasicMaterial color={profile.color} toneMapped={false} /></mesh>
        {[0.25, 0.5, 0.75].map((z) => <mesh key={z} position={[0, 0, -z]}><sphereGeometry args={[0.12 * (1 - z * 0.7), 6, 6]} /><meshBasicMaterial color={profile.color} transparent opacity={0.6 - z * 0.4} blending={AdditiveBlending} depthWrite={false} /></mesh>)}
      </>}
    </group>
    <group ref={impact} visible={false}>
      <mesh><icosahedronGeometry args={[0.65, 1]} /><meshBasicMaterial color={profile.color} wireframe transparent opacity={0.8} depthWrite={false} /></mesh>
      <mesh rotation={[0.2, 0, Math.PI / 4]}><torusGeometry args={[0.6, 0.035, 4, 16, Math.PI * 1.3]} /><meshBasicMaterial color={profile.color} transparent opacity={0.85} blending={AdditiveBlending} depthWrite={false} /></mesh>
    </group>
  </>;
}
