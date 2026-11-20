import { memo, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import { EMPTY_PUBLIC_EQUIPMENT, type NpcState } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { NpcAttackEffects, npcRenderTime } from "./NpcCombat";
import Avatar, { type AnimationName, type NpcAvatarPose, type RoleGear } from "./Avatar";
import { getNpcProfile } from "./npc-gear";

const bareHanded: RoleGear = { showCape: false, showTabard: false, showScabbard: false };
const workAction = /^(Cutting|Breaking|Mining|Chopping|Building|Forging) /;
const reducedDetail = { low: 24, medium: 40, high: 55 };

const Resident = memo(function Resident({
  npc,
  connection,
  labels,
  reduced,
  quality,
}: {
  npc: NpcState;
  connection: RealmConnection;
  labels: Map<string, HTMLDivElement>;
  reduced: boolean;
  quality: keyof typeof reducedDetail;
}) {
  const root = useRef<Group>(null),
    point = useRef(new Vector3());
  const lastServerPos = useRef(new Vector3(npc.x, 0, npc.z));
  const lastMoveTime = useRef(0);
  const { camera, size } = useThree();
  const profile = useMemo(() => getNpcProfile(npc), [npc.job, npc.id, npc.tier]);
  const arenaDressed = !!npc.arenaActivity && npc.arenaActivity !== "steward";
  const pose = useRef<NpcAvatarPose>({ sitting: false, cheer: 0, punch: 0, leftPunch: false });
  const [animation, setAnimation] = useState<AnimationName>("Idle");
  const detailRange = reducedDetail[quality];
  const [detailed, setDetailed] = useState(() => {
    const self = connection.latest?.self;
    return !self || Math.hypot(npc.x - self.x, npc.z - self.z) <= detailRange;
  });

  useFrame((state, dt) => {
    const current = connection.npcById(npc.id);
    if (!root.current || !current) return;
    const sitting = current.pose === "sitting", sleeping = current.pose === "sleeping";
    const ground = current.elevation ?? 0;
    const planarDistance = Math.hypot(current.x - camera.position.x, current.z - camera.position.z);
    const shouldDetail = planarDistance <= detailRange + (detailed ? 5 : 0);
    if (detailed !== shouldDetail) setDetailed(shouldDetail);

    // Smooth movement interpolation without frame jitter
    root.current.position.lerp(
      point.current.set(current.x, ground + (sitting ? -0.52 : sleeping ? 0.23 : 0), current.z),
      1 - Math.exp(-dt * 12),
    );
    root.current.rotation.x = sleeping ? -Math.PI / 2 : 0;

    // Smooth facing yaw rotation to prevent abrupt angular velocity spikes
    const turn = current.facing - root.current.rotation.y;
    root.current.rotation.y +=
      Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 10));

    // Movement hysteresis: detect if server waypoint has moved
    const distTarget = Math.hypot(
      current.x - lastServerPos.current.x,
      current.z - lastServerPos.current.z,
    );
    if (distTarget > 0.02) {
      lastServerPos.current.set(current.x, 0, current.z);
      lastMoveTime.current = performance.now();
    }
    const distToTarget = Math.hypot(
      current.x - root.current.position.x,
      current.z - root.current.position.z,
    );
    const isMoving = performance.now() - lastMoveTime.current < 450 && distToTarget > 0.04;

    const fleeing = current.activity === "Fleeing",
      fighting = current.activity === "Fighting back";
    const attack = current.attack,
      now = npcRenderTime(connection);
    const attacking =
      !!attack && now >= attack.startedAt && now < attack.releasedAt + 220;
    const tillAction = (current.actionAt ?? 0) - now;
    const boxing = current.arenaActivity === "fighting";
    const residentPose = pose.current;
    residentPose.sitting = sitting;
    residentPose.cheer = sitting && tillAction <= 0 && tillAction > -1750
      ? reduced ? 0.65 : 0.65 + 0.35 * Math.sin(state.clock.elapsedTime * 9)
      : 0;
    residentPose.punch = boxing && tillAction < 450 && tillAction > -200
      ? 1 - Math.abs(tillAction) / (tillAction > 0 ? 450 : 200)
      : 0;
    residentPose.leftPunch = (tillAction > 0 ? 1 - (current.punchHand ?? 0) : current.punchHand) === 1;
    residentPose.recovery = current.arenaActivity === "bandaging" || current.arenaActivity === "drinking" ? current.arenaActivity : undefined;

    // Natural workstation working animations for idle workers (blacksmith, farmer, miner)
    const isWorking = !reduced && !isMoving && !fleeing && !fighting && !attacking && workAction.test(current.activity);
    const workCycle = isWorking && ((state.clock.elapsedTime + (npc.x * 0.7 + npc.z * 0.3)) % 4.2 < 2.4);

    const nextAnim: AnimationName = sitting || sleeping || residentPose.recovery ? "Idle" : boxing ? "Block" : attacking
      ? "Punch"
      : fighting
        ? "Block"
        : fleeing
          ? "Run"
          : isMoving
            ? "Walk"
            : workCycle
              ? "Punch"
              : "Idle";

    if (nextAnim !== animation) setAnimation(nextAnim);

    const label = labels.get(npc.id);
    if (label) {
      point.current.set(current.x, ground + (sitting ? 1.5 : sleeping ? 1 : 2.5), current.z).project(camera);
      label.hidden =
        point.current.z > 1 ||
        point.current.z < -1 ||
        planarDistance > (sitting ? 9 : 38);
      label.style.transform = `translate(${((point.current.x + 1) * size.width) / 2}px,${((1 - point.current.y) * size.height) / 2}px) translate(-50%,-100%)`;
    }
  }, -45);

  return (
    <>
      <group ref={root} position={[npc.x, 0, npc.z]}>
        {detailed ? <Avatar
          appearance={profile.appearance}
          equipment={arenaDressed ? EMPTY_PUBLIC_EQUIPMENT : profile.equipment}
          roleGear={arenaDressed ? bareHanded : profile.roleGear}
          animation={animation}
          npcPose={pose}
        /> : <group position={[0, npc.pose === "sitting" ? 0.54 : 0.72, 0]}>
          <mesh><capsuleGeometry args={[0.25, 0.62, 3, 6]} /><meshStandardMaterial color={npc.color} roughness={0.9} /></mesh>
          <mesh position={[0, 0.58, 0]}><sphereGeometry args={[0.15, 6, 5]} /><meshStandardMaterial color="#af8463" roughness={0.9} /></mesh>
        </group>}
      </group>
      {npc.attack && <NpcAttackEffects npc={npc} connection={connection} />}
    </>
  );
});

export default function Residents({
  connection,
  npcs,
  labels,
  reduced = false,
  quality = "medium",
}: {
  connection: RealmConnection;
  npcs: NpcState[];
  labels: Map<string, HTMLDivElement>;
  reduced?: boolean;
  quality?: keyof typeof reducedDetail;
}) {
  return npcs
    .filter((n) => n.health > 0)
    .map((npc) => (
      <Resident
        key={npc.id}
        npc={npc}
        connection={connection}
        labels={labels}
        reduced={reduced}
        quality={quality}
      />
    ));
}
