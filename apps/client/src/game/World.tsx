import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Object3D,
  Vector3,
  CanvasTexture,
  Color,
  DoubleSide,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  type Group,
} from "three";
import {
  WORLD_HALF, CRYSTAL_PIECES, biomeAt,
  BUILDINGS,
  DOOR_COLLIDERS,  DECOR,
  HOUSES,
  MAP_COLLIDERS,
  ROCKS,
  SLABS,
  TREES,
  worldDaylight,
  type ConstructionView, type CropView,
} from "@clash/shared";
import { Building, BuildingProxy, updateWindowGlassLighting } from "./Buildings";
import { foliageWindTime, groundMaterial, leafMaterial, shared, worldDaylightFactor, worldMaterial } from "./materials";
import { Effects } from "./Effects";
import { CylinderGeometry, ShaderMaterial } from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { doorHandles } from "./doors";
import { WORLD_FOG } from "./lod-policy";
import { Lod, LodTicker } from "./lod";
import { HubDistricts } from "./HubDistricts";
import { Bridges } from "./Bridges";
import { WaterSurface } from "./Water";
import { Grass } from "./Grass";
import { Farm } from "./Farm";
import { CampfireProp, Lanterns, PointLightPool, usePooledPointLight } from "./Props";
import { Biomes } from "./Biomes";
import { ArenaScoreboard } from "./ArenaScoreboard";
import type { RealmConnection } from "../network/connection";
import { SettlementBuildings } from "./SettlementBuildings";

const rand = (n: number) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};
function waterTexture(color: string, line: string, count: number, alpha: number) {
  const size = 512,
    c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  g.strokeStyle = line;
  g.globalAlpha = alpha;
  g.lineWidth = 2;
  for (let i = 0; i < count; i++) {
    const x = rand(i + 1) * size,
      y = rand(i + 50) * size,
      w = 30 + rand(i + 9) * 60;
    for (const ox of [-size, 0, size])
      for (const oy of [-size, 0, size]) {
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(x + ox + w / 2, y + oy - 6, x + ox + w, y + oy);
        g.stroke();
      }
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(24, 2);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const TREE_COLORS = ["#55702c", "#4a6a2a", "#7c7a30", "#647a34", "#3e5c26"];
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
      idx: number[] = [], c = new Color();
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
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
        const g = fbm2(x * 0.06, z * 0.06), biome = biomeAt(Math.max(-WORLD_HALF, Math.min(WORLD_HALF, x)), Math.max(-WORLD_HALF, Math.min(WORLD_HALF, z)));
        if (biome === "desert") {                         // sandstone mesas, no snow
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
    g.computeBoundingSphere();
    return g;
  }, []);
  return (
    <mesh geometry={geometry} frustumCulled={false}>
      <meshStandardMaterial vertexColors roughness={1} fog={false} />
    </mesh>
  );
}
// Leafy tree: ONE crown mesh of alpha-cut leaf cards scattered over the crown volume + ONE trunk mesh.
// Card normals point away from the crown centre, so the whole crown shades like a soft volume.
let treeGeo: { crown: BufferGeometry; trunk: BufferGeometry } | null = null;
export { getTreeGeo, treeProxyGeometry, TREE_COLORS };
function getTreeGeo() {
  if (treeGeo) return treeGeo;
  const blobs = [
      [0, 5.5, 0, 2.3],
      [-1.5, 4.7, 0.4, 1.7],
      [1.5, 4.9, -0.3, 1.8],
      [0.2, 4.4, -1.5, 1.6],
      [-0.6, 6.5, 0.8, 1.5],
      [1, 6.3, -0.6, 1.5],
      [-2, 5.7, -0.8, 1.3],
      [2.1, 5.8, 0.9, 1.3],
      [0.3, 4, 1.4, 1.4],
      [-0.2, 7.1, -0.2, 1.2],
    ],
    pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [],
    C = new Vector3(0, 5.2, 0), dir = new Vector3(), t1 = new Vector3(), t2 = new Vector3(), c = new Vector3(), n = new Vector3(), v = new Vector3();
  let q = 0;
  blobs.forEach(([x, y, z, r], bi) => {
    for (let k = 0, cards = Math.round(r * r * 6.5); k < cards; k++) {
      const s = bi * 131 + k * 17,
        th = rand(s + 1) * 6.283, cz = rand(s + 2) * 2 - 1, sr = Math.sqrt(1 - cz * cz),
        size = 1.24 + rand(s + 4) * 0.85;
      dir.set(sr * Math.cos(th), cz, sr * Math.sin(th));
      c.set(x, y, z).addScaledVector(dir, r * (0.45 + 0.6 * rand(s + 3)));
      // card lies roughly on the crown surface, tilted a little so it is never seen exactly edge-on
      n.set(rand(s + 5) - 0.5, rand(s + 6) - 0.5, rand(s + 7) - 0.5).multiplyScalar(0.9).add(dir).normalize();
      t1.set(rand(s + 8) - 0.5, rand(s + 9) - 0.5, rand(s + 10) - 0.5).cross(n).normalize();
      t2.crossVectors(n, t1);
      n.copy(c).sub(C).normalize().lerp(new Vector3(0, 1, 0), 0.25).normalize();
      const shade = 0.5 + 0.5 * Math.min(1, c.distanceTo(C) / 3.2) * (0.75 + 0.25 * Math.max(0, n.y));
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => {
        v.copy(c).addScaledVector(t1, (a * size) / 2).addScaledVector(t2, (b * size) / 2);
        pos.push(v.x, v.y, v.z);
        nor.push(n.x, n.y, n.z);
        uv.push((a + 1) / 2, (b + 1) / 2);
        col.push(shade, shade, shade);
      });
      idx.push(q, q + 1, q + 2, q, q + 2, q + 3);
      q += 4;
    }
  });
  const crown = new BufferGeometry();
  crown.setAttribute("position", new Float32BufferAttribute(pos, 3));
  crown.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  crown.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  crown.setAttribute("color", new Float32BufferAttribute(col, 3));
  crown.setIndex(idx);
  const tp: BufferGeometry[] = [new CylinderGeometry(0.17, 0.4, 5.6, 10), ...[0, 1.3, 2.5, 3.8, 5].map((a, i) => {
      const b = new CylinderGeometry(0.05, 0.13, 2.6, 6);
      b.translate(0, 1.3, 0);
      b.rotateZ(0.75 + (i % 2) * 0.25);
      b.rotateY(a);
      b.translate(0, 3.3 + i * 0.35, 0);
      return b;
    })];
  tp[0].translate(0, 2.8, 0);
  for (const g of tp) {
    g.deleteAttribute("uv");
    g.setAttribute("color", new Float32BufferAttribute(new Float32Array(g.getAttribute("position").count * 3).fill(1), 3));
  }
  treeGeo = { crown, trunk: mergeGeometries(tp.map((g) => (g.index ? g.toNonIndexed() : g)))! };
  return treeGeo;
}
let distantCrown: BufferGeometry | null = null;
function treeProxyGeometry() {
  if (!distantCrown) {
    const crown = getTreeGeo().crown;
    distantCrown = crown.clone();
    const indices = crown.index!.array;
    distantCrown.setIndex(Array.from(indices).filter((_, i) => Math.floor(i / 6) % 3 === 0));
  }
  return distantCrown;
}
function InstancedTrees({ castShadow }: { castShadow: boolean }) {
  const trunkRef = useRef<InstancedMesh>(null);
  const crownRef = useRef<InstancedMesh>(null);
  const geo = useMemo(() => getTreeGeo(), []);
  const trunkMat = useMemo(() => shared("bark", 1.4, "#a08a74"), []);
  const crownMat = useMemo(() => leafMaterial("#ffffff"), []);
  useEffect(() => {
    const trunks = trunkRef.current;
    const crowns = crownRef.current;
    if (!trunks || !crowns) return;
    const dummy = new Object3D();
    const c = new Color();
    TREES.forEach((t, i) => {
      const s = t[2];
      dummy.position.set(t[0], 0, t[1]);
      dummy.rotation.set(0, i * 1.7, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      crowns.setMatrixAt(i, dummy.matrix);
      c.set(TREE_COLORS[i % TREE_COLORS.length]!);
      // Subtle organic brightness/warmth shift per tree
      const shift = 0.92 + rand(i * 19 + 7) * 0.16;
      c.multiplyScalar(shift);
      crowns.setColorAt(i, c);
    });
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
  }, []);
  return (
    <group dispose={null}>
      <instancedMesh ref={trunkRef} args={[geo.trunk, trunkMat, TREES.length]} castShadow={castShadow} receiveShadow />
      <instancedMesh ref={crownRef} args={[geo.crown, crownMat, TREES.length]} castShadow={castShadow} />
    </group>
  );
}

// 3 shared sculpted organic boulder variants — welded smooth normals + baked crevice vertex shading,
// rendered across all village rocks in just 3 draw calls instead of 1 high-poly sphere per rock.
let rockGeos: BufferGeometry[] | null = null;
function getRockGeos() {
  if (rockGeos) return rockGeos;
  rockGeos = [0, 1, 2].map((variant) => {
    const ico = new IcosahedronGeometry(1, 2);
    ico.deleteAttribute("normal");
    ico.deleteAttribute("uv");
    const geo = mergeVertices(ico);
    const p = geo.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const relief =
        0.74 +
        0.095 * Math.sin(x * 3.8 + z * 2.5 + variant * 2.3) +
        0.048 * Math.sin(y * 6.5 - x * 4.2 + variant) +
        0.024 * Math.cos(z * 9.0 + y * 5.0);
      p.setXYZ(i, x * relief * (1 + variant * 0.05), y * (relief + 0.04), z * relief * (1.04 - variant * 0.04));
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  });
  return rockGeos;
}

function InstancedRocks({ castShadow }: { castShadow: boolean }) {
  const refs = [useRef<InstancedMesh>(null), useRef<InstancedMesh>(null), useRef<InstancedMesh>(null)];
  const geos = useMemo(() => getRockGeos(), []);
  const mat = useMemo(() => shared("rock", 1.8, "#c2c4b8", 0.55), []);
  const buckets = useMemo(() => {
    const out: [number, number, number, number, number][][] = [[], [], []];
    ROCKS.forEach((r, i) => out[i % 3]!.push([r[0], r[1] * 0.6, r[2], r[3], i]));
    return out;
  }, []);
  useEffect(() => {
    const dummy = new Object3D();
    const c = new Color();
    buckets.forEach((list, bi) => {
      const mesh = refs[bi]!.current;
      if (!mesh || !list.length) return;
      list.forEach(([x, y, z, radius, idx], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0.2, idx, 0.1);
        dummy.scale.setScalar(radius);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        c.set(idx % 2 ? "#c7c8bc" : "#aeb6a8").multiplyScalar(0.94 + rand(idx * 13) * 0.12);
        mesh.setColorAt(i, c);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
  }, [buckets]);
  return (
    <group dispose={null} userData={{ cameraRoot: true }}>
      {buckets.map((list, bi) =>
        list.length > 0 ? (
          <instancedMesh
            key={bi}
            ref={refs[bi]}
            args={[geos[bi], mat, list.length]}
            castShadow={castShadow}
            receiveShadow
            userData={{ cameraObstacle: true }}
          />
        ) : null,
      )}
    </group>
  );
}

// Daylight sky: Rayleigh/Mie gradient, golden-hour sunset/dawn glow, sun disc, fast crisp clouds & night stars.
const SUN = new Vector3(-0.55, 0.62, 0.45).normalize();
const skyMaterial = new ShaderMaterial({
  side: BackSide,
  depthWrite: false,
  fog: false,
  uniforms: { uTime: { value: 0 }, sunDir: { value: SUN }, daylight: { value: 1 }, clouds: { value: 1 } },
  vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: `
    uniform float uTime; uniform vec3 sunDir; uniform float daylight; uniform float clouds; varying vec3 d;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    float fbm3(vec2 p){
      float v = 0.55 * noise(p);
      p = p * 2.04 + 7.1;
      v += 0.30 * noise(p);
      p = p * 2.03 + 13.7;
      v += 0.15 * noise(p);
      return v;
    }
    float fbm2(vec2 p){ return 0.65 * noise(p) + 0.35 * noise(p * 2.07 + 7.1); }
    void main(){
      vec3 n = normalize(d); float h = n.y;
      vec3 sd = normalize(sunDir);
      // Warm golden-hour twilight factor peaks during dawn/dusk transitions
      float twilight = smoothstep(0.05, 0.48, daylight) * (1.0 - smoothstep(0.55, 0.92, daylight));
      vec3 dayHorizon = mix(vec3(0.64, 0.77, 0.91), vec3(0.95, 0.62, 0.42), twilight * 0.72);
      vec3 dayTop = mix(vec3(0.11, 0.28, 0.64), vec3(0.18, 0.23, 0.48), twilight * 0.6);
      vec3 col = mix(dayHorizon, dayTop, pow(clamp(h, 0.0, 1.0), 0.52));
      // below the horizon: warm land bounce (matters for the IBL environment map)
      col = mix(vec3(0.22, 0.24, 0.15), col, smoothstep(-0.12, 0.02, h));
      float s = max(dot(n, sd), 0.0);
      vec3 sunGlow = mix(vec3(1.0, 0.88, 0.66), vec3(1.0, 0.58, 0.3), twilight);
      col += sunGlow * pow(s, 16.0) * 0.52 + vec3(1.0, 0.94, 0.82) * smoothstep(0.9984, 0.9994, s) * 9.0;
      if (h > 0.0 && clouds > 0.0) {
        vec2 p = n.xz / (h + 0.19);
        vec2 wind = vec2(uTime * 0.011, uTime * 0.004);
        vec2 pa = (p + wind) * 3.5;
        float mask = smoothstep(0.32, 0.66, fbm2(p * 0.45 + 7.0 + wind * 0.3));
        float dA = fbm3(pa);
        float cov = smoothstep(0.49, 0.71, dA) * mask;
        vec2 toSun = normalize(sd.xz + 1e-4) * 0.32;
        float lit = clamp(0.54 + (dA - fbm2(pa + toSun)) * 3.6, 0.0, 1.0);
        vec3 shade = mix(vec3(0.52, 0.58, 0.7), vec3(0.46, 0.38, 0.5), twilight);
        vec3 bright = mix(vec3(1.14, 1.11, 1.06), vec3(1.18, 0.82, 0.6), twilight);
        // Subtle silver-lining rim when clouds sit near the sun
        bright += sunGlow * pow(s, 6.0) * 0.32;
        float fade = smoothstep(0.0, 0.2, h);
        col = mix(col, mix(shade, bright, lit), cov * fade * 0.94);
      }
      vec3 moonDir = normalize(vec3(0.42, 0.38, -0.58));
      float moon = max(dot(n, moonDir), 0.0);
      float stars = smoothstep(0.9978, 1.0, hash(floor(n.xz / max(0.14, h + 0.22) * 145.0))) * smoothstep(0.05, 0.28, h);
      vec3 night = mix(vec3(0.04, 0.068, 0.115), vec3(0.007, 0.014, 0.032), smoothstep(0.0, 0.8, h));
      night += vec3(0.62, 0.78, 1.0) * (stars * 0.62 + smoothstep(0.99935, 0.99965, moon) * 1.6 + pow(moon, 28.0) * 0.09);
      gl_FragColor = vec4(mix(night, col, daylight), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
function Sky({ detailed }: { detailed: boolean }) {
  const ref = useRef<Group>(null),
    { gl, scene } = useThree();
  // image-based lighting from this same sky: deferred 1 frame so initial terrain load clears immediately!
  useEffect(() => {
    if (!detailed) return;
    let disposed = false;
    let rt: ReturnType<PMREMGenerator["fromScene"]> | null = null;
    const raf = requestAnimationFrame(() => {
      if (disposed) return;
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
    };
  }, [detailed, gl, scene]);
  useFrame(({ camera }, d) => {
    ref.current?.position.copy(camera.position);
    skyMaterial.uniforms.uTime.value += d;
    skyMaterial.uniforms.clouds.value = Number(detailed);
  });
  return (
    <group ref={ref}>
      <mesh material={skyMaterial}>
        <sphereGeometry args={[140, 32, 20]} />
      </mesh>
    </group>
  );
}
function RiverBankDecor() {
  const rockRef = useRef<InstancedMesh>(null);
  const reedRef = useRef<InstancedMesh>(null);
  const rockGeo = useMemo(() => new SphereGeometry(1, 10, 8), []);
  const reedGeo = useMemo(() => new ConeGeometry(0.07, 1, 4), []);
  const rockMat = useMemo(() => shared("rock", 1.6, "#b8baae"), []);
  const reedMat = useMemo(() => new MeshStandardMaterial({ roughness: 0.9 }), []);
  useEffect(() => () => { rockGeo.dispose(); reedGeo.dispose(); reedMat.dispose(); }, [rockGeo, reedGeo, reedMat]);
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
      <WaterSurface width={WORLD_HALF * 2 + 1} depth={10} position={[0, -0.38, -29]} river reducedMotion={reducedMotion} />
      <RiverBankDecor />
    </group>
  );
}
function Windmill() {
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
      <mesh position={[0, 8, 0]}>
        <coneGeometry args={[2, 3, 8]} />
        <meshStandardMaterial color="#675447" />
      </mesh>
      <group ref={blades} position={[0, 6, 1.5]}>
        {[0, Math.PI / 2, Math.PI, Math.PI * 1.5].map((a) => (
          <group rotation={[0, 0, a]} key={a}>
            <mesh position={[0, 2, 0]}>
              <boxGeometry args={[0.17, 4, 0.16]} />
              <meshStandardMaterial color="#5f4b32" />
            </mesh>
            <mesh position={[0.4, 2.3, 0]}>
              <boxGeometry args={[0.65, 2.5, 0.07]} />
              <meshStandardMaterial color="#d8c6a0" />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
function Stall({ x, z, rotation }: { x: number; z: number; rotation: number }) {
  const postMat = useMemo(() => shared("timber", 1.4, "#6e4e35", 0.4), []);
  const counterMat = useMemo(() => shared("wood", 1.3, "#c49c6e", 0.3), []);
  const trimMat = useMemo(() => shared("timber", 1.2, "#4f3622", 0.45), []);
  const creamCloth = useMemo(() => shared("canvas", 2.2, "#f0e4cd", 0.38), []);
  const crimsonCloth = useMemo(() => shared("canvas", 2.2, "#b5362c", 0.42), []);
  return (
    <group position={[x, 0, z]} rotation={[0, rotation, 0]}>
      {[-1, 1].flatMap((a) =>
        [-1, 1].map((b) => (
          <mesh key={`${a}${b}`} position={[a * 1.7, 1.2, b * 1]} castShadow material={postMat}>
            <cylinderGeometry args={[0.075, 0.088, 2.4, 8]} />
          </mesh>
        )),
      )}
      {/* Timber roof crossbeams */}
      {[-1, 1].map((b) => (
        <mesh key={`beam-${b}`} position={[0, 2.38, b * 1]} material={trimMat} castShadow>
          <boxGeometry args={[3.6, 0.1, 0.12]} />
        </mesh>
      ))}
      {/* Woven striped canvas canopy */}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh
          key={i}
          position={[-1.75 + i * 0.5, 2.55 - 0.06 * Math.abs(i - 3.5), 0]}
          rotation={[0.35, 0, 0]}
          castShadow
          material={i % 2 ? creamCloth : crimsonCloth}
        >
          <boxGeometry args={[0.5, 0.07, 2.55]} />
        </mesh>
      ))}
      {/* Front scalloped valance */}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh
          key={`val-${i}`}
          position={[-1.75 + i * 0.5, 2.12, 1.2]}
          material={i % 2 ? creamCloth : crimsonCloth}
        >
          <boxGeometry args={[0.48, 0.18, 0.04]} />
        </mesh>
      ))}
      {/* Planked counter & trim rail */}
      <mesh position={[0, 0.52, 0.7]} castShadow receiveShadow material={counterMat}>
        <boxGeometry args={[3.2, 1.04, 0.92]} />
      </mesh>
      <mesh position={[0, 1.06, 0.7]} castShadow material={trimMat}>
        <boxGeometry args={[3.34, 0.07, 1.04]} />
      </mesh>
      {/* Market goods & crate */}
      {["#d9a441", "#b8442e", "#6c9a4a"].map((c, i) => (
        <mesh key={c} position={[-1 + i, 1.22, 0.7]} castShadow>
          <sphereGeometry args={[0.2, 12, 10]} />
          <meshStandardMaterial color={c} roughness={0.72} />
        </mesh>
      ))}
      <mesh position={[0, 2.26, 1.18]}>
        <boxGeometry args={[0.2, 0.26, 0.2]} />
        <meshStandardMaterial color="#ffd27a" emissive="#ff9a3a" emissiveIntensity={1.25} />
      </mesh>
    </group>
  );
}
function InstancedCrates({ castShadow }: { castShadow: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const geo = useMemo(() => new BoxGeometry(1, 1, 1), []);
  const mat = useMemo(() => shared("wood", 0.9, "#d6a870"), []);
  useEffect(() => () => geo.dispose(), [geo]);
  const total = DECOR.crates.length * 3;
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D(), c = new Color();
    const stack: [number, number, number, number][] = [
      [0, 0.45, 0, 0.9],
      [1, 0.4, 0.2, 0.8],
      [0.4, 1.25, 0.1, 0.7],
    ];
    let idx = 0;
    for (const [cx, cz] of DECOR.crates) {
      stack.forEach(([ox, oy, oz, s], i) => {
        dummy.position.set(cx + ox, oy, cz + oz);
        dummy.rotation.set(0, i * 0.4, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
        mesh.setColorAt(idx++, c.set(i === 1 ? "#c6a47e" : "#ffffff"));
      });
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);
  return <instancedMesh ref={ref} args={[geo, mat, total]} castShadow={castShadow} receiveShadow />;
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
function Waterfall({ x, z }: { x: number; z: number }) {
  const tex = useMemo(() => {
    const t = waterTexture("#6cc8da", "#f2fbff", 240, 0.9);
    t.repeat.set(1.4, 3.8);
    return t;
  }, []);
  const foamTex = useMemo(() => {
    const t = waterTexture("#c4eef7", "#ffffff", 180, 0.75);
    t.repeat.set(2, 2.5);
    return t;
  }, []);
  const rockLight = useMemo(() => shared("rock", 2.4, "#b8b9be", 0.35), []);
  const rockDark = useMemo(() => shared("rock", 2.4, "#92949c", 0.45), []);
  const mossMat = useMemo(() => shared("grass", 2.2, "#4f692b", 0.55), []);
  useFrame((_, d) => {
    tex.offset.y -= d * 1.15;
    foamTex.offset.y -= d * 1.55;
  });
  return (
    <group position={[x, 0, z]}>
      {/* Natural tiered cliff boulders instead of plain boxes */}
      {[
        [0, 4.8, -0.4, 7.6, 5.2, 3.4, 0.1],
        [-5.6, 4.1, 0.6, 4.6, 4.4, 3.0, -0.25],
        [5.8, 4.3, 0.4, 4.8, 4.6, 3.2, 0.28],
        [-9.2, 2.6, 1.5, 3.4, 3.0, 2.6, 0.4],
        [9.4, 2.8, 1.4, 3.6, 3.2, 2.7, -0.35],
        [-3.4, 9.6, -1.2, 4.5, 2.4, 2.8, 0.15],
        [3.6, 9.4, -1.4, 4.2, 2.2, 2.6, -0.2],
      ].map((b, i) => (
        <mesh
          key={`cliff-${i}`}
          position={[b[0], b[1], b[2]]}
          rotation={[0.08 * (i % 3), b[6], 0.05 * (i % 2)]}
          scale={[b[3], b[4], b[5]]}
          castShadow
          receiveShadow
          material={i % 2 ? rockLight : rockDark}
        >
          <dodecahedronGeometry args={[1, 1]} />
        </mesh>
      ))}
      {/* Mossy upper ledges & stream bed */}
      <mesh position={[0, 10.1, -0.6]} scale={[6.8, 0.55, 3.2]} receiveShadow material={mossMat}>
        <dodecahedronGeometry args={[1, 1]} />
      </mesh>
      {/* Upper stream lip curving over the cliff */}
      <mesh position={[0, 10.22, 1.1]} rotation={[-Math.PI / 2 + 0.28, 0, 0]}>
        <planeGeometry args={[3.6, 3.0]} />
        <meshStandardMaterial map={tex} transparent opacity={0.86} roughness={0.18} metalness={0.15} />
      </mesh>
      {/* Primary cascading waterfall curtain + frothy inner sheet */}
      <mesh position={[0, 5.1, 2.9]} rotation={[-0.08, 0, 0]}>
        <planeGeometry args={[3.8, 10.1]} />
        <meshStandardMaterial map={tex} transparent opacity={0.84} roughness={0.14} metalness={0.1} depthWrite={false} />
      </mesh>
      <mesh position={[0, 4.8, 3.05]} rotation={[-0.1, 0, 0]}>
        <planeGeometry args={[2.6, 9.5]} />
        <meshStandardMaterial map={foamTex} transparent opacity={0.48} roughness={0.22} depthWrite={false} />
      </mesh>
      {/* Real animated water pool at the base */}
      <WaterSurface width={10.5} depth={7.4} position={[0, 0.07, 6.2]} river />
      {/* Natural river rocks ringing the plunge pool */}
      {[
        [-4.8, 0.55, 4.6, 1.3], [-5.4, 0.45, 7.1, 1.0], [-3.1, 0.4, 9.4, 1.15],
        [4.9, 0.55, 4.8, 1.35], [5.3, 0.45, 7.5, 1.05], [3.0, 0.38, 9.5, 1.1],
      ].map(([rx, ry, rz, rs], i) => (
        <mesh
          key={`pool-rock-${i}`}
          position={[rx, ry, rz]}
          rotation={[i * 0.4, i * 0.9, 0]}
          scale={[rs, rs * 0.65, rs * 0.9]}
          castShadow
          receiveShadow
          material={i % 2 ? rockDark : rockLight}
        >
          <dodecahedronGeometry args={[1, 1]} />
        </mesh>
      ))}
      {/* Soft plunge-pool mist */}
      {[
        [-1.3, 0.65, 3.6, 1.5],
        [0, 0.85, 3.9, 1.85],
        [1.3, 0.65, 3.6, 1.5],
      ].map(([mx, my, mz, mr], i) => (
        <mesh key={`mist-${i}`} position={[mx, my, mz]} scale={[1.3, 0.7, 1.1]}>
          <sphereGeometry args={[mr, 12, 10]} />
          <meshBasicMaterial color="#eaf9fc" transparent opacity={0.15} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}
function Slabs({ castShadow }: { castShadow: boolean }) {
  // low mossy stone slabs batched into 2 InstancedMeshes; solid colliders come from SLABS in @clash/shared
  const baseRef = useRef<InstancedMesh>(null);
  const mossRef = useRef<InstancedMesh>(null);
  const boxGeo = useMemo(() => new BoxGeometry(1, 1, 1), []);
  const rockMat = useMemo(() => shared("rock", 1.4, "#c2c0b8"), []);
  const mossMat = useMemo(() => new MeshStandardMaterial({ color: "#5a7030", roughness: 1 }), []);
  useEffect(() => () => { boxGeo.dispose(); mossMat.dispose(); }, [boxGeo, mossMat]);
  useEffect(() => {
    const base = baseRef.current, moss = mossRef.current;
    if (!base || !moss) return;
    const dummy = new Object3D(), c = new Color();
    SLABS.forEach((s, i) => {
      dummy.position.set(s.x, s.h / 2, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s.w, s.h, s.w * 0.8);
      dummy.updateMatrix();
      base.setMatrixAt(i, dummy.matrix);
      base.setColorAt(i, c.set(i % 3 ? "#ffffff" : "#e5e5ea"));
      dummy.position.set(s.x, s.h + 0.02, s.z);
      dummy.scale.set(s.w * 0.96, 0.08, s.w * 0.76);
      dummy.updateMatrix();
      moss.setMatrixAt(i, dummy.matrix);
    });
    base.instanceMatrix.needsUpdate = true;
    if (base.instanceColor) base.instanceColor.needsUpdate = true;
    moss.instanceMatrix.needsUpdate = true;
    base.computeBoundingSphere();
    moss.computeBoundingSphere();
  }, []);
  return (
    <group dispose={null}>
      <instancedMesh ref={baseRef} args={[boxGeo, rockMat, SLABS.length]} castShadow={castShadow} receiveShadow />
      <instancedMesh ref={mossRef} args={[boxGeo, mossMat, SLABS.length]} />
    </group>
  );
}
function Decor({ castShadow }: { castShadow: boolean }) {
  return (
    <>
      <CampfireProp />
      <InstancedCrates castShadow={castShadow} />
      {DECOR.stalls.map((s) => (
        <Lod key={`${s[0]}-${s[1]}`} x={s[0]} z={s[1]} near={45}>
          <Stall x={s[0]} z={s[1]} rotation={s[2]} />
        </Lod>
      ))}
      <Lanterns />
      <Crystals x={DECOR.crystals[0][0]} z={DECOR.crystals[0][1]} color="#6fd8e6" glow="#37b9d6" />
      <Crystals x={DECOR.crystals[1][0]} z={DECOR.crystals[1][1]} color="#b07cf0" glow="#8a4fe0" />
      <Crystals x={DECOR.crystals[2][0]} z={DECOR.crystals[2][1]} color="#f0516a" glow="#e02a4a" />
      <Lod x={DECOR.waterfall[0]} z={DECOR.waterfall[1]} near={130}>
        <Waterfall x={DECOR.waterfall[0]} z={DECOR.waterfall[1]} />
      </Lod>
      <Slabs castShadow={castShadow} />
      {/* beam of light rising from the crystal altar */}
      <mesh position={[0, 60, -44]}>
        <cylinderGeometry args={[0.5, 1.4, 120, 12, 1, true]} />
        <meshBasicMaterial color="#7be4ee" transparent opacity={0.08} depthWrite={false} blending={AdditiveBlending} fog={false} side={DoubleSide} />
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
      <Decor castShadow={detailed} />
      <StaticWorldColliders />
      <Sky detailed />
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
            <Building def={d} />
          </Lod>
        );
      })}
      <InstancedTrees castShadow={detailed} />
      <InstancedRocks castShadow={detailed} />
      <Grass quality={quality} reducedMotion={reducedMotion} />
      <Biomes quality={quality} />
      {connection && <ArenaScoreboard connection={connection} />}
      <Lod x={26} z={-39} near={75}>
        <Windmill />
      </Lod>
      <Farm crops={crops} />
      <SettlementBuildings construction={construction} />
      <HubDistricts reducedMotion={reducedMotion} settlementStage={settlementStage} />
      <group position={[0, 0, -44]}>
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
      <group position={[-5, 0, 7]}>
        <mesh position={[0, 1, 0]} castShadow>
          <cylinderGeometry args={[0.09, 0.12, 2, 6]} />
          <meshStandardMaterial color="#5d4b34" />
        </mesh>
        <mesh position={[0, 1.9, 0]}>
          <boxGeometry args={[1.5, 0.5, 0.16]} />
          <meshStandardMaterial color="#785c3a" />
        </mesh>
      </group>
    </>
  );
}
// World never needs to re-render when the HUD state changes; memo keeps thousands of nodes out of React's diff.
export default memo(World);
