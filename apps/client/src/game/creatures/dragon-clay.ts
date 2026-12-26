// Modelling clay of the great beasts: grids wrapped round a field of melted rods, swept horns, and the bones they hang on.
import { BufferAttribute, BufferGeometry, Vector3 } from "three";
import { smoothPath, TAU, type V3 } from "../avatar-geo";
import type { Sdf } from "../sdf";

/** from here, this thick, to there, that thick */
export type Rod = readonly [ax: number, ay: number, az: number, ar: number, bx: number, by: number, bz: number, br: number];
/** the same rod on the left and on the right */
export const pair = (...[ax, ay, az, ar, bx, by, bz, br]: Rod): Rod[] => [[ax, ay, az, ar, bx, by, bz, br], [-ax, ay, az, ar, -bx, by, bz, br]];

/** Tapered rods melted into one body over a width of `blend`. */
export function flesh(rods: readonly Rod[], blend: number): Sdf {
  const n = rods.length, a = new Float64Array(n * 9);
  rods.forEach(([x, y, z, r, u, v, w, s], i) => a.set([x, y, z, r, u - x, v - y, w - z, s - r, 1 / ((u - x) ** 2 + (v - y) ** 2 + (w - z) ** 2 || 1e-6)], i * 9));
  return (x, y, z) => {
    let d = 9;
    for (let i = 0; i < a.length; i += 9) {
      const px = x - a[i]!, py = y - a[i + 1]!, pz = z - a[i + 2]!, bx = a[i + 4]!, by = a[i + 5]!, bz = a[i + 6]!;
      let k = (px * bx + py * by + pz * bz) * a[i + 8]!;
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      const u = px - bx * k, v = py - by * k, w = pz - bz * k, e = Math.sqrt(u * u + v * v + w * w) - a[i + 3]! - a[i + 7]! * k, h = blend - Math.abs(d - e);
      d = (e < d ? e : d) - (h > 0 ? (h * h) / blend * 0.25 : 0);
    }
    return d;
  };
}
/** walks from inside the field straight out to its surface */
export function outward(f: Sdf, x: number, y: number, z: number, dx: number, dy: number, dz: number) {
  let t = 0;
  for (let i = 0; i < 12; i++) {
    const d = f(x + dx * t, y + dy * t, z + dz * t);
    if (d > -0.0015) break;
    t -= d;
  }
  return t;
}
export function slope(f: Sdf, x: number, y: number, z: number, out: V3, e = 0.006) {
  const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e),
    nx = a - b - c + d, ny = c + d - a - b, nz = b + d - a - c, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
}

/** One point of a surface, filled in by whoever models it. */
export class Spot {
  p: V3 = [0, 0, 0];
  n: V3 = [0, 0, 0];
  uv: [number, number] = [0, 0];
  /** four free numbers for the material */
  tone: [number, number, number, number] = [1, 1, 1, 1];
  bone: [number, number, number, number] = [0, 0, 0, 0];
  pull: [number, number, number, number] = [1, 0, 0, 0];
  hang(...pairs: number[]) { for (let i = 0; i < 4; i++) { this.bone[i] = pairs[i * 2] ?? 0; this.pull[i] = pairs[i * 2 + 1] ?? 0; } }
}
interface Sheet { rows: number; cols: number; /** first and last column are the same line */ round?: boolean; /** the caller gives the normals */ shaded?: boolean; flip?: boolean }

/** Collects grids into one skinned geometry, and a second index over the same points that uses a quarter of them. */
export class Clay {
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = []; private tone: number[] = []; private bone: number[] = []; private pull: number[] = [];
  private near: number[] = []; private far: number[] = [];
  private spot = new Spot();
  get count() { return this.pos.length / 3; }

  sheet({ rows, cols, round, shaded, flip }: Sheet, at: (row: number, col: number, s: Spot) => void) {
    const start = this.count, w = cols + 1, { spot: s, pos, nor } = this;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      at(j, i, s);
      pos.push(...s.p); nor.push(...s.n); this.uv.push(...s.uv); this.tone.push(...s.tone); this.bone.push(...s.bone); this.pull.push(...s.pull);
    }
    if (!shaded) this.shade(start, rows, cols, !!round, !!flip);
    for (const [list, step] of [[this.near, 1], [this.far, 2]] as const)
      for (let j = 0; j < rows; j += step) for (let i = 0; i < cols; i += step) {
        const a = start + j * w + i, b = start + j * w + Math.min(cols, i + step), c = start + Math.min(rows, j + step) * w + i, d = c + b - a;
        if (flip) list.push(a, c, b, b, c, d); else list.push(a, b, c, b, d, c);
      }
  }
  private shade(start: number, rows: number, cols: number, round: boolean, flip: boolean) {
    const { pos, nor } = this, w = cols + 1, side = flip ? -1 : 1;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      // the point of a horn has no width: it takes the slope of the ring before it
      const row = Math.max(1, Math.min(rows - 1, j)), l = start + row * w + (i ? i - 1 : round ? cols - 1 : 0), r = start + row * w + (i < cols ? i + 1 : round ? 1 : cols),
        u = start + Math.max(0, j - 1) * w + i, d = start + Math.min(rows, j + 1) * w + i,
        ax = pos[r * 3]! - pos[l * 3]!, ay = pos[r * 3 + 1]! - pos[l * 3 + 1]!, az = pos[r * 3 + 2]! - pos[l * 3 + 2]!, bx = pos[d * 3]! - pos[u * 3]!, by = pos[d * 3 + 1]! - pos[u * 3 + 1]!, bz = pos[d * 3 + 2]! - pos[u * 3 + 2]!,
        nx = (ay * bz - az * by) * side, ny = (az * bx - ax * bz) * side, nz = (ax * by - ay * bx) * side, len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1, k = (start + j * w + i) * 3;
      nor[k] = nx / len; nor[k + 1] = ny / len; nor[k + 2] = nz / len;
    }
  }

  /**
   * Skin wrapped round the inside line `spine`, closed at both ends. `top` is where column 0 looks. `dress` finishes each point:
   * `s` counts the points of the spine passed so far, `round` runs 0 (top) to 1 (below) and back to 2.
   */
  husk(f: Sdf, spine: readonly V3[], { cols, per, top, even, caps = 3, light = f, place = [0, 0, 0, 1] }: { cols: number; per: number; top: V3; /** left and right alike: only one half is worked out */ even?: boolean; caps?: number; /** the field that shades it, when more than this part melts together there */ light?: Sdf; /** moved here and made this many times larger once modelled */ place?: readonly [number, number, number, number] }, dress: (spot: Spot, s: number, round: number) => void) {
    const [mx, my, mz, big] = place, path = smoothPath(spine.map((p) => new Vector3(...p)), per), n = path.length, rows = n - 1 + caps * 2, w = cols + 1, start = this.count, hint = new Vector3(...top), t = new Vector3(), up = new Vector3(), side = new Vector3();
    let along = 0, wide = 0.1;
    this.sheet({ rows, cols, round: true, shaded: true, flip: true }, (j, i, spot) => {
      const c = path[Math.max(0, Math.min(n - 1, j - caps))]!;
      if (i === 0) {
        const at = Math.max(0, Math.min(n - 1, j - caps)), before = path[Math.max(0, at - 1)]!;
        t.copy(path[Math.min(n - 1, at + 1)]!).sub(before).normalize();
        up.copy(hint).addScaledVector(t, -hint.dot(t)).normalize();
        side.crossVectors(up, t);
        if (j > caps && j < rows - caps) along += c.distanceTo(before) / (wide * Math.PI);
        else along += 0.5 / caps;
      }
      const half = even && i * 2 > cols;
      if (half) {
        const k = start + j * w + cols - i;
        for (let a = 0; a < 3; a++) { spot.p[a] = this.pos[k * 3 + a]! * (a ? 1 : -1); spot.n[a] = this.nor[k * 3 + a]! * (a ? 1 : -1); }
      } else {
        // closer together where the ray runs far out along the side
        const a = (i / cols) * TAU, end = j < caps ? j / caps - 1 : j > rows - caps ? 1 - (rows - j) / caps : 0, tip = Math.sign(end) * Math.abs(end) ** 1.4, ring = Math.cos(tip * Math.PI / 2), on = Math.sin(tip * Math.PI / 2), cu = Math.cos(a) * ring, cs = Math.sin(a) * ring,
          dx = up.x * cu + side.x * cs + t.x * on, dy = up.y * cu + side.y * cs + t.y * on, dz = up.z * cu + side.z * cs + t.z * on, r = outward(f, c.x, c.y, c.z, dx, dy, dz);
        spot.p[0] = c.x + dx * r; spot.p[1] = c.y + dy * r; spot.p[2] = c.z + dz * r;
        slope(light, spot.p[0], spot.p[1], spot.p[2], spot.n);
        // the skin's pattern is as wide as the body is, so scales shrink toward the tip of a tail
        if (i === cols >> 2 && !tip) wide = Math.max(0.03, r);
      }
      const round = (i / cols) * 2;
      spot.uv[0] = round > 1 ? 2 - round : round;
      spot.uv[1] = along;
      dress(spot, Math.max(0, Math.min(n - 1, j - caps)) / per, round);
      if (!half) { spot.p[0] = spot.p[0] * big + mx; spot.p[1] = spot.p[1] * big + my; spot.p[2] = spot.p[2] * big + mz; }
    });
  }

  /** A horn, tooth, claw or bone: rings of `radius(t)` along a curve, squeezed by `flat` across the `up` direction. */
  spike(points: readonly V3[], { cols = 6, per = 4, radius, flat = 1, up = [0, 1, 0], tile = 3 }: { cols?: number; per?: number; radius: (t: number, round: number) => number; flat?: number; up?: V3; tile?: number }, dress: (spot: Spot, t: number, round: number) => void) {
    const path = smoothPath(points.map((p) => new Vector3(...p)), per), rows = path.length - 1, hint = new Vector3(...up), t = new Vector3(), u = new Vector3(), side = new Vector3();
    this.sheet({ rows, cols, round: true, flip: true }, (j, i, spot) => {
      const c = path[j]!;
      if (i === 0) {
        t.copy(path[Math.min(rows, j + 1)]!).sub(path[Math.max(0, j - 1)]!).normalize();
        // the frame is handed on from ring to ring, so a horn may turn any way without twisting shut
        if (!j) { if (Math.abs(hint.dot(t)) > 0.9) hint.set(0, 0, 1); } else hint.copy(u);
        u.copy(hint).addScaledVector(t, -hint.dot(t)).normalize();
        side.crossVectors(u, t).multiplyScalar(flat);
      }
      const a = (i / cols) * TAU, r = radius(j / rows, a), cu = Math.cos(a) * r, cs = Math.sin(a) * r;
      spot.p[0] = c.x + u.x * cu + side.x * cs; spot.p[1] = c.y + u.y * cu + side.y * cs; spot.p[2] = c.z + u.z * cu + side.z * cs;
      spot.uv[0] = i / cols; spot.uv[1] = (j / rows) * tile;
      dress(spot, j / rows, a);
    });
  }

  /** Works the normals out again from the triangles made since `from`, for points moved after the field gave them one. A triangle with a side longer than `torn` spans a fold: no crack runs over it. */
  reshade([v0, n0]: readonly [number, number, number], torn: number) {
    const { pos, nor, near } = this;
    // points on the seam and at the poles lie on top of each other: they are lit as one
    const same = new Map<string, number>(), one = new Int32Array(this.count - v0);
    for (let i = v0; i < this.count; i++) { const key = `${pos[i * 3]!.toFixed(4)},${pos[i * 3 + 1]!.toFixed(4)},${pos[i * 3 + 2]!.toFixed(4)}`, had = same.get(key); if (had === undefined) same.set(key, i); one[i - v0] = had ?? i; nor[i * 3] = nor[i * 3 + 1] = nor[i * 3 + 2] = 0; }
    for (let t = n0; t < near.length; t += 3) {
      const a = one[near[t]! - v0]! * 3, b = one[near[t + 1]! - v0]! * 3, c = one[near[t + 2]! - v0]! * 3, ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!, vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!, nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz) > torn * torn) for (let k = 0; k < 3; k++) this.tone[near[t + k]! * 4] = 1;
      for (const k of [a, b, c]) { nor[k] = nor[k]! + nx; nor[k + 1] = nor[k + 1]! + ny; nor[k + 2] = nor[k + 2]! + nz; }
    }
    for (let i = v0; i < this.count; i++) { const k = one[i - v0]! * 3, l = Math.hypot(nor[k]!, nor[k + 1]!, nor[k + 2]!) || 1, x = nor[k]! / l, y = nor[k + 1]! / l, z = nor[k + 2]! / l; nor[i * 3] = x; nor[i * 3 + 1] = y; nor[i * 3 + 2] = z; }
  }

  /** where the next point and triangle will go, for `mirror` */
  mark() { return [this.count, this.near.length, this.far.length] as const; }
  /** Copies everything made since `from` to the other side; `mate` names the bone that takes over from each bone. */
  mirror([v0, n0, f0]: readonly [number, number, number], mate: (bone: number) => number) {
    const v1 = this.count, shift = v1 - v0;
    for (let i = v0; i < v1; i++) {
      this.pos.push(-this.pos[i * 3]!, this.pos[i * 3 + 1]!, this.pos[i * 3 + 2]!);
      this.nor.push(-this.nor[i * 3]!, this.nor[i * 3 + 1]!, this.nor[i * 3 + 2]!);
      this.uv.push(this.uv[i * 2]!, this.uv[i * 2 + 1]!);
      for (let c = 0; c < 4; c++) { this.tone.push(this.tone[i * 4 + c]!); this.bone.push(mate(this.bone[i * 4 + c]!)); this.pull.push(this.pull[i * 4 + c]!); }
    }
    for (const [list, from] of [[this.near, n0], [this.far, f0]] as const) for (let i = from, end = list.length; i < end; i += 3) list.push(list[i]! + shift, list[i + 2]! + shift, list[i + 1]! + shift);
  }

  /** the finished points as plain arrays, which is all that can cross from a worker to the page */
  pack() {
    const index = (list: number[]) => (this.count > 65535 ? new Uint32Array(list) : new Uint16Array(list));
    return { pos: new Float32Array(this.pos), nor: new Float32Array(this.nor), uv: new Float32Array(this.uv), tone: new Float32Array(this.tone), bone: new Uint8Array(this.bone), pull: new Float32Array(this.pull), near: index(this.near), far: index(this.far) };
  }
}
export type Packed = ReturnType<Clay["pack"]>;
export interface Built { near: BufferGeometry; far: BufferGeometry }

/** Geometry from the packed arrays; `tone` is the name the material knows the four free numbers by. The far one is a shorter index over the same points. */
export function unpack(clay: Packed, tone = "tone"): Built {
  const near = new BufferGeometry(), far = new BufferGeometry(),
    made = { position: new BufferAttribute(clay.pos, 3), normal: new BufferAttribute(clay.nor, 3), uv: new BufferAttribute(clay.uv, 2), [tone]: new BufferAttribute(clay.tone, 4), skinIndex: new BufferAttribute(clay.bone, 4), skinWeight: new BufferAttribute(clay.pull, 4) };
  for (const [g, index] of [[near, clay.near], [far, clay.far]] as const) {
    for (const name of Object.keys(made)) g.setAttribute(name, made[name as "position"]);
    g.setIndex(new BufferAttribute(index, 1));
  }
  return { near, far };
}
