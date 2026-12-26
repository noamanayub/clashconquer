// Deer and rabbits that the hunters stalk, and what people carry home on the shoulder.
import { Color, CylinderGeometry, MeshStandardMaterial, SphereGeometry, Vector3, type BufferGeometry } from "three";
import type { GameSpecies, NpcState } from "@clash/shared";
import { G, PI, merged, mix, ramp, tube, type V3 } from "./avatar-geo";

const tint = (hex: string): V3 => new Color(hex).toArray() as V3;
const COAT = { deer: tint("#83593a"), rabbit: tint("#84735e") }, BACK = { deer: tint("#5e3f29"), rabbit: tint("#5c4f40") }, PALE = tint("#d9ccb0"), DARK = tint("#241a14"), HORN = tint("#b9a27a");
const blend = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const ball = (at: V3, size: V3, shade: V3, turn: V3 = [0, 0, 0], detail = 12) => G(new SphereGeometry(1, detail, Math.ceil(detail * 0.7)), at, turn, size, shade);
const rod = (at: V3, r: number, length: number, shade: V3, turn: V3 = [0, 0, 0], thin = 0.7) => G(new CylinderGeometry(r, r * thin, length, 7), at, turn, [1, 1, 1], shade);
/** one smooth skin over [y, z, half height, half width] rings: dark along the back, pale below */
function hide(species: GameSpecies, rings: readonly (readonly [number, number, number, number])[], pale = 0.75) {
  const last = rings.length - 1;
  return tube(rings.map(([y, z]) => new Vector3(0, y, z)), {
    seg: 14, up: new Vector3(0, 1, 0),
    radius: (t) => { const ring = rings[Math.round(t * last)]!; return [ring[2], ring[3]]; },
    shade: (t, angle) => {
      const top = Math.cos(angle), fleck = 1 + 0.07 * Math.sin(t * 61 + angle * 9);
      const c = top > 0.2 ? blend(COAT[species], BACK[species], ramp(0.2, 0.95, top)) : blend(COAT[species], PALE, ramp(0.45, 0.95, -top) * pale);
      return c.map((v) => v * fleck) as V3;
    },
  });
}

export interface AnimalParts { body: BufferGeometry; head: BufferGeometry; leg: BufferGeometry; neck: V3; hips: readonly V3[]; belly: number }
function deer(): AnimalParts {
  const c = COAT.deer;
  return {
    belly: 0.22, neck: [0, 1.02, 0.42], hips: [[-0.13, 0.86, 0.38], [0.13, 0.86, 0.38], [-0.13, 0.86, -0.4], [0.13, 0.86, -0.4]],
    body: merged([
      hide("deer", [[0.97, -0.55, 0.09, 0.07], [0.96, -0.46, 0.15, 0.12], [0.94, -0.33, 0.185, 0.145], [0.94, -0.18, 0.17, 0.135], [0.93, 0, 0.17, 0.14], [0.92, 0.17, 0.185, 0.145], [0.93, 0.31, 0.19, 0.135], [0.97, 0.43, 0.15, 0.1], [1.03, 0.51, 0.1, 0.07]]),
      ball([0, 0.94, -0.6], [0.045, 0.1, 0.035], PALE, [0.25, 0, 0]), ball([0, 1.03, -0.62], [0.035, 0.09, 0.03], BACK.deer, [0.5, 0, 0]),
    ]),
    head: merged([
      hide("deer", [[-0.02, 0, 0.13, 0.08], [0.1, 0.05, 0.105, 0.065], [0.22, 0.1, 0.082, 0.055], [0.34, 0.145, 0.07, 0.05], [0.44, 0.18, 0.068, 0.05]], 0.5),
      hide("deer", [[0.5, 0.18, 0.06, 0.055], [0.515, 0.24, 0.078, 0.066], [0.505, 0.31, 0.07, 0.058], [0.485, 0.38, 0.05, 0.042], [0.47, 0.45, 0.038, 0.033], [0.465, 0.49, 0.032, 0.03]], 0.9),
      ball([0, 0.475, 0.515], [0.024, 0.02, 0.016], DARK), ...[-1, 1].flatMap((s) => [
        ball([s * 0.055, 0.53, 0.325], [0.012, 0.016, 0.018], DARK, [0, 0, 0], 8), ball([s * 0.105, 0.59, 0.2], [0.022, 0.08, 0.036], c, [-0.2, 0, s * -0.9]),
        rod([s * 0.09, 0.73, 0.18], 0.008, 0.36, HORN, [-0.3, 0, s * -0.35], 1.5), rod([s * 0.16, 0.79, 0.2], 0.006, 0.2, HORN, [0.45, 0, s * -0.75], 1.5), rod([s * 0.14, 0.9, 0.1], 0.006, 0.17, HORN, [-0.5, 0, s * -0.2], 1.5),
      ]),
    ]),
    leg: merged([rod([0, -0.16, 0], 0.062, 0.46, c, [0, 0, 0], 0.42), rod([0, -0.58, 0], 0.024, 0.42, c, [0, 0, 0], 0.8), rod([0, -0.825, 0.012], 0.03, 0.07, DARK, [0, 0, 0], 1.25)]),
  };
}
function rabbit(): AnimalParts {
  const c = COAT.rabbit;
  return {
    belly: 0.09, neck: [0, 0.2, 0.12], hips: [[-0.05, 0.13, 0.11], [0.05, 0.13, 0.11], [-0.07, 0.13, -0.09], [0.07, 0.13, -0.09]],
    body: merged([hide("rabbit", [[0.16, -0.18, 0.06, 0.05], [0.17, -0.12, 0.11, 0.09], [0.175, -0.05, 0.12, 0.095], [0.17, 0.03, 0.1, 0.08], [0.18, 0.1, 0.07, 0.055]]), ball([0, 0.17, -0.22], [0.038, 0.038, 0.034], PALE)]),
    head: merged([ball([0, 0.05, 0.07], [0.06, 0.06, 0.08], c), ball([0, 0.04, 0.14], [0.012, 0.01, 0.01], DARK), ...[-1, 1].flatMap((s) => [
      ball([s * 0.052, 0.065, 0.1], [0.008, 0.012, 0.012], DARK, [0, 0, 0], 8), ball([s * 0.028, 0.15, 0.02], [0.018, 0.085, 0.012], c, [-0.35, 0, s * -0.15])])]),
    leg: merged([ball([0, -0.05, 0], [0.03, 0.055, 0.04], c), ball([0, -0.115, 0.025], [0.022, 0.016, 0.05], c)]),
  };
}
let parts: Record<GameSpecies, AnimalParts> | null = null;
export const animalParts = () => (parts ??= { deer: deer(), rabbit: rabbit() });

let coat: MeshStandardMaterial | null = null;
export const coatMaterial = () => (coat ??= new MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));

/** the whole animal at rest with its legs folded; origin in the middle of the body */
function limp(species: GameSpecies) {
  const { body, head, leg, neck, hips } = animalParts()[species], centre = species === "deer" ? 0.95 : 0.17;
  const legs = hips.map(([x, y, z], i) => leg.clone().rotateX((i < 2 ? 1 : -1) * 0.75).translate(x * 0.8, y, z));
  return merged([body.clone(), head.clone().rotateX(1.25).translate(...neck), ...legs]).translate(0, -centre, 0);
}
const WOOD = tint("#7a5a3c"), CUT = tint("#c79d68"), SACK = tint("#a58c62"), CORD = tint("#5d4632"), HIDE = tint("#8a5a35");
const LOADS: Record<"deer" | "rabbit" | "wood" | "leather" | "sack", () => BufferGeometry> = {
  // over both shoulders, legs in front
  deer: () => limp("deer").scale(0.68, 0.68, 0.68).rotateY(PI / 2).rotateX(-0.35).translate(0, 1.56, -0.13),
  rabbit: () => limp("rabbit").rotateX(PI / 2).translate(-0.24, 1.18, -0.16),
  wood: () => merged([[0, 0], [0.13, 0.03], [0.06, 0.13]].flatMap(([x, y], i) => {
    const z = i * 0.05 - 0.05;
    return [rod([-0.24 - x!, 1.5 + y!, z], 0.062, 1.25, WOOD, [PI / 2, 0, 0], 0.92), rod([-0.24 - x!, 1.5 + y!, z], 0.05, 1.256, CUT, [PI / 2, 0, 0], 0.92)];
  })),
  leather: () => merged([rod([-0.23, 1.52, -0.02], 0.1, 0.72, HIDE, [PI / 2, 0, 0], 1), rod([-0.23, 1.52, -0.02], 0.084, 0.726, CUT, [PI / 2, 0, 0], 1), ...[-0.18, 0.2].map((z) => rod([-0.23, 1.52, z], 0.104, 0.03, CORD, [PI / 2, 0, 0], 1))]),
  sack: () => merged([ball([-0.13, 1.26, -0.31], [0.19, 0.25, 0.16], SACK), ball([-0.17, 1.5, -0.2], [0.07, 0.09, 0.07], SACK), rod([-0.165, 1.475, -0.215], 0.062, 0.025, CORD, [0.5, 0, 0.1], 1)]),
};
const loads = new Map<string, BufferGeometry>();
export function loadGeometry(carrying: NonNullable<NpcState["carrying"]>) {
  const kind = carrying in LOADS ? carrying as keyof typeof LOADS : "sack";
  let geo = loads.get(kind);
  if (!geo) loads.set(kind, (geo = LOADS[kind]()));
  return geo;
}
