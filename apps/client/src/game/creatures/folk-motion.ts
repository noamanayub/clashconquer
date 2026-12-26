// How goblins and orcs stand, walk, strike and go down. Feet come first: they are put on the ground by the gait of
// the avatars, brought to the length of these legs, and the legs are solved to reach them. No allocation per frame.
import type { Bone } from "three";
import { clamp, mix, sm } from "../avatar-geo";
import { HIP_REST, gait, gaitPhaseDistance } from "../gait";
import { BONE as B, type FolkModel } from "./folk-model";

type Arm = readonly [forward: number, out: number, bend: number];
export interface Style {
  /** metres the hips sink into the knees, and radians the legs stand apart */
  crouch: number; stance: number;
  /** forward lean of the hips, more of it while moving, and where the face points (+ is down) */
  lean: number; hurry: number; nod: number;
  left: Arm; right: Arm;
  swing: number;
  attack: "chop" | "slash" | "cast";
  /** seconds from the start of an attack until the blow lands: windupMs of its combat profile */
  windup: number;
}
export interface Act { moving: boolean; attacking: boolean; dead: number; hit: number; /** metres travelled since the last frame, in the size of the model */ travel: number; dt: number; time: number; /** 1, or less for people who asked for less motion */ motion: number }

const KEYS = ["lx", "lz", "le", "rx", "rz", "re", "lean", "chX", "chY", "hdX", "hdY", "yaw", "sink", "fwd", "wrist"] as const;
type Pose = Record<(typeof KEYS)[number], number>;
const zero = () => Object.fromEntries(KEYS.map((k) => [k, 0])) as Pose;
export const folkState = () => ({ now: zero(), goal: zero(), phase: 0, speed: 0, going: 0, strike: 0, feet: [{ z: 0, up: 0, pitch: 0 }, { z: 0, up: 0, pitch: 0 }], flap: [0, 0, 0], pull: [0, 0, 0] });
export type FolkState = ReturnType<typeof folkState>;

/** height of the ankle when a sole at this pitch touches the ground, for a man's foot */
const ankle = (pitch: number) => 0.0635 * Math.cos(pitch) + Math.max(-0.078 * Math.sin(pitch), 0, 0.2 * Math.sin(pitch));
const bend = { thigh: 0, knee: 0 };
function reach(down: number, z: number, U: number, L: number) {
  const d = Math.min((U + L) * 0.998, Math.max(Math.abs(U - L) + 0.02, Math.hypot(down, z)));
  bend.thigh = Math.atan2(-z, down) - Math.acos(clamp((U * U + d * d - L * L) / (2 * U * d), -1, 1));
  bend.knee = Math.acos(clamp((d * d - U * U - L * L) / (2 * U * L), -1, 1));
}

export function poseFolk(bones: Bone[], { joints: at, build }: FolkModel, style: Style, s: FolkState, a: Act) {
  const { dt, motion } = a, alive = 1 - a.dead, g = s.goal, c = s.now, still = Math.sin(a.time * 1.6), slow = Math.sin(a.time * 0.41);
  s.speed += (a.travel / Math.max(dt, 1e-3) - s.speed) * (1 - Math.exp(-dt * 10));
  s.going += ((a.moving && alive > 0.5 ? 1 : 0) - s.going) * (1 - Math.exp(-dt * 9));
  const k = 0.97 / build.leg, v = Math.max(0.8, s.speed * k);
  s.phase += gaitPhaseDistance(a.travel * k, v);
  const walk = gait(s.phase, v), beat = Math.cos(s.phase), run = walk.run;

  // ---- what the upper body wants ----
  g.lean = style.lean + style.hurry * s.going;
  g.chX = still * 0.018 * motion + 0.03 * run * s.going; g.chY = -beat * 0.16 * s.going * motion;
  g.yaw = beat * 0.1 * s.going * motion;
  g.hdX = style.nod + Math.sin(a.time * 0.6) * 0.03; g.hdY = (Math.sin(a.time * 0.37) * 0.22 + Math.sin(a.time * 0.9) * 0.08) * (1 - s.going) * motion;
  g.sink = style.crouch + (0.5 + 0.5 * still) * 0.012 * build.leg * motion; g.fwd = 0; g.wrist = 0;
  g.lx = style.left[0] + beat * style.swing * s.going + still * 0.02; g.lz = style.left[1] + slow * 0.02; g.le = style.left[2] - Math.max(0, -beat) * 0.35 * s.going;
  g.rx = style.right[0] - beat * style.swing * 0.55 * s.going - still * 0.02; g.rz = style.right[1] - slow * 0.02; g.re = style.right[2] - Math.max(0, beat) * 0.2 * s.going;
  s.strike = a.attacking && alive > 0.5 ? s.strike + dt : 0;
  if (s.strike > 0) {
    const w = style.windup, t = s.strike % (w + 0.7), up = sm(t / (w * 0.7)), hit = sm((t - w * 0.74) / (w * 0.26)), back = 1 - sm((t - w - 0.2) / 0.45), on = up * back;
    if (style.attack === "chop") {
      g.rx = mix(g.rx, mix(-2.75, -0.62, hit), on); g.rz = mix(g.rz, mix(0.35, -0.12, hit), on); g.re = mix(g.re, mix(-1.35, -0.18, hit), on);
      g.lx = mix(g.lx, mix(-0.95, 0.35, hit), on); g.lz = mix(g.lz, 0.4, on); g.le = mix(g.le, -0.9, on);
      g.chX += mix(-0.26, 0.42, hit) * on; g.chY = mix(0.5, -0.42, hit) * on; g.sink += 0.1 * hit * on * build.leg; g.fwd = 0.1 * hit * on; g.wrist = mix(-0.5, 0.7, hit) * on;
    } else if (style.attack === "slash") {
      g.rx = mix(g.rx, mix(-0.75, -1.5, hit), on); g.rz = mix(g.rz, mix(0.95, -0.35, hit), on); g.re = mix(g.re, mix(-2.0, -0.12, hit), on);
      g.lx = mix(g.lx, mix(-0.9, 0.5, hit), on); g.lz = mix(g.lz, 0.6, on); g.le = mix(g.le, -1.2, on);
      g.chY = mix(0.7, -0.55, hit) * on; g.chX += 0.16 * hit * on; g.sink += 0.12 * on * build.leg; g.fwd = 0.16 * hit * on; g.wrist = mix(-0.3, 0.45, hit) * on;
    } else {
      g.rx = mix(g.rx, mix(-1.25, -0.95, hit), on); g.re = mix(g.re, mix(-1.5, -0.75, hit), on);
      g.lx = mix(g.lx, mix(-0.7, -1.7, hit) + Math.sin(a.time * 22) * 0.03 * motion, on); g.lz = mix(g.lz, mix(0.7, 0.05, hit), on); g.le = mix(g.le, mix(-2.0, -0.2, hit), on);
      g.chX += mix(-0.2, 0.2, hit) * on; g.chY = mix(-0.35, 0.3, hit) * on;
    }
    g.hdY = -g.chY * 0.8;
  }
  g.chX -= 0.34 * a.hit * motion; g.hdX -= 0.3 * a.hit * motion; g.lz += 0.4 * a.hit; g.rz += 0.3 * a.hit;
  if (a.dead > 0) {
    g.lx = -0.5; g.lz = 0.95; g.le = -0.5; g.rx = -0.05; g.rz = 0.8; g.re = -0.15;
    g.chX = -0.12; g.chY = 0.12; g.hdX = 0.25; g.hdY = 0.5; g.lean = 0; g.sink = style.crouch + 0.22 * build.leg;
  }
  const soft = 1 - Math.exp(-dt * (s.strike > 0 ? 26 : 11));
  for (const key of KEYS) c[key] += (g[key] - c[key]) * soft;

  // ---- feet on the ground, hips over them ----
  const hips = bones[B.hips]!, high = at[B.thighL]![1] - c.sink + (walk.hip - HIP_REST) * build.leg * s.going, U = at[B.thighL]![1] - at[B.kneeL]![1], L = at[B.kneeL]![1] - at[B.footL]![1], follow = s.going > 0.9 ? 1 : 1 - Math.exp(-dt * 16);
  hips.position.set(0, high + (at[B.hips]![1] - at[B.thighL]![1]), at[B.hips]![2] + c.fwd);
  hips.rotation.set(c.lean, c.yaw, 0);
  let ahead = 0, behind = 0;
  for (let i = 0; i < 2; i++) {
    const step = i ? walk.right : walk.left, f = s.feet[i]!, side = i ? 1 : -1, first = i ? B.thighR : B.thighL,
      fz = -(0.43 * Math.sin(step.thigh) + 0.42 * Math.sin(step.thigh + step.knee)), down = 0.43 * Math.cos(step.thigh) + 0.42 * Math.cos(step.thigh + step.knee),
      rest = side * (s.strike > 0 ? -0.16 : 0.055) * build.leg;
    f.z += (mix(rest, fz * build.leg, s.going) - f.z) * follow;
    f.up += (Math.max(0, walk.hip - down - ankle(step.foot)) * build.leg * s.going - f.up) * follow;
    f.pitch += (step.foot * s.going - f.pitch) * follow;
    reach((high - ankle(f.pitch) * build.foot - f.up) / Math.cos(style.stance), f.z - c.fwd, U, L);
    bones[first]!.rotation.set(bend.thigh - c.lean, -c.yaw, side * style.stance);
    bones[first + 1]!.rotation.x = bend.knee;
    bones[first + 2]!.rotation.set(f.pitch - bend.thigh - bend.knee, side * 0.16, -side * style.stance);
    ahead = Math.min(ahead, bend.thigh); behind = Math.max(behind, bend.thigh + bend.knee * 0.55);
  }

  // ---- body, arms, head ----
  const bowed = c.lean + c.chX;
  bones[B.chest]!.rotation.set(c.chX, c.chY - c.yaw, 0);
  bones[B.head]!.rotation.set(c.hdX - bowed * 0.85, c.hdY - c.chY * 0.6, 0);
  bones[B.armL]!.rotation.set(c.lx - bowed, 0, -c.lz);
  bones[B.elbowL]!.rotation.x = c.le;
  bones[B.armR]!.rotation.set(c.rx - bowed, 0, c.rz);
  bones[B.elbowR]!.rotation.x = c.re;
  bones[B.handR]!.rotation.x = c.wrist + 1.5 * a.dead; // the wrist gives, so the weapon drops flat

  // ---- what hangs: pushed out by the thighs at once, swinging back ----
  const wind = Math.sin(a.time * 2.1) * 0.03 * motion;
  hang(s, 0, Math.min(0, ahead * 0.8 + 0.12) - c.lean + wind - s.speed * 0.02, dt);
  hang(s, 1, Math.max(0.03, behind * 0.6 - 0.1) - c.lean * 0.5 + wind + s.speed * 0.06, dt);
  hang(s, 2, beat * beat * 0.12 * s.going + s.speed * 0.05 + wind - c.chX * 0.5, dt);
  bones[B.front]!.rotation.x = s.flap[0]!;
  bones[B.back]!.rotation.x = s.flap[1]!;
  bones[B.hair]!.rotation.set(s.flap[2]!, 0, c.hdY * 0.2 + wind);
}
function hang(s: FolkState, i: number, goal: number, dt: number) {
  s.pull[i]! += ((goal - s.flap[i]!) * 90 - s.pull[i]! * 11) * dt;
  s.flap[i]! += s.pull[i]! * dt;
}
