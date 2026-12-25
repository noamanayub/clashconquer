import { memo, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CapsuleGeometry, CylinderGeometry, Group, MeshStandardMaterial, SphereGeometry, Vector3 } from "three";
import { BLACKGLASS_BED_BY_ID, EMPTY_PUBLIC_EQUIPMENT, SKIN_COLORS, type NpcState } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { NpcAttackEffects, npcRenderTime } from "./NpcCombat";
import { emitVfx } from "./Vfx";
import { startTopple, topple, type Topple } from "./topple";
import Avatar, { type AnimationName, type NpcAvatarPose, type RoleGear } from "./Avatar";
import { getNpcProfile } from "./npc-gear";

/** how long someone defeated stays in sight */
const FALLEN_MS = 4000;
const bareHanded: RoleGear = { showCape: false, showTabard: false, showScabbard: false };
const workAction = /^(Breaking|Mining|Chopping|Building|Forging) /;
const reducedDetail = { low: 22, medium: 34, high: 48 };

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
// Whose turn is next: the nearest one still waiting, so the person beside the player is never dressed last.
let nextUpgrade = { id: "", distance: Infinity, at: 0 };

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
  const prevHealth = useRef(npc.health);
  const hitUntil = useRef(0);
  const farFrame = useRef(Math.floor(Math.random() * 4));
  const { camera, size } = useThree();
  const profile = useMemo(() => getNpcProfile(npc), [npc.job, npc.id, npc.tier]);
  const arenaDressed = !!npc.arenaActivity && npc.arenaActivity !== "steward";
  const pose = useRef<NpcAvatarPose>({ sitting: false, cheer: 0, punch: 0, leftPunch: false });
  const resting = useRef(false);
  const fall = useRef<Topple | null>(null);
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
    if (current.health <= 0) {
      const body = fall.current ??= startTopple(), { position, rotation } = root.current;
      if (topple(body, reduced ? 1 : dt) > 2 && !reduced) emitVfx("land", position.x - Math.sin(rotation.y) * 0.8, 0.1, position.z - Math.cos(rotation.y) * 0.8);
      // over backward from wherever they were facing, and out of the fighting pose
      rotation.order = "YXZ";
      rotation.x = -body.angle;
      if (animation !== "KO") setAnimation("KO");
      // the body lies a moment, then sinks away
      position.y = (current.elevation ?? 0) + 0.2 * Math.sin(body.angle) - Math.max(0, body.time - FALLEN_MS / 1000 + 1) * 0.6;
      root.current.visible = body.time < FALLEN_MS / 1000;
      const label = labels.get(npc.id);
      if (label) label.hidden = true;
      return;
    }
    if (fall.current) {
      fall.current = null;
      root.current.rotation.order = "XYZ";
      root.current.visible = true;
      root.current.position.set(current.x, current.elevation ?? 0, current.z);
    }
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
      const mine = nextUpgrade.id === npc.id;
      if (mine && nowMs - lastNpcDetailUpgradeMs >= 80) {
        lastNpcDetailUpgradeMs = nowMs;
        nextUpgrade = { id: "", distance: Infinity, at: nowMs };
        setDetailed(true);
      } else if (mine || planarDistance < nextUpgrade.distance || nowMs - nextUpgrade.at > 1000) {
        // the 1 s limit frees the turn of someone who left while waiting
        nextUpgrade = { id: npc.id, distance: planarDistance, at: nowMs };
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

      if (current.health < prevHealth.current && current.health > 0) {
        hitUntil.current = performance.now() + 340;
      }
      prevHealth.current = current.health;
      const isHit = performance.now() < hitUntil.current;
      const nextAnim: AnimationName = sitting || sleeping || residentPose.recovery ? "Idle" : isHit ? "Hit" : boxing ? "Block" : attacking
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
      {npc.attack && npc.health > 0 && <NpcAttackEffects npc={npc} connection={connection} />}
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
  // only those seen alive are seen to fall; the rest were already down on arrival
  const fell = useRef(new Map<string, number>());
  return npcs
    .filter((n) => {
      if (n.health > 0) { fell.current.set(n.id, 0); return true; }
      const at = fell.current.get(n.id);
      if (at === 0) fell.current.set(n.id, performance.now());
      return at === 0 || (at !== undefined && performance.now() - at < FALLEN_MS + 500);
    })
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
