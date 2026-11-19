import { BoxGeometry, BufferGeometry, CylinderGeometry, Matrix4, TorusGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { JAIL_BOXES, JAIL_CELLS, type JailBox } from "@clash/shared";

type V3 = [number, number, number];
export type PrisonMaterial = "stone" | "floor" | "iron" | "wood" | "straw" | "cloth" | "paper" | "flame" | "ember";
export interface PrisonPart { position: V3; size: V3 }
export function prisonBars(position: V3, size: V3): PrisonPart[] {
  if (size[1] < 0.5) return [{ position, size }];
  const alongX = size[0] >= size[2], length = alongX ? size[0] : size[2];
  const count = Math.max(2, Math.ceil(length / 0.48));
  const parts: PrisonPart[] = [];
  for (let i = 0; i <= count; i++) {
    const offset = -length / 2 + length * i / count;
    parts.push({ position: [position[0] + (alongX ? offset : 0), position[1], position[2] + (alongX ? 0 : offset)], size: [0.15, size[1], 0.15] });
  }
  for (const y of [-size[1] / 2 + 0.12, -size[1] * 0.18, size[1] * 0.25, size[1] / 2 - 0.12])
    parts.push({ position: [position[0], position[1] + y, position[2]], size: alongX ? [length + 0.15, 0.16, 0.22] : [0.22, 0.16, length + 0.15] });
  return parts;
}
function builder() {
  const buckets = new Map<PrisonMaterial, BufferGeometry[]>();
  const add = (material: PrisonMaterial, geometry: BufferGeometry, p: V3, r: V3 = [0, 0, 0]) => {
    geometry.applyMatrix4(new Matrix4().makeRotationX(r[0]));
    geometry.applyMatrix4(new Matrix4().makeRotationY(r[1]));
    geometry.applyMatrix4(new Matrix4().makeRotationZ(r[2]));
    geometry.translate(...p);
    const parts = buckets.get(material) ?? []; parts.push(geometry); buckets.set(material, parts);
  };
  const box = (material: PrisonMaterial, p: V3, size: V3, r?: V3) => add(material, new BoxGeometry(...size), p, r);
  const ring = (p: V3, radius: number, r: V3 = [0, 0, 0]) => add("iron", new TorusGeometry(radius, 0.025, 4, 10), p, r);
  const finish = () => [...buckets].map(([material, parts]) => {
    const geometry = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    return { material, geometry };
  });
  return { add, box, ring, finish };
}
export function prisonGateGeometry(width: number, height = 4.4) {
  const b = builder();
  for (const part of prisonBars([0, height / 2, 0], [width, height, 0.22])) b.box("iron", part.position, part.size);
  b.box("iron", [width * 0.27, 1.65, 0.17], [0.48, 0.65, 0.12]);
  b.ring([width * 0.27, 1.68, 0.28], 0.13);
  b.box("wood", [0, height + 0.2, 0], [width + 0.6, 0.3, 0.7]);
  return b.finish();
}
export function prisonGeometry() {
  const b = builder();
  const furniture = (shape: JailBox) => {
    const [x, y, z] = shape.position, [w, h, d] = shape.size, bottom = y - h / 2, top = y + h / 2;
    if (shape.detail === "hearth" || shape.detail === "well") {
      const well = shape.detail === "well";
      b.add("stone", new TorusGeometry(1.25, 0.25, 5, 12), [x, well ? 0.85 : 0.3, z], [Math.PI / 2, 0, 0]);
      b.add("stone", new CylinderGeometry(1.45, 1.5, well ? 0.7 : 0.25, 12, 1, true), [x, well ? 0.4 : 0.15, z]);
      b.add("iron", new CylinderGeometry(well ? 1.15 : 0.9, 0.7, well ? 0.03 : 0.85, 12), [x, well ? 0.4 : 1.1, z]);
      for (const side of [-1, 1]) b.box("wood", [x + side * 1.2, 1.6, z], [0.18, 3.2, 0.18]);
      b.box("wood", [x, 3.15, z], [2.9, 0.25, 0.3]);
      for (let i = 0; i < 10; i++) b.ring([x, 3 - i * 0.13, z], 0.065, [0, i % 2 ? Math.PI / 2 : 0, 0]);
      if (well) b.add("wood", new CylinderGeometry(0.23, 0.18, 0.4, 8), [x, 1.65, z]);
      else for (const dx of [-0.45, 0, 0.45]) b.add("flame", new CylinderGeometry(0.01, 0.2, 0.5, 5), [x + dx, 0.5, z]);
      return;
    }
    if (shape.detail === "barrel") {
      b.add("wood", new CylinderGeometry(w / 2, w * 0.45, h, 10), shape.position);
      for (const yy of [bottom + 0.2, y, top - 0.15]) b.add("iron", new TorusGeometry(w / 2, 0.045, 4, 10), [x, yy, z], [Math.PI / 2, 0, 0]);
      return;
    }
    if (shape.detail === "crate") {
      b.box("wood", shape.position, shape.size);
      for (const dy of [-h * 0.36, h * 0.36]) b.box("iron", [x, y + dy, z], [w + 0.04, 0.09, d + 0.04]);
      for (const dx of [-w * 0.36, w * 0.36]) b.box("wood", [x + dx, y, z + d / 2 + 0.025], [0.13, h, 0.07]);
      return;
    }
    if (shape.detail === "shelf") {
      for (const zSide of [-1, 1]) b.box("wood", [x, y, z + zSide * (d / 2 - 0.1)], [w, h, 0.2]);
      for (const shelfY of [bottom + 0.15, y, top - 0.15]) b.box("wood", [x, shelfY, z], [w, 0.15, d]);
      for (let i = 0; i < 14; i++) {
        const zz = z - d / 2 + 0.6 + i * (d - 1.2) / 14;
        b.box(i % 3 ? "cloth" : "paper", [x, y + 0.45, zz], [w * 0.75, 0.7, 0.25], [0, 0, i % 2 ? 0.08 : 0]);
      }
      return;
    }
    // The solid collision envelope is shared; visible planks and legs replace the old wooden cubes.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box("wood", [x + sx * (w / 2 - 0.2), bottom + h * 0.4, z + sz * (d / 2 - 0.15)], [0.2, h * 0.8, 0.2]);
    b.box("wood", [x, top - 0.14, z], [w, 0.22, d]);
    if (shape.detail === "bed") {
      b.box("straw", [x, top + 0.02, z], [w - 0.12, 0.25, d - 0.12]);
      b.box("cloth", [x, top + 0.17, z + 0.42], [w - 0.08, 0.06, d * 0.55]);
      b.box("cloth", [x, top + 0.22, z - d * 0.32], [w * 0.75, 0.15, 0.6]);
    }
  };
  JAIL_BOXES.forEach((shape, i) => {
    if (shape.kind === "bar") for (const part of prisonBars(shape.position, shape.size)) b.box("iron", part.position, part.size);
    else if (shape.kind === "wood") furniture(shape);
    else b.box(i === 0 || shape.size[1] < 1 && shape.size[0] > 20 ? "floor" : "stone", shape.position, shape.size);
  });
  // Stone buttresses and a crenellated perimeter give the yard the silhouette of a fortress.
  for (const side of [-1, 1]) {
    for (let z = -84; z <= 84; z += 12) {
      b.box("stone", [side * 78.8, 3.5, z], [1.4, 7.3, 1.5]);
      b.box("stone", [side * 79.6, 7.5, z], [2, 1.3, 2]);
    }
    for (let x = -76; x <= 76; x += 8) b.box("stone", [x, 7.5, side * 89.6], [2.8, 1.3, 2]);
    // Covered cloister walks, timber beams and patterned flags along the courtyard.
    b.box("wood", [side * 38, 6.15, 18], [9, 0.28, 56]);
    for (const z of [-5, 10, 25, 40]) b.box("wood", [side * 37, 5.8, z], [11, 0.4, 0.32]);
    for (const z of [-2, 19, 38]) {
      b.box("cloth", [side * 44.3, 3.8, z], [0.1, 2.8, 1.3]);
      b.box("iron", [side * 44.15, 5.3, z], [0.35, 0.12, 1.7]);
    }
    // Weapons displayed in the armory; ledgers and candles in the warden's archive.
    for (const z of [-22, -14, -6, 2, 24, 32]) {
      if (side > 0) {
        b.box("paper", [62, 1.67, 12 + z / 12], [0.8, 0.05, 0.6]);
        continue;
      }
      b.box("wood", [-78.2, 2, z], [0.35, 0.2, 4]);
      for (const offset of [-1, 0, 1]) {
        b.box("wood", [-77.9, 1.7, z + offset], [0.1, 2.7, 0.1]);
        b.box("iron", [-77.9, 3.1, z + offset], [0.23, 0.7, 0.14]);
      }
    }
  }
  // Manacles, chains, chamber pots and straw bundles make every cell inhabited.
  for (const cell of JAIL_CELLS) {
    const x = cell.side * 19.35;
    b.box("iron", [x, 2.2, cell.z - 1.2], [0.13, 0.5, 0.35]);
    for (let i = 0; i < 6; i++) b.ring([x - cell.side * 0.08, 2.15 - i * 0.11, cell.z - 1.2], 0.075, [0, Math.PI / 2, i % 2 ? 0.6 : 0]);
    b.ring([x - cell.side * 0.1, 1.4, cell.z - 1.2], 0.17, [0, Math.PI / 2, 0]);
    b.add("iron", new CylinderGeometry(0.29, 0.23, 0.35, 8, 1, true), [cell.side * 18.6, 0.18, cell.z + 1.5]);
    b.box("straw", [cell.side * 13, 0.04, cell.z - 1.8], [1.8, 0.06, 0.7], [0, cell.side * 0.22, 0]);
    // Open cell door folded into its wall, outside the usable entrance gap.
    for (const part of prisonBars([cell.side * 5.85, 2, cell.z + 0.83], [1.5, 4, 0.18])) b.box("iron", part.position, part.size);
  }
  for (const z of [57, 62.4, 67.8, 73.2, 78.6, 84]) b.box("wood", [0, 5.08, z], [40, 0.28, 0.3]);
  // Repeated sconces are emissive geometry; only the existing room lights illuminate the scene.
  const torches: V3[] = [
    ...[57, 67.8, 78.6].flatMap((z): V3[] => [[-4.8, 3.1, z], [4.8, 3.1, z]]),
    ...[-1, 1].flatMap((s): V3[] => [-22, -2, 22, 42].map((z) => [s * 44.1, 3.1, z])),
    ...[-1, 1].flatMap((s): V3[] => [-45, -65, -82].map((z) => [s * 24.2, 3.1, z])),
  ];
  for (const [x, y, z] of torches) {
    b.box("iron", [x, y - 0.35, z], [0.22, 0.8, 0.22]);
    b.add("wood", new CylinderGeometry(0.075, 0.1, 0.8, 6), [x, y - 0.1, z]);
    b.add("flame", new CylinderGeometry(0.015, 0.18, 0.6, 6), [x, y + 0.4, z]);
    b.add("ember", new CylinderGeometry(0.01, 0.09, 0.42, 5), [x, y + 0.37, z + 0.04]);
  }
  return b.finish();
}
