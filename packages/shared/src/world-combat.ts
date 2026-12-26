export const DRINK_TIME_MS = 2400;
export const STRIKE_CONTACT_MS = 180;
export function withinMeleeArc(from: { x: number; z: number }, to: { x: number; z: number }, yaw: number, range = 3, minimumDot = 0.25) {
  const dx = to.x - from.x, dz = to.z - from.z, distance = Math.hypot(dx, dz);
  return distance <= range && (distance < 0.3 || (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / distance >= minimumDot);
}
export function shieldImpact(damage: number, stamina: number, facing: boolean, blocking: boolean, pressure = 1) {
  const cost = Math.max(12, damage * 0.9) * pressure;
  const blocked = blocking && facing && stamina >= cost;
  return { damage: blocked ? 0 : damage,
    stamina: blocking && facing ? Math.max(0, stamina - cost) : stamina, blocked };
}
