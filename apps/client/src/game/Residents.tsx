import { memo, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CapsuleGeometry, CylinderGeometry, Group, MeshStandardMaterial, SphereGeometry, Vector3 } from "three";
import { BLACKGLASS_BED_BY_ID, EMPTY_PUBLIC_EQUIPMENT, SKIN_COLORS, type NpcState } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { NpcAttackEffects, npcRenderTime } from "./NpcCombat";
import Avatar, { type AnimationName, type NpcAvatarPose, type RoleGear } from "./Avatar";
import { getNpcProfile } from "./npc-gear";

const bareHanded: RoleGear = { showCape: false, showTabard: false, showScabbard: false };
const workAction = /^(Breaking|Mining|Chopping|Building|Forging) /;
const reducedDetail = { low: 18, medium: 28, high: 40 };

// Shared proxy geometries & cached materials for distant NPC silhouettes (zero per-NPC GPU allocations)
const PROXY_LEGS = new CylinderGeometry(0.16, 0.14, 0.56, 7);
const PROXY_TORSO = new CapsuleGeometry(0.21, 0.34, 4, 8);
const PROXY_HEAD = new SphereGeometry(0.155, 8, 6);
const proxyColorMats = new Map<string, MeshStandardMaterial>();
function getProxyMat(color: string) {
  let m = proxyColorMats.get(color);
  if (!m) proxyColorMats.set(color, (m = new MeshStandardMaterial({ color, roughness: 0.85 })));
  return m;
}
// Global mount throttle: max 1 NPC upgrades to a full <Avatar> per 80ms so entering the village never spikes!
let lastNpcDetailUpgradeMs = 0;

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
  const farFrame = useRef(Math.floor(Math.random() * 4));
  const { camera, size } = useThree();
  const profile = useMemo(() => getNpcProfile(npc), [npc.job, npc.id, npc.tier]);
  const arenaDressed = !!npc.arenaActivity && npc.arenaActivity !== "steward";
  const pose = useRef<NpcAvatarPose>({ sitting: false, cheer: 0, punch: 0, leftPunch: false });
  const resting = useRef(false);
  const [animation, setAnimation] = useState<AnimationName>("Idle");
  const detailRange = reducedDetail[quality];
  const [detailed, setDetailed] = useState(false);
  const torsoMat = useMemo(
    () => getProxyMat(profile.roleGear.outfit?.jerkin ?? npc.color),
    [profile.roleGear.outfit?.jerkin, npc.color],
  );
  const pantsMat = useMemo(
    () => getProxyMat(profile.roleGear.outfit?.trousers ?? "#3c404a"),
    [profile.roleGear.outfit?.trousers],
  );
  const skinMat = useMemo(
    () => getProxyMat(profile.roleGear.skinHex ?? SKIN_COLORS[profile.appearance.skin]),
    [profile.roleGear.skinHex, profile.appearance.skin],
  );

  useFrame((state, dt) => {
    const current = connection.npcById(npc.id);
    if (!root.current || !current) return;
    const bed = current.sleepingBedId ? BLACKGLASS_BED_BY_ID.get(current.sleepingBedId)?.sleepPose : undefined;
    resting.current = !!bed;
    const sitting = current.pose === "sitting", sleeping = current.pose === "sleeping";
    const ground = current.elevation ?? 0;
    const base = ground + (sitting ? -0.52 : sleeping ? 0.23 : 0);
    const pitch = bed?.pitch ?? (sleeping ? -Math.PI / 2 : 0);
    const dx = current.x - camera.position.x, dz = current.z - camera.position.z;
    const distSq = dx * dx + dz * dz;
    // Far-away NPCs (> 65m) only need coarse position updates every 4th frame — zero wasted CPU!
    if (!detailed && distSq > 65 * 65) {
      if ((++farFrame.current & 3) !== 0) return;
      root.current.position.set(bed?.x ?? current.x, bed?.y ?? base, bed?.z ?? current.z);
      root.current.rotation.set(pitch, bed ? 0 : current.facing, 0);
      const label = labels.get(npc.id);
      if (label && !label.hidden) label.hidden = true;
      return;
    }

    const planarDistance = Math.sqrt(distSq);
    const shouldDetail = planarDistance <= detailRange + (detailed ? 10 : 0);
    if (shouldDetail && !detailed) {
      const nowMs = performance.now();
      if (nowMs - lastNpcDetailUpgradeMs >= 80) {
        lastNpcDetailUpgradeMs = nowMs;
        setDetailed(true);
      }
    } else if (!shouldDetail && detailed) {
      setDetailed(false);
    }

    // Smooth movement interpolation without frame jitter
    if (bed) root.current.position.set(bed.x, bed.y, bed.z);
    else root.current.position.lerp(point.current.set(current.x, base, current.z), 1 - Math.exp(-dt * 12));
    root.current.rotation.x = pitch;

    // Smooth facing yaw rotation to prevent abrupt angular velocity spikes
    const turn = current.facing - root.current.rotation.y;
    root.current.rotation.y = bed ? 0 : root.current.rotation.y +
      Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 10));

    if (detailed) {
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
      residentPose.cheer = current.blackglassCheering || (sitting && tillAction <= 0 && tillAction > -1750)
        ? reduced ? 0.65 : 0.65 + 0.35 * Math.sin(state.clock.elapsedTime * 9)
        : 0;
      residentPose.punch = boxing && tillAction < 450 && tillAction > -200
        ? 1 - Math.abs(tillAction) / (tillAction > 0 ? 450 : 200)
        : 0;
      residentPose.leftPunch = (tillAction > 0 ? 1 - (current.punchHand ?? 0) : current.punchHand) === 1;
      residentPose.recovery = current.arenaActivity === "bandaging" || current.arenaActivity === "drinking" ? current.arenaActivity : undefined;

      const canWork = !reduced && !sitting && !sleeping && !isMoving && !fleeing && !fighting && !attacking;
      const cropAction = current.activity.startsWith("Sowing ") ? "sow" : current.activity.startsWith("Watering ") ? "water" : current.activity.startsWith("Cutting ") ? "cut" : null;
      residentPose.cropWork = canWork && cropAction
        ? { action: cropAction, amount: 0.5 - 0.5 * Math.cos(state.clock.elapsedTime * 5) }
        : undefined;
      const isWorking = canWork && workAction.test(current.activity);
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
    }

    const label = labels.get(npc.id);
    if (label) {
      if (planarDistance > (sitting ? 9 : 38)) {
        if (!label.hidden) label.hidden = true;
      } else {
        point.current.set(current.x, ground + (sitting ? 1.5 : sleeping ? 1 : 2.5), current.z).project(camera);
        const hidden = point.current.z > 1 || point.current.z < -1;
        label.hidden = hidden;
        if (!hidden) {
          label.style.transform = `translate(${((point.current.x + 1) * size.width) / 2}px,${((1 - point.current.y) * size.height) / 2}px) translate(-50%,-100%)`;
        }
      }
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
          sleeping={resting}
        /> : <group position={[0, npc.pose === "sitting" ? 0.54 : 0.72, 0]} dispose={null}>
          <mesh position={[0, -0.22, 0]} geometry={PROXY_LEGS} material={pantsMat} />
          <mesh position={[0, 0.18, 0]} geometry={PROXY_TORSO} material={torsoMat} />
          <mesh position={[0, 0.62, 0]} geometry={PROXY_HEAD} material={skinMat} />
        </group>}
      </group>
      {npc.attack && <NpcAttackEffects npc={npc} connection={connection} />}
    </>
  );
});

export default memo(function Residents({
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
});
