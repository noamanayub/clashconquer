import { memo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { MathUtils, Vector3, type Group } from "three";
import { BLACKGLASS_BED_BY_ID } from "@clash/shared";
import type { PublicPlayer } from "@clash/shared/multiplayer";
import type { MotionAnimation } from "@clash/shared/motion";
import type { RealmConnection } from "../network/connection";
import Avatar from "./Avatar";

function RemotePlayer({
  player,
  connection,
  labels,
}: {
  player: PublicPlayer;
  connection: RealmConnection;
  labels: Map<string, HTMLDivElement>;
}) {
  const group = useRef<Group>(null),
    point = useRef(new Vector3()),
    sleeping = useRef(false),
    prevHp = useRef(player.hp),
    hitUntil = useRef(0);
  const [animation, setAnimation] = useState<MotionAnimation>("Idle");
  const { camera, size } = useThree();
  useFrame((_, delta) => {
    const frames = connection.frames;
    if (!group.current || !frames.length) return;
    const at = performance.now() - 100;
    let before = frames[0],
      after = frames[frames.length - 1];
    for (const frame of frames) {
      if (frame.receivedAt <= at) before = frame;
      if (frame.receivedAt >= at) {
        after = frame;
        break;
      }
    }
    const a = before.snapshot.players.find((p) => p.id === player.id),
      b = after.snapshot.players.find((p) => p.id === player.id) ?? a;
    if (!a || !b) return;
    const t = MathUtils.clamp(
      (at - before.receivedAt) /
        Math.max(1, after.receivedAt - before.receivedAt),
      0,
      1,
    );
    const x = MathUtils.lerp(a.x, b.x, t),
      y = MathUtils.lerp(a.y, b.y, t),
      z = MathUtils.lerp(a.z, b.z, t);
    const bed = b.restingBedId ? BLACKGLASS_BED_BY_ID.get(b.restingBedId) : undefined;
    sleeping.current = !!bed;
    if (bed) {
      const pose = bed.sleepPose;
      group.current.position.set(pose.x, pose.y, pose.z);
      group.current.rotation.set(pose.pitch, 0, 0);
    } else {
      group.current.position.set(x, y - 0.9, z);
      group.current.rotation.x = 0;
      const facing = a.facing + Math.atan2(Math.sin(b.facing - a.facing), Math.cos(b.facing - a.facing)) * t;
      const turn = facing - group.current.rotation.y;
      group.current.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-delta * 12));
    }
    if (b.hp < prevHp.current && b.hp > 0) hitUntil.current = performance.now() + 340;
    prevHp.current = b.hp;
    const isHit = performance.now() < hitUntil.current;
    const speed = Math.hypot(b.x - a.x, b.z - a.z);
    const resolvedAnim = b.hp <= 0 ? "KO" : isHit ? "Hit" : b.animation === "Idle" && speed > 0.05 ? "Walk" : b.animation;
    if (b.hp <= 0 && !bed) {
      group.current.rotation.x = MathUtils.lerp(group.current.rotation.x, -Math.PI / 2, 1 - Math.exp(-delta * 9));
      group.current.position.y = y - 0.72;
    }
    if (animation !== resolvedAnim) setAnimation(resolvedAnim);
    const label = labels.get(player.id);
    if (label) {
      if (bed) point.current.set(bed.x, bed.sleepPose.y + 0.7, bed.z);
      else point.current.set(x, y + 1.25, z);
      point.current.project(camera);
      label.hidden = point.current.z > 1 || point.current.z < -1;
      label.style.transform = `translate(${((point.current.x + 1) * size.width) / 2}px,${((1 - point.current.y) * size.height) / 2}px) translate(-50%,-100%)`;
    }
  }, -50);
  return (
    <group ref={group}>
      <Avatar
        appearance={player.appearance}
        equipment={player.equipment}
        animation={animation}
        sleeping={sleeping}
      />
    </group>
  );
}
export default memo(function RemotePlayers({
  players,
  connection,
  labels,
}: {
  players: PublicPlayer[];
  connection: RealmConnection;
  labels: Map<string, HTMLDivElement>;
}) {
  return players
    .filter((p) => p.id !== connection.userId)
    .map((player) => (
      <RemotePlayer
        key={player.id}
        player={player}
        connection={connection}
        labels={labels}
      />
    ));
});
