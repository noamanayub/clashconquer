import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import { isCastleGuardian, npcAttackProgress, npcCombatProfile, type NpcState } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { NpcAttackEffects, NpcWeaponModel, npcRenderTime } from "./NpcCombat";

function Resident({ npc, connection, labels }: { npc: NpcState; connection: RealmConnection; labels: Map<string, HTMLDivElement> }) {
  const root = useRef<Group>(null), arm = useRef<Group>(null), leg = useRef<Group>(null), point = useRef(new Vector3());
  const { camera, size } = useThree();
  const prisonGuard = npc.job === "jail_guard";
  const guardTier = npc.tier ?? 1;
  const guard = npc.job === "warrior" || npc.job === "magician" || prisonGuard;
  const robe = npc.job === "teacher" || npc.job === "magician" || npc.job === "healer";
  const working = npc.job === "smith" || npc.job === "farmer" || npc.job === "miner";
  const profile = npcCombatProfile(npc);
  // castle guardians are skeleton warriors: bone limbs, skull with dark sockets, exposed ribs
  const skeleton = isCastleGuardian(npc.id), bone = "#ddd5bd";
  const legColor = skeleton ? bone : "#343333";
  useFrame(({ clock }, dt) => {
    const current = connection.latest?.civic?.npcs.find((n) => n.id === npc.id);
    if (!root.current || !current) return;
    const distance = Math.hypot(current.x - root.current.position.x, current.z - root.current.position.z);
    root.current.position.lerp(point.current.set(current.x, 0, current.z), 1 - Math.exp(-dt * 14));
    root.current.rotation.y = current.facing;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fleeing = current.activity === "Fleeing", fighting = current.activity === "Fighting back";
    const moving = Math.min(distance * 4, 1);
    const attack = current.attack, now = npcRenderTime(connection);
    if (arm.current) arm.current.rotation.x = attack && profile && now >= attack.startedAt && now < attack.releasedAt + 220
      ? reduced ? -1 : (profile.projectileSpeed ? -1.2 * npcAttackProgress(attack, now).windup : now < attack.releasedAt ? -1.8 * npcAttackProgress(attack, now).windup : -1.8 + (now - attack.releasedAt) / 220 * 2.3)
      : reduced ? 0 : fighting ? -0.35 : fleeing ? Math.sin(clock.elapsedTime * 8) * 0.55 * moving : working ? Math.sin(clock.elapsedTime * 1.8) * 0.28 - 0.4 : Math.sin(clock.elapsedTime * 4) * Math.min(distance, 0.45);
    if (leg.current) leg.current.rotation.x = reduced ? 0 : fleeing ? Math.sin(clock.elapsedTime * 8) * 0.55 * moving : Math.sin(clock.elapsedTime * 4) * Math.min(distance, 0.35);
    const label = labels.get(npc.id);
    if (label) {
      point.current.set(current.x, 2.5, current.z).project(camera);
      label.hidden = point.current.z > 1 || point.current.z < -1 || camera.position.distanceTo(root.current.position) > 38;
      label.style.transform = `translate(${((point.current.x + 1) * size.width) / 2}px,${((1 - point.current.y) * size.height) / 2}px) translate(-50%,-100%)`;
    }
  });
  return <><group ref={root} position={[npc.x, 0, npc.z]}>
    <mesh position={[0, 1.24, 0]} castShadow><capsuleGeometry args={[0.25, 0.48, 4, 8]} /><meshStandardMaterial color={npc.color} roughness={0.9} metalness={guard ? 0.35 : 0} /></mesh>
    {robe && <mesh position={[0, 0.7, 0]}><cylinderGeometry args={[0.23, 0.39, 0.9, 10]} /><meshStandardMaterial color={npc.color} /></mesh>}
    {!robe && <>
      <group ref={leg} position={[-0.15, 0.75, 0]}><mesh position={[0, -0.3, 0]}><capsuleGeometry args={[skeleton ? 0.06 : 0.11, 0.42, 3, 6]} /><meshStandardMaterial color={legColor} /></mesh></group>
      <mesh position={[0.15, 0.43, 0]}><capsuleGeometry args={[skeleton ? 0.06 : 0.11, 0.42, 3, 6]} /><meshStandardMaterial color={legColor} /></mesh>
    </>}
    {[-0.15, 0.15].map((x) => <mesh key={x} position={[x, 0.1, 0.06]}><boxGeometry args={[0.24, 0.2, 0.39]} /><meshStandardMaterial color="#392a23" /></mesh>)}
    <mesh position={[0, 1.85, 0]}><sphereGeometry args={[0.23, 10, 10]} /><meshStandardMaterial color={skeleton ? bone : npc.job === "miner" ? "#a57958" : "#dbad86"} /></mesh>
    {!skeleton && <mesh position={[0, 2.02, -0.035]}><sphereGeometry args={[0.225, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color={npc.job === "teacher" ? "#b6b6ad" : "#443225"} /></mesh>}
    {[-0.08, 0.08].map((x) => <mesh key={x} position={[x, 1.87, skeleton ? 0.19 : 0.208]}><sphereGeometry args={[skeleton ? 0.06 : 0.024, 6, 6]} /><meshStandardMaterial color={skeleton ? "#120d0b" : "#29262b"} emissive={skeleton ? "#5a1208" : "#000000"} /></mesh>)}
    {skeleton && <>
      <mesh position={[0, 1.7, 0.15]}><boxGeometry args={[0.2, 0.08, 0.1]} /><meshStandardMaterial color={bone} /></mesh>
      {[1.1, 1.22, 1.34, 1.46].map((y) => <mesh key={y} position={[0, y, 0.24]}><boxGeometry args={[0.46, 0.035, 0.04]} /><meshStandardMaterial color="#2a241e" /></mesh>)}
    </>}
    <mesh position={[0, 0.96, 0]}><cylinderGeometry args={[0.265, 0.265, 0.09, 10]} /><meshStandardMaterial color="#44372d" /></mesh>
    {working && <mesh position={[0, 1.05, 0.25]}><boxGeometry args={[0.4, 0.61, 0.045]} /><meshStandardMaterial color={npc.job === "smith" ? "#4c3427" : "#c2ad85"} /></mesh>}
    <group ref={arm} position={[0.32, 1.47, 0]}>
      <mesh position={[0, -0.24, 0]}><capsuleGeometry args={[0.09, 0.35, 3, 6]} /><meshStandardMaterial color={npc.color} /></mesh>
      <mesh position={[0, -0.47, 0]}><sphereGeometry args={[0.1, 7, 7]} /><meshStandardMaterial color={skeleton ? bone : "#d5a27e"} /></mesh>
      <NpcWeaponModel npc={npc} />
    </group>
    <mesh position={[-0.32, 1.22, 0]}><capsuleGeometry args={[0.09, 0.35, 3, 6]} /><meshStandardMaterial color={npc.color} /></mesh>
    {(npc.job === "teacher" || npc.job === "healer") && <mesh position={[-0.33, 1.1, 0.18]} rotation={[-0.4, 0, 0]}><boxGeometry args={[0.31, 0.37, 0.1]} /><meshStandardMaterial color="#6a463c" /></mesh>}
    {(npc.job === "warrior" || (prisonGuard && guardTier >= 2)) && <mesh position={[-0.4, 1.2, 0.17]}><boxGeometry args={[0.45, 0.62, 0.13]} /><meshStandardMaterial color={prisonGuard ? "#7c2323" : "#6a7f97"} metalness={0.5} roughness={0.4} /></mesh>}
    {prisonGuard && guardTier >= 3 && (
      <group position={[0, 1.35, -0.28]} rotation={[0, 0, 0.5]}>
        <mesh><boxGeometry args={[0.14, 1.45, 0.06]} /><meshStandardMaterial color="#cfd8dc" metalness={0.75} roughness={0.25} /></mesh>
        <mesh position={[0, -0.55, 0]}><boxGeometry args={[0.42, 0.08, 0.09]} /><meshStandardMaterial color="#b08d57" metalness={0.6} /></mesh>
      </group>
    )}
    {npc.job === "farmer" && <><mesh position={[0, 2.05, 0]}><cylinderGeometry args={[0.4, 0.4, 0.045, 12]} /><meshStandardMaterial color="#c5aa68" /></mesh><mesh position={[0, 2.13, 0]}><cylinderGeometry args={[0.19, 0.25, 0.19, 10]} /><meshStandardMaterial color="#b59c5f" /></mesh></>}
    {(npc.job === "magician" || npc.job === "teacher") && <mesh position={[0, 2.25, 0]}><coneGeometry args={[0.31, 0.58, 10]} /><meshStandardMaterial color={npc.color} /></mesh>}
    {(npc.job === "warrior" || prisonGuard) && <mesh position={[0, 2.05, 0]}><sphereGeometry args={[0.25, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color={prisonGuard && guardTier >= 2 ? "#c94a38" : "#a0aeb6"} metalness={0.65} roughness={0.4} /></mesh>}
    {npc.job === "criminal" && [0.92, 1.14, 1.36].map((y) => <mesh key={y} position={[0, y, 0.235]}><boxGeometry args={[0.43, 0.08, 0.03]} /><meshStandardMaterial color="#423b32" /></mesh>)}
  </group><NpcAttackEffects npc={npc} connection={connection} /></>;
}
export default function Residents({ connection, npcs, labels }: { connection: RealmConnection; npcs: NpcState[]; labels: Map<string, HTMLDivElement> }) {
  return npcs.filter((n) => n.health > 0).map((npc) => <Resident key={npc.id} npc={npc} connection={connection} labels={labels} />);
}
