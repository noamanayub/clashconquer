import { Color, Float32BufferAttribute, IcosahedronGeometry, Vector3 } from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const rnd = (n: number) => { const s = Math.sin(n * 91.7 + 17.3) * 43758.5453; return s - Math.floor(s); };
const step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mean = new Color("#96948c"), tint = (hex: string) => { const c = new Color(hex); return new Color(c.r / mean.r, c.g / mean.g, c.b / mean.b); };
const STONE = [tint("#6d6a63"), tint("#878073")], EARTH = tint("#4a3e2d"), LICHEN = tint("#7d8054"), MOSS = tint("#4c572c"), CRACK = tint("#3d3934");

/** Broken rock about 0.8 in radius: split along flat faces, stepped where its layers have weathered, wider at the foot.
 *  Everything below `ground` lies in the earth. */
export function boulderGeometry(seed: number, detail: number, ground = -0.45) {
  const raw = new IcosahedronGeometry(1, detail);
  raw.deleteAttribute("normal"); raw.deleteAttribute("uv");
  const g = mergeVertices(raw), p = g.getAttribute("position"), d = new Vector3(), tilt = new Vector3(rnd(seed + 1) - 0.5, 1.7, rnd(seed + 2) - 0.5).normalize();
  const cuts = Array.from({ length: 13 }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / 13, r = Math.sqrt(1 - y * y), a = i * 2.4 + seed * 1.7 + rnd(seed + i * 7) * 0.9;
    return { n: new Vector3(Math.cos(a) * r, y, Math.sin(a) * r), at: 0.66 + rnd(seed + i * 11) * 0.2 };
  });
  const seam = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    let r = 1;
    for (const c of cuts) { const k = d.dot(c.n); if (k > 0.05) r = Math.min(r, c.at / k); }
    r = Math.min(r, 0.98) * 0.94 + 0.05;
    // layers of uneven thickness, each set back a little from the one below
    const h = d.dot(tilt) * r, layer = h * 4.6 + 0.5 * Math.sin(h * 5 + seed) + 0.25 * Math.sin(d.x * 4 + seed), f = layer - Math.floor(layer);
    seam[i] = 1 - step(0, 0.22, f);
    r *= 1 + 0.075 * (rnd(Math.floor(layer) + seed * 3) - 0.5) * 2 - 0.07 * seam[i] + 0.022 * Math.sin(d.x * 13 + d.z * 9 + seed) + 0.016 * Math.sin(d.y * 21 - d.z * 15);
    const foot = 1 + 0.14 * step(0.1, -0.5, d.y);
    p.setXYZ(i, d.x * r * foot, d.y * r, d.z * r * foot);
  }
  g.computeVertexNormals();
  const n = g.getAttribute("normal"), colors: number[] = [], c = new Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), blot = Math.sin(x * 7.3 + seed) * Math.sin(z * 6.1 - seed) * 0.6 + 0.4 * Math.sin(x * 15 + y * 13 - z * 11);
    c.copy(STONE[0]).lerp(STONE[1], 0.5 + 0.5 * blot).lerp(CRACK, seam[i] * 0.55);
    c.lerp(LICHEN, step(0.28, 0.62, blot) * step(0, 0.5, n.getY(i)) * 0.75);
    c.lerp(MOSS, step(0.1, 0.5, -blot) * step(0.45, 0.85, n.getY(i)) * 0.6);
    c.lerp(EARTH, step(0.4, 0.02, y - ground + blot * 0.12) * 0.85).toArray(colors, i * 3);
  }
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.computeBoundingSphere();
  return g;
}
