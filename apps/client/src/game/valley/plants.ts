import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three";
import { rnd } from "./rocks";

/** triangles with their own light and colour, for plantMaterial */
class Leaves {
  p: number[] = []; n: number[] = []; c: number[] = [];
  private readonly a = new Vector3(); private readonly b = new Vector3(); private readonly m = new Vector3();
  /** `up` bends the light on a leaf towards that of the ground below it */
  tri(points: readonly Vector3[], colors: readonly Color[], up: number) {
    this.m.crossVectors(this.a.subVectors(points[1], points[0]), this.b.subVectors(points[2], points[0])).normalize();
    if (this.m.y < 0) this.m.negate();
    this.m.multiplyScalar(1 - up); this.m.y += up; this.m.normalize();
    points.forEach((q, i) => { this.p.push(q.x, q.y, q.z); this.n.push(this.m.x, this.m.y, this.m.z); this.c.push(colors[i].r, colors[i].g, colors[i].b); });
  }
  /** three-sided stem along `path` */
  stem(path: readonly Vector3[], radii: readonly number[], color: (t: number) => Color) {
    const ring = (i: number) => { const d = path[Math.min(i + 1, path.length - 1)].clone().sub(path[Math.max(0, i - 1)]).normalize(), s = new Vector3(-d.z, 0.01, d.x).normalize(), o = d.clone().cross(s);
      return [0, 2.1, 4.2].map((a) => path[i].clone().addScaledVector(s, Math.cos(a) * radii[i]).addScaledVector(o, Math.sin(a) * radii[i])); };
    let low = ring(0);
    for (let i = 1; i < path.length; i++) {
      const high = ring(i), c0 = color((i - 1) / (path.length - 1)), c1 = color(i / (path.length - 1));
      for (let k = 0; k < 3; k++) { const n = (k + 1) % 3; this.tri([low[k], low[n], high[k]], [c0, c0, c1], 0.15); this.tri([low[n], high[n], high[k]], [c0, c1, c1], 0.15); }
      low = high;
    }
  }
  build() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.n, 3));
    g.setAttribute("color", new Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** a shuttlecock of arching fronds, about 1.4 m across */
export function fernGeometry(seed: number) {
  const m = new Leaves(), root = new Color("#1d2f17"), leaf = new Color("#4c7a3c"), tip = new Color("#86a75a");
  for (let f = 0; f < 10; f++) {
    const a = (f / 10) * 6.283 + rnd(seed + f) * 0.5, out = V(Math.cos(a), 0, Math.sin(a)), side = V(-out.z, 0, out.x), len = 0.62 + rnd(seed + f + 20) * 0.35, lift = 0.5 + rnd(seed + f + 40) * 0.35, pairs = 14;
    const at = (t: number) => out.clone().multiplyScalar(len * t * (0.55 + 0.45 * t)).setY(lift * Math.sin(Math.min(1, t * 1.05) * 2.35) * (1 - 0.15 * t) + 0.02);
    const tone = (t: number) => root.clone().lerp(leaf, Math.min(1, t * 2.2)).lerp(tip, t * t * 0.7).multiplyScalar(0.8 + rnd(seed + f * 3) * 0.4);
    for (let i = 1; i <= pairs; i++) {
      const t = i / (pairs + 1), w = 0.19 * Math.sin(Math.PI * Math.pow(t, 0.62)) * (0.9 + rnd(seed + i + f * 9) * 0.25), p = at(t), q = at(t + 0.95 / pairs), e = at(Math.min(1, t + 1.6 / pairs));
      for (const s of [-1, 1]) m.tri([p, q, e.clone().addScaledVector(side, s * w).add(V(0, -w * 0.35, 0))], [tone(t * 0.6), tone(t * 0.6), tone(t)], 0.45);
    }
    const w = 0.012; m.tri([at(0).addScaledVector(side, -w), at(0).addScaledVector(side, w), at(0.96)], [root, root, leaf], 0.5);
  }
  return m.build();
}

/** a tuft of glade grass, now and then with a pale star flower */
export function gladeTuft(seed: number, blades: number, flower: boolean) {
  const m = new Leaves(), root = new Color("#16260f"), tones = ["#5f8245", "#4d7446", "#7c9254", "#547c5a"].map((c) => new Color(c));
  for (let b = 0; b < blades; b++) {
    const a = rnd(seed + b) * 6.283, r = Math.sqrt(rnd(seed + b + 30)) * 0.26, h = 0.2 + rnd(seed + b + 60) ** 1.4 * 0.42, lean = h * (0.25 + rnd(seed + b + 90) * 0.6), w = 0.009 + rnd(seed + b + 120) * 0.007;
    const base = V(Math.cos(a) * r, 0, Math.sin(a) * r), out = V(Math.cos(a + 1.3), 0, Math.sin(a + 1.3)), side = V(-out.z, 0, out.x);
    const mid = base.clone().addScaledVector(out, lean * 0.35).setY(h * 0.56), tip = base.clone().addScaledVector(out, lean).setY(h), c = tones[b % 4], l = mid.clone().addScaledVector(side, -w * 0.8), k = mid.clone().addScaledVector(side, w * 0.8), half = root.clone().lerp(c, 0.65);
    m.tri([base.clone().addScaledVector(side, -w), base.clone().addScaledVector(side, w), l], [root, root, half], 0.75);
    m.tri([base.clone().addScaledVector(side, w), k, l], [root, half, half], 0.75);
    m.tri([l, k, tip], [half, half, c], 0.75);
  }
  if (flower) for (let f = 0; f < 3; f++) {
    const at = V((rnd(seed + f + 7) - 0.5) * 0.4, 0.34 + rnd(seed + f) * 0.16, (rnd(seed + f + 9) - 0.5) * 0.4), pale = new Color(f % 2 ? "#dfe9f5" : "#c9d4f2"), heart = new Color("#e2c65a");
    for (let k = 0; k < 5; k++) { const a = k * 1.2566, o = V(Math.cos(a) * 0.042, 0.014, Math.sin(a) * 0.042), s = V(-o.z, 0, o.x).multiplyScalar(0.42); m.tri([at, at.clone().add(o).add(s), at.clone().add(o).sub(s)], [heart, pale, pale], 0.7); }
    m.stem([V(at.x * 0.8, 0, at.z * 0.8), at], [0.004, 0.003], () => tones[1]);
  }
  return m.build();
}

/** a thicket of arching canes set with thorns and a few last leaves, about 3 m across */
export function brambleGeometry(seed: number, near: boolean) {
  const m = new Leaves(), old = new Color("#4a3527"), young = new Color("#7a4238"), thorn = new Color("#b59a74"), leaves = ["#4d5a2c", "#66662f", "#6f4526", "#3f4d2a"].map((c) => new Color(c));
  const canes = near ? 34 : 14, segments = near ? 7 : 4;
  for (let k = 0; k < canes; k++) {
    const s = seed * 7 + k * 13, a = rnd(s) * 6.283, from = V(Math.cos(a + 1.9) * rnd(s + 1) * 0.8, -0.05, Math.sin(a + 1.9) * rnd(s + 1) * 0.8), reach = 0.8 + rnd(s + 2) * 1.2, high = 0.35 + rnd(s + 3) ** 1.5 * 1.35, coil = (rnd(s + 4) - 0.5) * 3.6;
    const at = (t: number) => V(from.x + Math.cos(a + coil * t) * reach * t, from.y + high * Math.sin(Math.PI * Math.pow(t, 0.72) * 0.93), from.z + Math.sin(a + coil * t) * reach * t);
    const tone = (t: number) => old.clone().lerp(young, t * (0.4 + rnd(s + 5) * 0.6)), path = Array.from({ length: segments + 1 }, (_, i) => at(i / segments));
    m.stem(path, path.map((_, i) => (near ? 0.026 : 0.036) * (1 - 0.75 * i / segments)), tone);
    if (near) for (let i = 0; i < 7; i++) {
      const t = 0.08 + i * 0.13, p = at(t), turn = i * 2.4 + s, o = V(Math.cos(turn), 0.5 * Math.sin(turn * 1.7), Math.sin(turn)).multiplyScalar(0.13), w = V(0, 0.022, 0);
      m.tri([p.clone().add(w), p.clone().sub(w), p.clone().add(o)], [tone(t), tone(t), thorn], 0.1);
    }
    for (let i = 0; i < (near ? 14 : 12); i++) {
      const t = 0.2 + rnd(s + i + 30) * 0.8, p = at(t), turn = rnd(s + i + 50) * 6.283, size = (near ? 0.13 : 0.2) * (0.7 + rnd(s + i + 70) * 0.7), o = V(Math.cos(turn), rnd(s + i + 90) - 0.5, Math.sin(turn)).multiplyScalar(size), w = V(-o.z, size * 0.15, o.x).multiplyScalar(0.55), c = leaves[(i + k) % 4], mid = p.clone().addScaledVector(o, 0.55);
      m.tri([p, mid.clone().add(w), mid.clone().sub(w)], [c, c, c], 0.35); m.tri([mid.clone().add(w), p.clone().add(o), mid.clone().sub(w)], [c, c, c], 0.35);
    }
  }
  return m.build();
}
