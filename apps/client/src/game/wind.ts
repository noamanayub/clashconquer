import { DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshDepthMaterial, MeshStandardMaterial, RGBAFormat, RepeatWrapping, Vector2, Color, type Material, type Texture, type WebGLProgramParametersWithUniforms } from "three";
import { bakeNoise, NOISE_SIZE } from "./noise";

/** seconds of wind; frozen when the player asks for reduced motion */
export const foliageWindTime = { value: 0 };

let noise: DataTexture | null = null;
/** tileable noise shared by clouds and water. R: fbm, G: billows, BA: slope of R */
export function noiseTexture() {
  if (noise) return noise;
  noise = new DataTexture(bakeNoise(), NOISE_SIZE, NOISE_SIZE, RGBAFormat);
  noise.wrapS = noise.wrapT = RepeatWrapping;
  noise.magFilter = LinearFilter;
  noise.minFilter = LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.anisotropy = 4;
  noise.needsUpdate = true;
  return noise;
}

// One wind for everything: gusts travel across the world along WIND, so grass, crowns, flags and
// awnings along the path answer the same gust one after another.
export const WIND_GLSL = `
  uniform float uWind;
  const vec3 WIND = vec3(0.864, 0.0, 0.503);
  float windGust(vec2 xz) {
    float f = dot(xz, WIND.xz);
    return 0.3 + 0.7 * smoothstep(-0.5, 1.1, sin(f * 0.075 - uWind * 0.62) + 0.55 * sin(f * 0.19 - uWind * 1.07 + xz.x * 0.06));
  }`;

const FOLIAGE_VERTEX = (flutter: boolean) => `#include <begin_vertex>
  #ifdef USE_INSTANCING
    mat4 plant = modelMatrix * instanceMatrix;
  #else
    mat4 plant = modelMatrix;
  #endif
  vec3 leafWorld = (plant * vec4(transformed, 1.0)).xyz;
  // the wind blows one way for every tree, however each one is turned
  vec3 downwind = normalize(transpose(mat3(plant)) * WIND);
  float gust = windGust(leafWorld.xz);
  float high = smoothstep(2.2, 7.5, transformed.y);
  float treePhase = plant[3].x * 0.7 + plant[3].z * 0.45;
  float sway = gust * 0.17 + sin(uWind * 1.25 + treePhase) * 0.075 * gust + sin(uWind * 2.3 + treePhase + transformed.x * 0.9 + transformed.y * 0.6) * 0.04;
  transformed += downwind * sway * high;
  transformed.y += sin(uWind * 1.9 + transformed.x * 1.3 - transformed.z * 1.1 + treePhase) * 0.045 * high * gust;
  ${flutter ? `// each leaf cluster trembles about its own centre
  float card = dot(normal, vec3(37.0, 53.0, 71.0));
  transformed += normal * (uv.x + uv.y - 1.0) * sin(uWind * (4.5 + fract(card) * 3.5) + card) * 0.13 * gust;` : ""}`;

function foliageWind(shader: WebGLProgramParametersWithUniforms, flutter: boolean) {
  shader.uniforms.uWind = foliageWindTime;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${WIND_GLSL}`)
    .replace("#include <begin_vertex>", FOLIAGE_VERTEX(flutter));
}
/** gusty sway for a plant material; `flutter` needs leaf cards with uv and one normal per card */
export function applyFoliageWind(material: Material, flutter = false, extend?: (shader: WebGLProgramParametersWithUniforms) => void) {
  material.onBeforeCompile = (shader) => {
    foliageWind(shader, flutter);
    extend?.(shader);
  };
  material.customProgramCacheKey = () => `foliage-wind-v3-${flutter}-${!!extend}`;
  return material;
}
/** depth pass that moves with the leaves, so the dappled shade under a tree shifts too */
export function leafDepthMaterial(map: Texture) {
  return applyFoliageWind(new MeshDepthMaterial({ map, alphaTest: 0.5, side: DoubleSide }), true) as MeshDepthMaterial;
}

export type ClothKind = "flag" | "canopy" | "valance";
// offset from the flat sheet at `u` (0..1 across, 0..1 up)
const CLOTH: Record<ClothKind, string> = {
  // held along u.x = 0, streaming when it gusts and drooping when it drops
  flag: `float w = u.x;
    float a = uWind * 7.5 + phase;
    float z = (sin(u.x * 7.5 - a + u.y * 1.3) * 0.13 + sin(u.x * 13.0 - a * 1.6 - u.y * 2.0) * 0.045) * uSize.x * w * (0.45 + 0.75 * gust);
    return vec3(-0.07 * w * w * uSize.x, -(1.0 - gust) * 0.38 * w * w * uSize.x, z);`,
  // tied at every edge, sagging between and lifted by gusts
  canopy: `float belly = 16.0 * u.x * (1.0 - u.x) * u.y * (1.0 - u.y);
    float lift = sin(uWind * 1.7 + phase) * 0.05 * gust + sin(u.x * 9.0 - uWind * 4.0 + phase) * 0.018 * gust;
    return vec3(0.0, 0.0, (lift - 0.1) * belly);`,
  // hangs from u.y = 1
  valance: `float w = 1.0 - u.y;
    return vec3(0.0, 0.0, (sin(u.x * 16.0 - uWind * 5.0 + phase) * 0.055 + 0.05 * gust) * w * (0.4 + gust));`,
};
const clothCache = new Map<string, MeshStandardMaterial>();
/** cloth for a subdivided PlaneGeometry of this size, moved by the shared wind; `stripe` alternates 8 bands */
export function clothMaterial(kind: ClothKind, color: string, width: number, height: number, stripe?: string) {
  const key = `${kind}|${color}|${width}|${height}|${stripe}`;
  let m = clothCache.get(key);
  if (m) return m;
  m = new MeshStandardMaterial({ color, roughness: 0.92, side: DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = foliageWindTime;
    shader.uniforms.uSize = { value: new Vector2(width, height) };
    shader.uniforms.uStripe = { value: new Color(stripe ?? color) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        ${WIND_GLSL}
        uniform vec2 uSize; varying vec2 vCloth;
        vec3 clothOffset(vec2 u, float gust, float phase) { ${CLOTH[kind]} }`)
      .replace("#include <beginnormal_vertex>", `
        vec3 clothAt = modelMatrix[3].xyz;
        float clothGust = windGust(clothAt.xz), clothPhase = clothAt.x * 1.7 + clothAt.z * 2.3;
        vec3 clothBase = clothOffset(uv, clothGust, clothPhase);
        vec3 objectNormal = normalize(cross(
          vec3(0.02 * uSize.x, 0.0, 0.0) + clothOffset(uv + vec2(0.02, 0.0), clothGust, clothPhase) - clothBase,
          vec3(0.0, 0.02 * uSize.y, 0.0) + clothOffset(uv + vec2(0.0, 0.02), clothGust, clothPhase) - clothBase));`)
      .replace("#include <begin_vertex>", "vec3 transformed = position + clothBase; vCloth = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCloth; uniform vec3 uStripe; uniform vec2 uSize;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        ${stripe ? "diffuseColor.rgb = mix(diffuseColor.rgb, uStripe, step(1.0, mod(vCloth.x * 8.0, 2.0)));" : ""}
        ${kind === "valance" ? "float scallop = fract(vCloth.x * 8.0) * 2.0 - 1.0; if (vCloth.y < 0.55 * (1.0 - sqrt(1.0 - scallop * scallop))) discard;" : ""}
        // woven threads up close, fading before they can shimmer
        vec2 thread = vCloth * uSize * 260.0;
        float weave = 1.0 - smoothstep(0.6, 2.2, fwidth(thread.x) + fwidth(thread.y));
        diffuseColor.rgb *= 1.0 + 0.09 * weave * sin(thread.x) * sin(thread.y);`);
  };
  m.customProgramCacheKey = () => `cloth-v1-${kind}-${!!stripe}`;
  clothCache.set(key, m);
  return m;
}
