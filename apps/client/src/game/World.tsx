import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  Object3D,
  Vector3,
  Color,
  DoubleSide,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  PMREMGenerator,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  type Group,
} from "three";
import {
  WORLD_HALF, CRYSTAL_PIECES, biomeAt,
  BUILDINGS, CRATE_BOXES, WORLD_SHOP_BY_ID,
  DOOR_COLLIDERS, DECOR,
  HOUSES,
  MAP_COLLIDERS,
  ROCKS,
  SLABS,
  TREES,
  worldDaylight,
  type ConstructionView, type CropView,
} from "@clash/shared";
import { Building, BuildingProxy, updateWindowGlassLighting } from "./Buildings";
import { coneRoof, houseShell } from "./house-geometry";
import { warmOutfits } from "./outfit-warm";
import { barkMaterial, boulderMaterial, groundMaterial, leafMaterial, leafShadowMaterial, roofMaterial, shared, surfaceDetail, timberMaterial, worldDaylightFactor, worldMaterial } from "./materials";
import { CLOUD_GLSL, SKY_PICTURE_GLSL, bakeSky, cinematicSky } from "./cinematic";
import { Effects } from "./Effects";
import { ConeGeometry, ShaderMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { doorHandles } from "./doors";
import { quantizeGeometry } from "./perf-utils";
import { WORLD_FOG, type RenderQuality } from "./lod-policy";
import { boulderGeometry } from "./rock-geometry";
import { crateGeometry, stallGeometry, tradeOf, type Trade } from "./stall-geometry";
import { Grove, TREE_COLORS, TREE_RANGE, treeGeometry, type Planted } from "./tree-geometry";
import { Lod, LodTicker } from "./lod";
import { slabGeometry } from "./sdf";
import { HubDistricts } from "./HubDistricts";
import { Bridges } from "./Bridges";
import { WaterSurface } from "./Water";
import { COAST, EasternSea } from "./Ocean";
import { Waterfall } from "./Waterfall";
import { Birds } from "./Birds";
import { FallingLeaves } from "./FallingLeaves";
import { WIND_GLSL, clothMaterial, foliageWindTime, noiseTexture } from "./wind";
import { Grass } from "./Grass";
import { Farm } from "./Farm";
import { CampfireProp, Lanterns, PointLightPool, usePooledPointLight } from "./Props";
import { Biomes } from "./Biomes";
import BiomeSettlements from "./BiomeSettlements";
import LobbyWildlife from "./LobbyWildlife";
import { ArenaScoreboard } from "./ArenaScoreboard";
import type { RealmConnection } from "../network/connection";
import { SettlementBuildings } from "./SettlementBuildings";

const rand = (n: number) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};
const vnoise = (x: number, y: number) => {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy,
    sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy),
    h = (a: number, b: number) => rand(a * 57 + b * 131 + 7),
    top = h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx,
    bot = h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx;
  return top * (1 - sy) + bot * sy;
};
const fbm2 = (x: number, y: number) => {
  let v = 0, a = 0.5;
  for (let i = 0; i < 5; i++) { v += a * vnoise(x, y); x *= 2.03; y *= 2.03; a *= 0.5; }
  return v;
};
const HAZE = new Color("#aebfd0");
function Mountains() {
  const geometry = useMemo(() => {
    const EDGE = WORLD_HALF + 160, STEP = 16, X0 = -EDGE, X1 = EDGE, Z0 = -EDGE, Z1 = EDGE,
      nx = (X1 - X0) / STEP + 1, nz = (Z1 - Z0) / STEP + 1,
      pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3),
      idx: number[] = [], c = new Color(), fogged = new Color();
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = X0 + i * STEP, z = Z0 + j * STEP,
          inside = Math.abs(x) < WORLD_HALF && Math.abs(z) < WORLD_HALF,
          k = (j * nx + i) * 3;
        if (inside) {
          // Interior quads are skipped from the index buffer — skip expensive fbm2 noise on startup (~4x faster!)
          pos[k] = x; pos[k + 1] = -3; pos[k + 2] = z;
          continue;
        }
        const dx = Math.max(Math.abs(x) - WORLD_HALF, 0), dz = Math.max(Math.abs(z) - WORLD_HALF, 0),
          d = Math.hypot(dx, dz);
        let y: number;
        // the eastern edge is a beach: the land slopes under the sea instead of rising to the peaks
        const shore = x > 0 && dx > 0 ? 1 - Math.min(1, Math.max(0, (Math.abs(z) - COAST) / 60)) : 0;
        if (d < 14) y = -0.1 + d * 0.02;
        else {
          const ramp = Math.min(1, (d - 14) / 120), r = ramp * ramp * (3 - 2 * ramp),
            n = fbm2(x * 0.018, z * 0.018),
            ridge = 1 - Math.abs(fbm2(x * 0.011 + 9, z * 0.011) * 2 - 1),
            raw = r * (24 + n * 40 + ridge * 52),
            t = raw / 9,
            terrace = (Math.floor(t) + Math.min(1, Math.max(0, (t % 1 - 0.55) / 0.45))) * 9;
          y = 0.1 + raw * 0.45 + terrace * 0.55;
        }
        y = y * (1 - shore) - shore * Math.min(12, dx * 0.12);
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
        const g = fbm2(x * 0.06, z * 0.06), biome = biomeAt(Math.max(-WORLD_HALF, Math.min(WORLD_HALF, x)), Math.max(-WORLD_HALF, Math.min(WORLD_HALF, z)));
        if (shore > 0.5) c.set(g > 0.5 ? "#cdb58a" : "#bfa678");
        else if (biome === "desert") {                         // sandstone mesas, no snow
          if (y > 22 + g * 8) c.set(g > 0.5 ? "#a8714c" : "#97633f");
          else c.set(g > 0.5 ? "#c9a46c" : "#bb935d");
        } else {
          const snowLine = biome === "snow" ? 18 : 40;
          if (y > snowLine + g * 10) c.set("#eef0f2");     // snow
          else if (y > 22 + g * 8) c.set(g > 0.5 ? "#7c7a76" : "#6a6862"); // rock
          else if (biome === "snow") c.set("#8f9a94");      // frosted scree
          else if (y > 13 + g * 6) c.set("#66743e");       // high meadow
          else if (biome === "forest") c.set(g > 0.55 ? "#3f5a2c" : "#344d25"); // dark conifer slopes
          else c.set(g > 0.55 ? "#5c7234" : "#4e662e");    // grass
        }
        // bake distance haze into the colour (cheaper and prettier than scene fog here)
        c.lerp(HAZE, Math.min(0.45, Math.max(0, (d - 20) / 260)));
        col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
      }
    const innerBound = WORLD_HALF - STEP;
    for (let j = 0; j < nz - 1; j++) {
      const z0 = Z0 + j * STEP, z1 = z0 + STEP;
      for (let i = 0; i < nx - 1; i++) {
        const x0 = X0 + i * STEP, x1 = x0 + STEP;
        // Skip interior quads completely buried under the playable flat terrain (~80% reduction!)
        if (x0 > -innerBound && x1 < innerBound && z0 > -innerBound && z1 < innerBound) continue;
        const a = j * nx + i, b = a + 1, cc = a + nx, dd = cc + 1;
        idx.push(a, cc, b, b, cc, dd);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // nothing grows where it is steep; the tint also undoes the grey of the rock photo that covers it all
    const normal = g.getAttribute("normal"), tint = g.getAttribute("color"), bare = new Color("#6f6a60"), sand = new Color("#94704f");
    for (let i = 0; i < normal.count; i++) {
      const steep = Math.min(1, Math.max(0, (0.8 - normal.getY(i)) / 0.22));
      c.fromBufferAttribute(tint, i);
      const far = Math.min(0.45, c.b);
      if (steep) c.lerp(fogged.copy(c.r > c.g * 1.12 ? sand : bare).lerp(HAZE, far * 0.8), steep * 0.75);
      tint.setXYZ(i, c.r * 3, c.g * 3.05, c.b * 3.35);
    }
    g.computeBoundingSphere();
    return g;
  }, []);
  const material = useMemo(() => { const m = worldMaterial("rock", 80, "#ffffff", 0.08, 1); m.vertexColors = true; m.fog = false; return m; }, []);
  useEffect(() => () => material.dispose(), [material]);
  return <mesh geometry={geometry} material={material} frustumCulled={false} />;
}
export { TREE_COLORS, InstancedTrees, InstancedRocks, Decor };
export const getTreeGeo = () => treeGeometry(0);
function InstancedTrees({ castShadow, quality = "high" }: { castShadow: boolean; quality?: RenderQuality }) {
  const groves = useMemo(() => {
    const dummy = new Object3D(), kinds: Planted[][] = [[], []];
    TREES.forEach(([x, z, s], i) => {
      const wide = s * (0.94 + rand(i * 3 + 1) * 0.16);
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, i * 1.7, 0);
      dummy.scale.set(wide, s * (0.9 + rand(i * 5 + 2) * 0.2), wide);
      dummy.updateMatrix();
      const color = new Color(TREE_COLORS[i % TREE_COLORS.length]).multiplyScalar(0.88 + rand(i * 19 + 7) * 0.24);
      kinds[rand(i * 7 + 3) < 0.6 ? 0 : 1].push({ x, z, matrix: dummy.matrix.clone(), color });
    });
    return kinds.map((list, k) => new Grove(list, treeGeometry(k), barkMaterial(), leafMaterial("#ffffff"), leafShadowMaterial()));
  }, []);
  useEffect(() => () => groves.forEach((g) => g.dispose()), [groves]);
  useEffect(() => groves.forEach((g) => g.castShadow(castShadow)), [groves, castShadow]);
  useFrame(({ camera }) => { for (const g of groves) g.update(camera, TREE_RANGE[quality]); });
  return <group dispose={null}>{groves.flatMap((g, k) => g.allMeshes.map((mesh, i) => <primitive key={`${k}${i}`} object={mesh} />))}</group>;
}

// every village rock is its own shape, all in one draw call
let villageRocks: BufferGeometry | undefined;
const rockGeometry = () => (villageRocks ??= quantizeGeometry(mergeGeometries(ROCKS.map(([x, y, z, radius], i) =>
  boulderGeometry(i + 1, 5, (0.02 - y * 0.6) / radius).rotateY(i * 1.3).scale(radius, radius, radius).translate(x, y * 0.6, z)))!));
function InstancedRocks({ castShadow }: { castShadow: boolean }) {
  return (
    <group dispose={null} userData={{ cameraRoot: true }}>
      <mesh geometry={rockGeometry()} material={boulderMaterial()} castShadow={castShadow} receiveShadow userData={{ cameraObstacle: true }} />
    </group>
  );
}

// Daylight sky: Rayleigh/Mie gradient, golden-hour sunset/dawn glow, sun disc, baked clouds coloured by the hour & night stars.
const SUN = new Vector3(-0.55, 0.62, 0.45).normalize();
const CLOUD_BAKE = /* glsl */ `
  ${CLOUD_GLSL}
  const float LOW = 1.1, TOP = 3.3;
  const vec3 SUN = vec3(${SUN.x.toFixed(5)}, ${SUN.y.toFixed(5)}, ${SUN.z.toFixed(5)});
  // fair-weather heaps: flat feet, round heads, blue between them
  float heap(vec3 p, bool fine) {
    float up = (altitude(p) - LOW) / (TOP - LOW);
    if (up < 0.0 || up > 1.0) return 0.0;
    float bank = T(p.xz * 0.034 + 0.21).r * 0.45 + T(p.xz * 0.092 + 0.6).r * 0.55, cover = smoothstep(0.5, 0.7, bank);
    float body = cover * smoothstep(0.0, 0.07, up) * (1.0 - smoothstep(0.15 + cover * 0.45, 0.55 + cover * 0.5, up));
    // the wind leans them over, so they never look pulled upwards from below
    p.xz += p.y * vec2(0.55, 0.3);
    float heads = N(vec3(p.x * 0.083, p.y * 1.9, p.z * 0.083)).y * 0.5 + N(vec3(p.x * 0.19, p.y * 3.9, p.z * 0.19) + 0.23).y * 0.5;
    float d = body - (1.0 - heads) * 0.7;
    if (fine && d > 0.0 && d < 0.4) d -= (0.86 - curls(p * 0.42) * 0.62 - curls(p * 1.1 + 0.5) * 0.38) * 0.6;
    return clamp(d * 4.5, 0.0, 1.0);
  }
  void main() {
    vec3 ray = skyRay();
    float h = ray.y, s = dot(ray, SUN), clear = 1.0, sun = 0.0, sky = 0.0;
    float silver = 0.85 + 1.2 * 0.64 / (12.57 * pow(1.36 - 1.2 * s, 1.5));
    float from = reach(h, LOW), to = min(reach(h, TOP), from + 13.0), stride = (to - from) / float(STEPS);
    float dither = grain();
    for (int i = 0; i < STEPS && from < 70.0; i++) {
      vec3 p = ray * (from + stride * (float(i) + dither));
      float d = heap(p, true);
      if (d < 0.004) continue;
      float block = 0.0, reached = 0.0;
      for (int k = 0; k < 5; k++) {
        float leap = 0.07 * pow(1.9, float(k));
        reached += leap;
        block += heap(p + SUN * (reached - leap * 0.4), k < 2) * leap;
      }
      float up = clamp((altitude(p) - LOW) / (TOP - LOW), 0.0, 1.0), pass = exp(-d * stride * 8.0), add = clear * (1.0 - pass);
      // light bounces about inside: thick parts turn grey, not black
      sun += add * silver * (exp(-block * 7.5) + 0.16 * exp(-block * 1.1)) * (0.5 + 0.5 * (1.0 - exp(-d * 6.0)));
      sky += add * (0.55 + 0.75 * up);
      clear *= pass;
      if (clear < 0.02) break;
    }
    float near = exp(-from * 0.032);
    vec2 p = ray.xz * reach(h, 8.0), q = vec2(p.x * 0.86 + p.y * 0.5, p.y * 0.86 - p.x * 0.5);
    float veil = T(vec2(q.x * 0.006, q.y * 0.034)).r * 0.55 + T(vec2(q.x * 0.017, q.y * 0.1) + 0.3).r * 0.3 + T(q * vec2(0.06, 0.24)).r * 0.15;
    gl_FragColor = vec4(vec2(sun, sky) * near, smoothstep(0.52, 0.76, veil) * 0.36 * smoothstep(0.02, 0.2, h), mix(1.0, clear, near));
  }`;
const skyMaterial = new ShaderMaterial({
  side: BackSide,
  depthWrite: false,
  fog: false,
  uniforms: { uTime: { value: 0 }, sunDir: { value: SUN }, daylight: { value: 1 }, clouds: { value: 0 }, uSky: { value: null as import("three").Texture | null }, uNoise: { value: null as ReturnType<typeof noiseTexture> | null } },
  vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }",
  fragmentShader: `
    uniform float uTime; uniform vec3 sunDir; uniform float daylight; uniform float clouds; varying vec3 d;
    uniform sampler2D uNoise;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec4 T(vec2 p){ return texture2D(uNoise, p); }
    float fbm2(vec2 p){ return 0.65 * T(p * 0.12).r + 0.35 * T(p * 0.27 + 0.3).r; }
    ${SKY_PICTURE_GLSL}
    void main(){
      vec3 n = normalize(d); float h = n.y;
      vec3 sd = normalize(sunDir);
      // Warm golden-hour twilight factor peaks during dawn/dusk transitions
      float twilight = smoothstep(0.05, 0.48, daylight) * (1.0 - smoothstep(0.55, 0.92, daylight));
      float s = max(dot(n, sd), 0.0);
      // Deep azure zenith -> crisp sky blue -> clean horizon so clouds pop clearly
      vec3 dayHorizon = mix(vec3(0.42, 0.68, 0.92), vec3(0.98, 0.54, 0.30), twilight * 0.82);
      vec3 dayMid = mix(vec3(0.14, 0.40, 0.82), vec3(0.42, 0.38, 0.62), twilight * 0.62);
      vec3 dayTop = mix(vec3(0.035, 0.14, 0.48), vec3(0.10, 0.15, 0.38), twilight * 0.65);
      float elev = clamp(h, 0.0, 1.0);
      vec3 col = mix(dayHorizon, dayMid, smoothstep(0.0, 0.25, elev));
      col = mix(col, dayTop, pow(smoothstep(0.10, 1.0, elev), 0.72));
      float horizonBand = exp(-max(h, 0.0) * 10.0);
      col += mix(vec3(0.12, 0.16, 0.20), vec3(0.45, 0.18, 0.06), twilight) * horizonBand * 0.22;
      // below the horizon: warm land bounce (matters for the IBL environment map)
      col = mix(vec3(0.24, 0.23, 0.16), col, smoothstep(-0.12, 0.02, h));
      vec3 sunGlow = mix(vec3(1.0, 0.88, 0.66), vec3(1.0, 0.54, 0.26), twilight);
      float mie = pow(s, 5.0) * 0.24 + pow(s, 22.0) * 0.42;
      col += sunGlow * mie + vec3(1.0, 0.96, 0.86) * smoothstep(0.9995, 0.99985, s) * 14.0;
      // x sunlight and y skylight coming back from the clouds, z high ice, w how much of the sky shows through
      vec4 seen = h > 0.0 && clouds > 0.0 ? drifting(n, uTime) : vec4(0.0, 0.0, 0.0, 1.0);
      vec3 onClouds = mix(vec3(0.98, 0.93, 0.85), vec3(1.25, 0.6, 0.31), twilight), inShade = mix(vec3(0.165, 0.225, 0.335), vec3(0.2, 0.16, 0.25), twilight);
      col = mix(col, onClouds, seen.z);
      col = col * seen.w + onClouds * seen.x + inShade * seen.y;
      col = mix(dayHorizon, col, smoothstep(-0.02, 0.09, h)) * step(0.0, h) + col * step(h, 0.0);
      vec3 night = vec3(0.0);
      if (daylight < 0.999) {
      vec3 moonDir = normalize(vec3(0.42, 0.38, -0.58));
      float moon = max(dot(n, moonDir), 0.0);
      vec2 starUv = n.xz / max(0.14, h + 0.22);
      float stars = 0.0;
      for (int layer = 0; layer < 2; layer++) {
        vec2 grid = starUv * (layer == 0 ? 34.0 : 78.0), cell = floor(grid);
        float pick = hash(cell + float(layer) * 17.0);
        vec2 off = fract(grid) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6;
        float glint = 0.72 + 0.28 * sin(uTime * (1.5 + pick * 3.0) + pick * 90.0);
        stars += step(layer == 0 ? 0.95 : 0.91, pick) * exp(-dot(off, off) * (layer == 0 ? 420.0 : 190.0)) * glint * (0.35 + hash(cell + 11.0)) * (layer == 0 ? 2.6 : 0.8);
      }
      stars *= smoothstep(0.03, 0.24, h);
      float milkyWay = smoothstep(0.38, 0.76, fbm2(starUv * 1.4 + vec2(2.1, -1.3)))
        * exp(-pow((n.x * 0.7 - n.z * 0.7) * 2.2, 2.0)) * smoothstep(0.08, 0.4, h);
      night = mix(vec3(0.038, 0.065, 0.115), vec3(0.006, 0.013, 0.030), smoothstep(0.0, 0.8, h));
      night += vec3(0.10, 0.15, 0.26) * milkyWay;
      night *= seen.w; stars *= seen.w * (1.0 - seen.z);
      night += vec3(0.055, 0.075, 0.12) * (seen.x * 0.8 + seen.y * 0.35 + seen.z * 0.4);
      night += vec3(0.65, 0.80, 1.0) * (stars * 0.68 + smoothstep(0.99935, 0.99965, moon) * 1.65 * seen.w + pow(moon, 28.0) * 0.11);
      }
      gl_FragColor = vec4(mix(night, col, daylight), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
function Sky({ quality }: { quality: "low" | "medium" | "high" }) {
  skyMaterial.uniforms.uNoise.value ??= beamMaterial.uniforms.uNoise.value ??= noiseTexture();
  const ref = useRef<Group>(null),
    { gl, scene } = useThree();
  // image-based lighting from this same sky: deferred 1 frame so initial terrain load clears immediately!
  useEffect(() => {
    let disposed = false;
    let clouds: ReturnType<typeof bakeSky> | null = null;
    let rt: ReturnType<PMREMGenerator["fromScene"]> | null = null;
    const raf = requestAnimationFrame(() => {
      if (disposed) return;
      clouds = bakeSky(gl, quality, CLOUD_BAKE);
      skyMaterial.uniforms.uSky.value = clouds.texture;
      skyMaterial.uniforms.clouds.value = 1;
      const pm = new PMREMGenerator(gl),
        s = new Scene();
      const sky = new SphereGeometry(10, 24, 12);
      const prev = skyMaterial.uniforms.daylight.value;
      skyMaterial.uniforms.daylight.value = 1;
      s.add(new Mesh(sky, skyMaterial));
      rt = pm.fromScene(s, 0.03);
      skyMaterial.uniforms.daylight.value = prev;
      sky.dispose();
      pm.dispose();
      scene.environment = rt.texture;
      scene.environmentIntensity = 0.62;
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      scene.environment = null;
      rt?.dispose();
      skyMaterial.uniforms.clouds.value = 0;
      clouds?.dispose();
    };
  }, [quality, gl, scene]);
  useFrame(({ camera }, d) => {
    ref.current?.position.copy(camera.position);
    skyMaterial.uniforms.uTime.value += d;
  });
  return (
    <group ref={ref}>
      {/* at the very back and drawn after everything solid, so that hidden sky costs nothing */}
      <mesh material={skyMaterial} renderOrder={1}>
        <sphereGeometry args={[140, 32, 20]} />
      </mesh>
    </group>
  );
}
function RiverBankDecor() {
  const rockRef = useRef<InstancedMesh>(null);
  const reedRef = useRef<InstancedMesh>(null);
  const rockGeo = useMemo(() => boulderGeometry(3, 2, -2), []);
  const reedGeo = useMemo(() => new ConeGeometry(0.07, 1, 4), []);
  const rockMat = useMemo(() => boulderMaterial(), []);
  const reedMat = useMemo(() => {
    const m = new MeshStandardMaterial({ roughness: 0.9 });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = foliageWindTime;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${WIND_GLSL}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vec2 reedAt = (modelMatrix * instanceMatrix)[3].xz;
          float up = position.y + 0.5;
          transformed.xz += WIND.xz * up * up * (0.16 * windGust(reedAt) + 0.05 * sin(uWind * 2.6 + reedAt.x * 1.7));`);
    };
    return m;
  }, []);
  useEffect(() => () => { reedGeo.dispose(); reedMat.dispose(); }, [reedGeo, reedMat]);
  const counts = useMemo(() => {
    let rocks = 0, reeds = 0;
    for (let i = 0; i < 70; i++) if (i % 5 === 0) rocks++; else reeds++;
    return { rocks, reeds };
  }, []);
  useEffect(() => {
    const rockMesh = rockRef.current, reedMesh = reedRef.current;
    if (!rockMesh || !reedMesh) return;
    const dummy = new Object3D(), c = new Color();
    let ri = 0, gi = 0;
    for (let i = 0; i < 70; i++) {
      const x = (rand(i + 200) - 0.5) * 130,
        south = i % 2 === 0,
        z = south ? -24.1 - rand(i) * 0.6 : -33.9 + rand(i + 1) * 0.6,
        h = 0.7 + rand(i + 5) * 0.8;
      if (i % 5 === 0) {
        dummy.position.set(x, -0.15, z);
        dummy.rotation.set(0.3, i, 0.2);
        dummy.scale.setScalar(0.3 + rand(i + 3) * 0.35);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(ri++, dummy.matrix);
      } else {
        dummy.position.set(x, h / 2 - 0.1, z);
        dummy.rotation.set(0, 0, (rand(i + 9) - 0.5) * 0.3);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        reedMesh.setMatrixAt(gi, dummy.matrix);
        reedMesh.setColorAt(gi++, c.set(i % 3 ? "#5a6e34" : "#7a7a44"));
      }
    }
    rockMesh.instanceMatrix.needsUpdate = true;
    reedMesh.instanceMatrix.needsUpdate = true;
    if (reedMesh.instanceColor) reedMesh.instanceColor.needsUpdate = true;
    rockMesh.computeBoundingSphere();
    reedMesh.computeBoundingSphere();
  }, []);
  return (
    <group dispose={null}>
      <instancedMesh ref={rockRef} args={[rockGeo, rockMat, counts.rocks]} castShadow />
      <instancedMesh ref={reedRef} args={[reedGeo, reedMat, counts.reeds]} />
    </group>
  );
}
function River({ reducedMotion }: { reducedMotion: boolean }) {
  const bedMat = useMemo(() => shared("dirt", 3, "#8a7a64"), []),
    bankMat = useMemo(() => {
      const m = worldMaterial("dirt", 3, "#8a7a64");
      m.side = DoubleSide;
      return m;
    }, []);
  const slope = 1.807, tilt = 2.056;
  return (
    <group>
      {/* riverbed */}
      <mesh position={[0, -0.9, -29]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[WORLD_HALF * 2 + 1, 10]} />
        <primitive object={bedMat} attach="material" />
      </mesh>
      {/* sloped banks, south then north */}
      {[
        [-24.8, -tilt],
        [-33.2, -(Math.PI - tilt)],
      ].map(([z, r]) => (
        <mesh key={z} position={[0, -0.48, z]} rotation={[r, 0, 0]}>
          <planeGeometry args={[WORLD_HALF * 2 + 1, slope]} />
          <primitive object={bankMat} attach="material" />
        </mesh>
      ))}
      <WaterSurface width={WORLD_HALF * 2 + 1} depth={10} position={[0, -0.38, -29]} kind="river" reducedMotion={reducedMotion} />
      <RiverBankDecor />
    </group>
  );
}
const WHITE_TINTS: [string, string, string, string] = ["#ffffff", "#ffffff", "#ffffff", "#ffffff"];
function Windmill() {
  const cap = useMemo(() => coneRoof(1.95, 2.7, 8, "shingle"), []);
  const blades = useRef<Group>(null);
  useFrame((_, d) => {
    if (blades.current) blades.current.rotation.z += d * 0.25;
  });
  return (
    <group position={[26, 0, -39]}>
      <mesh position={[0, 3.5, 0]} castShadow>
        <cylinderGeometry args={[1.3, 2.3, 7, 8]} />
        <primitive object={shared("plaster", 2, "#e8e0c4")} attach="material" />
      </mesh>
      <group position={[0, 6.6, 0]} dispose={null}>
        <mesh geometry={cap.roof} material={roofMaterial("shingle", "#77614c", "#5c6a36", WHITE_TINTS)} castShadow receiveShadow />
        <mesh geometry={cap.timber} material={timberMaterial()} />
      </group>
      <group ref={blades} position={[0, 6, 1.5]}>
        {[0, Math.PI / 2, Math.PI, Math.PI * 1.5].map((a) => (
          <group rotation={[0, 0, a]} key={a}>
            <mesh position={[0, 2, 0]}>
              <boxGeometry args={[0.17, 4, 0.16]} />
              <primitive object={shared("oak", 0.7, "#b39678", 0.4)} attach="material" />
            </mesh>
            <mesh position={[0.4, 2.3, 0]}>
              <boxGeometry args={[0.65, 2.5, 0.07]} />
              <primitive object={shared("canvas", 0.8, "#e6dabd", 0.3)} attach="material" />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
function Stall({ x, z, rotation, trade }: { x: number; z: number; rotation: number; trade: Trade }) {
  return (
    <group position={[x, 0, z]} rotation={[0, rotation, 0]} dispose={null}>
      <mesh geometry={stallGeometry(trade)} material={timberMaterial()} castShadow receiveShadow />
      {/* Striped canvas canopy, sagging between its beams, with a loose scalloped valance along the front */}
      <mesh position={[0, 2.6, 0]} rotation={[-Math.PI / 2 + 0.375, 0, 0]} castShadow material={clothMaterial("canopy", "#74382e", 3.9, 2.7, "#c0b291")} geometry={CANOPY} />
      <mesh position={[0, 1.94, 1.26]} material={clothMaterial("valance", "#74382e", 3.9, 0.34, "#c0b291")} geometry={VALANCE} />
      <mesh position={[0, 2.02, 1.12]} material={stallLamp}>
        <cylinderGeometry args={[0.07, 0.085, 0.2, 8]} />
      </mesh>
    </group>
  );
}
const CANOPY = new PlaneGeometry(3.9, 2.7, 24, 10), VALANCE = new PlaneGeometry(3.9, 0.34, 48, 4);
const stallLamp = new MeshStandardMaterial({ color: "#ffd27a", emissive: "#ff9a3a", emissiveIntensity: 1.25 });
function InstancedCrates({ castShadow }: { castShadow: boolean }) {
  // one piece of geometry for every stack; the boxes are CRATE_BOXES in @clash/shared
  const geo = useMemo(() => crateGeometry(DECOR.crates.flatMap(([x, z]) => CRATE_BOXES.map(([ox, oy, oz, size], i) => [x + ox, oy, z + oz, size, i * 0.4] as const))), []);
  useEffect(() => () => geo.dispose(), [geo]);
  return <mesh geometry={geo} material={timberMaterial()} castShadow={castShadow} receiveShadow dispose={null} />;
}
function Crystals({ x, z, color, glow }: { x: number; z: number; color: string; glow: string }) {
  usePooledPointLight({ x, y: 1.2, z, color: glow, intensity: 6, distance: 9 });
  return (
    <group position={[x, 0, z]}>
      <Lod x={x} z={z} near={70}>
        {CRYSTAL_PIECES.map((c, i) => (
          <mesh key={i} position={[c[0], c[1], c[2]]} rotation={[c[5], i, c[5]]} scale={[c[3], c[4], c[3]]}>
            <octahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color={color} emissive={glow} emissiveIntensity={1.4} roughness={0.15} metalness={0.2} flatShading transparent opacity={0.92} />
          </mesh>
        ))}
      </Lod>
    </group>
  );
}
function Slabs({ castShadow }: { castShadow: boolean }) {
  // low mossy boulders in one InstancedMesh; solid colliders come from SLABS in @clash/shared
  const ref = useRef<InstancedMesh>(null);
  const geo = useMemo(() => slabGeometry(), []);
  const mat = useMemo(() => { const m = worldMaterial("rock", 1.4, "#c2c0b8"); m.vertexColors = true; return m; }, []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D(), c = new Color();
    SLABS.forEach((s, i) => {
      dummy.position.set(s.x, s.h / 2, s.z);
      dummy.rotation.set(0, (i % 2) * Math.PI, 0);
      dummy.scale.set(s.w, s.h, s.w * 0.8);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, c.set(i % 3 ? "#ffffff" : "#e5e5ea"));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);
  return <instancedMesh ref={ref} args={[geo, mat, SLABS.length]} dispose={null} castShadow={castShadow} receiveShadow />;
}
// a soft column: brightest through its middle, dust drifting up, fading out with height
const beamMaterial = new ShaderMaterial({
  transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false,
  uniforms: { uWind: foliageWindTime, uNoise: { value: null as ReturnType<typeof noiseTexture> | null } },
  vertexShader: "varying vec3 vN, vV; varying vec2 vUv; void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }",
  fragmentShader: `uniform float uWind; uniform sampler2D uNoise; varying vec3 vN, vV; varying vec2 vUv;
    void main(){
      float core = pow(abs(dot(normalize(vN), normalize(vV))), 2.4);
      float dust = 0.55 + 0.9 * texture2D(uNoise, vec2(vUv.x * 2.0, vUv.y * 5.0 - uWind * 0.05)).r;
      gl_FragColor = vec4(vec3(0.2, 0.75, 0.85) * core * dust * 0.2 * pow(1.0 - vUv.y, 1.6), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
function Decor({ castShadow, reducedMotion }: { castShadow: boolean; reducedMotion: boolean }) {
  return (
    <>
      <CampfireProp />
      <InstancedCrates castShadow={castShadow} />
      {DECOR.stalls.map((s, i) => (
        <Lod key={`${s[0]}-${s[1]}`} x={s[0]} z={s[1]} near={45}>
          <Stall x={s[0]} z={s[1]} rotation={s[2]} trade={tradeOf(WORLD_SHOP_BY_ID.get(`stall-vendor-${i}`)!.offers[0].item)} />
        </Lod>
      ))}
      <Lanterns />
      <Crystals x={DECOR.crystals[0][0]} z={DECOR.crystals[0][1]} color="#6fd8e6" glow="#37b9d6" />
      <Crystals x={DECOR.crystals[1][0]} z={DECOR.crystals[1][1]} color="#b07cf0" glow="#8a4fe0" />
      <Crystals x={DECOR.crystals[2][0]} z={DECOR.crystals[2][1]} color="#f0516a" glow="#e02a4a" />
      {/* always mounted: its water shaders are compiled with the world, not when the player runs up to it */}
      <Waterfall x={DECOR.waterfall[0]} z={DECOR.waterfall[1]} reducedMotion={reducedMotion} />
      <Slabs castShadow={castShadow} />
      {/* beam of light rising from the crystal altar */}
      <mesh position={[0, 60, -44]}>
        <cylinderGeometry args={[0.5, 1.4, 120, 12, 1, true]} />
        <primitive object={beamMaterial} attach="material" />
      </mesh>
    </>
  );
}
// Spatially-streamed direct Rapier WASM static colliders:
// Eliminates 9,154 React <CuboidCollider> components & 9,154 Three.js Object3Ds from the scene graph,
// keeping only ~300-500 active nearby colliders in Rapier WASM at any time.
const COLLIDER_CELL = 64;
const CORE_COLLIDERS: (typeof MAP_COLLIDERS)[number][] = [];
const CHUNKED_COLLIDERS = new Map<string, (typeof MAP_COLLIDERS)[number][]>();
for (const o of MAP_COLLIDERS) {
  const big = Math.max(o.size[0], o.size[2]) >= 18;
  if (big || o.id.startsWith("south") || o.id.startsWith("north") || o.id.startsWith("riverbed") || o.id.startsWith("bank") || o.id.startsWith("bridge") || o.id.startsWith("hub")) {
    CORE_COLLIDERS.push(o);
  } else {
    const key = `${Math.floor(o.position[0] / COLLIDER_CELL)},${Math.floor(o.position[2] / COLLIDER_CELL)}`;
    let list = CHUNKED_COLLIDERS.get(key);
    if (!list) CHUNKED_COLLIDERS.set(key, (list = []));
    list.push(o);
  }
}

function StaticWorldColliders() {
  const { world, rapier } = useRapier();
  const bodyRef = useRef<ReturnType<typeof world.createRigidBody> | null>(null);
  const loadedChunks = useRef(new Map<string, ReturnType<typeof world.createCollider>[]>());
  const centerCell = useRef("");

  useLayoutEffect(() => {
    const body = world.createRigidBody(rapier.RigidBodyDesc.fixed());
    bodyRef.current = body;
    for (const o of CORE_COLLIDERS) {
      world.createCollider(
        rapier.ColliderDesc.cuboid(o.size[0] / 2, o.size[1] / 2, o.size[2] / 2).setTranslation(o.position[0], o.position[1], o.position[2]),
        body,
      );
    }
    const doorColliders: ReturnType<typeof world.createCollider>[] = [];
    DOOR_COLLIDERS.forEach((o, i) => {
      const c = world.createCollider(
        rapier.ColliderDesc.cuboid(o.size[0] / 2, o.size[1] / 2, o.size[2] / 2).setTranslation(o.position[0], o.position[1], o.position[2]),
        body,
      );
      doorHandles.set(c.handle, i);
      doorColliders.push(c);
    });
    const chunks = loadedChunks.current;
    centerCell.current = "";
    return () => {
      // Dispose while the enclosing Physics world is still alive.
      bodyRef.current = null;
      for (const c of doorColliders) doorHandles.delete(c.handle);
      chunks.clear();
      world.removeRigidBody(body);
    };
  }, [world, rapier]);

  useFrame(({ camera }) => {
    const body = bodyRef.current;
    if (!body) return;
    const cx = Math.floor(camera.position.x / COLLIDER_CELL);
    const cz = Math.floor(camera.position.z / COLLIDER_CELL);
    const key = `${cx},${cz}`;
    if (key === centerCell.current) return;
    centerCell.current = key;
    const wanted = new Set<string>();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        wanted.add(`${cx + dx},${cz + dz}`);
      }
    }
    const chunks = loadedChunks.current;
    for (const [k, list] of chunks) {
      if (!wanted.has(k)) {
        for (const c of list) world.removeCollider(c, false);
        chunks.delete(k);
      }
    }
    for (const k of wanted) {
      if (chunks.has(k)) continue;
      const defs = CHUNKED_COLLIDERS.get(k);
      if (!defs?.length) {
        chunks.set(k, []);
        continue;
      }
      const created: ReturnType<typeof world.createCollider>[] = [];
      for (const o of defs) {
        created.push(
          world.createCollider(
            rapier.ColliderDesc.cuboid(o.size[0] / 2, o.size[1] / 2, o.size[2] / 2).setTranslation(o.position[0], o.position[1], o.position[2]),
            body,
          ),
        );
      }
      chunks.set(k, created);
    }
  });

  return null;
}

function World({
  quality, reducedMotion = false, connection, settlementStage = 0, crops, construction,
}: {
  quality: "low" | "medium" | "high";
  reducedMotion?: boolean;
  connection?: RealmConnection;
  settlementStage?: number;
  crops?: CropView[];
  construction?: ConstructionView;
}) {
  const detailed = quality !== "low";
  surfaceDetail.value = detailed ? 1 : 0;
  // Time-sliced procedural houseShell warming: build the 8 closest buildings immediately, then 2 per frame.
  useMemo(() => {
    warmOutfits();
    const nearest = [...BUILDINGS].sort((a, b) => (a.x * a.x + a.z * a.z) - (b.x * b.x + b.z * b.z));
    for (let i = 0; i < Math.min(8, nearest.length); i++) houseShell(nearest[i]!, true);
  }, []);
  useEffect(() => {
    const rest = [...BUILDINGS]
      .sort((a, b) => (a.x * a.x + a.z * a.z) - (b.x * b.x + b.z * b.z))
      .slice(8);
    let idx = 0;
    let raf = 0;
    const step = () => {
      for (let k = 0; k < 2 && idx < rest.length; k++, idx++) {
        houseShell(rest[idx]!, true);
      }
      if (idx < rest.length) raf = requestAnimationFrame(step);
    };
    if (rest.length > 0) raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);
  const ground = useMemo(() => groundMaterial([DECOR.campfire[0], DECOR.campfire[1]], detailed), [detailed]);
  useEffect(() => () => ground.dispose(), [ground]);
  const sun = useRef<DirectionalLight>(null);
  const dayColor = useMemo(() => new Color("#b8cfe4"), []);
  const twilightColor = useMemo(() => new Color("#cf9472"), []);
  const nightColor = useMemo(() => new Color("#1c2944"), []);
  const sunDay = useMemo(() => new Color("#fff2dc"), []);
  const sunGold = useMemo(() => new Color("#ffae6e"), []);
  const sunMoon = useMemo(() => new Color("#9bb8e4"), []);
  const fogScratch = useMemo(() => new Color(), []);
  const daylight = useRef<number | null>(null);
  const shadowElapsed = useRef(1);
  useFrame(({ camera, scene }, dt) => {
    if (!reducedMotion) foliageWindTime.value += Math.min(dt, 0.05);
    if (!sun.current) return;
    const time = connection?.latest?.civic?.settlement?.minute;
    const target = time === undefined ? 1 : worldDaylight(time);
    const light = daylight.current === null ? target : daylight.current + (target - daylight.current) * (1 - Math.exp(-dt * 1.8));
    daylight.current = light;
    worldDaylightFactor.value = light;
    cinematicSky.daylight = light;
    cinematicSky.sun.copy(SUN);
    updateWindowGlassLighting(light);
    skyMaterial.uniforms.daylight.value = light;
    scene.environmentIntensity = 0.28 + light * 0.44;
    const twilight = Math.max(0, Math.min(1, light * (1 - light) * 4));
    fogScratch.copy(nightColor).lerp(dayColor, light).lerp(twilightColor, twilight * 0.48);
    scene.fog?.color.copy(fogScratch);
    sun.current.color.copy(sunMoon).lerp(sunDay, light).lerp(sunGold, twilight * 0.72);
    sun.current.intensity = 0.32 + light * 3.2;
    shadowElapsed.current += dt;
    const shadowInterval = quality === "high" ? 1 / 30 : quality === "medium" ? 1 / 15 : 1 / 10;
    if (shadowElapsed.current < shadowInterval) return;
    shadowElapsed.current = 0;
    // Snap shadow camera center to shadow-texel increments so shadows never shimmer while walking.
    const mapSize = quality === "high" ? 2048 : quality === "medium" ? 1024 : 512;
    const texel = 48 / mapSize;
    const sx = Math.round(camera.position.x / texel) * texel;
    const sz = Math.round(camera.position.z / texel) * texel;
    sun.current.position.set(sx + SUN.x * 60, SUN.y * 60, sz + SUN.z * 60);
    sun.current.target.position.set(sx, 0, sz);
    sun.current.target.updateMatrixWorld();
    sun.current.shadow.autoUpdate = false;
    sun.current.shadow.needsUpdate = true;
  });
  usePooledPointLight({ x: 0, y: 2, z: -44, color: "#83e3e9", intensity: 4, distance: 7 });
  return (
    <>
      <color attach="background" args={["#b8cfe4"]} />
      <fog attach="fog" args={["#b8cfe4", ...WORLD_FOG[quality]]} />
      <hemisphereLight args={["#cce2ff", "#5c6742", 0.56]} />
      <directionalLight
        ref={sun}
        position={[SUN.x * 60, SUN.y * 60, SUN.z * 60]}
        color="#fff1dc"
        intensity={3.25}
        castShadow
        shadow-mapSize={[
          quality === "high" ? 2048 : quality === "medium" ? 1024 : 512,
          quality === "high" ? 2048 : quality === "medium" ? 1024 : 512,
        ]}
        shadow-camera-left={-24}
        shadow-camera-right={24}
        shadow-camera-top={24}
        shadow-camera-bottom={-24}
        shadow-camera-far={115}
        shadow-normalBias={0.018}
        shadow-bias={-0.00014}
      />
      <directionalLight position={[-20, 12, -16]} color="#b4d2f4" intensity={0.5} />
      <PointLightPool />
      <Effects />
      <LodTicker quality={quality} />
      <Decor castShadow={detailed} reducedMotion={reducedMotion} />
      <StaticWorldColliders />
      <Sky quality={quality} />
      {[
        [(WORLD_HALF - 24) / 2, WORLD_HALF + 24],
        [-(WORLD_HALF + 34) / 2, WORLD_HALF - 34],
      ].map(([z, depth]) => (
        <mesh key={z} position={[0, 0, z]} rotation={[-Math.PI / 2, 0, 0]} material={ground} receiveShadow>
          <planeGeometry args={[WORLD_HALF * 2, depth]} />
        </mesh>
      ))}
      <River reducedMotion={reducedMotion} />
      <Bridges />
      {BUILDINGS.map((d) => {
        const h = HOUSES.find((x) => x.id === d.id)!;
        return (
          <Lod key={d.id} x={h.x} z={h.z} near={d.style === "castle" ? 85 : 60} r={Math.max(h.width, h.depth) / 2} camera proxy={<BuildingProxy def={d} />}>
            <Building def={d} ground={ground} />
          </Lod>
        );
      })}
      <InstancedTrees castShadow={detailed} quality={quality} />
      <InstancedRocks castShadow={detailed} />
      {!reducedMotion && <><Birds /><FallingLeaves /></>}
      <Grass quality={quality} reducedMotion={reducedMotion} />
      <Biomes quality={quality} />
      <BiomeSettlements quality={quality} reducedMotion={reducedMotion} />
      <LobbyWildlife quality={quality} reducedMotion={reducedMotion} />
      {connection && <ArenaScoreboard connection={connection} />}
      <Lod x={26} z={-39} near={75}>
        <Windmill />
      </Lod>
      <Farm crops={crops} />
      <SettlementBuildings construction={construction} />
      <HubDistricts reducedMotion={reducedMotion} settlementStage={settlementStage} />
      <group position={[0, 0, -44]}>
        <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.45, 3.92, 48]} />
          <meshStandardMaterial
            color="#5eead4"
            emissive="#38bdf8"
            emissiveIntensity={1.25}
            transparent
            opacity={0.52}
            roughness={0.2}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, 0.035, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[4.28, 4.4, 48]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#5eead4"
            emissiveIntensity={0.95}
            transparent
            opacity={0.34}
            roughness={0.2}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, 0.3, 0]} receiveShadow>
          <cylinderGeometry args={[2.8, 3.2, 0.7, 8]} />
          <meshStandardMaterial color="#8b9383" />
        </mesh>
        <mesh position={[0, 1.65, 0]}>
          <octahedronGeometry args={[0.9, 0]} />
          <meshStandardMaterial
            color="#7cd9d3"
            emissive="#2aa4b5"
            emissiveIntensity={0.8}
            roughness={0.2}
            metalness={0.3}
          />
        </mesh>
      </group>
      <Mountains />
      {detailed && <EasternSea reducedMotion={reducedMotion} />}
      <group position={[-5, 0, 7]}>
        <mesh position={[0, 1, 0]} castShadow>
          <cylinderGeometry args={[0.09, 0.12, 2, 6]} />
          <primitive object={shared("oak", 0.7, "#b39678", 0.4)} attach="material" />
        </mesh>
        <mesh position={[0, 1.9, 0]}>
          <boxGeometry args={[1.5, 0.5, 0.16]} />
          <primitive object={shared("oak", 0.7, "#b39678", 0.4)} attach="material" />
        </mesh>
      </group>
    </>
  );
}
// World never needs to re-render when the HUD state changes; memo keeps thousands of nodes out of React's diff.
export default memo(World);
