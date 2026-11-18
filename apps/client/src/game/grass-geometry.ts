import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { grassRandom } from "./grass-layout.ts";

export function grassTuftGeometry(blades: number, distant = false) {
  const positions: number[] = [], a = new Vector3(), b = new Vector3(), normal = new Vector3();
  const normals: number[] = [];
  const tri = (p: number[], q: number[], r: number[]) => {
    positions.push(...p, ...q, ...r);
    normal.crossVectors(a.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]), b.set(r[0] - p[0], r[1] - p[1], r[2] - p[2])).normalize();
    for (let i = 0; i < 3; i++) normals.push(normal.x, normal.y, normal.z);
  };
  for (let k = 0; k < blades; k++) {
    const angle = grassRandom(k + 1) * Math.PI * 2, radius = grassRandom(k + 21) * 0.2;
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
    const facing = grassRandom(k + 40) * Math.PI, fx = Math.cos(facing), fz = Math.sin(facing);
    const height = (distant ? 0.4 : 0.25) + grassRandom(k + 60) * 0.29, width = distant ? 0.065 : 0.016 + grassRandom(k + 80) * 0.011;
    const lean = 0.05 + grassRandom(k + 100) * 0.16, lx = Math.cos(angle + 1.6) * lean, lz = Math.sin(angle + 1.6) * lean;
    const left = [x - fx * width, 0, z - fz * width], right = [x + fx * width, 0, z + fz * width];
    const root = [x, 0, z], keel = [x + lx * 0.35 - fz * 0.012, height * 0.58, z + lz * 0.35 + fx * 0.012];
    const midL = [x - fx * width * 0.6 + lx * 0.35, height * 0.58, z - fz * width * 0.6 + lz * 0.35];
    const midR = [x + fx * width * 0.6 + lx * 0.35, height * 0.58, z + fz * width * 0.6 + lz * 0.35];
    const tip = [x + lx, height, z + lz];
    if (distant) { tri(left, right, tip); continue; }
    tri(left, root, midL); tri(root, keel, midL); tri(root, right, keel); tri(right, midR, keel);
    tri(midL, keel, tip); tri(keel, midR, tip);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += 0.12;
  return geometry;
}
