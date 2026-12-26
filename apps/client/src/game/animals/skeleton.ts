// Where the bones of an animal sit. The skin is hung on them in the worker, the page builds them again to move it.
import { mix, type V3 } from "../avatar-geo";
import type { Shape } from "./shapes";

export const HIPS = 0, LOIN = 1, CHEST = 2, NECK = 3, HEAD = 6, EAR = 7, TAIL = 9, TAILS = 5, SCAP = 14, LEG = 16, MUSCLE = 32, MUSCLES = 5, BONES = 37;
/** The bellies of the muscles, each a bone at the end of another: left and right upper arm, left and right thigh, nape. They swell; nothing hangs on them. */
export const MUSCLE_ON = [LEG, LEG + 4, LEG + 8, LEG + 12, NECK + 1] as const;
/** what each stretch between two joints of the middle line hangs on, from the tip of the tail to the nose */
export const CHAIN = [TAIL + 4, TAIL + 3, TAIL + 2, TAIL + 1, TAIL, HIPS, HIPS, LOIN, CHEST, NECK, NECK + 1, NECK + 2, HEAD] as const;

export interface Joints { at: V3[]; parent: number[]; /** joints of the middle line as height and depth */ line: [number, number][] }
const along = (pts: readonly (readonly number[])[], k: number): [number, number] => {
  let total = 0;
  const steps = pts.slice(1).map((p, i) => { const l = Math.hypot(p[0]! - pts[i]![0]!, p[1]! - pts[i]![1]!); total += l; return l; });
  let left = k * total, i = 0;
  while (i < steps.length - 1 && left > steps[i]!) left -= steps[i++]!;
  const t = left / steps[i]!;
  return [mix(pts[i]![0]!, pts[i + 1]![0]!, t), mix(pts[i]![1]!, pts[i + 1]![1]!, t)];
};
export function joints({ trunk, neck, tail, fore, hind, head, foot }: Shape): Joints {
  const upright = foot.kind === "web", spine = (z: number): [number, number] => { let i = 0; while (i < trunk.length - 2 && trunk[i + 1]![1] < z) i++; const t = Math.max(0, Math.min(1, (z - trunk[i]![1]) / (trunk[i + 1]![1] - trunk[i]![1]))); return [mix(trunk[i]![0], trunk[i + 1]![0], t) + 0.35 * mix(trunk[i]![2], trunk[i + 1]![2], t), z]; };
  const hips: [number, number] = upright ? [0.2, -0.02] : [hind.at[0][1] + 0.03, hind.at[0][2]], chestZ = upright ? 0 : (fore.top?.[2] ?? 0) - 0.1,
    loin: [number, number] = upright ? [0.38, 0] : spine(mix(hips[1], chestZ, 0.5)), chest: [number, number] = upright ? [0.56, 0] : spine(chestZ),
    necks = [0.08, 0.42, 0.72].map((k) => along([...neck.map(([y, z]) => [y, z]), [...head.at]], k)), tails = [0, 0.22, 0.42, 0.62, 0.8].map((k) => along(tail, k)), tip = along(tail, 1),
    nose: [number, number] = [head.at[0] - Math.sin(head.pitch) * head.long, head.at[1] + Math.cos(head.pitch) * head.long];
  const at: V3[] = [], parent: number[] = [], add = (p: number, a: V3) => { parent.push(p); at.push(a); }, mid = ([y, z]: readonly [number, number]): V3 => [0, y, z];
  add(-1, mid(hips)); add(HIPS, mid(loin)); add(LOIN, mid(chest));
  necks.forEach((n, i) => add(i ? NECK + i - 1 : CHEST, mid(n)));
  add(NECK + 2, mid(head.at));
  const cp = Math.cos(head.pitch), sp = Math.sin(head.pitch), L = head.long, [ex, ey, ez] = head.ear?.at ?? [0, 0, 0];
  for (const side of [1, -1]) add(HEAD, [side * ex * L, head.at[0] + (ey * cp - ez * sp) * L, head.at[1] + (ez * cp + ey * sp) * L]);
  tails.forEach((t, i) => add(i ? TAIL + i - 1 : HIPS, mid(t)));
  for (const side of [1, -1]) { const t = fore.top ?? fore.at[0]; add(CHEST, [side * t[0], t[1], t[2]]); }
  for (const leg of [fore, hind]) for (const side of [1, -1]) leg.at.forEach(([x, y, z], i) => add(i ? at.length - 1 : leg === hind ? HIPS : side > 0 ? SCAP : SCAP + 1, [side * x, y, z]));
  for (const leg of [fore, hind]) for (const side of [1, -1]) { const [a, b] = leg.at, k = leg === fore ? 0.3 : 0.42; add(MUSCLE_ON[at.length - MUSCLE]!, [side * mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k) - leg.r[0] * 0.25]); }
  add(NECK + 1, mid(along([...neck.map(([y, z]) => [y, z]), [...head.at]], 0.5)));
  return { at, parent, line: [tip, ...[...tails].reverse(), hips, loin, chest, ...necks, [...head.at], nose] };
}
