import { Color, MeshStandardMaterial, Vector2, type BufferGeometry } from "three";
import { sharedTexture } from "./avatar-textures";
import { bookAtlas, strawTexture } from "./furniture-atlas";
import { kit, type Slot } from "./furniture-kit";
import { BUILD, type PieceKind } from "./furniture-pieces";
import { getNormal, getTexture, rubbleMaterial } from "./materials";

export type { Slot } from "./furniture-kit";
export type { PieceKind } from "./furniture-pieces";
export type Facing = "+x" | "-x" | "+z" | "-z";

const cache = new Map<string, Partial<Record<Slot, BufferGeometry>>>();
/** merged geometry per material slot for one furniture piece, in its prop box's local frame (base at y=0) */
export function furnitureGeometry(kind: PieceKind, w: number, h: number, d: number, face: Facing) {
  const key = `${kind}|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${face}`;
  let out = cache.get(key);
  if (out) return out;
  const sideways = face === "+x" || face === "-x", seed = Math.round((w * 13 + d * 7 + h * 3) * 10), k = kit(seed);
  BUILD[kind](k, sideways ? d : w, h, sideways ? w : d, seed);
  cache.set(key, (out = k.finish({ "+z": 0, "+x": Math.PI / 2, "-z": Math.PI, "-x": -Math.PI / 2 }[face])));
  return out;
}

/** What a block without a kind is meant to be, told by its shape and place. Undefined = leave it a block. */
export function pieceFor(b: { w: number; h: number; d: number }, color: string, glow = false): PieceKind | undefined {
  const wide = Math.max(b.w, b.d), slim = Math.min(b.w, b.d);
  if (glow) return b.h > 0.3 && b.h < 0.4 && slim > 1.2 && wide < 1.6 ? "chandelier" : b.h <= 0.3 && wide < 2 && color.startsWith("#ff") ? "coals" : undefined;
  if (b.h === 1.3 && slim === 1.5 && wide === 2.4) return "forge";
  if (b.h <= 0.05 && slim > 0.6) return "rug";
  if (b.d <= 0.06 && b.h > 1.4 && b.w > 0.8) return "banner";
  if (slim > 0.7 && wide < 0.9 && b.h > 1.9 && b.h < 2.3 && color === "#8a8f98") return "armour";
  if (slim > 0.7 && wide < 0.9 && b.h > 1 && b.h < 1.2 && color === "#3a3a3e") return "brazier";
  if (b.w === 0.6 && b.h === 0.6 && b.d === 0.6 && color === "#3a6fa8") return "globe";
}

// Vertex colour tints each board, stitch and nail; vertex alpha is its roughness, so wax, glaze, rubbed oak and
// raw end grain share one material. The glow slot shines in its own vertex colour.
const finished = (m: MeshStandardMaterial, kind: "plain" | "wood" | "glow" = "plain") => {
  m.vertexColors = true;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * vColor.a, 0.06, 1.0);");
    // old wood is never one tone: a slow second look at the photo adds stains and rubbed streaks along the grain
    if (kind === "wood") s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      float grain = dot(sampledDiffuseColor.rgb, vec3(0.3333)), slow = dot(texture2D(map, vMapUv * vec2(0.41, 0.19) + 0.37).rgb, vec3(0.3333)), mean = dot(textureLod(map, vec2(0.5), 12.0).rgb, vec3(0.3333));
      diffuseColor.rgb *= clamp(0.35 + 0.65 * grain / mean, 0.35, 1.2) * clamp(slow / mean, 0.45, 1.25);`);
    if (kind === "glow") s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;");
  };
  m.customProgramCacheKey = () => `furniture-v1-${kind}`;
  return m;
};
const materials = new Map<string, MeshStandardMaterial>();
const once = (key: string, make: () => MeshStandardMaterial) => {
  let m = materials.get(key);
  if (!m) materials.set(key, (m = make()));
  return m;
};
/** the photo's own mean colour is divided out, so a stain comes out as the colour the layout asks for */
const stain = (color: string, mean: string, fade: number) => {
  const c = new Color(color), m = new Color(mean), grey = (c.r + c.g + c.b) / 3;
  c.lerp(new Color(grey, grey, grey), fade);
  return new Color(c.r / m.r, c.g / m.g, c.b / m.b);
};
const OAK = "#8a623f";
/** materials for a piece: wood takes the prop colour as its stain, fabric takes it as its dye */
export function furnitureMaterial(slot: Slot, color: string, kind: PieceKind): MeshStandardMaterial {
  const dyed = kind === "bed" || kind === "bunk" || kind === "sofa" || kind === "throne" || kind === "banner";
  switch (slot) {
    case "wood": case "dark": {
      const own = dyed || kind === "column" || kind === "fireplace" || kind === "anvil" || kind === "armour" || kind === "globe" || kind === "stove" ? OAK : color;
      return once(`wood|${own}`, () => finished(new MeshStandardMaterial({ map: getTexture("oak"), normalMap: getNormal("oak"), normalScale: new Vector2(1.5, 1.5), color: stain(own, "#c4a57b", kind === "chest" ? 0.7 : 0.14).multiply(new Color(1.04, 1.06, 0.96)), roughness: 1 }), "wood"));
    }
    case "fabric": return once(`fabric|${color}`, () => finished(new MeshStandardMaterial({ map: getTexture("canvas"), normalMap: getNormal("canvas"), normalScale: new Vector2(1.8, 1.8), color: stain(dyed ? color : "#7a2f2a", "#e2dac6", 0.55).multiplyScalar(0.85), roughness: 1 })));
    case "linen": return once("linen", () => finished(new MeshStandardMaterial({ map: getTexture("canvas"), normalMap: getNormal("canvas"), normalScale: new Vector2(1.3, 1.3), color: stain("#d8cdb6", "#e2dac6", 0), roughness: 1 })));
    case "straw": return once("straw", () => finished(new MeshStandardMaterial({ map: sharedTexture("furniture-straw", strawTexture), roughness: 1 })));
    case "stone": return rubbleMaterial();
    case "metal": case "gold": return once("metal", () => finished(new MeshStandardMaterial({ normalMap: getNormal("plaster"), normalScale: new Vector2(0.35, 0.35), metalness: 0.85, roughness: 1 })));
    case "books": return once(kind === "rug" ? `rug|${color}` : "books", () => finished(new MeshStandardMaterial({ map: sharedTexture("furniture-atlas", bookAtlas), color: kind === "rug" ? stain(color, "#a9a498", 0.45).multiplyScalar(0.8) : "#ffffff", roughness: 1 })));
    case "glow": return once("glow", () => finished(new MeshStandardMaterial({ color: "#000000", emissive: "#ffffff", emissiveIntensity: 1.3, roughness: 1 }), "glow"));
  }
}
