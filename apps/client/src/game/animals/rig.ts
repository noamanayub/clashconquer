// How an animal carries itself. Every foot stands on a spot of the ground until its turn comes, so nothing slides, however fast the body moves or turns.
import { Bone, Euler, Matrix4, Quaternion, Skeleton, Vector3 } from "three";
import { clamp, mix, ramp } from "../avatar-geo";
import { SHAPES, type Kind } from "./shapes";
import { CHEST, EAR, HEAD, HIPS, joints, LEG, LOIN, MUSCLE, MUSCLES, NECK, SCAP, TAIL, TAILS } from "./skeleton";

const TAU = Math.PI * 2, ACROSS = new Vector3(1, 0, 0);
export type Doing = "stand" | "look" | "graze" | "sniff" | "sit" | "down";
export interface Drive {
  /** where the body is on the map */ x: number; z: number; yaw: number; scale: number; doing: Doing;
  /** a turn of the head toward something, if `watching` */ gaze: number; watching: boolean; dt: number; time: number; /** 1, or little when the player wants less motion */ motion: number;
}
type Gait = readonly [number, number, number, number];
/** where in the stride each foot comes down: left fore, right fore, left hind, right hind */
const WALK: Gait = [0.25, 0.75, 0, 0.5], TROT: Gait = [0.5, 1, 0, 0.5], GALLOP: Gait = [0.55, 0.67, 0, 0.12], PACE: Gait = [0.12, 0.62, 0, 0.5], HOP: Gait = [0.52, 0.6, 0, 0.03];
interface Manner { tail: "up" | "wag" | "hang" | "flick" | "brush" | "none"; ears: number; hop?: boolean; pace?: boolean; heavy?: boolean; /** the head stays low, or is carried high */ carry: number; /** longer steps, until the hind foot lands in the print of the fore foot */ reach?: number }
const MANNERS: Record<Kind, Manner> = {
  cat: { tail: "up", ears: 0.5, carry: 0, reach: 1.2 }, dog: { tail: "wag", ears: 0.3, carry: 0 }, stag: { tail: "flick", ears: 0.6, carry: 0 }, doe: { tail: "flick", ears: 0.6, carry: 0 }, wolf: { tail: "hang", ears: 0.4, carry: 0.15 }, bear: { tail: "none", ears: 0.3, heavy: true, carry: 0.12 }, polarBear: { tail: "none", ears: 0.3, heavy: true, carry: 0.12 },
  lion: { tail: "hang", ears: 0.3, heavy: true, carry: 0.05 }, lioness: { tail: "hang", ears: 0.35, heavy: true, carry: 0.12 }, fox: { tail: "brush", ears: 0.5, carry: 0.1 }, goat: { tail: "flick", ears: 0.5, carry: 0 }, camel: { tail: "flick", ears: 0.3, pace: true, carry: 0 }, bactrian: { tail: "flick", ears: 0.3, pace: true, carry: 0 },
  rabbit: { tail: "none", ears: 0.5, hop: true, carry: 0 }, penguin: { tail: "none", ears: 0, carry: 0 },
};

const e = new Euler(), v = new Vector3(), q = new Quaternion(), dir = new Vector3(), bend = new Vector3(), ax = new Vector3(), ay = new Vector3(), az = new Vector3(), basis = new Matrix4(), upperQ = new Quaternion(), lowerQ = new Quaternion(), footQ = new Quaternion(), start = new Vector3(), heel = new Vector3();
const hipsQ = new Quaternion(), loinQ = new Quaternion(), chestQ = new Quaternion(), scapQ = new Quaternion(), loinAt = new Vector3(), chestAt = new Vector3(), scapAt = new Vector3();
const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
/** a bone that hangs along -y, turned to point along `way`, its hinge square to `ahead` */
function hang(out: Quaternion, way: Vector3, ahead: Vector3) {
  ay.copy(way).negate();
  ax.crossVectors(ay, ahead).normalize();
  return out.setFromRotationMatrix(basis.makeBasis(ax, ay, az.crossVectors(ax, ay)));
}

interface Leg {
  upper: Bone; lower: Bone; foot: Bone; toes: Bone; front: boolean; side: number; a: number; b: number; /** from the wrist or hock to the ball of the foot, and how that leans at rest */ long: number; lean: number; toe: number;
  root: Vector3; home: Vector3; knee: Vector3;
  /** on the map: where it stands, where it left the ground */ at: Vector3; from: Vector3; /** 0..1 through the air, or below 0 on the ground */ air: number; since: number; lift: number; /** how far the leg is folded, 0 straight; and at rest */ fold: number; rest: number;
}

export class AnimalRig {
  readonly bones: Bone[]; readonly skeleton: Skeleton; readonly legs: Leg[];
  private rest: Vector3[]; private manner: Manner; private size: number; private high: number; private biped: boolean;
  private phase = 0; private last = { x: NaN, z: NaN, yaw: 0 }; private going = 0; private speed = 0; private turn = 0;
  private graze = 0; private sit = 0; private look = 0; /** 1 when it has gone down */ down = 0; private sniff = 0; private raise = 0; private sway = new Float64Array(TAILS); private grazeAt: number; private dip: number; private noseDown: number;

  constructor(readonly kind: Kind) {
    const shape = SHAPES[kind], { at, parent } = joints(shape), size = (this.size = shape.size);
    this.manner = MANNERS[kind]; this.biped = shape.foot.kind === "web";
    this.bones = at.map(() => new Bone());
    this.rest = at.map(([x, y, z], i) => { const p = at[parent[i]!] ?? [0, 0, 0]; return new Vector3(x - p[0], y - p[1], z - p[2]).multiplyScalar(size); });
    this.bones.forEach((bone, i) => { bone.position.copy(this.rest[i]!); if (parent[i]! >= 0) this.bones[parent[i]!]!.add(bone); });
    this.legs = [0, 1, 2, 3].map((n) => {
      const i = LEG + n * 4, [upper, lower, foot, toes] = this.bones.slice(i, i + 4) as [Bone, Bone, Bone, Bone], [a, b, c, d] = at.slice(i, i + 4).map((p) => new Vector3(...p).multiplyScalar(size)) as [Vector3, Vector3, Vector3, Vector3];
      lower.position.set(0, -a.distanceTo(b), 0); foot.position.set(0, -b.distanceTo(c), 0); toes.position.set(0, -c.distanceTo(d), 0);
      return { upper, lower, foot, toes, front: n < 2, side: n & 1 ? -1 : 1, a: a.distanceTo(b), b: b.distanceTo(c), long: c.distanceTo(d), lean: Math.atan2(c.z - d.z, c.y - d.y), toe: 0, root: a, home: d, knee: b.clone().sub(a), at: d.clone(), from: d.clone(), air: -1, since: 0, lift: 0, fold: 0, rest: 0 };
    });
    this.high = this.legs[2]!.root.y;
    // how far the neck must go down for the nose to reach the grass; what the neck cannot do, the shoulders do
    const { head } = shape, chain = [at[NECK]!, at[NECK + 1]!, at[NECK + 2]!, at[HEAD]!], reach = (bow: number) => {
      let y = chain[0]![1], a = 0;
      for (let i = 0; i < 3; i++) { a += bow * BOW[i]!; const dy = chain[i + 1]![1] - chain[i]![1], dz = chain[i + 1]![2] - chain[i]![2]; y += dy * Math.cos(a) - dz * Math.sin(a); }
      return y - Math.sin(this.noseDown) * head.long;
    };
    this.noseDown = ["cat", "dog", "wolf", "fox", "bear", "polarBear", "lion", "lioness", "rabbit"].includes(kind) ? 0.75 : 1.15;
    let best = 0, low = 9;
    for (let a = 0; a < 2.7; a += 0.05) { const y = reach(a); if (y < low) { low = y; best = a; } if (y < 0.03) break; }
    this.grazeAt = best; this.dip = this.biped ? 0 : clamp(low - 0.03, 0, 0.3) * size;
    this.plant(false);
    this.bones[HIPS]!.updateMatrixWorld(true);
    // the muscles hang on limbs that have only now been turned into place
    for (let k = 0; k < MUSCLES; k++) { const bone = this.bones[MUSCLE + k]!; bone.parent!.worldToLocal(bone.position.set(...at[MUSCLE + k]!).multiplyScalar(size)); this.rest[MUSCLE + k]!.copy(bone.position); bone.updateMatrixWorld(); }
    for (const leg of this.legs) leg.rest = leg.fold;
    this.skeleton = new Skeleton(this.bones);
  }

  private set(i: number, x: number, y = 0, z = 0) { this.bones[i]!.quaternion.setFromEuler(e.set(x, y, z, "YXZ")); }

  /** puts the four legs between the body, as it is now, and the feet; `moved` says whether the feet are where the map has them */
  private plant(moved: boolean) {
    const { bones, legs, rest } = this, hips = bones[HIPS]!;
    hipsQ.copy(hips.quaternion);
    loinAt.copy(rest[LOIN]!).applyQuaternion(hipsQ).add(hips.position); loinQ.copy(hipsQ).multiply(bones[LOIN]!.quaternion);
    chestAt.copy(rest[CHEST]!).applyQuaternion(loinQ).add(loinAt); chestQ.copy(loinQ).multiply(bones[CHEST]!.quaternion);
    // a penguin's fore limbs are only hung up once, by the skin
    for (let n = this.biped && moved ? 2 : 0; n < 4; n++) {
      const leg = legs[n]!, { front } = leg;
      if (front) {
        const s = SCAP + n;
        scapAt.copy(rest[s]!).applyQuaternion(chestQ).add(chestAt); scapQ.copy(chestQ).multiply(bones[s]!.quaternion);
        start.copy(bones[LEG + n * 4]!.position).applyQuaternion(scapQ).add(scapAt);
      } else { start.copy(bones[LEG + n * 4]!.position).applyQuaternion(hipsQ).add(hips.position); scapQ.copy(hipsQ); }
      const ball = moved ? leg.at : leg.home;
      footQ.setFromAxisAngle(ACROSS, leg.lean + leg.lift);
      heel.set(0, leg.long, 0).applyQuaternion(footQ).add(ball);
      dir.copy(heel).sub(start);
      const { a, b } = leg, full = (a + b) * 0.995, far = clamp(dir.length(), Math.abs(a - b) * 1.05 + 1e-4, full);
      dir.normalize(); leg.fold = 1 - far / full;
      const along = (a * a - b * b + far * far) / (2 * far);
      bend.copy(leg.knee).addScaledVector(dir, -leg.knee.dot(dir)).normalize().multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along)));
      // elbows point back and knees point forward: both hinges look ahead
      const ahead = front ? -1 : 1;
      v.copy(bend).multiplyScalar(ahead);
      if (v.lengthSq() < 1e-10) v.set(0, 0, 1);
      bend.addScaledVector(dir, along);
      hang(upperQ, heel.copy(bend).normalize(), v);
      hang(lowerQ, heel.copy(dir).multiplyScalar(far).sub(bend).normalize(), v);
      leg.upper.quaternion.copy(scapQ).invert().multiply(upperQ);
      leg.lower.quaternion.copy(upperQ).invert().multiply(lowerQ);
      leg.foot.quaternion.copy(lowerQ).invert().multiply(footQ);
      leg.toes.quaternion.copy(footQ).invert();
      if (leg.toe) leg.toes.quaternion.multiply(q.setFromAxisAngle(ACROSS, leg.toe));
    }
  }

  update({ x, z, yaw, scale, doing, gaze, watching, dt, time, motion }: Drive) {
    const { bones, rest, manner, size, high, last } = this, sin = Math.sin(yaw), cos = Math.cos(yaw), fresh = Number.isNaN(last.x) || Math.hypot(x - last.x, z - last.z) > 3;
    const dx = fresh ? 0 : x - last.x, dz = fresh ? 0 : z - last.z, went = (dx * sin + dz * cos) / scale, turned = fresh ? 0 : Math.atan2(Math.sin(yaw - last.yaw), Math.cos(yaw - last.yaw));
    last.x = x; last.z = z; last.yaw = yaw;
    if (dt > 0) { this.speed = ease(this.speed, Math.max(0, went / dt), 9, dt); this.turn = ease(this.turn, clamp(turned / dt, -2.5, 2.5), 5, dt); }
    const moving = this.speed > 0.05 * Math.sqrt(size) && doing !== "down", down = (this.down = ease(this.down, doing === "down" ? 1 : 0, 4, dt));
    this.going = ease(this.going, moving ? 1 : 0, moving ? 7 : 5, dt);
    this.graze = ease(this.graze, doing === "graze" ? 1 : 0, 1.9, dt); this.sniff = ease(this.sniff, doing === "sniff" ? 1 : 0, 2.4, dt); this.sit = ease(this.sit, doing === "sit" ? 1 : 0, 2.6, dt); this.raise = ease(this.raise, doing === "look" ? 1 : 0, 3, dt);
    const { going, graze, sniff, sit, raise } = this, pace = this.speed / Math.sqrt(9.8 * high), run = manner.hop ? 1 : ramp(1.0, 1.5, pace), trot = manner.pace ? 0 : ramp(manner.heavy ? 0.6 : 0.42, manner.heavy ? 0.85 : 0.62, pace) * (1 - run);

    // ---- feet ----
    const duty = mix(mix(this.biped ? 0.6 : 0.66, 0.46, trot), manner.hop ? 0.36 : 0.32, run), stride = high * clamp(2.3 * pace ** 0.62, manner.hop ? 1.5 : 0.75, manner.hop ? 6 : 4.6) * (this.biped ? 0.7 : 1) * (manner.reach ?? 1), step = Math.max(0, went) / stride;
    this.phase = (this.phase + step) % 1;
    let flying = 0;
    for (const leg of this.legs) if (leg.air >= 0) flying++;
    for (let n = this.biped ? 2 : 0; n < 4; n++) {
      const leg = this.legs[n]!, { home } = leg, seated = sit * (leg.front ? 0 : 1), hx = home.x * (1 + seated * 0.35), hz = home.z + (leg.front ? sit * high * 0.05 + (graze + sniff * 0.6) * this.dip * (leg.side > 0 ? 0.9 : -0.3) : sit * high * 0.42);
      const beat = (this.phase + 1 - (manner.hop ? HOP[n]! : mix(mix((manner.pace ? PACE : WALK)[n]!, TROT[n]!, trot), GALLOP[n]!, run))) % 1;
      const place = (out: Vector3, ahead: number) => out.set(x + (hx * cos + (hz + ahead) * sin) * scale, home.y, z + (-hx * sin + (hz + ahead) * cos) * scale);
      // `at` is kept on the map; it is turned into the body's own space at the end
      if (fresh || down > 0.5) { place(leg.from, 0); leg.air = -1; leg.since = 0; }
      const off = Math.hypot(leg.from.x - place(v, 0).x, leg.from.z - v.z) / scale;
      if (leg.air < 0) {
        if (moving ? beat >= duty && beat < 0.97 : (off > high * (flying ? 0.5 : 0.12) || (sit > 0.02 && sit < 0.98 && off > high * 0.04)) && flying < 2) { leg.air = 0; leg.since = moving ? beat : -1; flying++; }
      }
      let up = 0, u = 0;
      if (leg.air >= 0) {
        if (moving && leg.since >= 0 && beat >= duty) leg.air = Math.max(leg.air, clamp((beat - leg.since) / Math.max(0.05, 1 - leg.since)));
        else if (moving && leg.since >= 0) leg.air = 1;
        else leg.air = Math.min(1, leg.air + dt * 3.6 / Math.sqrt(size + 0.15));
        u = leg.air;
        // it comes down as far ahead as it will be left behind
        place(v, moving ? (stride * duty) / 2 : 0);
        if (u >= 1) { leg.from.copy(v); leg.air = -1; u = 0; }
        else up = Math.sin(Math.PI * u ** 0.85);
      }
      const swung = u * u * (3 - 2 * u), wx = mix(leg.from.x, v.x, leg.air >= 0 ? swung : 0) - x, wz = mix(leg.from.z, v.z, leg.air >= 0 ? swung : 0) - z, lx = (wx * cos - wz * sin) / scale, lz = (wx * sin + wz * cos) / scale;
      leg.at.set(lx, home.y + up * high * mix(mix(0.1, 0.17, trot), 0.2, run) * (0.35 + 0.65 * Math.min(1, pace * 3 + 0.2)) * (this.biped ? 0.7 : 1), lz);
      // the shank tips over the planted foot, the heel leaves first, and the foot folds back while it is in the air
      const behind = clamp((lz - hz) / high, -1.2, 1.2), fold = up * (leg.front ? 1.15 : 0.75) * mix(0.75, 1.1, Math.max(trot, run)) * clamp(going + 0.3);
      leg.lift = this.biped ? behind * 0.4 : -behind * (leg.front ? 0.62 : 0.5) + fold;
      leg.toe = up * (leg.front ? 0.7 : 0.45);
      if (seated > 0.01) leg.lift = mix(leg.lift, -1.45 - leg.lean, seated);
      // limp: the legs draw up a little; those of a rabbit are folded as it is
      if (down > 0.01) { const slack = manner.hop ? 0.35 : 1; leg.at.set(home.x * 0.9, mix(leg.at.y, home.y + high * slack * (leg.front ? 0.32 : 0.24), down), mix(leg.at.z, home.z + high * slack * (leg.front ? 0.16 : 0.3), down)); leg.lift = mix(leg.lift, 0.55 * slack, down); leg.toe = 0.5 * down * slack; }
    }

    // ---- trunk: it dips as each foot takes the weight, rolls from side to side, and folds and stretches in a gallop ----
    const c = this.phase * TAU, m = motion, breath = Math.sin(time * (1.5 + 0.7 / Math.sqrt(size)) * (1 + going * 0.6)), still = 1 - going, weight = Math.sin(time * 0.37) * still * m * (1 - sit) * (1 - graze * 0.5), hips = bones[HIPS]!, wave = Math.sin(c - 0.6), fore = this.legs[0]!;
    const bounce = going * high * (Math.cos(c * 2 - 0.4) * mix(0.012, 0.035, trot) * (1 - run) + Math.cos(c - 2.2) * (manner.hop ? 0.2 : 0.06) * run), roll = (Math.sin(c) * (manner.heavy ? 0.045 : 0.028) * (1 - run) * (1 - trot * 0.6)) * going;
    let pitch = run * wave * (manner.hop ? 0.24 : 0.1) * going, hipY = rest[HIPS]!.y + bounce - going * high * mix(0.02 + 0.03 * trot, 0.06, run) + (manner.hop ? going * high * 0.12 : 0), hipZ = rest[HIPS]!.z;
    const bowing = (graze + sniff * 0.55) * this.dip;
    if (!this.biped) {
      // seated, the rump is on the ground and the shoulders stay over the fore feet
      const { root } = fore, oy = root.y - rest[HIPS]!.y, oz = root.z - rest[HIPS]!.z, back = Math.hypot(oy, oz), rise = Math.atan2(oy, oz), low = high * 0.36, slope = Math.asin(clamp((root.y * 0.97 - low) / back, -1, 0.95)) - rise;
      pitch += -slope * sit + Math.asin(clamp(bowing / back, 0, 0.5)) * 0.9;
      hipY = mix(hipY, low, sit); hipZ += sit * back * (Math.cos(rise) - Math.cos(rise + slope));
    }
    hipY = mix(hipY, high * 0.92, down);
    hips.position.set(weight * high * 0.03 + Math.sin(c) * high * 0.012 * going * (1 - run), hipY + breath * high * 0.002 * m, hipZ);
    const curl = this.turn * 0.09 * going, flex = run * wave * (manner.hop ? 0.45 : 0.24) * going;
    if (this.biped) {
      const waddle = Math.sin(c) * 0.16 * going;
      this.set(HIPS, 0.04 * going, Math.sin(c) * 0.12 * going, waddle + weight * 0.03); this.set(LOIN, breath * 0.012 * m); this.set(CHEST, 0, 0, -waddle * 0.35);
      hips.position.x += Math.sin(c) * high * 0.18 * going;
      for (const s of [0, 1]) { const y = s ? -1 : 1, out = (0.12 + 0.24 * going + 0.1 * Math.max(0, Math.sin(time * 0.9 + 2)) * m) * y; this.set(SCAP + s, 0, 0, 0); this.legs[s]!.lift = 0; bones[LEG + s * 4]!.quaternion.copy(this.flipper(s)).premultiply(q.setFromEuler(e.set(0.25 * Math.sin(c + s * 3) * going, 0, out))); }
    } else {
      this.set(HIPS, pitch, curl + Math.sin(c) * 0.035 * going * (1 - run), roll + weight * 0.025);
      this.set(LOIN, -flex * 0.7, curl - Math.sin(c) * 0.03 * going * (1 - run), -roll * 0.6);
      this.set(CHEST, -flex * 0.4 - pitch * 0.35 * run, curl - Math.sin(c) * 0.025 * going * (1 - run), -roll * 0.6 - weight * 0.015);
      const swell = 1 + breath * 0.012 * m;
      bones[LOIN]!.scale.set(swell, swell, 1); bones[CHEST]!.scale.set(1 / swell, 1 / swell, 1);
      for (const s of [0, 1]) { const leg = this.legs[s]!; this.set(SCAP + s, clamp(-(leg.at.z - fore.home.z) / high, -1, 1) * 0.3 * (1 - sit * 0.5) - sit * 0.15 + down * 0.2, 0, 0); }
    }

    // ---- neck and head: the head keeps level while the shoulders move under it ----
    const want = watching ? clamp(Math.atan2(Math.sin(gaze - yaw), Math.cos(gaze - yaw)), -1.35, 1.35) * (1 - graze) : (raise * 0.8 + still * 0.3) * Math.sin(time * 0.43 + 1) * Math.max(0, Math.sin(time * 0.19)) * m;
    this.look = ease(this.look, want * (1 - down) + this.turn * 0.22 * going, 3.2, dt);
    const nod = going * (Math.cos(c * 2 - 0.9) * mix(0.055, 0.025, trot) * (1 - run) + run * Math.sin(c + 0.4) * 0.09) * (manner.pace ? 2 : 1), bowed = (graze + sniff * 0.8) * this.grazeAt, base = pitch * (1 - down) - flex * 0.9, search = graze * Math.sin(time * 0.35) * 0.16 * m + sniff * Math.sin(time * 1.7) * 0.22 * m, up = raise * 0.16 - manner.carry * going;
    for (let i = 0; i < 3; i++) this.set(NECK + i, bowed * BOW[i]! - base * 0.3 + nod * (i ? 0.2 : 0.6) - up * (i ? 0.5 : 1) + down * 0.25, this.look * 0.26 + search * 0.33, 0);
    const chew = graze * Math.sin(time * 7.5) * 0.025 * m * Math.max(0, Math.sin(time * 0.8)), full = SHAPES[this.kind].head.pitch, level = (graze + sniff * 0.8) * (this.noseDown - full - this.grazeAt * (BOW[0]! + BOW[1]! + BOW[2]!));
    this.set(HEAD, level - base * 0.1 - nod * 0.7 + up * 1.3 + chew + down * 0.35 + Math.sin(time * 0.71) * 0.02 * m * still, this.look * 0.38, this.look * -0.08 * raise);

    // ---- ears turn on their own, one at a time ----
    for (let s = 0; s < 2; s++) {
      const y = s ? -1 : 1, flick = Math.max(0, Math.sin(time * 0.83 + s * 2.1) - 0.93) * 14 * Math.sin(time * 26), hear = Math.sin(time * 0.61 + s * 1.7) * Math.sin(time * 0.27 + s);
      this.set(EAR + s, (hear * 0.12 + run * going * -0.5 + flick * 0.12) * m * manner.ears * 2, y * hear * 0.55 * manner.ears * m, y * (flick * 0.18 * m + graze * -0.12) * manner.ears);
    }
    // ---- tail: each piece follows the one before it ----
    const wag = manner.tail === "wag" ? Math.sin(time * 9) * (0.22 + 0.2 * Math.max(0, Math.sin(time * 0.4)) + 0.15 * sit) : manner.tail === "flick" ? Math.sin(time * 11) * 0.5 * Math.max(0, Math.sin(time * 0.9) - 0.75) * 4 : manner.tail === "none" ? 0 : Math.sin(time * 1.3) * 0.16 + Math.sin(time * 2.9) * 0.07;
    for (let i = 0; i < TAILS; i++) {
      this.sway[i] = ease(this.sway[i]!, i ? this.sway[i - 1]! * 1.05 : wag * m * (1 - down) - this.turn * 0.12 - Math.sin(c) * 0.08 * going, 11 - i, dt);
      const rise = manner.tail === "up" ? (sit * [0.9, 0.55, 0.3, 0.1, 0]![i]! + run * going * [0.5, 0.3, 0.1, 0, 0]![i]! + down * 0.4) * -1 : manner.tail === "wag" ? sit * [-0.75, -0.2, 0, 0, 0]![i]! : manner.tail === "hang" || manner.tail === "brush" ? run * going * [0.5, 0.2, 0, -0.05, -0.1]![i]! + sit * [0.55, 0.25, 0.2, 0.1, 0]![i]! : 0;
      this.set(TAIL + i, rise - pitch * (i ? 0 : 0.5) * (1 - sit) + (i ? Math.sin(time * 0.9 - i * 0.7) * 0.03 * m : 0) + bounce / high * -0.5, this.sway[i]!, 0);
    }
    this.plant(true);
    // ---- muscles: a folded leg bunches them, a pushing one hardens them; they follow a little late, and the skin slides over them ----
    if (this.biped) return;
    for (let k = 0; k < MUSCLES; k++) {
      const leg = this.legs[k], bone = bones[MUSCLE + k]!, want = leg ? clamp((leg.fold - leg.rest) * 3.2, -0.5, 1) + (leg.air < 0 ? 0.35 * going : 0) : clamp(bowed * 0.5 + Math.abs(this.look) * 0.5 + run * going * 0.6), swell = (this.flesh[k] = m < 0.5 ? want : ease(this.flesh[k]!, want, 13, dt));
      bone.scale.set(1 + swell * 0.13, 1 - swell * 0.03, 1 + swell * 0.13);
      bone.position.copy(rest[MUSCLE + k]!);
      if (leg) bone.position.z += (swell - want) * size * 0.02;
    }
  }
  private flesh = new Float64Array(MUSCLES);
  private flips = [new Quaternion(), new Quaternion()]; private flipped = false;
  /** how a flipper hangs at rest */
  private flipper(side: number) {
    if (!this.flipped) { this.flipped = true; for (const s of [0, 1]) this.flips[s]!.copy(this.bones[LEG + s * 4]!.quaternion); }
    return this.flips[side]!;
  }
}
const BOW = [0.42, 0.34, 0.24] as const;
