import { Color, Float32BufferAttribute, PlaneGeometry, Vector3, type BufferGeometry } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CAMP_LAYOUT, campBenchParts, type LandmarkBox } from "@clash/shared";

export function tentSurface(side: number, u: number, v: number) {
  const { tent, ground } = CAMP_LAYOUT;
  const sag = Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
  const fold = (Math.sin(v * Math.PI * 12 + u * 4) * 0.048
    + Math.sin(v * Math.PI * 24 - u * 6) * 0.012) * sag;
  return new Vector3(side * tent.width * u / 2,
    ground + tent.height * (1 - u) - sag * 0.13 + fold, tent.depth * (v - 0.5));
}
export function tentCanopy(side: number, detailed: boolean) {
  const geometry = new PlaneGeometry(1, 1, detailed ? 20 : 6, detailed ? 40 : 12);
  const positions = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
  const { tent } = CAMP_LAYOUT;
  const slope = Math.hypot(tent.width / 2, tent.height);
  for (let i = 0; i < positions.count; i++) {
    const u = positions.getX(i) + 0.5, v = positions.getY(i) + 0.5;
    const point = tentSurface(side, u, v);
    positions.setXYZ(i, point.x, point.y, point.z);
    uv.setXY(i, side * u * slope * 1.25, v * tent.depth * 1.25);
  }
  geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

export function weatherTentCanvas(geometry: BufferGeometry, offset: number) {
  const { ground, tent } = CAMP_LAYOUT;
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i) - ground, z = position.getZ(i) + offset;
    const mud = 1 - Math.min(1, Math.max(0, y) / (0.46 + 0.11 * Math.sin(z * 3.6 + x)));
    const fade = Math.min(1, y / tent.height);
    const wear = Math.sin(z * 1.26 + x * 1.6) * Math.cos(x * 1.27 - y * 1.42);
    colors.set([0.92 + 0.08 * fade + 0.07 * wear - 0.21 * mud,
      0.90 + 0.10 * fade + 0.07 * wear - 0.26 * mud,
      0.86 + 0.14 * fade + 0.07 * wear - 0.31 * mud], i * 3);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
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
