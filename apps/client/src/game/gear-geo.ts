// Shapes a smith, joiner or glassblower would make: turned, flat plates with a worked edge, and beams.
import { Vector3, type BufferGeometry } from "three";
import { TAU, grid, type Shade } from "./avatar-geo";

// uv is in metres throughout, so one tile of iron or timber has the same scale on every piece.

/** revolve [radius, height, shade] around +y, listed upward along the outside; a repeated point is a hard edge */
export const turned = (profile: [r: number, y: number, c?: Shade][], seg = 16) =>
  grid(seg, profile.length - 1, (u, _v, _i, j) => {
    const [r, y, c] = profile[j]!, a = u * TAU;
    return { p: [Math.cos(a) * r, y, -Math.sin(a) * r], uv: [a * profile[0]![0], y + r], c };
  }, { wrapU: true });

export type Point = [x: number, y: number];
/** a ring of a plate: metres in from the outline, height z, shade, and scale about the middle (0 closes the plate) */
export type PlateRing = [inset: number, z: number, shade?: Shade, scale?: number];
/**
 * A flat piece with a worked edge. `outline` runs counter-clockwise seen from +z; `rings` run from the middle
 * of the back round the edge to the middle of the front. Sharp corners and repeated rings stay hard.
 */
export function plate(outline: Point[], rings: PlateRing[], bend: (x: number, y: number) => number = () => 0, uvOf?: (x: number, y: number, along: number, ring: number) => Point) {
  const n = outline.length, points: { x: number; y: number; nx: number; ny: number; along: number }[] = [];
  let along = 0;
  for (let i = 0; i <= n; i++) {
    const [px, py] = outline[(i + n - 1) % n]!, [x, y] = outline[i % n]!, [qx, qy] = outline[(i + 1) % n]!,
      a = Math.hypot(x - px, y - py), b = Math.hypot(qx - x, qy - y),
      n0x = (y - py) / a, n0y = (px - x) / a, n1x = (qy - y) / b, n1y = (x - qx) / b,
      cos = n0x * n1x + n0y * n1y, k = 1 / Math.max(0.35, 1 + cos), point = { x, y, nx: (n0x + n1x) * k, ny: (n0y + n1y) * k, along: along += i ? a : 0 };
    points.push(point);
    if (cos < 0.8 && i && i < n) points.push(point);
  }
  return grid(points.length - 1, rings.length - 1, (_u, _v, i, j) => {
    const o = points[i]!, [inset, z, c, scale = 1] = rings[j]!, x = (o.x - o.nx * inset) * scale, y = (o.y - o.ny * inset) * scale;
    return { p: [x, y, z + bend(x, y)], uv: uvOf?.(x, y, o.along, j) ?? [x, y], c };
  }, { wrapU: true });
}

/**
 * A squared beam with chamfered, worn edges, lying along the path; `up` is its top.
 * v runs along the beam and u round it.
 */
export function beam(path: Vector3[], width: number, depth: number, up: Vector3, chamfer = 0.0015, shade = 1): BufferGeometry {
  const w = width / 2, d = depth / 2, c = chamfer,
    // counter-clockwise seen from the far end, every corner doubled so the faces stay flat
    corners: Point[] = [[w, -d + c], [w, d - c], [w - c, d], [-w + c, d], [-w, d - c], [-w, -d + c], [-w + c, -d], [w - c, -d]],
    ring = corners.flatMap((_, i) => [corners[i]!, corners[(i + 1) % 8]!]),
    last = path.length - 1, tangent = new Vector3(), side = new Vector3(), top = new Vector3(), at = new Vector3();
  let round = 0;
  const roundAt = ring.map(([x, y], i) => (round += i ? Math.hypot(x - ring[i - 1]![0], y - ring[i - 1]![1]) : 0));
  return grid(ring.length - 1, last + 4, (_u, _v, i, j) => {
    const k = Math.min(last, Math.max(0, j - 2)), end = j === 0 || j === last + 4 ? 0 : 1, [x, y] = ring[i]!;
    tangent.copy(path[Math.min(last, k + 1)]!).sub(path[Math.max(0, k - 1)]!).normalize();
    side.crossVectors(up, tangent).normalize();
    top.crossVectors(tangent, side);
    at.copy(path[k]!).addScaledVector(side, x * end).addScaledVector(top, y * end);
    const worn = i % 4 > 1 ? 1.35 : 1;
    return { p: [at.x, at.y, at.z], uv: [roundAt[i]!, path[0]!.distanceTo(path[k]!)], c: shade * worn };
  });
}
