// What the hides of goblins and orcs, and their gear, are made of: a few materials and textures shared by everybody.
import { DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, Vector2 } from "three";
import { nrm, tex } from "../avatar-textures";
import { clothMaterial } from "../outfits";
import { N, paintHide, type HidePixels } from "./hide";

let hide: Record<keyof HidePixels, DataTexture> | null = null;
/** takes the pixels a worker painted; without them they are painted on first use, which takes a third of a second */
export function setHide(pixels: HidePixels) {
  const texture = (data: Uint8Array, srgb: boolean) => {
    const t = new DataTexture(data, N, N);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
    // the uv of a body counts 32 tiles a metre, meant for the pores of people
    t.repeat.setScalar(0.4);
    t.needsUpdate = true;
    return t;
  };
  return (hide ??= { colour: texture(pixels.colour, true), normal: texture(pixels.normal, false), rough: texture(pixels.rough, false) });
}

/** One creature's own skin material: the caller disposes it. Its program and textures are shared. */
export function hideMaterial(color: string, relief: number) {
  const { colour, normal, rough } = hide ?? setHide(paintHide()), m = new MeshStandardMaterial({
    color, vertexColors: true, roughness: 0.82, normalScale: new Vector2(relief, relief),
    map: colour, normalMap: normal, roughnessMap: rough,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aSkin;\nvarying vec2 vHide;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHide = aSkin;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vHide;")
      // x: grease on the nose and brow
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.36, vHide.x);")
      .replace("#include <opaque_fragment>", `#if NUM_DIR_LIGHTS > 0
        // y: how thin the flesh is; the sun shines red through an ear from behind
        float behind = max(0.0, dot(-normalize(vNormal), directionalLights[0].direction) * (gl_FrontFacing ? 1.0 : -1.0));
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.36, 0.2) * directionalLights[0].color * behind * vHide.y * 0.16;
        #endif
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "valley-hide-v1";
  return m;
}

/** what everything but the skin is made of; vertex colours say which leather, bone or hair it is */
export type Stuff = "gloss" | "cloth" | "leather" | "iron" | "fur";
let stuff: Record<Stuff, MeshStandardMaterial> | null = null;
export function stuffMaterials() {
  if (stuff) return stuff;
  const std = (extra: object) => new MeshStandardMaterial({ vertexColors: true, ...extra });
  return (stuff = {
    // eyes, teeth, claws and bone
    gloss: std({ roughness: 0.3 }),
    cloth: clothMaterial("sack", "#ffffff"),
    leather: std({ map: tex("leather"), normalMap: nrm("leather"), roughness: 0.7, side: DoubleSide }),
    iron: std({ map: tex("metal"), normalMap: nrm("metal"), normalScale: new Vector2(0.4, 0.4), color: "#626a75", roughness: 0.5, metalness: 0.62, side: DoubleSide }),
    fur: std({ roughness: 0.92, side: DoubleSide }),
  });
}
