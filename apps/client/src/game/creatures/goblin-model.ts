import { BufferGeometry, SphereGeometry, Vector3 } from "three";
import { G, bump, clamp, merged, mirrorX, mix, ramp, type RGB, type V3 } from "../avatar-geo";
import { body } from "../avatar-body";
import { bodyShape, type BodyShape } from "../body-shape";
import { random } from "../face-looks";
import { outfitBody } from "../outfit-cuts";
import { melt } from "../sdf";
import { beastSkull, claws, dyed, eyeball, flap, forgedPlate, haft, held, hex, horn, rivet, shoulderPlates, strapOver, tame, tufts } from "./folk-gear";
import { BONE, folkModel, type Build, type FolkModel, type Parts } from "./folk-model";
import { blob, blotch, carve, carveOut, faceAt, finish, line, onBone, pointedEar, rod, skinTouch, type Paint } from "./sculpt";

export type Kind = "raider" | "shaman" | "chief";
interface Face { nose: number; chin: number; wide: number; old: number }

// ---- the face, in the space of the head bone (metres, before `Build.head`) ----
const EYE: V3 = [0.034, 0.1205, 0.0735];
function goblinHead({ nose, chin, wide, old }: Face) {
  const N = (z: number) => 0.09 + (z - 0.09) * nose, mouth = (X: number) => 0.045 + 6 * X * X;
  const bare = (sx: number, y: number, z: number) => {
    const X = Math.abs(sx) / wide, x = X;
    let d = blob(x, y, z, 0, 0.152, -0.016, 0.086, 0.068, 0.104);
    d = melt(d, blob(x, y, z, 0, 0.093, 0.024, 0.06, 0.07, 0.06), 0.045);
    d = melt(d, blob(x, y, z, 0.051, 0.0985, 0.054, 0.026, 0.0155, 0.026), 0.018); // cheekbone
    d = melt(d, rod(x, y, z, [0.009, 0.1395, 0.09], [0.064, 0.152, 0.058], 0.0165, 0.0115), 0.013); // brow
    d = carveOut(d, -blob(x, y, z, EYE[0], EYE[1], 0.106, 0.0215, 0.0165, 0.024), 0.012); // socket
    // lids: a shell over the eyeball with an almond cut in it
    const ey = y - EYE[1] - (x - EYE[0]) * 0.3, shell = Math.hypot(x - EYE[0], y - EYE[1], z - EYE[2]) - 0.0212;
    d = melt(d, carveOut(shell, -blob(x, ey, z, EYE[0], -0.0008, EYE[2] + 0.022, 0.0172, 0.0082, 0.024), 0.0018), 0.005);
    d = melt(d, rod(x, y, z, [0.018, 0.1005, 0.0905], [0.05, 0.105, 0.072], 0.0052, 0.004), 0.007); // bag under it
    d = melt(d, rod(x, y, z, [0, 0.137, 0.088], [0, 0.108, N(0.124)], 0.0125, 0.0172), 0.02); // nose, broken once, hooked
    d = melt(d, blob(x, y, z, 0, 0.12, N(0.119), 0.0095, 0.0105, 0.012), 0.008);
    d = melt(d, rod(x, y, z, [0, 0.107, N(0.126)], [0, 0.0765, N(0.135)], 0.0165, 0.0108), 0.016);
    d = melt(d, blob(x, y, z, 0.0172, 0.0865, N(0.112), 0.0108, 0.0102, 0.016), 0.009);
    d = carveOut(d, -blob(x, y, z, 0.0095, 0.0755, N(0.121), 0.0052, 0.0065, 0.009), 0.004);
    d = melt(d, blob(x, y, z, 0, 0.066, 0.064, 0.046, 0.024, 0.036), 0.02); // upper lip
    d = melt(d, rod(x, y, z, [0.06, 0.068, -0.006], [0.021, 0.022, 0.068 * chin], 0.021, 0.0185), 0.024); // jaw
    d = melt(d, blob(x, y, z, 0, 0.0115, 0.083 * chin, 0.0175, 0.0165, 0.0175), 0.014); // chin
    d = melt(d, rod(x, y, z, [0, 0.07, -0.035], [0, -0.05, -0.03], 0.041, 0.04), 0.03); // neck and its cords
    d = melt(d, rod(x, y, z, [0.05, 0.075, -0.022], [0.016, -0.04, 0.006], 0.0085, 0.0065), 0.012);
    if (d > 0.02) return d;
    if (z > 0) {
      const lips = ramp(0.058, 0.046, x), m = y - mouth(x), near = ramp(0.03, 0.05, z);
      d -= (0.0042 * bump(m - 0.0115, 0.0065) + 0.0052 * bump(m + 0.0115, 0.0065)) * lips * near;
      d += 0.0058 * bump(line(x, y, 0.021, 0.093, 0.061, 0.052), 0.0042) * near; // from nose to jaw
      d += 0.0034 * bump(line(x, y, 0.056, 0.082, 0.064, 0.045), 0.003) * old;
      d += 0.0032 * bump(x - 0.0075, 0.0026) * bump(y - 0.15, 0.013) * near; // frown
      d += 0.0021 * old * Math.sin((y - x * x * 4) * 560) * bump(y - 0.182, 0.02) * ramp(0.075, 0.045, x) * near; // forehead
      d += 0.0017 * old * Math.sin((y * 1.2 + x * 0.5) * 640) * bump(x - 0.066, 0.013) * bump(y - 0.118, 0.024); // crow's feet
      d += 0.0016 * Math.sin(x * 900) * bump(m - 0.021, 0.006) * lips * old; // pursed over the teeth
      d += 0.0012 * Math.sin(y * 760) * bump(x, 0.013) * bump(y - 0.128, 0.012); // snarl on the bridge
      d += 0.0055 * bump(x - 0.058, 0.014) * bump(y - 0.077, 0.013) * near; // hollow cheek
    }
    return d;
  };
  const slot = (sx: number, y: number) => { const x = Math.abs(sx) / wide; return Math.max(Math.abs(y - mouth(x)) - 0.0068 * Math.sqrt(Math.max(0, 1 - (x / 0.053) ** 2)), x - 0.053); };
  const field = (x: number, y: number, z: number) => { const d = bare(x, y, z); return z > 0.02 && d < 0.02 ? carveOut(d, -Math.max(slot(x, y), -(d + 0.017)), 0.0028) : d; };
  return { bare, field, slot, mouth, wide };
}
type Head = ReturnType<typeof goblinHead>;

const paintFace = ({ bare, slot }: Head, kind: Kind, seed: number): Paint => (sx, y, z, n) => {
  const x = Math.abs(sx), m = blotch(sx, y, z, 34, seed), fine = blotch(sx, y, z, 120, seed + 5), inside = z > 0.03 && slot(sx, y) < 0.0005 && bare(sx, y, z) < -0.0022;
  if (inside) return [0.42, 0.1, 0.09, 0.6, 0];
  let r = 0.86 + 0.42 * (m - 0.5) + 0.2 * (fine - 0.5), g = r, b = r * 0.92;
  const spot = ramp(0.6, 0.72, blotch(sx, y, z, 62, seed + 9)); // liver spots
  r *= 1 - 0.3 * spot; g *= 1 - 0.42 * spot; b *= 1 - 0.42 * spot;
  const lip = z > 0.04 ? bump(slot(sx, y) - 0.003, 0.006) : 0, nose = bump(x, 0.02) * bump(y - 0.09, 0.024) * ramp(0.1, 0.125, z), rim = bump(Math.hypot(x - EYE[0], y - EYE[1]) - 0.015, 0.009) * ramp(0.05, 0.07, z), cheek = bump(x - 0.05, 0.02) * bump(y - 0.093, 0.018) * ramp(0.03, 0.06, z);
  const red = clamp(0.75 * lip + 0.62 * nose + 0.55 * rim + 0.3 * cheek);
  r *= 1 + 0.18 * red; g *= 1 - 0.42 * red; b *= 1 - 0.3 * red;
  const dark = 0.34 * lip + 0.3 * rim + 0.25 * ramp(0.17, 0.22, y) * ramp(0.05, -0.05, z);
  r *= 1 - dark; g *= 1 - dark; b *= 1 - dark;
  if (y < 0.03 && n[1] < 0.2) { r *= 1.12; g *= 1.08; b *= 0.95; } // pale throat
  // ash and ochre: a shaman paints a skull on his face, a chief three claw marks
  if (kind === "shaman" && z > 0) { const k = ramp(0.35, 0.6, fine + 0.35) * clamp(bump(y - 0.165, 0.022) * ramp(0.06, 0.045, x) + bump(y - 0.062, 0.02) * (Math.sin(sx * 420) > 0 ? 1 : 0) + bump(x - 0.052, 0.012) * bump(y - 0.093, 0.016)); r = mix(r, 1.75, k); g = mix(g, 1.45, k); b = mix(b, 1.7, k); }
  if (kind === "chief" && z > 0.01) { const k = ramp(0.3, 0.5, fine + 0.3) * clamp([0.024, 0.04, 0.056].reduce((s, at) => s + bump(sx - at - (y - 0.12) * 0.25, 0.0036), 0)) * ramp(0.05, 0.075, y) * ramp(0.2, 0.165, y); r = mix(r, 1.35, k); g = mix(g, 0.3, k); b = mix(b, 0.22, k); }
  const grease = clamp(0.8 * nose + 0.6 * bump(x, 0.04) * bump(y - 0.165, 0.025) * ramp(0.03, 0.07, z) + 0.6 * lip);
  return [r, g, b, 0.12 + 0.7 * grease, 0.1 * nose];
};

function headParts(kind: Kind, face: Face, seed: number, size: number) {
  const h = goblinHead(face), r = random(seed), skin: BufferGeometry[] = [], gloss: BufferGeometry[] = [], paint = paintFace(h, kind, seed);
  skin.push(finish(carve(h.field, [-0.108, 0.108, -0.06, 0.24, -0.12, 0.165], 0.0047), h.field, paint, 5600));
  for (const s of [-1, 1]) {
    const ear = pointedEar({ at: [0.074, 0.113, -0.004], to: [0.128 + 0.03 * r(), 0.05 + 0.035 * r(), -0.062], width: 0.031, droop: 0.2 + 0.3 * r(), cup: 0.42, torn: [0.3 + 0.3 * r(), -(0.45 + 0.25 * r()), 0.74] }, s);
    skin.push(ear);
    gloss.push(eyeball([s * EYE[0], EYE[1], EYE[2]], 0.0194, kind === "shaman" ? [0.55, 0.62, 0.5] : [0.62, 0.34, 0.03], s * 0.1));
  }
  // warts, some with a hair
  for (let i = 0; i < 9; i++) {
    const x = (r() - 0.5) * 0.12, y = 0.04 + r() * 0.15, k = 0.0022 + 0.0026 * r();
    if (h.slot(x, y) < 0.009 || Math.hypot(Math.abs(x) - EYE[0], y - EYE[1]) < 0.024) continue;
    skin.push(skinTouch(G(new SphereGeometry(k, 7, 5), [x, y, faceAt(h.field, x, y) + k * 0.1], [0, 0, 0], [1, 1, 0.9], [0.86, 0.62, 0.5]), 0.3));
  }
  // uneven teeth in both jaws, two long ones below
  for (let i = 0; i < 15; i++) {
    const up = i < 7, x = (up ? i - 3 : i - 10.5) * (up ? 0.0125 : 0.0112) + (r() - 0.5) * 0.004, X = Math.abs(x) / h.wide;
    if (r() < 0.14 || X > 0.047) continue;
    const y = h.mouth(X), z = faceAt(h.bare, x, y) - 0.005, fang = !up && (i === 8 || i === 13), long = (fang ? 0.021 : 0.0088 + 0.006 * r()) * (up ? -1 : 1), root = y - Math.sign(long) * 0.0085, lean = (r() - 0.5) * 0.005;
    gloss.push(horn([[x, root, z], [x + lean * 0.5, root + long * 0.5, z + 0.002], [x + lean, root + long, z + (fang ? 0.004 : 0.001)]], fang ? 0.0042 : 0.0034 + 0.0014 * r(), [0.6, 0.47, 0.22], 0.75, 6));
  }
  for (const list of [skin, gloss]) for (const g of list) g.scale(size, size, size);
  return { skin, gloss, field: h.field };
}

/** a bare splayed foot of three toes and a spur, ankle at the origin, ground at -0.0635 */
let foot: BufferGeometry | null = null;
const TOES: V3[] = [[-0.036, -0.05, 0.128], [0.006, -0.05, 0.146], [0.046, -0.051, 0.118]];
function goblinFoot() {
  const f = (x: number, y: number, z: number) => {
    let d = rod(x, y, z, [0, 0.05, -0.004], [0, -0.012, -0.004], 0.026, 0.028);
    d = melt(d, blob(x, y, z, 0, -0.038, -0.034, 0.027, 0.026, 0.03), 0.02);
    d = melt(d, rod(x, y, z, [0, -0.018, 0.004], [0.003, -0.036, 0.072], 0.028, 0.025), 0.03);
    for (const [tx, ty, tz] of TOES) {
      d = melt(d, rod(x, y, z, [tx * 0.5, -0.04, 0.066], [tx, ty + 0.002, tz * 0.9], 0.0165, 0.0125), 0.011);
      d = melt(d, blob(x, y, z, tx * 0.86, ty + 0.007, tz * 0.78, 0.0135, 0.0125, 0.012), 0.008);
      if (y > -0.05) d -= 0.0028 * bump(line(x, z, tx * 0.2, 0.02, tx * 0.8, tz * 0.75), 0.004); // tendons
    }
    return Math.max(d, -0.0635 - y);
  };
  return (foot ??= finish(carve(f, [-0.075, 0.08, -0.075, 0.07, -0.08, 0.175], 0.0066), f, (x, y, z) => { const m = 0.62 + 0.5 * blotch(x, y, z, 60, 3), toe = ramp(0.09, 0.13, z); return [m * (1 - 0.1 * toe), m * (1 - 0.3 * toe), m * (0.86 - 0.25 * toe), 0.05, 0]; }, 900));
}

// ---- who is who ----
const SHAPE: Record<Kind, BodyShape> = {
  raider: { ...bodyShape("athletic"), key: "goblin-raider", neck: 0.95, chest: [0.93, 0.95, 1], ribs: [0.86, 0.9, 0.95], waist: [0.8, 0.96, 0.86], hips: [0.9, 0.9, 0.9], arm: 0.98, forearm: 1.12, thigh: 0.92, knee: 1.16, calf: 0.98, shoulder: 0.012 },
  shaman: { ...bodyShape("athletic"), key: "goblin-shaman", neck: 0.85, chest: [0.88, 0.85, 1.05], ribs: [0.8, 0.82, 0.95], waist: [0.78, 1.05, 0.84], hips: [0.88, 0.88, 0.86], arm: 0.82, forearm: 0.98, thigh: 0.8, knee: 1.12, calf: 0.84, shoulder: 0 },
  chief: { ...bodyShape("strong"), key: "goblin-chief", neck: 1.2, chest: [1.12, 1.12, 1.12], ribs: [1.1, 1.18, 1.06], waist: [1.12, 1.42, 1.02], hips: [1.05, 1.08, 1.05], arm: 1.24, forearm: 1.3, thigh: 1.12, knee: 1.16, calf: 1.08, shoulder: 0.035 },
};
const build = (kind: Kind, variant: number): Build => ({
  tuck: [0.03, 0.035], clad: kind === "chief" || (kind === "raider" && variant < 2),
  shape: SHAPE[kind], leg: 0.545, trunk: 0.72, arm: kind === "chief" ? 0.86 : 0.9, girth: 0.72, armGirth: 0.74, legGirth: 0.9, hunch: kind === "shaman" ? 0.72 : 0.56,
  hand: [1.05, 1.18, 1.02], foot: 0.84, head: 1.22, grip: [0.3, 0.92],
});
const RUST: RGB = [0.62, 0.5, 0.42], BONE_PALE: RGB = [0.78, 0.7, 0.5];

function dagger(big: boolean) {
  const L = big ? 0.62 : 0.34, w = big ? 0.05 : 0.03;
  return {
    iron: forgedPlate([[-w * 0.4, 0.055], [w * 0.55, 0.055], [w * 1.15, L * 0.3], [w * 0.72, L * 0.36], [w * 1.3, L * 0.6], [w * 0.85, L * 0.66], [w * 1.15, L * 0.86], [0, L + 0.05], [-w * 0.5, L * 0.84], [-w * 0.28, L * 0.62], [-w * 0.72, L * 0.5], [-w * 0.6, L * 0.24]], 0.0035, 0.007, 0.8),
    guard: forgedPlate([[-w * 1.3, 0.04], [w * 1.4, 0.046], [w * 1.2, 0.062], [-w * 1.1, 0.058]], 0.008, 0.003, 0.9),
    grip: haft(-0.075, 0.06, big ? 0.016 : 0.0135, 0.002, [0.16, 0.09, 0.05]),
  };
}

export function goblinModel(kind: Kind, variant: number): FolkModel {
  const b = build(kind, variant), faces: Record<Kind, Face[]> = { raider: [{ nose: 1, chin: 1, wide: 1, old: 0.55 }, { nose: 1.32, chin: 1.12, wide: 0.93, old: 0.75 }, { nose: 0.8, chin: 0.92, wide: 1.1, old: 0.4 }], shaman: [{ nose: 1.45, chin: 1.2, wide: 0.92, old: 1.5 }, { nose: 1.25, chin: 1.1, wide: 0.97, old: 1.35 }], chief: [{ nose: 1.1, chin: 1.1, wide: 1.14, old: 0.95 }] },
    seed = { raider: 11, shaman: 53, chief: 97 }[kind] + variant * 7;
  const belly = (x: number, y: number, z: number, nz: number, arm: number): RGB => {
    const m = 0.8 + 0.5 * (blotch(x, y, z, 11, seed) - 0.5) + 0.35 * (blotch(x, y, z, 32, seed + 2) - 0.5), pale = (1 - arm) * clamp(nz) * ramp(0.09, 0.02, Math.abs(x)) * ramp(0.95, 1.02, y) * ramp(1.42, 1.3, y), old = ramp(0.63, 0.75, blotch(x, y, z, 24, seed + 4)), far = arm * ramp(1.2, 0.95, y) * 0.2 + ramp(0.5, 0.15, y) * 0.2;
    return [m * (1 + 0.42 * pale) * (1 - 0.3 * old) * (1 - far), m * (1 + 0.34 * pale) * (1 - 0.42 * old) * (1 - far * 1.15), m * (1 + 0.2 * pale) * (1 - 0.4 * old) * (1 - far)];
  };
  return folkModel(b, belly, (fit): Parts => {
    const { worn, over, rigid, nails } = fit, torso = fit.body.torso!, head = headParts(kind, faces[kind][variant]!, seed, b.head), on = (list: BufferGeometry[], bone: number) => list.map((g) => rigid(g, bone)), S = b.head;
    const scalp = onBone(head.skin[0]!.clone(), BONE.head), skin = on(head.skin, BONE.head), gloss = [...on(head.gloss, BONE.head), ...claws(nails, rigid, 0.032, 0.0062, [0.2, 0.15, 0.09])], cloth: BufferGeometry[] = [], leather: BufferGeometry[] = [], iron: BufferGeometry[] = [], fur: BufferGeometry[] = [], glow: BufferGeometry[] = [];
    for (const s of [-1, 1] as const) {
      const g = goblinFoot().clone(), bone = s < 0 ? BONE.footL : BONE.footR;
      skin.push(rigid((s < 0 ? mirrorX(g) : g).scale(b.foot, b.foot, b.foot), bone));
      for (const [x, y, z] of TOES) gloss.push(rigid(horn([[x, y + 0.004, z * 0.94], [x * 1.06, y + 0.004, z + 0.012], [x * 1.12, y - 0.012, z + 0.028]], 0.0082, [0.2, 0.15, 0.09], 0.8, 6).scale(s * b.foot, b.foot, b.foot), bone));
    }
    const rags = outfitBody("prisoner"), sack: RGB = [hex("#a08258"), hex("#7d7758"), hex("#9a6c48")][variant]!, hide: RGB = kind === "chief" ? hex("#6b6240") : [hex("#8a6038"), hex("#66492f"), hex("#957044")][variant]!;
    cloth.push(worn(dyed(rags.trousers!, kind === "shaman" ? hex("#7a6b56") : hex("#75604a"))));
    leather.push(worn(dyed(rags.strap!, hex("#8a7146"))));
    const front = { width: 0.19, end: 0.6, z: 0.146, seed, color: hide }, flaps = (o: Partial<Parameters<typeof flap>[0]> = {}) => [flap({ ...front, ...o }), flap({ ...front, width: 0.24, end: 0.55, z: -0.15, seed: seed + 3, ...o, ...(o.z ? { z: -o.z } : {}) })].map(worn);
    if (kind === "raider") {
      if (variant === 0) cloth.push(worn(dyed(tame(rags.jerkin!), sack)));
      else {
        leather.push(...flaps());
        if (variant === 1) leather.push(worn(dyed(body().jerkin!, hide)));
        else fur.push(over(tufts(torso, (x, y, z) => ramp(1.37, 1.41, y) * ramp(0.075, 0.1, Math.hypot(x, z + 0.02)), { count: 460, length: 0.08, width: 0.0062, color: [hex("#4b3a28"), hex("#6d583c"), hex("#2f251b")], comb: [0, -1, 0], lift: 0.5, seed })));
      }
      leather.push(over(strapOver(torso, [[0.13, 1.45, 0.02], [0.07, 1.35, 0.12], [-0.02, 1.22, 0.12], [-0.12, 1.09, 0.08], [-0.15, 1.05, -0.02], [-0.06, 1.18, -0.11], [0.08, 1.38, -0.12]], 0.034, 0.005, hex("#5c3e27"), variant < 2 ? 0.014 : 0.004, true)));
      const d = dagger(false), at: V3 = [-0.02, -0.075, 0.006];
      iron.push(rigid(held(d.iron, 2.07, at), BONE.handR), rigid(held(d.guard, 2.07, at), BONE.handR));
      leather.push(rigid(held(d.grip, 2.07, at), BONE.handR));
      // rusty ring in one ear, a bone through the other
      gloss.push(rigid(horn([[-0.13, 0.12, -0.05], [-0.13, 0.15, -0.03], [-0.128, 0.175, 0]], 0.006, BONE_PALE).scale(S, S, S), BONE.head));
    }
    if (kind === "shaman") {
      leather.push(...flaps({ end: 0.26, width: 0.23, trim: hex("#8f8a6a"), flare: 1.35 }));
      cloth.push(...flaps({ end: 0.42, width: 0.32, z: 0.139, color: hex(variant ? "#3d2f45" : "#2f3b33"), seed: seed + 9 }));
      fur.push(over(tufts(torso, (x, y, z) => ramp(1.29, 1.35, y) * ramp(0.05, 0.08, Math.hypot(x, z + 0.02)), { count: 640, length: 0.13, width: 0.0075, color: [hex("#1b1a1c"), hex("#2c2a2e"), hex("#50483d"), hex("#151417")], lift: 0.32, seed })));
      // a beast's skull for a crown, feathers behind it
      gloss.push(rigid(beastSkull(0.15, true).rotateX(-0.12).translate(0, 0.255 * S, 0.01), BONE.head));
      fur.push(rigid(tuftFan(seed).translate(0, 0, -0.03), BONE.hair));
      const at: V3 = [-0.02, -0.075, 0.006], stick: RGB = [0.2, 0.13, 0.075];
      leather.push(rigid(held(haft(-0.52, 0.72, 0.0155, 0.02, stick), 1.32, at), BONE.handR));
      gloss.push(rigid(held(beastSkull(0.115, false).rotateY(Math.PI / 2).translate(0.01, 0.79, 0), 1.32, at), BONE.handR));
      for (const s of [-1, 1]) leather.push(rigid(held(horn([[s * 0.012, 0.68, 0], [s * 0.075, 0.78, 0.01], [s * 0.05, 0.93, 0]], 0.014, stick), 1.32, at), BONE.handR));
      const stone = new SphereGeometry(0.03, 5, 3).toNonIndexed();
      stone.computeVertexNormals();
      stone.setIndex(Array.from({ length: stone.getAttribute("position").count }, (_, i) => i));
      glow.push(rigid(held(G(stone, [0, 0.9, 0], [0.4, 0.3, 0.2], [1, 1.5, 1]), 1.32, at), BONE.handR));
    }
    if (kind === "chief") {
      leather.push(worn(dyed(body().jerkin!, hide)), ...flaps({ end: 0.5, width: 0.25, trim: hex("#a08040") }));
      fur.push(over(tufts(torso, (x, y, z) => ramp(1.33, 1.38, y) * ramp(0.05, 0.08, Math.hypot(x, z + 0.02)), { count: 760, length: 0.11, width: 0.0075, color: [hex("#51442f"), hex("#7a6b4a"), hex("#332a1e")], lift: 0.42, seed })));
      iron.push(...shoulderPlates(1, 3, [0.3, 0.24, 0.2], true).map(worn));
      const d = dagger(true), at: V3 = [-0.02, -0.075, 0.006];
      iron.push(rigid(held(d.iron, 2.0, at), BONE.handR), rigid(held(d.guard, 2.0, at), BONE.handR));
      leather.push(rigid(held(d.grip, 2.0, at), BONE.handR));
      // a crown of scrap iron and stolen teeth
      for (let i = 0; i < 13; i++) {
        const a = (i / 13) * Math.PI * 2, x = Math.sin(a) * 0.081, z = Math.cos(a) * 0.098 - 0.014, y = 0.178 + 0.012 * Math.cos(a), tall = i % 2 ? 0.035 : 0.06;
        iron.push(rigid(forgedPlate([[-0.021, -0.012], [0.021, -0.012], [0.019, 0.014], [0.004, tall], [-0.004, tall], [-0.019, 0.014]], 0.0035, 0.004, 0.7).rotateX(-0.12).rotateY(a).translate(x, y, z).scale(S, S, S), BONE.head));
      }
    }
    // teeth and knuckle bones on a cord round the neck
    const spots: V3[] = [[-0.1, 1.45, 0.03], [-0.075, 1.4, 0.085], [-0.04, 1.36, 0.11], [0, 1.34, 0.115], [0.04, 1.36, 0.11], [0.075, 1.4, 0.085], [0.1, 1.45, 0.03]], lift = kind === "raider" && variant === 2 ? 0.02 : 0.016;
    leather.push(over(strapOver(torso, [...spots, [0, 1.475, -0.085]], 0.007, 0.0035, [0.12, 0.08, 0.05], lift, true)));
    for (let i = 0; i < 6; i++) { const [x, y] = [mix(spots[i]![0], spots[i + 1]![0], 0.5), mix(spots[i]![1], spots[i + 1]![1], 0.5)], z = mix(spots[i]![2], spots[i + 1]![2], 0.5) + lift + 0.012, long = 0.03 + 0.016 * ((i * 7) % 3); gloss.push(worn(onChest(horn([[x, y + 0.004, z], [x, y - long * 0.6, z + 0.006], [x * 0.96, y - long, z + 0.002]], 0.0065, BONE_PALE, 1, 6)))); }
    iron.push(worn(onChest(rivet([0, 1.04, 0.165], 0.02, RUST))));
    // thin greasy hair behind, and hair in the ears
    fur.push(rigid(tufts(scalp, (x, y, z) => ramp(0.13, 0.17, y / S) * ramp(-0.01, -0.05, z / S) * (0.2 + bump(x, 0.03)), { count: kind === "chief" ? 90 : 46, length: 0.1, width: 0.005, color: [hex("#15110e"), hex("#2c241b"), hex(kind === "shaman" ? "#8b8678" : "#1e1813")], comb: [0, -0.5, -0.8], lift: 0.5, seed }), BONE.head));
    return { skin, gloss, cloth, leather, iron, fur, glow };
  });
}
const onChest = (g: BufferGeometry) => onBone(g, BONE.chest);
/** a fan of long dark feathers */
function tuftFan(seed: number) {
  const r = random(seed), list: BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 8 - 0.5) * 2.1, long = 0.2 + 0.09 * r(), dir = new Vector3(Math.sin(a), Math.cos(a) * 0.75, -0.6).normalize(), tone = 0.05 + 0.1 * r();
    list.push(horn([[0, 0, 0], dir.clone().multiplyScalar(long * 0.5).toArray(), dir.clone().multiplyScalar(long).add(new Vector3(0, -0.03, -0.03)).toArray()], 0.02, [tone, tone * 0.9, tone * 0.85], 0.12, 6));
  }
  return merged(list);
}
