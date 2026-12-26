import { MOVE, SPAWN, movementVector, type GameInput } from "./index.ts";

export const WORLD_HZ = 30;
export const WORLD_DT = 1 / WORLD_HZ;
export type MotionAnimation = "Idle" | "Walk" | "Run" | "Jump" | "Dodge" | "Block";
export interface MotionState {
  knockbackX?: number;
  knockbackZ?: number;
  x: number;
  y: number;
  z: number;
  vertical: number;
  stamina: number;
  maxStamina?: number;
  grounded: boolean;
  tick: number;
  spentTick: number;
  jumpHeld: boolean;
  dodgeHeld: boolean;
  dodgeUntil: number;
  dodgeReady: number;
  dodgeX: number;
  dodgeZ: number;
  exhausted: boolean;
  facing: number;
  animation: MotionAnimation;
}
export interface MovementCollision {
  x: number;
  y: number;
  z: number;
  grounded: boolean;
}
export const NEUTRAL_INPUT: GameInput = {
  forward: 0,
  right: 0,
  yaw: Math.PI,
  sprint: false,
  jump: false,
  dodge: false,
  walk: false,
};
export function initialMotion(
  position: { x: number; y: number; z: number } = {
    x: SPAWN[0],
    y: SPAWN[1],
    z: SPAWN[2],
  },
): MotionState {
  return {
    ...position,
    vertical: 0,
    stamina: 100,
    grounded: false,
    tick: 0,
    spentTick: 0,
    jumpHeld: false,
    dodgeHeld: false,
    dodgeUntil: 0,
    dodgeReady: 0,
    dodgeX: 0,
    dodgeZ: -1,
    exhausted: false,
    facing: Math.PI,
    animation: "Idle",
  };
}
/** hands down, over the shoulder and back on the feet: filmed rolls take about this long */
export const DODGE_TIME = 0.64;
const DODGE_TICKS = Math.ceil(DODGE_TIME * WORLD_HZ);
/** blows miss while the body is going down and over, not while it gets up */
export const dodgesBlows = (s: MotionState) => s.dodgeUntil - s.tick >= DODGE_TICKS / 2;
/** Fixed-step movement only. The caller supplies the real Rapier collision query. */
export function stepMotion(
  previous: MotionState,
  input: GameInput,
  collide: (desired: { x: number; y: number; z: number }) => MovementCollision,
  shieldEquipped = false,
): MotionState {
  const s = { ...previous, tick: previous.tick + 1 },
    dt = WORLD_DT;
  const braced = shieldEquipped && input.block;
  const moving = !braced && (input.forward !== 0 || input.right !== 0);
  const sprint =
    input.sprint && !input.walk && !input.block && moving && !s.exhausted && s.stamina > 0;
  let velocity = braced ? { x: 0, z: 0 } : movementVector({ ...input, sprint }, s.stamina);
  if (input.block) { velocity.x *= 0.45; velocity.z *= 0.45; s.spentTick = s.tick; }
  if (sprint) {
    s.stamina = Math.max(0, s.stamina - 14 * dt);
    s.spentTick = s.tick;
    if (s.stamina === 0) s.exhausted = true;
  }
  if (!input.sprint && s.stamina >= 20) s.exhausted = false;
  if (!braced && input.jump && !s.jumpHeld && s.grounded) {
    s.vertical = MOVE.jump;
    s.grounded = false;
  }
  s.jumpHeld = input.jump;
  if (
    !braced &&
    input.dodge &&
    !s.dodgeHeld &&
    s.grounded &&
    s.stamina >= 20 &&
    s.tick >= s.dodgeReady
  ) {
    const length = Math.hypot(velocity.x, velocity.z);
    s.dodgeX = length ? velocity.x / length : Math.sin(input.yaw);
    s.dodgeZ = length ? velocity.z / length : Math.cos(input.yaw);
    s.dodgeUntil = s.tick + DODGE_TICKS;
    s.dodgeReady = s.tick + Math.ceil(0.9 * WORLD_HZ);
    s.stamina -= 20;
    s.spentTick = s.tick;
  }
  s.dodgeHeld = input.dodge;
  if (braced) s.dodgeUntil = Math.min(s.dodgeUntil, s.tick);
  const dodging = s.tick < s.dodgeUntil;
  if (dodging) {
    // the push off is quick and getting up is slow
    const speed = MOVE.dodge * (0.36 + 0.36 * ((s.dodgeUntil - s.tick) / DODGE_TICKS));
    velocity = { x: s.dodgeX * speed, z: s.dodgeZ * speed };
  }
  if (!sprint && !dodging && s.tick - s.spentTick > WORLD_HZ)
    s.stamina = Math.min(s.maxStamina ?? 100, s.stamina + 10 * dt);
  velocity.x += s.knockbackX ?? 0; velocity.z += s.knockbackZ ?? 0;
  s.knockbackX = Math.abs(s.knockbackX ?? 0) < 0.05 ? 0 : (s.knockbackX ?? 0) * Math.exp(-12 * dt);
  s.knockbackZ = Math.abs(s.knockbackZ ?? 0) < 0.05 ? 0 : (s.knockbackZ ?? 0) * Math.exp(-12 * dt);
  s.vertical = Math.max(-25, s.vertical + MOVE.gravity * dt);
  const result = collide({
    x: velocity.x * dt,
    y: s.vertical * dt,
    z: velocity.z * dt,
  });
  s.x = Math.max(-MOVE.bounds, Math.min(MOVE.bounds, s.x + result.x));
  s.y += result.y;
  s.z = Math.max(-MOVE.bounds, Math.min(MOVE.bounds, s.z + result.z));
  s.grounded = result.grounded;
  if (s.grounded && s.vertical < 0) s.vertical = -0.1;
  if (s.y < -8) {
    s.x = SPAWN[0];
    s.y = SPAWN[1];
    s.z = SPAWN[2];
    s.vertical = 0;
  }
  if (braced) s.facing = input.yaw;
  else if (moving || dodging) s.facing = Math.atan2(velocity.x, velocity.z);
  s.animation = dodging
    ? "Dodge"
    : !s.grounded
      ? "Jump"
      : braced
        ? "Block"
        : moving
          ? input.walk
            ? "Walk"
            : "Run"
          : "Idle";
  return s;
}
