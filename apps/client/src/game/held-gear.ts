// The side of shields and flasks that only their owner sees, close to the eyes: richer than what other players
// get. Both are built round the closed fist: the origin is the middle of the grip and +y leaves it past the thumb.
import { SphereGeometry, TorusGeometry, Vector3, type BufferGeometry } from "three";
import { G, PI, TAU, bump, colorize, merged, smoothPath, tube, type RGB, type V3 } from "./avatar-geo";
import { HEATER, ROUND, across, heaterBend, nail, roundBend } from "./avatar-gear";
import { plate, turned, type Point } from "./gear-geo";

/** the bar a fist closes round, and where the shield hangs from it: in front of the knuckles, low enough to look over and clear of the view ahead */
export const BAR = { radius: 0.012, half: 0.048 };
export const hang = (round: boolean, side = 0): V3 => [side * 0.024, round ? -0.01 : -0.03, 0.062];

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z), BATTEN = 0.088;

function buildBack(round: boolean) {
  const outline = round ? ROUND : HEATER, bend = round ? roundBend : heaterBend, reach = round ? 0.195 : 0.148, up = BATTEN,
    [, drop, far] = hang(round), out = (g: BufferGeometry) => g.translate(0, 0, far), foot = far + bend(0, up) - 0.0195;
  const boards = plate(outline, [0, 0.2, 0.45, 0.7, 0.88, 1].map((k) => [0.0205, -0.0075, 1, k]), bend, (x, y) => [x + 0.17, y + 0.13]);
  // the hand shades the boards behind it, the battens and the rim darken what lies against them
  colorize(boards, (x, y) => (1 - 0.45 * bump(Math.hypot(x, (y + drop) * 0.8), 0.06)) * (1 - 0.35 * bump(Math.abs(y + drop) - up, 0.024)) * (Math.hypot(x, y) > 0.13 ? 0.86 : 1));
  const rod = smoothPath([v3(0, up, foot), v3(0, up - 0.001, 0.02), v3(0, up - 0.012, 0.0035), v3(0, BAR.half, 0), v3(0, 0, 0), v3(0, -BAR.half, 0), v3(0, -up + 0.012, 0.0035), v3(0, -up + 0.001, 0.02), v3(0, -up, foot)], 4);
  const length = outline.reduce((sum, [x, y], i) => sum + Math.hypot(x - outline[(i || outline.length) - 1]![0], y - outline[(i || outline.length) - 1]![1]), 0);
  return {
    // these three hang with the shield, see `hang`
    boards,
    nails: merged(outline.filter((_, i) => i % 4 === 2).map(([x, y]) => nail(x * 0.945, y * 0.945, bend(x, y) - 0.0095, 0.0042, -1))),
    // element steel let into the inside of the rim, using the blade's own tile (0.2 m); it meets itself mirrored at the top
    inlay: plate(outline, [[0.0172, -0.0104], [0.0066, -0.0112]], bend, (_x, _y, along, ring): Point => [Math.min(along, length - along) / 0.204, ring ? 0.76 : 0.24]),
    battens: out(merged([-up, up].map((y) => across([-reach, y], [reach, y], bend, -0.013, 0.036, 0.011, 8)))),
    iron: merged([
      tube(rod, { seg: 8, radius: () => 0.0062 }),
      ...[-BAR.half, BAR.half].map((y) => G(turned([[0.0125, -0.003], [0.0142, -0.002], [0.0142, 0.002], [0.0125, 0.003]], 12), [0, y, 0], [0, 0, 0], [1, 1, 1], 1.2)),
      ...[-up, up].flatMap((y) => [
        out(across([-0.03, y], [0.03, y], bend, -0.0198, 0.02, 0.0035, 2)),
        ...[-0.021, 0.021].map((x) => out(nail(x, y, bend(x, y) - 0.0212, 0.0042, -1))),
        ...[-0.92, -0.55, 0.55, 0.92].map((k) => out(nail(k * reach, y, bend(k * reach, y) - 0.0183, 0.0046, -1))),
      ]),
    ]),
    // a thong wound round the bar, each turn lapping over the last
    grip: tube(Array.from({ length: 33 }, (_, i) => v3(0, (i / 16 - 1) * (BAR.half - 0.001), 0)), {
      seg: 14, uRep: 2, vRep: 4, caps: false, radius: () => BAR.radius,
      shade: (t, a) => 0.45 + 0.75 * Math.min(1, ((((t * 8 - a / TAU) % 1) + 1) % 1) * 2.6),
    }),
  };
}
const backs = new Map<boolean, ReturnType<typeof buildBack>>();
export function shieldBack(round: boolean) {
  let back = backs.get(round);
  if (!back) backs.set(round, (back = buildBack(round)));
  return back;
}

/** where the potion stands in the bottle, up from the middle of the grip */
export const BOTTLE_LEVEL = 0.074;
let BOTTLE: ReturnType<typeof buildBottle> | null = null;
function buildBottle() {
  const TWINE: RGB = [1.5, 1.75, 2.3], PAPER: RGB = [2.1, 3.1, 5.2];
  return {
    glass: turned([
      [0.001, -0.061], [0.021, -0.062], [0.0255, -0.0595], [0.027, -0.054], [0.027, 0.03], [0.0285, 0.043], [0.033, 0.056], [0.0365, 0.07], [0.036, 0.083], [0.031, 0.094], [0.022, 0.103],
      [0.0145, 0.109], [0.012, 0.116], [0.0118, 0.129], [0.0152, 0.131], [0.0172, 0.1345], [0.0165, 0.1385], [0.0135, 0.1405], [0.0112, 0.139],
    ], 28),
    potion: merged([
      turned([
        [0.001, -0.054, 0.4], [0.02, -0.054, 0.4], [0.0236, -0.049, 0.45], [0.0238, 0.03, 0.8], [0.0252, 0.044, 0.9], [0.0298, 0.057], [0.0333, 0.071], [0.0328, 0.082], [0.028, 0.092], [0.019, 0.101], [0.0115, 0.108], [0.009, 0.117], [0.009, 0.129], [0, 0.13],
      ], 24),
      // bubbles clinging to the glass
      ...[[0.4, 0.071, 1.7], [2.7, 0.0705, 2], [3.05, 0.0715, 1.3], [3.3, 0.0695, 1.5], [2.3, 0.064, 1.2], [3.6, 0.066, 1.8], [4, 0.0712, 1.6], [2.9, 0.06, 1], [1.4, 0.07, 1.8], [5.1, 0.0705, 1.4]].map(([a, y, r]) =>
        G(new SphereGeometry(r! * 0.001, 7, 5), [Math.cos(a!) * 0.0327, y!, Math.sin(a!) * 0.0327], [0, 0, 0], [1, 1, 1], 2.6)),
    ]),
    // cork, twine round the neck and the alchemist's label hanging from it
    stopper: merged([
      turned([[0, 0.116, 0.55], [0.0092, 0.116, 0.55], [0.0106, 0.139, 0.8], [0.0128, 0.1405, 0.85], [0.0142, 0.1535, 1.1], [0.013, 0.1555, 1.35], [0, 0.156, 1.2]], 14),
      ...[0.113, 0.1156, 0.1182, 0.1208].map((y, i) => G(new TorusGeometry(0.0128 + (i ? 0 : 0.0012), 0.0014, 6, 20), [0, y, 0], [PI / 2 + 0.05 * (i % 2 ? 1 : -1), 0, 0], [1, 1, 1], TWINE)),
      tube(smoothPath([v3(-0.013, 0.118, 0.004), v3(-0.02, 0.11, 0.006), v3(-0.0305, 0.1005, 0.005), v3(-0.0385, 0.0885, 0.003)], 3), { seg: 5, radius: () => 0.0009, shade: () => TWINE }),
      G(plate([[0, -0.017], [0.011, -0.017], [0.011, 0.011], [0.006, 0.017], [-0.006, 0.017], [-0.011, 0.011], [-0.011, -0.017]], [[0, -0.0005, 1, 0], [0, -0.0005], [0, 0.0005], [0, 0.0005, 1, 0]]),
        [-0.0405, 0.076, 0.0015], [0, -PI / 2, -0.08], [1, 1, 1], PAPER),
    ]),
  };
}
export const bottle = () => (BOTTLE ??= buildBottle());
