import { canReachDoor, doorIsOpen, DOORS, withDoorOpen, type DoorState } from "@clash/shared";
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
export type PunchKind = "jab" | "cross" | "hook" | "uppercut";
export const BOXING_STANCE_TIMEOUT_MS = 4000;
export const combat = {
  attack: -10000,
  attackHand: "weapon" as "weapon" | "offhand",
  punchKind: "jab" as PunchKind,
  lastPunchAt: -10000,
  drink: -10000,
  defend: false,
  boxingStance: false,
};
export const ATTACK_TIME = 0.55;
export function nearestDoor(x: number, y: number, z: number, yaw?: number, max = 1.6) {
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
