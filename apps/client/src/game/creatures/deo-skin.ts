// Burnt basalt with fire far down in its cracks, the horn and bronze he wears, and his burning eyes.
import { Color, MeshStandardMaterial } from "three";
import { getNormal, getTexture } from "../materials";
import { noiseTexture } from "../wind";

export interface DeoLook { stone: string; ash: number; ember: string; horn: string }

/** One giant's skin; all of them share one program. `heat` is 0 when he is cold, 1 at rest, 3 in a rage. The caller disposes it. */
export function stoneMaterial(heat: { value: number }, look: DeoLook) {
  const m = new MeshStandardMaterial({ color: look.stone, roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uHeat: heat, uNoise: { value: noiseTexture() }, uRock: { value: getTexture("rock") }, uRockN: { value: getNormal("rock") }, uAsh: { value: look.ash }, uEmber: { value: new Color(look.ember) }, uHorn: { value: new Color(look.horn) } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 tone;\nvarying vec4 vTone;\nvarying vec3 vRest, vFacing, vAxisX, vAxisY;")
      // stone does not bend: one bone turns the whole boulder, and the grain with it
      .replace("#include <defaultnormal_vertex>", `#include <defaultnormal_vertex>
        vFacing = normal; vRest = position; vTone = tone;
        mat3 turned = normalMatrix * mat3(skinMatrix);
        vAxisX = turned[0]; vAxisY = turned[1];`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec4 vTone;\nvarying vec3 vRest, vFacing, vAxisX, vAxisY;\nuniform float uHeat, uAsh;\nuniform vec3 uEmber, uHorn;\nuniform sampler2D uNoise, uRock, uRockN;")
      .replace("#include <color_fragment>", `
        vec3 side = pow(abs(normalize(vFacing)), vec3(6.0)); side /= side.x + side.y + side.z;
        vec3 at = vRest * 0.85;
        vec3 grain = texture2D(uRock, at.zy).rgb * side.x + texture2D(uRock, at.xz).rgb * side.y + texture2D(uRock, at.xy).rgb * side.z;
        vec4 cloud = texture2D(uNoise, vRest.xy * 0.31 + vRest.z * 0.23), fine = texture2D(uNoise, vRest.zy * 1.3 + vRest.x * 0.9);
        float isHorn = step(0.5, vTone.w) * step(vTone.w, 1.5), isBronze = step(1.5, vTone.w) * step(vTone.w, 2.5), isCloth = step(2.5, vTone.w), isRock = 1.0 - isHorn - isBronze - isCloth;
        // metres to the nearest crack, broken up so that it never runs like a drawn line
        float far = vTone.x * 0.16 + (fine.r - 0.5) * 0.022, light = dot(grain, vec3(0.4));
        vec3 rock = diffuseColor.rgb * (0.35 + 1.3 * light) * (0.75 + 0.5 * cloud.r);
        // freshly chipped edges are paler; the depths are sooty
        rock *= 1.0 + 0.75 * smoothstep(0.03, 0.045, far) * smoothstep(0.085, 0.05, far) * smoothstep(0.4, 0.65, fine.g);
        rock *= mix(0.16, 1.0, smoothstep(0.0, 0.045, far));
        vec3 hornColor = uHorn * mix(vec3(0.16, 0.13, 0.12), vec3(1.0), smoothstep(0.05, 0.9, vTone.z)) * (0.7 + 0.5 * fine.r);
        vec3 bronze = mix(vec3(0.42, 0.23, 0.09), vec3(0.09, 0.13, 0.1), smoothstep(0.5, 0.68, fine.r + cloud.g * 0.15));
        vec3 rag = vec3(0.09, 0.025, 0.02) * (0.5 + 0.9 * fine.r) * smoothstep(-0.05, 0.4, vTone.x);
        diffuseColor.rgb = (rock * isRock + hornColor * isHorn + bronze * isBronze + rag * isCloth) * vTone.y;`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = isRock * mix(0.92, 0.6, smoothstep(0.35, 0.7, light)) + isHorn * 0.42 + isBronze * (0.34 + 0.4 * fine.r) + isCloth;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = isBronze * 0.9;")
      .replace("#include <normal_fragment_maps>", `
        vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        // split stone has flat faces; bronze is hammered, horn is smooth
        normal = normalize(mix(normal, facet, 0.75 * isRock));
        vec2 nx = texture2D(uRockN, at.zy).xy - 0.5, ny = texture2D(uRockN, at.xz).xy - 0.5, nz = texture2D(uRockN, at.xy).xy - 0.5;
        vec3 dent = vec3(0.0, nx.y, nx.x) * side.x + vec3(ny.x, 0.0, ny.y) * side.y + vec3(nz.xy, 0.0) * side.z, ax = normalize(vAxisX), ay = normalize(vAxisY);
        normal = normalize(normal + (ax * dent.x + ay * dent.y + cross(ax, ay) * dent.z) * (2.4 * isRock + 0.5 * isHorn + 0.7 * isBronze + 0.4 * isCloth));
        // ash settles wherever he is level enough to hold it
        float level = dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), ash = smoothstep(0.5, 0.95, level + (cloud.r - 0.5) * 0.9 + (fine.r - 0.5) * 0.5) * uAsh * smoothstep(0.02, 0.06, far) * (isRock + 0.4 * isHorn);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.25, 0.235) * (0.7 + 0.5 * fine.r) * vTone.y, ash * 0.8);
        roughnessFactor = mix(roughnessFactor, 1.0, ash);`)
      .replace("#include <emissivemap_fragment>", `
        // rage makes him redder, not whiter
        // hottest where he is deepest open: chest, hands and mouth; elsewhere most cracks have gone cold
        float live = clamp(vTone.z * 1.35 - 0.22 + (cloud.g - 0.5) * 0.8, 0.0, 1.0) * isRock, wide = 0.009 + 0.017 * live * min(1.8, uHeat), deep = smoothstep(wide, 0.0, far) * live;
        float flow = 0.45 + 0.9 * fine.g, hot = deep * flow;
        totalEmissiveRadiance += uEmber * 1.7 * hot * hot * uHeat + vec3(1.0, 0.5, 0.15) * 2.6 * smoothstep(0.5, 1.0, hot) * min(1.0, uHeat);
        // the stone beside a live crack glows a dull red
        totalEmissiveRadiance += uEmber * 0.05 * live * live * smoothstep(0.1, 0.0, far) * uHeat;`)
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= vTone.y; reflectedLight.indirectSpecular *= vTone.y;");
  };
  m.customProgramCacheKey = () => "deo-stone-v1";
  return m;
}
