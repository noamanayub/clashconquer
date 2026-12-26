import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { CylinderGeometry, Group, Vector3, type Mesh } from "three";
import { GAME_ANIMALS } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { npcRenderTime } from "./NpcCombat";
import { animalParts, coatMaterial } from "./wild-game";
import { npcMats } from "./npc-gear";

const ARROW = new CylinderGeometry(0.008, 0.008, 0.7, 5).rotateX(Math.PI / 2);
const from = new Vector3(), to = new Vector3();

/** One animal of the hunting grounds, placed by the server. */
function Animal({ id, species, connection, reduced }: (typeof GAME_ANIMALS)[number] & { connection: RealmConnection; reduced: boolean }) {
  const root = useRef<Group>(null), tilt = useRef<Group>(null), head = useRef<Mesh>(null), arrow = useRef<Mesh>(null), legs = useRef<(Mesh | null)[]>([]);
  const step = useRef(0), seen = useRef(false);
  const geo = animalParts()[species], coat = coatMaterial(), deer = species === "deer";
  useFrame((state, dt) => {
    const animal = connection.latest?.civic?.game?.find((entry) => entry.id === id), group = root.current;
    if (!group || !tilt.current || !head.current || !arrow.current) return;
    group.visible = !!animal;
    arrow.current.visible = false;
    if (!animal) { seen.current = false; return; }
    if (!seen.current) { group.position.set(animal.x, 0, animal.z); group.rotation.y = animal.facing; tilt.current.rotation.z = animal.state === "down" ? Math.PI / 2 : 0; }
    seen.current = true;
    const ease = 1 - Math.exp(-dt * 6), dx = (animal.x - group.position.x) * ease, dz = (animal.z - group.position.z) * ease;
    group.position.x += dx; group.position.z += dz;
    const turn = animal.facing - group.rotation.y;
    group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease;
    const speed = dt > 0 ? Math.hypot(dx, dz) / dt : 0, down = animal.state === "down", bolting = animal.state === "bolting", moving = !down && speed > 0.08;
    // it lies down on its side; nothing more
    tilt.current.rotation.z += ((down ? Math.PI / 2 : 0) - tilt.current.rotation.z) * (1 - Math.exp(-dt * 5));
    const lying = Math.sin(tilt.current.rotation.z);
    step.current += dt * (deer ? 4 + speed * 1.5 : 7 + speed * 2);
    const hop = moving && !reduced && (bolting || !deer) ? Math.abs(Math.sin(step.current)) * (deer ? 0.16 : 0.09) : 0;
    tilt.current.position.y = lying * geo.belly + hop;
    const graze = animal.state === "grazing" && !animal.arrow ? 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 0.5 + group.id) : 0;
    const bow = down ? 0.5 : deer ? graze * 1.75 : graze * 0.5;
    head.current.rotation.x += (bow - head.current.rotation.x) * (1 - Math.exp(-dt * 3));
    const swing = moving && !reduced ? Math.min(0.7, 0.25 + speed * 0.08) : 0;
    legs.current.forEach((leg, i) => {
      if (leg) leg.rotation.x = down ? (i < 2 ? 0.5 : -0.5) : swing * Math.sin(step.current + (bolting ? (i < 2 ? 0 : Math.PI) : (i === 0 || i === 3 ? 0 : Math.PI)));
    });
    if (animal.arrow) {
      const { x, z, startedAt, impactAt } = animal.arrow, t = (npcRenderTime(connection) - startedAt) / Math.max(1, impactAt - startedAt);
      if (t > 0 && t < 1) {
        from.set(x, 1.4, z); to.set(animal.x, deer ? 0.95 : 0.2, animal.z);
        arrow.current.visible = true;
        arrow.current.position.lerpVectors(from, to, t);
        arrow.current.position.y += Math.sin(t * Math.PI) * 0.35;
        arrow.current.lookAt(to);
      }
    }
  });
  return <>
    <group ref={root} visible={false} dispose={null}>
      <group ref={tilt} scale={deer ? 1 : 1.15}>
        <mesh geometry={geo.body} material={coat} castShadow />
        <mesh ref={head} geometry={geo.head} material={coat} position={geo.neck} castShadow />
        {geo.hips.map((hip, i) => <mesh key={i} ref={(leg) => { legs.current[i] = leg; }} geometry={geo.leg} material={coat} position={hip} castShadow />)}
      </group>
    </group>
    <mesh ref={arrow} visible={false} geometry={ARROW} material={npcMats().rusticWood} dispose={null} />
  </>;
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
