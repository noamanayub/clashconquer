import { useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import type { NpcState } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { NpcAttackEffects, npcRenderTime } from "./NpcCombat";
import Avatar, { type AnimationName } from "./Avatar";
import { getNpcProfile } from "./npc-gear";

function Resident({
  npc,
  connection,
  labels,
}: {
  npc: NpcState;
  connection: RealmConnection;
  labels: Map<string, HTMLDivElement>;
}) {
  const root = useRef<Group>(null),
    point = useRef(new Vector3());
  const lastServerPos = useRef(new Vector3(npc.x, 0, npc.z));
  const lastMoveTime = useRef(0);
  const { camera, size } = useThree();
  const profile = useMemo(() => getNpcProfile(npc), [npc.job, npc.id, npc.tier]);
  const [animation, setAnimation] = useState<AnimationName>("Idle");

  useFrame((state, dt) => {
    const current = connection.latest?.civic?.npcs.find((n) => n.id === npc.id);
    if (!root.current || !current) return;

    // Smooth movement interpolation without frame jitter
    root.current.position.lerp(
      point.current.set(current.x, 0, current.z),
      1 - Math.exp(-dt * 12),
    );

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

    // Natural workstation working animations for idle workers (blacksmith, farmer, miner)
    const isWorker = npc.job === "smith" || npc.job === "farmer" || npc.job === "miner";
    const isWorking = !isMoving && !fleeing && !fighting && !attacking && isWorker;
    const workCycle = isWorking && ((state.clock.elapsedTime + (npc.x * 0.7 + npc.z * 0.3)) % 4.2 < 2.4);

    const nextAnim: AnimationName = attacking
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
      point.current.set(current.x, 2.5, current.z).project(camera);
      label.hidden =
        point.current.z > 1 ||
        point.current.z < -1 ||
        camera.position.distanceTo(root.current.position) > 38;
      label.style.transform = `translate(${((point.current.x + 1) * size.width) / 2}px,${((1 - point.current.y) * size.height) / 2}px) translate(-50%,-100%)`;
    }
  });

  return (
    <>
      <group ref={root} position={[npc.x, 0, npc.z]}>
        <Avatar
          appearance={profile.appearance}
          equipment={profile.equipment}
          roleGear={profile.roleGear}
          animation={animation}
        />
      </group>
      <NpcAttackEffects npc={npc} connection={connection} />
    </>
  );
}

export default function Residents({
  connection,
  npcs,
  labels,
}: {
  connection: RealmConnection;
  npcs: NpcState[];
  labels: Map<string, HTMLDivElement>;
}) {
  return npcs
    .filter((n) => n.health > 0)
    .map((npc) => (
      <Resident
        key={npc.id}
        npc={npc}
        connection={connection}
        labels={labels}
      />
    ));
}
