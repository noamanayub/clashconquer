/** A body going down: a rigid rod hinged at the feet, pulled over by gravity, that bounces a little and settles. */
export interface Topple { angle: number; spin: number; time: number }
export const startTopple = (): Topple => ({ angle: 0.1, spin: 0.9, time: 0 });
const DOWN = Math.PI / 2, LENGTH = 1.8;
/** Advances the fall; returns the speed of the blow when the body strikes the ground this step, else 0. */
export function topple(body: Topple, dt: number) {
  body.time += dt;
  let blow = 0;
  // short steps keep the bounce the same at any frame rate
  for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
    const step = Math.min(left, 1 / 120);
    body.spin += 1.5 * 9.81 / LENGTH * Math.sin(body.angle) * step;
    body.angle += body.spin * step;
    if (body.angle < DOWN) continue;
    body.angle = DOWN;
    blow = Math.max(blow, body.spin);
    body.spin = body.spin > 1.2 ? body.spin * -0.24 : 0;
  }
  return blow > 1.2 ? blow : 0;
}
