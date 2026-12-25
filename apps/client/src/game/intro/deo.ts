import {
  BufferGeometry, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { melt, settle, type Sdf } from "../sdf";
import { noiseTexture } from "../wind";
import { bendLimb } from "./poses";
import { valueAt, type Track } from "./timeline";

type P = readonly [x: number, y: number, z: number, r: number];
/** distance to a limb that swells from one ball to the next */
const between = ([ax, ay, az, ar]: P, [bx, by, bz, br]: P): Sdf => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz || 1e-6;
  return (x, y, z) => {
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / l2));
    return Math.hypot(x - ax - dx * k, y - ay - dy * k, z - az - dz * k) - ar - (br - ar) * k;
  };
};
/** Flesh over balls: every pair of neighbours is bridged, all of it melted together and roughened. */
function flesh(source: BufferGeometry, links: readonly (readonly [P, P])[], blend: number, rough: number) {
  const parts = links.map(([a, b]) => between(a, b));
  const geometry = settle(source, (x, y, z) => {
    let d = parts[0]!(x, y, z);
    for (let i = 1; i < parts.length; i++) d = melt(d, parts[i]!(x, y, z), blend);
    return d + rough * (Math.sin(x * 11 + y * 5) * Math.cos(z * 9 - y * 7) + 0.5 * Math.sin(x * 23 - z * 19 + y * 17));
  });
  geometry.deleteAttribute("uv");
  return geometry;
}
const moved = (geometry: BufferGeometry, x: number, y: number, z: number) => geometry.translate(x, y, z);
const plain = (geometry: BufferGeometry) => { const g = geometry.index ? geometry.toNonIndexed() : geometry; g.deleteAttribute("uv"); return g; };

/** Charred hide, split by veins of heat that show brightest where the body is dark. */
function hide(heat: { value: number }) {
  const material = new MeshStandardMaterial({ color: "#3a2f33", roughness: 0.62, metalness: 0.05 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHeat = heat;
    shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vHide;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvHide = position;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uHeat; uniform sampler2D uNoise; varying vec3 vHide;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec4 coarse = texture2D(uNoise, vHide.xy * 0.33 + vHide.z * 0.21), grain = texture2D(uNoise, vHide.zy * 1.4 + vHide.x * 0.9);
        diffuseColor.rgb *= 0.55 + 0.9 * grain.r;`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor *= 0.7 + 0.6 * grain.g;")
      .replace("#include <normal_fragment_maps>", "normal = normalize(normal + vec3(grain.ba - 0.5, 0.0) * 0.55);")
      .replace("#include <emissivemap_fragment>", `
        float vein = pow(max(0.0, 1.0 - abs(coarse.r * 2.0 - 1.0)), 34.0) * smoothstep(0.38, 0.72, coarse.g);
        totalEmissiveRadiance += vec3(1.0, 0.16, 0.02) * vein * uHeat * 3.6;`);
  };
  material.customProgramCacheKey = () => "deo-hide-v2";
  return material;
}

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
  private readonly body = new Group();
  private readonly chest = new Group();
  private readonly head = new Group();
  private readonly jaw = new Group();
  private readonly limbs: { upper: Group; lower: Group; end: Group }[] = [];
  private readonly eyes = new MeshBasicMaterial({ color: new Color(5, 0.55, 0.08), toneMapped: false });
  /** hands and feet, in the giant's own space */
  private readonly reach = [0, 0, 0, 0].map(() => new Vector3());
  /** goes up by one at the moment either foot strikes the ground */
  footfalls = 0;
  private phase = 0;
  private mood: DeoMood = "still";
  private since = 0;
  private readonly materials: (MeshStandardMaterial | MeshBasicMaterial)[] = [];

  constructor() {
    const skin = hide(this.heat), horn = new MeshStandardMaterial({ color: "#8d7a5e", roughness: 0.42 }),
      brass = new MeshStandardMaterial({ color: "#c08a3a", roughness: 0.3, metalness: 0.92 }),
      cloth = new MeshStandardMaterial({ color: "#5b1a1c", roughness: 0.95, side: 2 }), maw = new MeshStandardMaterial({ color: "#2a0605", emissive: "#ff3a08", emissiveIntensity: 1.1, roughness: 0.6 });
    this.materials.push(skin, horn, brass, cloth, maw, this.eyes);
    const put = (parent: Group, geometry: BufferGeometry, material: MeshStandardMaterial | MeshBasicMaterial, shadow = true) => {
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = shadow;
      parent.add(mesh);
      return mesh;
    };
    const joint = (parent: Group, x: number, y: number, z: number) => { const g = new Group(); g.position.set(x, y, z); parent.add(g); return g; };
    this.root.add(this.body);
    this.body.position.y = 1.75;
    this.body.add(this.chest);
    // belly, ribs, the great shoulders and the hump behind the neck
    put(this.chest, flesh(new SphereGeometry(1.5, 40, 30), [
      [[0, 0, 0, 0.5], [0, 0.6, 0.08, 0.58]], [[0, 0.6, 0.08, 0.56], [0, 1.15, 0.12, 0.6]],
      [[-0.78, 1.3, 0.08, 0.36], [0.78, 1.3, 0.08, 0.36]], [[0, 1.45, -0.2, 0.42], [0, 1.5, 0.35, 0.3]],
      [[-0.32, 1.05, 0.46, 0.3], [-0.42, 1.12, 0.4, 0.3]], [[0.32, 1.05, 0.46, 0.3], [0.42, 1.12, 0.4, 0.3]],
    ], 0.24, 0.012), skin);
    // spines down the back
    put(this.chest, mergeGeometries([0, 1, 2, 3, 4, 5].map((i) => {
      const spine = new ConeGeometry(0.09, 0.42 - Math.abs(i - 3.4) * 0.05, 5);
      spine.rotateX(-0.95 - (5 - i) * 0.12);
      return plain(moved(spine, 0, 0.35 + i * 0.27, -0.5 - Math.sin(i * 0.62) * 0.2));
    }))!, horn);
    put(this.body, new TorusGeometry(0.55, 0.07, 8, 28).rotateX(Math.PI / 2), brass);
    for (const side of [1, -1]) {
      const flap = new CapsuleGeometry(0.34, 0.5, 3, 10);
      flap.scale(1, 1, 0.12);
      put(this.body, moved(flap, 0, -0.45, 0.5 * side), cloth);
    }

    const head = this.head;
    head.position.set(0, 1.62, 0.5);
    this.chest.add(head);
    put(head, flesh(new SphereGeometry(0.62, 34, 26), [
      [[0, 0.1, 0.02, 0.32], [0, 0.0, 0.24, 0.24]], [[-0.2, 0.13, 0.27, 0.09], [0.2, 0.13, 0.27, 0.09]],
      [[0, 0.02, 0.36, 0.1], [0, -0.06, 0.46, 0.1]], [[-0.2, -0.06, 0.2, 0.13], [0.2, -0.06, 0.2, 0.13]],
    ], 0.1, 0.008), skin);
    for (const side of [-1, 1]) {
      // horns sweep out, up and forward, thinning to a point
      const curve = new CatmullRomCurve3([[0.2, 0.25, 0], [0.55, 0.42, -0.1], [0.78, 0.8, 0], [0.68, 1.15, 0.24]].map(([x, y, z]) => new Vector3(x! * side, y, z)));
      const tube = new TubeGeometry(curve, 22, 1, 9), at = tube.getAttribute("position"), v = new Vector3(), c = new Vector3();
      for (let i = 0; i < at.count; i++) {
        const u = Math.floor(i / 10) / 22;
        curve.getPointAt(u, c);
        v.fromBufferAttribute(at, i).sub(c).multiplyScalar(0.115 * (1 - u) ** 0.8 + 0.006 + 0.007 * Math.sin(u * 70)).add(c);
        at.setXYZ(i, v.x, v.y, v.z);
      }
      tube.computeVertexNormals();
      put(head, tube, horn);
      put(head, moved(new SphereGeometry(0.052, 12, 10), side * 0.145, 0.075, 0.395), this.eyes, false);
      put(head, moved(new TorusGeometry(0.1, 0.018, 6, 16), side * 0.36, -0.14, 0.05), brass, false);
      const ear = new ConeGeometry(0.09, 0.34, 6);
      ear.scale(1, 1, 0.45);
      ear.rotateZ(-side * 1.25);
      put(head, moved(ear, side * 0.43, 0.08, 0.02), skin);
    }
    const jaw = this.jaw;
    jaw.position.set(0, -0.08, 0.12);
    head.add(jaw);
    put(jaw, flesh(new SphereGeometry(0.4, 20, 16), [[[-0.13, -0.08, 0.06, 0.1], [0, -0.13, 0.28, 0.1]], [[0.13, -0.08, 0.06, 0.1], [0, -0.13, 0.28, 0.1]]], 0.07, 0.005), skin);
    put(head, moved(new SphereGeometry(0.15, 14, 10), 0, -0.09, 0.27), maw, false);
    put(jaw, mergeGeometries([-0.13, 0.13, -0.05, 0.05].map((x, i) => plain(moved(new ConeGeometry(i < 2 ? 0.035 : 0.02, i < 2 ? 0.26 : 0.1, 6), x, i < 2 ? 0.07 : 0, i < 2 ? 0.29 : 0.36))))!, horn, false);

    const claws = (length: number, spread: number, forward: number) => mergeGeometries([-1, 0, 1].map((i) => {
      const claw = new ConeGeometry(0.05, length, 6);
      claw.rotateX(Math.PI / 2 + 0.35);
      return plain(moved(claw, i * spread, -0.1, forward));
    }))!;
    for (const side of [-1, 1]) {
      const upper = joint(this.chest, side * 0.98, 1.32, 0.08), lower = joint(upper, 0, -0.92, 0), end = joint(lower, 0, -0.95, 0);
      put(upper, flesh(new CapsuleGeometry(0.42, 0.8, 8, 18).translate(0, -0.45, 0), [[[0, 0.02, 0, 0.32], [0, -0.42, 0.04, 0.27]], [[0, -0.42, 0.03, 0.25], [0, -0.92, 0, 0.2]]], 0.14, 0.01), skin);
      put(lower, flesh(new CapsuleGeometry(0.36, 0.8, 8, 18).translate(0, -0.45, 0), [[[0, 0, 0, 0.21], [0, -0.32, 0, 0.27]], [[0, -0.32, 0, 0.26], [0, -0.92, 0, 0.15]]], 0.12, 0.01), skin);
      put(lower, moved(new TorusGeometry(0.18, 0.055, 8, 20).rotateX(Math.PI / 2), 0, -0.8, 0), brass);
      put(end, flesh(new IcosahedronGeometry(0.42, 5), [[[0, -0.02, 0, 0.16], [0, -0.2, 0.05, 0.19]], [[-0.14, -0.24, 0.1, 0.075], [-0.17, -0.42, 0.18, 0.06]], [[0, -0.26, 0.12, 0.08], [0, -0.48, 0.2, 0.06]], [[0.14, -0.24, 0.1, 0.075], [0.17, -0.42, 0.18, 0.06]]], 0.06, 0.006), skin);
      put(end, claws(0.24, 0.165, 0.28).translate(0, -0.36, 0), horn);
      this.limbs.push({ upper, lower, end });
    }
    for (const side of [-1, 1]) {
      const upper = joint(this.body, side * 0.36, -0.12, 0), lower = joint(upper, 0, -0.78, 0.04), end = joint(lower, 0, -0.72, -0.04);
      put(upper, flesh(new CapsuleGeometry(0.42, 0.66, 8, 18).translate(0, -0.4, 0), [[[0, 0, 0, 0.36], [0, -0.4, 0.04, 0.3]], [[0, -0.4, 0.04, 0.28], [0, -0.78, 0.02, 0.21]]], 0.14, 0.01), skin);
      put(lower, flesh(new CapsuleGeometry(0.34, 0.6, 8, 18).translate(0, -0.35, 0), [[[0, 0, 0, 0.21], [0, -0.26, -0.05, 0.23]], [[0, -0.26, -0.04, 0.21], [0, -0.7, 0, 0.14]]], 0.12, 0.01), skin);
      put(end, flesh(new SphereGeometry(0.5, 20, 14), [[[0, -0.02, 0, 0.15], [0, -0.05, 0.14, 0.16]], [[-0.1, -0.08, 0.2, 0.1], [0.1, -0.08, 0.2, 0.1]], [[0, -0.07, 0.1, 0.12], [0, -0.09, 0.32, 0.09]]], 0.09, 0.006), skin);
      put(end, claws(0.2, 0.12, 0.42).translate(0, -0.03, 0), horn);
      this.limbs.push({ upper, lower, end });
    }
    // feet level with the ground
    this.root.scale.setScalar(SCALE);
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
    const ease = (g: Group, axis: "x" | "y" | "z", to: number) => { g.rotation[axis] += (to - g.rotation[axis]) * k; };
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
    this.root.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
    for (const material of this.materials) material.dispose();
  }
}
