// Verlet cloth for the hero's optional drapery (cape, tassets, scarf): collides with body proxies and trails with motion.
import { BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, type MeshStandardMaterial, Vector3 } from "three";

/** a sphere, or a capsule when it has a second end */
export interface ClothCollider { p: Vector3; q?: Vector3; r: number }
/**
 * What the cloth lies on: it stays on the `normal` side of `point`. Where something is worn over it
 * (a pack or a shield on the back) it is also held flat beneath it, within `gap` of the surface.
 */
export interface ClothSurface {
  point: Vector3;
  normal: Vector3;
  up?: Vector3;
  cover?: { bottom: number; half: number; gap: number } | null;
}

export class Cloth {
  nx: number;
  ny: number;
  pos: Float32Array;
  prev: Float32Array;
  nrm: Float32Array;
  links: number[] = [];
  rest: number[] = [];
  private stiffness: number[] = [];
  geo = new BufferGeometry();
  mesh: Mesh;
  ready = false;
  private previousFrame: Matrix4 | null = null;
  private transport = new Matrix4();
  private particle = new Vector3();
  private centerScratch = new Vector3();
  private backDirScratch = new Vector3();
  private accumulator = 0;
  private rowHeight: number;
  /** the braided hem is heavier than the cloth, so it is moved less by its links and swings longer */
  private inverseMass(p: number) {
    return Math.floor(p / this.nx) >= this.ny - 2 ? 0.55 : 1;
  }
  private widths: number[];
  constructor(nx: number, ny: number, rowWidth: (j: number) => number, len: number, S: number, mat: MeshStandardMaterial) {
    this.nx = nx;
    this.ny = ny;
    this.rowHeight = (len * S) / (ny - 1);
    this.widths = Array.from({ length: ny }, (_, j) => rowWidth(j) * S);
    const n = nx * ny;
    this.pos = new Float32Array(n * 3);
    this.prev = new Float32Array(n * 3);
    this.nrm = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2),
      idx: number[] = [],
      id = (i: number, j: number) => j * nx + i,
      link = (a: number, b: number, stiffness = 1) => {
        const rowA = Math.floor(a / nx), rowB = Math.floor(b / nx),
          xA = ((a % nx) / (nx - 1) - 0.5) * this.widths[rowA],
          xB = ((b % nx) / (nx - 1) - 0.5) * this.widths[rowB];
        this.links.push(a, b);
        this.stiffness.push(stiffness);
        this.rest.push(Math.hypot(xB - xA, (rowB - rowA) * this.rowHeight));
      };
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        uv.set([i / (nx - 1), 1 - j / (ny - 1)], id(i, j) * 2);
        if (i < nx - 1) link(id(i, j), id(i + 1, j));
        if (j < ny - 1) link(id(i, j), id(i, j + 1));
        if (i < nx - 1 && j < ny - 1) {
          link(id(i, j), id(i + 1, j + 1));
          link(id(i + 1, j), id(i, j + 1));
          idx.push(id(i, j), id(i, j + 1), id(i + 1, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1));
        }
        // weak bending springs: enough to round the folds, not enough to hold the cape flat like a board
        if (j < ny - 2) link(id(i, j), id(i, j + 2), 0.12);
        if (i < nx - 2) link(id(i, j), id(i + 2, j), 0.2);
      }
    this.geo.setAttribute("position", new Float32BufferAttribute(this.pos.slice(), 3));
    this.geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    this.mesh = new Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }
  update(
    dt: number,
    inv: Matrix4,
    anchors: Vector3[],
    colliders: ClothCollider[],
    time: number,
    // follow: how much of the body's motion the cloth is carried along with each frame; the rest it
    // has to catch up with through its links, which is what makes it swing and trail
    o: { gravity: number; wind: number; drag: number; damp: number; airflow?: Vector3; follow?: number },
    surface: ClothSurface,
    frame?: Matrix4,
  ) {
    const { nx, ny, pos, prev, nrm } = this,
      n = nx * ny;
    if (frame) {
      if (this.previousFrame && this.ready) {
        this.transport.copy(this.previousFrame).invert().premultiply(frame);
        const follow = o.follow ?? 1;
        for (const buffer of [pos, prev])
          for (let k = 0; k < buffer.length; k += 3) {
            this.particle.fromArray(buffer, k);
            const x = this.particle.x, y = this.particle.y, z = this.particle.z;
            this.particle.applyMatrix4(this.transport);
            buffer[k] = x + (this.particle.x - x) * follow;
            buffer[k + 1] = y + (this.particle.y - y) * follow;
            buffer[k + 2] = z + (this.particle.z - z) * follow;
          }
      }
      (this.previousFrame ??= new Matrix4()).copy(frame);
    }
    if (!this.ready || Math.hypot(pos[0] - anchors[0].x, pos[1] - anchors[0].y, pos[2] - anchors[0].z) > 2) {
      const drop = this.rowHeight,
        center = this.centerScratch.copy(anchors[0]).add(anchors[nx - 1]).multiplyScalar(0.5);
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const a = anchors[i], k = (j * nx + i) * 3;
          const spread = this.widths[j] / this.widths[0];
          pos[k] = center.x + (a.x - center.x) * spread;
          pos[k + 1] = a.y - j * drop;
          pos[k + 2] = center.z + (a.z - center.z) * spread;
          prev[k] = pos[k]; prev[k + 1] = pos[k + 1]; prev[k + 2] = pos[k + 2];
        }
      this.ready = true;
    }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = (j * nx + Math.max(0, i - 1)) * 3, b = (j * nx + Math.min(nx - 1, i + 1)) * 3,
          c = (Math.max(0, j - 1) * nx + i) * 3, d = (Math.min(ny - 1, j + 1) * nx + i) * 3,
          ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2],
          vx = pos[d] - pos[c], vy = pos[d + 1] - pos[c + 1], vz = pos[d + 2] - pos[c + 2],
          nxv = uy * vz - uz * vy, nyv = uz * vx - ux * vz, nzv = ux * vy - uy * vx,
          l = Math.hypot(nxv, nyv, nzv) || 1,
          k = (j * nx + i) * 3;
        nrm[k] = nxv / l;
        nrm[k + 1] = nyv / l;
        nrm[k + 2] = nzv / l;
      }
    const h = 1 / 60, rush = o.airflow?.length() ?? 0;
    this.accumulator += Math.min(dt, 1 / 30);
    const steps = Math.min(2, Math.floor((this.accumulator + 1e-9) / h));
    this.accumulator = Math.max(0, this.accumulator - steps * h);
    for (let s = 0; s < steps; s++) {
      for (let p = nx; p < n; p++) {
        const k = p * 3,
          vx = (pos[k] - prev[k]) * o.damp, vy = (pos[k + 1] - prev[k + 1]) * o.damp, vz = (pos[k + 2] - prev[k + 2]) * o.damp,
          vn = vx * nrm[k] + vy * nrm[k + 1] + vz * nrm[k + 2],
          flutter = o.wind * (0.5 + Math.sin(time * 2.1 + pos[k + 1] * 5 + pos[k] * 3)),
          free = Math.pow(Math.floor(p / nx) / (ny - 1), 1.4),
          wave = Math.sin(time * 5.2 - Math.floor(p / nx) * 0.65 + (p % nx) * 0.9),
          gust = (1 + 0.45 * wave + 0.2 * Math.sin(time * 2.3)) * free;
        prev[k] = pos[k];
        prev[k + 1] = pos[k + 1];
        prev[k + 2] = pos[k + 2];
        pos[k] += vx - nrm[k] * vn * o.drag + nrm[k] * flutter * h * h;
        pos[k + 1] += vy - nrm[k + 1] * vn * o.drag + o.gravity * h * h;
        pos[k + 2] += vz - nrm[k + 2] * vn * o.drag + nrm[k + 2] * flutter * h * h * 0.6;
        if (o.airflow) {
          // folds travel down the cloth and grow with the air rushing past
          const ripple = (wave + 0.6 * Math.sin(time * 9.1 - Math.floor(p / nx) * 1.1 - (p % nx) * 1.4)) * free * (1.6 + rush * 0.55);
          pos[k] += (o.airflow.x * gust + nrm[k] * ripple) * h * h;
          pos[k + 1] += (o.airflow.y * gust + free * Math.sin(time * 4 - p / nx) * 0.7) * h * h;
          pos[k + 2] += (o.airflow.z * gust + nrm[k + 2] * ripple) * h * h;
        }
      }
      for (let i = 0; i < nx; i++) {
        const a = anchors[i], k = i * 3;
        prev[k] = pos[k] = a.x;
        prev[k + 1] = pos[k + 1] = a.y;
        prev[k + 2] = pos[k + 2] = a.z;
      }
      for (let it = 0; it < 4; it++) {
        for (let l = 0; l < this.rest.length; l++) {
          const a = this.links[l * 2], b = this.links[l * 2 + 1],
            ka = a * 3, kb = b * 3,
            dx = pos[kb] - pos[ka], dy = pos[kb + 1] - pos[ka + 1], dz = pos[kb + 2] - pos[ka + 2],
            dist = Math.hypot(dx, dy, dz) || 1e-6,
            wa = a < nx ? 0 : this.inverseMass(a), wb = b < nx ? 0 : this.inverseMass(b),
            w = wa + wb;
          if (!w) continue;
          const diff = ((dist - this.rest[l]) / dist / w) * this.stiffness[l];
          pos[ka] += dx * diff * wa;
          pos[ka + 1] += dy * diff * wa;
          pos[ka + 2] += dz * diff * wa;
          pos[kb] -= dx * diff * wb;
          pos[kb + 1] -= dy * diff * wb;
          pos[kb + 2] -= dz * diff * wb;
        }
        if (it % 2) this.collide(colliders, surface);
      }
      for (let p = nx; p < n; p++) {
        const k = p * 3,
          dx = pos[k] - prev[k], dy = pos[k + 1] - prev[k + 1], dz = pos[k + 2] - prev[k + 2],
          distance = Math.hypot(dx, dy, dz), limit = 3.5 * h;
        if (distance > limit) {
          prev[k] = pos[k] - (dx * limit) / distance;
          prev[k + 1] = pos[k + 1] - (dy * limit) / distance;
          prev[k + 2] = pos[k + 2] - (dz * limit) / distance;
        }
      }
    }
    // the body moves on every rendered frame, the simulation only every 1/60 s
    this.collide(colliders, surface);
    const attr = this.geo.getAttribute("position"),
      v = this.particle;
    for (let p = 0; p < n; p++) {
      v.set(pos[p * 3], pos[p * 3 + 1], pos[p * 3 + 2]).applyMatrix4(inv);
      attr.setXYZ(p, v.x, v.y, v.z);
    }
    attr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
  private collide(colliders: ClothCollider[], { point, normal, up, cover }: ClothSurface) {
    const { nx, ny, pos } = this;
    for (let k = nx * 3; k < nx * ny * 3; k += 3) {
      for (let ci = 0; ci < colliders.length; ci++) {
        const { p, q, r } = colliders[ci]!;
        if (r <= 0) continue;
        let cx = p.x, cy = p.y, cz = p.z;
        if (q) {
          const ax = q.x - cx, ay = q.y - cy, az = q.z - cz,
            t = Math.max(0, Math.min(1, ((pos[k] - cx) * ax + (pos[k + 1] - cy) * ay + (pos[k + 2] - cz) * az) / (ax * ax + ay * ay + az * az || 1)));
          cx += ax * t; cy += ay * t; cz += az * t;
        }
        let dx = pos[k] - cx, dy = pos[k + 1] - cy, dz = pos[k + 2] - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        // a limb that overtook the cloth pushes it back out of the side it is worn on, not through the body
        const side = dx * normal.x + dy * normal.y + dz * normal.z;
        if (side < 0) { dx -= 2 * side * normal.x; dy -= 2 * side * normal.y; dz -= 2 * side * normal.z; }
        const f = r / (Math.sqrt(d2) || 1e-6);
        pos[k] = cx + dx * f;
        pos[k + 1] = cy + dy * f;
        pos[k + 2] = cz + dz * f;
      }
      const dx = pos[k] - point.x, dy = pos[k + 1] - point.y, dz = pos[k + 2] - point.z,
        out = dx * normal.x + dy * normal.y + dz * normal.z;
      let push = Math.max(0, -out);
      if (cover && up) {
        const y = dx * up.x + dy * up.y + dz * up.z,
          x = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - out * out - y * y));
        if (y > cover.bottom && x < cover.half) push ||= Math.min(0, cover.gap - out);
      }
      if (push) {
        pos[k] += normal.x * push;
        pos[k + 1] += normal.y * push;
        pos[k + 2] += normal.z * push;
      }
    }
  }
  /** Ultra-lightweight analytical wind drape for distant NPCs/players (zero Verlet collision overhead). */
  updateSimple(inv: Matrix4, anchors: Vector3[], surface: ClothSurface, time: number, speed: number) {
    const { nx, ny, pos } = this;
    const drop = this.rowHeight;
    const center = this.centerScratch.copy(anchors[0]).add(anchors[nx - 1]).multiplyScalar(0.5);
    const back = this.backDirScratch.copy(surface.normal);
    const attr = this.geo.getAttribute("position"), v = this.particle;
    for (let j = 0; j < ny; j++) {
      const frac = j / (ny - 1);
      const spread = this.widths[j] / this.widths[0];
      const billow = (0.04 + speed * 0.28) * frac * frac;
      for (let i = 0; i < nx; i++) {
        const a = anchors[i], idx = j * nx + i, k = idx * 3;
        const wave = Math.sin(time * 3.8 - j * 0.55 + i * 0.7) * (0.015 + speed * 0.035) * frac;
        let wx = center.x + (a.x - center.x) * spread + back.x * (billow + wave);
        const wy = a.y - j * drop + billow * 0.35;
        let wz = center.z + (a.z - center.z) * spread + back.z * (billow + wave);
        const inside = (wx - surface.point.x) * back.x + (wy - surface.point.y) * back.y + (wz - surface.point.z) * back.z;
        if (j && inside < 0) { wx -= back.x * inside; wz -= back.z * inside; }
        pos[k] = wx; pos[k + 1] = wy; pos[k + 2] = wz;
        v.set(wx, wy, wz).applyMatrix4(inv);
        attr.setXYZ(idx, v.x, v.y, v.z);
      }
    }
    this.ready = false;
    attr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}
