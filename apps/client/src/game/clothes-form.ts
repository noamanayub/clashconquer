import { Group, Mesh, MeshStandardMaterial, SphereGeometry } from "three";
import { CLOTHES, DEFAULT_APPEARANCE, type ClothesId } from "@clash/shared";
import { avatarMaterials } from "./Avatar";
import { body, type BodyMat } from "./avatar-body";
import { simplified } from "./avatar-lod";
import { tex } from "./avatar-textures";
import { outfitBody, type CutName } from "./outfit-cuts";
import { outfitOf } from "./outfits";

let linen: MeshStandardMaterial | undefined, knob: SphereGeometry | undefined;
/** clothes on a headless linen form, as a tailor shows them; feet at 0, facing +z */
export function clothesForm(id: ClothesId, far = false): Group {
  const { cut, look }: { cut: string; look: number } = CLOTHES[id], form = new Group(), own = cut === "warrior",
    parts = own ? body() : outfitBody(cut as CutName), mats = avatarMaterials(DEFAULT_APPEARANCE, own ? undefined : { outfit: outfitOf(cut as CutName, look) });
  linen ??= new MeshStandardMaterial({ color: "#a89a82", map: tex("linen"), roughness: 0.95 });
  knob ??= new SphereGeometry(0.052, 14, 10).scale(1, 0.7, 1).translate(0, 1.555, -0.01);
  for (const [slot, geometry] of Object.entries(parts)) form.add(new Mesh(simplified(geometry, far), slot === "skin" ? linen : mats[slot as BodyMat]));
  form.add(new Mesh(knob, linen));
  form.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  return form;
}
