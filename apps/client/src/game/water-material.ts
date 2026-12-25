import { DoubleSide, MeshStandardMaterial } from "three";
import { noiseTexture } from "./wind";

export type WaterKind = "river" | "basin" | "pool";
type Time = { value: number };

const NOISE_GLSL = `uniform float uWaterTime; uniform sampler2D uNoise;
  vec4 noiseAt(vec2 p) { return texture2D(uNoise, p); }
  vec2 slopeAt(vec2 p) { return texture2D(uNoise, p).ba * 2.0 - 1.0; }`;

/** surface water in the plane's own metres. river: flows along +x; pool: round plunge pool fed at its +y side */
export function waterMaterial(time: Time, kind: WaterKind) {
  const river = kind === "river", pool = kind === "pool";
  const material = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.09, metalness: 0, envMapIntensity: 0.6, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = time;
    shader.uniforms.uNoise = { value: noiseTexture() };
    const varyings = "varying vec2 vWaterUv; varying vec2 vWaterPoint; varying vec3 vWaterTangent; varying vec3 vWaterBitangent;";
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\nuniform float uWaterTime; ${varyings}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vWaterUv = uv; vWaterPoint = position.xy;
        vWaterTangent = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        vWaterBitangent = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        ${river ? "" : "transformed.z += 0.014 * sin(position.x * 1.7 - uWaterTime * 1.4) * sin(position.y * 2.3 + uWaterTime * 0.85);"}`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${NOISE_GLSL}\n${varyings}
      // Ripples are carried downstream, faster mid-channel. Two copies half a cycle apart cross-fade
      // so the uneven current never stretches the pattern.
      vec2 carried(vec2 p, vec2 drift, float scale) {
        float a = fract(uWaterTime * 0.22), b = fract(uWaterTime * 0.22 + 0.5);
        return mix(slopeAt((p - drift * a) * scale), slopeAt((p - drift * b) * scale + 0.37), abs(a * 2.0 - 1.0));
      }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 p = vWaterPoint;
        ${pool ? "float edge = 0.5 - length(vWaterUv - 0.5) - (noiseAt(p * 0.05).r - 0.5) * 0.12;"
          : river ? "float edge = min(vWaterUv.y, 1.0 - vWaterUv.y);"
          : "float edge = min(min(vWaterUv.x, 1.0 - vWaterUv.x), min(vWaterUv.y, 1.0 - vWaterUv.y));"}
        float depth = smoothstep(0.03, 0.34, edge);
        vec2 stream = ${river ? "vec2(p.x - uWaterTime * 0.85, p.y)" : "p + vec2(uWaterTime * 0.08, -uWaterTime * 0.05)"};
        float lace = noiseAt(stream * vec2(${river ? "0.09, 0.31" : "0.21, 0.23"})).g * 0.6 + noiseAt(stream * vec2(${river ? "0.23, 0.6" : "0.52, 0.5"}) + 0.4).r * 0.4;
        // light gathers into moving threads on a shallow bed
        // Snell: sight bends toward the bed on entry, then the ripples shake where it lands
        vec3 toEye = normalize(vViewPosition);
        vec2 slant = vec2(dot(toEye, vWaterTangent), dot(toEye, vWaterBitangent)) / 1.33;
        float deep = 0.12 + depth * 0.9;
        vec2 bed = p - slant / sqrt(1.0 - dot(slant, slant)) * deep + slopeAt(stream * 0.21) * 0.16 * deep;
        float pebble = noiseAt(bed * 0.33).g * 0.65 + noiseAt(bed * 0.9 + 0.2).g * 0.35;
        float caustic = pow(max(0.0, 1.0 - abs(noiseAt(bed * 0.16 + uWaterTime * 0.013).r - noiseAt(bed * 0.19 - uWaterTime * 0.017).r) * 2.0), 14.0);
        diffuseColor.rgb = mix(${river || pool ? "vec3(0.105, 0.155, 0.095), vec3(0.012, 0.05, 0.047)" : "vec3(0.11, 0.3, 0.29), vec3(0.03, 0.15, 0.16)"}, depth);
        // water drinks the red first, so deeper stones turn green
        diffuseColor.rgb += vec3(0.15, 0.14, 0.1) * smoothstep(0.25, 0.8, pebble) * exp(-deep * vec3(3.4, 1.9, 2.1));
        diffuseColor.rgb += vec3(0.1, 0.15, 0.1) * caustic * (1.0 - depth * 0.75);
        float foam = smoothstep(0.075, 0.0, edge) * smoothstep(0.55, 0.8, lace) * 0.7;
        ${river ? "foam += smoothstep(0.76, 0.92, lace) * 0.14;" : ""}
        ${pool ? "float inflow = length((p - vec2(0.0, 2.2)) * vec2(0.55, 1.0)); foam = max(foam, smoothstep(2.1, 0.3, inflow + (0.5 - lace) * 1.5));" : ""}
        foam = clamp(foam, 0.0, 0.92);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.87, 0.86), foam);
        // looking down you see the bed; at a glancing angle only the surface
        float glance = pow(1.0 - clamp(dot(normalize(vViewPosition), normalize(vNormal)), 0.0, 1.0), 4.0);
        diffuseColor.a = max(mix(mix(0.6, 0.94, depth), 1.0, glance), foam)${pool ? " * smoothstep(0.0, 0.035, edge)" : ""};`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, foam);")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        // distant ripples are smaller than a pixel: flatten them rather than let them glitter
        float calm = 1.0 / (1.0 + length(vViewPosition) * 0.035);
        ${river ? `vec2 drift = vec2(1.4 + 3.4 * depth, 0.0);
        vec2 slope = carried(p, drift, 0.085) * 0.85 + carried(p, drift * 1.25, 0.24) * 0.6 + slopeAt(p * 0.05 + uWaterTime * vec2(-0.012, 0.009)) * 0.4;`
        : `vec2 slope = slopeAt(p * 0.12 + uWaterTime * vec2(0.021, 0.013)) * 0.6 + slopeAt(p * 0.27 - uWaterTime * vec2(0.029, 0.018)) * 0.5;
        // rings running out from where the water lands
        vec2 from = p - vec2(0.0, ${pool ? "2.2" : "0.0"}); float ring = length(from) + 0.001;
        slope += from / ring * sin(ring * 8.5 - uWaterTime * 6.0) * 0.28 / (1.0 + ring * 0.6);`}
        normal = normalize(normal - (vWaterTangent * slope.x + vWaterBitangent * slope.y) * ${river ? "0.34" : "0.3"} * calm);`);
  };
  material.customProgramCacheKey = () => `water-v4-${kind}`;
  return material;
}

/** falling sheet: uv.x across, uv.y metres fallen. Torn into strands at the sides and toward the bottom */
export function waterfallMaterial(time: Time, height: number) {
  const material = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.28, transparent: true, depthWrite: false, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = time;
    shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vFall;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFall = uv;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${NOISE_GLSL}\nvarying vec2 vFall;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float fallen = clamp(vFall.y / ${height.toFixed(2)}, 0.0, 1.0);
        // falling water speeds up, so the pattern stretches on the way down
        float run = sqrt(vFall.y + 0.6) * 1.9;
        float broad = noiseAt(vec2(vFall.x * 0.55, run * 0.11 - uWaterTime * 0.36)).r;
        float strand = noiseAt(vec2(vFall.x * 1.9 + 0.31, run * 0.07 - uWaterTime * 0.52)).g;
        float fine = noiseAt(vec2(vFall.x * 4.6 + 0.7, run * 0.16 - uWaterTime * 0.8)).r;
        float body = broad * 0.4 + strand * 0.34 + fine * 0.26;
        float side = min(vFall.x, 1.0 - vFall.x) * 2.0;
        float white = smoothstep(0.4, 0.72, body + fallen * 0.12);
        diffuseColor.rgb = mix(vec3(0.09, 0.22, 0.24), vec3(0.72, 0.81, 0.83), white);
        diffuseColor.a = smoothstep(0.02, 0.4, side + (body - 0.5) * 0.9) * mix(0.5, 0.92, white) * smoothstep(0.0, 0.5, vFall.y + 0.12);`);
  };
  material.customProgramCacheKey = () => `waterfall-v1-${height}`;
  return material;
}

/** thin arcs of fountain water: beads run along the tube (uv.x) from nozzle to pool */
export function jetMaterial(time: Time) {
  const material = new MeshStandardMaterial({ color: "#e4f3f2", roughness: 0.1, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = time;
    shader.uniforms.uNoise = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float uWaterTime; varying vec2 vJet;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vJet = vec2(uv.x, position.x * 0.13 + position.z * 0.29);
        transformed += normal * (0.012 * sin(uv.x * 46.0 - uWaterTime * 15.0) + uv.x * 0.022);`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${NOISE_GLSL}\nvarying vec2 vJet;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float bead = noiseAt(vec2(vJet.x * 1.3 - uWaterTime * 0.9, vJet.y)).r;
        diffuseColor.a = mix(0.72, smoothstep(0.4, 0.62, bead) * 0.8, smoothstep(0.25, 0.9, vJet.x));`);
  };
  material.customProgramCacheKey = () => "jet-v1";
  return material;
}
