// Verlet cloth for the hero's optional drapery (cape, tassets, scarf): collides with body proxies and trails with motion.
import { Bone, BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, type MeshStandardMaterial, Skeleton, Vector3 } from "three";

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
    o: { gravity: number; wind: number; drag: number; damp: number; airflow?: Vector3; follow?: number; floor?: number },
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
        if (it % 2) {
          this.collide(colliders, surface);
          if (o.floor !== undefined) {
            for (let k = nx * 3 + 1; k < n * 3; k += 3) {
              if (pos[k]! < o.floor) {
                pos[k] = o.floor;
                prev[k] = Math.max(prev[k]!, o.floor);
              }
            }
          }
        }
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
    // in a roll the cloth drags over the ground
    if (o.floor !== undefined) {
      for (let k = nx * 3 + 1; k < n * 3; k += 3) {
        if (pos[k]! < o.floor) {
          pos[k] = o.floor;
          prev[k] = Math.max(prev[k]!, o.floor);
        }
      }
    }
    // tether guard: no free vertex can ever stretch past its physical fabric length from its anchor
    for (let j = 1; j < ny; j++) {
      const maxDist = j * this.rowHeight * 1.2 + 0.12;
      const maxDistSq = maxDist * maxDist;
      for (let i = 0; i < nx; i++) {
        const a = anchors[i]!, k = (j * nx + i) * 3;
        const dx = pos[k]! - a.x, dy = pos[k + 1]! - a.y, dz = pos[k + 2]! - a.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq > maxDistSq) {
          const scale = maxDist / Math.sqrt(dSq);
          pos[k] = a.x + dx * scale;
          pos[k + 1] = a.y + dy * scale;
          pos[k + 2] = a.z + dz * scale;
          const pdx = prev[k]! - a.x, pdy = prev[k + 1]! - a.y, pdz = prev[k + 2]! - a.z;
          const pSq = pdx * pdx + pdy * pdy + pdz * pdz;
          if (pSq > maxDistSq) {
            const pScale = maxDist / Math.sqrt(pSq);
            prev[k] = a.x + pdx * pScale;
            prev[k + 1] = a.y + pdy * pScale;
            prev[k + 2] = a.z + pdz * pScale;
          }
        }
      }
    }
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

// ---- skirts, robes and coat tails ----
/**
 * A skirt is eight panels round the hips, each hinged at the waist and again at the knee. They are bones
 * of the skeleton after the fifteen of the body, two per panel, and geometry is skinned to them by outfit-cuts.
 * Heights and radii are those of the rest pose in root space.
 */
export const SKIRT = { firstBone: 15, panels: 8, waist: 1, knee: 0.5, rx: 0.165, rz: 0.112 };
const HIPS_Y = 0.93, REST = 0.03;

/** angle from straight down of a line that just clears a circle of radius r, `out` outward and `down` below its start */
const clear = (out: number, down: number, r: number) => Math.atan2(out, down) + Math.asin(Math.min(1, r / (Math.hypot(out, down) || 1e-6)));

/** The body's skeleton with a skirt on it: whenever it is drawn, the legs push the panels out and gravity lets them fall. */
export class SkirtSkeleton extends Skeleton {
  /** upper and lower angle of each panel, and how fast they change */
  readonly angle = new Float32Array(SKIRT.panels * 2);
  private speed = new Float32Array(SKIRT.panels * 2);
  private goal = new Float32Array(SKIRT.panels);
  private legs = Array.from({ length: 4 }, () => new Vector3());
  private inverse = new Matrix4();
  private local = new Matrix4();
  private axis = new Vector3();
  private last = -1;
  override update() {
    const now = performance.now() / 1000;
    this.drape(this.last < 0 ? 0 : Math.min(0.05, now - this.last), now);
    this.last = now;
    super.update();
  }
  /** dt 0 puts the cloth straight where it would come to rest */
  drape(dt: number, time = 0) {
    const { bones, goal, legs, inverse, local, axis } = this, hips = bones[0]!.matrixWorld, n = SKIRT.panels, drop = SKIRT.waist - SKIRT.knee, hinge = SKIRT.waist - HIPS_Y;
    inverse.copy(hips).invert();
    // knees and ankles seen from the hips
    for (let i = 0; i < 4; i++) legs[i]!.setFromMatrixPosition(bones[[10, 13, 11, 14][i]!]!.matrixWorld).applyMatrix4(inverse);
    for (let p = 0; p < n; p++) {
      const c = Math.cos((p / n) * Math.PI * 2), s = Math.sin((p / n) * Math.PI * 2), edge = c * c * SKIRT.rx + s * s * SKIRT.rz;
      let t = REST + 0.012 * Math.sin(time * 1.3 + p * 2);
      for (let i = 0; i < 4; i++) {
        const q = legs[i]!, out = q.x * c + q.z * s - edge, down = hinge - q.y;
        if (i < 2) t = Math.max(t, clear(out, down, 0.085));
        // a foot swung up above the fold lifts the upper half as well
        else if (out > 0 && down < drop + 0.1) t = Math.max(t, clear(out, down, 0.07) * Math.min(1, (drop + 0.1 - down) * 5));
      }
      goal[p] = Math.min(1.8, t);
    }
    for (let p = 0; p < n; p++) {
      const c = Math.cos((p / n) * Math.PI * 2), s = Math.sin((p / n) * Math.PI * 2), edge = c * c * SKIRT.rx + s * s * SKIRT.rz,
        upper = this.swing(p * 2, Math.max(goal[p]!, 0.38 * Math.max(goal[(p + 1) % n]!, goal[(p + n - 1) % n]!)), dt),
        foldOut = edge + Math.sin(upper) * drop, foldDown = Math.cos(upper) * drop;
      let t = REST;
      for (let i = 2; i < 4; i++) {
        const q = legs[i]!, out = q.x * c + q.z * s - foldOut, down = hinge - q.y - foldDown;
        if (out > -0.2) t = Math.max(t, clear(out, down, 0.085) * Math.min(1, Math.max(0, down * 5 + 0.5)));
      }
      const lower = this.swing(p * 2 + 1, Math.min(1.5, t), dt);
      axis.set(-s, 0, c);
      local.makeRotationAxis(axis, upper).setPosition(c * SKIRT.rx, hinge, s * SKIRT.rz);
      bones[SKIRT.firstBone + p * 2]!.matrixWorld.multiplyMatrices(hips, local);
      const grow = Math.sin(upper) * drop;
      local.makeRotationAxis(axis, lower).setPosition(c * (SKIRT.rx + grow), hinge - foldDown, s * (SKIRT.rz + grow));
      bones[SKIRT.firstBone + p * 2 + 1]!.matrixWorld.multiplyMatrices(hips, local);
    }
  }
  /** cloth is pushed out at once, falls back on a loose spring, and never goes through what pushed it */
  private swing(i: number, goal: number, dt: number) {
    const { angle, speed } = this;
    if (!dt) { speed[i] = 0; return (angle[i] = goal); }
    speed[i]! += ((goal - angle[i]!) * 70 - speed[i]! * 9) * dt;
    angle[i]! += speed[i]! * dt;
    if (angle[i]! < goal) { speed[i] = Math.max(0, speed[i]!, Math.min(2.5, (goal - angle[i]!) / dt)); angle[i] = goal; }
    return angle[i]!;
  }
}
/** `body` are the fifteen bones in their rest pose; the panels are not in the scene, so they cost nothing to traverse */
export function skirtSkeleton(body: Bone[]) {
  const hips = body[0]!.matrixWorld, at = new Matrix4(),
    panels = Array.from({ length: SKIRT.panels * 2 }, (_, i) => {
      const bone = new Bone(), a = ((i >> 1) / SKIRT.panels) * Math.PI * 2;
      at.makeTranslation(Math.cos(a) * SKIRT.rx, (i % 2 ? SKIRT.knee : SKIRT.waist) - HIPS_Y, Math.sin(a) * SKIRT.rz);
      bone.matrixWorld.multiplyMatrices(hips, at);
      return bone;
    });
  return new SkirtSkeleton([...body, ...panels]);
}
