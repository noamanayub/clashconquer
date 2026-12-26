import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { CylinderGeometry, Group, Vector3, type Mesh } from "three";
import { GAME_ANIMALS } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { Beast } from "./animals/beast";
import type { Drive } from "./animals/rig";
import { npcRenderTime } from "./NpcCombat";
import { npcMats } from "./npc-gear";

const ARROW = new CylinderGeometry(0.008, 0.008, 0.7, 5).rotateX(Math.PI / 2);
const from = new Vector3(), to = new Vector3();

/** One animal of the hunting grounds, placed by the server. */
function Animal({ id, species, connection, reduced }: (typeof GAME_ANIMALS)[number] & { connection: RealmConnection; reduced: boolean }) {
  const root = useRef<Group>(null), arrow = useRef<Mesh>(null), deer = species === "deer";
  const beast = useMemo(() => new Beast(deer ? "doe" : "rabbit", 0), [deer]);
  const drive = useRef<Drive>({ x: 0, z: 0, yaw: 0, scale: 1, doing: "stand", gaze: 0, watching: false, dt: 0, time: 0, motion: 1 }), seen = useRef(false), pace = useRef(0);
  useEffect(() => { root.current!.add(beast.body); return () => beast.dispose(); }, [beast]);
  useFrame(({ clock, camera }, delta) => {
    const animal = connection.latest?.civic?.game?.find((entry) => entry.id === id), d = drive.current;
    if (!arrow.current) return;
    arrow.current.visible = false;
    if (!animal) { seen.current = false; beast.body.visible = false; return; }
    const dt = Math.min(delta, 0.05), jump = !seen.current || Math.hypot(animal.x - d.x, animal.z - d.z) > 8, ease = 1 - Math.exp(-dt * 6);
    if (jump) { d.x = animal.x; d.z = animal.z; d.yaw = animal.facing; seen.current = true; }
    const dx = (animal.x - d.x) * ease, dz = (animal.z - d.z) * ease, turn = animal.facing - d.yaw;
    d.x += dx; d.z += dz; d.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease;
    pace.current += ((dt > 0 ? Math.hypot(dx, dz) / dt : 0) - pace.current) * ease;
    // it crops the grass, looks up for a while, and goes on
    const time = clock.elapsedTime + d.scale + id.length * 3 + id.charCodeAt(id.length - 1) * 5;
    d.doing = animal.state === "down" ? "down" : animal.state !== "grazing" || pace.current > 0.12 ? "stand" : animal.arrow || Math.sin(time * 0.45) < -0.45 ? "look" : "graze";
    d.dt = dt; d.time = time; d.motion = reduced ? 0.15 : 1;
    beast.update(d, Math.hypot(d.x - camera.position.x, d.z - camera.position.z, camera.position.y));
    if (animal.arrow) {
      const { x, z, startedAt, impactAt } = animal.arrow, t = (npcRenderTime(connection) - startedAt) / Math.max(1, impactAt - startedAt);
      if (t > 0 && t < 1) {
        from.set(x, 1.4, z); to.set(animal.x, deer ? 0.85 : 0.16, animal.z);
        arrow.current.visible = true;
        arrow.current.position.lerpVectors(from, to, t);
        arrow.current.position.y += Math.sin(t * Math.PI) * 0.35;
        arrow.current.lookAt(to);
      }
    }
  });
  return <group ref={root}>
    <mesh ref={arrow} visible={false} geometry={ARROW} material={npcMats().rusticWood} dispose={null} />
  </group>;
}

/** Mounted only while a hunting ground is in sight. */
export default function GameAnimals({ connection, reduced }: { connection: RealmConnection; reduced: boolean }) {
  const [near, setNear] = useState(false), checked = useRef(0);
  useFrame(({ clock }) => {
    if (clock.elapsedTime - checked.current < 0.5) return;
    checked.current = clock.elapsedTime;
    setNear(!!connection.latest?.civic?.game?.length);
  });
  return near ? GAME_ANIMALS.map((animal) => <Animal key={animal.id} {...animal} connection={connection} reduced={reduced} />) : null;
}
