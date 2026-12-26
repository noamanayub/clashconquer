import { BufferAttribute, BufferGeometry, Bone, Color, Group, Mesh, MeshBasicMaterial, type MeshStandardMaterial, Quaternion, Skeleton, SkinnedMesh, Sphere, SphereGeometry, Vector3, type Object3D } from "three";
import { BODY, CHEST, DEO_JOINTS, JAW, LIMB, RIBS, SKULL, type DeoKind } from "../creatures/deo-model";
import { stoneMaterial, type DeoLook } from "../creatures/deo-skin";
import { deoModel, deoNow } from "../creatures/dragon-orders";
import { bendLimb } from "./poses";
import { valueAt, type Track } from "./timeline";

const LOOKS: Record<DeoKind, DeoLook> = {
  lord: { stone: "#6f6763", ash: 0.9, ember: "#ff3a06", horn: "#8d7a5e" },
  ember: { stone: "#7d6152", ash: 0.35, ember: "#ff5a0c", horn: "#5d4a3a" },
  cinder: { stone: "#6c7079", ash: 1, ember: "#ff2408", horn: "#a39a8a" },
};
/** stands in while he is being sculpted, so that his shader is ready before he is */
const nothing = () => {
  const g = new BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2], ["tone", 4], ["skinWeight", 4]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(3 * size), size));
  return g.setAttribute("skinIndex", new BufferAttribute(new Uint8Array(12), 4));
};
let eyeball: SphereGeometry | null = null;

export type DeoMood = "still" | "prowl" | "roar" | "charge" | "fall";

const SCALE = 1.12, TAU = Math.PI * 2, ANKLE = 0.15, ACROSS = new Vector3(1, 0, 0);
const ROAR: Track<number> = [[0, 0], [0.34, -1], [0.6, 1.18, "out"], [0.95, 0.92], [3, 0.8]];
const TIP: Track<number> = [[0, 0.35], [0.22, -0.18, "out"], [0.6, 0.5], [1.1, 0.32], [1.8, 0.42]], LOOSE: Track<number> = [[0.05, 0], [0.4, 1]];
/** where a clawing hand is in its round: reached out high, striking the ground, dragged back, swung out and up again */
const CLAW = [[0.95, 2.0, 2.35], [0.85, 0.42, 1.55], [1.0, 0.42, 0.2], [1.5, 1.35, 0.15]] as const, WHEN = [0, 0.2, 0.52, 0.76, 1] as const;
function claw(round: number, side: number, out: Vector3) {
  const at = round % 1;
  let i = 0;
  while (at >= WHEN[i + 1]!) i++;
  const k = (at - WHEN[i]!) / (WHEN[i + 1]! - WHEN[i]!), a = CLAW[(i + 3) % 4]!, b = CLAW[i]!, c = CLAW[(i + 1) % 4]!, d = CLAW[(i + 2) % 4]!;
  const curve = (n: 0 | 1 | 2) => b[n] + 0.5 * k * (c[n] - a[n] + k * (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n] + k * (3 * (b[n] - c[n]) + d[n] - a[n])));
  return out.set(curve(0) * side, Math.max(0.32, curve(1)), curve(2));
}
const bodyQ = new Quaternion(), chestQ = new Quaternion(), turn = new Quaternion(), from = new Vector3(), to = new Vector3(), pole = new Vector3();

/** The Deo: a horned giant of old Punjabi folk tales, about four metres tall. */
export class Deo {
  readonly root = new Group();
  private readonly heat = { value: 1 };
  private readonly bones = DEO_JOINTS.map(() => new Bone());
  private readonly body = this.bones[BODY]!;
  private readonly chest = this.bones[CHEST]!;
  private readonly ribs = this.bones[RIBS]!;
  private readonly head = this.bones[SKULL]!;
  private readonly jaw = this.bones[JAW]!;
  private readonly limbs = [0, 1, 2, 3].map((i) => ({ upper: this.bones[LIMB + i * 3]!, lower: this.bones[LIMB + i * 3 + 1]!, end: this.bones[LIMB + i * 3 + 2]! }));
  private readonly eyes = new MeshBasicMaterial({ color: new Color(5, 0.55, 0.08), toneMapped: false });
  private readonly skin: SkinnedMesh<BufferGeometry, MeshStandardMaterial>;
  private readonly kind: DeoKind;
  private close = true;
  /** hands and feet, in the giant's own space */
  private readonly reach = [0, 0, 0, 0].map(() => new Vector3());
  /** goes up by one at the moment either foot strikes the ground */
  footfalls = 0;
  private phase = 0;
  private mood: DeoMood = "still";
  private since = 0;

  constructor(kind: DeoKind = "lord") {
    this.kind = kind;
    DEO_JOINTS.forEach(({ parent, at }, i) => { const bone = this.bones[i]!; bone.position.set(...at); (parent < 0 ? this.root : this.bones[parent]!).add(bone); });
    this.root.updateMatrixWorld(true);
    const made = deoNow(kind), skin = (this.skin = new SkinnedMesh(made?.near ?? nothing(), stoneMaterial(this.heat, LOOKS[kind])));
    skin.castShadow = skin.receiveShadow = true;
    skin.boundingSphere = new Sphere(new Vector3(0, 2, 0.2), 3.6);
    this.root.add(skin);
    skin.bind(new Skeleton(this.bones));
    if (!made) void deoModel(kind).then(() => { const empty = skin.geometry; this.detail(this.close, true); empty.dispose(); });
    eyeball ??= new SphereGeometry(0.046, 14, 10).scale(1, 0.5, 0.8);
    for (const side of [-1, 1]) {
      const eye = new Mesh(eyeball, this.eyes);
      eye.position.set(side * 0.13, 0.07, 0.305);
      eye.rotation.z = side * 0.28;
      this.head.add(eye);
    }
    // feet level with the ground
    this.root.scale.setScalar(SCALE);
  }
  /** a quarter of the triangles for a giant who is far away */
  detail(close: boolean, fresh = false) {
    if (close === this.close && !fresh) return;
    this.close = close;
    const made = deoNow(this.kind);
    if (made) this.skin.geometry = close ? made.near : made.far;
  }

  /** `speed` in m/s drives the stride so the feet keep up with the ground. */
  update(dt: number, time: number, mood: DeoMood, speed: number, lit = 1) {
    if (mood !== this.mood) { this.mood = mood; this.since = 0; } else this.since += Math.min(dt, 0.1);
    const run = mood === "charge" ? 1 : 0, walk = mood === "prowl" ? 1 : 0, fall = mood === "fall" ? 1 : 0, going = run + walk, t = this.since, breath = Math.sin(time * 1.9);
    // a roar: he folds in, bursts open past the pose, and settles into it shaking
    const burst = mood === "roar" ? valueAt(ROAR, t) : 0, open = Math.max(0, burst), coil = Math.max(0, -burst), shake = open * Math.sin(time * 31) * 0.012;
    // over the edge: he pitches forward, throws himself back too late, and the arms go round and round
    const tip = fall ? valueAt(TIP, t) : 0, loose = fall ? valueAt(LOOSE, t) : 0;
    // the planted foot covers `reach` metres either side of the hips while it is down, and exactly as much ground as he does
    const reach = run ? 0.85 : 0.7, length = run ? 2.2 + 0.38 * speed : 2.53, down = 2 * reach * SCALE / length;
    const before = Math.floor(this.phase * 2);
    this.phase = (this.phase + dt * speed / length) % 1;
    // the first foot comes down as the round begins, the other half way through it; a cut is not a step
    if (going && dt < 0.5 && Math.floor(this.phase * 2) !== before) this.footfalls++;
    const c = this.phase, s = Math.sin(c * TAU), beat = going * Math.cos((c - down / 2) * 2 * TAU), k = 1 - Math.exp(-dt * (run || fall ? 26 : open || coil ? 30 : 9));
    const ease = (g: Object3D, axis: "x" | "y" | "z", to: number) => { g.rotation[axis] += (to - g.rotation[axis]) * k; };
    const { body, chest } = this;
    // lowest over the planted foot, highest between the steps
    body.position.y += ((run ? 1.4 : walk ? 1.6 : 1.72) - beat * (run ? 0.13 : 0.05) + breath * 0.012 - coil * 0.34 - open * 0.14 - fall * 0.2 - body.position.y) * k;
    body.position.z += (-run * 0.3 - coil * 0.12 - body.position.z) * k;
    ease(body, "x", run * (0.74 + beat * 0.06) + walk * 0.1 + coil * 0.3 + open * 0.14 + tip);
    ease(body, "y", -s * (run * 0.2 + walk * 0.12) + loose * Math.sin(t * 6) * 0.25);
    ease(body, "z", Math.cos((c - down / 2) * TAU) * (run * 0.1 + walk * 0.05));
    ease(chest, "x", 0.2 + breath * 0.02 + run * (0.1 + beat * 0.07) + coil * 0.45 - open * (0.4 + Math.sin(t * 2.6) * 0.07) - loose * 0.25 + shake);
    ease(chest, "y", s * (run * 0.5 + walk * 0.2) - loose * Math.sin(t * 6 - 0.8) * 0.35);
    ease(chest, "z", shake * 1.5);
    // horns first when he charges, the skull a moment behind the chest
    ease(this.head, "x", -0.12 - run * (0.3 + beat * 0.09) + coil * 0.5 - open * 0.1 - Math.max(0, burst - 0.85) * 1.3 - loose * 0.5 + breath * 0.02);
    ease(this.head, "y", -s * run * 0.22 + open * Math.sin(time * 17) * 0.06 + loose * Math.sin(t * 9) * 0.3 + (mood === "still" ? Math.sin(time * 0.7) * 0.12 : 0));
    ease(this.jaw, "x", 0.06 + open * (0.72 + Math.sin(time * 31) * 0.06) + run * (0.3 + beat * 0.08) + fall * 0.6);

    // the breastplate lifts with every breath, slow and deep
    const full = 1 + (Math.sin(time * 1.9 - 0.5) * 0.5 + 0.5) * (0.035 + run * 0.02) + open * 0.05;
    this.ribs.scale.set(1 + (full - 1) * 0.5, full, 1 + (full - 1) * 1.6);

    bodyQ.setFromEuler(body.rotation); chestQ.copy(bodyQ).multiply(turn.setFromEuler(chest.rotation));
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, arm = this.limbs[i]!, leg = this.limbs[i + 2]!, step = (c + (i ? 0.5 : 0)) % 1, foot = this.reach[i + 2]!, hand = this.reach[i]!;
      // ---- legs ----
      let pitch = 0;
      if (going) {
        const planted = step < down, w = planted ? step / down : (step - down) / (1 - down), swung = w * w * (3 - 2 * w);
        const lift = planted ? 0 : Math.sin(Math.PI * w ** 0.75) ** 1.3 * (run ? 0.75 : 0.32);
        pitch = planted ? -0.25 * Math.max(0, 1 - w * 6) + 0.75 * Math.max(0, w - 0.6) / 0.4 : 0.75 * (1 - swung) - 0.25 * swung + 0.2 * Math.sin(Math.PI * w);
        to.set(side * (run ? 0.26 : 0.34), ANKLE + lift + Math.max(0, pitch) * 0.22, planted ? reach * (1 - 2 * w) : reach * (2 * swung - 1));
      } else to.set(side * (0.4 + open * 0.22 + coil * 0.1), ANKLE, side * 0.12 - open * side * 0.1);
      if (fall) {
        const pedal = t * 9 + i * 2.6;
        to.lerp(from.set(side * 0.42, body.position.y - 1.12 + Math.sin(pedal) * 0.32, 0.1 + Math.cos(pedal) * 0.6), loose);
        pitch = loose * (0.5 + Math.cos(pedal) * 0.4);
      }
      foot.lerp(to, run ? 1 - Math.exp(-dt * 60) : k);
      from.copy(leg.upper.position).applyQuaternion(bodyQ).add(body.position);
      bendLimb(leg, bodyQ, from, foot, pole.set(side * (0.25 + 0.2 * (open + coil)), 0.1, 1), 1, turn.setFromAxisAngle(ACROSS, pitch));
      // ---- arms ----
      from.copy(arm.upper.position).applyQuaternion(chestQ).add(to.copy(chest.position).applyQuaternion(bodyQ)).add(body.position);
      if (run) {
        // the arm opposite the leading leg reaches out, comes down and rakes the ground back
        claw(step + 0.55, side, to);
        pole.set(side, 0.35, -0.7);
      } else {
        const swing = walk * -Math.sin((step - 0.1) * TAU) * 0.55;
        to.set(side * (0.32 + breath * 0.02), -1.62, 0.5 + swing);
        // arms drawn in across the belly, then flung wide with the claws open
        to.lerp(pole.set(-side * 0.1, -0.95, 0.95), coil).lerp(pole.set(side * 1.28, -0.35 + shake * 4, 0.55), Math.min(1.15, open));
        // never both the same: one is ahead of the other all the way round
        const round = -(t * 11 - t * t * 0.9) - i * 2.3;
        to.lerp(pole.set(side * 0.55, Math.sin(round) * 1.6, Math.cos(round) * 1.5), loose).add(from);
        pole.set(side * (0.5 + open), -0.2 + open * -0.6, -1);
      }
      hand.lerp(to, run ? 1 - Math.exp(-dt * 40) : k);
      bendLimb(arm, chestQ, from, hand, pole, -1);
      arm.end.rotation.x += (-0.15 - open * 0.55 - loose * 0.3 - run * (0.2 + 0.4 * Math.cos((step + 0.55) * TAU)) - arm.end.rotation.x) * k;
    }
    this.heat.value += ((0.55 + open * 1.8 + run * 0.9 + breath * 0.15) * lit - this.heat.value) * k;
    // in the dark the eyes open first
    this.eyes.color.setRGB(5 * lit, 0.55 * lit, 0.08 * lit);
  }
  dispose() {
    // the sculpted stone is shared and stays
    this.skin.material.dispose();
    this.eyes.dispose();
    this.skin.skeleton.dispose();
  }
}
