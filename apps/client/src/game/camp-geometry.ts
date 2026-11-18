import { Color, Float32BufferAttribute, PlaneGeometry, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CAMP_LAYOUT, campBenchParts, type LandmarkBox } from "@clash/shared";

export function tentSurface(side: number, u: number, v: number) {
  const { tent, ground } = CAMP_LAYOUT;
  const sag = Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
  const fold = Math.sin(v * Math.PI * 12 + u * 4) * 0.035 * sag;
  return new Vector3(side * tent.width * u / 2,
    ground + tent.height * (1 - u) - sag * 0.13 + fold, tent.depth * (v - 0.5));
}
export function tentCanopy(side: number, detailed: boolean) {
  const geometry = new PlaneGeometry(1, 1, detailed ? 20 : 6, detailed ? 40 : 12);
  const positions = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
  for (let i = 0; i < positions.count; i++) {
    const u = positions.getX(i) + 0.5, v = positions.getY(i) + 0.5;
    const point = tentSurface(side, u, v);
    positions.setXYZ(i, point.x, point.y, point.z);
    uv.setXY(i, u * 3, v * 8);
  }
  geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}
export function benchGeometry(detailed: boolean) {
  return timberPartsGeometry(campBenchParts(), detailed);
}
export function timberPartsGeometry(boxes: LandmarkBox[], detailed: boolean) {
  const parts = boxes.map((part) => {
    const geometry = new RoundedBoxGeometry(part.w, part.h, part.d, detailed ? 2 : 1, detailed ? 0.012 : 0.005);
    const positions = geometry.getAttribute("position"), normals = geometry.getAttribute("normal"), uv = geometry.getAttribute("uv");
    const size = [part.w, part.h, part.d], long = size.indexOf(Math.max(...size));
    const color = new Color(part.color), colors = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      const p = [positions.getX(i), positions.getY(i), positions.getZ(i)];
      const n = [Math.abs(normals.getX(i)), Math.abs(normals.getY(i)), Math.abs(normals.getZ(i))];
      const face = n.indexOf(Math.max(...n)), across = [0, 1, 2].find((axis) => axis !== long && axis !== face) ?? (long + 1) % 3;
      // Every timber has grain along its own length, including vertical legs and cross-braces.
      uv.setXY(i, p[across] / size[across], p[long] / 2.2);
      colors.set([color.r, color.g, color.b], i * 3);
    }
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.translate(part.x, part.y, part.z);
    return geometry;
  });
  const result = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return result;
}
