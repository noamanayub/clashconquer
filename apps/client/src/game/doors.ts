import { DOORS } from "@clash/shared";
// Client-side door state. The open/closed bitmask rides along with every movement input,
// so the server and the prediction both collide against exactly the doors this player opened.
let mask = 0;
export const doorMask = () => mask;
export const isDoorOpen = (i: number) => ((mask >> i) & 1) === 1;
export const toggleDoor = (i: number) => {
  mask ^= 1 << i;
};
/** Rapier collider handle -> door index (filled by World when the colliders mount) */
export const doorHandles = new Map<number, number>();
/** which building the local player is inside (roofs hide, camera pulls in) */
export const view = { indoor: null as string | null, floor: 0 };
/** hand-reach animation request from the interact key */
export const reach = { start: -10, dx: 0, dz: 1 };
export const REACH_TIME = 0.9;
export function nearestDoor(x: number, y: number, z: number, max = 2.4) {
  let best: (typeof DOORS)[number] | null = null,
    bd = max;
  for (const d of DOORS) {
    if (Math.abs(y - (d.y0 + 1)) > 1.6) continue;
    const dist = Math.hypot(x - d.x, z - d.z);
    if (dist < bd) {
      bd = dist;
      best = d;
    }
  }
  return best;
}
