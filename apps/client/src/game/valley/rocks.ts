import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three";
import { roundedBox, settle } from "../sdf";

// Stone shapes of Monster Valley. All stand on y = 0 with a little below the ground.
export const rnd = (n: number) => { const s = Math.sin(n * 91.7 + 17.3) * 43758.5453; return s - Math.floor(s); };
const step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mean = new Color("#96948c");
/** corner colour that brings the rock photo to `hex` */
export const rock = (hex: string) => { const c = new Color(hex); return new Color(c.r / mean.r, c.g / mean.g, c.b / mean.b); };

interface Column {
  sides: number; rings: number; height: number;
  /** distance from the middle at angle `a` and height `t` (0..1) */
  reach: (a: number, t: number) => number;
  /** groove is 0 on a rib and 1 in a gully */
  paint: (c: Color, t: number, up: number, a: number) => void;
  at?: readonly [number, number];
  /** heights of the rings (0..1) when they are not evenly spaced; `rings` is then their count less one */
  levels?: readonly number[];
}
/** closed upright bodies of revolution, bent and grooved by `reach` */
function bodies(columns: Column[]) {
  const p: number[] = [], index: number[] = [], look: { column: Column; t: number; a: number }[] = [];
  for (const column of columns) {
    const { sides, rings, height, reach, at = [0, 0], levels } = column, first = p.length / 3;
    for (let r = 0; r <= rings; r++) for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2, t = levels?.[r] ?? r / rings, d = r === rings ? 0.02 : reach(a, t);
      p.push(at[0] + Math.cos(a) * d, t * height - 0.12, at[1] + Math.sin(a) * d);
      look.push({ column, t, a });
      if (r) { const n = (s + 1) % sides, k = first + r * sides, b = k - sides; index.push(b + s, k + s, b + n, b + n, k + s, k + n); }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const n = g.getAttribute("normal"), c = new Color(), colors: number[] = [];
  look.forEach(({ column, t, a }, i) => { column.paint(c, t, n.getY(i), a); c.toArray(colors, i * 3); });
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.computeBoundingSphere();
  return g;
}

const LIME = [rock("#6d6b66"), rock("#8d8a82"), rock("#47473e"), rock("#6b7340"), rock("#3d3a2f")];
/** Karst limestone: flat-topped blocks in thick beds, each worn back differently so they step out as ledges, with rain runnels down their faces.
 *  About 3 m wide and 1 to 1.6 m high. */
export function karstGeometry(seed: number, near: boolean) {
  const block = (k: number, size: number, height: number, at: readonly [number, number]): Column => {
    const s = seed * 13 + k * 7, beds = Math.max(2, Math.round(height * 2.8)), turn = rnd(s) * 1.5;
    // rings sit close together at the joints, so the faces between them stay flat
    const levels = Array.from({ length: beds }, (_, b) => (near ? [0, 0.07, 0.2, 0.8, 0.93] : [0.06, 0.94]).map((f) => (b + f) / beds * 0.97)).flat().concat(0.985, 1);
    const layer = (t: number) => Math.min(beds - 0.001, t / 0.97 * beds + 1e-6);
    const runnel = (a: number) => Math.pow(Math.abs(Math.sin(a * 5.5 + s + 0.5 * Math.sin(a * 3))), 0.45);
    return {
      sides: near ? 32 : 10, rings: levels.length - 1, height, at, levels,
      reach: (a, t) => {
        const l = layer(t), bed = Math.floor(l), f = l - bed, joint = near && t < 0.97 ? 1 - step(0, 0.07, Math.min(f, 1 - f)) : 0;
        // four-cornered in plan, as limestone breaks along its joints
        const plan = Math.pow(Math.abs(Math.cos(a + turn)) ** 5 + Math.abs(Math.sin(a + turn)) ** 5, -0.2);
        const cap = t > 0.98 ? 0.8 : 1;
        return size * plan * cap * (0.98 - 0.34 * (bed / beds) + 0.2 * (rnd(bed * 3 + s) - 0.5) + 0.13 * Math.sin(a * 2 + bed * 1.1 + s) + 0.13 * Math.sin(a + rnd(bed * 5 + s) * 6) - 0.17 * (1 - runnel(a)) * (0.5 + t * 0.5) - 0.12 * joint + 0.12 * step(0.12, 0, t));
      },
      paint: (c, t, up, a) => {
        const l = layer(t), f = l - Math.floor(l), blot = 0.5 + 0.5 * Math.sin(a * 3 + t * 9 + s) * Math.sin(t * 13 - a * 2);
        c.copy(LIME[0]).lerp(LIME[1], 0.25 + 0.6 * rnd(Math.floor(l) + s * 2)).lerp(LIME[2], Math.max((1 - runnel(a)) * 0.6, (t < 0.97 ? 1 - step(0, 0.1, Math.min(f, 1 - f)) : 0) * 0.75));
        c.lerp(LIME[3], step(0.5, 0.95, up) * step(0.3, 0.8, blot) * 0.6).lerp(LIME[4], step(0.1, 0, t) * 0.8);
      },
    };
  };
  return bodies([block(0, 1.1, 1.05 + rnd(seed) * 0.5, [0, 0]), block(1, 0.85, 0.6 + rnd(seed + 2) * 0.35, [1.15, 0.5]), block(2, 0.75, 0.35 + rnd(seed + 3) * 0.25, [-1.05, 0.8])]);
}

const BANDS = ["#693f33", "#774a38", "#50302a", "#8b6a54", "#5c372d", "#6b4337", "#432925", "#7d5a48"].map(rock), DUST = rock("#6e432e");
/** Red badland rock: soft and hard beds worn back unevenly under a harder cap. About 2.4 m wide and 2 m high. */
export function badlandGeometry(seed: number, near: boolean) {
  const butte = (k: number, size: number, height: number, at: readonly [number, number]): Column => {
    const s = seed * 11 + k * 5, beds = Math.round(4 + height * 2.2), layer = (a: number, t: number) => t * beds + 0.22 * Math.sin(a * 2 + s) + 0.1 * Math.sin(a * 5 - s);
    const gully = (a: number) => Math.pow(0.5 + 0.5 * Math.sin(a * 5 + s + Math.sin(a * 2)), 2);
    return {
      sides: near ? 26 : 9, rings: near ? 24 : 6, height, at,
      reach: (a, t) => {
        const l = layer(a, t), f = l - Math.floor(l), hard = rnd(Math.floor(l) + s) - 0.5;
        const taper = t > 0.86 ? Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.14) ** 2)) * 0.74 + 0.02 : 1 - 0.26 * step(0, 0.8, t) + 0.3 * step(0.3, 0, t);
        return size * taper * (0.9 + 0.2 * Math.sin(a * 2 + s) * 0.8 + 0.26 * hard * step(0, 0.3, f) - 0.2 * gully(a) * (1 - t * 0.6) + 0.05 * Math.sin(a * 9 + t * 11));
      },
      paint: (c, t, up, a) => {
        c.copy(BANDS[Math.abs(Math.floor(layer(a, t) + s)) % BANDS.length]).multiplyScalar(1 - 0.35 * gully(a));
        c.lerp(DUST, Math.max(step(0.55, 0.95, up) * 0.6, step(0.12, 0, t) * 0.85));
      },
    };
  };
  return bodies([butte(0, 1.15, 1.7 + rnd(seed) * 0.9, [0, 0]), butte(1, 0.7, 0.7 + rnd(seed + 4) * 0.6, [1, 0.55]), butte(2, 0.5, 0.45 + rnd(seed + 5) * 0.4, [-0.95, 0.75])]);
}

const BASALT = ["#4a464c", "#3f3b42", "#565052", "#343137"].map(rock), ASH = rock("#7a706c");
/** Columnar basalt: six-sided pillars packed together, broken off at slanted heights and split across by joints.
 *  Fills a circle of `radius` and rises to `height`. The alpha of the corners is the heat in the cracks (see basaltMaterial). */
export function basaltGeometry(seed: number, radius: number, height: number, width: number, near: boolean, heat = 1) {
  const p: number[] = [], n: number[] = [], c: number[] = [], tint = new Color(), a = new Vector3(), b = new Vector3(), normal = new Vector3();
  const face = (q: Vector3[], alpha: number[], shade: number) => {
    normal.crossVectors(a.subVectors(q[1], q[0]), b.subVectors(q[2], q[0])).normalize();
    for (let i = 1; i < q.length - 1; i++) for (const k of [0, i, i + 1]) {
      p.push(q[k].x, q[k].y, q[k].z); n.push(normal.x, normal.y, normal.z);
      const lit = shade * (0.72 + 0.28 * step(-0.2, 1.4, q[k].y));
      c.push(tint.r * lit, tint.g * lit, tint.b * lit, alpha[k]);
    }
  };
  const cols = Math.ceil(radius / (width * 0.87)) + 1;
  for (let row = -cols; row <= cols; row++) for (let col = -cols; col <= cols; col++) {
    const id = seed * 101 + row * 37 + col * 7, x0 = (col + (row & 1) * 0.5) * width + (rnd(id) - 0.5) * width * 0.22, z0 = row * width * 0.866 + (rnd(id + 1) - 0.5) * width * 0.22;
    const d = Math.hypot(x0, z0) / radius;
    if (d > 0.8 + rnd(id + 2) * 0.25) continue;
    // a few tall pillars carry the outline, the others stand at the height of their neighbours or have fallen short
    const rise = Math.pow(Math.max(0, 1 - d), 1.15), tall = height * Math.max(0.035 + rnd(id + 4) * 0.08, rise * (0.55 + 0.5 * rnd(id + 3)) * (rnd(id + 9) < 0.22 ? 0.55 : 1));
    const r = width * (0.5 + rnd(id + 5) * 0.08), lean = 0.05 + 0.05 * rnd(id + 6), turn = (rnd(id + 7) - 0.5) * 0.3, joints = near ? Math.max(1, Math.round(tall / (width * 2.1))) : 1;
    tint.copy(BASALT[Math.floor(rnd(id + 8) * BASALT.length)]).multiplyScalar(0.85 + rnd(id + 10) * 0.35);
    const hot = heat * (1 - step(0, 0.75, tall / height + d * 0.4)) + heat * 0.25;
    const ring = (y: number, k: number, slant: number) => Array.from({ length: 6 }, (_, i) => {
      const t = turn + (i / 6) * Math.PI * 2, chip = 1 - 0.16 * rnd(id + i * 3 + Math.round(y * 7)) * (slant ? 1.6 : 0.5), cx = Math.cos(t) * r * k * chip, cz = Math.sin(t) * r * k * chip;
      return new Vector3(x0 * (1 + lean * y / radius) + cx, y + slant * (cx * Math.cos(id) + cz * Math.sin(id)) / r - slant * 0.35 * rnd(id + i * 5), z0 * (1 + lean * y / radius) + cz);
    });
    const warm = (y: number) => hot * (1 - step(0, height * 0.55, y));
    const slant = Math.min(tall * 0.3, width * (0.35 + rnd(id + 11) * 0.7));
    for (let j = 0; j < joints; j++) {
      const y0 = j ? (tall * (j + (rnd(id + j) - 0.5) * 0.4)) / joints : -0.3, y1 = j === joints - 1 ? tall : (tall * (j + 1 + (rnd(id + j + 1) - 0.5) * 0.4)) / joints;
      const last = j === joints - 1, low = ring(y0, j ? 0.9 + rnd(id + j * 3) * 0.12 : 1.05, 0), high = ring(y1 - (last ? 0 : 0.05), 0.95 + rnd(id + j * 5) * 0.08, last ? slant : 0), shade = 0.86 + rnd(id + j * 9) * 0.28;
      for (let i = 0; i < 6; i++) {
        const k = (i + 1) % 6, worn = shade * (0.86 + 0.28 * rnd(id + i + j * 6));
        face([low[k], low[i], high[i], high[k]], [warm(y0), warm(y0), warm(y1), warm(y1)], worn);
      }
      if (last) { const keep = tint.clone(); tint.lerp(ASH, 0.55); face([...high].reverse(), high.map(() => 0), 1.1); tint.copy(keep); }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new Float32BufferAttribute(n, 3));
  g.setAttribute("color", new Float32BufferAttribute(c, 4));
  g.computeBoundingSphere();
  return g;
}

/** A standing stone cut square, then weathered: rounded corners, chips out of its edges, a crown broken off at a slant.
 *  `taper` is the width left at the top. */
export function hewnStone(w: number, h: number, d: number, taper: number, seed: number, detail: readonly [number, number, number], slant = 0) {
  const body = roundedBox(w / 2, h / 2, d / 2, Math.min(w, d) * 0.06), chips = Array.from({ length: 12 }, (_, i) => {
    const side = rnd(seed + i) < 0.5 ? -1 : 1, front = rnd(seed + i + 20) < 0.5 ? -1 : 1, r = Math.min(w, d) * (0.14 + rnd(seed + i + 40) * 0.2);
    return [side * (w / 2 + r * 0.45), (rnd(seed + i + 60) - 0.5) * h, front * (d / 2 + r * 0.45), r];
  });
  const narrow = (y: number) => 1 + (taper - 1) * Math.max(0, Math.min(1, y / h + 0.5));
  const g = settle(new BoxGeometry(w, h, d, ...detail), (x, y, z) => {
    let v = body(x, y, z);
    for (const [cx, cy, cz, r] of chips) v = Math.max(v, r - Math.hypot(x - cx, (y - cy) * 0.55, z - cz));
    if (slant) v = Math.max(v, (y - h * 0.44 + slant * x) / Math.hypot(1, slant));
    return v + 0.012 * w * Math.sin(y * 3.1 + seed + x * 2) * Math.sin(z * 4 + y * 1.7);
  });
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) { const k = narrow(p.getY(i)); p.setXYZ(i, p.getX(i) * k, p.getY(i) + h / 2, p.getZ(i) * k); }
  g.computeVertexNormals();
  return g;
}
