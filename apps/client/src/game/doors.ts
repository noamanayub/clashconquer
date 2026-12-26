import { canReachDoor, doorIsOpen, DOORS, isShield, ITEM_DEFINITIONS, withDoorOpen, type DoorState, type ItemId } from "@clash/shared";
// Client-side door state rides along with movement input,
// so the server and the prediction both collide against exactly the doors this player opened.
let mask: DoorState = 0;
export const doorMask = () => mask;
export const isDoorOpen = (i: number) => doorIsOpen(mask, i);
export const toggleDoor = (i: number) => {
  mask = withDoorOpen(mask, i, !isDoorOpen(i));
};
/** Rapier collider handle -> door index (filled by World when the colliders mount) */
export const doorHandles = new Map<number, number>();
/** which building the local player is inside (camera pulls in) */
export const view = { indoor: null as string | null, floor: 0 };
/** hand-reach animation request from the interact key */
export const reach = { start: -10, dx: 0, dz: 1 };
export const REACH_TIME = 0.9;
/** local combat stance: bare-hand punches enter boxing stance and auto-relax after 4 seconds of no punches */
/** `bash` is the off hand driving its shield forward */
export type PunchKind = "jab" | "cross" | "hook" | "uppercut" | "bash";
export const BOXING_STANCE_TIMEOUT_MS = 4000;
export const combat = {
  attack: -10000,
  attackHand: "weapon" as "weapon" | "offhand",
  punchKind: "jab" as PunchKind,
  lastPunchAt: -10000,
  /** when the player began to drink or eat `using`; it takes DRINK_TIME_MS */
  drink: -10000,
  using: null as ItemId | null,
  /** the stack to use as soon as the bag has closed */
  useNext: null as string | null,
  defend: false,
  boxingStance: false,
};
export const ATTACK_TIME = 0.55;
/** a click this soon after the last blow goes on with the combination */
const COMBO_MS = 1250;
/** with nothing in the right hand both hands fight: fists alternate, and a shield or left-hand weapon joins in */
export const fightsWithBoth = ({ weapon, offhand }: { weapon: ItemId | null; offhand: ItemId | null }) =>
  !weapon && (!offhand || isShield(offhand) || ITEM_DEFINITIONS[offhand].category === "weapon");
/** the hand the next main click strikes with */
export function nextHand(held: { weapon: ItemId | null; offhand: ItemId | null }, now: number): "weapon" | "offhand" {
  if (!fightsWithBoth(held)) return "weapon";
  // a boxer leads with the left; someone behind a shield opens with the free fist
  if (now - combat.attack > COMBO_MS) return held.offhand ? "weapon" : "offhand";
  return combat.attackHand === "weapon" ? "offhand" : "weapon";
}
let lastBlow: { weapon?: PunchKind; offhand?: PunchKind } = {};
/** each hand varies its own punches, whatever the other one threw in between */
export function nextBlow(hand: "weapon" | "offhand", shield: boolean, now: number): PunchKind {
  if (now - combat.lastPunchAt > 2 * COMBO_MS) lastBlow = {};
  const prev = lastBlow[hand];
  return (lastBlow[hand] = shield ? "bash" : hand === "offhand" ? (prev === "jab" ? "hook" : "jab") : prev === "cross" ? "uppercut" : "cross");
}
export function nearestDoor(x: number, y: number, z: number, yaw?: number, max = 2.4) {
  let best: (typeof DOORS)[number] | null = null,
    bd = max;
  for (const d of DOORS) {
    if (!canReachDoor(d, x, y, z, yaw, max)) continue;
    const dist = Math.hypot(x - d.x, z - d.z);
    if (dist < bd) {
      bd = dist;
      best = d;
    }
  }
  return best;
}
