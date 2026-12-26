// How a dragon carries itself: weight on planted feet, a neck and tail that follow late, wings folded until it means business.
import { Bone, Euler, Quaternion, Skeleton, Vector3 } from "three";
import { bendLimb } from "../intro/poses";
import { CHEST, FRONT, HEAD, HIND, HIPS, JAW, joints, LEG, NECK, NECKS, RIBS, TAIL, TAILS, WING } from "./dragon-model";

const TAU = Math.PI * 2, HINDS = 2;
const smooth = (a: number, b: number, t: number) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

export interface DragonAct { moving: boolean; attacking: boolean; dead: boolean; /** 0..1 */ hit: number; /** metres walked and radians turned since the last frame, in its own size */ travel: number; turn: number; dt: number; time: number; /** 1, or little when the player wants less motion */ motion: number }
/** which part of its stride a leg starts from: left hind, left fore, right hind, right fore */
const BEAT = [0.75, 0.25, 0.5, 0] as const, DOWN = 0.64;
const bodyQ = new Quaternion(), chestQ = new Quaternion(), footQ = new Quaternion(), hip = new Vector3(), heel = new Vector3(), pole = new Vector3(), v = new Vector3(), e = new Euler();
const ACROSS = new Vector3(1, 0, 0);

interface Leg { upper: Bone; lower: Bone; end: Bone; toes: Bone; side: number; front: boolean; /** hip and ball of the foot at rest */ hip: Vector3; ball: Vector3; knee: Vector3; /** length and lean of the foot at rest */ long: number; lean: number; /** where the ball of the foot is now */ foot: Vector3 }

export class DragonRig {
  readonly bones: Bone[];
  readonly skeleton: Skeleton;
  readonly legs: Leg[];
  private phase = 0; private gait = 0; private since = 9; private struck = false; private rage = 0; private gone = 0; private flinch = 0;
  private sway = new Float64Array(TAILS); private bend = 0; private fold = 1; private wrist = 1; private flap = 0; private look = 0;
  /** 0..1: how hard it breathes fire right now */
  fire = 0;

  constructor() {
    const list = joints();
    this.bones = list.map(() => new Bone());
    list.forEach(({ parent, at }, i) => {
      const bone = this.bones[i]!, from = parent < 0 ? undefined : list[parent]!.at;
      bone.position.set(at[0] - (from?.[0] ?? 0), at[1] - (from?.[1] ?? 0), at[2] - (from?.[2] ?? 0));
      if (parent >= 0) this.bones[parent]!.add(bone);
    });
    this.legs = [0, 1, 2, 3].map((n) => {
      const front = n < HINDS, side = n & 1 ? -1 : 1, [a, b, c, d] = (front ? FRONT : HIND).map(([x, y, z]) => new Vector3(x * side, y, z)) as [Vector3, Vector3, Vector3, Vector3], i = LEG + n * 4,
        [upper, lower, end, toes] = this.bones.slice(i, i + 4) as [Bone, Bone, Bone, Bone];
      // the joints of a leg hang along -y, which is what bendLimb asks for
      lower.position.set(0, -a.distanceTo(b), 0); end.position.set(0, -b.distanceTo(c), 0); toes.position.set(0, -c.distanceTo(d), 0);
      return { upper, lower, end, toes, side, front, hip: a, ball: d, knee: b.clone().sub(a), long: c.distanceTo(d), lean: -Math.atan2(d.z - c.z, c.y - d.y), foot: d.clone() };
    });
    // the skin was sculpted in this stance
    for (const leg of this.legs) this.plant(leg, leg.lean);
    this.bones[HIPS]!.updateMatrixWorld(true);
    this.skeleton = new Skeleton(this.bones);
  }

  /** reaches a leg down to where its foot is; `lean` is how far the foot tips over its toes */
  private plant(leg: Leg, lean: number) {
    const chest = this.bones[CHEST]!, hips = this.bones[HIPS]!;
    bodyQ.copy(hips.quaternion);
    hip.copy(leg.hip).sub(leg.front ? v.copy(chest.position).add(REST) : REST);
    if (leg.front) { chestQ.copy(bodyQ).multiply(chest.quaternion); hip.applyQuaternion(chestQ).add(v.copy(chest.position).applyQuaternion(bodyQ)); }
    hip.add(v.copy(hips.position));
    if (!leg.front) hip.sub(hips.position).applyQuaternion(bodyQ).add(hips.position);
    footQ.setFromAxisAngle(ACROSS, lean);
    heel.set(0, leg.long, 0).applyQuaternion(footQ).add(leg.foot);
    bendLimb(leg, leg.front ? chestQ : bodyQ, hip, heel, pole.copy(leg.knee), leg.front ? -1 : 1, footQ);
    leg.toes.quaternion.copy(footQ).invert();
  }

  pose({ moving, attacking, dead, hit, travel, turn, dt, time, motion }: DragonAct) {
    const { bones } = this, set = (i: number, x: number, y = 0, z = 0) => { bones[i]!.rotation.set(x, y, z); };
    if (attacking && !this.struck) this.since = 0;
    this.struck = attacking; this.since += dt;
    const t = this.since, busy = attacking || t < 1.15;
    this.gone = ease(this.gone, dead ? 1 : 0, dead ? 3 : 6, dt);
    this.gait = ease(this.gait, moving && !dead ? 1 : 0, 5, dt);
    this.rage = ease(this.rage, busy && !dead ? 1 : 0, busy ? 7 : 2.6, dt);
    this.flinch = ease(this.flinch, hit, 14, dt);
    const { gone, gait, rage, flinch } = this, alive = 1 - gone,
      // it draws itself back, holds, and throws the head forward just before the fire leaves
      coil = (busy ? smooth(0, 0.42, t) * (1 - smooth(0.55, 0.76, t)) : 0) * alive, lunge = (busy ? smooth(0.55, 0.78, t) * (1 - smooth(1.0, 1.25, t) * (attacking ? 0 : 1)) : 0) * alive;
    this.fire = ease(this.fire, smooth(0.5, 0.9, lunge), 18, dt);

    const length = 2.3, reach = (length * DOWN) / 2;
    this.phase = (this.phase + travel / length) % 1;
    const c = this.phase * TAU, breath = Math.sin(time * (rage > 0.3 ? 3.4 : 1.45)) * motion * alive, slow = Math.sin(time * 0.43) * motion * alive;
    this.bend = ease(this.bend, Math.max(-1, Math.min(1, dt > 0 ? turn / dt / 2.5 : 0)), 4, dt);

    // ---- trunk: the weight rolls from leg to leg and dips as each foot takes it ----
    const hips = bones[HIPS]!, bob = Math.cos(c * 2) * 0.028 * gait;
    hips.position.set(REST.x + Math.sin(c + 0.7) * 0.045 * gait + slow * 0.03, REST.y - 0.05 * gait + bob + breath * 0.008 - coil * 0.14 + lunge * 0.03 - flinch * 0.06 - gone * 1.02, REST.z - coil * 0.24 + lunge * 0.3 - flinch * 0.1);
    set(HIPS, coil * -0.1 + lunge * 0.05 + gone * 0.02, Math.sin(c) * 0.05 * gait, Math.sin(c + 0.7) * 0.05 * gait + slow * 0.012 + gone * 0.2);
    set(CHEST, -coil * 0.2 + lunge * 0.1 - breath * 0.006 + Math.cos(c * 2 + 1) * 0.02 * gait, -Math.sin(c) * 0.09 * gait + this.bend * 0.12, -Math.sin(c + 0.7) * 0.04 * gait + gone * 0.1);
    const swell = 1 + (breath * 0.5 + 0.5) * (0.022 + rage * 0.02) + coil * 0.05;
    bones[RIBS]!.scale.set(swell, swell, 1 + (swell - 1) * 0.4);

    // ---- neck and head: each joint answers a little after the one before ----
    this.look = ease(this.look, (1 - gait) * (1 - rage) * alive * (Math.sin(time * 0.31) + 0.6 * Math.sin(time * 0.83 + 1)) * 0.17 * motion + this.bend * 0.3, 2.2, dt);
    for (let i = 0; i < NECKS; i++) {
      const lag = i * 0.55, k = i / (NECKS - 1);
      set(NECK + i, REAR[i]! * coil + THROW[i]! * lunge + DROP[i]! * gone + 0.07 * gait * (1 - k * 1.6) + Math.sin(c * 2 - lag) * 0.03 * gait + Math.sin(time * 1.45 - lag) * 0.014 * motion * alive - flinch * 0.12 * (1 - k * 2),
        this.look * (0.6 + 0.5 * k) * 0.8 + Math.sin(c - lag) * 0.035 * gait + flinch * 0.1 + gone * 0.16, gone * 0.1);
    }
    const shake = Math.sin(time * 34) * 0.012 * lunge * motion;
    set(HEAD, 0.12 + coil * 0.42 - lunge * 0.4 - gait * 0.04 - Math.sin(c * 2 - 2.2) * 0.03 * gait - gone * 1.62 + shake - flinch * 0.25, this.look * 0.7 - Math.sin(c - 1.7) * 0.05 * gait, slow * 0.06 + gone * 0.24);
    set(JAW, -0.07 + (breath * 0.5 + 0.5) * 0.045 + coil * 0.16 + lunge * (0.62 + shake * 3) + flinch * 0.3 + gone * 0.22);

    // ---- tail: a slow sweep that runs down it like a wave, dragged round behind every turn ----
    const drive = Math.sin(time * 0.8) * 0.1 * motion * alive * (1 - gait * 0.6) - Math.sin(c) * 0.11 * gait - this.bend * 0.34 + rage * Math.sin(time * 4.2) * 0.12 * motion;
    for (let i = 0; i < TAILS; i++) {
      this.sway[i] = ease(this.sway[i]!, i ? this.sway[i - 1]! * 1.12 : drive, 6.5 - i * 0.4, dt);
      const flick = Math.sin(time * 1.9 - i * 0.7) * 0.05 * (i / TAILS) * motion * alive;
      set(TAIL + i, (0.05 - i * 0.012) * -gait + coil * (i < 3 ? 0.1 : -0.06) - lunge * (i < 3 ? 0.07 : -0.03) + Math.sin(time * 0.7 - i * 0.6) * 0.02 * motion * alive + gone * LAID[i]!, this.sway[i]! + flick);
    }

    // ---- wings: arm first, then wrist, then the fingers open; closing goes the same way back ----
    const spread = Math.max(coil * 0.85, lunge) + gone * 0.42;
    this.fold = ease(this.fold, 1 - Math.min(1, spread) - gait * 0.03, spread > 1 - this.fold ? 9 : 3, dt);
    this.wrist = ease(this.wrist, this.fold, 8, dt);
    this.flap = ease(this.flap, coil * 0.42 - lunge * 0.2 - gone * 0.95, 10, dt);
    const { fold, wrist } = this, shrug = Math.sin(time * 1.45 - 0.5) * 0.018 * motion * alive + Math.sin(c * 2 - 0.6) * 0.025 * gait;
    for (const side of [1, -1]) {
      const w = WING + (side > 0 ? 0 : 6), y = side, tremble = Math.sin(time * 21 + side) * 0.012 * lunge * motion;
      // turned within its own plane it closes like a fan; the plane itself lies out flat or stands against the flank
      e.set(-0.42 * fold - this.flap * 0.15, y * (0.62 * fold - 0.12 * lunge), y * (0.62 * fold + this.flap + shrug + 0.16 * (1 - fold)) - gone * 0.28, "XZY");
      bones[w]!.quaternion.setFromEuler(e);
      set(w + 1, 0, y * -1.72 * wrist, y * 0.05 * (1 - fold));
      for (let i = 0; i < 4; i++) set(w + 2 + i, 0, y * (FOLDED[i]! * wrist), y * ((this.flap * 0.18 + tremble) * (1 - fold)));
    }

    // ---- legs ----
    for (let n = 0; n < 4; n++) {
      const leg = this.legs[n]!, step = (this.phase + BEAT[n]!) % 1, { front, side, ball } = leg, planted = step < DOWN, k = planted ? step / DOWN : (step - DOWN) / (1 - DOWN), swung = k * k * (3 - 2 * k);
      const z = planted ? reach * (1 - 2 * k) : reach * (2 * swung - 1), lift = planted ? 0 : Math.sin(Math.PI * k ** 0.8) * (front ? 0.24 : 0.2);
      // the heel leaves first, the toes trail through the air and spread to land
      const roll = planted ? 0.5 * smooth(0.72, 1, k) : 0.5 * (1 - smooth(0, 0.55, k)) + (front ? 0.5 : 0.3) * Math.sin(Math.PI * k);
      leg.foot.set(ball.x + side * (coil * 0.05 + gone * (front ? 0.42 : 0.3)), ball.y + lift * gait + (planted ? smooth(0.8, 1, k) * 0.03 * gait : 0), ball.z + z * gait + gone * (front ? 0.5 : 0.16));
      this.plant(leg, leg.lean + roll * gait + gone * (front ? -0.9 : -0.75));
      if (roll) leg.toes.quaternion.multiply(footQ.setFromAxisAngle(ACROSS, (planted ? 0 : roll * 0.9) * gait));
    }
  }
}
/** the four joints of the neck: fallen, drawn back, thrown forward; and how the tail lies when it is over */
const DROP = [0.62, 0.55, 0.42, 0.12], REAR = [-0.42, -0.34, 0.14, 0.5], THROW = [0.42, 0.34, 0.1, -0.3], LAID = [0.14, 0.17, 0.04, 0.01, 0, -0.11, -0.16];
const REST = new Vector3(...joints()[HIPS]!.at), FOLDED = [2.02, 1.62, 1.22, 0.84];
