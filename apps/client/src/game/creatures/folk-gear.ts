// Rags, fur, bone and iron for the valley folk. Worn pieces are modelled on the average man at rest (see folk-model).
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from "three";
import { G, PI, TAU, clamp, grid, merged, mirrorX, mix, ramp, smoothPath, tube, type RGB, type V3 } from "../avatar-geo";
import { plate, turned, type Point } from "../gear-geo";
import { random } from "../face-looks";
import { BONE, hanging } from "./folk-model";
import { blob, carve, carveOut, finish, onBone } from "./sculpt";
import { melt } from "../sdf";

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** dyes a painted geometry, keeping its folds and dirt */
export function dyed(geo: BufferGeometry, [r, g, b]: RGB) {
  const out = geo.clone(), c = out.getAttribute("color");
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * r, c.getY(i) * g, c.getZ(i) * b);
  return out;
}
export const hex = (h: string): RGB => { const n = parseInt(h.slice(1), 16); return [16, 8, 0].map((s) => (((n >> s) & 255) / 255) ** 2.2) as RGB; };

/** Skirts of the village hang on bones these bodies lack: their cloth follows the hips and the nearer thigh instead. */
export function tame(geo: BufferGeometry) {
  const out = geo.clone(), p = out.getAttribute("position"), si = out.getAttribute("skinIndex"), sw = out.getAttribute("skinWeight");
  for (let i = 0; i < p.count; i++) {
    let loose = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) >= 15) loose += sw.getComponent(i, k);
    if (!loose) continue;
    const { b, w } = hanging(p.getX(i), p.getY(i), p.getZ(i) > 0 ? BONE.front : BONE.back), side = clamp((Math.abs(p.getX(i)) - 0.05) / 0.09), leg = p.getX(i) > 0 ? 3 : 2, move = w[1]! * side * 0.7;
    w[1]! -= move; w[leg]! += move;
    si.setXYZW(i, b[0]!, b[1]!, b[2]!, b[3]!); sw.setXYZW(i, w[0]!, w[1]!, w[2]!, w[3]!);
  }
  return out;
}

interface FlapOpts { width: number; top?: number; end: number; z: number; seed: number; ragged?: number; color: RGB; trim?: RGB; flare?: number }
/** a strip of cloth or hide hanging from the belt, in front (z > 0) or behind, with a torn edge and patches */
export function flap({ width, top = 1.035, end, z, seed, ragged = 0.05, color, trim, flare = 1.2 }: FlapOpts) {
  const r = random(seed), tears = Array.from({ length: 13 }, () => r()), hole = (v: number) => mix(tears[Math.floor(v * 12)]!, tears[Math.min(12, Math.floor(v * 12) + 1)]!, (v * 12) % 1), front = Math.sign(z), si: number[] = [], sw: number[] = [];
  const g = grid(14, 16, (u, v) => {
    const s = u * 2 - 1, wide = (width / 2) * mix(1, flare, v), x = s * wide * (1 - 0.1 * v * hole((u * 3 + v * 2) % 1)), y = mix(top, end + ragged * hole(u) * 1.6, v),
      fold = 0.009 * v * Math.sin(s * 6 + seed) + 0.005 * v * Math.sin(s * 13 + v * 4 + seed),
      { b, w } = hanging(x, y, front > 0 ? BONE.front : BONE.back);
    si.push(...b); sw.push(...w);
    const patchy = Math.abs(s - 0.25) < 0.4 && Math.abs(v - 0.45) < 0.16, seam = patchy && (Math.abs(s - 0.25) > 0.34 || Math.abs(v - 0.45) > 0.13), dirt = ramp(0.35, 1, v) * (0.5 + 0.4 * hole((u * 2 + v) % 1)),
      light = (0.86 + 26 * fold) * (seam ? 0.45 : patchy ? 0.78 : 1), base = trim && v > 0.84 && v < 0.9 ? trim : color;
    return { p: [x, y, z * (1 - 0.55 * (Math.abs(x) / 0.17) ** 2) + front * (fold + 0.012 * v)], uv: [x * 9, y * 9], c: [base[0] * light * (1 - 0.3 * dirt), base[1] * light * (1 - 0.42 * dirt), base[2] * light * (1 - 0.55 * dirt)] };
  });
  g.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(si), 4));
  g.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
  return g;
}

/** vertex of a worn or bare geometry nearest to a place: its point, normal and skin */
function nearest(geo: BufferGeometry, x: number, y: number, z: number) {
  const p = geo.getAttribute("position"), n = geo.getAttribute("normal");
  let best = 0, far = Infinity;
  for (let i = 0; i < p.count; i++) { const d = (p.getX(i) - x) ** 2 + (p.getY(i) - y) ** 2 + (p.getZ(i) - z) ** 2; if (d < far) { far = d; best = i; } }
  return { i: best, p: new Vector3().fromBufferAttribute(p, best), n: new Vector3().fromBufferAttribute(n, best) };
}
/** gives every vertex of `geo` the skin of the nearest vertex of the body */
function likeSkin(geo: BufferGeometry, body: BufferGeometry) {
  const p = geo.getAttribute("position"), from = body.getAttribute("skinIndex"), fw = body.getAttribute("skinWeight"), si = new Uint16Array(p.count * 4), sw = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const { i: at } = nearest(body, p.getX(i), p.getY(i), p.getZ(i));
    for (let k = 0; k < 4; k++) { si[i * 4 + k] = from.getComponent(at, k); sw[i * 4 + k] = fw.getComponent(at, k); }
  }
  geo.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4));
  geo.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
  return geo;
}
/** a strap laid over the body through the given places */
export function strapOver(body: BufferGeometry, through: V3[], width: number, thick: number, color: RGB, lift = 0.004, closed = false) {
  const spots = through.map(([x, y, z]) => nearest(body, x, y, z)), pts = smoothPath((closed ? [...spots, spots[0]!] : spots).map(({ p, n }) => p.clone().addScaledVector(n, lift)), 6),
    g = grid(8, pts.length - 1, (u, _v, _i, j) => {
      const p = pts[j]!, t = pts[Math.min(pts.length - 1, j + 1)]!.clone().sub(pts[Math.max(0, j - 1)]!).normalize(), n = nearest(body, p.x, p.y, p.z).n, s = new Vector3().crossVectors(t, n).normalize(),
        a = u * TAU, c = Math.cos(a), q = Math.sin(a), at = p.clone().addScaledVector(s, Math.sign(c) * Math.abs(c) ** 0.4 * width / 2).addScaledVector(n, Math.max(-0.2, q) * thick),
        light = (Math.abs(c) > 0.75 ? 0.6 : 1) * (0.85 + 0.15 * Math.sin(j * 1.9));
      return { p: [at.x, at.y, at.z], uv: [u * width * 30, j * 0.25], c: [color[0] * light, color[1] * light, color[2] * light] };
    }, { wrapU: true });
  return likeSkin(g, body);
}

/** Tufts of fur or wisps of hair growing out of a skin wherever `where` says so (0 to 1), combed along `comb`. */
export function tufts(body: BufferGeometry, where: (x: number, y: number, z: number) => number, { count, length, width, color, comb = [0, -1, 0], lift = 0.45, seed = 1 }: { count: number; length: number; width: number; color: RGB[]; comb?: V3; lift?: number; seed?: number }) {
  const r = random(seed), p = body.getAttribute("position"), n = body.getAttribute("normal"), bone = body.getAttribute("skinIndex"), share = body.getAttribute("skinWeight"), index = body.index!, tri: number[] = [], sums: number[] = [], a = new Vector3(), b = new Vector3(), c = new Vector3();
  let area = 0;
  for (let t = 0; t < index.count; t += 3) {
    a.fromBufferAttribute(p, index.getX(t)); b.fromBufferAttribute(p, index.getX(t + 1)); c.fromBufferAttribute(p, index.getX(t + 2));
    const k = where((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3);
    if (k <= 0) continue;
    area += b.sub(a).cross(c.sub(a)).length() * k;
    tri.push(t); sums.push(area);
  }
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [], out = new Vector3(), dir = new Vector3(), side = new Vector3(), at = new Vector3(), down = new Vector3(...comb);
  for (let q = 0; q < count && tri.length; q++) {
    const pick = r() * area, t = tri[Math.max(0, sums.findIndex((s) => s >= pick))]!, i = [0, 1, 2].map((k) => index.getX(t + k)) as V3;
    let u = r(), v = r();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    at.set(0, 0, 0); out.set(0, 0, 0);
    [1 - u - v, u, v].forEach((k, j) => { at.addScaledVector(a.fromBufferAttribute(p, i[j]!), k); out.addScaledVector(a.fromBufferAttribute(n, i[j]!), k); });
    out.normalize();
    dir.copy(down).addScaledVector(out, lift - down.dot(out)).add(a.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.7)).normalize();
    side.crossVectors(dir, out).normalize();
    const long = length * (0.6 + 0.8 * r()), w = width * (0.6 + 0.8 * r()), tone = color[Math.floor(r() * color.length)]!, light = 0.7 + 0.6 * r(), first = pos.length / 3;
    // root, bulge and tip: a folded blade that droops
    ([[0, 0.55, 0], [0.42, 1, -0.05], [1, 0.06, -0.3]] as const).forEach(([k, wide, droop], j) => {
      for (const s of [-1, 0, 1]) {
        a.copy(at).addScaledVector(dir, long * k).addScaledVector(out, long * droop * 0.6 + (s ? 0 : w * 0.4)).addScaledVector(side, s * w * wide);
        pos.push(a.x, a.y, a.z);
        b.copy(out).addScaledVector(side, s * 0.6).addScaledVector(dir, 0.25).normalize();
        nor.push(b.x, b.y, b.z);
        uv.push(s, k);
        const shade = light * [0.42, 0.9, 1.25][j]!;
        col.push(tone[0] * shade, tone[1] * shade, tone[2] * shade);
        for (let e = 0; e < 4; e++) { si.push(bone.getComponent(i[0]!, e)); sw.push(share.getComponent(i[0]!, e)); }
      }
    });
    for (const [x, y, z] of [[0, 1, 3], [1, 4, 3], [1, 2, 4], [2, 5, 4], [3, 4, 7], [4, 5, 7]]) idx.push(first + x!, first + y!, first + z!);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new Float32BufferAttribute(uv, 2)); g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(si), 4)); g.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  return g;
}

/** a plait of three strands from the first point to the last, tied off with a ring at the end */
export function plait(points: V3[], radius: number, color: RGB, turns = 9) {
  return tube(smoothPath(points.map((p) => v3(...p)), 8), {
    seg: 8, radius: (t) => { const k = radius * (1 - 0.45 * t) * (0.84 + 0.22 * Math.abs(Math.sin(t * turns * PI))); return [k, k * 0.86]; },
    shade: (t, a) => { const f = 0.45 + 0.75 * Math.abs(Math.sin(t * turns * PI + Math.cos(a) * 1.3)); return [color[0] * f, color[1] * f, color[2] * f]; },
  });
}
/** a bent tapering horn, tusk, tooth or claw */
export const horn = (points: V3[], radius: number, color: RGB = [0.82, 0.74, 0.56], flat = 1, seg = 8) =>
  tube(smoothPath(points.map((p) => v3(...p)), 4), { seg, radius: (t) => { const r = Math.max(0.0006, radius * (1 - t) ** 0.65); return [r, r * flat]; }, shade: (t, a) => { const f = 0.62 + 0.42 * ramp(0, 0.45, t) + 0.05 * Math.sin(a * 5); return [color[0] * f, color[1] * f * (0.93 + 0.07 * t), color[2] * f * (0.8 + 0.2 * t)]; } });

/** the skull of a small beast, looking along +z, about `size` long */
export function beastSkull(size: number, horns = false) {
  const f = (X: number, y: number, z: number) => {
    const x = Math.abs(X);
    let d = melt(blob(x, y, z, 0, 0.02, -0.22, 0.24, 0.2, 0.26), blob(x, y, z, 0, -0.05, 0.2, 0.115, 0.1, 0.34), 0.16);
    d = melt(d, blob(x, y, z, 0.17, -0.02, 0.0, 0.07, 0.05, 0.16), 0.06);
    d = carveOut(d, -blob(x, y, z, 0.15, 0.045, 0.05, 0.075, 0.07, 0.11), 0.03);
    d = carveOut(d, -blob(x, y, z, 0.035, 0.0, 0.5, 0.03, 0.04, 0.09), 0.02);
    return d;
  };
  const bone = finish(carve(f, [-0.32, 0.32, -0.28, 0.3, -0.56, 0.6], 0.045), f, (_x, y, z, _n, open) => { const k = 0.6 + 0.4 * open; return [0.78 * k, (0.7 - 0.05 * z) * k, (0.52 + 0.1 * y) * k, 0, 0]; }, 700);
  bone.deleteAttribute("aSkin");
  const list = [bone, ...[-1, 1].flatMap((s) => [0.28, 0.38, 0.47].map((z) => horn([[s * 0.07, -0.12, z], [s * 0.07, -0.2, z + 0.01]], 0.022)))];
  if (horns) for (const s of [-1, 1]) list.push(horn([[s * 0.13, 0.14, -0.2], [s * 0.4, 0.34, -0.3], [s * 0.62, 0.72, -0.18], [s * 0.6, 1.12, 0.05]], 0.075, [0.42, 0.33, 0.24]));
  return merged(list).scale(size, size, size);
}

/** turns a shape modelled like a sword (+y to the tip, edge to +x) so that a fist holds it; `pitch` as in SWORD_GRIP is 2.07 */
export function held(geo: BufferGeometry, pitch: number, at: V3, size = 1) {
  const p = geo.getAttribute("position"), n = geo.getAttribute("normal"), c = Math.cos(pitch), s = Math.sin(pitch);
  for (const [a, k] of [[p, size], [n, 1]] as const) for (let i = 0; i < a.count; i++) {
    const x = a.getX(i) * k, y = a.getY(i) * k, z = a.getZ(i) * k;
    a.setXYZ(i, -z, -s * x + c * y, c * x + s * y);
  }
  return geo.translate(...at);
}
/** forged iron cut to an outline, its edge ground sharp on every side; dark where rust sits, bright at the edge */
export function forgedPlate(outline: Point[], thick: number, bevel: number, rust = 0.5) {
  // a plate closes toward the origin, which for a blade lies in the fist: work about its own middle
  const mx = outline.reduce((sum, o) => sum + o[0], 0) / outline.length, my = outline.reduce((sum, o) => sum + o[1], 0) / outline.length;
  const g = plate(outline.map(([x, y]): Point => [x - mx, y - my]), [[bevel * 2.4, -thick, 0.7, 0], [bevel * 2.4, -thick, 0.7], [bevel, -thick, 0.78], [0, 0, 1.5], [0, 0, 1.5], [bevel, thick, 0.78], [bevel * 2.4, thick, 0.7], [bevel * 2.4, thick, 0.7, 0]], undefined, (x, y) => [y * 7, x * 7]).translate(mx, my, 0),
    p = g.getAttribute("position"), c = g.getAttribute("color"), n = g.getAttribute("normal");
  for (let i = 0; i < p.count; i++) {
    // the middle, where all corners meet, has no normal of its own, and a black pixel would bloom white
    if (Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) < 0.5) n.setXYZ(i, 0, 0, Math.sign(p.getZ(i)));
    const x = p.getX(i), y = p.getY(i), k = rust * clamp(0.5 + 0.6 * Math.sin(x * 61 + y * 23) * Math.sin(y * 47 - x * 31)) * (c.getX(i) > 1.2 ? 0.25 : 1), l = c.getX(i);
    c.setXYZ(i, l * mix(0.42, 0.3, k), l * mix(0.42, 0.17, k), l * mix(0.44, 0.1, k));
  }
  return g;
}
/** a shaft with a leather-wrapped grip about the origin */
export const haft = (from: number, to: number, r: number, crook: number, color: RGB) => tube(Array.from({ length: 22 }, (_, i) => { const t = i / 21; return v3(Math.sin(t * 6.3 + 1) * crook, mix(from, to, t), Math.cos(t * 4.7) * crook); }), {
  seg: 8, uRep: 1, vRep: (to - from) * 4, radius: (t) => r * (1 + 0.12 * Math.sin(t * 23) * Math.min(1, crook * 60)) * (1 - 0.12 * t),
  shade: (t, a) => { const f = (Math.abs(mix(from, to, t)) < 0.1 ? 0.45 + 0.35 * Math.abs(Math.sin(t * 90 + a)) : 0.8 + 0.2 * Math.sin(a * 3 + t * 30)); return [color[0] * f, color[1] * f, color[2] * f]; },
});
export const rivet = (at: V3, r = 0.006, color: RGB = [0.5, 0.46, 0.4]) => G(turned([[r, 0], [r * 0.9, r * 0.5], [0.0002, r * 0.8]], 7).rotateX(PI / 2), at, [0, 0, 0], [1, 1, 1], color);
/** claws on every finger of a hand model */
export const claws = (nails: { bone: number; at: Vector3; dir: Vector3 }[], rigid: (g: BufferGeometry, bone: number) => BufferGeometry, long: number, radius: number, color: RGB) =>
  nails.map(({ bone, at, dir }) => { const a = at.clone().addScaledVector(dir, -radius * 1.4), b = at.clone().addScaledVector(dir, long * 0.55), c = at.clone().addScaledVector(dir, long); c.x += (bone === BONE.handL ? 1 : -1) * long * 0.32; c.y -= long * 0.1; return rigid(horn([a.toArray(), b.toArray(), c.toArray()], radius, color, 0.7, 6), bone); });
/** three curved plates over a shoulder, on the average man; side -1 or 1 */
export function shoulderPlates(side: number, rows: number, color: RGB, spikes: boolean) {
  const list: BufferGeometry[] = [], extra: BufferGeometry[] = [], flip = (g: BufferGeometry) => (side < 0 ? mirrorX(g) : g);
  for (let k = 0; k < rows; k++) {
    const grow = 0.076 + 0.006 * (rows - k) + (k ? 0 : 0.004), top = 1.475 - k * 0.043;
    list.push(grid(14, 7, (u, v) => {
      const a = (u - 0.5) * 2.9, back = v > 0.92 || Math.abs(u - 0.5) > 0.47, down = v * (k ? 0.052 : 0.075), r = grow * (k ? 1 : Math.sin(0.35 + v * 1.25)) * (back ? 0.965 : 1),
        wear = 0.75 + 0.25 * Math.sin(u * 17 + k * 3) * Math.sin(v * 9 + k), edge = v > 0.84 && v < 0.93 ? 1.6 : 1;
      return { p: [side * (0.196 + Math.cos(a) * r), top - down - 0.012 * Math.cos(a * 2), Math.sin(a) * r * 1.08], uv: [a * 0.6, v * 0.4], c: [color[0] * wear * edge, color[1] * wear * edge, color[2] * wear * edge] };
    }, { flip: side > 0 }));
    for (const a of [-1.15, 1.15]) extra.push(flip(G(turned([[0.0075, 0], [0.0068, 0.004], [0.0002, 0.0065]], 7).rotateZ(-PI / 2).rotateY(-a), [0.196 + Math.cos(a) * grow, top - (k ? 0.026 : 0.05), Math.sin(a) * grow * 1.08], [0, 0, 0], [1, 1, 1], [0.5, 0.42, 0.3])));
  }
  if (spikes) for (const [a, y] of [[-0.55, 1.44], [0, 1.455], [0.55, 1.44]] as const) extra.push(horn([[side * (0.19 + Math.cos(a) * 0.07), y, Math.sin(a) * 0.08], [side * (0.19 + Math.cos(a) * 0.1), y + 0.03, Math.sin(a) * 0.1], [side * (0.19 + Math.cos(a) * 0.125), y + 0.075, Math.sin(a) * 0.12]], 0.014, [0.42, 0.42, 0.44]));
  return [...list, ...extra].map((g) => onBone(g, side < 0 ? BONE.armL : BONE.armR));
}
/** an eyeball looking along +z: pupil, streaked iris with a dark rim, yellowed white with blood at the edge */
export function eyeball(at: V3, r: number, iris: RGB, out: number) {
  const rings: [angle: number, c: RGB][] = [[0, [0.004, 0.004, 0.004]], [0.17, [0.004, 0.004, 0.004]], [0.19, [iris[0] * 1.3, iris[1] * 1.3, iris[2] * 1.3]], [0.42, iris], [0.5, [iris[0] * 0.12, iris[1] * 0.12, iris[2] * 0.12]], [0.56, [0.42, 0.34, 0.2]], [0.95, [0.3, 0.17, 0.1]], [1.5, [0.12, 0.04, 0.03]], [2.2, [0.05, 0.02, 0.02]]];
  const g = grid(16, rings.length - 1, (u, _v, _i, j) => {
    const [a, c] = rings[j]!, t = u * TAU, streak = j === 3 || j === 2 ? 0.8 + 0.35 * Math.sin(u * 16 * PI * 1.4) : 1;
    return { p: [Math.cos(t) * Math.sin(a) * r, Math.sin(t) * Math.sin(a) * r, Math.cos(a) * r], uv: [u, j], c: [c[0] * streak, c[1] * streak, c[2] * streak] };
  }, { wrapU: true, flip: true });
  return g.rotateY(out).translate(...at);
}
