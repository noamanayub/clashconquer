// Hair and beards for any head: ribbons of strands laid over the skull, combed by style, then left to hang.
// Built on the plain head and moved with the face by the same warp.
import { type BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { PI, TAU, bump, clamp, grid, merged, mix, ramp, sm, tube, type V3 } from "./avatar-geo";
import type { BeardStyle, HairStyle } from "./face-looks";
import { hash } from "./avatar-textures";

export interface Skull {
  point(theta: number, y: number): V3;
  normal(theta: number, y: number): Vector3;
  /** half width, reach to the front and to the back, and centre of a slice */
  slice(y: number): { a: number; f: number; b: number; c: number };
  temple(theta: number, y: number): number;
  curve(keys: [number, number][]): (x: number) => number;
  top: number;
}
export interface HairParts { scalp: BufferGeometry; layers: BufferGeometry; locks: BufferGeometry }

const DEG = PI / 180, DOWN = new Vector3(0, -1, 0);

/** where the hair begins, by angle from the front in degrees: rounded over the brow, back at the temples, down before the ear, close round it and down to the nape */
const HAIRLINE: Record<"female" | "male", [number, number][]> = {
  female: [[0, 0.187], [20, 0.1865], [30, 0.1815], [40, 0.172], [49, 0.157], [58, 0.14], [66, 0.12], [72, 0.108], [77, 0.106], [81, 0.112], [86, 0.125], [92, 0.1285], [100, 0.1265], [106, 0.117], [110, 0.105], [115, 0.09], [121, 0.077], [130, 0.068], [150, 0.062], [180, 0.0595]],
  male: [[0, 0.187], [12, 0.188], [24, 0.1925], [34, 0.191], [43, 0.181], [51, 0.165], [58, 0.149], [64, 0.128], [68, 0.107], [73, 0.0985], [78, 0.1], [82, 0.111], [86, 0.125], [92, 0.1285], [100, 0.1265], [106, 0.117], [110, 0.105], [115, 0.09], [121, 0.077], [130, 0.068], [150, 0.062], [180, 0.0595]],
};
export const hairline = (deg: number, female: boolean) => {
  const keys = HAIRLINE[female ? "female" : "male"], i = keys.findIndex(([d], k) => k > 0 && deg <= d), [d0, y0] = keys[i - 1]!, [d1, y1] = keys[i]!;
  return mix(y0, y1, (deg - d0) / (d1 - d0));
};

/** the upper edge of what is left on a balding head: a band round the sides and back */
export const baldLine = (deg: number) => mix(0.12, 0.196, ramp(60, 104, deg));

export function buildHair(style: HairStyle, beard: BeardStyle, female: boolean, skull: Skull): HairParts {
  const { point, normal, slice, curve, top, temple } = skull,
    line = curve(HAIRLINE[female ? "female" : "male"]),
    // how far the hair as a whole stands off the skull, away from its edge
    volume = { crop: female ? 0.007 : 0.003, balding: 0.0012, bald: 0, tied: 0.0055, bun: 0.0055, braid: 0.0055, swept: 0.009, side: 0.009, curly: 0.011, neck: 0.008, long: 0.008, bob: 0.01 }[style],
    body = (deg: number, y: number) => volume * ramp(0, 0.034, y - low(deg)) * ramp(0.12, 0.19, y),
    bald = style === "bald", horseshoe = style === "balding",
    high = (deg: number) => (horseshoe ? baldLine(deg) : top - 0.0006),
    low = (deg: number) => Math.min(line(deg), high(deg)),
    neckSide = curve([[-0.2, 0.24], [-0.13, 0.214], [-0.1, 0.174], [-0.075, 0.13], [-0.05, 0.112], [-0.02, 0.102], [0, 0.074], [0.03, 0.06]]),
    neckBack = curve([[-0.2, 0.158], [-0.13, 0.15], [-0.1, 0.136], [-0.075, 0.12], [-0.05, 0.11], [-0.02, 0.102], [0, 0.07], [0.03, 0.058]]);
  let id = 0;
  const over = style === "swept" || style === "side" || style === "crop" || horseshoe ? 0 : 1, beforeEar = (deg: number, y: number) => deg > 50 && deg < 90 && y < 0.132;
  const r = () => hash(++id * 3.71 + 11.3);

  /** scales p out from the middle of the head until it lies `off` above the skin; cling 1 also draws it in */
  const lay = (p: Vector3, off: number, cling: number) => {
    let m: number, cy = p.y, cz = -0.006;
    const th = Math.atan2(p.x, p.z + 0.008), slim = 1 - temple(th, p.y);
    // hair that crosses an ear lies over it
    off += body(Math.abs(th) / DEG, p.y) + 0.0095 * bump(p.y - 0.107, 0.032) * bump(p.z + 0.012, 0.019) * over;
    if (p.y > 0.15) {
      cy = 0.15;
      cz = -0.008;
      m = Math.hypot(p.x / (0.0775 * slim + off), (p.y - cy) / (0.088 + off), (p.z - cz) / ((p.z > cz ? 0.1085 : 0.086) + off));
    } else {
      const s = slice(Math.max(p.y, 0.003)), under = p.y < 0.075, a = Math.max(s.a, under ? neckSide(p.y) : 0),
        b = Math.max(s.b - s.c - 0.006, under ? neckBack(p.y) : 0.05), f = p.y < -0.01 ? neckBack(p.y) : s.f + s.c + 0.006;
      m = Math.hypot(p.x / (a * slim + off), (p.z - cz) / ((p.z > cz ? f : b) + off));
    }
    const k = m < 1 ? 1 / Math.max(m, 0.2) : mix(1, 1 / m, cling);
    p.set(p.x * k, cy + (p.y - cy) * k, cz + (p.z - cz) * k);
    return p;
  };

  interface Comb { dir: Vector3; len: number; width: number; lift?: number; gravity?: number; cling?: number; curl?: number; /** how far a lock winds round on the skull, in radians */ coil?: number; seg?: number; taper?: number; shade?: number; /** how much of the strand map is used; less than 1 keeps the ends full */ reach?: number; to?: Vector3; /** how strongly the ends turn in to the neck */ tuck?: number }
  const ribbon = (root: Vector3, n0: Vector3, o: Comb) => {
    const { len, width, lift = 0.004, gravity = 0, cling = 1, curl = 0, coil = 0, seg = 6, taper = 0.55, shade = 1, reach = 1, to, tuck = 0 } = o, d = o.dir.clone().normalize(), p = root.clone(),
      path: Vector3[] = [], seed = r(), turn = r() * TAU, flip = r() > 0.5, tmp = new Vector3();
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      path.push(p.clone());
      // over the crown first, and only then down to the knot
      if (to) d.copy(to).sub(p).setY((to.y - p.y) * ramp(0.05, -0.05, p.z)).normalize();
      else d.lerp(DOWN, gravity * t).normalize();
      if (coil) d.applyAxisAngle(tmp.set(p.x, p.y - Math.min(p.y, 0.15) + 0.004, p.z + 0.006).normalize(), coil / seg);
      if (tuck && t > 0.55) d.lerp(tmp.set(-p.x * 9, -0.5, -0.1), Math.min(1, tuck * (t - 0.55))).normalize();
      p.addScaledVector(d, len / seg);
      if (curl) p.add(tmp.set(Math.cos(turn + t * 9) * curl, Math.sin(turn + t * 9) * curl * 0.6, Math.sin(turn * 2 + t * 8) * curl));
      lay(p, 0.0016 + seed * 0.0036 + lift * Math.sin(PI * Math.min(0.94, (t + 1 / seg) ** 1.15)), p.y > (seg < 3 ? 0.03 : 0.06) ? cling : 0); // short hair follows the nape, long hair leaves it
    }
    const out = new Vector3(), side = new Vector3(), along = new Vector3();
    const normals: number[] = [], g = grid(1, seg, (u, v, _i, j) => {
      along.copy(path[Math.min(seg, j + 1)]!).sub(path[Math.max(0, j - 1)]!).normalize();
      out.copy(path[j]!).sub(tmp.set(0, Math.min(path[j]!.y, 0.15) - 0.01, -0.006)).normalize().lerp(n0, 0.3 * (1 - v)).normalize();
      side.crossVectors(along, out).normalize();
      const w = width * (1 - taper * v ** 1.8) * (0.3 + 0.7 * Math.min(1, v * 5)), e = (u - 0.5) * w;
      tmp.copy(path[j]!).addScaledVector(side, e);
      const c = (0.58 + 0.56 * seed) * shade, at: V3 = [tmp.x, tmp.y, tmp.z];
      // shaded as part of one rounded mass, not as a flat strip
      out.addScaledVector(side, (u - 0.5) * 1.1).normalize();
      normals.push(out.x, out.y, out.z);
      return { p: at, uv: [flip ? 1 - u : u, v * reach], c };
    });
    g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    return g;
  };
  // coils and braids lean toward the same rounding
  const soften = (g: BufferGeometry) => {
    const p = g.getAttribute("position"), n = g.getAttribute("normal"), v = new Vector3(), q = new Vector3();
    for (let i = 0; i < p.count; i++) {
      q.set(p.getX(i), p.getY(i) - Math.min(p.getY(i), 0.15) + 0.012, p.getZ(i) + 0.006).normalize();
      v.fromBufferAttribute(n, i);
      if (v.dot(q) < 0) v.negate();
      v.lerp(q, 0.62).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
    return g;
  };

  const roots: { p: Vector3; n: Vector3; deg: number; y: number; th: number }[] = [],
    scatter = (count: number, from = 0.061) => {
      roots.length = 0;
      for (let i = 0; i < count; i++) {
        const y = mix(from, top - 0.001, ((i * 0.7548776662) % 1)), th = ((((i * 0.5698402911) % 1) * 2 - 1) * PI), deg = Math.abs(th) / DEG;
        if (y < low(deg) + 0.003 || y > high(deg)) continue;
        const n = normal(th, y);
        roots.push({ p: new Vector3(...point(th, y)).addScaledVector(n, 0.002), n, deg, y, th });
      }
      return roots;
    },
    // extra roots along the front edge, so the hair starts in a soft irregular line
    fringe = (count: number, reach = 62) => Array.from({ length: count }, (_, i) => {
      const th = (((i + 0.5) / count) * 2 - 1) * reach * DEG + (r() - 0.5) * 0.05, deg = Math.abs(th) / DEG, y = low(deg) + 0.001 + r() * 0.004, n = normal(th, y);
      return { p: new Vector3(...point(th, y)).addScaledVector(n, 0.001), n, deg, y, th };
    });
  const crown: BufferGeometry[] = [], sides: BufferGeometry[] = [], v = (x: number, y: number, z: number) => new Vector3(x, y, z),
    rand = (k: number) => (r() - 0.5) * 2 * k,
    cropped = (q: (typeof roots)[number], len: number, width = 0.0075) => ribbon(q.p, q.n, { dir: v(rand(0.35) + q.p.x * 3, -1, q.deg < 60 ? 0.9 : -0.35), len: len * (0.8 + 0.4 * r()) * mix(q.deg < 60 ? 0.4 : 0.25, 1, ramp(0, q.deg < 60 ? 0.014 : 0.024, q.y - low(q.deg))), width, lift: 0.002, seg: 2, taper: 0.75, shade: mix(1.35, 1, ramp(0, 0.02, q.y - low(q.deg))) }),
    // short fine hairs that escape along the edge of hair combed back
    baby = () => {
      for (const q of fringe(110, 76)) sides.push(ribbon(q.p, q.n, { dir: v(q.p.x * 5 + rand(0.9), 0.35 + r(), -0.6), len: 0.008 + 0.013 * r(), width: 0.0055, lift: 0.0004, seg: 2, taper: 0.85, shade: 1.1 }));
    },
    // hair pulled tight to one spot at the back
    gathered = (knot: Vector3) => {
      baby();
      for (const q of [...scatter(230), ...fringe(50, 72)]) {
        const reach = q.p.distanceTo(knot);
        // what grows before the ear is too short to reach
        if (reach < 0.02 || beforeEar(q.deg, q.y)) continue;
        crown.push(ribbon(q.p, q.n, { dir: v(0, 0, -1), to: knot, len: Math.min(reach * 0.97, 0.13 + r() * 0.05), width: 0.013, lift: 0.0015 + 0.0015 * r(), seg: 6, taper: 0.7 }));
      }
    },
    tail = (knot: Vector3, len: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU, n = v(Math.cos(a), 0, Math.sin(a) - 0.4).normalize();
        crown.push(ribbon(knot.clone().addScaledVector(n, 0.006), n, { dir: v(Math.cos(a) * 0.12, 0.15, -1), len: len * (0.8 + 0.3 * r()), width: 0.017, gravity: 0.9, cling: 0, lift: 0.004, seg: 7, taper: 0.7 }));
      }
      crown.push(ribbonBand(knot));
    },
    ribbonBand = (knot: Vector3) => tube([knot.clone().add(v(0, 0.006, 0.004)), knot.clone().add(v(0, -0.001, -0.007))], { radius: () => 0.0135, seg: 8, shade: () => 0.45, uRep: 1, vRep: 0.1 }),
    hanging = (hem: number, parting: number, tuck: number) => {
      baby();
      for (const q of [...scatter(250, 0.1), ...fringe(40, 74)]) {
        const s = q.p.x + rand(0.004) >= parting ? 1 : -1, ahead = ramp(0.0, 0.08, q.p.z),
          sideway = ramp(0.14, 0.2, q.y);
        crown.push(ribbon(q.p, q.n, {
          dir: v(s * mix(0.35, 1, sideway), mix(-1, 0.12, sideway), mix(-0.35, -0.55, ahead)), len: q.y - hem + 0.05 * sideway + rand(tuck > 1 ? 0.01 : 0.03), width: 0.022,
          gravity: 0.75, cling: 0.85, lift: 0.002 + 0.005 * r(), seg: 9, taper: 0.5, curl: 0.0008, reach: 0.84, tuck,
        }));
      }
    };

  if (style === "swept") {
    baby();
    for (const q of [...scatter(300), ...fringe(40, 50)]) {
      const up = ramp(0.165, 0.2, q.y);
      if (up < 0.35) sides.push(cropped(q, 0.026));
      else crown.push(ribbon(q.p, q.n, { dir: v(0.35 + q.p.x * 9 + rand(0.25), 0.1, -1), len: mix(0.045, 0.085, ramp(0, 0.09, q.p.z)) * (0.85 + 0.3 * r()), width: 0.015, lift: mix(0.002, 0.009, ramp(-0.01, 0.085, q.p.z)), seg: 6 }));
    }
  } else if (style === "side") {
    const part = 0.032;
    for (const q of [...scatter(300), ...fringe(40, 52)]) {
      const s = q.p.x + rand(0.012) > part ? 1 : -1, up = ramp(0.16, 0.195, q.y);
      if (up < 0.35) sides.push(cropped(q, 0.028));
      else crown.push(ribbon(q.p, q.n, { dir: v(s, 0.05, mix(-0.75, 0.15, ramp(0.05, 0.095, q.p.z)) + rand(0.15)), len: s > 0 ? 0.045 : 0.075, width: 0.016, gravity: 0.35, lift: mix(0.002, 0.007, ramp(0, 0.09, q.p.z)), seg: 6 }));
    }
  } else if (style === "crop" || horseshoe) {
    for (const q of scatter(horseshoe ? 620 : 520)) (q.y > 0.18 ? crown : sides).push(cropped(q, horseshoe ? 0.022 : female ? 0.034 : 0.02));
    if (female) for (const q of fringe(22, 56)) crown.push(ribbon(q.p, q.n, { dir: v(0.8, -0.5, 0.2), len: 0.04, width: 0.014, lift: 0.004, gravity: 0.3, seg: 4 }));
  } else if (style === "curly") {
    for (const q of [...scatter(420), ...fringe(40, 58)]) {
      if (q.deg > 62 && q.deg < 116 && q.y < 0.14) continue;
      const up = ramp(0.13, 0.2, q.y), a = r() * TAU, dir = v(1, 0, 0).cross(q.n).normalize().applyAxisAngle(q.n, a);
      crown.push(ribbon(q.p, q.n, { dir, len: mix(0.024, 0.042, up) * (0.8 + 0.5 * r()), width: mix(0.009, 0.013, up), lift: mix(0.003, 0.009, up) * (0.5 + 0.8 * r()), coil: (r() > 0.4 ? 1 : -1) * mix(3, 4.6, r()), seg: 6, taper: 0.8 }));
    }
  } else if (style === "neck") {
    for (const q of [...scatter(210), ...fringe(26, 60)]) {
      if (beforeEar(q.deg, q.y)) continue;
      const s = q.p.x + rand(0.006) > 0 ? 1 : -1;
      crown.push(ribbon(q.p, q.n, { dir: v(s * (q.y > 0.19 ? 0.75 : 0.15), 0, -1), len: Math.max(0.05, q.y - 0.012 + (q.p.z + 0.09) * 0.75 + rand(0.02)), width: 0.018, gravity: 0.6, cling: 0.9, lift: 0.003, seg: 8, taper: 0.45 }));
    }
  } else if (style === "tied") {
    const knot = v(0, female ? 0.152 : 0.128, female ? -0.103 : -0.105);
    gathered(knot);
    tail(knot, female ? 0.2 : 0.09, female ? 16 : 12);
  } else if (style === "bun") {
    const knot = v(0, 0.207, -0.082);
    gathered(knot);
    const ball = knot.clone().add(v(0, 0.016, -0.016));
    // turns of hair wound round the knot
    for (let k = 0; k < 4; k++) {
      const tilt = 0.5 + k * 0.75, ring = Array.from({ length: 15 }, (_, i) => {
        const a = (i / 14) * TAU + k;
        return ball.clone().add(v(Math.cos(a) * 0.021, Math.sin(a) * Math.cos(tilt) * 0.021, Math.sin(a) * Math.sin(tilt) * 0.019));
      });
      crown.push(soften(tube(ring, { radius: () => 0.0135, seg: 7, caps: false, shade: (_t, a) => 0.85 + 0.25 * Math.sin(a * 3), uRep: 1, vRep: 0.28 })));
    }
  } else if (style === "braid") {
    const knot = v(0, 0.088, -0.094);
    gathered(knot);
    for (let k = 0; k < 3; k++) {
      const path = Array.from({ length: 24 }, (_, i) => {
        const t = i / 23, w = t * TAU * 2.6 + (k * TAU) / 3, slim = 1 - 0.45 * t,
          p = v(Math.sin(w) * 0.0115 * slim, 0.09 - 0.235 * t, -0.098 + Math.sin(w * 2) * 0.006);
        return lay(p, 0.013, 0);
      });
      crown.push(tube(path, { radius: (t) => 0.0095 * (1 - 0.5 * t), seg: 6, shade: (_t, a) => 0.8 + 0.3 * Math.sin(a * 2), uRep: 1, vRep: 0.28 }));
    }
    crown.push(tube([v(0, -0.142, -0.166), v(0, -0.152, -0.168)], { radius: () => 0.0085, seg: 7, shade: () => 0.4, vRep: 0.1 }));
  } else if (style === "long") hanging(-0.115, 0.012, 0.15);
  else if (style === "bob") hanging(-0.004, -0.02, 2.2);

  // ---- the close layer on the skin, ragged along the hairline, and the beard: both stay put when the hair sways ----
  const close: BufferGeometry[] = [], half = Array.from({ length: 32 }, (_, i) => (i < 8 ? i * 7.5 : i < 24 ? 60 + (i - 8) * 4 : 124 + (i - 24) * 8) * DEG), // narrow steps round the ear
    AROUND = [...half.slice(1).reverse().map((a) => -a), ...half];
  if (!bald) close.push(grid(AROUND.length - 1, 9, (_u, w, i) => {
    const th = AROUND[i]!, u = th / TAU + 0.5, deg = Math.abs(th) / DEG, hi = high(deg), lo = Math.min(hi - 0.0005, low(deg) + 0.0022 * Math.sin(th * 11) + 0.0014 * Math.sin(th * 29 + 1)),
      y = mix(lo, hi, mix(w, sm(w), 0.75)), p = point(th, y), n = normal(th, y), d = y - lo, off = (0.0007 + 0.003 * sm(d / 0.02)) * (horseshoe ? ramp(1, 0.85, w) * ramp(0, 0.03, hi - lo) + 0.12 : 1) + body(deg, y) * 0.62;
    return { p: [p[0] + n.x * off, p[1] + n.y * off, p[2] + n.z * off], uv: [u * 26, Math.min(d < 0.01 ? 30 * d : 0.3 + (0.7 * (d - 0.01)) / Math.max(0.01, hi - lo - 0.01), horseshoe ? 14 * (hi - y) : 1)], c: 0.72 + 0.1 * sm(d / 0.03) };
  }, { wrapU: true }));
  if (beard === "short" || beard === "full" || beard === "moustache") {
    // short strands over the stubble that face-paint.ts lays under them
    const full = beard === "full", long = beard !== "short", strand = (deg: number, y: number, dir: Vector3, len: number, width: number, lift: number, bend = false) => {
      const th = deg * DEG, n = normal(th, y), p = new Vector3(...point(th, y)), seed = r(), side = new Vector3().crossVectors(dir.addScaledVector(n, -dir.dot(n)).normalize(), n).normalize(), at = new Vector3();
      const hair = grid(1, bend ? 2 : 1, (u, w) => {
        at.copy(p).addScaledVector(dir, len * w).addScaledVector(n, 0.0004 + lift * (bend ? Math.sin(PI * (0.08 + 0.72 * w)) : w)).addScaledVector(side, (u - 0.5) * width * (bend ? 1 - 0.75 * w ** 1.6 : 1 - 0.8 * w));
        return { p: [at.x, at.y, at.z], uv: [seed * 9 + (u - 0.5) * width * 93, 0.1 + w * 0.9], c: (0.72 + 0.3 * seed) * (0.85 + 0.25 * w) * mix(1.7, 1, ramp(0.0008, 0.0022, width)) };
      }), facing = hair.getAttribute("normal");
      // lit like the skin it grows from: a strand's own flat side would mirror the sky
      for (let i = 0; i < facing.count; i++) facing.setXYZ(i, n.x, n.y, n.z);
      close.push(hair);
    };
    if (beard !== "moustache") for (let i = 0; i < 1300; i++) {
      const deg = (((i * 0.5698402911) % 1) * 2 - 1) * 78 + rand(3), a = Math.abs(deg), cheek = mix(0.036, 0.1, ramp(16, 76, a)), y = mix(0.004, cheek + 0.003, ((i * 0.7548776662) % 1) ** 1.12) + rand(0.003);
      if (a < 24 && y > 0.0335) continue;
      const lower = ramp(0.05, 0.008, y) * ramp(74, 26, a), thin = ramp(cheek - 0.02, cheek, y);
      // thinning out over the cheek, down along the jaw, forward at the chin
      if (r() < thin * 0.45) continue;
      strand(deg, y, v(Math.sin(deg * DEG) * 0.12 + rand(0.16), -1, mix(0.3, -0.12, ramp(28, 72, a)) + rand(0.12)), (full ? mix(0.007, 0.03, lower) : 0.0055) * (0.7 + 0.6 * r()) * (1 - 0.35 * thin), full ? mix(0.0009, 0.0034, lower) : 0.0007, full ? mix(0.0014, 0.0035, lower) : 0.001, full && lower > 0.25);
    }
    // the moustache starts beside the middle, falls outward and joins the beard at the corners
    for (const s of [-1, 1]) for (let i = 0; i < 90; i++) {
      const t = (i + r()) / 90, high = r();
      strand(s * mix(0.8, 19, t), mix(0.0545, 0.0625 - 0.0035 * t, high), v(s * mix(0.45, 1.1, t) + rand(0.15), -1, 0.1), (long ? 0.0085 : 0.006) * (0.75 + 0.5 * r()), 0.0015, 0.0012 + 0.001 * high);
    }
    // the corners of the mouth join it to the chin
    if (beard !== "moustache") for (const s of [-1, 1]) for (let i = 0; i < 26; i++) strand(s * (17 + r() * 6), 0.054 - i * 0.0008, v(s * 0.1, -1, 0.05), 0.0075, 0.0016, 0.0012);
  }
  const speck = () => grid(1, 1, () => ({ p: [0, 0.15, 0] }));
  return { scalp: close.length ? merged(close) : speck(), layers: sides.length ? merged(sides) : speck(), locks: crown.length ? merged(crown) : speck() };
}
const pressed = new WeakMap<BufferGeometry, BufferGeometry>();
/** the same hair with a hat on: from the brow up it lies flat on the skull */
export function underHat(hair: BufferGeometry) {
  let g = pressed.get(hair);
  if (!g) {
    pressed.set(hair, (g = hair.clone()));
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i) + 0.008, w = ramp(0.132, 0.156, y);
      if (!w) continue;
      const r = Math.hypot(x / 0.081, Math.max(0, y - 0.15) / 0.088, z / (z > 0 ? 0.109 : 0.089)), k = r > 1 ? mix(1, 1 / r, w) : 1;
      p.setXYZ(i, x * k, y > 0.15 ? 0.15 + (y - 0.15) * k : y, z * k - 0.008);
    }
  }
  return g;
}
/** where a face carries a beard, 0 to 1, by angle from the front in degrees and height */
export const beardAt = (deg: number, y: number) => {
  const cheek = mix(0.037, 0.1, ramp(14, 82, deg));
  if (deg < 23 && y > 0.0365 && y < 0.055) return 0;
  return clamp(Math.max(ramp(cheek + 0.009, cheek - 0.014, y) * ramp(96, 82, deg), deg < 62 ? bump(y - 0.0605, 0.006) * ramp(25, 17, deg) : 0));
};
