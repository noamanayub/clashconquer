import { useEffect, useMemo } from "react";
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, PlaneGeometry, RepeatWrapping } from "three";
import { WORLD_HALF } from "@clash/shared";
import { useFrame } from "@react-three/fiber";
import { getNormal, getTexture } from "../materials";
import { noiseTexture } from "../wind";
import { REGION_BY_ID, SUN_DIR, type Quality } from "./common";
import { HAZE_GLSL } from "./ValleySky";

const CRACK_SIZE = 512;
const roll = (x: number, y: number, seed: number) => {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/**
 * Broken ground seen from above, seamless on both axes. R: distance to the nearest crack of 10 large plates per side
 * (255 = half a plate), G: a tone per plate, B and A: the same for 27 small ones.
 */
export function bakeCracks(size = CRACK_SIZE) {
  const out = new Uint8Array(size * size * 4), wave = Math.PI * 2 / size;
  [10, 27].forEach((cells, layer) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      // bend the space a little, or every crack would be a ruler line
      const u = x / size * cells + 0.2 * Math.sin(wave * (y * 3 + x * 2)) + 0.035 * Math.sin(wave * (y * 23 - x * 9)),
        v = y / size * cells + 0.2 * Math.sin(wave * (x * 4 - y * 2)) + 0.035 * Math.sin(wave * (x * 25 + y * 11)), cu = Math.floor(u), cv = Math.floor(v);
      let near = 99, nx = 0, ny = 0, tone = 0, edge = 1;
      const at = (i: number, j: number) => {
        const a = (cu + i + cells) % cells, b = (cv + j + cells) % cells;
        return [cu + i + 0.1 + roll(a, b, 5 + layer) * 0.8 - u, cv + j + 0.1 + roll(a, b, 9 + layer) * 0.8 - v, roll(a, b, 13 + layer)];
      };
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const [dx, dy, id] = at(i, j), d = dx * dx + dy * dy;
        if (d < near) { near = d; nx = dx; ny = dy; tone = id; }
      }
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const [dx, dy] = at(i, j), gap = Math.hypot(dx - nx, dy - ny);
        if (gap > 1e-6) edge = Math.min(edge, ((dx + nx) * (dx - nx) + (dy + ny) * (dy - ny)) / (2 * gap));
      }
      const k = (y * size + x) * 4 + layer * 2;
      out[k] = Math.round(Math.max(0, Math.min(1, edge * 2)) * 255);
      out[k + 1] = Math.round(tone * 255);
    }
  });
  return out;
}
let cracks: DataTexture | null = null;
function crackTexture() {
  if (cracks) return cracks;
  cracks = new DataTexture(bakeCracks(), CRACK_SIZE, CRACK_SIZE);
  cracks.wrapS = cracks.wrapT = RepeatWrapping;
  cracks.magFilter = LinearFilter;
  cracks.minFilter = LinearMipmapLinearFilter;
  cracks.generateMipmaps = true;
  cracks.anisotropy = 4;
  cracks.needsUpdate = true;
  return cracks;
}

const place = (id: string) => { const { x, z } = REGION_BY_ID.get(id)!; return `vec2(${x.toFixed(1)}, ${z.toFixed(1)})`; };
const [ELF, GOBLIN, ORC, DRAGON, DEO] = ["elven_glade", "goblin_warren", "orc_stronghold", "dragon_spire", "deos_rift"].map(place);

const GROUND_COMMON = /* glsl */ `#include <common>
  varying vec3 vWP;
  uniform sampler2D tGrass, tForest, tDirt, tRock, tSand, tStone, nForest, nDirt, nRock, nSand, nStone, uNoise, tCrack;
  uniform float uTime;
  vec2 groundBend; float groundRough; vec3 groundGlow;
  vec2 gx, gy;
  const vec2 SUNWARD = normalize(vec2(${SUN_DIR.x}, ${SUN_DIR.z}));
  const mat2 TURN = mat2(0.819, 0.574, -0.574, 0.819);
  ${HAZE_GLSL}
  float grey(vec3 c) { return dot(c, vec3(0.3333)); }
  // two copies of each photo, one turned and larger, meet along wandering borders: nothing repeats in rows
  vec3 photo(sampler2D t, vec2 p, float size, float swap) {
    vec3 c = vec3(0.0);
    if (swap < 1.0) c = textureGrad(t, p / size, gx / size, gy / size).rgb * (1.0 - swap);
    if (swap > 0.0) { size *= 2.3; c += textureGrad(t, TURN * p / size, TURN * gx / size, TURN * gy / size).rgb * swap; }
    return c;
  }
  // slope of the same photo, as the x and z of a normal
  #if DETAIL
    vec2 relief(sampler2D t, vec2 p, float size, float swap) {
      vec2 b = vec2(0.0);
      if (swap < 1.0) b = (textureGrad(t, p / size, gx / size, gy / size).xy * 2.0 - 1.0) * (1.0 - swap);
      if (swap > 0.0) { size *= 2.3; b += ((textureGrad(t, TURN * p / size, TURN * gx / size, TURN * gy / size).xy * 2.0 - 1.0) * TURN) * swap; }
      return b;
    }
  #else
    // a macro, so the normal maps drop out: an unbound sampler would stop the ground from being drawn
    #define relief(t, p, size, swap) vec2(0.0)
  #endif
  vec4 plates(vec2 p, float size) { return textureGrad(tCrack, p / size, gx / size, gy / size); }
  // how the lip of a crack tilts towards the sun, from one more look a little further on
  vec2 lip(float here, float ahead) { return -SUNWARD * (ahead - here); }
  float sdSegment(vec2 p, vec2 b) { return length(p - b * clamp(dot(p, b) / dot(b, b), 0.0, 1.0)); }
  // taller layers win where two regions meet
  void lay(inout vec4 sum, inout vec3 shape, float w, float tall, vec3 c, vec2 bend, float rough) {
    float k = w * (0.35 + tall); k *= k;
    sum += vec4(c, 1.0) * k; shape += vec3(bend, rough) * k;
  }`;

const GROUND_COLOR = /* glsl */ `
  vec2 gp = vWP.xz;
  gx = dFdx(gp); gy = dFdy(gp);
  vec4 wide = texture2D(uNoise, gp * 0.0042), mid = texture2D(uNoise, gp * 0.021 + 0.3), fine = texture2D(uNoise, gp * 0.13 + 0.7);
  float swap = smoothstep(0.46, 0.54, texture2D(uNoise, gp * 0.049 + 0.1).r);
  vec2 pw = gp + (vec2(wide.r, texture2D(uNoise, gp * 0.0046 + 0.5).r) - 0.5) * 60.0 + (mid.rg - 0.5) * 18.0;
  float wElf = smoothstep(235.0, 95.0, length(pw - ${ELF})), wGob = smoothstep(235.0, 95.0, length(pw - ${GOBLIN}));
  float wOrc = smoothstep(245.0, 100.0, length(pw - ${ORC}));
  float wVol = max(smoothstep(255.0, 105.0, length(pw - ${DRAGON})), smoothstep(215.0, 90.0, length(pw - ${DEO})));
  float wGate = 1.0 - smoothstep(34.0, 62.0, length(gp) + (mid.r - 0.5) * 34.0 + (fine.r - 0.5) * 12.0);
  float dElf = length(gp - ${ELF}), dDeo = length(gp - ${DEO});
  float terrace = 1.0 - smoothstep(12.0, 16.0, dElf + (fine.r - 0.5) * 7.0);
  float trail = min(min(sdSegment(gp, ${ELF}), sdSegment(gp, ${GOBLIN})), min(sdSegment(gp, ${ORC}), min(sdSegment(gp, ${DRAGON}), sdSegment(gp, ${DEO}))));
  trail = 1.0 - smoothstep(1.7, 3.7, trail + (mid.r - 0.5) * 6.0 + (fine.r - 0.5) * 3.0);
  float drift = mix(0.78, 1.2, smoothstep(0.3, 0.7, wide.r * 0.5 + mid.r * 0.5));
  vec4 sum = vec4(0.0); vec3 shape = vec3(0.0);
  groundGlow = vec3(0.0);
  float blur = length(gx) + length(gy);

  // open ground between the regions: stony soil with thin dry grass
  float rest = max(0.12, 1.0 - max(max(wElf, wGob), max(wOrc, wVol)));
  if (rest > 0.13 || wGate > 0.0) {
    vec3 soil = photo(tForest, gp, 3.4, swap) * vec3(0.72, 0.68, 0.7);
    vec3 grit = photo(tDirt, gp, 2.4, 1.0 - swap) * vec3(0.55, 0.52, 0.52);
    vec3 straw = photo(tGrass, gp, 2.8, swap) * vec3(1.05, 0.8, 0.72);
    float bare = smoothstep(0.42, 0.56, mid.r + (grey(grit) - 0.15) * 0.5), dry = smoothstep(0.5, 0.62, wide.r * 0.5 + fine.r * 0.5 + (grey(straw) - 0.1) * 0.6);
    lay(sum, shape, rest, 0.45, mix(mix(soil, grit, bare), straw, dry * 0.75) * drift, relief(nDirt, gp, 2.4, 1.0 - swap) * mix(0.5, 1.0, bare), 0.95);
  }
  if (wElf > 0.01) {
    vec3 blades = photo(tGrass, gp, 2.6, swap), soil = photo(tForest, gp, 3.0, 1.0 - swap);
    vec3 moss = vec3(0.085, 0.165, 0.04) * (0.45 + grey(soil) * 5.0);
    float mossy = smoothstep(0.42, 0.54, mid.g * 0.6 + fine.r * 0.4 + (0.12 - grey(soil)) * 0.6), bare = smoothstep(0.55, 0.62, mid.r * 0.55 + fine.r * 0.45 + (grey(soil) - 0.1) * 0.7);
    vec3 c = mix(blades * mix(vec3(0.5, 0.78, 0.62), vec3(0.82, 1.12, 0.62), smoothstep(0.35, 0.65, mid.g * 0.6 + wide.r * 0.4)), moss, mossy * 0.8);
    c = mix(c, soil * vec3(0.72, 0.68, 0.6), bare * (1.0 - mossy));
    lay(sum, shape, wElf, 0.5, c * drift, relief(nForest, gp, 3.0, 1.0 - swap) * (0.6 + 0.9 * max(mossy, bare)), 0.94);
  }
  if (wGob > 0.01) {
    vec3 rock = photo(tRock, gp, 5.2, swap), mud = photo(tDirt, gp, 2.1, swap);
    float wet = smoothstep(0.45, 0.57, mid.r * 0.7 + fine.r * 0.3 + (0.3 - grey(rock)) * 0.35), pool = smoothstep(0.68, 0.8, wet * 0.5 + mid.g * 0.55 - (fine.r - 0.5) * 0.3);
    float lichen = smoothstep(0.5, 0.68, fine.g * 0.55 + wide.g * 0.4 + grey(rock) * 0.25) * (1.0 - wet);
    vec3 c = rock * vec3(0.4, 0.43, 0.43) * mix(vec3(1.0), vec3(1.05, 1.18, 0.5), lichen * 0.85);
    c = mix(c, mud * vec3(0.33, 0.28, 0.23) * (1.0 - pool * 0.45), wet);
    vec2 b = mix(relief(nRock, gp, 5.2, swap) * 1.5, relief(nDirt, gp, 2.1, swap) * (1.0 - pool), wet);
    lay(sum, shape, wGob, 0.3 + grey(rock) * 0.8 * (1.0 - wet), c * drift, b, mix(mix(0.9, 0.82, wet), 0.6, pool));
  }
  if (wOrc > 0.01) {
    float pan = smoothstep(0.44, 0.54, mid.r * 0.75 + wide.g * 0.25), burnt = smoothstep(0.52, 0.66, wide.r * 0.45 + mid.g * 0.3 + fine.r * 0.25);
    vec3 grit = photo(tDirt, gp, 2.2, swap) * vec3(0.6, 0.46, 0.37), clay = photo(tSand, gp, 3.3, swap) * vec3(0.42, 0.275, 0.185);
    vec4 big = plates(gp, 13.0);
    float deep = 1.0 - smoothstep(0.03, 0.16, big.r + (fine.r - 0.5) * 0.12), hair = (1.0 - smoothstep(0.02, 0.2, big.b)) * 0.55, open = max(deep, hair) * pan;
    vec4 next = plates(gp + SUNWARD * 0.05, 13.0);
    vec3 c = mix(grit, clay * mix(0.8, 1.18, big.g) * mix(0.9, 1.08, big.a), pan * 0.85) * (1.0 - open * 0.8);
    c = mix(c, c * vec3(0.3, 0.29, 0.31), burnt * 0.8);
    vec2 b = mix(relief(nDirt, gp, 2.2, swap), relief(nSand, gp, 3.3, swap) * 0.5 + lip(min(big.r, 0.3) * 2.6 + min(big.b, 0.3), min(next.r, 0.3) * 2.6 + min(next.b, 0.3)), pan);
    lay(sum, shape, wOrc, 0.55 - open * 0.3, c * drift, b, 0.93);
  }
  if (wVol > 0.01) {
    vec3 rock = photo(tRock, gp, 6.4, swap);
    vec2 at = gp + (fine.rg - 0.5) * 1.1;
    vec4 slab = plates(at, 52.0), chip = plates(at, 17.0), next = plates(at + SUNWARD * 0.12, 17.0);
    float ash = smoothstep(0.5, 0.64, mid.r * 0.6 + fine.g * 0.4), seam = 1.0 - smoothstep(0.02, 0.14, chip.r), rift = 1.0 - smoothstep(0.012, 0.075, slab.r);
    vec3 c = vec3(0.082, 0.083, 0.094) * (0.35 + grey(rock) * 1.7) * mix(0.72, 1.25, chip.g);
    c = mix(c, photo(tDirt, gp, 2.6, swap) * vec3(0.17, 0.168, 0.185), ash * 0.75) * (1.0 - max(seam * 0.6 * (1.0 - ash), rift * 0.7));
    vec2 b = relief(nRock, gp, 6.4, swap) * 1.7 + lip(min(chip.r, 0.25) * 3.2, min(next.r, 0.25) * 3.2) * (1.0 - ash * 0.8);
    lay(sum, shape, wVol, 0.4 + grey(rock) * 0.4, c * drift, b, mix(0.82, 0.93, ash));
    // most fissures have crusted over; the fire shows in stretches, more of them near the two hearts
    float heart = max(smoothstep(85.0, 15.0, length(gp - ${DRAGON})) * 0.07, smoothstep(105.0, 20.0, dDeo) * 0.075);
    float alight = smoothstep(0.55, 0.63, mid.r * 0.5 + wide.b * 0.25 + 0.125 + heart + (fine.r - 0.5) * 0.2) * wVol * (1.0 - trail * 0.8);
    float breath = 0.82 + 0.18 * sin(uTime * 1.1 + gp.x * 0.11 + gp.y * 0.07 + mid.g * 9.0);
    float crust = smoothstep(0.3, 0.55, fine.g + 0.12);
    float hot = (1.0 - smoothstep(0.004, 0.033, slab.r)) * mix(0.25, 1.0, crust);
    // the ring round Deo's caldera is one broad flow, skinned with dark crust that has split
    float flow = 1.0 - smoothstep(0.9, 2.6, abs(dDeo - 36.0 + (mid.r - 0.5) * 5.0) + (fine.r - 0.5) * 2.2);
    hot = max(hot * alight, flow * (1.0 - smoothstep(0.02, 0.13, chip.r)) * mix(0.1, 1.0, crust));
    float halo = exp(-slab.r * 16.0) * alight + flow * 0.35;
    groundGlow = (mix(vec3(1.1, 0.1, 0.012), vec3(2.6, 0.72, 0.1), hot) * hot * 1.5 + vec3(0.13, 0.017, 0.004) * halo) * breath;
  }
  diffuseColor.rgb = sum.rgb / sum.a; groundBend = shape.xy / sum.a; groundRough = shape.z / sum.a;

  float laid = max(wGate, terrace);
  if (laid > 0.002) {
    vec2 at = gp + (mid.ba - 0.5) * 0.25;
    vec3 flag = photo(tStone, at, 5.6, 0.0);
    // soil and moss creep in from the joints and swallow whole stones towards the rim
    float buried = smoothstep(0.5, 0.62, (1.0 - laid) * 0.55 + mid.r * 0.35 + fine.r * 0.38 + (0.33 - grey(flag)) * 0.7);
    vec3 c = flag * mix(vec3(0.52, 0.53, 0.55), vec3(0.62, 0.68, 0.66), terrace) * drift * mix(1.0, 0.7, smoothstep(0.55, 0.7, fine.g));
    vec3 dust = mix(photo(tForest, gp, 3.0, swap) * vec3(0.7, 0.68, 0.62), vec3(0.075, 0.1, 0.04) * (0.5 + grey(flag) * 1.6), smoothstep(0.45, 0.6, mid.g * 0.5 + fine.r * 0.5));
    float k = laid * (1.0 - buried);
    diffuseColor.rgb = mix(diffuseColor.rgb, dust, laid * buried * 0.7);
    diffuseColor.rgb = mix(diffuseColor.rgb, c, k); groundBend = mix(groundBend, relief(nStone, at, 5.6, 0.0) * 1.6, k); groundRough = mix(groundRough, 0.8, k);
    groundGlow *= 1.0 - laid;
    // two rings of old runes, cut into the stones and nearly spent
    float r = length(gp), rune = max(1.0 - smoothstep(0.02, 0.06 + blur, abs(r - 10.5)), 1.0 - smoothstep(0.02, 0.06 + blur, abs(r - 17.5)));
    rune *= wGate * (1.0 - buried * 0.8) * smoothstep(0.44, 0.62, fine.r) * smoothstep(0.38, 0.5, mid.g);
    diffuseColor.rgb *= 1.0 - rune * 0.5;
    groundGlow += vec3(0.04, 0.3, 0.29) * rune * (0.75 + 0.25 * sin(uTime * 0.9));
  }
  if (trail > 0.002 && laid < 0.999) {
    // beaten earth, with flat stones trodden into it here and there
    vec3 earth = photo(tDirt, gp, 1.9, swap) * mix(vec3(0.6, 0.54, 0.48), vec3(0.34, 0.32, 0.33), wVol) * mix(vec3(1.0), vec3(1.02, 0.84, 0.7), wOrc);
    vec4 slab = plates(gp, 9.5);
    float set = smoothstep(0.1, 0.24, slab.r + (fine.r - 0.5) * 0.16) * step(0.52, slab.g) * smoothstep(0.42, 0.56, mid.g * 0.5 + fine.g * 0.2 + slab.g * 0.25);
    vec3 top = photo(tRock, gp, 2.7, swap) * mix(0.42, 0.62, slab.g) * mix(vec3(1.0), vec3(0.45), wVol);
    vec2 b = mix(relief(nDirt, gp, 1.9, swap), relief(nRock, gp, 2.7, swap) * 0.7 + lip(min(slab.r, 0.3) * 2.2, min(plates(gp + SUNWARD * 0.06, 9.5).r, 0.3) * 2.2), set);
    float k = trail * (1.0 - laid);
    k = smoothstep(0.25, 0.75, k + (grey(earth) - 0.12) * k * (1.0 - k) * 4.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(earth * drift, top, set), k); groundBend = mix(groundBend, b, k); groundRough = mix(groundRough, 0.92, k);
  }
  // hollows and swells: the ground is flat to walk on, but the low sun still finds a shape in it
  groundBend = groundBend * 0.95 - (mid.ba - 0.5) * 0.34 - (fine.ba - 0.5) * 0.3 * (1.0 - laid * 0.8);`;

function valleyGroundMaterial(detailed: boolean) {
  const m = new MeshStandardMaterial({ roughness: 0.95 });
  m.defines = { ...m.defines, DETAIL: Number(detailed) };
  const time = { value: 0 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.uniforms.uNoise = { value: noiseTexture() };
    s.uniforms.tCrack = { value: crackTexture() };
    for (const name of ["grass", "forest", "dirt", "rock", "sand", "stone"] as const) {
      const key = name[0].toUpperCase() + name.slice(1);
      s.uniforms[`t${key}`] = { value: getTexture(name) };
      if (detailed && name !== "grass") s.uniforms[`n${key}`] = { value: getNormal(name) };
    }
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", GROUND_COMMON)
      .replace("#include <map_fragment>", GROUND_COLOR)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = groundRough;")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(normalize(vec3(groundBend.x, 1.0, groundBend.y)), 0.0)).xyz);")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += groundGlow;")
      // towards the low sun the shine would bleach whole fields
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.3;")
      .replace("#include <fog_fragment>", "gl_FragColor.rgb = mix(gl_FragColor.rgb, valleyHaze(vWP.xz - cameraPosition.xz), smoothstep(fogNear, fogFar, vFogDepth));");
  };
  m.customProgramCacheKey = () => `valley-ground-v3-${detailed}`;
  return { material: m, time };
}

export function ValleyGround({ quality, reducedMotion }: { quality: Quality; reducedMotion: boolean }) {
  const geo = useMemo(() => new PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, 1, 1), []);
  const { material, time } = useMemo(() => valleyGroundMaterial(quality !== "low"), [quality]);

  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, dt) => {
    if (!reducedMotion) time.value += Math.min(dt, 0.05);
  });

  return <mesh rotation={[-Math.PI / 2, 0, 0]} geometry={geo} material={material} receiveShadow />;
}
