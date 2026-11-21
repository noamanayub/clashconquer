import { MeshPhysicalMaterial } from "three";

export function waterMaterial(time: { value: number }, river: boolean) {
  const material = new MeshPhysicalMaterial({
    color: river ? "#1e635f" : "#56b5ae", roughness: 0.16, metalness: 0.04,
    clearcoat: 1, clearcoatRoughness: 0.14, envMapIntensity: 1.45,
    transparent: true, opacity: river ? 0.88 : 0.78, depthWrite: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = time;
    const declarations = "uniform float uWaterTime; varying vec2 vWaterUv; varying vec3 vWaterPoint; varying vec3 vWaterTangent; varying vec3 vWaterBitangent;";
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${declarations}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vWaterUv = uv; vWaterPoint = position;
        vWaterTangent = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        vWaterBitangent = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        transformed.z += 0.015 * sin(position.x * 1.7 - uWaterTime * 1.4) * sin(position.y * 2.3 + uWaterTime * 0.85);`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${declarations}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec2 p = vWaterPoint.xy;
        float flow = uWaterTime * ${river ? "1.65" : "1.1"};
        float wx = sin(p.x * 5.1 + p.y * 3.7 - flow + sin(p.y * 4.2 + p.x * 1.6) * 1.3)
          + 0.38 * sin(p.x * 16.0 - p.y * 11.0 + uWaterTime * 2.3);
        float wy = cos(p.x * -4.3 + p.y * 6.2 + uWaterTime * 0.95 + sin(p.x * 3.1 - p.y * 2.4) * 1.4)
          + 0.32 * sin(p.x * 11.0 + p.y * 18.0 - uWaterTime * 2.1);
        normal = normalize(normal - vWaterTangent * wx * 0.06 - vWaterBitangent * wy * 0.05);
        nonPerturbedNormal = normal;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float edge = ${river ? "min(vWaterUv.y, 1.0 - vWaterUv.y)" : "min(min(vWaterUv.x, 1.0 - vWaterUv.x), min(vWaterUv.y, 1.0 - vWaterUv.y))"};
        float depth = smoothstep(0.0, 0.32, edge);
        float caustic = sin(vWaterPoint.x * 4.5 - uWaterTime * 1.7) * cos(vWaterPoint.y * 5.2 + uWaterTime * 1.3);
        float ripple = sin(length(vWaterPoint.xy) * 14.0 - uWaterTime * 3.0);
        float foamWave = 0.5 + 0.5 * sin(vWaterPoint.x * 8.5 + uWaterTime * 1.8 + sin(vWaterPoint.y * 4.0));
        float foam = (1.0 - smoothstep(0.006, 0.055, edge)) * foamWave;
        vec3 shallowTint = vec3(0.42, 0.78, 0.72);
        vec3 deepTint = vec3(0.11, 0.34, 0.37);
        diffuseColor.rgb = mix(shallowTint, deepTint, depth);
        diffuseColor.rgb += vec3(0.06, 0.11, 0.1) * max(0.0, caustic) * (1.0 - depth * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.93, 0.9), foam * 0.72);
        ${river ? "" : "diffuseColor.rgb += max(0.0, ripple) * 0.032;"}`);
  };
  material.customProgramCacheKey = () => `water-v2-${river ? "river" : "basin"}`;
  return material;
}
