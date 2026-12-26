import { AdditiveBlending, Color, DoubleSide, MeshStandardMaterial, ShaderMaterial, type Material } from "three";
import { sharedTexture } from "../avatar-textures";
import { furnitureMaterial } from "../furniture";
import { strawTexture } from "../furniture-atlas";
import { getNormal, getTexture, roofMaterial, worldMaterial } from "../materials";
import { foliageWindTime, WIND_GLSL } from "../wind";

// Materials only Monster Valley uses. Each is made once and shared, like those in materials.ts.
const made = new Map<string, Material>();
const once = <T extends Material>(key: string, make: () => T) => {
  let m = made.get(key) as T | undefined;
  if (!m) made.set(key, (m = make()));
  return m;
};

/** pale, smooth bark of the elven trees */
export const silverBark = () => once("silver", () => {
  const m = worldMaterial("bark", 1.7, "#ffffff", 0.3);
  m.vertexColors = true;
  m.color.setRGB(3.1, 3.7, 4.3);
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s, renderer) => {
    base.call(m, s, renderer);
    // the photo is of brown bark: keep its cracks, drop its colour
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", `diffuseColor.rgb = mix(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)) * vec3(0.98, 1.02, 0.99), diffuseColor.rgb, 0.12);
      #include <emissivemap_fragment>`);
  };
  m.customProgramCacheKey = () => "valley-silver-v1";
  return m;
});

/** Basalt and obsidian. The alpha of the corners says how hot the stone is: glowing cracks open where it is high. */
export const basaltMaterial = () => once("basalt", () => {
  const m = worldMaterial("rock", 1.9, "#ffffff", 0.75, 0.62), base = m.onBeforeCompile;
  m.vertexColors = true;
  m.onBeforeCompile = (s, renderer) => {
    base.call(m, s, renderer);
    s.uniforms.uWind = foliageWindTime;
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uWind;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        #ifdef USE_COLOR_ALPHA
          if (vColor.a > 0.05) {
            vec4 seam = texture2D(tNoise, np * 0.06), fork = texture2D(tNoise, np * 0.13 + 0.4);
            float line = min(abs(seam.r - 0.5), abs(fork.g - 0.5) * 0.8 + 0.004), open = smoothstep(0.52, 0.7, seam.b + vColor.a * 0.22);
            float crack = (1.0 - smoothstep(0.0, 0.01, line)) * open * smoothstep(0.05, 0.5, vColor.a), halo = (1.0 - smoothstep(0.0, 0.045, line)) * open * vColor.a;
            diffuseColor.rgb *= 1.0 - 0.5 * halo;
            totalEmissiveRadiance += (vec3(1.0, 0.3, 0.06) * crack * 1.5 + vec3(0.5, 0.07, 0.01) * halo * 0.35) * (0.85 + 0.15 * sin(uWind * 1.4 + vWP.y * 0.7 + vWP.x * 0.2));
          }
        #endif`);
  };
  m.customProgramCacheKey = () => "valley-basalt-v1";
  return m;
});

/** Hide, bone, horn, rope and cloth: colour and roughness come from the corners. */
export const hideMaterial = () => once("hide", () => {
  const m = new MeshStandardMaterial({ map: getTexture("plaster"), normalMap: getNormal("plaster"), vertexColors: true, side: DoubleSide, roughness: 1 });
  m.normalScale.set(1.3, 1.3);
  m.color.setRGB(1.35, 1.5, 1.75);
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * vColor.a, 0.2, 1.0);")
      // hides are stained and worn in blotches
      .replace("#include <color_fragment>", `#include <color_fragment>
        float blotch = dot(texture2D(map, vMapUv * 0.17 + 0.31).rgb, vec3(0.3333)), grain = dot(sampledDiffuseColor.rgb, vec3(0.3333)), meanTone = dot(textureLod(map, vec2(0.5), 12.0).rgb, vec3(0.3333));
        diffuseColor.rgb *= clamp(pow(blotch / meanTone, 2.4), 0.45, 1.5) * clamp(pow(grain / meanTone, 1.6), 0.4, 1.4);`);
  };
  m.customProgramCacheKey = () => "valley-hide-v1";
  return m;
});

export const thatchMaterial = () => once("thatch", () => new MeshStandardMaterial({ map: sharedTexture("furniture-straw", strawTexture), normalMap: getNormal("bark"), vertexColors: true, side: DoubleSide, roughness: 0.95 }));

/** timber stained to one colour, with the grain along every piece */
export const stainedWood = (color: string) => furnitureMaterial("wood", color, "table");
/** fine, even elven timber: the same photo with its knots and streaks held back */
export const elvenWood = () => once("elfwood", () => {
  const m = new MeshStandardMaterial({ map: getTexture("oak"), normalMap: getNormal("oak"), vertexColors: true, roughness: 0.62 });
  m.color.setRGB(0.98, 1.27, 1.8);
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      vec3 evenTone = textureLod(map, vec2(0.5), 12.0).rgb;
      diffuseColor.rgb *= mix(evenTone, max(sampledDiffuseColor.rgb, evenTone * 0.55), 0.42) / max(sampledDiffuseColor.rgb, vec3(0.02));`);
  };
  m.customProgramCacheKey = () => "valley-elfwood-v1";
  return m;
});
export const ironMaterial = () => once("iron", () => new MeshStandardMaterial({ map: getTexture("rock"), normalMap: getNormal("rock"), color: "#c9cdd4", vertexColors: true, metalness: 0.55, roughness: 0.55 }));
export const goldMaterial = () => once("gold", () => new MeshStandardMaterial({ color: "#ffcf6a", vertexColors: true, metalness: 0.72, roughness: 0.34, emissive: new Color("#6b3f08"), emissiveIntensity: 0.35 }));
export const glowMaterial = () => furnitureMaterial("glow", "#ffffff", "coals");
export const elfRoofMaterial = () => roofMaterial("shingle", "#86ab98", "#6c8a4a", ["#ffffff", "#f3f7ee", "#e8f2ee", "#fbf6ea"]);

/** Ferns, grass, brambles and leaves built from triangles: no picture to look up, both sides lit alike. */
export const plantMaterial = () => once("plant", () => plant(false));
/** the same, for a patch of tufts that travels with the camera; see gladeGrass in plants.ts */
export const meadowMaterial = () => once("meadow", () => plant(true));
export const MEADOW = { patch: 72, fade: 34, x: -210, z: -190, radius: 165 } as const;
function plant(meadow: boolean) {
  const m = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.82 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uWind = foliageWindTime;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${WIND_GLSL}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 root = (modelMatrix * instanceMatrix)[3].xyz; mat3 turned = mat3(modelMatrix * instanceMatrix);
        #else
          vec3 root = modelMatrix[3].xyz; mat3 turned = mat3(modelMatrix);
        #endif
        ${meadow ? `
          // the patch repeats every ${MEADOW.patch} m, so each tuft stays put while the camera walks through
          root.xz += floor((cameraPosition.xz - root.xz) / ${MEADOW.patch.toFixed(1)} + 0.5) * ${MEADOW.patch.toFixed(1)};
          float away = distance(root.xz, cameraPosition.xz), glade = distance(root.xz, vec2(${MEADOW.x}.0, ${MEADOW.z}.0));
          vec2 along = normalize(vec2(${MEADOW.x}.0, ${MEADOW.z}.0));
          float trail = abs(root.x * along.y - root.z * along.x);
          float drift = 0.5 + 0.5 * sin(root.x * 0.23 + 2.1 * sin(root.z * 0.17)) * sin(root.z * 0.21 + 1.7 * sin(root.x * 0.11));
          float grow = (1.0 - smoothstep(${(MEADOW.fade * 0.7).toFixed(1)}, ${MEADOW.fade.toFixed(1)}, away)) * smoothstep(12.0, 17.0, glade) * (1.0 - smoothstep(${(MEADOW.radius * 0.75).toFixed(1)}, ${MEADOW.radius.toFixed(1)}, glade))
            * smoothstep(4.5, 8.0, trail + drift * 2.0) * mix(0.55, 1.35, drift);
          transformed *= grow;` : ""}
        float lift = clamp(transformed.y, 0.0, 1.6), gust = windGust(root.xz);
        vec3 bent = turned * transformed;
        bent += WIND * (gust * 0.12 + sin(uWind * 2.1 + root.x * 0.9 + root.z * 0.7 + transformed.x * 2.0) * 0.045) * lift * lift;
        ${meadow ? "vec3 stands = root + bent;" : "transformed = inverse(turned) * bent;"}`);
    if (meadow) s.vertexShader = s.vertexShader
      .replace("#include <project_vertex>", "vec4 mvPosition = viewMatrix * vec4(stands, 1.0);\ngl_Position = projectionMatrix * mvPosition;")
      .replace("#include <worldpos_vertex>", "vec4 worldPosition = vec4(stands, 1.0);");
    // both faces of a leaf share one light
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;");
  };
  m.customProgramCacheKey = () => `valley-plant-v1-${meadow}`;
  return m;
}

/** Fire on crossed ribbons, one phase per hearth. `uv.x` runs across a ribbon and `uv.y` up it. */
export const flameMaterial = () => once("flame", () => new ShaderMaterial({
  uniforms: { uTime: foliageWindTime },
  transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false,
  vertexShader: /* glsl */ `
    varying vec2 vUv; varying float vPhase;
    void main() {
      vUv = uv; vPhase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.61;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime; varying vec2 vUv; varying float vPhase;
    float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    void main() {
      float t = uTime * 1.15 + vPhase, y = vUv.y, x = (vUv.x - 0.5) * 2.0;
      // tongues tear loose as they climb
      x += (n(vec2(vUv.x * 2.6 + vPhase, y * 2.4 - t * 2.1)) - 0.5) * 1.1 * y;
      float tongues = 0.62 + 0.38 * n(vec2(vUv.x * 5.0 + vPhase, t * 1.3));
      float width = pow(max(0.0, 1.0 - y / tongues), 0.75) * 0.8 * smoothstep(-0.12, 0.16, y);
      float torn = n(vec2(vUv.x * 7.0, y * 5.0 - t * 3.6));
      float body = smoothstep(width, width * 0.2, abs(x)) * smoothstep(0.1, 0.45, 1.0 - y / tongues + torn * 0.35 - 0.1);
      float heat = body * (1.25 - y);
      vec3 col = mix(vec3(0.75, 0.09, 0.01), vec3(1.0, 0.42, 0.06), smoothstep(0.1, 0.6, heat));
      col = mix(col, vec3(1.0, 0.66, 0.24), smoothstep(0.6, 1.1, heat));
      gl_FragColor = vec4(col * 0.62, clamp(body * 0.95, 0.0, 1.0));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}));
