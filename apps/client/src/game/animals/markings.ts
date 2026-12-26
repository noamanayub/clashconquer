// Where each animal is pale, dark, bare or shaggy. The shader breaks these borders up strand by strand.
import { ramp, type V3 } from "../avatar-geo";
import type { Kind } from "./shapes";

/** a point of the skin as a painter sees it: x runs outward, y up, z forward, with the withers at 1 */
export interface Place {
  x: number; y: number; z: number; n: V3; /** 0 along the back, 1 under the belly */ down: number; /** 0 off the tail, up to 1 at its tip */ tail: number;
  /** the same point in lengths of the skull, 1 is the nose */ skull: V3; /** how much it belongs to the head, a fore leg, a hind leg */ head: number; fore: number; hind: number;
  /** 1 shoulder or hip, 2 elbow or knee, 3 wrist or hock, 4 ball of the foot */ limb: number; /** distance from the eye in its radii, from the nose leather */ eye: number; nose: number; /** and from the line of the lips */ lip: number;
  ear?: { inside: number; rim: number; out: number };
}
export interface Look { pale: number; back: number; dark: number; bare: number; /** hair, 1 the longest it has */ long: number; horn: number; /** how long the single strands are that grow here, 0 for none */ strand: number }

export function paint(kind: Kind, p: Place, out: Look) {
  const { x, y, z, n, down, tail, skull: [, sy, sz], head, limb, ear } = p, leg = Math.max(p.fore, p.hind), body = 1 - Math.max(head, leg), shank = leg * ramp(1.9, 2.5, limb), foot = leg * ramp(3.3, 3.8, limb),
    belly = ramp(0.62, 0.85, down) * (1 - leg * ramp(1.6, 2.4, limb)) * (1 - p.hind * 0.8) * (1 - p.fore * 0.9) * ramp(0.2, -0.3, n[1]), chin = head * ramp(-0.05, -0.13, sy) * ramp(0.35, 0.6, sz), muzzle = head * ramp(0.52, 0.68, sz), inner = leg * ramp(-0.1, -0.6, n[0]);
  out.back = ramp(0.42, 0.12, down) * (1 - head * 0.5); out.pale = 0; out.dark = 0; out.horn = 0; out.strand = 0;
  out.bare = head * Math.max(ramp(0.016, 0.002, p.nose), ramp(0.02, 0.004, p.lip) * 0.45);
  // short on the face and the legs, longest under the throat and the belly
  out.long = Math.max(0.12, (0.3 + 0.3 * ramp(0.5, 0.8, down)) * (1 - 0.75 * head) * (1 - 0.65 * shank));
  if (ear) { out.back = 0; out.bare = 0; out.long = ear.inside ? 0.12 : 0.1; out.pale = ear.inside ? 0.8 : 0; out.horn = ear.inside && kind !== "bear" && kind !== "polarBear" ? 0.3 * ramp(0.98, 0.7, ear.rim) : 0; }
  // cheeks, throat and chest, belly, the back of the thighs: where a coat is longest
  const cheek = head * ramp(0.5, 0.3, sz) * ramp(0.06, -0.08, sy), chest = body * ramp(0.2, 0.7, n[2]) * ramp(0.2, 0.34, z), under = body * ramp(0.8, 0.92, down), breech = p.hind * ramp(-0.35, -0.8, n[2]) * ramp(2.0, 1.5, limb) * 0.8;
  switch (kind) {
    case "cat":
      out.pale = Math.max(out.pale, Math.max(chin, muzzle * ramp(-0.02, -0.07, sy)) * ramp(0.6, 0.72, sz) * ramp(0.19, 0.11, x / 0.43), belly * 0.75, foot * 0.7, body * ramp(0.45, 0.85, n[2]) * ramp(0.92, 0.7, y) * 0.8, head * ramp(1.7, 1.25, p.eye) * 0.45);
      out.long = ear ? 0.1 : tail ? 0.35 : out.long * 0.8;
      if (!ear) out.strand = Math.max(cheek * 0.6, chest * 0.8, under * 0.7, breech * 0.5, tail ? 0.5 : 0);
      break;
    case "dog":
      out.pale = Math.max(out.pale * 0.4, chin * 0.6, belly * 0.6, body * ramp(0.4, 0.95, n[2]) * ramp(0.9, 0.65, y) * 0.5, leg * ramp(1.8, 3.6, limb) * 0.55, inner * 0.6, p.hind * ramp(0, -0.8, n[2]) * 0.6);
      if (ear) out.dark = 0.6;
      if (tail) out.long = 0.45 + 0.4 * ramp(0.45, 0.9, down);
      if (!ear) out.strand = Math.max(cheek * 0.35, chest * 0.7, under * 0.6, breech, tail ? 0.3 + 0.9 * ramp(0.35, 0.65, down) * ramp(1, 0.6, tail) : 0);
      break;
    case "wolf":
      out.pale = Math.max(out.pale * 0.7, chin * 0.95, muzzle * ramp(0.02, -0.05, sy) * 0.85, head * ramp(0.04, -0.12, sy) * ramp(0.15, 0.4, sz) * 0.75, belly * 0.7, leg * ramp(1.2, 3.2, limb) * 0.72, inner * 0.75, body * ramp(0.4, 0.9, n[2]) * ramp(0.95, 0.65, y) * 0.6, head * ramp(0.12, 0.2, x / 0.4) * ramp(0.02, -0.06, sy) * 0.9);
      out.back = Math.max(ramp(0.66, 0.1, down) * body * 0.95, head * ramp(0.02, 0.22, sy) * 0.65, head * ramp(1.9, 1.3, p.eye) * 0.5); out.dark = Math.max(ramp(0.72, 0.9, tail), ramp(0.24, 0.0, down) * body * 0.6, ear && !ear.inside ? 0.35 : 0);
      out.long = ear ? 0.1 : Math.max(out.long, body * ramp(0.0, 0.2, z) * (0.65 + 0.35 * ramp(0.35, 0.7, down)), head * ramp(0.42, 0.15, sz) * 0.75, tail ? 0.85 : 0);
      if (!ear) out.strand = Math.max(cheek * 0.8, body * ramp(0.05, 0.25, z) * (0.55 + 0.45 * ramp(0.4, 0.75, down)), under * 0.6, breech * 0.7, tail ? 0.9 : 0);
      break;
    case "fox":
      out.pale = Math.max(out.pale, chin, muzzle * ramp(0.0, -0.05, sy), head * ramp(0.0, -0.09, sy) * ramp(0.12, 0.35, sz), belly * 0.7, body * ramp(0.3, 0.8, n[2]) * ramp(0.96, 0.8, y), ramp(0.76, 0.86, tail)) * (1 - shank);
      out.back = Math.max(out.back, body * ramp(-0.1, -0.5, z) * 0.8, tail ? 0.9 : 0); out.dark = Math.max(leg * ramp(2.0, 3.0, limb), tail ? ramp(0.45, 0.1, down) * 0.55 * ramp(0.76, 0.7, tail) : 0, ear && !ear.inside ? ramp(0.15, 0.4, ear.out) : 0);
      out.long = ear ? 0.1 : tail ? 1 : Math.max(out.long, body * ramp(0.1, 0.3, z) * 0.6, head * ramp(0.35, 0.12, sz) * ramp(0.1, -0.05, sy) * 0.65);
      if (!ear) out.strand = Math.max(cheek * 0.6, chest * 0.8, under * 0.5, breech * 0.6, tail ? 1 : 0);
      break;
    case "stag": case "doe":
      out.pale = Math.max(out.pale * 0.85, chin * 0.8, belly * 0.7 * (kind === "stag" ? ramp(0.42, 0.2, z) : 1), inner * 0.7 * ramp(2.6, 1.6, limb), ramp(0.13, 0.05, x) * ramp(-0.42, -0.5, z) * ramp(0.6, 0.78, y) * (tail && down < 0.45 ? 0 : 1), body * ramp(0.35, 0.9, n[2]) * ramp(0.85, 1.0, y) * 0.35, head * ramp(2.1, 1.4, p.eye) * 0.2);
      out.dark = Math.max(head * ramp(0.76, 0.9, sz) * ramp(-0.1, -0.02, sy) * 0.8, tail && down < 0.4 ? ramp(0.2, 0.5, tail) * 0.8 : 0, ramp(0.1, 0.02, down) * body * 0.55, shank * 0.4, head * ramp(0.06, 0.18, sy) * 0.4, head * ramp(0.45, 0.62, sz) * ramp(-0.09, 0.0, sy) * 0.45, ear && !ear.inside ? ear.rim ** 6 * 0.7 : 0);
      out.bare = Math.max(out.bare, leg * ramp(0.07, 0.055, y));
      if (kind === "stag") out.long = Math.max(out.long, body * ramp(0.2, 0.4, z) * (0.6 + 0.4 * ramp(0.4, 0.8, down)));
      if (tail) out.long = 0.8;
      if (!ear) out.strand = Math.max(tail ? 0.6 : 0, kind === "stag" ? body * ramp(0.24, 0.42, z) * ramp(0.25, 0.7, down) : 0);
      break;
    case "bear":
      out.pale = Math.max(out.pale * 0.2, muzzle * 0.6, chin * 0.5); out.dark = Math.max(leg * ramp(1.2, 3, limb) * 0.6, belly * 0.4, ear ? 0.3 : 0); out.long = ear ? 0.35 : Math.max(out.long, body * 0.75, leg * (1 - foot) * 0.55, head * ramp(0.5, 0.2, sz) * 0.5);
      if (!ear) out.strand = Math.max(cheek, chest * 0.8, under, breech * 0.8, body * 0.55, p.fore * ramp(-0.2, -0.7, n[2]) * ramp(2.9, 2.2, limb) * 0.8);
      break;
    case "polarBear":
      out.back = 0; out.dark = 0; out.pale = belly * 0.6; out.long = ear ? 0.3 : Math.max(out.long, body * 0.6, leg * 0.7, head * ramp(0.5, 0.2, sz) * 0.35);
      if (!ear) out.strand = Math.max(under, breech * 0.9, chest * 0.5, p.fore * ramp(-0.2, -0.7, n[2]) * ramp(3, 2.4, limb));
      break;
    case "lioness": case "lion": {
      out.pale = Math.max(out.pale * 0.7, chin, muzzle * ramp(-0.03, -0.08, sy) * 0.8, belly * 0.6, inner * 0.6, head * ramp(2.2, 1.4, p.eye) * ramp(0.02, -0.02, sy - 0.07) * 0.7);
      out.dark = Math.max(ramp(0.72, 0.8, tail), ear && !ear.inside ? ramp(0.75, 0.3, ear.out) * 0.8 : 0);
      // the split below the nose, and dark lips
      out.bare = Math.max(out.bare, head * ramp(0.022, 0.006, p.lip) * 0.8, head * ramp(0.013, 0.004, x) * ramp(0.95, 0.99, sz) * ramp(-0.15, -0.12, sy) * ramp(0.03, -0.01, sy) * 0.6);
      if (tail > 0.72) { out.long = kind === "lion" ? 0.5 : 0.9; out.strand = kind === "lion" ? 0.35 : 1; }
      if (kind === "lion" && !ear) {
        // hair of the mane: gold about the face, nearly black on the chest
        const mane = Math.max((1 - leg * ramp(1.2, 1.65, limb)) * ramp(0.02, 0.22, z + (y - 0.7) * 0.3) * ramp(0.34, 0.54, y), head) * (1 - head * ramp(0.36, 0.5, sz + ramp(-0.02, -0.16, sy) * -0.14));
        out.long = Math.max(out.long, mane); out.dark = Math.max(out.dark, mane * ramp(0.42, 0.05, sz - ramp(-0.1, -0.4, sy) * 0.12) * (0.66 + 0.45 * ramp(1.05, 0.7, y)));
        out.pale *= 1 - mane; out.strand = Math.max(out.strand, ramp(0.35, 0.8, mane) * (1 - 0.45 * head * ramp(0.15, 0.4, sz)));
      }
      break;
    }
    case "goat":
      out.pale = out.pale * 0.7; out.dark = Math.max(shank * ramp(-0.2, 0.6, n[2]) * 0.8, ramp(0.13, 0.03, down) * body * 0.7, head * ramp(-0.2, -0.26, sy) * 0.6);
      out.bare = Math.max(out.bare, leg * ramp(0.058, 0.046, y)); out.long = ear ? 0.12 : Math.max(out.long, body * (0.55 + 0.45 * ramp(0.4, 0.7, down)), leg * ramp(2.4, 1.5, limb) * 0.8, head * ramp(-0.17, -0.24, sy));
      if (!ear) out.strand = Math.max(body * ramp(0.3, 0.6, down), breech * 0.8, leg * ramp(2.3, 1.6, limb) * 0.8, head * ramp(-0.17, -0.24, sy) * 0.9);
      break;
    case "camel": case "bactrian":
      out.pale = Math.max(out.pale * 0.6, belly * 0.6, shank * 0.55, muzzle * 0.45); out.dark = Math.max(ramp(1.0, 1.13, y) * ramp(0.3, 0.1, z) * 0.75, ramp(0.6, 0.8, tail) * 0.9, body * ramp(0.7, 0.95, down) * ramp(0.4, 0.6, z) * 0.75);
      out.bare = Math.max(out.bare * 0.35, head * ramp(0.026, 0.008, p.lip) * 0.62, head * ramp(0.055, 0.03, Math.hypot(x / 0.3 - 0.075, sy - 0.01, (sz - 0.93) * 0.5)) * 0.8, leg * ramp(0.03, 0.012, y)); out.long = ear ? 0.2 : Math.max(out.long * 0.6, ramp(0.95, 1.1, y) * ramp(0.3, 0.1, z), body * ramp(0.6, 0.9, down) * ramp(0.4, 0.55, z), tail > 0.6 ? 1 : 0);
      if (!ear) out.strand = Math.max(body * ramp(1.02, 1.12, y) * ramp(0.3, 0.1, z) * 0.6, body * ramp(0.65, 0.9, down) * ramp(0.4, 0.55, z), tail > 0.6 ? 1 : 0);
      break;
    case "rabbit":
      out.pale = Math.max(out.pale * 0.55, chin * 0.9, belly * 0.8, head * ramp(1.7, 1.3, p.eye) * 0.35, tail ? ramp(0.35, 0.55, down) : 0, foot * 0.6); out.dark = ear && !ear.inside ? ramp(0.82, 0.95, ear.out) : tail ? ramp(0.3, 0.15, down) * 0.6 : 0; out.long = ear ? 0.08 : tail ? 1 : Math.max(out.long, body * 0.55);
      if (!ear) out.strand = Math.max(cheek * 0.5, chest * 0.7, tail ? 0.7 : 0);
      break;
    case "penguin": {
      const front = ramp(0.05, 0.4, n[2]) * ramp(0.835, 0.8, y) * (1 - p.fore);
      out.bare = 0; out.back = 0; out.long = 0.15; out.dark = Math.max(head * ramp(0.8, 0.84, y), ramp(0.8, 0.84, y)) * 0.95; out.pale = Math.max(front, p.fore * ramp(0.2, -0.4, n[0]), belly * 0.3 * ramp(0.1, 0.2, z));
      out.bare = Math.max(p.hind * ramp(0.1, 0.075, y), ramp(0.05, 0.02, y) * ramp(-0.12, -0.08, z));
      break;
    }
  }
}
