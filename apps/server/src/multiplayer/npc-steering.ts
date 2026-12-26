import { HUB_ROADS, MOVE, WALK_LOW, civicLineOfSight } from "@clash/shared";

type Point = { x: number; z: number };
type Obstacles = Parameters<typeof civicLineOfSight>[2];

// Local navigation in the manner of Recast/Detour: rasterise what blocks a walker, grow it by the walker's
// radius, flood the free cells, then pull the route tight to the farthest point still in plain sight.
const SIDE = 81, HALF = (SIDE - 1) / 2;
const blocked = new Uint8Array(SIDE * SIDE), cost = new Uint16Array(SIDE * SIDE), parent = new Int32Array(SIDE * SIDE);
const STEP = [1, -1, SIDE, -SIDE], TURN = [SIDE, -SIDE, -1, 1];
const UNSEEN = 65535;

/** Cheap sight test over the rasterised cells, so the exact one only runs on likely candidates. */
function clearLine(a: number, b: number) {
  const ax = a % SIDE, az = (a - ax) / SIDE, dx = (b % SIDE) - ax, dz = (b - (b % SIDE)) / SIDE - az;
  const steps = Math.max(Math.abs(dx), Math.abs(dz)) * 2;
  for (let i = 1; i <= steps; i++) if (blocked[Math.round(az + dz * i / steps) * SIDE + Math.round(ax + dx * i / steps)]) return false;
  return true;
}

/** A free straight walk; whoever ended up inside a counter may still step out of it. */
export const canWalk = (from: Point, to: Point, obstacles: Obstacles) => civicLineOfSight(from, to, obstacles, WALK_LOW) ||
  (!civicLineOfSight(from, from, obstacles, WALK_LOW) && civicLineOfSight(from, to, obstacles));

/** The next point to walk to on the way round whatever stands between `from` and `goal`, or null if boxed in.
 *  Looks closely within 20 m first; a castle or an arena in the way needs the wide view, or the walker turns back for ever. */
export const wayAround = (from: Point, goal: Point, obstacles: Obstacles) =>
  plan(from, goal, obstacles, 0.5, true) ?? plan(from, goal, obstacles, 1, false) ?? plan(from, goal, obstacles, 0.5, false);

/** `arrive`: only a route that ends beside the goal will do */
function plan(from: Point, goal: Point, obstacles: Obstacles, CELL: number, arrive: boolean): Point | null {
  // at least half a cell, or a thin fence would fall between two cells
  const RADIUS = Math.max(0.3, CELL / 2 + 0.01);
  const left = from.x - HALF * CELL, top = from.z - HALF * CELL;
  const at = (cell: number) => ({ x: left + (cell % SIDE) * CELL, z: top + Math.floor(cell / SIDE) * CELL });
  const column = (x: number) => Math.max(0, Math.min(SIDE - 1, x));
  blocked.fill(0);
  const reach = HALF * CELL + RADIUS;
  for (const { position: p, size: s } of obstacles) {
    if (Math.abs(p[0]! - from.x) > s[0]! / 2 + reach || Math.abs(p[2]! - from.z) > s[2]! / 2 + reach) continue;
    // the same height band canWalk uses, so both agree on what is a wall
    if (p[1] + s[1] / 2 < WALK_LOW || p[1] - s[1] / 2 > 1.8) continue;
    const x0 = Math.ceil((p[0] - s[0] / 2 - RADIUS - left) / CELL), x1 = Math.floor((p[0] + s[0] / 2 + RADIUS - left) / CELL);
    const z0 = Math.ceil((p[2] - s[2] / 2 - RADIUS - top) / CELL), z1 = Math.floor((p[2] + s[2] / 2 + RADIUS - top) / CELL);
    for (let z = column(z0); z <= column(z1); z++) blocked.fill(1, z * SIDE + column(x0), z * SIDE + column(x1) + 1);
  }
  // the edge of the world is a wall too
  for (let i = 0; i < SIDE; i++) {
    if (Math.abs(top + i * CELL) >= MOVE.bounds) blocked.fill(1, i * SIDE, (i + 1) * SIDE);
    if (Math.abs(left + i * CELL) >= MOVE.bounds) for (let z = 0; z < SIDE; z++) blocked[z * SIDE + i] = 1;
  }
  const inside = Math.abs(goal.x - from.x) < HALF * CELL && Math.abs(goal.z - from.z) < HALF * CELL;
  if (arrive && !inside) return null;
  const goalCell = inside ? Math.round((goal.z - top) / CELL) * SIDE + Math.round((goal.x - left) / CELL) : -1;
  const start = HALF * SIDE + HALF;
  cost.fill(UNSEEN);
  cost[start] = 0;
  parent[start] = -1;
  // the walker may stand off the grid, right against a fence: the first step has to be a real one
  const open = (cell: number, next: number) => !blocked[next] && (cell !== start || canWalk(from, at(next), obstacles));
  // whole-number step costs allow a bucket per cost instead of a heap
  const buckets: number[][] = [[start]];
  for (let reached = 0; reached < buckets.length && (goalCell < 0 || cost[goalCell] === UNSEEN); reached++) {
    for (const cell of buckets[reached] ?? []) {
      if (cost[cell] !== reached) continue;
      const x = cell % SIDE;
      if (!x || x === SIDE - 1 || cell < SIDE || cell >= SIDE * (SIDE - 1)) continue; // edge cells are ends, not ways
      for (let i = 0; i < 4; i++) {
        const next = cell + STEP[i]!;
        if (!open(cell, next)) continue;
        if (reached + 5 < cost[next]!) { cost[next] = reached + 5; parent[next] = cell; (buckets[reached + 5] ??= []).push(next); }
        // a diagonal needs both of its sides open: no squeezing past corners
        const side = TURN[i]!, diagonal = next + side;
        if (!blocked[cell + side] && open(cell, diagonal) && reached + 7 < cost[diagonal]!) {
          cost[diagonal] = reached + 7; parent[diagonal] = cell; (buckets[reached + 7] ??= []).push(diagonal);
        }
      }
    }
  }
  // Inside the window: the free cell nearest the goal. Beyond it: the edge that makes the whole trip shortest.
  let end = -1, best = Infinity;
  for (let cell = 0; cell < cost.length; cell++) {
    if (cost[cell] === UNSEEN) continue;
    const x = cell % SIDE, z = (cell - x) / SIDE;
    if (!inside && x && z && x < SIDE - 1 && z < SIDE - 1) continue;
    const point = at(cell), rest = Math.hypot(point.x - goal.x, point.z - goal.z);
    const score = inside ? rest + cost[cell]! * 1e-4 : rest + cost[cell]! * (CELL / 5);
    if (score < best) { best = score; end = cell; }
  }
  if (end < 0 || end === start || (arrive && best > 2.5)) return null;
  for (let cell = end; cell !== start; cell = parent[cell]!) {
    const point = at(cell);
    if (clearLine(start, cell) && canWalk(from, point, obstacles)) return point;
    if (parent[cell] === start) return point;
  }
  return null;
}

const RIVER = -29, BANK = 7;
/** Off to the other side of the river? Then head for the handiest bridge, and over it, first. */
export function overBridge(from: Point, goal: Point): Point {
  const side = Math.sign(from.z - RIVER) || 1;
  // on the deck keep straight on to the far bank, not off it at the first sight of the goal
  const deck = Math.abs(from.z - RIVER) < BANK - 0.5 && HUB_ROADS.find((x) => Math.abs(from.x - x) <= 1.5);
  if (deck !== false && deck !== undefined) return { x: Math.max(deck - 1, Math.min(deck + 1, from.x)), z: RIVER + Math.sign(goal.z - RIVER) * BANK };
  if ((goal.z - RIVER) * side >= 0) return goal;
  // between two equal ways the nearer bridge wins
  const detour = (x: number) => Math.abs(from.x - x) * 1.01 + Math.abs(goal.x - x);
  const x = HUB_ROADS.reduce((a, b) => (detour(b) < detour(a) ? b : a));
  const lane = Math.max(x - 1, Math.min(x + 1, from.x));
  const lined = Math.abs(from.x - x) <= 1.5 && Math.abs(from.z - RIVER) <= BANK + 1.5;
  return { x: lane, z: RIVER + (lined ? -side : side) * BANK };
}

const TURN_RATE = 6, GATHER = 4, BRAKE = 6, CREEP = 0.4;
/** One tick of an unhurried walk: turn first, gather speed, ease off for corners and before the goal. */
export function stride(facing: number, speed: number, yaw: number, pace: number, left: number, dt: number) {
  const off = Math.atan2(Math.sin(yaw - facing), Math.cos(yaw - facing));
  const turn = Math.sign(off) * Math.min(Math.abs(off), TURN_RATE * dt);
  const align = Math.max(0, Math.cos(off - turn)) ** 2;
  const wanted = align * Math.min(pace, Math.max(CREEP, Math.sqrt(2 * GATHER * left)));
  return { facing: Math.atan2(Math.sin(facing + turn), Math.cos(facing + turn)), speed: speed < wanted ? Math.min(wanted, speed + GATHER * dt) : Math.max(wanted, speed - BRAKE * dt) };
}

const PERSONAL_SPACE = 0.8;
/** True when stepping to `next` would crowd someone the walker is closing in on. */
export function crowds(from: Point, next: Point, others: readonly Point[]) {
  return others.some((other) => {
    const gap = Math.hypot(next.x - other.x, next.z - other.z);
    return gap < PERSONAL_SPACE && gap < Math.hypot(from.x - other.x, from.z - other.z);
  });
}
