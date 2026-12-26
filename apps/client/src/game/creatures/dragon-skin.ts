// What a dragon is covered in: one small texture of overlapping scales, one of veined wing skin, and the shaders that colour them.
import { Color, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, RGBAFormat, ShaderMaterial, AdditiveBlending, Vector2, Vector4 } from "three";
import { noiseTexture } from "../wind";
import { hash, N, pack } from "./dragon-pixels";

function texture(pixels: Uint8Array<ArrayBuffer>, n: number) {
  const t = new DataTexture(pixels, n, n, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
let scales: DataTexture | null = null, veins: DataTexture | null = null;
export const setScales = (pixels: Uint8Array<ArrayBuffer>) => { scales = texture(pixels, N); };

/** One bay of wing skin, from the wrist (below) to its free edge: veins that branch as they go, and fine creases across them. */
function veinTexture() {
  if (veins) return veins;
  const n = 256, c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true })!;
  c.width = c.height = n;
  g.fillStyle = "#000"; g.fillRect(0, 0, n, n);
  g.strokeStyle = "#fff"; g.lineCap = "round";
  let seed = 1;
  const rnd = () => hash(seed++, 3), grow = (x: number, y: number, turn: number, width: number) => {
    while (y < n + 8 && x > -8 && x < n + 8 && width > 0.35) {
      const nx = x + Math.sin(turn) * 9, ny = y + Math.cos(turn) * 9;
      g.lineWidth = width; g.globalAlpha = Math.min(1, 0.3 + width * 0.3);
      g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
      x = nx; y = ny; turn += (rnd() - 0.5) * 0.5 - turn * 0.06; width *= 0.965;
      if (rnd() < 0.17) grow(x, y, turn + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5), width * 0.62);
    }
  };
  for (const x of [0, n]) for (let i = 0; i < 6; i++) grow(x, 14 + i * 40, x ? -0.8 : 0.8, 2.6 - i * 0.2);
  for (const x of [88, 168]) grow(x, 0, 0, 2.4);
  const px = g.getImageData(0, 0, n, n).data, h = new Float32Array(n * n), vein = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, u = (x / n) * Math.PI * 2, v = (y / n) * Math.PI * 2;
    vein[i] = px[i * 4]! / 255;
    h[i] = 0.4 + 0.3 * vein[i]! + 0.1 * Math.sin(v * 13 + Math.sin(u * 2) * 1.6 + Math.sin(u * 5 + v) * 0.6) + 0.06 * Math.sin(u * 9 + Math.sin(v * 3));
  }
  return (veins = texture(pack(h, vein, n, 3), n));
}

export interface Coat { back: string; flank: string; belly: string; mark: string; horn: string; web: string; glow: string; eye: string; /** bands round the body, blotches, a dark mask of the back, old scars: each 0..1 */ pattern: readonly [number, number, number, number]; shine: number }

/** The skin of one dragon. All of them share one program; the caller disposes it. */
export function hideMaterial(coat: Coat) {
  const m = new MeshStandardMaterial({ roughness: 1, normalMap: scales, normalScale: new Vector2(1.25, 1.25) }), own = { uBack: new Color(coat.back), uFlank: new Color(coat.flank), uBelly: new Color(coat.belly), uMark: new Color(coat.mark), uPattern: new Vector4(...coat.pattern), uShine: coat.shine };
  m.onBeforeCompile = (s) => {
    for (const [name, value] of Object.entries(own)) s.uniforms[name] = { value };
    s.uniforms.uNoise = { value: noiseTexture() };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 tone;\nvarying vec4 vTone;\nvarying vec3 vRest;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvTone = tone;\nvRest = position;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec4 vTone;\nvarying vec3 vRest;\nuniform vec3 uBack, uFlank, uBelly, uMark;\nuniform vec4 uPattern;\nuniform float uShine;\nuniform sampler2D uNoise;")
      .replace("#include <color_fragment>", `
        vec4 scale = texture2D(normalMap, vNormalMapUv), cloud = texture2D(uNoise, vRest.zy * 0.21 + vRest.x * 0.13), grit = texture2D(uNoise, vRest.zy * 1.7 + vRest.x * 1.1);
        // every scale takes one side of a colour border, so patterns end in scales and not in a blur
        float own = scale.a - 0.5, down = vTone.x + own * mix(0.1, 0.02, smoothstep(0.7, 0.8, vTone.x)) + (cloud.r - 0.5) * 0.24;
        vec3 skin = mix(uBack, uFlank, smoothstep(0.1, 0.44, down));
        float band = smoothstep(0.15, 0.75, sin(vRest.z * 7.5 + vRest.y * 2.5 + (cloud.g - 0.5) * 5.0) + own * 0.7) * smoothstep(0.78, 0.4, down) * uPattern.x;
        float blot = smoothstep(0.6, 0.67, cloud.g + own * 0.1) * smoothstep(0.8, 0.5, down) * uPattern.y;
        float mask = smoothstep(0.34, 0.16, down) * uPattern.z;
        skin = mix(skin, uMark, max(max(band, blot), mask));
        skin = mix(skin, uBelly, smoothstep(0.6, 0.86, down));
        skin *= 0.78 + 0.44 * scale.a;
        // soot in the seams, dust where feet and belly meet the ground, worn pale tips
        float raised = smoothstep(0.35, 0.85, scale.b), dust = smoothstep(0.5, 0.95, vTone.w + (grit.r - 0.5) * 0.7);
        skin *= 0.22 + 0.78 * smoothstep(0.12, 0.55, scale.b);
        skin = mix(skin, skin * 1.35 + 0.012, raised * smoothstep(0.45, 0.7, grit.g) * 0.7);
        skin = mix(skin, vec3(0.13, 0.095, 0.07) * (0.6 + 0.6 * grit.r), dust * 0.55);
        // healed cuts, raked in threes
        vec2 rake = vec2(vRest.z * 0.86 + vRest.y * 0.5, vRest.y * 0.86 - vRest.z * 0.5), cell = floor(rake * vec2(1.15, 1.7)), at = fract(rake * vec2(1.15, 1.7)) - 0.5;
        float pick = fract(sin(dot(cell, vec2(12.99, 78.23)) + step(0.0, vRest.x) * 3.1) * 43758.5), lines = abs(fract((at.y + at.x * 0.12 + (cloud.r - 0.5) * 0.3) * 6.0) - 0.5);
        float scar = smoothstep(0.1, 0.03, lines) * smoothstep(0.42, 0.25, abs(at.x)) * step(abs(at.y), 0.25) * step(1.0 - uPattern.w * 0.5, pick) * smoothstep(0.75, 0.55, down) * smoothstep(0.35, 0.5, grit.r);
        skin = mix(skin, uBelly * 0.8 + vec3(0.1, 0.03, 0.02), scar * 0.75);
        // gums, tongue and palate
        vec3 flesh = vec3(0.24, 0.035, 0.03) * (0.6 + 0.8 * grit.r);
        diffuseColor.rgb = mix(skin, flesh, vTone.z) * vTone.y;`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(mix(0.92, uShine, raised * (0.55 + 0.45 * grit.g)), 0.95, dust * 0.7);\nroughnessFactor = mix(roughnessFactor + scar * 0.1, 0.32, vTone.z);")
      .replace("#include <normal_fragment_maps>", `
        vec3 mapN = vec3((scale.xy * 2.0 - 1.0) * normalScale * (1.0 - 0.85 * vTone.z) * (1.0 - 0.7 * scar), 1.0);
        mapN.xy += (grit.ba - 0.5) * 0.35;
        normal = normalize(tbn * mapN);`)
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n// little light finds its way into folds and between scales\nreflectedLight.indirectDiffuse *= vTone.y; reflectedLight.indirectSpecular *= vTone.y * raised; reflectedLight.directSpecular *= 0.3 + 0.7 * raised;");
  };
  m.customProgramCacheKey = () => "dragon-hide-v1";
  return m;
}

/** Wing skin: thin enough that a low sun behind it shows every vein. `age` tears it. */
export function webMaterial(coat: Coat, age: number) {
  const m = new MeshStandardMaterial({ color: coat.web, roughness: 0.62, side: DoubleSide, normalMap: veinTexture(), normalScale: new Vector2(0.7, 0.7) }), own = { uAge: age, uGlow: new Color(coat.glow) };
  m.onBeforeCompile = (s) => {
    for (const [name, value] of Object.entries(own)) s.uniforms[name] = { value };
    s.uniforms.uNoise = { value: noiseTexture() };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 tone;\nvarying vec4 vTone;\nvarying vec2 vWeb;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvTone = tone;\nvWeb = uv;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec4 vTone;\nvarying vec2 vWeb;\nuniform float uAge;\nuniform vec3 uGlow;\nuniform sampler2D uNoise;")
      .replace("#include <color_fragment>", `
        vec4 skinned = texture2D(normalMap, vNormalMapUv), cloud = texture2D(uNoise, vWeb * vec2(0.31, 0.42)), fine = texture2D(uNoise, vWeb * vec2(0.9, 1.1));
        // a ragged free edge, a few slits running in from it, and old holes
        float edge = vWeb.y + (fine.r - 0.5) * 0.14 * (0.4 + uAge) * vTone.x, slit = smoothstep(0.47, 0.5, abs(fract(vWeb.x * 2.0 + 0.27 + (fine.r - 0.5) * 0.1) - 0.5)) * step(0.56, cloud.g + uAge * 0.08);
        if (edge > 0.985 || (slit > 0.6 && edge > 0.95 - 0.2 * uAge * cloud.r) || (vTone.x > 0.4 && vWeb.y > 0.3 && fine.r < 0.2 + 0.02 * uAge)) discard;
        float thick = max(skinned.a * 0.85, smoothstep(0.25, 0.0, vTone.x) * 0.8);
        diffuseColor.rgb *= (0.55 + 0.7 * cloud.r) * (1.0 - 0.45 * skinned.a) * (0.75 + 0.35 * fine.r);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45, smoothstep(0.75, 1.0, edge));`)
      .replace("#include <normal_fragment_maps>", "vec3 mapN = vec3((skinned.xy * 2.0 - 1.0) * normalScale, 1.0);\nnormal = normalize(tbn * mapN);")
      .replace("#include <opaque_fragment>", `#if NUM_DIR_LIGHTS > 0
        float behind = max(0.0, dot(-normal, directionalLights[0].direction)), into = pow(max(0.0, dot(-geometryViewDir, directionalLights[0].direction)), 6.0);
        outgoingLight += (diffuseColor.rgb * 1.3 + uGlow * 0.02) * vec3(1.0, 0.6, 0.38) * directionalLights[0].color * behind * (0.22 + 0.5 * into) * (1.0 - 0.8 * thick);
        #endif
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "dragon-web-v1";
  return m;
}

/** Horn, claw and tooth; vertex colours run from the dark root to the worn point. */
export const hornMaterial = (coat: Coat) => new MeshStandardMaterial({ color: coat.horn, vertexColors: true, roughness: 0.42 });

/** A wet eye with a slit pupil. uv is the place on the disc of the eye, -1..1. */
export function eyeMaterial(coat: Coat) {
  const m = new MeshStandardMaterial({ color: coat.eye, roughness: 0.06 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vEye;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvEye = uv;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vEye;").replace("#include <color_fragment>", `
        float ring = length(vEye), ray = atan(vEye.y, vEye.x), slit = smoothstep(0.02, 0.07, abs(vEye.x) - 0.13 * sqrt(max(0.0, 1.0 - vEye.y * vEye.y * 2.4)));
        vec3 iris = diffuseColor.rgb * (0.55 + 0.45 * sin(ray * 23.0 + sin(ray * 7.0) * 2.0)) * mix(1.4, 0.35, smoothstep(0.15, 0.72, ring));
        diffuseColor.rgb = mix(iris, vec3(0.02, 0.012, 0.01), smoothstep(0.66, 0.78, ring)) * slit;`)
      // a little light comes back out of it, as from a cat's
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * 0.55;");
  };
  m.customProgramCacheKey = () => "dragon-eye-v1";
  return m;
}

/** The jet of fire: tongues racing out of the mouth, white-hot at the root and torn at the end. uv.y runs along it. */
export const fireMaterial = () => new ShaderMaterial({
  transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uFire: { value: 0 }, uNoise: { value: noiseTexture() } },
  vertexShader: "varying vec2 vAt; varying float vFace; void main() { vAt = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vFace = abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz))); gl_Position = projectionMatrix * p; }",
  fragmentShader: `uniform float uTime, uFire; uniform sampler2D uNoise; varying vec2 vAt; varying float vFace;
    void main() {
      float a = texture2D(uNoise, vec2(vAt.x * 2.0, vAt.y * 0.7 - uTime * 1.9)).r, b = texture2D(uNoise, vec2(vAt.x * 3.0 + 0.4, vAt.y * 1.3 - uTime * 3.1)).g;
      float tongue = a * 0.6 + b * 0.5, root = smoothstep(0.22, 0.0, vAt.y), body = max(smoothstep(0.2 + vAt.y * 0.45, 0.62 + vAt.y * 0.4, tongue), root * 0.8) * smoothstep(0.05, 0.85, vFace) * smoothstep(1.0, 0.6, vAt.y) * uFire, hot = body * smoothstep(0.75, 0.0, vAt.y);
      gl_FragColor = vec4(mix(vec3(0.9, 0.12, 0.01), vec3(1.0, 0.62, 0.22), hot) * body * (0.7 + 1.5 * hot), 1.0);
    }`,
});
