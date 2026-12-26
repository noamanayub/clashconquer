import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { type Fog, Group, type Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from "three";
import { BLACKGLASS_BED_BY_ID, EMPTY_PUBLIC_EQUIPMENT, SKIN_COLORS, type NpcState } from "@clash/shared";
import { NpcImpostorBatch, type NpcImpostorEntry } from "./impostors";
import { isSphereVisible, syncFrustum } from "./perf-utils";
import type { RealmConnection } from "../network/connection";
import { NpcAttackEffects, npcRenderTime } from "./NpcCombat";
import { emitVfx } from "./Vfx";
import { startTopple, topple, type Topple } from "./topple";
import Avatar, { type AnimationName, type NpcAvatarPose, type RoleGear } from "./Avatar";
import { MonsterCreature } from "./MonsterCreatures";
import { getNpcProfile } from "./npc-gear";
import GameAnimals from "./GameAnimals";
import { coatMaterial, loadGeometry } from "./wild-game";
import { settle } from "./npc-glide";

/** how long someone defeated stays in sight */
const FALLEN_MS = 4000;
/** how long the arena gives a fighter to drink, see champions-arena.ts on the server */
const DRINK_MS = 1450;
const bareHanded: RoleGear = { showCape: false, showTabard: false, showScabbard: false };
const workAction = /^(Breaking|Mining|Chopping|Building|Forging|Hammering|Chipping|Working the forge|Mending the|Mending [A-Z])/;
/** hand work: which crop pose it borrows, how deep it bends (from, to) and how fast */
const handWork: readonly [RegExp, "sow" | "water" | "cut", number, number, number][] = [
  [/^Sowing |^Gathering |^Picking |^Binding |^Loading /, "sow", 0, 1, 5],
  [/^Watering /, "water", 0, 1, 5],
  [/^Cutting /, "cut", 0, 1, 5],
  [/^Raking |^Stacking |^Sorting |^Scraping |^Tying |^Folding |^Arranging |^Grinding /, "sow", 0.1, 0.55, 3],
  [/^Aiming /, "water", 0.94, 1, 1],
  [/^Taking a deep bow/, "cut", 0, 1.3, 1.4],
  [/^Juggling/, "water", 0.35, 0.75, 9],
  [/^Stitching |^Sewing |^Fletching |^Stringing |^Mending a |^Measuring |^Sharpening |^Preparing remedies|^Roasting |^Counting |^Reading |^Teaching |^Studying |^Stocking /, "water", 0.12, 0.38, 4],
];
const BALL = new SphereGeometry(0.045, 10, 8);
const BALLS = ["#b8433a", "#3f7a9c", "#d0a23c"].map((color) => new MeshStandardMaterial({ color, roughness: 0.6 }));
/** keeps name plates on the screen and under the corner panels: status on the left, map on the right */
const PLATE = { half: 124, left: 340, right: 240, below: 405 };
const reducedDetail = { low: 22, medium: 34, high: 48 };

// Shared billboard impostor registry: all distant human NPCs render in 1 instanced draw call.
const impostorRegistry = new Map<string, NpcImpostorEntry>();
function NpcImpostors() {
  const batch = useMemo(() => new NpcImpostorBatch(), []);
  useEffect(() => () => batch.dispose(), [batch]);
  useFrame(({ scene }) => {
    const fog = scene.fog as Fog | null;
    batch.flush(impostorRegistry.values(), fog?.color, fog?.near, fog?.far);
  });
  return <primitive object={batch.mesh} />;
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
  const arenaGear = useMemo<RoleGear>(() => { const { skinHex, face, body } = profile.roleGear; return { ...bareHanded, skinHex, face, body, bare: true }; }, [profile]);
  const arenaDressed = !!npc.arenaActivity && npc.arenaActivity !== "steward";
  const pose = useRef<NpcAvatarPose>({ sitting: false, cheer: 0, punch: 0, leftPunch: false });
  const glide = useRef({ x: 0, z: 0 }), load = useRef<Mesh>(null), juggling = useRef<Group>(null);
  const resting = useRef(false), drinkSince = useRef(0);
  const fall = useRef<Topple | null>(null);
  const monsterDeadAt = useRef<number | null>(null);
  const monsterAnimRef = useRef({ moving: false, attacking: false, hit: false });
  const isMonster = Boolean(npc.race);
  const isBoss = npc.race === "deo" || npc.race === "dragon";
  const [animation, setAnimation] = useState<AnimationName>("Idle");
  const [monsterMoving, setMonsterMoving] = useState(false);
  const [monsterAttacking, setMonsterAttacking] = useState(false);
  const [monsterHit, setMonsterHit] = useState(false);
  const detailRange = isBoss ? 115 : reducedDetail[quality];
  const [detailed, setDetailed] = useState(isBoss);
  const torsoColor = profile.roleGear.outfit?.jerkin ?? npc.color;
  const pantsColor = profile.roleGear.outfit?.trousers ?? "#3c404a";
  const skinColor = profile.roleGear.skinHex ?? SKIN_COLORS[profile.appearance.skin];
  const impostorEntry = useRef<NpcImpostorEntry>({
    x: npc.x,
    y: npc.elevation ?? 0,
    z: npc.z,
    skin: skinColor,
    torso: torsoColor,
    legs: pantsColor,
    visible: false,
  });
  useEffect(() => {
    const entry = impostorEntry.current;
    entry.skin = skinColor;
    entry.torso = torsoColor;
    entry.legs = pantsColor;
  }, [skinColor, torsoColor, pantsColor]);
  useEffect(() => {
    if (isMonster) return;
    impostorRegistry.set(npc.id, impostorEntry.current);
    return () => {
      impostorRegistry.delete(npc.id);
    };
  }, [npc.id, isMonster]);

  useFrame((state, dt) => {
    const current = connection.npcById(npc.id);
    if (!root.current || !current) return;
    if (current.health <= 0) {
      if (isMonster) {
        if (monsterDeadAt.current === null) monsterDeadAt.current = performance.now();
        root.current.rotation.order = "XYZ";
        root.current.rotation.x = 0;
        root.current.position.set(current.x, current.elevation ?? 0, current.z);
        root.current.visible = performance.now() - monsterDeadAt.current < FALLEN_MS;
        const label = labels.get(npc.id);
        if (label) label.hidden = true;
        return;
      }
      impostorEntry.current.visible = false;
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
    if (monsterDeadAt.current !== null) {
      monsterDeadAt.current = null;
      root.current.visible = true;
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
    const farThreshold = isBoss ? 140 : 65;
    syncFrustum(camera);
    // Far-away NPCs only need coarse position updates every 4th frame: zero wasted CPU.
    if (!detailed && distSq > farThreshold * farThreshold) {
      if ((++farFrame.current & 3) !== 0) return;
      const px = bed?.x ?? current.x, py = bed?.y ?? base, pz = bed?.z ?? current.z;
      root.current.position.set(px, py, pz);
      root.current.rotation.set(pitch, bed ? 0 : current.facing, 0);
      if (!isMonster) {
        const entry = impostorEntry.current;
        entry.x = px;
        entry.y = py;
        entry.z = pz;
        entry.visible = !sleeping && isSphereVisible(px, py + 0.9, pz, 2.2);
      }
      const label = labels.get(npc.id);
      if (label && !label.hidden) label.hidden = true;
      return;
    }

    const planarDistance = Math.sqrt(distSq);
    const shouldDetail = planarDistance <= detailRange + (detailed ? 10 : 0);
    if (shouldDetail && !detailed) {
      if (isBoss) {
        setDetailed(true);
      } else {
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
      }
    } else if (!shouldDetail && detailed) {
      setDetailed(false);
    }

    // Smooth movement interpolation without frame jitter
    if (bed) root.current.position.set(bed.x, bed.y, bed.z);
    else {
      root.current.position.y += (base - root.current.position.y) * (1 - Math.exp(-dt * 12));
      settle(root.current.position, glide.current, current, 0.12, dt);
    }
    root.current.rotation.x = pitch;

    // Smooth facing yaw rotation to prevent abrupt angular velocity spikes
    const turn = current.facing - root.current.rotation.y;
    root.current.rotation.y = bed ? 0 : root.current.rotation.y +
      Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 10));

    if (!isMonster) {
      const entry = impostorEntry.current;
      entry.x = root.current.position.x;
      entry.y = root.current.position.y;
      entry.z = root.current.position.z;
      entry.visible = !detailed && isSphereVisible(entry.x, entry.y + 0.9, entry.z, 2.2);
    }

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
      if (current.arenaActivity === "drinking") {
        if (residentPose.recovery !== "drinking") drinkSince.current = performance.now();
        residentPose.drink = (performance.now() - drinkSince.current) / DRINK_MS;
      }
      residentPose.recovery = current.arenaActivity === "bandaging" || current.arenaActivity === "drinking" ? current.arenaActivity : undefined;

      const canWork = !reduced && !sitting && !sleeping && !isMoving && !fleeing && !fighting && !attacking;
      const craft = canWork ? handWork.find(([activity]) => activity.test(current.activity)) : undefined;
      residentPose.cropWork = craft
        ? { action: craft[1], amount: craft[2] + (craft[3] - craft[2]) * (0.5 - 0.5 * Math.cos((state.clock.elapsedTime + npc.x) * craft[4])) }
        : undefined;
      const merry = canWork && /^(Dancing|Singing) /.exec(current.activity)?.[1];
      if (merry) residentPose.cheer = 0.45 + 0.35 * Math.sin(state.clock.elapsedTime * (merry === "Dancing" ? 7 : 2.5));
      if (merry === "Dancing") root.current.position.y = base + Math.abs(Math.sin(state.clock.elapsedTime * 7)) * 0.07;
      if (juggling.current) {
        juggling.current.visible = canWork && current.activity === "Juggling";
        juggling.current.children.forEach((ball, i) => {
          const t = (state.clock.elapsedTime * 1.1 + i / 3) % 1;
          ball.position.set(Math.cos(t * Math.PI * 2) * 0.24, 1.25 + Math.sin(t * Math.PI) * 0.95, 0.4);
        });
      }
      if (load.current) {
        load.current.visible = !!current.carrying;
        if (current.carrying) load.current.geometry = loadGeometry(current.carrying);
      }
      const isWorking = canWork && workAction.test(current.activity);
      const workCycle = isWorking && ((state.clock.elapsedTime + (npc.x * 0.7 + npc.z * 0.3)) % 4.2 < 2.4);

      if (current.health < prevHealth.current && current.health > 0) {
        hitUntil.current = performance.now() + 340;
      }
      prevHealth.current = current.health;
      const isHit = performance.now() < hitUntil.current;
      if (isMonster) {
        const anim = monsterAnimRef.current;
        if (isMoving !== anim.moving) {
          anim.moving = isMoving;
          setMonsterMoving(isMoving);
        }
        if (attacking !== anim.attacking) {
          anim.attacking = attacking;
          setMonsterAttacking(attacking);
        }
        if (isHit !== anim.hit) {
          anim.hit = isHit;
          setMonsterHit(isHit);
        }
      } else {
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
    }

    const label = labels.get(npc.id);
    if (label) {
      const speaking = Boolean(current.saying && !isMonster);
      const baseMaxDist = sitting ? 9 : isBoss ? 28 : isMonster ? 24 : 38;
      const maxLabelDist = speaking ? Math.max(baseMaxDist, 15) : baseMaxDist;
      if (planarDistance > maxLabelDist) {
        if (!label.hidden) label.hidden = true;
      } else {
        const labelOffset = sitting
          ? 1.5
          : sleeping
            ? 1
            : npc.race === "deo"
              ? 5.6 * (npc.scale ?? 1)
              : npc.race === "dragon"
                ? 4.4 * (npc.scale ?? 1)
                : npc.race === "orc"
                  ? 2.9 * (npc.scale ?? 1)
                  : npc.race === "goblin"
                    ? 1.9 * (npc.scale ?? 1)
                    : 2.35;
        point.current.set(current.x, ground + labelOffset, current.z).project(camera);
        const hidden = Math.abs(point.current.z) > 1 || Math.abs(point.current.x) > 1.1;
        label.hidden = hidden;
        if (!hidden) {
          const half = size.width > 1024 ? PLATE.half : 0;
          const sx = Math.max(half, Math.min(size.width - half, ((point.current.x + 1) * size.width) / 2));
          const besideHud = half > 0 && (sx - half < PLATE.left || sx + half > size.width - PLATE.right);
          const sy = Math.max(besideHud ? PLATE.below : 0, ((1 - point.current.y) * size.height) / 2);
          label.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-100%)`;
        }
      }
    }
  }, -45);

  return (
    <>
      <group ref={root} position={[npc.x, 0, npc.z]}>
        {isMonster ? (
          detailed ? (
            <MonsterCreature
              npc={npc}
              moving={monsterMoving}
              attacking={monsterAttacking}
              hit={monsterHit}
              dead={npc.health <= 0}
              reduced={reduced}
            />
          ) : null
        ) : detailed ? <Avatar
          appearance={profile.appearance}
          equipment={arenaDressed ? EMPTY_PUBLIC_EQUIPMENT : profile.equipment}
          roleGear={arenaDressed ? arenaGear : profile.roleGear}
          animation={animation}
          npcPose={pose}
          sleeping={resting}
        /> : null}
        {detailed && !isMonster && <mesh ref={load} visible={false} geometry={loadGeometry(npc.carrying ?? "wood")} material={coatMaterial()} castShadow dispose={null} />}
        {detailed && npc.job === "fool" && <group ref={juggling} visible={false} dispose={null}>
          {BALLS.map((material) => <mesh key={material.uuid} geometry={BALL} material={material} />)}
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
  return <><NpcImpostors /><GameAnimals connection={connection} reduced={reduced} />{npcs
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
    ))}</>;
});
