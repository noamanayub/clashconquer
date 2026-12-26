import type { ItemId } from "@clash/shared";

// One timeline for using something from the hand: the first-person hands, the avatar and the sound all follow it.
export type UsingKind = "drink" | "sup" | "eat";
export const usingKind = (id: ItemId): UsingKind => (id === "blackglass_bread" ? "eat" : id === "blackglass_stew" ? "sup" : "drink");

/** when the cork leaves the neck, as a part of DRINK_TIME_MS */
export const CORK_POP = 0.25;
/** when each mouthful goes down */
export const MOUTHFULS: Record<UsingKind, readonly number[]> = { drink: [0.52, 0.62, 0.72], sup: [0.42, 0.56, 0.7], eat: [0.26, 0.48, 0.7] };
/** the item is spent, and heals, after the second mouthful */
export const CONSUME_AT = 0.66;

const ramp = (u: number, from: number, to: number) => {
  const x = Math.min(1, Math.max(0, (u - from) / (to - from)));
  return x * x * (3 - 2 * x);
};

/** the first and last moment the hands are out of sight, when they swap what they carry for what is used and back */
export const SWAP = 0.05, BACK = 0.93;

/** once per mouthful: up between the first two times after it, down between the last two */
function each(bites: readonly number[], u: number, rise: number, top: number, fall = 9, end = 10) {
  let total = 0;
  for (const at of bites) total += ramp(u, at + rise, at + top) * (1 - ramp(u, at + fall, at + end));
  return total;
}
const pose = { raise: 0, stow: 0, stowRight: 0, reach: 0, twist: 0, cork: 0, mouth: 0, tip: 0, swallow: 0, left: 1 };
/** every value runs from 0 to 1; `u` is the part of DRINK_TIME_MS that has passed. The same object is filled again by the next call. */
export function usingPose(kind: UsingKind, u: number): Readonly<typeof pose> {
  const bites = MOUTHFULS[kind], drink = kind === "drink", back = 1 - ramp(u, BACK, 1), take = ramp(u, 0, SWAP) * (1 - ramp(u, SWAP, 0.12));
  /** the item, from where it rests to in front of the chest */
  pose.raise = ramp(u, 0, 0.12) * (1 - ramp(u, 0.84, BACK));
  /** the hand that uses it, out of sight to change what it holds */
  pose.stow = take + ramp(u, 0.84, BACK) * back;
  /** the free hand, out of sight to put a weapon away, and again with the cork in it */
  pose.stowRight = drink ? take + ramp(u, 0.29, 0.4) * back : 0;
  /** the free hand, from where it rests to the cork; it leaves with the cork in it */
  pose.reach = drink ? ramp(u, 0.05, 0.14) * (1 - ramp(u, 0.29, 0.4)) : 0;
  pose.twist = drink ? ramp(u, 0.14, CORK_POP) : 0;
  /** 0 in the neck, 1 pulled out */
  pose.cork = drink ? ramp(u, CORK_POP - 0.01, CORK_POP + 0.03) : 0;
  /** the item, from the chest to the lips; food comes back down between bites */
  pose.mouth = kind === "eat" ? each(bites, u, -0.11, -0.02, 0.03, 0.1) : ramp(u, drink ? 0.33 : 0.14, drink ? 0.46 : 0.32) * (1 - ramp(u, 0.77, 0.88));
  pose.tip = kind === "eat" ? 0 : ramp(u, bites[0]! - 0.1, bites[0]!) * (1 - ramp(u, 0.75, 0.84));
  /** the throat, once per mouthful */
  pose.swallow = each(bites, u, -0.03, 0, 0, 0.06);
  /** what is left of it: 1 full, 0 finished */
  pose.left = 1 - each(bites, u, -0.03, 0.05) / bites.length;
  return pose;
}
