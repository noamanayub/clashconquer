import { BoxGeometry, Color, Float32BufferAttribute, Vector3, type BufferGeometry } from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Signed distance: below zero inside the shape, above zero outside. */
export type Sdf = (x: number, y: number, z: number) => number;
export const roundedBox = (hx: number, hy: number, hz: number, r: number): Sdf => (x, y, z) => {
  const qx = Math.abs(x) - hx + r, qy = Math.abs(y) - hy + r, qz = Math.abs(z) - hz + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
/** Union that melts the two shapes together over a width of `k`. */
export const melt = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** Slides every vertex along the field onto its surface: smooth SDF shapes without a voxel mesher. */
export function settle(source: BufferGeometry, sdf: Sdf) {
  source.deleteAttribute("normal");
  source.deleteAttribute("uv");
  const geometry = mergeVertices(source), p = geometry.getAttribute("position"), v = new Vector3(), n = new Vector3(), e = 0.004;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (let step = 0; step < 8; step++) {
      const d = sdf(v.x, v.y, v.z);
      if (Math.abs(d) < 1e-4) break;
      n.set(sdf(v.x + e, v.y, v.z) - sdf(v.x - e, v.y, v.z), sdf(v.x, v.y + e, v.z) - sdf(v.x, v.y - e, v.z), sdf(v.x, v.y, v.z + e) - sdf(v.x, v.y, v.z - e)).normalize();
      v.addScaledVector(n, -d);
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A weathered boulder slab filling the unit box, moss lying wherever it is level enough to hold it. */
export function slabGeometry() {
  const body = roundedBox(0.5, 0.5, 0.5, 0.16);
  const geometry = settle(new BoxGeometry(1, 1, 1, 10, 5, 9), (x, y, z) => {
    const lump = Math.hypot(x + 0.27, (y + 0.3) * 1.2, z - 0.24) - 0.33, knob = Math.hypot(x - 0.31, (y + 0.32) * 1.1, z + 0.3) - 0.3;
    const relief = 0.03 * Math.sin(x * 9 + z * 5) * Math.cos(z * 8 - y * 6) + 0.016 * Math.sin(x * 21 - z * 17 + y * 11);
    // the top stays level: it is what players stand on
    return melt(melt(body(x, y, z), lump, 0.18), knob, 0.18) + relief * (y > 0.3 ? 0.35 : 1);
  });
  const normal = geometry.getAttribute("normal"), position = geometry.getAttribute("position"), color = new Color(), stone = new Color("#ffffff"), moss = new Color("#6f8a35"), colors: number[] = [];
  for (let i = 0; i < normal.count; i++) {
    const ragged = 0.16 * Math.sin(position.getX(i) * 13 + position.getZ(i) * 7) * Math.sin(position.getZ(i) * 15);
    const level = Math.max(0, Math.min(1, (normal.getY(i) + ragged - 0.45) / 0.35));
    color.copy(stone).multiplyScalar(0.72 + 0.28 * (position.getY(i) + 0.5)).lerp(moss, level * 0.9).toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return geometry;
}
