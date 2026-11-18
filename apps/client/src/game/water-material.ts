import { MeshPhysicalMaterial } from "three";

export function waterMaterial(time: { value: number }, river: boolean) {
  const material = new MeshPhysicalMaterial({
    color: river ? "#246259" : "#65afa7", roughness: 0.22, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.22, envMapIntensity: 1.25,
    transparent: true, opacity: river ? 0.88 : 0.76, depthWrite: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = time;
    const declarations = "uniform float uWaterTime; varying vec2 vWaterUv; varying vec3 vWaterPoint; varying vec3 vWaterTangent; varying vec3 vWaterBitangent;";
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${declarations}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vWaterUv = uv; vWaterPoint = position;
        vWaterTangent = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        vWaterBitangent = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        transformed.z += 0.012 * sin(position.x * 1.7 - uWaterTime * 1.2) * sin(position.y * 2.3 + uWaterTime * 0.7);`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${declarations}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec2 p = vWaterPoint.xy;
        float wx = sin(p.x * 5.1 + p.y * 3.7 - uWaterTime * 1.5 + sin(p.y * 4.2 + p.x * 1.6) * 1.3)
          + 0.35 * sin(p.x * 17.0 - p.y * 11.0 + uWaterTime * 2.2);
        float wy = cos(p.x * -4.3 + p.y * 6.2 + uWaterTime * 0.9 + sin(p.x * 3.1 - p.y * 2.4) * 1.4)
          + 0.3 * sin(p.x * 11.0 + p.y * 19.0 - uWaterTime * 2.0);
        normal = normalize(normal - vWaterTangent * wx * 0.055 - vWaterBitangent * wy * 0.045);
        nonPerturbedNormal = normal;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float edge = ${river ? "min(vWaterUv.y, 1.0 - vWaterUv.y)" : "min(min(vWaterUv.x, 1.0 - vWaterUv.x), min(vWaterUv.y, 1.0 - vWaterUv.y))"};
        float ripple = sin(length(vWaterPoint.xy) * 14.0 - uWaterTime * 3.0);
        float foam = (1.0 - smoothstep(0.005, 0.045, edge)) * (0.5 + 0.5 * sin(vWaterPoint.x * 9.0 + uWaterTime));
        diffuseColor.rgb *= mix(1.35, 0.8, smoothstep(0.0, 0.25, edge));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.86, 0.81), foam * 0.65);
        ${river ? "" : "diffuseColor.rgb += max(0.0, ripple) * 0.025;"}`);
  };
  material.customProgramCacheKey = () => `water-${river ? "river" : "basin"}`;
  return material;
}
