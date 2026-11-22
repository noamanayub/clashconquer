import { FARM, civicLineOfSight } from "@clash/shared";

type Point = { x: number; z: number };
type Obstacles = Parameters<typeof civicLineOfSight>[2];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const waypoints = FARM.fields.flatMap((field) => {
  const x = (field.x0 + field.x1) / 2;
  const entrance = (z: number, side: number) => [
    { x, z: z - side * 1.2 }, { x, z: z + side * 1.2 },
    { x: field.x0 - 1.1, z: z + side * 1.2 }, { x: field.x1 + 1.1, z: z + side * 1.2 },
  ];
  return [...entrance(field.z0, -1), ...entrance(field.z1, 1)];
});

export function farmWaypoint(from: Point, goal: Point, obstacles: Obstacles) {
  return residentWaypoint(from, goal, obstacles, waypoints);
}

export function residentWaypoint(from: Point, goal: Point, obstacles: Obstacles, waypoints: readonly Point[]) {
  if (civicLineOfSight(from, goal, obstacles)) return goal;
  const maxDetour = distance(from, goal) + 42;
  const points = [from, goal, ...waypoints.filter((gate) => distance(from, gate) > 0.15 &&
    distance(from, gate) + distance(gate, goal) < maxDetour)];
  const costs = points.map(() => Infinity);
  const previous = points.map(() => -1);
  const visited = new Set<number>();
  costs[0] = 0;
  while (true) {
    let next = -1;
    for (let i = 0; i < points.length; i++) {
      if (!visited.has(i) && costs[i] < (next === -1 ? Infinity : costs[next])) next = i;
    }
    if (next < 0) return goal;
    if (next === 1) break;
    visited.add(next);
    for (let i = 1; i < points.length; i++) {
      if (visited.has(i)) continue;
      const cost = costs[next] + distance(points[next], points[i]);
      if (cost < costs[i] && civicLineOfSight(points[next], points[i], obstacles)) {
        costs[i] = cost;
        previous[i] = next;
      }
    }
  }
  let first = 1;
  while (previous[first] > 0) first = previous[first];
  return points[first];
}
