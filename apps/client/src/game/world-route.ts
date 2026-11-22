import { BUILD_PROJECTS, HUB_ROADS, MAP_COLLIDERS, WORLD_HALF, constructionObstacles, onHubRoad, type ConstructionView } from "@clash/shared";

export type MapPoint = { x: number; z: number };
export type Waypoint = MapPoint & { id: string; name: string };
export type WorldRoute = { points: MapPoint[]; distance: number };
export type RouteRequest = { key: string; from: MapPoint; destination: MapPoint; constructionKey: string };
export type RouteResponse = { key: string; route: WorldRoute | null };
type Box = { left: number; right: number; top: number; bottom: number };
type Grid = { blocked: Uint8Array; edges: Uint8Array; cost: Float32Array; regions?: Int32Array };
type Entry = { cell: number; cost: number; priority: number };

const step = 2;
const origin = -WORLD_HALF + step;
const columns = (WORLD_HALF * 2) / step - 1;
const cells = columns * columns;
const roadCost = 0.72;
const edgeTests = [[-1, 1], [1, 1], [-columns, 2], [columns, 2]] as const;
const limits = (n: number) => Math.max(0, Math.min(columns - 1, n));
const indexAt = (n: number) => limits(Math.round((n - origin) / step));
const cellOf = ({ x, z }: MapPoint) => indexAt(x) + indexAt(z) * columns;
const positionOf = (cell: number): MapPoint => ({ x: origin + (cell % columns) * step, z: origin + Math.floor(cell / columns) * step });

export const routeGridPosition = (n: number) => origin + indexAt(n) * step;
export const routeConstructionKey = (stages?: ConstructionView) => BUILD_PROJECTS.map(({ id }) => stages?.[id] ?? 0).join(",");
export const mapDistance = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.z - b.z);

function mark(grid: Uint8Array, { left, right, top, bottom }: Box, bit: number) {
  const c0 = Math.max(0, Math.ceil((left - origin) / step)), c1 = Math.min(columns - 1, Math.floor((right - origin) / step));
  const r0 = Math.max(0, Math.ceil((top - origin) / step)), r1 = Math.min(columns - 1, Math.floor((bottom - origin) / step));
  for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) grid[row * columns + column] |= bit;
}

function addBox(grid: Grid, box: Box) {
  mark(grid.blocked, box, 1);
  mark(grid.edges, { ...box, left: box.left - step }, 1);
  mark(grid.edges, { ...box, top: box.top - step }, 2);
}

function addObstacles(grid: Grid, obstacles: typeof MAP_COLLIDERS) {
  for (const { position: [x, y, z], size: [width, height, depth] } of obstacles) {
    if (y + height / 2 <= 0.45 || y - height / 2 >= 1.7) continue;
    const w = width / 2 + 0.42, d = depth / 2 + 0.42;
    addBox(grid, { left: x - w, right: x + w, top: z - d, bottom: z + d });
  }
}

let base: Grid | undefined;
let withConstruction: { key: string; grid: Grid } | undefined;
function getGrid(key: string): Grid {
  if (!base) {
    base = { blocked: new Uint8Array(cells), edges: new Uint8Array(cells), cost: new Float32Array(cells) };
    addObstacles(base, MAP_COLLIDERS);
    // Crossing guidance uses the actual bridge lanes and keeps the rest of the river off the route.
    let left = -WORLD_HALF;
    for (const x of [...HUB_ROADS, WORLD_HALF + 4]) {
      const half = x === 0 ? 1.7 : 2.65;
      addBox(base, { left, right: x - half, top: -34, bottom: -24 });
      left = x + half;
    }
    for (let cell = 0; cell < cells; cell++) {
      const { x, z } = positionOf(cell);
      base.cost[cell] = onHubRoad(x, z) ? roadCost : 1;
    }
  }
  const stages = key.split(",").map(Number);
  if (!stages.some(Boolean)) return base;
  if (withConstruction?.key === key) return withConstruction.grid;
  const grid = { ...base, blocked: base.blocked.slice(), edges: base.edges.slice(), regions: undefined };
  addObstacles(grid, constructionObstacles(Object.fromEntries(BUILD_PROJECTS.map(({ id }, index) => [id, stages[index] ?? 0]))));
  withConstruction = { key, grid };
  return grid;
}

function adjacent(grid: Grid, cell: number, offset: number, flag: number) {
  const next = cell + offset;
  if (next < 0 || next >= cells || (flag === 1 && Math.floor(next / columns) !== Math.floor(cell / columns)) ||
    grid.blocked[next] || (grid.edges[Math.min(cell, next)] & flag)) return -1;
  return next;
}

function getRegions(grid: Grid) {
  if (grid.regions) return grid.regions;
  const regions = new Int32Array(cells);
  const queue = new Int32Array(cells);
  let region = 0;
  for (let cell = 0; cell < cells; cell++) {
    if (grid.blocked[cell] || regions[cell]) continue;
    regions[cell] = ++region;
    queue[0] = cell;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      for (const [offset, flag] of edgeTests) {
        const next = adjacent(grid, queue[head], offset, flag);
        if (next < 0 || regions[next]) continue;
        regions[next] = region;
        queue[tail++] = next;
      }
    }
  }
  return (grid.regions = regions);
}

function closestCell(point: MapPoint, regions: Int32Array, requiredRegion?: number) {
  const allowed = (cell: number) => requiredRegion === undefined ? regions[cell] !== 0 : regions[cell] === requiredRegion;
  const center = cellOf(point);
  if (allowed(center)) return center;
  const x = center % columns, z = Math.floor(center / columns);
  let best = -1, distance = Infinity;
  for (let row = limits(z - 12); row <= limits(z + 12); row++) for (let column = limits(x - 12); column <= limits(x + 12); column++) {
    const cell = row * columns + column;
    if (!allowed(cell)) continue;
    const delta = mapDistance(positionOf(cell), point);
    if (delta < distance) { distance = delta; best = cell; }
  }
  return best;
}

function push(queue: Entry[], entry: Entry) {
  let i = queue.length;
  queue.push(entry);
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (queue[parent].priority <= entry.priority) break;
    queue[i] = queue[parent];
    i = parent;
  }
  queue[i] = entry;
}

function pop(queue: Entry[]) {
  const first = queue[0], last = queue.pop()!;
  if (!queue.length) return first;
  let i = 0;
  while (i * 2 + 1 < queue.length) {
    let child = i * 2 + 1;
    if (child + 1 < queue.length && queue[child + 1].priority < queue[child].priority) child++;
    if (queue[child].priority >= last.priority) break;
    queue[i] = queue[child];
    i = child;
  }
  queue[i] = last;
  return first;
}

export function planWorldRoute(from: MapPoint, destination: MapPoint, constructionKey = ""): WorldRoute | null {
  const grid = getGrid(constructionKey);
  const regions = getRegions(grid);
  const start = closestCell(from, regions);
  if (start < 0) return null;
  const goal = closestCell(destination, regions, regions[start]);
  if (goal < 0) return null;
  const goalX = goal % columns, goalZ = Math.floor(goal / columns);
  const heuristic = (cell: number) => (Math.abs(goalX - cell % columns) + Math.abs(goalZ - Math.floor(cell / columns))) * roadCost;
  const scores = new Float64Array(cells).fill(Infinity), parents = new Int32Array(cells);
  const queue: Entry[] = [{ cell: start, cost: 0, priority: heuristic(start) }];
  scores[start] = 0;
  while (queue.length) {
    const current = pop(queue), { cell } = current;
    if (current.cost !== scores[cell]) continue;
    if (cell === goal) {
      const points = [positionOf(goal)];
      let previousStep = 0, distance = 0, next = goal;
      while (next !== start) {
        const parent = parents[next], direction = next - parent;
        if (previousStep && direction !== previousStep) points.push(positionOf(next));
        previousStep = direction;
        distance += step;
        next = parent;
      }
      if (goal !== start) points.push(positionOf(start));
      return { points: points.reverse(), distance };
    }
    for (const [offset, flag] of edgeTests) {
      const next = adjacent(grid, cell, offset, flag);
      if (next < 0) continue;
      const score = current.cost + grid.cost[next];
      if (score >= scores[next]) continue;
      scores[next] = score;
      parents[next] = cell;
      push(queue, { cell: next, cost: score, priority: score + heuristic(next) });
    }
  }
  return null;
}
