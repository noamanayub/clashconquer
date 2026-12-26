import { useEffect, useMemo, useRef } from "react";
import { Group, Vector3 } from "three";
import { useFrame } from "@react-three/fiber";
import { clamp01, lerp, type CreatureProps, useHitAndDeath } from "./kit";
import { Deo, type DeoMood } from "../intro/deo";

/** full detail inside this many metres of the camera, a quarter of the triangles beyond */
const NEAR = 18;
const _here = new Vector3();

/** The giant of the opening story, four metres of basalt, and his two smaller kin. */
export function DeoCreature({ npc, moving, attacking, hit, dead, reduced }: CreatureProps) {
  const rootRef = useRef<Group>(null);
  const deo = useMemo(() => new Deo(npc.id.endsWith("kin-1") ? "ember" : npc.id.endsWith("kin-2") ? "cinder" : "lord"), [npc.id]);
  const life = useHitAndDeath(hit, dead, reduced);
  const scale = npc.scale ?? 1;

  useEffect(() => {
    return () => {
      deo.dispose();
    };
  }, [deo]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    life.step(dt);

    const mood: DeoMood = dead
      ? "fall"
      : attacking && !reduced
        ? "roar"
        : moving && npc.fightingPlayer && !reduced
          ? "charge"
          : moving
            ? "prowl"
            : "still";

    const speed = dead ? 0 : moving ? (reduced ? 1.1 : npc.fightingPlayer ? 5.2 : 2.6) : 0;
    const aliveLit = lerp(1, 0.14, clamp01(life.deadT.current));
    const lit = aliveLit + life.hitFlash.current * 1.9;
    deo.update(reduced ? dt * 0.45 : dt, state.clock.elapsedTime, mood, speed, lit);

    if (rootRef.current) {
      deo.detail(rootRef.current.getWorldPosition(_here).distanceToSquared(state.camera.position) < NEAR * NEAR);
      const collapse = life.deadT.current;
      const eased = collapse * collapse;
      rootRef.current.rotation.x = eased * 1.25;
      rootRef.current.position.y = -eased * 0.55 * scale;
    }
  });

  return (
    <group ref={rootRef} scale={scale}>
      <primitive object={deo.root} />
    </group>
  );
}
