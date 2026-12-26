import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Material, MeshStandardMaterial, Quaternion, SkinnedMesh, Sphere, SphereGeometry, TorusGeometry, Vector3, type Bone, type Group, type Mesh } from "three";
import { SKIN_COLORS, type PublicEquippedItems } from "@clash/shared";
import Avatar, { avatarMaterials, type AnimationName, type NpcAvatarPose } from "../Avatar";
import { kameezBody, type BodyMat } from "../avatar-body";
import { merged } from "../avatar-geo";
import { cinematicSky } from "../cinematic";
import type { OutfitPalette, RoleGear } from "../npc-gear";
import { neckGeometry } from "../avatar-head";
import { fitted, type BodyShape } from "../body-shape";
import { playerLook } from "../face-looks";
import { clothMaterial } from "../outfits";
import { playerBody, type AvatarLook } from "../player-look";
import { applyPose, giveBack, keep, rigOf, wearSword, type Rig } from "./poses";

/**
 * Whole-body poses the story keys by hand; `t` runs 0..1 except for "flight", where it is seconds.
 * slide: the ground goes, onto the seat and down a slope, ending as getup begins. getup: on the back, then side, elbow, knee, standing. flight: pulled through the air by the chest. sidejump: a low sideways leap, no flip.
 * take: right hand to a sword on its stand and lifts it. sheathe: over the shoulder and home on the back.
 */
export type PoseName = "slide" | "getup" | "flight" | "sidejump" | "take" | "sheathe";
/** What the director moves. The component below fills in the rest. */
export interface Actor { group: Group | null; play: (animation: AnimationName) => void; gaze: [yaw: number, pitch: number]; /** both hands forward to a table top, then lifted to the chest */ reach: [out: number, lift: number]; bones: Bone[]; pose: PoseName | null; t: number; /** +1 or -1: which way a sidejump goes, seen from the hero */ side: number; sword: "none" | "hand" | "back" }
export const newActor = (): Actor => ({ group: null, play: () => {}, gaze: [0, 0], reach: [0, 0], bones: [], pose: null, t: 0, side: 1, sword: "back" });

const smooth = (k: number) => { const c = Math.min(1, k); return c * c * (3 - 2 * c); };
const PANEL = 15, ROUND = 2 * PANEL + 1, ROWS = 8, HIP = 0.135;
/** The skirt of a kameez: a front and a back panel, slit at the sides, hung from the hips. A thigh lifts the panel it pushes against; the other hangs, and lies on the ground where he kneels or lies. */
class Kameez {
  readonly geometry = new BufferGeometry();
  private readonly at = new Float32Array((ROUND + 1) * ROWS * 3);
  private readonly down = [new Vector3(), new Vector3()] as const;
  private readonly up = new Vector3();
  private readonly turn = new Quaternion();
  constructor(private readonly long: number, private readonly shape: BodyShape) {
    const index: number[] = [], uv: number[] = [];
    for (let r = 1; r < ROWS; r++) for (let i = 0; i < ROUND; i++) if (i !== PANEL) { const a = (r - 1) * (ROUND + 1) + i, b = a + ROUND + 1; index.push(a, a + 1, b, a + 1, b + 1, b); }
    this.geometry.setAttribute("position", new BufferAttribute(this.at, 3));
    for (let r = 0; r < ROWS; r++) for (let i = 0; i <= ROUND; i++) uv.push(i / ROUND * 11, r / (ROWS - 1) * long * 12);
    this.geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    this.geometry.setAttribute("color", new BufferAttribute(new Float32Array(this.at.length).fill(1), 3));
    this.geometry.setIndex(index);
    this.geometry.boundingSphere = new Sphere(new Vector3(0, -0.2, 0), 1.2);
  }
  /** `wind` makes the cloth stream and snap: the pull of the portal. `settle` below 1 lets it follow late, so it slides off a knee instead of springing. */
  update(bones: readonly Bone[], time: number, wind: number, settle: number) {
    const hips = bones[0]!, pivot = hips.parent!, up = this.up.set(0, 1, 0).applyQuaternion(this.turn.copy(pivot.quaternion).multiply(hips.quaternion).invert());
    // how far each thigh swings ahead and out, and how far cloth that touches nothing hangs ahead of the hips
    for (let i = 0; i < 2; i++) this.down[i]!.set(0, -1, 0).applyQuaternion(bones[9 + i * 3]!.quaternion);
    const [l, r] = this.down, left = Math.atan2(l.z, Math.max(0.05, -l.y)), right = Math.atan2(r.z, Math.max(0.05, -r.y));
    const hang = Math.max(-0.5, Math.min(0.6, Math.atan2(-up.z, Math.max(0.3, up.y)))) * Math.max(0, up.y), most = Math.max(left, right), least = Math.min(left, right);
    for (let i = 0; i <= ROUND; i++) {
      const front = i <= PANEL, a = (i - (front ? 0 : 1)) / (2 * PANEL) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a), share = Math.max(0, Math.min(1, 0.5 - x * 2.2)), between = 0.4 * Math.max(0, 1 - Math.abs(x) * 2) * Math.max(0, 1.2 - most + least);
      // a leg swings a little way inside the cloth before it touches it
      const leg = left * share + right * (1 - share), swing = front ? Math.max(hang, leg + (most - leg) * between + 0.06) : Math.min(hang, leg + (least - leg) * between + 0.1);
      const out = l.x * share + r.x * (1 - share), c = Math.cos(swing), s = Math.sin(swing), limp = 0.02 + wind * 0.06;
      // on a knee that points up it slides back into the lap; between spread legs it sags
      const lap = front ? 1 - 0.7 * smooth(Math.max(0, (l.dot(up) * share + r.dot(up) * (1 - share)) * 1.6)) : 1, sag = 0.16 * Math.exp(-x * x * 9);
      for (let row = 0; row < ROWS; row++) {
        const down = row / (ROWS - 1), fall = Math.max(0, down * this.long - HIP) * lap, k = (row * (ROUND + 1) + i) * 3;
        const below = smooth(down * this.long / 0.12), { waist, hips: hip } = this.shape, deep = front ? 1 : 2, wide = waist[0] + (hip[0] - waist[0]) * below, thick = waist[deep] + (hip[deep] - waist[deep]) * below;
        const fold = 1 + down * (0.05 * Math.sin(a * 7) + limp * Math.sin(a * 4 + time * (2.2 + wind * 9) - down * wind * 4)), loose = Math.min(1, fall / 0.12);
        const rx = x * (0.171 + down * 0.066) * wide * fold, rz = z * (0.124 + down * 0.078) * thick * fold, flap = wind * down * down * 0.09 * Math.sin(time * 13 - down * 5 + a * 2);
        const px = rx + out * fall, py = Math.max(0.115 - down * this.long, 0.115 - HIP) - fall * c + rz * s * loose, pz = fall * s + rz * (1 + (c - 1) * loose) + flap;
        // the edge slips off a lifted thigh; nothing goes through the ground
        const height = pivot.position.y + px * up.x + py * up.y + pz * up.z, under = Math.max(0.014 - height, -loose * (0.13 * x ** 6 + sag) * Math.min(1, Math.abs(swing - hang)) * down);
        this.at[k]! += (px + up.x * under - this.at[k]!) * settle; this.at[k + 1]! += (py + up.y * under - this.at[k + 1]!) * settle; this.at[k + 2]! += (pz + up.z * under - this.at[k + 2]!) * settle;
      }
    }
    this.geometry.attributes.position!.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}
/** What people wear in Lahore. `long` is how far the shirt hangs: 0.62 a kameez, 0.42 a kurta, 0.24 an ordinary shirt. */
export interface Dress { long: number; outfit: OutfitPalette; vest: boolean; shawl: boolean; cap?: { kind: "topi" | "pakol"; color: string } }
export const shalwarKameez = (cloth: string, trousers = cloth, { long = 0.62, vest, shawl, cap }: { long?: number; vest?: string; shawl?: string; cap?: Dress["cap"] } = {}): Dress => ({
  long, cap, vest: !!vest, shawl: !!shawl, outfit: { jerkin: vest ?? cloth, shirt: cloth, trousers, boot: "#4a3020", mantle: shawl ?? cloth, strap: cloth, metal: cloth },
});
/** on the head bone: a round embroidered cap, and the rolled woollen hat of the north */
const CAPS = {
  topi: () => merged([new CylinderGeometry(0.112, 0.122, 0.055, 28).translate(0, 0.215, -0.012), new SphereGeometry(0.112, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.3, 1).translate(0, 0.242, -0.012)]),
  pakol: () => merged([new TorusGeometry(0.112, 0.026, 10, 30).rotateX(Math.PI / 2).translate(0, 0.192, -0.012), new SphereGeometry(0.142, 30, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.38, 1).translate(0, 0.2, -0.012)]),
};

/** Running for dear life, on top of the avatar's own stride: leans further in, pumps the arms harder and throws looks back. The legs are left alone, so the feet stay planted. */
function desperate(bones: readonly Bone[], w: number, time: number, gaze: number) {
  const chest = bones[1]!.rotation, head = bones[2]!.rotation;
  const beat = time % 2.6, back = Math.abs(gaze) > 0.1 ? gaze * 0.5 : 0.85 * Math.max(0, Math.sin(Math.min(1, beat / 0.8) * Math.PI));
  chest.x += 0.17 * w; head.x -= 0.13 * w;
  chest.y += back * 0.5 * w; head.y += back * w;
  for (const arm of [3, 6]) {
    bones[arm]!.rotation.x = bones[arm]!.rotation.x * (1 + 0.35 * w) - 0.12 * w;
    bones[arm + 1]!.rotation.x -= 0.18 * w;
  }
}

const brightness = (hex: string) => { const { r, g, b } = new Color(hex); return 0.21 * r + 0.72 * g + 0.07 * b; };
/** At night and at dusk dark skin and hair would drown in the background: they get the light a camera crew would add for them. Their colour stays, and by day nothing changes. */
function faceLight(appearance: AvatarLook, role: RoleGear) {
  const mats = avatarMaterials(appearance, role), hairHex = playerLook(appearance).hairHex;
  const lit = ([[["skin", "face", "flesh"], 0.2 / brightness(SKIN_COLORS[appearance.skin])], [["scalp", "hairCard"], Math.min(3, 0.05 / brightness(hairHex))]] as const)
    .flatMap(([names, need]) => names.map((name) => ({ color: mats[name].color, own: mats[name].color.clone(), need: Math.max(0, need - 1) })));
  return (dark: number) => { for (const { color, own, need } of lit) color.copy(own).multiplyScalar(1 + need * dark); };
}
/** An avatar the story can direct: plays animations on cue, turns its head, and may wear a shalwar kameez. */
export const Person = memo(function Person({ actor, appearance, dress, gear, skin, equipment, idle = "Idle", sitting = false, awake }: {
  actor: Actor; appearance: AvatarLook; dress?: Dress; /** what the game itself would dress this person in */ gear?: RoleGear; skin?: string; equipment?: PublicEquippedItems; idle?: AnimationName; sitting?: boolean; awake: boolean;
}) {
  const group = useRef<Group>(null), [animation, play] = useState<AnimationName>(idle), bones = useRef<Bone[]>([]), dressed = useRef(false), look = useRef([0, 0]);
  const pose = useRef<NpcAvatarPose>({ sitting, cheer: 0, punch: 0, leftPunch: false });
  // whoever has no skin colour of their own is the player: the full face, as in the game
  const role = useMemo(() => dress ? { player: !skin, outfit: dress.outfit, skinHex: skin, showCape: false, showTabard: false, showScabbard: false } : gear, [dress, gear, skin]);
  const { shape } = playerBody(appearance), skirt = useMemo(() => dress && new Kameez(dress.long, shape), [dress, shape]);
  // only the hero in the clothes of Lahore: nobody else shares those materials
  const crew = useMemo(() => dress && !skin && role ? faceLight(appearance, role as RoleGear) : null, [appearance, dress, role, skin]);
  useEffect(() => () => crew?.(0), [crew]);
  const cloth = useRef<Mesh>(null), hatRef = useRef<Mesh>(null), cap = useMemo(() => dress?.cap && CAPS[dress.cap.kind](), [dress]);
  useEffect(() => () => cap?.dispose(), [cap]);
  useEffect(() => { const mesh = cloth.current; return () => { skirt?.geometry.dispose(); (mesh?.material as Material | undefined)?.dispose(); }; }, [skirt]);
  useEffect(() => { actor.group = group.current; actor.play = play; return () => { actor.group = null; actor.play = () => {}; }; }, [actor]);
  const hang = useRef<Group>(null), rig = useRef<Rig | null>(null), last = useRef({ pose: null as PoseName | null, t: 0, weight: 0, run: 0, at: new Vector3() });
  // the avatar reads its own last pose back, so what the story added must be gone before it moves
  useFrame(() => { if (rig.current) giveBack(rig.current); }, -1);
  // after the avatar has posed itself, before the picture is taken
  useFrame(({ clock }, delta) => {
    if (!awake || !group.current?.visible) return;
    crew?.(smooth(Math.max(0, (0.8 - cinematicSky.daylight) / 0.3)));
    if (!bones.current.length) group.current.traverse((o) => { if (!bones.current.length && o instanceof SkinnedMesh) bones.current = actor.bones = o.skeleton.bones; });
    if (dress && skirt && !dressed.current && bones.current.length) {
      dressed.current = true;
      const worn = kameezBody(), shirt: SkinnedMesh[] = [];
      group.current.traverse((o) => {
        if (!(o instanceof SkinnedMesh) || !o.name) return;
        const cut = worn[o.name as BodyMat];
        if (cut) o.geometry = o.name === "skin" ? neckGeometry(fitted(cut, shape), playerLook(appearance)) : fitted(cut, shape); else if (o.name !== "mantle" || !dress.shawl) o.visible = false;
        if (o.name === "shirt" || (o.name === "jerkin" && !dress.vest)) shirt.push(o);
      });
      if (hatRef.current) bones.current[2]!.add(hatRef.current);
      // one bolt of cloth for sleeves, body and skirt
      const dyed = shirt.find((o) => o.name === "shirt")?.material;
      // a finer weave than the village's homespun: the camera comes close
      const linen = dyed instanceof MeshStandardMaterial ? clothMaterial("linen", `#${dyed.color.getHexString()}`, 0.9) : dyed;
      if (linen) for (const mesh of shirt) mesh.material = linen;
      if (cloth.current && linen instanceof Material) { cloth.current.material = linen.clone(); cloth.current.material.side = DoubleSide; }
    }
    const [hips, , head] = bones.current;
    if (!hips || !head) return;
    const r = rig.current ??= rigOf(bones.current), p = last.current;
    keep(r);
    const k = 1 - Math.exp(-delta * 7), l = look.current;
    // the avatar is mirrored, so left and right change places on the way in
    l[0]! += (-actor.gaze[0] - l[0]!) * k; l[1]! += (actor.gaze[1] - l[1]!) * k;
    head.rotation.y += l[0]!; head.rotation.x -= l[1]!;
    const [out, lift] = actor.reach;
    if (out > 0) for (const [arm, side] of [[3, 1], [6, -1]] as const) {
      const shoulder = bones.current[arm]!.rotation, elbow = bones.current[arm + 1]!.rotation;
      shoulder.x += (-0.62 + lift * 0.2 - shoulder.x) * out; shoulder.z += (side * 0.1 - shoulder.z) * out;
      elbow.x += (-0.42 - lift * 0.95 - elbow.x) * out;
    }
    p.run += ((animation === "Run" ? 1 : 0) - p.run) * k;
    if (p.run > 0.01) desperate(bones.current, p.run, clock.elapsedTime, l[0]!);
    // a pose blends in and out where he stands, but not across a cut
    if (actor.pose) { p.pose = actor.pose; p.t = actor.t; }
    const cut = p.at.distanceToSquared(group.current.position) > 2, whole = actor.pose === "getup" && !p.weight;
    p.at.copy(group.current.position);
    p.weight = cut || whole ? (actor.pose ? 1 : 0) : Math.max(0, Math.min(1, p.weight + (actor.pose ? delta / 0.12 : -delta / (p.pose === "sidejump" ? 0.55 : 0.3))));
    const sword = actor.pose === "sheathe" && actor.t >= 0.8 ? "back" : actor.sword;
    wearSword(r, sword);
    if (p.pose && p.weight > 0) {
      applyPose(r, p.pose, p.t, -actor.side, p.weight * p.weight * (3 - 2 * p.weight), sword === "hand");
      // the avatar's soft foot shadows know nothing of this pose
      for (const shadow of r.shadows) shadow.visible = false;
    }
    if (skirt && hang.current) {
      if (hang.current.parent !== hips) hips.add(hang.current);
      skirt.update(bones.current, clock.elapsedTime, p.pose === "flight" ? p.weight : 0, (p.pose === "getup" || p.pose === "slide") && p.weight > 0 ? 1 - Math.exp(-delta * 9) : 1);
    }
  }, 0.5);
  return <group ref={group}>
    <Avatar appearance={appearance} equipment={equipment} roleGear={role || undefined} animation={animation} npcPose={dress ? pose : undefined} animated={awake} highDetail />
    {skirt && <group ref={hang}><mesh ref={cloth} geometry={skirt.geometry} castShadow receiveShadow /></group>}
    {cap && <mesh ref={hatRef} geometry={cap} castShadow><meshStandardMaterial color={dress!.cap!.color} roughness={0.92} /></mesh>}
  </group>;
});
