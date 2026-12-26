import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, CylinderGeometry, Euler, Group, Mesh, MeshBasicMaterial, SkinnedMesh, Sphere, SphereGeometry, Vector3 } from "three";
import { EYE, HEAD, HEAD_SIZE, type Crown } from "./dragon-model";
import { DragonRig, type DragonAct } from "./dragon-motion";
import { dragonModel, dragonNow, type DragonModel } from "./dragon-orders";
import { eyeMaterial, fireMaterial, hideMaterial, hornMaterial, webMaterial, type Coat } from "./dragon-skin";
import { applyEmissiveFlash, seedFromId, useHitAndDeath, type CreatureProps } from "./kit";

interface Breed { crown: Crown; age: number; coat: Coat }
const BREEDS: Record<string, Breed> = {
  // old blood: near black over oxblood, a bone belly, raked with scars, one horn snapped
  elder: { crown: "broken", age: 1, coat: { back: "#141012", flank: "#3c1512", belly: "#857258", mark: "#0c0a0c", horn: "#7d7468", web: "#331413", glow: "#ff5a0e", eye: "#ffb12a", pattern: [0.25, 0, 0.7, 1], shine: 0.46 } },
  // ash and bone, barred like a cat
  "wyrm-1": { crown: "swept", age: 0.35, coat: { back: "#343336", flank: "#64605b", belly: "#a0988a", mark: "#1b1a1e", horn: "#aaa292", web: "#4c423f", glow: "#ff6a30", eye: "#9fd0e6", pattern: [0.92, 0, 0.35, 0.15], shine: 0.55 } },
  // rust and ochre, blotched with soot
  "wyrm-2": { crown: "ram", age: 0.2, coat: { back: "#5e2c12", flank: "#8a4d1e", belly: "#ad9060", mark: "#22120c", horn: "#b99f78", web: "#653217", glow: "#ff7b14", eye: "#ffe04a", pattern: [0, 0.92, 0.2, 0.1], shine: 0.5 } },
  // bronze green, with a copper mask down the back
  "wyrm-3": { crown: "crest", age: 0.5, coat: { back: "#182e27", flank: "#2b4a39", belly: "#857f55", mark: "#8a3d1c", horn: "#6b5138", web: "#4d3219", glow: "#ff9b1f", eye: "#ffc23b", pattern: [0.2, 0.25, 0.85, 0.3], shine: 0.44 } },
};
const breedOf = (id: string) => BREEDS[Object.keys(BREEDS).find((key) => id.includes(key)) ?? Object.keys(BREEDS)[seedFromId(id) % 4]!]!;

/** full detail inside this many metres of the camera, a quarter of the triangles beyond */
const NEAR = 24, EYEBALL = 0.047;
const BOUNDS = new Sphere(new Vector3(0, 1.9, -0.6), 5.4), GLOW = new Color(), _here = new Vector3(), _turn = new Euler();
let small: { eyes: SphereGeometry[]; throat: SphereGeometry; jet: CylinderGeometry } | null = null;
/** eyeballs, the glow in the throat and the jet of fire, in the space of the skull */
function smallParts() {
  if (small) return small;
  const eyes = [1, -1].map((side) => {
    const g = new SphereGeometry(EYEBALL, 18, 14), p = g.getAttribute("position"), uv = g.getAttribute("uv"), out = new Vector3(side * 0.85, 0.1, 0.52).normalize(), up = new Vector3(0, 1, 0.12).addScaledVector(out, -0.16).normalize(), across = new Vector3().crossVectors(up, out), v = new Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).divideScalar(EYEBALL); const back = v.dot(out) < 0 ? 9 : 1; uv.setXY(i, v.dot(across) * back, v.dot(up) * back); }
    return g.translate((EYE[0] - 0.008) * side, EYE[1], EYE[2]);
  });
  const jet = new CylinderGeometry(0.78, 0.05, 4.8, 20, 10, true).translate(0, 2.3, 0).rotateX(Math.PI / 2 + 0.1).translate(0, -0.05, 0.5);
  return (small = { eyes, throat: new SphereGeometry(0.075, 10, 8).scale(1, 0.55, 1.2).translate(0, -0.01, 0.2), jet });
}

export function DragonCreature(props: CreatureProps) {
  const breed = breedOf(props.npc.id), { crown } = breed, [, seen] = useState<DragonModel | null>(null), model = dragonNow(crown);
  useEffect(() => {
    let here = true;
    if (!dragonNow(crown)) void dragonModel(crown).then((made) => { if (here) seen(made); });
    return () => { here = false; };
  }, [crown]);
  return model && <Beast {...props} breed={breed} model={model} />;
}
/** One dragon: three skinned meshes on bones of its own, geometry and textures shared with the others. */
function Beast({ npc, moving, attacking, hit, dead, reduced, breed, model }: CreatureProps & { breed: Breed; model: DragonModel }) {
  const root = useRef<Group>(null), scale = npc.scale ?? 1, life = useHitAndDeath(hit, dead, reduced);
  const it = useMemo(() => {
    const { coat, age } = breed, rig = new DragonRig(), body = new Group(), parts = smallParts(),
      mats = { hide: hideMaterial(coat), horn: hornMaterial(coat), web: webMaterial(coat, age), eye: eyeMaterial(coat), throat: new MeshBasicMaterial({ toneMapped: false }), fire: fireMaterial() };
    body.add(rig.bones[0]!);
    const skins = (["hide", "horn", "web"] as const).map((name) => {
      const mesh = new SkinnedMesh(model[name].near, mats[name]);
      mesh.name = name;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.boundingSphere = BOUNDS;
      mesh.bind(rig.skeleton);
      body.add(mesh);
      return mesh;
    });
    const face = new Group(), jet = new Mesh(parts.jet, mats.fire);
    face.scale.setScalar(HEAD_SIZE);
    face.add(...parts.eyes.map((g) => new Mesh(g, mats.eye)), new Mesh(parts.throat, mats.throat), jet);
    rig.bones[HEAD]!.add(face);
    return { body, rig, mats, skins, jet, model, glow: new Color(coat.glow) };
  }, [breed, model]);
  useEffect(() => () => { Object.values(it.mats).forEach((m) => m.dispose()); it.rig.skeleton.dispose(); }, [it]);

  const st = useRef<{ act: DragonAct; last: Vector3; yaw: number; near: boolean } | null>(null);
  st.current ??= { act: { moving, attacking, dead, hit: 0, travel: 0, turn: 0, dt: 0, time: 0, motion: 1 }, last: new Vector3(NaN), yaw: 0, near: true };
  const offset = useMemo(() => (seedFromId(npc.id) % 1000) * 0.05, [npc.id]);

  useFrame(({ clock, camera }, delta) => {
    const group = root.current, m = st.current;
    if (!group || !m) return;
    const dt = Math.min(delta, 0.05), { act } = m, { rig, mats, skins } = it;
    life.step(dt);
    const flash = life.hitFlash.current;
    applyEmissiveFlash(mats.hide, "#000000", 0, flash * 0.35, 0);

    group.getWorldPosition(_here);
    const yaw = _turn.setFromRotationMatrix(group.matrixWorld, "YXZ").y, fresh = Number.isNaN(m.last.x), travel = fresh ? 0 : Math.hypot(_here.x - m.last.x, _here.z - m.last.z) / scale, turn = fresh ? 0 : Math.atan2(Math.sin(yaw - m.yaw), Math.cos(yaw - m.yaw));
    m.last.copy(_here); m.yaw = yaw;
    act.moving = moving; act.attacking = attacking; act.dead = dead; act.hit = flash;
    act.travel = travel > 1 ? 0 : travel; // set down somewhere else
    act.turn = turn; act.dt = reduced && dead ? 1 : dt; act.time = clock.elapsedTime + offset; act.motion = reduced ? 0.2 : 1;
    rig.pose(act);

    // embers deep in the throat, and the fire itself
    GLOW.copy(it.glow).multiplyScalar((dead ? 0.05 : 0.7 + 0.25 * Math.sin(act.time * 1.45)) + rig.fire * 4);
    mats.throat.color.copy(GLOW);
    it.jet.visible = rig.fire > 0.02;
    mats.fire.uniforms.uTime!.value = act.time; mats.fire.uniforms.uFire!.value = rig.fire;

    const near = _here.distanceToSquared(camera.position) < (m.near ? (NEAR + 3) ** 2 : NEAR ** 2) * scale * scale;
    if (near !== m.near) {
      m.near = near;
      for (const mesh of skins) mesh.geometry = it.model[mesh.name as "hide"][near ? "near" : "far"];
    }
  });
  return <group ref={root} scale={scale}><primitive object={it.body} dispose={null} /></group>;
}
