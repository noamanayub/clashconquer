// Where each bird is at a given time, relative to the flock's home. Closed-form, so nothing can drift apart.
const FLOCKS = [
  { count: 13, radius: 46, height: 27, speed: 9.5, spread: 3.4, size: 1, turn: 1 },
  { count: 9, radius: 78, height: 41, speed: 11, spread: 4.6, size: 1.25, turn: -1 },
  { count: 4, radius: 24, height: 17, speed: 7.5, spread: 6, size: 0.8, turn: 1 },
];
export const BIRDS = FLOCKS.reduce((sum, f) => sum + f.count, 0);
const rand = (n: number) => {
  const s = Math.sin(n * 91.345) * 47453.5453;
  return s - Math.floor(s);
};
export const createBirdPose = () => ({ x: 0, y: 0, z: 0, yaw: 0, climb: 0, bank: 0, beat: 0, effort: 0, size: 1 });
export type BirdPose = ReturnType<typeof createBirdPose>;

const point = { x: 0, y: 0, z: 0 };
function position(index: number, slot: number, flock: number, t: number) {
  const f = FLOCKS[flock]!, seed = index * 7 + 3;
  // a wandering loop: the circle's radius breathes, so the flock drifts in and out
  const a = f.turn * (t * f.speed) / f.radius + flock * 2.1 - f.turn * slot * 0.035,
    r = f.radius * (1 + 0.22 * Math.sin(a * 0.37 + flock) + 0.1 * Math.sin(a * 1.6));
  // each bird keeps a loose place in the group, shifting slowly within it
  const ox = (rand(seed) - 0.5) * 2 * f.spread + Math.sin(t * (0.31 + rand(seed + 1) * 0.3) + seed) * f.spread * 0.4,
    oz = (rand(seed + 2) - 0.5) * 2 * f.spread + Math.cos(t * (0.27 + rand(seed + 3) * 0.3) + seed) * f.spread * 0.4;
  point.x = Math.cos(a) * r + ox;
  point.z = Math.sin(a) * r + oz;
  point.y = f.height + Math.sin(a * 0.8 + flock) * 4 + (rand(seed + 4) - 0.5) * f.spread * 0.8 + Math.sin(t * 0.6 + seed) * 0.6;
  return point;
}
export function birdPose(index: number, time: number, out: BirdPose) {
  let flock = 0, slot = index;
  while (slot >= FLOCKS[flock]!.count) slot -= FLOCKS[flock++]!.count;
  const step = 0.2;
  let p = position(index, slot, flock, time - step);
  const ax = p.x, az = p.z, ay = p.y;
  p = position(index, slot, flock, time + step);
  const bx = p.x, bz = p.z, by = p.y;
  p = position(index, slot, flock, time);
  out.x = p.x; out.y = p.y; out.z = p.z;
  const run = Math.hypot(bx - ax, bz - az);
  out.yaw = Math.atan2(bx - ax, bz - az);
  out.climb = Math.atan2(by - ay, run);
  // lean into the turn: compare headings either side of now
  const before = Math.atan2(p.x - ax, p.z - az), after = Math.atan2(bx - p.x, bz - p.z);
  const turn = Math.atan2(Math.sin(after - before), Math.cos(after - before)) / step;
  out.bank = -Math.max(-0.75, Math.min(0.75, turn * 1.5));
  // bursts of flapping between glides; climbing takes work
  const rhythm = Math.sin(time * (0.55 + rand(index) * 0.3) + rand(index + 50) * 6.28);
  out.effort = Math.max(0.05, Math.min(1, 0.5 + rhythm * 1.1 + out.climb * 2));
  out.beat = time * (15 + rand(index + 9) * 4) / Math.sqrt(FLOCKS[flock]!.size) + rand(index + 20) * 6.28;
  out.size = FLOCKS[flock]!.size * (0.9 + rand(index + 30) * 0.2);
  return out;
}
