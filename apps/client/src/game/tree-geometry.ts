import { BufferGeometry, Color, Float32BufferAttribute, InstancedMesh, Matrix4, Vector3, type Camera, type Material } from "three";
import { treeImpostorGeometry, treeImpostorMaterial } from "./impostors";
import { isSphereVisible, quantizeGeometry, syncFrustum } from "./perf-utils";

// Trees grow from a skeleton: trunk, limbs that fork off it, and one uneven mass of leaf sprays at the end of each limb.
// The far tree keeps the same masses, so its outline matches, and carries its trunk in the leaf atlas: one draw call.
const rnd = (n: number) => { const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); };
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const step = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const UP = V(0, 1, 0);

/** Cells of the leaf atlas, 4 across and 2 down, painted in leaf-atlas.ts. `snow` is the snow alone; `bark` also holds the far pines, 0.43 wide each. */
export const LEAF_CELL = { oak: 0, oak2: 1, lime: 2, dense: 3, pine: 4, snow: 5, lime2: 6, bark: 7 } as const;
export const TREE_COLORS = ["#67803a", "#567433", "#778340", "#70863f", "#4c6b35", "#7f8a45", "#5c7d45"];

class Mesh {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; i: number[] = [];
  vertex(p: Vector3, n: Vector3, u: number, v: number, c: readonly number[]) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.c.push(c[0], c[1], c[2]); }
  build() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return quantizeGeometry(g);
  }
}
const atlas = (cell: number, u: number, v: number): [number, number] => [(cell % 4 + 0.012 + u * 0.976) / 4, (1 - Math.floor(cell / 4) + 0.012 + v * 0.976) / 2];

/** a round, tapering piece of wood along `path`; `swell` widens it by angle and height, as roots do */
function limb(m: Mesh, path: Vector3[], radii: number[], sides: number, color: (y: number) => readonly number[], cell = -1, swell?: (a: number, y: number) => number) {
  const first = m.p.length / 3, dir = V(), side = V(1, 0, 0), over = V(), n = V(), p = V();
  path.forEach((at, r) => {
    dir.subVectors(path[Math.min(path.length - 1, r + 1)], path[Math.max(0, r - 1)]).normalize();
    side.addScaledVector(dir, -side.dot(dir)).normalize();
    over.crossVectors(dir, side);
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(over, Math.sin(a));
      p.copy(at).addScaledVector(n, radii[r] * (swell?.(a, at.y) ?? 1));
      m.vertex(p, n, ...(cell < 0 ? [s / sides, at.y] as const : atlas(cell, 0.89 + 0.1 * (s / sides), r / (path.length - 1))), color(p.y));
      if (r && s) { const k = first + r * (sides + 1) + s, b = k - sides - 1; m.i.push(b - 1, b, k - 1, b, k, k - 1); }
    }
  });
}
/** one leaf spray growing from `base` along `dir`, in shade at its foot and lit at its tips. The whole card shares a normal: the wind tells cards apart by it. */
function spray(m: Mesh, base: Vector3, dir: Vector3, side: Vector3, w: number, h: number, normal: Vector3, cell: number, color: readonly number[]) {
  const q = m.p.length / 3, p = V();
  for (const [a, b] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]] as const) m.vertex(p.copy(base).addScaledVector(side, a * w).addScaledVector(dir, b * h), normal, ...atlas(cell, a + 0.5, b), b ? color.map((c, i) => c * (i === 1 ? 1.22 : i ? 1 : 1.3)) : color.map((c) => c * 0.72));
  m.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
}

type Mass = readonly [x: number, y: number, z: number, r: number];
interface Shape {
  masses: readonly Mass[]; fork: number; top: number; cells: readonly [number, number]; bend: number;
  /** radius of the trunk at the ground (0.34 when left out) and size of one leaf spray (1 when left out) */
  girth?: number; leaf?: number;
  /** leaves in the middle of the far tree, where the near one has its limbs */
  core?: Mass;
  /** what the trunk of the far tree should look like, and the leaf tint it is multiplied with */
  farBark?: readonly number[]; tint?: string;
}
const SILVER = { farBark: [0.24, 0.3, 0.42], tint: "#648573" };
const SHAPES: readonly Shape[] = [
  // an old oak: wide, forked low, with holes between its masses
  { fork: 2.35, top: 6.6, bend: 0.24, core: [0, 5.9, 0, 1.25], cells: [LEAF_CELL.oak, LEAF_CELL.oak2], masses: [[0.3, 7.05, 0.2, 1.5], [-1.9, 5.9, 0.6, 1.4], [2.05, 6.15, -0.6, 1.45], [0.4, 5.4, -2.2, 1.3], [-0.3, 5.15, 2.15, 1.35], [-3.05, 4.2, -1.1, 1.1], [3.1, 4.4, 1.2, 1.15], [1.3, 7.3, 1.4, 1], [-1.2, 7.45, -1.05, 1.1], [1.8, 3.55, 2.7, 1], [-1.6, 3.5, -2.75, 1]] },
  // a taller, narrower lime
  { fork: 2.9, top: 8, bend: 0.14, cells: [LEAF_CELL.lime, LEAF_CELL.lime2], masses: [[0.1, 8.45, 0, 1.05], [-0.9, 7.4, 0.5, 1.2], [1.05, 7, -0.4, 1.25], [0, 6.2, -1.45, 1.25], [-0.2, 5.85, 1.5, 1.3], [-1.75, 5.4, -0.5, 1.2], [1.85, 5.1, 0.6, 1.2], [1.1, 3.95, -2, 1.05], [-1.2, 3.75, 2, 1.05], [-2.2, 3.4, -1.3, 0.85]] },
  // an ancient silver tree: a tall bare bole under a wide, tiered crown
  { fork: 5, top: 11.8, bend: 0.34, girth: 0.62, leaf: 1.3, core: [0.2, 10.6, 0, 1.7], ...SILVER, cells: [LEAF_CELL.lime, LEAF_CELL.lime2], masses: [[0.3, 13, 0.2, 1.75], [-2.2, 11.6, 0.9, 1.75], [2.3, 11.9, -0.7, 1.7], [0.5, 11, -2.5, 1.65], [-0.4, 10.6, 2.6, 1.7], [-3.7, 9.6, -1.2, 1.45], [3.8, 9.8, 1.2, 1.5], [1.8, 8.6, 3.3, 1.2], [-1.9, 8.4, -3.2, 1.25], [3.1, 7.6, -2.6, 1], [-3.6, 7.3, 2, 1.05]] },
  // a younger one, slim and leaning
  { fork: 3.8, top: 8.8, bend: 0.42, girth: 0.33, leaf: 1.15, ...SILVER, cells: [LEAF_CELL.lime2, LEAF_CELL.oak2], masses: [[0.2, 9.6, 0.1, 1.25], [-1.2, 8.7, 0.6, 1.3], [1.3, 8.4, -0.5, 1.3], [0.2, 7.5, -1.6, 1.2], [-0.3, 7.1, 1.7, 1.25], [-2, 6.3, -0.7, 1.05], [2.1, 6, 0.8, 1.05], [1.1, 5, -1.9, 0.8]] },
  // undergrowth, waist high
  { fork: 0.12, top: 0.9, bend: 0.05, girth: 0.05, leaf: 0.48, cells: [LEAF_CELL.lime, LEAF_CELL.oak], masses: [[0, 0.72, 0, 0.62], [0.62, 0.36, 0.25, 0.5], [-0.58, 0.38, -0.28, 0.52], [0.1, 0.3, 0.7, 0.46], [-0.2, 0.28, -0.7, 0.44]] },
];
/** `treeGeometry` variants of the elven glade */
export const SILVER_TREE = 2, SILVER_SAPLING = 3, SHRUB = 4;
export const SILVER_LEAVES = ["#5f8272", "#68896f", "#587c74", "#6f8f74", "#62867c", "#758f70"];
export interface TreeGeometry { trunk: BufferGeometry; crown: BufferGeometry; far: BufferGeometry }
const trees: TreeGeometry[] = [];
/** `variant` 0 is a broad oak, 1 a tall lime, both about 8.5 m high at scale 1, standing on y = 0. */
export function treeGeometry(variant = 0): TreeGeometry {
  if (trees[variant]) return trees[variant];
  const shape = SHAPES[variant], wood = new Mesh(), crown = new Mesh(), far = new Mesh(), id = variant * 1000;
  const stem = (y: number) => V(shape.bend * Math.sin(y * 0.75 + id) * Math.min(1, y / 1.4), y, shape.bend * Math.cos(y * 0.6 + 1) * Math.min(1, y / 1.4));
  const leaf = shape.leaf ?? 1, small = Math.min(1, leaf);
  const girth = (y: number) => (shape.girth ?? 0.34) * (1 - 0.86 * step(0, shape.top, y) * (y / shape.top));
  // damp earth and moss at the roots, paler above
  const bark = (y: number): readonly number[] => { const k = step(0, 1.1, y); return [0.62 + 0.38 * k, 0.66 + 0.34 * k, 0.5 + 0.5 * k]; };
  const roots = (a: number, y: number) => 1 + Math.exp(-y * 2.6) * (0.3 + 0.75 * Math.max(0, Math.sin(a * 3 + 0.6 + id)) ** 2 + 0.3 * Math.max(0, Math.cos(a * 2))) + 0.07 * Math.sin(a * 5 + y * 0.6) + 0.05 * Math.sin(a * 3 - y * 1.7);
  const heights = shape.top < 2 ? [-0.1, 0.1, 0.4, shape.top] : [-0.12, 0.08, 0.3, 0.65, 1.2, ...[2, 2.9, 3.9, 5].map((h) => h * Math.max(1, shape.top / 8)), shape.top];
  limb(wood, heights.map(stem), heights.map(girth), 14, bark, -1, roots);
  // the leaf tint multiplies the far bark as well, so it is divided out here
  const tint = new Color(shape.tint ?? "#5f7234"), [barkR, barkG, barkB] = shape.farBark ?? [0.072, 0.078, 0.078], farBark = [barkR / tint.r, barkG / tint.g, barkB / tint.b];
  const stretch = shape.top / 6.6;
  if (shape.top > 2) limb(far, [0, 0.4, 1.3, 3, 5.4].map((h) => stem(h * stretch)), [0.66, 0.43, 0.31, 0.24, 0.1].map((w) => w * (shape.girth ?? 0.34) / 0.34), 5, () => farBark, LEAF_CELL.bark);

  const centre = V(0, Math.min(5.4, shape.top * 0.75) * Math.max(1, stretch * 0.9), 0), at = V(), out = V(), dir = V(), side = V(), face = V(), normal = V(), tip = V();
  [...shape.masses, ...(shape.core ? [shape.core] : [])].forEach(([x, y, z, r], k) => {
    const inner = k === shape.masses.length;
    const seed = id + k * 97, c = V(x, y, z), reach = Math.hypot(x, z);
    // the limb leaves the trunk steeply, then bends out towards its leaves
    const from = stem(clamp(y - 1.4 - reach * 0.75, shape.fork, shape.top - 0.6)), knee = from.clone().lerp(c, 0.45).add(V((rnd(seed) - 0.5) * 0.4, 0.28, (rnd(seed + 1) - 0.5) * 0.4).multiplyScalar(small));
    const thick = Math.min(girth(from.y) * 0.72, 0.07 + r * 0.075), path = [0, 0.2, 0.45, 0.72, 1].map((t) => from.clone().multiplyScalar((1 - t) ** 2).addScaledVector(knee, 2 * t * (1 - t)).addScaledVector(c, t * t));
    if (!inner) limb(wood, path, [thick * 1.25, thick, thick * 0.74, thick * 0.5, thick * 0.2], 5, bark);
    if (reach > 1.5 && r > 1) limb(far, [path[0], path[2], path[4]], [thick, thick * 0.7, thick * 0.2], 3, () => farBark, LEAF_CELL.bark);
    for (let f = 0; f < 3 && !inner; f++) {
      const a = rnd(seed + f + 20) * 6.28, start = path[2 + (f % 2)], end = c.clone().add(V(Math.cos(a) * r * 0.75, (rnd(seed + f + 30) - 0.3) * r * 0.8, Math.sin(a) * r * 0.75));
      limb(wood, [start, start.clone().lerp(end, 0.5).add(V(0, 0.14 * small, 0)), end], [thick * 0.42, thick * 0.26, 0.012], 3, bark);
    }
    for (const near of inner ? [false] : [true, false]) {
      const target = near ? crown : far, count = Math.round(r * r * (near ? 33 : 4) / leaf ** 2);
      for (let i = 0; i < count; i++) {
        const s = seed * 3 + i * 17 + (near ? 0 : 7), th = rnd(s + 1) * 6.283;
        // even spread over the ball; few sprays hang below it
        let cy = 1 - (2 * (i + 0.5)) / count;
        if (cy < -0.45) cy = -0.45 + rnd(s + 2) * 0.9;
        const sr = Math.sqrt(1 - cy * cy), size = leaf * (near ? 0.92 + rnd(s + 3) * 0.5 : 1.65 + rnd(s + 3) * 0.6);
        out.set(sr * Math.cos(th), cy, sr * Math.sin(th));
        at.copy(out).multiplyScalar(r * (near ? 0.45 + 0.52 * Math.sqrt(rnd(s + 4)) : 0.5 + 0.42 * rnd(s + 4))); at.y *= 0.8; at.add(c);
        dir.set(rnd(s + 5) - 0.5, rnd(s + 6) - 0.62, rnd(s + 7) - 0.5).multiplyScalar(near ? 1.7 : 2.4).add(out).normalize();
        face.set(rnd(s + 8) - 0.5, rnd(s + 9) - 0.5, rnd(s + 10) - 0.5).multiplyScalar(0.9).add(out);
        side.crossVectors(dir, face).normalize();
        face.crossVectors(side, dir);
        tip.copy(at).sub(centre).normalize();
        normal.copy(out).multiplyScalar(0.75).addScaledVector(tip, 0.5).addScaledVector(UP, 0.3).addScaledVector(face, 0.3).normalize();
        // light dies away inside a mass and between masses
        let open = 9;
        for (const [mx, my, mz, mr] of shape.masses) open = Math.min(open, Math.hypot(at.x - mx, (at.y - my) / 0.8, at.z - mz) / mr);
        const shade = (0.4 + 0.6 * step(0.3, 0.95, near ? open : open + 0.18)) * (0.68 + 0.32 * step(-0.7, 0.6, normal.y)) * (0.88 + 0.24 * rnd(s + 11)), warm = rnd(s + 12) - 0.5;
        spray(target, at.addScaledVector(dir, -0.45 * size), dir, side, size, size, normal, near ? shape.cells[i % 2] : LEAF_CELL.dense, [shade * (1 + warm * 0.26), shade, shade * (1 - warm * 0.3)]);
      }
    }
  });
  return (trees[variant] = { trunk: wood.build(), crown: crown.build(), far: far.build() });
}

const pines = new Map<string, TreeGeometry>();
/** height of a pine picture in the leaf atlas in metres, and its width */
export const PINE_PICTURE = [8.9, 5.2] as const;
/** a bough of the pine: where it leaves the trunk, which way it points, how long it is and how steeply it rises */
function pineBranches(slim: boolean) {
  const count = 92, wide = slim ? 1.55 : 2.05, seed = slim ? 900 : 0;
  return Array.from({ length: count }, (_, i) => {
    const s = seed + i * 13, up = ((i + 0.5) / count) ** 1.12;
    // the lowest boughs are old and half broken, and no two neighbours are equally long
    const length = (wide * (1 - up) ** 0.82 + 0.26) * (0.78 + rnd(s + 2) * 0.34) * (up < 0.05 ? 0.72 : 1);
    return { s, up, y: 1.1 + 7.05 * up + (rnd(s) - 0.5) * 0.14, turn: i * 2.39996 + (rnd(s + 1) - 0.5) * 0.7, length, rise: -0.36 + 0.95 * up ** 1.3 + (rnd(s + 3) - 0.5) * 0.08 };
  });
}
/** a spruce about 8.6 m high: boughs wind up the trunk, each a folded spray with side sprays. The far tree is a picture of it on three crossed cards. */
export function pineGeometry(snow: boolean, slim = false): TreeGeometry {
  const key = `${snow}${slim}`, made = pines.get(key);
  if (made) return made;
  const wood = new Mesh(), crown = new Mesh(), far = new Mesh(), H = 8.4;
  const bark = (y: number): readonly number[] => { const k = 0.5 + 0.35 * step(0, 1, y) - 0.3 * step(1, 3, y); return [k, k, k]; };
  limb(wood, [-0.1, 0.15, 0.6, 3, 6, H].map((y) => V(0.05 * Math.sin(y), y, 0)), [0.36, 0.28, 0.23, 0.17, 0.09, 0.02], 8, bark);
  const dir = V(), side = V(), over = V(), normal = V(), at = V(), p = V();
  // a spray folded along its middle: `fall` is how far its edges hang below, `rows` the bend along its length
  const frond = (cell: number, base: Vector3, length: number, half: number, fall: number, curl: number, rows: number, shade: number) => {
    const q = crown.p.length / 3;
    for (let r = 0; r <= rows; r++) {
      const f = r / rows, lit = shade * (0.42 + 0.72 * f);
      at.copy(base).addScaledVector(dir, length * f); at.y += curl * length * (f * f - f * 0.35);
      for (const e of [-1, 0, 1]) crown.vertex(p.copy(at).addScaledVector(side, e * half).addScaledVector(over, e ? -fall * half : 0), normal, ...atlas(cell, e * 0.5 + 0.5, f), [lit, lit, lit].map((c) => c * (e ? 0.94 : 1.08)));
      if (r) for (const e of [0, 1]) { const k = q + r * 3 + e; crown.i.push(k - 3, k - 2, k + 1, k - 3, k + 1, k); }
    }
  };
  const base = V(), main = V();
  for (const { s, up, y, turn, length, rise } of pineBranches(slim)) {
    const c = Math.cos(turn), z = Math.sin(turn), shade = (0.62 + 0.34 * up) * (0.82 + rnd(s + 4) * 0.34), half = 0.2 * length + 0.17;
    const aim = (a: number, lift: number, roll: number) => {
      dir.set(Math.cos(turn + a), lift, Math.sin(turn + a)).normalize();
      side.crossVectors(dir, UP).normalize(); over.crossVectors(side, dir);
      side.multiplyScalar(Math.cos(roll)).addScaledVector(over, Math.sin(roll)); over.crossVectors(side, dir);
    };
    normal.set(c * 0.72 + (rnd(s + 5) - 0.5) * 0.3, 0.72, z * 0.72 + (rnd(s + 6) - 0.5) * 0.3).normalize();
    aim(0, rise, (rnd(s + 7) - 0.5) * 0.7); main.copy(dir);
    base.set(0.05 * c, y, 0.05 * z);
    frond(LEAF_CELL.pine, base, length, half, 0.8, 0.12, 2, shade);
    // snow lies along the back of some boughs only
    if (snow && rnd(s + 8) < 0.72) { base.y += 0.05; frond(LEAF_CELL.snow, base, length * 0.97, half * 0.92, 0.72, 0.12, 2, 0.85 + 0.2 * rnd(s + 9)); }
    if (length > 0.75) for (const e of [-1, 1]) {
      base.set(0.05 * c, y, 0.05 * z).addScaledVector(main, length * (0.3 + rnd(s + e + 11) * 0.25));
      aim(e * (0.6 + rnd(s + e + 14) * 0.35), rise - 0.12, e * 0.55);
      frond(LEAF_CELL.pine, base, length * (0.46 + rnd(s + e + 17) * 0.16), half * 0.72, 0.75, 0.1, 1, shade * 0.92);
    }
  }
  // the leading shoot closes the top
  for (let i = 0; i < 3; i++) {
    const a = i * 1.047; dir.copy(UP); side.set(Math.cos(a), 0, Math.sin(a)); over.set(-side.z, 0, side.x); normal.set(side.z * 0.3, 0.95, -side.x * 0.3);
    frond(LEAF_CELL.pine, base.set(0, H - 1.05, 0), 1.3, 0.3, 0, 0, 1, 0.9);
  }
  const [high, wide] = PINE_PICTURE, span = wide * (slim ? 0.8 : 1), u0 = snow ? 0.43 : 0;
  for (let i = 0; i < 3; i++) {
    const a = 0.4 + i * 1.047, x = Math.cos(a), z = Math.sin(a), q = far.p.length / 3;
    // cut to the outline, so little of the card is empty
    for (const [y, w] of [[0, 0.5], [0.3, 0.5], [1, 0.1]] as const) for (const e of [-1, 1]) far.vertex(p.set(x * e * w * span, y * high, z * e * w * span), normal.set(x * e * 0.5 - z * 0.25, 0.75, z * e * 0.5 + x * 0.25).normalize(), ...atlas(LEAF_CELL.bark, u0 + 0.21 + e * w * 0.42, y), snow ? [0.92, 0.92, 0.92] : [0.68, 0.72, 0.7]);
    for (const k of [q, q + 2]) far.i.push(k, k + 1, k + 3, k, k + 3, k + 2);
  }
  const tree = { trunk: wood.build(), crown: crown.build(), far: far.build() };
  pines.set(key, tree);
  return tree;
}

/** a dry shrub of forked twigs */
export function deadBushGeometry() {
  const m = new Mesh(), pale = (y: number): readonly number[] => [0.42 + y * 0.12, 0.34 + y * 0.1, 0.25 + y * 0.08];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * 6.28 + rnd(i) * 0.6, h = 0.55 + rnd(i + 9) * 0.55, lean = 0.3 + rnd(i + 5) * 0.5, knee = V(Math.cos(a) * lean * 0.4, h * 0.5, Math.sin(a) * lean * 0.4);
    limb(m, [V(), knee, V(Math.cos(a) * lean * 1.2, h, Math.sin(a) * lean * 1.2)], [0.03, 0.019, 0.004], 3, pale);
    for (const e of [-0.9, 0.7]) limb(m, [knee, V(knee.x + Math.cos(a + e) * 0.36, h * (0.75 + rnd(i + e) * 0.3), knee.z + Math.sin(a + e) * 0.36)], [0.014, 0.004], 3, pale);
  }
  return m.build();
}

/** Bare wood about 6 m high. "burnt" is charred and its limbs have snapped off; "gnarled" twists about and ends in thin twigs. */
export function bareTreeGeometry(kind: "burnt" | "gnarled", seed: number, near: boolean) {
  const m = new Mesh(), burnt = kind === "burnt";
  const bark = (y: number): readonly number[] => {
    const k = step(0, burnt ? 5.5 : 1.4, y);
    return burnt ? [0.17 + 0.2 * k, 0.155 + 0.18 * k, 0.15 + 0.17 * k] : [0.44 + 0.3 * k, 0.47 + 0.2 * k, 0.34 + 0.22 * k];
  };
  const roots = (a: number, y: number) => 1 + Math.exp(-Math.max(0, y) * 2.4) * (0.35 + 1.1 * Math.max(0, Math.sin(a * 2.5 + seed)) ** 2) + 0.09 * Math.sin(a * 3 + y * 2.2 + seed);
  const grow = (from: Vector3, dir: Vector3, length: number, radius: number, depth: number, id: number) => {
    const wander = burnt ? 0.22 : 0.62, segments = depth === 0 ? 6 : near ? 4 : 2, path = [from.clone()], radii = [radius], at = from.clone(), d = dir.clone();
    // some limbs end in a stump of splinters, others run out into twigs
    const snapped = depth > 0 ? burnt && rnd(id + 3) < 0.45 : burnt, reach = snapped && depth ? length * 0.5 : length;
    for (let i = 1; i <= segments; i++) {
      d.add(V((rnd(id + i * 7) - 0.5) * wander, (rnd(id + i * 7 + 1) - (depth ? 0.35 : 0.3)) * wander * 0.7, (rnd(id + i * 7 + 2) - 0.5) * wander)).normalize();
      at.addScaledVector(d, reach / segments);
      path.push(at.clone()); radii.push(radius * (1 - (snapped ? 0.45 : 0.9) * (i / segments)));
    }
    if (snapped) { path.push(at.clone().addScaledVector(d, radius * 1.3).add(V(radius * 0.5, 0, radius * (rnd(id) - 0.5)))); radii.push(radius * 0.08); }
    limb(m, path, radii, depth === 0 ? (near ? 10 : 5) : near && depth === 1 ? 6 : 3, bark, -1, depth ? undefined : roots);
    if (depth >= (near ? 3 : 2)) return;
    const count = depth === 0 ? 5 : burnt ? 2 : 3;
    for (let c = 0; c < count; c++) {
      const s = id * 5 + c * 31 + 11, k = Math.min(segments, Math.max(1, Math.round(segments * (0.45 + 0.6 * (c / count))))), turn = c * 2.4 + rnd(s) * 1.3;
      const out = V(Math.cos(turn), 0.25 + rnd(s + 1) * 0.6, Math.sin(turn)).normalize().addScaledVector(d, 0.45).normalize();
      grow(path[k], out, length * (0.42 + rnd(s + 2) * 0.25), radii[k] * 0.72, depth + 1, s);
    }
  };
  grow(V(0, -0.1, 0), V((rnd(seed) - 0.5) * 0.3, 1, (rnd(seed + 1) - 0.5) * 0.3).normalize(), burnt ? 5 : 3.6, burnt ? 0.36 : 0.42, 0, seed * 17);
  return m.build();
}

export interface Planted { x: number; z: number; matrix: Matrix4; color: Color }
/** Trees sharing one shape. Those near the camera are drawn whole, the rest as one cheap mesh. */
export class Grove {
  readonly meshes: InstancedMesh[];
  readonly impostor: InstancedMesh;
  private seen = V(Infinity);
  private seenFwd = V(0, 0, -1);
  private range = -1;
  private readonly trees: Planted[];
  constructor(trees: Planted[], geometry: TreeGeometry, bark: Material, leaves: Material, depth: Material) {
    this.trees = trees;
    this.meshes = [new InstancedMesh(geometry.trunk, bark, trees.length), new InstancedMesh(geometry.crown, leaves, trees.length), new InstancedMesh(geometry.far, leaves, trees.length)];
    this.meshes[1].customDepthMaterial = depth;
    this.impostor = new InstancedMesh(treeImpostorGeometry(), treeImpostorMaterial(), trees.length);
    this.impostor.visible = false;
    this.impostor.count = 0;
    this.impostor.frustumCulled = false;
    // created now, so the colour attribute is part of the shader from the first compile
    for (const mesh of this.meshes.slice(1)) mesh.setColorAt(0, trees[0].color);
    this.impostor.setColorAt(0, trees[0].color);
  }
  get allMeshes(): InstancedMesh[] {
    return [...this.meshes, this.impostor];
  }
  /** cheap to call every frame: sorts again after camera moves 3 m or turns significantly */
  update(cameraOrPos: Camera | Vector3, range: number) {
    const isCam = "isCamera" in cameraOrPos && Boolean(cameraOrPos.isCamera);
    const camPos = isCam ? (cameraOrPos as Camera).position : (cameraOrPos as Vector3);
    let turned = false;
    if (isCam) {
      const cam = cameraOrPos as Camera;
      cam.getWorldDirection(_groveFwd);
      if (_groveFwd.dot(this.seenFwd) < 0.968) turned = true;
    }
    if (!turned && range === this.range && Math.hypot(camPos.x - this.seen.x, camPos.z - this.seen.z) < 3) return;
    const [trunk, crown, far] = this.meshes;
    this.seen.copy(camPos);
    if (isCam) this.seenFwd.copy(_groveFwd);
    this.range = range;
    if (isCam) syncFrustum(cameraOrPos as Camera);
    const impostorRange = Math.max(range * 3.4, 130);
    let n = 0, f = 0, imp = 0;
    for (const t of this.trees) {
      if (isCam && !isSphereVisible(t.x, 4.5, t.z, 8.5)) continue;
      const dist = Math.hypot(t.x - camPos.x, t.z - camPos.z);
      if (dist < range) {
        trunk.setMatrixAt(n, t.matrix);
        crown.setMatrixAt(n, t.matrix);
        crown.setColorAt(n++, t.color);
      } else if (!isCam || dist < impostorRange) {
        far.setMatrixAt(f, t.matrix);
        far.setColorAt(f++, t.color);
      } else {
        this.impostor.setMatrixAt(imp, t.matrix);
        this.impostor.setColorAt(imp++, t.color);
      }
    }
    if (!n && !trunk.visible && far.count === f && far.visible && this.impostor.count === imp && !imp) return;
    trunk.count = crown.count = n;
    far.count = f;
    this.impostor.count = imp;
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    this.impostor.visible = imp > 0;
    if (this.impostor.visible) {
      this.impostor.instanceMatrix.needsUpdate = true;
      if (this.impostor.instanceColor) this.impostor.instanceColor.needsUpdate = true;
    }
  }
  castShadow(on: boolean) { this.meshes[0].castShadow = this.meshes[1].castShadow = this.meshes[0].receiveShadow = on; }
  dispose() {
    for (const mesh of this.meshes) mesh.dispose();
    this.impostor.dispose();
  }
}
const _groveFwd = V(0, 0, -1);
/** how far from the camera a tree is drawn whole */
export const TREE_RANGE = { low: 15, medium: 30, high: 46 } as const;
