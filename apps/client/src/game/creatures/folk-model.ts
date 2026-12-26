// Goblins and orcs: the player's sculpted body brought to other proportions, with a head, feet and gear of their own.
//
// Everything worn is modelled like all clothes in this game: on the average man at rest, in root space, skinned to
// the fifteen bones of the avatar. `Fit.worn` brings it to the creature. Rigid pieces go to `Fit.rigid`, in metres
// from their bone. Three more bones carry what hangs: a cloth in front, one behind, and hair or a tail of fur.
import { Bone, BufferGeometry, Float32BufferAttribute, Skeleton, Vector3 } from "three";
import { clamp, merged, mix, ramp, type RGB, type V3 } from "../avatar-geo";
import { hands } from "../avatar-parts";
import { simplified } from "../avatar-lod";
import { fitted, type BodyShape } from "../body-shape";
import { humanBody } from "../human-body";
import { onBone, skinTouch } from "./sculpt";
import type { Stuff } from "./skin";

export const BONE = { hips: 0, chest: 1, head: 2, armL: 3, elbowL: 4, handL: 5, armR: 6, elbowR: 7, handR: 8, thighL: 9, kneeL: 10, footL: 11, thighR: 12, kneeR: 13, footR: 14, front: 15, back: 16, hair: 17 } as const;
const PARENT = [-1, 0, 1, 1, 3, 4, 1, 6, 7, 0, 9, 10, 0, 12, 13, 0, 0, 2];
/** joints of the average man */
const HIPS = 0.93, HIP = 0.91, HIP_X = 0.088, SHOULDER = 0.19;

export interface Build {
  shape: BodyShape;
  /** lengths against a man's */
  leg: number; trunk: number; arm: number;
  /** thickness against a man's, over what `shape` already does */
  girth: number; armGirth: number; legGirth: number;
  /** radians the spine bends forward between waist and neck, already at rest */
  hunch: number;
  hand: V3; foot: number; head: number;
  /** how far the head sits below and before the end of a man's neck */
  tuck: [down: number, forward: number];
  /** the chest is under clothes: draw it in a little, so it never comes through */
  clad?: boolean;
  /** how far each hand is closed, 0 to 1 */
  grip: [left: number, right: number];
}

const SPINE = 1.1, NECK = 1.54;
/** the middle of the bent back at height y, and how far it leans there */
function spine(y: number, b: Build): V3 {
  const base = HIP * b.leg + (SPINE - HIP) * b.trunk, long = (NECK - SPINE) * b.trunk, s = (y - SPINE) * b.trunk;
  if (s <= 0 || !b.hunch) return [base + s, 0, 0];
  const r = long / b.hunch, a = Math.min(s, long) / r, past = Math.max(0, s - long);
  return [base + r * Math.sin(a) + past * Math.cos(a), r * (1 - Math.cos(a)) + past * Math.sin(a), a];
}
const shin = (y: number, b: Build) => (y < 0.25 ? mix(0.0635 * b.foot, 0.25 * b.leg, (y - 0.06) / 0.19) : y * b.leg);
/** One point of the (already fitted) man to the creature; `n` turns with it. */
function shift(x: number, y: number, z: number, arm: number, b: Build, out: V3, n?: V3) {
  const side = x < 0 ? -1 : 1, X = Math.abs(x), joint = SHOULDER + b.shape.shoulder, [sy, sz, sa] = spine(y, b), low = ramp(0.97, 0.86, y);
  // trunk and legs
  const tx = mix(X * b.girth, HIP_X * b.girth + (X - HIP_X) * b.girth * b.legGirth, low), tz = z * mix(b.girth, b.girth * b.legGirth, low),
    ty = y < HIP ? shin(y, b) : sy, c = Math.cos(sa), s = Math.sin(sa);
  let px = tx, py = ty - tz * s, pz = sz + tz * c;
  const [jy, jz] = spine(1.42, b);
  if (arm > 0) {
    px = mix(px, joint * b.girth + (X - joint) * b.armGirth, arm);
    py = mix(py, jy + (y - 1.42) * b.arm, arm);
    pz = mix(pz, jz + z * b.armGirth, arm);
  }
  out[0] = side * px; out[1] = py; out[2] = pz;
  if (!n) return;
  const wide = arm > 0.5 ? b.armGirth : b.girth * mix(1, b.legGirth, low), tall = arm > 0.5 ? b.arm : y < HIP ? b.leg : b.trunk,
    nx = n[0] / wide, ny = n[1] / tall, nz = n[2] / wide, lean = sa * (1 - arm), l = Math.hypot(nx, ny, nz) || 1;
  n[0] = nx / l; n[1] = (ny * Math.cos(lean) - nz * Math.sin(lean)) / l; n[2] = (nz * Math.cos(lean) + ny * Math.sin(lean)) / l;
}
const joints = (b: Build): V3[] => {
  const sh = SHOULDER + b.shape.shoulder, at = (x: number, y: number, z = 0, arm = 0): V3 => { const o: V3 = [0, 0, 0]; shift(x, y, z, arm, b, o); return o; },
    arm = (s: number) => [at(s * sh, 1.42, 0, 1), at(s * sh, 1.13, 0, 1), at(s * sh, 0.87, 0, 1)], leg = (s: number) => [at(s * HIP_X, HIP), at(s * HIP_X, 0.48), at(s * HIP_X, 0.06)];
  const [, ny, nz] = at(0, NECK), hy = ny - b.tuck[0], hz = nz + b.tuck[1];
  return [at(0, HIPS), at(0, 0.99), [0, hy, hz], ...arm(-1), ...arm(1), ...leg(-1), ...leg(1), at(0, 1.01, 0.12), at(0, 1.01, -0.12), [0, hy + 0.2 * b.head, hz - 0.05]];
};

/** A hand with the fist partly closed, and where its five nails are. */
function claw(side: -1 | 1, grip: number, size: V3) {
  const model = hands()[side < 0 ? 0 : 1], g = new BufferGeometry(), open = model.getAttribute("position"), shut = model.morphAttributes.position![0]!, n0 = model.getAttribute("normal"), n1 = model.morphAttributes.normal![0]!, colour = model.getAttribute("color"),
    count = open.count, pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), v = new Vector3();
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) pos[i * 3 + c] = mix(open.getComponent(i, c), shut.getComponent(i, c), grip) * size[c]!;
    v.set(...([0, 1, 2].map((c) => mix(n0.getComponent(i, c), n1.getComponent(i, c), grip) / size[c]!) as V3)).normalize().toArray(nor, i * 3);
  }
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", model.getAttribute("uv").clone());
  g.setAttribute("color", colour.clone());
  g.setIndex(Array.from(model.index!.array));
  // nails are the only vertices painted redder than full light; each finger is one run of them
  const nails: { at: Vector3; dir: Vector3 }[] = [];
  let run: number[] = [];
  for (let i = 0; i <= count; i++) {
    if (i < count && colour.getX(i) > 1.08 && colour.getY(i) > 0.95) { run.push(i); continue; }
    if (run.length && (i === count || i - run[run.length - 1]! > 12)) {
      const mean = (list: number[]) => list.reduce((s, k) => s.add(v.fromArray(pos, k * 3)), new Vector3()).divideScalar(list.length), half = run.length >> 1, a = mean(run.slice(0, half)), b = mean(run.slice(half));
      nails.push({ at: b, dir: b.clone().sub(a).normalize() });
      run = [];
    }
  }
  return { g, nails };
}

export type Slot = "skin" | Stuff | "glow";
export type Parts = Partial<Record<Slot, BufferGeometry[]>>;
/** the tools a race dresses its body with */
export interface Fit {
  build: Build;
  joints: V3[];
  /** clothes skinned on the average man, brought to this body */
  worn: (g: BufferGeometry) => BufferGeometry;
  /** things laid on `body` itself, brought along with it */
  over: (g: BufferGeometry) => BufferGeometry;
  /** something hard on a bone: metres from the joint, already at its real size */
  rigid: (g: BufferGeometry, bone: number) => BufferGeometry;
  /** the bare man already as thick as this body, for finding points on its skin */
  body: ReturnType<typeof humanBody>;
  nails: { bone: number; at: Vector3; dir: Vector3 }[];
}
export interface FolkModel { near: Partial<Record<Slot, BufferGeometry>>; far: Partial<Record<Slot, BufferGeometry>>; joints: V3[]; build: Build }

const KEPT = new Set(["position", "normal", "uv", "color", "skinIndex", "skinWeight", "aSkin"]);
/** `paint` tints the skin of the body: where on the man (x, y, z), how it faces, 1 on arms; `dress` adds head, feet and gear */
export function folkModel(build: Build, paint: (x: number, y: number, z: number, nz: number, arm: number) => RGB, dress: (fit: Fit) => Parts): FolkModel {
  const at = joints(build), body = humanBody(build.shape), spot: V3 = [0, 0, 0], turn: V3 = [0, 0, 0];
  const armShare = (g: BufferGeometry, i: number) => { const b = g.getAttribute("skinIndex"), w = g.getAttribute("skinWeight"); let a = 0; for (let k = 0; k < 4; k++) if (b.getComponent(i, k) >= 3 && b.getComponent(i, k) <= 8) a += w.getComponent(i, k); return clamp(a); };
  const move = (g: BufferGeometry, tint?: typeof paint) => {
    const out = g.clone(), p = out.getAttribute("position"), n = out.getAttribute("normal"), c = out.getAttribute("color");
    out.userData = {};
    for (let i = 0; i < p.count; i++) {
      const arm = armShare(g, i), x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (tint) { const t = tint(x, y, z, n.getZ(i), arm); c.setXYZ(i, c.getX(i) * t[0], c.getY(i) * t[1], c.getZ(i) * t[2]); }
      turn[0] = n.getX(i) * (x < 0 ? -1 : 1); turn[1] = n.getY(i); turn[2] = n.getZ(i);
      shift(x, y, z, arm, build, spot, turn);
      if (tint && build.clad) { const under = 0.017 * ramp(0.98, 1.02, y) * ramp(1.485, 1.46, y) * ramp(0.27, 0.23, Math.abs(x)); spot[0] -= turn[0] * under * (x < 0 ? -1 : 1); spot[1] -= turn[1] * under; spot[2] -= turn[2] * under; }
      p.setXYZ(i, spot[0], spot[1], spot[2]);
      n.setXYZ(i, turn[0] * (x < 0 ? -1 : 1), turn[1], turn[2]);
    }
    return out;
  };
  const worn = (g: BufferGeometry) => move(fitted(g, build.shape)), rigid = (g: BufferGeometry, bone: number) => onBone(g.translate(...at[bone]!), bone);
  const skin = (["neck", "torso", "arms", "shins"] as const).map((k) => skinTouch(move(body[k]!, paint), 0.06)), nails: Fit["nails"] = [];
  for (const side of [-1, 1] as const) {
    const bone = side < 0 ? BONE.handL : BONE.handR, h = claw(side, build.grip[side < 0 ? 0 : 1], build.hand), c = h.g.getAttribute("color"), t = paint(side * SHOULDER, 0.9, 0, 0, 1);
    for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * t[0], c.getY(i) * t[1], c.getZ(i) * t[2]);
    h.nails.forEach((n) => nails.push({ bone, ...n }));
    skin.push(skinTouch(rigid(h.g, bone), 0.05));
  }
  const parts = dress({ build, joints: at, worn, over: (g) => move(g), rigid, body, nails }), near: FolkModel["near"] = {}, far: FolkModel["far"] = {};
  (parts.skin ??= []).push(...skin);
  for (const [slot, list] of Object.entries(parts) as [Slot, BufferGeometry[]][]) {
    if (!list.length) continue;
    // borrowed clothes may bring attributes that only their own materials read
    for (const piece of list) for (const name of Object.keys(piece.attributes)) if (!KEPT.has(name)) piece.deleteAttribute(name);
    const g = (near[slot] = merged(list)), n = g.getAttribute("normal");
    // where cloth is gathered to nothing there is no normal, and the bloom makes a white flare of such a pixel
    for (let i = 0; i < n.count; i++) if (!(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 0.5)) n.setXYZ(i, 0, 1, 0);
    far[slot] = simplified(near[slot]!, true);
  }
  return { near, far, joints: at, build };
}

/** a fresh set of bones standing at rest */
export function folkBones({ joints: at }: FolkModel) {
  const bones = at.map((p, i) => {
    const bone = new Bone(), up = PARENT[i]!;
    bone.position.set(p[0], p[1], p[2]);
    if (up >= 0) bone.position.sub(new Vector3(...at[up]!));
    return bone;
  });
  bones.forEach((bone, i) => { if (PARENT[i]! >= 0) bones[PARENT[i]!]!.add(bone); });
  bones[0]!.updateMatrixWorld(true);
  return { bones, skeleton: new Skeleton(bones) };
}

/** weight of a hanging cloth: held at the belt, swinging from `bone`, and dragged along by the thighs lower down */
export function hanging(x: number, y: number, bone: number, top = 1.0): { b: number[]; w: number[] } {
  if (y > 1.02) { const up = ramp(1.02, 1.12, y); return { b: [BONE.hips, BONE.chest, 0, 0], w: [1 - up, up, 0, 0] }; }
  const free = ramp(top, top - 0.06, y), leg = 0.18 * ramp(0.9, 0.7, y) * free, right = ramp(-0.06, 0.06, x);
  return { b: [BONE.hips, bone, BONE.thighL, BONE.thighR], w: [1 - free, free - leg, leg * (1 - right), leg * right] };
}
