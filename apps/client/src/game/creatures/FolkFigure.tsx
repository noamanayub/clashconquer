import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, MeshStandardMaterial, SkinnedMesh, Sphere, Vector3 } from "three";
import { startTopple, topple, type Topple } from "../topple";
import { folkBones, type FolkModel, type Slot } from "./folk-model";
import { folkState, poseFolk, type Act, type Style } from "./folk-motion";
import { applyEmissiveFlash, seedFromId, useHitAndDeath, type CreatureProps } from "./kit";
import { hideMaterial, stuffMaterials } from "./skin";

/** full detail inside this many metres of the camera, a quarter of the triangles beyond */
const NEAR = 11;
const _here = new Vector3();

interface FigureProps extends CreatureProps { model: FolkModel; style: Style; skin: string; relief: number; glow?: string }

/** One goblin or orc: a shared model on bones of its own. +x of the model is the weapon hand, so it is drawn mirrored. */
export function FolkFigure({ npc, moving, attacking, hit, dead, reduced, model, style, skin, relief, glow }: FigureProps) {
  const root = useRef<Group>(null), fall = useRef<Topple | null>(null), scale = npc.scale ?? 1;
  const life = useHitAndDeath(hit, dead, reduced);
  const rig = useMemo(() => {
    const { bones, skeleton } = folkBones(model), body = new Group(), hide = hideMaterial(skin, relief), shine = glow ? new MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 1.4, roughness: 0.25, vertexColors: true }) : null,
      size = new Sphere(new Vector3(0, model.joints[2]![1] * 0.6, 0), model.joints[2]![1] * 1.5);
    body.add(bones[0]!);
    const meshes = (Object.keys(model.near) as Slot[]).map((slot) => {
      const mesh = new SkinnedMesh(model.near[slot]!, slot === "skin" ? hide : slot === "glow" ? shine! : stuffMaterials()[slot]);
      mesh.name = slot;
      // eyes, teeth and claws are lost inside the body's own shadow
      mesh.castShadow = slot !== "gloss" && slot !== "glow";
      mesh.receiveShadow = true;
      mesh.boundingSphere = size;
      body.add(mesh);
      mesh.bind(skeleton);
      return mesh;
    });
    return { body, bones, skeleton, meshes, hide, shine };
  }, [model, skin, relief, glow]);
  useEffect(() => () => { rig.hide.dispose(); rig.shine?.dispose(); rig.skeleton.dispose(); }, [rig]);

  const st = useRef<{ s: ReturnType<typeof folkState>; act: Act; last: Vector3; close: boolean } | null>(null);
  st.current ??= { s: folkState(), act: { moving, attacking, dead: 0, hit: 0, travel: 0, dt: 0, time: 0, motion: 1 }, last: new Vector3(NaN), close: true };
  const offset = useMemo(() => (seedFromId(npc.id) % 1000) * 0.05, [npc.id]);

  useFrame(({ clock, camera }, delta) => {
    const group = root.current, m = st.current;
    if (!group || !m) return;
    const dt = Math.min(delta, 0.05), { act } = m;
    life.step(dt);
    applyEmissiveFlash(rig.hide, "#000000", 0, life.hitFlash.current * 0.35, 0);

    if (dead) topple((fall.current ??= startTopple()), reduced ? 1 : dt);
    else fall.current = null;
    // over backward: a rod hinged at the heels, resting on its back
    const angle = fall.current?.angle ?? 0;
    group.rotation.x = -angle;
    group.position.y = Math.sin(angle) * 0.13 * model.build.girth * model.build.shape.chest[2] * scale;

    group.getWorldPosition(_here);
    const travel = Number.isNaN(m.last.x) ? 0 : Math.hypot(_here.x - m.last.x, _here.z - m.last.z) / scale;
    m.last.copy(_here);
    act.moving = moving; act.attacking = attacking; act.dt = dt; act.motion = reduced ? 0.2 : 1; act.hit = life.hitFlash.current;
    act.dead = fall.current ? Math.min(1, fall.current.time / 0.4) : 0;
    act.travel = travel > 1 ? 0 : travel; // set down somewhere else
    act.time = clock.elapsedTime + offset;
    poseFolk(rig.bones, model, style, m.s, act);
    if (rig.shine) rig.shine.emissiveIntensity = (1.2 + Math.sin(act.time * 3) * 0.25 * act.motion + (attacking ? 1.4 : 0)) * (1 - act.dead);

    const away = _here.distanceToSquared(camera.position), close = away < (m.close ? (NEAR + 2) ** 2 : NEAR ** 2);
    if (close !== m.close) {
      m.close = close;
      const list = close ? model.near : model.far;
      for (const mesh of rig.meshes) mesh.geometry = list[mesh.name as Slot]!;
    }
  });
  return <group ref={root} scale={[-scale, scale, scale]}><primitive object={rig.body} dispose={null} /></group>;
}
