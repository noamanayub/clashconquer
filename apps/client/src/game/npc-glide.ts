type Flat = { x: number; z: number };

/** Follow a moving target like a spring without bounce, so steps from the server become one even walk. */
export function settle(position: Flat, speed: Flat, target: Flat, time: number, dt: number) {
  if (Math.hypot(target.x - position.x, target.z - position.z) > 6) {
    position.x = target.x; position.z = target.z; speed.x = speed.z = 0;
    return;
  }
  const w = 2 / time, k = Math.exp(-w * dt);
  for (const axis of ["x", "z"] as const) {
    const off = position[axis] - target[axis], pull = (speed[axis] + w * off) * dt;
    speed[axis] = (speed[axis] - w * pull) * k;
    position[axis] = target[axis] + (off + pull) * k;
  }
}
