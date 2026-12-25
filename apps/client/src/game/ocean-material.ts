import { MeshStandardMaterial } from "three";
import { noiseTexture } from "./wind";

/** Gerstner swell: heading x, heading z, steepness, wavelength in metres. Steepness must sum below 1 or crests fold over. */
export const WAVES = [
  [0.92, 0.39, 0.2, 31], [0.71, -0.7, 0.16, 17], [0.99, 0.1, 0.13, 9.5], [0.35, 0.94, 0.1, 5.3], [0.8, 0.6, 0.08, 2.9],
] as const;
const f = (n: number) => n.toFixed(5);

/** Sea height above its rest level, matching the shader (ignores the small sideways drift). */
export function waveHeight(x: number, z: number, time: number) {
  let y = 0;
  for (const [dx, dz, steep, length] of WAVES) {
    const k = 2 * Math.PI / length;
    y += steep / k * Math.sin(k * (dx * x + dz * z) - Math.sqrt(9.81 * k) * time);
  }
  return y;
}

/** Open sea for a flat, finely divided plane lying in XZ. Swell in the vertices, ripples and foam per pixel. */
export function oceanMaterial(time: { value: number }) {
  const material = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.14, metalness: 0, envMapIntensity: 0.9 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = time;
    shader.uniforms.uNoise = { value: noiseTexture() };
    const varyings = "varying vec3 vSea; varying vec3 vSwell; varying float vFold;";
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\nuniform float uWaterTime; ${varyings}`)
      .replace("#include <beginnormal_vertex>", `
        vec3 rest = (modelMatrix * vec4(position, 1.0)).xyz, swell = vec3(0.0);
        // far out a wave is smaller than the grid: let it lie flat instead of shimmering
        float calm = 1.0 - smoothstep(90.0, 320.0, distance(rest, cameraPosition));
        vec3 seaNormal = vec3(0.0, 1.0, 0.0); float fold = 0.0;
        ${WAVES.map(([dx, dz, steep, length]) => {
          const k = 2 * Math.PI / length;
          return `{ vec2 to = vec2(${f(dx)}, ${f(dz)}); float a = ${f(k)} * dot(to, rest.xz) - ${f(Math.sqrt(9.81 * k))} * uWaterTime, s = sin(a), c = cos(a);
          swell += vec3(to.x * c, s, to.y * c) * ${f(steep / k)}; seaNormal -= vec3(to.x * c, s, to.y * c) * ${f(steep)}; fold += s * ${f(steep)}; }`;
        }).join("\n")}
        swell *= calm; seaNormal = normalize(mix(vec3(0.0, 1.0, 0.0), seaNormal, calm));
        vec3 objectNormal = seaNormal;`)
      .replace("#include <begin_vertex>", "vec3 transformed = position + swell; vSea = rest; vSwell = seaNormal; vFold = fold * calm;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\nuniform float uWaterTime; uniform sampler2D uNoise; ${varyings}
      vec4 seaNoise(vec2 p){ return texture2D(uNoise, p); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float away = length(vViewPosition), fine = 1.0 / (1.0 + away * 0.02);
        vec2 p = vSea.xz;
        float lace = seaNoise(p * 0.09 + uWaterTime * 0.012).r * 0.55 + seaNoise(p * 0.31 - uWaterTime * 0.02).g * 0.45;
        // crests that fold over break into foam; old foam trails in streaks behind them
        float foam = smoothstep(0.2, 0.46, vFold) * smoothstep(0.42, 0.68, lace) + smoothstep(0.7, 0.86, lace) * 0.12 * fine;
        // thin water at the top of a wave lets the light through
        float thin = smoothstep(0.02, 0.5, vFold);
        diffuseColor.rgb = mix(vec3(0.006, 0.03, 0.045), vec3(0.02, 0.17, 0.17), thin * 0.8 + 0.1);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.85, 0.87), clamp(foam, 0.0, 0.9));`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(0.3, 0.13, fine), 0.9, clamp(foam, 0.0, 1.0));")
      .replace("#include <normal_fragment_maps>", `
        vec2 ripple = (seaNoise(p * 0.06 + uWaterTime * vec2(0.014, 0.009)).ba + seaNoise(p * 0.19 - uWaterTime * vec2(0.021, 0.027)).ba - 1.0);
        normal = normalize((viewMatrix * vec4(normalize(vSwell + vec3(ripple.x, 0.0, ripple.y) * (0.16 + 0.5 * fine)), 0.0)).xyz);`);
  };
  material.customProgramCacheKey = () => "ocean-v1";
  return material;
}
