// What people carry home on the shoulder: the hunters' deer and rabbits, wood, leather, sacks.
import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, MeshStandardMaterial, SkinnedMesh, SphereGeometry, Vector3 } from "three";
import type { NpcState } from "@clash/shared";
import { G, PI, merged, type V3 } from "./avatar-geo";
import { Beast } from "./animals/beast";
import { COATS, hue } from "./animals/coat";
import { animalNow } from "./animals/models";
import { SHAPES } from "./animals/shapes";

const tint = (hex: string): V3 => new Color(hex).toArray() as V3;
const ball = (at: V3, size: V3, shade: V3, turn: V3 = [0, 0, 0], detail = 12) => G(new SphereGeometry(1, detail, Math.ceil(detail * 0.7)), at, turn, size, shade);
const rod = (at: V3, r: number, length: number, shade: V3, turn: V3 = [0, 0, 0], thin = 0.7) => G(new CylinderGeometry(r, r * thin, length, 7), at, turn, [1, 1, 1], shade);
let coat: MeshStandardMaterial | null = null;
export const coatMaterial = () => (coat ??= new MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));

/** the same animal that was hunted, gone limp: a still copy of its skin, back up, nose along +z, the middle of the body at 0 */
function limp(kind: "doe" | "rabbit") {
  const model = animalNow(kind);
  if (!model) return null;
  const beast = new Beast(kind, 0), size = SHAPES[kind].size, [coat] = COATS[kind], tones = [coat!.base, coat!.pale, coat!.back, coat!.dark, coat!.bare].map(hue), drive = { x: 0, z: 0, yaw: 0, scale: 1, doing: "down", gaze: 0, watching: false, dt: 0.1, time: 0, motion: 0 } as const;
  for (let i = 0; i < 40; i++) beast.update({ ...drive }, 0);
  beast.body.rotation.set(0, 0, 0); beast.body.position.set(0, 0, 0); beast.body.updateMatrixWorld(true);
  const skin = beast.body.children.find((child): child is SkinnedMesh => child instanceof SkinnedMesh)!, { aTone, aCoat, position } = model.near.attributes, point = new Vector3(), shade = new Color(), at = new Float32Array(position!.count * 3), color = new Float32Array(position!.count * 3);
  for (let i = 0; i < position!.count; i++) {
    skin.applyBoneTransform(i, point.fromBufferAttribute(position!, i)).toArray(at, i * 3);
    shade.copy(tones[0]!).lerp(tones[2]!, aTone!.getY(i)).lerp(tones[3]!, aTone!.getZ(i)).lerp(tones[1]!, aTone!.getX(i)).lerp(tones[4]!, aTone!.getW(i));
    if (aCoat!.getW(i) > 0.5) shade.setRGB(0.01, 0.008, 0.007);
    shade.multiplyScalar(0.88 + 0.2 * Math.abs(Math.sin(i * 12.9898) * 43.7) % 0.2).toArray(color, i * 3);
  }
  beast.dispose();
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(at, 3)); geo.setAttribute("color", new BufferAttribute(color, 3)); geo.setIndex(model.near.index);
  return geo.translate(0, -size * 0.78, 0);
}
/** hangs the ends of something long over a shoulder */
function drape(geo: BufferGeometry, sag: number) {
  const p = geo.attributes.position!;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - sag * p.getX(i) ** 2);
  geo.computeVertexNormals();
  return geo;
}
const WOOD = tint("#7a5a3c"), CUT = tint("#c79d68"), SACK = tint("#a58c62"), CORD = tint("#5d4632"), HIDE = tint("#8a5a35");
const LOADS: Record<"deer" | "rabbit" | "wood" | "leather" | "sack", () => BufferGeometry | null> = {
  // over both shoulders, legs in front
  deer: () => { const geo = limp("doe"); return geo && drape(geo.scale(0.8, 0.8, 0.8).rotateY(PI / 2).rotateX(-0.9), 0.35).translate(0, 1.6, -0.17); },
  rabbit: () => { const geo = limp("rabbit"); return geo && drape(geo.rotateX(PI / 2), 0).translate(-0.24, 1.18, -0.16); },
  wood: () => merged([[0, 0], [0.13, 0.03], [0.06, 0.13]].flatMap(([x, y], i) => {
    const z = i * 0.05 - 0.05;
    return [rod([-0.24 - x!, 1.5 + y!, z], 0.062, 1.25, WOOD, [PI / 2, 0, 0], 0.92), rod([-0.24 - x!, 1.5 + y!, z], 0.05, 1.256, CUT, [PI / 2, 0, 0], 0.92)];
  })),
  leather: () => merged([rod([-0.23, 1.52, -0.02], 0.1, 0.72, HIDE, [PI / 2, 0, 0], 1), rod([-0.23, 1.52, -0.02], 0.084, 0.726, CUT, [PI / 2, 0, 0], 1), ...[-0.18, 0.2].map((z) => rod([-0.23, 1.52, z], 0.104, 0.03, CORD, [PI / 2, 0, 0], 1))]),
  sack: () => merged([ball([-0.13, 1.26, -0.31], [0.19, 0.25, 0.16], SACK), ball([-0.17, 1.5, -0.2], [0.07, 0.09, 0.07], SACK), rod([-0.165, 1.475, -0.215], 0.062, 0.025, CORD, [0.5, 0, 0.1], 1)]),
};
const loads = new Map<string, BufferGeometry>(), NOTHING = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(0), 3));
/** what somebody carries; an animal is an empty shape for the few seconds until it has been sculpted, so ask again every frame */
export function loadGeometry(carrying: NonNullable<NpcState["carrying"]>) {
  const kind = carrying in LOADS ? carrying as keyof typeof LOADS : "sack";
  let geo = loads.get(kind);
  if (!geo) { const made = LOADS[kind](); if (!made) return NOTHING; loads.set(kind, (geo = made)); }
  return geo;
}
