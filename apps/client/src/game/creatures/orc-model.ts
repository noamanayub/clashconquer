import type { BufferGeometry } from "three";
import { E, bump, clamp, grid, loft, mix, ramp, type RGB, type V3 } from "../avatar-geo";
import { BRACER, HIP_X, LIMBS, TORSO, bracer, legSkin } from "../avatar-body";
import { shoes } from "../avatar-parts";
import { bodyShape, type BodyShape } from "../body-shape";
import { random } from "../face-looks";
import { outfitBody } from "../outfit-cuts";
import { melt } from "../sdf";
import { beastSkull, dyed, eyeball, flap, forgedPlate, haft, held, hex, horn, plait, rivet, shoulderPlates, strapOver, tufts } from "./folk-gear";
import { BONE, folkModel, type Build, type FolkModel, type Parts } from "./folk-model";
import { blob, blotch, carve, carveOut, faceAt, finish, line, onBone, pointedEar, rod, skinTouch, type Paint } from "./sculpt";

type Scar = readonly [x0: number, y0: number, x1: number, y1: number];
interface Look { wide: number; jaw: number; nose: number; old: number; scars: Scar[]; tusk: [left: number, right: number]; paint: "band" | "jaw" | "stripes" | "none"; hair: "topknot" | "crest" | "braids" }
const LOOKS: Look[] = [
  { wide: 1, jaw: 1, nose: 1, old: 0.7, scars: [[-0.052, 0.176, -0.03, 0.075]], tusk: [1, 1.08], paint: "band", hair: "topknot" },
  { wide: 1.07, jaw: 1.12, nose: 1.14, old: 1.1, scars: [[0.012, 0.19, 0.05, 0.165], [0.03, 0.09, 0.07, 0.07]], tusk: [1.25, 0.55], paint: "jaw", hair: "braids" },
  { wide: 0.95, jaw: 0.94, nose: 0.9, old: 0.45, scars: [[-0.02, 0.1, 0.045, 0.084]], tusk: [0.9, 0.95], paint: "stripes", hair: "crest" },
  // the warlord
  { wide: 1.06, jaw: 1.16, nose: 1.08, old: 1.4, scars: [[0.05, 0.19, 0.036, 0.07], [-0.07, 0.12, -0.035, 0.08], [-0.03, 0.19, 0.01, 0.17]], tusk: [1.3, 1.22], paint: "none", hair: "topknot" },
];

// ---- the face, in the space of the head bone (metres, before `Build.head`) ----
const EYE: V3 = [0.0335, 0.1215, 0.075];
function orcHead({ wide, jaw, nose, old, scars }: Look) {
  const mouth = (X: number) => 0.0565 - 2.6 * X * X;
  const bare = (sx: number, y: number, z: number) => {
    const x = Math.abs(sx) / wide;
    let d = blob(x, y, z, 0, 0.156, -0.02, 0.077, 0.066, 0.1);
    d = melt(d, blob(x, y, z, 0, 0.093, 0.022, 0.066, 0.075, 0.064), 0.04);
    d = melt(d, rod(x, y, z, [0.006, 0.1465, 0.092], [0.066, 0.148, 0.056], 0.0195, 0.0145), 0.015); // brow
    d = melt(d, blob(x, y, z, 0.057, 0.104, 0.05, 0.0255, 0.0155, 0.028), 0.016); // cheekbone
    d = carveOut(d, -blob(x, y, z, EYE[0], EYE[1] - 0.001, 0.106, 0.0195, 0.0135, 0.024), 0.011);
    const ey = y - EYE[1] - (x - EYE[0]) * 0.2, shell = Math.hypot(x - EYE[0], y - EYE[1], z - EYE[2]) - 0.0186;
    d = melt(d, carveOut(shell, -blob(x, ey, z, EYE[0], -0.0012, EYE[2] + 0.02, 0.0145, 0.0062, 0.022), 0.0016), 0.005);
    d = melt(d, rod(x, y, z, [0.019, 0.104, 0.089], [0.048, 0.106, 0.073], 0.005, 0.004), 0.007);
    d = melt(d, rod(x, y, z, [0, 0.137, 0.092], [0, 0.109, 0.108], 0.0135 * nose, 0.0175 * nose), 0.014); // broad flat nose
    d = melt(d, blob(x, y, z, 0, 0.0985, 0.112, 0.0185 * nose, 0.0135, 0.0155), 0.01);
    d = melt(d, blob(x, y, z, 0.0205 * nose, 0.0955, 0.1015, 0.0118 * nose, 0.0115, 0.0155), 0.007);
    d = carveOut(d, -blob(x, y, z, 0.0112 * nose, 0.0895, 0.1155, 0.0062 * nose, 0.0055, 0.009), 0.004);
    d = melt(d, blob(x, y, z, 0, 0.073, 0.07, 0.044, 0.02, 0.031), 0.018); // upper lip
    d = melt(d, rod(x, y, z, [0.069, 0.079, -0.004], [0.041, 0.024, 0.06 * jaw], 0.029, 0.0265 * jaw), 0.026); // jaw
    d = melt(d, blob(x, y, z, 0.07, 0.074, 0.018, 0.021, 0.034, 0.03), 0.018); // chewing muscle
    d = melt(d, blob(x, y, z, 0, 0.0215, 0.078 * jaw, 0.04 * jaw, 0.026, 0.0255), 0.02); // chin, set before the upper teeth
    d = melt(d, rod(x, y, z, [0, 0.085, -0.05], [0, -0.06, -0.04], 0.06, 0.07), 0.045); // bull neck
    d = melt(d, rod(x, y, z, [0.056, 0.075, -0.03], [0.022, -0.05, 0.022], 0.014, 0.012), 0.014);
    if (d > 0.02) return d;
    if (z > -0.01) {
      const m = y - mouth(x), near = ramp(0.03, 0.05, z), lips = ramp(0.056, 0.044, x) * near;
      d -= (0.003 * bump(m - 0.0095, 0.0055) + 0.0082 * bump(m + 0.0115, 0.0075)) * lips;
      d += 0.005 * bump(line(x, y, 0.027, 0.098, 0.06, 0.052), 0.004) * near;
      d += 0.0036 * bump(x - 0.0085, 0.0028) * bump(y - 0.15, 0.014) * near;
      d += 0.0017 * Math.sin(y * 640 - x * 90) * bump(x, 0.016) * bump(y - 0.128, 0.013); // snarl
      d += 0.002 * old * Math.sin((y + x * x * 3) * 520) * bump(y - 0.18, 0.02) * ramp(0.07, 0.045, x) * near;
      d += 0.0016 * old * Math.sin((y * 1.2 + x * 0.5) * 600) * bump(x - 0.066, 0.013) * bump(y - 0.117, 0.022);
      d += 0.0018 * Math.sin(x * 420) * bump(y - 0.03, 0.012) * bump(x, 0.03) * old; // puckered chin
      d += 0.004 * bump(x, 0.004) * bump(y - 0.018, 0.012) * near; // and the cleft in it
      for (const [a, b, c, e] of scars) { const s = line(sx, y, a, b, c, e); d += (0.0042 * bump(s, 0.0026) - 0.0018 * bump(s - 0.0062, 0.0028)) * near; }
    }
    return d;
  };
  const slot = (sx: number, y: number) => { const x = Math.abs(sx) / wide; return Math.max(Math.abs(y - mouth(x)) - 0.0046 * Math.sqrt(Math.max(0, 1 - (x / 0.05) ** 2)), x - 0.05); };
  const field = (x: number, y: number, z: number) => { const d = bare(x, y, z); return z > 0.02 && d < 0.02 ? carveOut(d, -Math.max(slot(x, y), -(d + 0.015)), 0.0026) : d; };
  return { bare, field, slot, mouth, wide };
}

const paintFace = ({ bare, slot }: ReturnType<typeof orcHead>, look: Look, seed: number): Paint => (sx, y, z) => {
  const x = Math.abs(sx), m = blotch(sx, y, z, 30, seed), fine = blotch(sx, y, z, 130, seed + 5);
  if (z > 0.03 && slot(sx, y) < 0.0005 && bare(sx, y, z) < -0.0022) return [0.36, 0.1, 0.09, 0.6, 0];
  let r = 0.88 + 0.36 * (m - 0.5) + 0.24 * (fine - 0.5), g = r, b = r * 0.95;
  const lip = z > 0.04 ? bump(slot(sx, y) - 0.004, 0.007) : 0, nose = bump(x, 0.024) * bump(y - 0.098, 0.018) * ramp(0.09, 0.11, z), rim = bump(Math.hypot(x - EYE[0], y - EYE[1]) - 0.013, 0.009) * ramp(0.05, 0.07, z), red = clamp(0.6 * lip + 0.45 * nose + 0.6 * rim),
    dark = 0.36 * lip + 0.38 * rim + 0.16 * ramp(0.13, 0.17, y) * ramp(0.07, 0.03, z); // shaved scalp
  r *= (1 + 0.12 * red) * (1 - dark); g *= (1 - 0.36 * red) * (1 - dark); b *= (1 - 0.28 * red) * (1 - dark);
  if (z > 0) for (const [a, q, c, e] of look.scars) { const k = bump(line(sx, y, a, q, c, e), 0.0045); r = mix(r, 1.3, k); g = mix(g, 0.86, k); b = mix(b, 0.82, k); }
  // war paint, dry and cracked
  const dry = ramp(0.32, 0.46, fine) * (z > 0 ? 1 : 0), stain = (k: number, c: RGB) => { r = mix(r, c[0], k * dry); g = mix(g, c[1], k * dry); b = mix(b, c[2], k * dry); };
  if (look.paint === "band") stain(ramp(0.026, 0.02, Math.abs(y - 0.12 - 0.006 * Math.sin(sx * 90))) * 0.9, [1.05, 0.16, 0.1]);
  if (look.paint === "jaw") { stain(ramp(0.082, 0.07, y + 0.006 * Math.sin(sx * 130)) * ramp(-0.01, 0.03, y) * 0.86, [0.14, 0.13, 0.14]); stain(ramp(0.0045, 0.003, Math.abs(Math.abs(sx) - 0.056)) * ramp(0.112, 0.1, y) * ramp(0.03, 0.045, y), [1.9, 1.75, 1.75]); }
  if (look.paint === "stripes") stain([-0.05, -0.034, 0.034, 0.05].reduce((s, at) => Math.max(s, ramp(0.0056, 0.0036, Math.abs(sx - at))), 0) * ramp(0.05, 0.07, y) * ramp(0.21, 0.185, y) * 0.9, [1.8, 1.62, 1.5]);
  return [r, g, b, clamp(0.1 + 0.6 * nose + 0.45 * bump(x, 0.045) * bump(y - 0.165, 0.022) * ramp(0.03, 0.07, z) + 0.45 * lip), 0];
};

const INK = hex("#1d1916"), GREY = hex("#6e675c"), IVORY: RGB = [0.8, 0.7, 0.47];
function headParts(look: Look, seed: number, size: number, lord: boolean) {
  const h = orcHead(look), r = random(seed), skin: BufferGeometry[] = [], gloss: BufferGeometry[] = [], fur: BufferGeometry[] = [], sway: BufferGeometry[] = [], iron: BufferGeometry[] = [];
  skin.push(finish(carve(h.field, [-0.118, 0.118, -0.075, 0.235, -0.135, 0.155], 0.005), h.field, paintFace(h, look, seed), 5600));
  for (const s of [-1, 1]) {
    skin.push(pointedEar({ at: [0.078, 0.112, -0.016], to: [0.058, 0.042, -0.05], width: 0.026, droop: 0.05, cup: 0.4, torn: s > 0 ? [0.5] : [-0.35, 0.72] }, s));
    gloss.push(eyeball([s * EYE[0], EYE[1], EYE[2]], 0.0169, lord ? [0.5, 0.1, 0.02] : [0.42, 0.2, 0.04], s * 0.08));
    // tusks grow from the lower jaw, one often broken
    const long = look.tusk[s < 0 ? 0 : 1], x = s * 0.033 * h.wide, y = h.mouth(0.033) - 0.008, z = faceAt(h.bare, x, y) - 0.007;
    gloss.push(horn(long < 0.7 ? [[x, y, z], [x * 1.05, y + 0.02 * long, z + 0.006], [x * 1.06, y + 0.026 * long, z + 0.007]] : [[x, y, z], [x * 1.12, y + 0.018 * long, z + 0.011], [x * 1.2, y + 0.038 * long, z + 0.012], [x * 1.12, y + 0.058 * long, z + 0.006]], 0.0088, IVORY, 0.9, 9));
    if (long > 1.2 || lord) iron.push(loft([[-0.004, E, E], [-0.003, 0.0098, 0.0098], [0.003, 0.0098, 0.0098], [0.004, E, E]], { bone0: 0, seg: 10, shade: () => [0.7, 0.5, 0.24] }).translate(x * 1.09, y + 0.016 * long, z + 0.0095));
  }
  for (const g of iron) { g.deleteAttribute("skinIndex"); g.deleteAttribute("skinWeight"); }
  for (let i = -3; i <= 3; i++) { const x = i * 0.0095 + (r() - 0.5) * 0.002, y = h.mouth(Math.abs(x)) - 0.007, z = faceAt(h.bare, x, y) - 0.006; gloss.push(horn([[x, y, z], [x, y + 0.006, z + 0.001], [x, y + 0.0105 + 0.003 * r(), z]], 0.0046, [0.55, 0.42, 0.2], 0.7, 6)); }
  const scalp = onBone(skin[0]!.clone(), BONE.head), grey = lord ? [INK, GREY, INK] : [INK, hex("#2a201a")];
  // bushy brows, bristles along the jaw
  fur.push(tufts(scalp, (x, y, z) => bump(y - 0.156, 0.007) * ramp(0.014, 0.024, Math.abs(x)) * ramp(0.072, 0.064, Math.abs(x)) * (z > 0.045 ? 1 : 0), { count: 90, length: 0.017, width: 0.0016, color: grey, comb: [0, -0.1, 0.2], lift: 0.8, seed }));
  if (look.hair === "topknot") {
    sway.push(plait([[0, 0.212, -0.05], [0, 0.262, -0.085], [0.006, 0.25, -0.15], [0.012, 0.16, -0.185], [0.012, 0.04, -0.18]], lord ? 0.027 : 0.021, INK, 13));
    fur.push(tufts(scalp, (x, y, z) => ramp(0.17, 0.19, y) * ramp(0.052, 0.035, Math.abs(x)) * ramp(0.03, 0.0, z), { count: 260, length: 0.05, width: 0.003, color: grey, comb: [0, 0.5, -0.9], lift: 0.22, seed: seed + 1 }));
    iron.push(ring([0, 0.236, -0.068], 0.024));
  }
  if (look.hair === "crest") fur.push(tufts(scalp, (x, y, z) => ramp(0.016, 0.01, Math.abs(x)) * ramp(0.12, 0.15, y) * ramp(0.075, 0.055, z), { count: 330, length: 0.085, width: 0.0042, color: [INK, hex("#5e2016"), INK], comb: [0, 0.5, -0.55], lift: 1.1, seed }));
  if (look.hair === "braids" || lord) for (const s of [-1, 1]) {
    fur.push(plait([[s * 0.022, 0.006, 0.078], [s * 0.026, -0.045, 0.092], [s * 0.03, -0.105, 0.088]], 0.0125, lord ? hex("#3a342e") : INK, 8));
    iron.push(ring([s * 0.0295, -0.09, 0.089], 0.0105));
  }
  if (look.hair === "braids") for (const s of [-1, 1]) for (const z of [-0.03, -0.07]) sway.push(plait([[s * 0.045, 0.195, z], [s * 0.082, 0.16, z - 0.02], [s * 0.094, 0.08, z - 0.03], [s * 0.1, -0.02, z - 0.02]], 0.0125, INK, 12));
  if (lord) {
    // the iron jaw he is named for: straps riveted from ear to chin, with teeth of their own
    for (const s of [-1, 1]) {
      const at = (x: number, y: number, lift: number): V3 => [s * x, y, faceAt(h.bare, s * x, y) + lift];
      for (const [x, y] of [[0.012, 0.03], [0.034, 0.03], [0.055, 0.034]] as const) iron.push(rivet(at(x, y, 0.0055), 0.0055, [0.55, 0.42, 0.24]));
      for (const x of [0.017, 0.045]) iron.push(horn([at(x, 0.017, 0), at(x * 1.05, 0.012, 0.016), at(x * 1.1, 0.02, 0.03)], 0.0075, [0.4, 0.4, 0.42]));
    }
    iron.push(jawPlate((x, y) => faceAt(h.bare, x, y)));
  }
  for (const list of [skin, gloss, fur, sway, iron]) for (const g of list) g.scale(size, size, size);
  return { skin, gloss, fur, sway, iron };
}
const ring = (at: V3, r: number) => { const g = loft([[-0.007, E, E], [-0.006, r, r], [0.006, r, r], [0.007, E, E]], { bone0: 0, seg: 12, shade: (y) => { const k = Math.abs(y) > 0.004 ? 1.3 : 0.8; return [0.5 * k, 0.36 * k, 0.18 * k]; } }).translate(...at); g.deleteAttribute("skinIndex"); g.deleteAttribute("skinWeight"); return g; };
/** a plate beaten to the shape of the chin */
const jawPlate = (faceZ: (x: number, y: number) => number) => grid(22, 9, (u, v) => {
  const s = u * 2 - 1, x = s * 0.063, y = mix(-0.002, 0.041 + 0.008 * s * s, v), rim = Math.abs(s) > 0.94 || v < 0.06 || v > 0.94, k = (rim ? 0.62 : 0.36) * (0.8 + 0.3 * Math.sin(s * 23 + v * 9) * Math.sin(v * 14));
  return { p: [x, y, faceZ(x, Math.max(0.004, y)) + (rim ? 0.001 : 0.0052)], uv: [x * 9, y * 9], c: [k, k * 0.92, k * 0.86] };
});

const WARRIOR: BodyShape = { ...bodyShape("strong"), key: "orc-warrior", neck: 1.55, chest: [1.3, 1.34, 1.3], ribs: [1.2, 1.24, 1.2], waist: [1.1, 1.2, 1.12], hips: [1.1, 1.12, 1.12], arm: 1.55, forearm: 1.6, thigh: 1.3, knee: 1.2, calf: 1.3, shoulder: 0.082 },
  LORD: BodyShape = { ...WARRIOR, key: "orc-lord", neck: 1.65, chest: [1.36, 1.42, 1.36], ribs: [1.28, 1.36, 1.26], waist: [1.2, 1.42, 1.18], arm: 1.62, shoulder: 0.095 };
const build = (lord: boolean): Build => ({
  shape: lord ? LORD : WARRIOR, leg: 1.1, trunk: 1.24, arm: 1.27, girth: 1.27, armGirth: 1.22, legGirth: 1.02, hunch: 0.42, tuck: [0.1, 0.075],
  hand: [1.6, 1.42, 1.6], foot: 1.42, head: 1.4, grip: [0.42, 0.95],
});

/** the axe of a berserker, and the cleaver the warlord took from a giant's kitchen; edge to +x */
function weapon(lord: boolean) {
  const wood: RGB = [0.24, 0.15, 0.085], dark: RGB = [0.13, 0.075, 0.045];
  if (lord) return {
    iron: [forgedPlate([[-0.045, 0.16], [0.05, 0.16], [0.075, 0.24], [0.2, 0.3], [0.235, 0.5], [0.225, 0.62], [0.24, 0.72], [0.205, 0.76], [0.225, 0.92], [0.1, 1.13], [0.03, 1.02], [-0.055, 0.98], [-0.05, 0.6], [-0.06, 0.3]], 0.0095, 0.02, 0.45), forgedPlate([[-0.1, 0.13], [0.11, 0.13], [0.09, 0.18], [-0.08, 0.18]], 0.022, 0.008, 0.6), ...[0.32, 0.5, 0.68, 0.86].map((y) => rivet([-0.02, y, 0.009], 0.011, [0.5, 0.38, 0.2]))],
    wood: [haft(-0.24, 0.17, 0.021, 0.002, dark)],
  };
  return {
    iron: [forgedPlate([[-0.03, 0.55], [0.03, 0.55], [0.09, 0.53], [0.185, 0.43], [0.235, 0.52], [0.25, 0.66], [0.225, 0.8], [0.17, 0.87], [0.09, 0.74], [0.03, 0.71], [-0.03, 0.71]], 0.012, 0.019, 0.55), horn([[-0.02, 0.63, 0], [-0.1, 0.64, 0], [-0.17, 0.6, 0]], 0.026, [0.34, 0.33, 0.33]), horn([[0, 0.7, 0], [0, 0.8, 0], [0, 0.9, 0]], 0.018, [0.34, 0.33, 0.33])],
    wood: [haft(-0.44, 0.75, 0.0195, 0.005, wood)],
  };
}

export function orcModel(variant: number): FolkModel {
  const lord = variant === 3, look = LOOKS[variant]!, b = build(lord), seed = 23 + variant * 13;
  const hide = (x: number, y: number, z: number, nz: number, arm: number): RGB => {
    const m = 0.82 + 0.44 * (blotch(x, y, z, 9, seed) - 0.5) + 0.34 * (blotch(x, y, z, 30, seed + 2) - 0.5), pale = (1 - arm) * clamp(nz) * ramp(0.1, 0.03, Math.abs(x)) * ramp(0.95, 1.02, y) * ramp(1.35, 1.2, y), burnt = ramp(1.36, 1.44, y) * clamp(0.4 - nz) + arm * 0.12 * ramp(1.2, 1, y), old = ramp(0.6, 0.72, blotch(x, y, z, 20, seed + 4));
    return [m * (1 + 0.2 * pale) * (1 - 0.22 * burnt - 0.24 * old), m * (1 + 0.18 * pale) * (1 - 0.3 * burnt - 0.3 * old), m * (1 + 0.12 * pale) * (1 - 0.3 * burnt - 0.3 * old)];
  };
  return folkModel(b, hide, (fit): Parts => {
    const { worn, over, rigid } = fit, torso = fit.body.torso!, S = b.head, head = headParts(look, seed, S, lord), on = (list: BufferGeometry[], bone: number) => list.map((g) => rigid(g, bone)), swung = (list: BufferGeometry[]) => list.map((g) => rigid(g.translate(0, -0.2 * S, 0.05), BONE.hair));
    const rough = outfitBody("labourer"), dye = [hex("#7a3b2a"), hex("#4f4b45"), hex("#7d5a34"), hex("#8a2f22")][variant]!, brown = hex(lord ? "#5a3a26" : ["#7a5334", "#5d4530", "#6e4a30"][variant]!), steel: RGB = lord ? [0.3, 0.27, 0.25] : [0.42, 0.38, 0.35];
    const skin = on(head.skin, BONE.head), gloss = on(head.gloss, BONE.head), fur = [...on(head.fur, BONE.head), ...swung(head.sway)], iron = on(head.iron, BONE.head), leather: BufferGeometry[] = [], cloth = [worn(dyed(rough.trousers!, hex("#6b5a47")))];
    // ---- legs: bound hide, fur, boots ----
    leather.push(worn(dyed(rough.boot!, hex("#5e412b"))));
    shoes().shoe.forEach((g, i) => leather.push(rigid(dyed(g, hex("#5e412b")).scale(b.foot, b.foot, b.foot), i ? BONE.footR : BONE.footL)));
    shoes().sole.forEach((g, i) => leather.push(rigid(dyed(g, hex("#2f2219")).scale(b.foot, b.foot, b.foot), i ? BONE.footR : BONE.footL)));
    for (const [side, arm, bone] of LIMBS) {
      const wrap = loft([[0.43, E, E], [0.425, 0.064, 0.07, -0.004], [0.36, 0.068, 0.076, -0.01], [0.27, 0.06, 0.066, -0.008], [0.2, 0.054, 0.058, -0.004], [0.195, E, E]], { ...legSkin(bone), x0: side * HIP_X, seg: 16, uRep: 2, vRep: 5, shade: (y) => { const k = 0.6 + 0.4 * Math.abs(Math.sin(y * 62)); return [brown[0] * k, brown[1] * k, brown[2] * k]; } });
      fur.push(worn(tufts(wrap, (_x, y) => ramp(0.33, 0.4, y), { count: 150, length: 0.095, width: 0.0085, color: [hex("#5c4630"), hex("#7c6242"), hex("#3a2b1e")], lift: 0.4, seed: seed + bone })));
      leather.push(worn(wrap));
      // an iron shin plate over it, and iron-bound bracers
      iron.push(worn(shinPlate(side, bone, steel)));
      leather.push(worn(dyed(loft(BRACER.map(([y, x, z]) => [y, x > E ? x + 0.004 : x, z > E ? z + 0.004 : z]), bracer(side, arm)), brown)));
      for (const y of [1.055, 0.985, 0.92]) iron.push(worn(loft([[y + 0.0135, E, E], [y + 0.0125, 0.0525 - (1.055 - y) * 0.13, 0.0555 - (1.055 - y) * 0.13], [y - 0.0125, 0.0505 - (1.055 - y) * 0.13, 0.0535 - (1.055 - y) * 0.13], [y - 0.0135, E, E]], { ...bracer(side, arm), shape: undefined, shade: (_y, c) => { const k = 0.8 + 0.3 * Math.sin(c * 9); return [steel[0] * k, steel[1] * k, steel[2] * k]; } })));
    }
    // ---- belt, loincloth, harness ----
    leather.push(worn(loft([[0.985, E, E], [0.99, 0.185, 0.134], [1.03, 0.181, 0.131], [1.075, 0.176, 0.126], [1.08, E, E]], { ...TORSO, seg: 30, uRep: 8, vRep: 9, shade: (y, _c, _s) => { const k = Math.abs(y - 1.033) > 0.034 ? 0.55 : 1; return [brown[0] * k, brown[1] * k, brown[2] * k]; } })));
    iron.push(worn(chest(forgedPlate([[-0.05, -0.036], [0.05, -0.036], [0.062, 0], [0.05, 0.036], [-0.05, 0.036], [-0.062, 0]], 0.006, 0.008, 0.6).translate(0, 1.033, 0.143))));
    for (let i = 0; i < 9; i++) { const a = 0.55 + (i / 8) * (2 * Math.PI - 1.1); iron.push(worn(chest(rivet([0, 0, 0.131], 0.0085, [0.5, 0.42, 0.3]).rotateY(a).scale(1.38, 1, 1).translate(0, 1.033, 0)))); }
    cloth.push(worn(flap({ width: 0.2, end: 0.42, z: 0.146, seed, color: dye, trim: hex("#2b2420"), flare: 1.1, ragged: 0.07 })), worn(flap({ width: 0.27, end: 0.4, z: -0.15, seed: seed + 5, color: dye, flare: 1.2, ragged: 0.07 })));
    leather.push(worn(flap({ width: 0.27, end: 0.66, z: 0.14, seed: seed + 8, color: brown, flare: 1.15 })));
    const chestStrap = (s: number): V3[] => [[s * 0.16, 1.45, 0.02], [s * 0.1, 1.37, 0.14], [s * 0.01, 1.25, 0.15], [-s * 0.13, 1.13, 0.11], [-s * 0.18, 1.08, 0], [-s * 0.1, 1.16, -0.13], [s * 0.06, 1.33, -0.15], [s * 0.13, 1.45, -0.08]];
    leather.push(over(strapOver(torso, chestStrap(1), 0.044, 0.006, brown, 0.002, true)));
    if (variant !== 2) leather.push(over(strapOver(torso, chestStrap(-1), 0.04, 0.006, brown, 0.006, true)));
    // old wounds, paler than the hide
    for (const line of [[[-0.12, 1.4, 0.15], [-0.07, 1.35, 0.17], [-0.03, 1.29, 0.16]], [[0.05, 1.2, 0.14], [0.09, 1.17, 0.13], [0.13, 1.12, 0.1]], [[0.1, 1.4, -0.13], [0.03, 1.3, -0.14], [-0.02, 1.2, -0.13]]] as V3[][]) skin.push(skinTouch(over(strapOver(torso, line, 0.011, 0.0032, [1.25, 0.86, 0.8], -0.0006)), 0.3));
    // ---- shoulders ----
    const mane = lord ? [hex("#2d2620"), hex("#4a3d31"), hex("#8b8072")] : [[hex("#5b4632"), hex("#80664a"), hex("#33261b")], [hex("#2b2622"), hex("#4b433b"), hex("#1c1917")], [hex("#7a5c3a"), hex("#9b7b52"), hex("#4b3622")]][variant]!;
    fur.push(over(tufts(torso, (x, y, z) => ramp(lord ? 1.33 : 1.385, lord ? 1.38 : 1.42, y) * ramp(0.07, 0.1, Math.hypot(x, z + 0.03)) * (z > 0.06 && !lord ? 0.35 : 1), { count: lord ? 1100 : 620, length: lord ? 0.125 : 0.095, width: 0.0075, color: mane, lift: 0.42, seed })));
    if (variant !== 2) iron.push(...shoulderPlates(1, 3, steel, true).map(worn));
    if (variant !== 0) iron.push(...shoulderPlates(-1, lord ? 3 : 2, steel, variant === 3).map(worn));
    if (lord) {
      // a pelt down the back, a beast's skull on the chest
      leather.push(worn(flap({ width: 0.44, top: 1.42, end: 0.26, z: -0.185, seed: 77, color: hex("#5a4634"), flare: 1.3, ragged: 0.09 })));
      fur.push(worn(tufts(flap({ width: 0.44, top: 1.42, end: 0.26, z: -0.19, seed: 77, color: hex("#5a4634"), flare: 1.3, ragged: 0.09 }), () => 1, { count: 900, length: 0.12, width: 0.009, color: mane, lift: -0.35, seed: 5 })));
      gloss.push(rigid(beastSkull(0.17, true).rotateX(0.35).translate(0, 0.12, 0.235), BONE.chest));
    } else gloss.push(...[-0.05, -0.018, 0.018, 0.05].map((x, i) => rigid(horn([[x * 1.5, 0.21, 0.26], [x * 1.5, 0.18 - 0.02 * (i % 2), 0.275], [x * 1.45, 0.15 - 0.02 * (i % 2), 0.268]], 0.011, [0.72, 0.62, 0.42]), BONE.chest)));
    // ---- weapon ----
    const w = weapon(lord), at: V3 = [-0.03, -0.1, 0.006], size = lord ? 1.12 : 1.18;
    iron.push(...w.iron.map((g) => rigid(held(g, 2.0, at, size), BONE.handR)));
    leather.push(...w.wood.map((g) => rigid(held(g, 2.0, at, size), BONE.handR)));
    return { skin, gloss, cloth, leather, iron, fur };
  });
}
const chest = (g: BufferGeometry) => onBone(g, BONE.hips);
/** beaten iron over the front of one shin, strapped behind */
const shinPlate = (side: number, bone: number, [r, g, b]: RGB) => {
  const ringAt = (y: number) => 0.074 + 0.012 * bump(y - 0.35, 0.09) - 0.05 * ramp(0.3, 0.12, y) * 0.3;
  const plate = grid(12, 10, (u, v) => {
    const a = (u - 0.5) * 2.5, y = mix(0.17, 0.47 + 0.025 * Math.cos(a * 2), v), rim = Math.abs(u - 0.5) > 0.45 || v < 0.05 || v > 0.95, k = (rim ? 1.35 : 0.85) * (0.8 + 0.25 * Math.sin(u * 15 + v * 11) * Math.sin(v * 19)), R = ringAt(y) + 0.007 * bump(a, 0.25) - (rim ? 0.003 : 0);
    return { p: [side * HIP_X + Math.sin(a) * R, y, Math.cos(a) * R * 1.06 - 0.004], uv: [a * 0.5, y * 6], c: [r * k, g * k, b * k] };
  });
  return onBone(plate, bone + 1);
};
