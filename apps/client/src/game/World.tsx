import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Float32BufferAttribute,
  Vector3,
  CanvasTexture,
  Color,
  DoubleSide,
  DirectionalLight,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  Object3D,
  RepeatWrapping,
  SRGBColorSpace,
  type Group,
} from "three";
import {
  BUILDINGS,
  DOOR_COLLIDERS,  DECOR,
  HOUSES,
  MAP_COLLIDERS,
  ROCKS,
  SLABS,
  TREES,
} from "@clash/shared";
import { Building } from "./Buildings";
import { groundMaterial, leafMaterial, shared, worldMaterial } from "./materials";
import { Effects } from "./Effects";
import { CylinderGeometry, ShaderMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { doorHandles } from "./doors";
import { Lod, LodTicker, houseImpostor, rockImpostor, treeImpostor, windmillImpostor } from "./lod";
import { Farm } from "./Farm";
import { CampfireProp, Lanterns } from "./Props";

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
    const STEP = 4, X0 = -200, X1 = 200, Z0 = -210, Z1 = 150,
      nx = (X1 - X0) / STEP + 1, nz = (Z1 - Z0) / STEP + 1,
      pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3),
      idx: number[] = [], c = new Color();
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = X0 + i * STEP, z = Z0 + j * STEP,
          // distance outside the playable box (x ±72, z -72..72)
          dx = Math.max(Math.abs(x) - 72, 0), dz = Math.max(Math.abs(z) - 72, 0),
          d = Math.hypot(dx, dz), inside = Math.abs(x) < 72 && Math.abs(z) < 72;
        let y: number;
        if (inside) y = -3;
        else if (d < 14) y = -0.1 + d * 0.02;
        else {
          const ramp = Math.min(1, (d - 14) / 120), r = ramp * ramp * (3 - 2 * ramp),
            n = fbm2(x * 0.018, z * 0.018),
            ridge = 1 - Math.abs(fbm2(x * 0.011 + 9, z * 0.011) * 2 - 1),
            raw = r * (24 + n * 40 + ridge * 52),
            t = raw / 9,
            terrace = (Math.floor(t) + Math.min(1, Math.max(0, (t % 1 - 0.55) / 0.45))) * 9;
          y = 0.1 + raw * 0.45 + terrace * 0.55;
        }
        const k = (j * nx + i) * 3;
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
        const g = fbm2(x * 0.06, z * 0.06);
        if (y > 40 + g * 10) c.set("#eef0f2");           // snow
        else if (y > 22 + g * 8) c.set(g > 0.5 ? "#7c7a76" : "#6a6862"); // rock
        else if (y > 13 + g * 6) c.set("#66743e");       // high meadow
        else c.set(g > 0.55 ? "#5c7234" : "#4e662e");    // grass
        // bake distance haze into the colour (cheaper and prettier than scene fog here)
        c.lerp(HAZE, Math.min(0.45, Math.max(0, (d - 20) / 260)));
        col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
      }
    for (let j = 0; j < nz - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, cc = a + nx, dd = cc + 1;
        idx.push(a, cc, b, b, cc, dd);
      }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }, []);
  return (
    <mesh geometry={geometry} receiveShadow frustumCulled={false}>
      <meshStandardMaterial vertexColors roughness={1} fog={false} />
    </mesh>
  );
}
// Leafy tree: ONE crown mesh of alpha-cut leaf cards scattered over the crown volume + ONE trunk mesh.
// Card normals point away from the crown centre, so the whole crown shades like a soft volume.
let treeGeo: { crown: BufferGeometry; trunk: BufferGeometry } | null = null;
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
    for (let k = 0, cards = Math.round(r * r * 11); k < cards; k++) {
      const s = bi * 131 + k * 17,
        th = rand(s + 1) * 6.283, cz = rand(s + 2) * 2 - 1, sr = Math.sqrt(1 - cz * cz),
        size = 1 + rand(s + 4) * 0.8;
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
function Tree({
  x,
  z,
  scale,
  index,
}: {
  x: number;
  z: number;
  scale: number;
  index: number;
}) {
  const geo = getTreeGeo(),
    color = TREE_COLORS[index % 5];
  return (
    <group position={[x, 0, z]} scale={scale} rotation={[0, index * 1.7, 0]}>
      <mesh geometry={geo.trunk} castShadow>
        <primitive object={shared("bark", 1.4, "#a08a74")} attach="material" />
      </mesh>
      <mesh geometry={geo.crown} castShadow>
        <primitive object={leafMaterial(color)} attach="material" />
      </mesh>
    </group>
  );
}
// One tuft = 9 thin curved blades; instanced thousands of times for lush ground cover.
function tuftGeometry() {
  const pos: number[] = [],
    nor: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => {
    pos.push(...a, ...b, ...c);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  };
  for (let k = 0; k < 9; k++) {
    const a = rand(k + 1) * 6.28,
      r = rand(k + 20) * 0.24,
      cx = Math.cos(a) * r,
      cz = Math.sin(a) * r,
      f = rand(k + 40) * 3.14,
      fx = Math.cos(f),
      fz = Math.sin(f),
      h = 0.2 + rand(k + 60) * 0.25,
      w = 0.013 + rand(k + 80) * 0.01,
      lean = (0.04 + rand(k + 100) * 0.16) * (k % 2 ? 1 : -1),
      lx = Math.cos(a + 1.6) * lean,
      lz = Math.sin(a + 1.6) * lean;
    const bl = [cx - fx * w, 0, cz - fz * w],
      br = [cx + fx * w, 0, cz + fz * w],
      ml = [cx - fx * w * 0.6 + lx * 0.4, h * 0.55, cz - fz * w * 0.6 + lz * 0.4],
      mr = [cx + fx * w * 0.6 + lx * 0.4, h * 0.55, cz + fz * w * 0.6 + lz * 0.4],
      tip = [cx + lx, h, cz + lz];
    tri(bl, br, ml);
    tri(br, mr, ml);
    tri(ml, mr, tip);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  return g;
}
const GRASS_COUNT = { low: 5000, medium: 14000, high: 30000 },
  GRASS_RADIUS = { low: 24, medium: 34, high: 46 },
  CELL = 16;
function Vegetation({ quality }: { quality: "low" | "medium" | "high" }) {
  const max = GRASS_COUNT[quality],
    radius = GRASS_RADIUS[quality],
    group = useRef<Group>(null),
    flowers = useRef<InstancedMesh>(null),
    cells = useRef<InstancedMesh[]>([]),
    acc = useRef(1),
    time = useRef({ value: 0 }),
    geometry = useMemo(tuftGeometry, []);
  // Wind sway bends the blade tips; roots are darker for depth, tips catch the sunset.
  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ roughness: 1, side: DoubleSide });
    m.onBeforeCompile = (s) => {
      s.uniforms.uTime = time.current;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying float vH;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vH = clamp(position.y / 0.45, 0.0, 1.0);
          vec3 ip = vec3(instanceMatrix[3]);
          float w = sin(uTime * 1.5 + ip.x * 0.3 + ip.z * 0.23) + 0.5 * sin(uTime * 3.1 + ip.z * 0.9 + ip.x * 0.4);
          transformed.x += w * vH * vH * 0.07;
          transformed.z += w * vH * vH * 0.04;`,
        );
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vH;")
        // blades are lit like the ground they stand on (both faces), so the meadow reads as one surface
        .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);")
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\ndiffuseColor.rgb *= mix(0.68, 1.12, vH);\ndiffuseColor.rgb += vec3(0.05, 0.045, 0.0) * vH * vH;",
        );
    };
    return m;
  }, []);
  // Grass lives in 16m cells; only cells near the camera are drawn (the ground texture covers the rest).
  useFrame(({ camera }, d) => {
    time.current.value += d;
    acc.current += d;
    if (acc.current < 0.2) return;
    acc.current = 0;
    for (const m of cells.current)
      m.visible =
        Math.hypot(m.userData.cx - camera.position.x, m.userData.cz - camera.position.z) <
        radius + CELL;
  });
  useEffect(() => {
    const temp = new Object3D(),
      col = new Color(),
      greens = ["#566f2c", "#6a8236", "#4a6428", "#7a8a3c", "#8a8c48", "#42602a"],
      petals = ["#f3d65a", "#f7f3e8", "#e8708f", "#a590e8", "#ff9a4a"],
      buckets = new Map<string, { m: Object3D["matrix"][]; c: Color[]; cx: number; cz: number }>();
    let count = 0,
      flowerCount = 0;
    for (let i = 0; i < max * 2 && count < max; i++) {
      // dense near the playable area, thinner toward the edges
      const wide = rand(i * 5 + 3) > 0.78,
        x = (rand(i * 5 + 1) - 0.5) * (wide ? 140 : 100),
        z = wide
          ? -72 + rand(i * 5 + 2) * 140
          : rand(i * 5 + 4) > 0.15
            ? -22 + rand(i * 5 + 2) * 70
            : -70 + rand(i * 5 + 2) * 34;
      if (
        Math.hypot(x - DECOR.campfire[0], z - DECOR.campfire[1]) < 3.2 ||
        Math.abs(x) < 2.3 ||
        (z < -23.5 && z > -34.5) ||
        z > 70 ||
        HOUSES.some(
          (h) =>
            Math.abs(x - h.x) < h.width / 2 + 0.8 &&
            Math.abs(z - h.z) < h.depth / 2 + 0.8,
        )
      )
        continue;
      temp.position.set(x, 0, z);
      temp.rotation.set(0, rand(i + 8) * 6.28, 0);
      temp.scale.set(0.8 + rand(i + 6) * 0.6, 0.7 + rand(i + 12) * 0.9, 0.8 + rand(i + 7) * 0.6);
      temp.updateMatrix();
      const gx = Math.floor(x / CELL),
        gz = Math.floor(z / CELL),
        key = `${gx},${gz}`;
      let b = buckets.get(key);
      if (!b)
        buckets.set(key, (b = { m: [], c: [], cx: (gx + 0.5) * CELL, cz: (gz + 0.5) * CELL }));
      b.m.push(temp.matrix.clone());
      b.c.push(new Color(greens[i % greens.length]));
      count++;
      if (i % 28 === 0 && flowerCount < 900) {
        temp.position.set(x + 0.2, 0.2 + rand(i) * 0.12, z);
        temp.rotation.set(0, 0, 0);
        temp.scale.setScalar(0.035 + rand(i + 2) * 0.02);
        temp.updateMatrix();
        flowers.current?.setMatrixAt(flowerCount, temp.matrix);
        flowers.current?.setColorAt(
          flowerCount,
          col.set(petals[(i / 28) % petals.length | 0]),
        );
        flowerCount++;
      }
    }
    const g = group.current!,
      made: InstancedMesh[] = [];
    for (const b of buckets.values()) {
      const mesh = new InstancedMesh(geometry, material, b.m.length);
      b.m.forEach((mat, j) => {
        mesh.setMatrixAt(j, mat);
        mesh.setColorAt(j, b.c[j]);
      });
      mesh.userData = { cx: b.cx, cz: b.cz };
      mesh.computeBoundingSphere();
      g.add(mesh);
      made.push(mesh);
    }
    cells.current = made;
    const f = flowers.current;
    if (f) {
      f.count = flowerCount;
      f.instanceMatrix.needsUpdate = true;
      if (f.instanceColor) f.instanceColor.needsUpdate = true;
    }
    return () => {
      made.forEach((m) => {
        g.remove(m);
        m.dispose();
      });
      cells.current = [];
    };
  }, [max, geometry, material]);
  return (
    <>
      <group ref={group} />
      <instancedMesh ref={flowers} args={[undefined, undefined, 900]}>
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
    </>
  );
}
// Daylight sky: blue zenith, hazy horizon, sun glow and drifting clouds. Values are linear light;
// the tonemapping/colorspace chunks make it match the lit scene on screen and stay HDR for the env map.
const SUN = new Vector3(-0.55, 0.62, 0.45).normalize();
const skyMaterial = new ShaderMaterial({
  side: BackSide,
  depthWrite: false,
  fog: false,
  uniforms: { uTime: { value: 0 }, sunDir: { value: SUN } },
  vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: `
    uniform float uTime; uniform vec3 sunDir; varying vec3 d;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    float fbm(vec2 p){ float v = 0.0, a = 0.5; for(int i=0;i<4;i++){ v += a*noise(p); p = p*2.03 + 7.1; a *= 0.5; } return v; }
    void main(){
      vec3 n = normalize(d); float h = n.y;
      vec3 sd = normalize(sunDir);
      vec3 horizon = vec3(0.6, 0.73, 0.88), top = vec3(0.1, 0.25, 0.6);
      vec3 col = mix(horizon, top, pow(clamp(h, 0.0, 1.0), 0.5));
      // below the horizon: the colour of light bouncing off the land (matters for the environment map)
      col = mix(vec3(0.2, 0.22, 0.14), col, smoothstep(-0.12, 0.02, h));
      float s = max(dot(n, sd), 0.0);
      col += vec3(1.0, 0.86, 0.62) * pow(s, 20.0) * 0.45 + vec3(1.0, 0.92, 0.78) * smoothstep(0.9985, 0.9995, s) * 12.0;
      if (h > 0.0) {
        vec2 p = n.xz / (h + 0.18);
        vec2 wind = vec2(uTime * 0.012, uTime * 0.004);
        // scattered cumulus puffs, clustered by a large-scale mask
        vec2 pa = (p + wind) * 3.6;
        float mask = smoothstep(0.32, 0.66, fbm(p * 0.45 + 7.0 + wind * 0.3));
        float dA = fbm(pa);
        float cov = smoothstep(0.5, 0.7, dA) * mask;
        // self-shadowing: compare density a step toward the sun
        vec2 toSun = normalize(sd.xz + 1e-4) * 0.35;
        float lit = clamp(0.5 + (dA - fbm(pa + toSun)) * 4.0, 0.0, 1.0);
        vec3 shade = vec3(0.5, 0.56, 0.68);
        vec3 bright = vec3(1.15, 1.12, 1.08);
        float fade = smoothstep(0.0, 0.2, h);
        col = mix(col, mix(shade, bright, lit), cov * fade * 0.95);
        // thin high cirrus streaks
        float ci = smoothstep(0.5, 0.85, fbm(vec2(p.x * 0.5, p.y * 2.2) + wind * 0.6 + 21.0)) * 0.4;
        col = mix(col, bright, ci * fade * (1.0 - cov));
      }
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
function Sky() {
  const ref = useRef<Group>(null),
    { gl, scene } = useThree();
  // image-based lighting from this same sky: metal, water and skin pick up real sky reflections
  useEffect(() => {
    const pm = new PMREMGenerator(gl),
      s = new Scene();
    s.add(new Mesh(new SphereGeometry(10, 32, 16), skyMaterial));
    const rt = pm.fromScene(s, 0.03);
    pm.dispose();
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.55;
    return () => {
      scene.environment = null;
      rt.dispose();
    };
  }, [gl, scene]);
  useFrame(({ camera }, d) => {
    ref.current?.position.copy(camera.position);
    skyMaterial.uniforms.uTime.value += d;
  });
  return (
    <group ref={ref}>
      <mesh material={skyMaterial}>
        <sphereGeometry args={[140, 32, 20]} />
      </mesh>
    </group>
  );
}
// Flowing river surface: scrolling ripple normals, fresnel sky reflection, sun glints, depth colour and shore foam.
function WaterSurface() {
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: { value: 0 }, sunDir: { value: SUN } },
        vertexShader: `varying vec3 wp; varying vec2 vUv;
          void main(){ vUv = uv; wp = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0); }`,
        fragmentShader: `uniform float uTime; uniform vec3 sunDir; varying vec3 wp; varying vec2 vUv;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
          float fbm(vec2 p){ return 0.55*noise(p) + 0.3*noise(p*2.1+3.7) + 0.15*noise(p*4.3+9.1); }
          void main(){
            vec2 flow = vec2(uTime * 0.55, 0.0);
            vec2 p = wp.xz * 0.9;
            float h0 = fbm(p - flow), hx = fbm(p + vec2(0.12, 0.0) - flow), hz = fbm(p + vec2(0.0, 0.12) - flow);
            const float CHOP = 1.5;
            float s0 = fbm(wp.xz * 2.2 + vec2(-uTime * 0.25, uTime * 0.18));
            vec3 N = normalize(vec3((h0 - hx) * CHOP + (s0 - 0.5) * 0.12, 1.0, (h0 - hz) * CHOP + (s0 - 0.5) * 0.1));
            vec3 V = normalize(cameraPosition - wp);
            float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
            vec3 R = reflect(-V, N);
            vec3 sky = mix(vec3(0.42, 0.55, 0.72), vec3(0.14, 0.28, 0.56), clamp(R.y * 1.6, 0.0, 1.0));
            float edge = min(vUv.y, 1.0 - vUv.y) * 2.0;
            vec3 col = mix(vec3(0.16, 0.3, 0.26), vec3(0.03, 0.12, 0.14), smoothstep(0.1, 0.7, edge));
            col = mix(col, sky, clamp(fres * 0.75 + 0.12, 0.0, 1.0));
            float spec = pow(max(dot(reflect(-normalize(sunDir), N), V), 0.0), 70.0);
            col += vec3(1.0, 0.92, 0.78) * spec * 3.0;
            float foam = smoothstep(0.32, 0.1, edge + (fbm(wp.xz * 3.2 - flow * 1.5) - 0.5) * 0.18);
            col = mix(col, vec3(0.8, 0.82, 0.8), foam * 0.7);
            float d = length(cameraPosition - wp);
            col = mix(col, vec3(0.42, 0.53, 0.66), smoothstep(70.0, 190.0, d));
            gl_FragColor = vec4(col, mix(0.82, 0.97, clamp(edge * 2.0, 0.0, 1.0)));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );
  useFrame((_, d) => {
    mat.uniforms.uTime.value += d;
  });
  return (
    <mesh position={[0, -0.38, -29]} rotation={[-Math.PI / 2, 0, 0]} material={mat} renderOrder={2}>
      <planeGeometry args={[145, 10]} />
    </mesh>
  );
}
function River() {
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
        <planeGeometry args={[145, 10]} />
        <primitive object={bedMat} attach="material" />
      </mesh>
      {/* sloped banks, south then north */}
      {[
        [-24.8, -tilt],
        [-33.2, -(Math.PI - tilt)],
      ].map(([z, r]) => (
        <mesh key={z} position={[0, -0.48, z]} rotation={[r, 0, 0]}>
          <planeGeometry args={[145, slope]} />
          <primitive object={bankMat} attach="material" />
        </mesh>
      ))}
      <WaterSurface />
      {/* reeds and river rocks along both banks */}
      {[0, 1, 2, 3, 4].map((bucket) => (
        <Lod key={bucket} x={-52 + bucket * 26} z={-29} near={45} r={14}>
      {Array.from({ length: 70 }, (_, i) => {
        const x = (rand(i + 200) - 0.5) * 130,
          south = i % 2 === 0,
          z = south ? -24.1 - rand(i) * 0.6 : -33.9 + rand(i + 1) * 0.6,
          h = 0.7 + rand(i + 5) * 0.8;
        if (Math.min(4, Math.floor((x + 65) / 26)) !== bucket) return null;
        return i % 5 === 0 ? (
          <mesh key={i} position={[x, -0.15, z]} rotation={[0.3, i, 0.2]} castShadow>
            <dodecahedronGeometry args={[0.3 + rand(i + 3) * 0.35, 0]} />
            <primitive object={shared("rock", 1.6, "#b8baae")} attach="material" />
          </mesh>
        ) : (
          <mesh key={i} position={[x, h / 2 - 0.1, z]} rotation={[0, 0, (rand(i + 9) - 0.5) * 0.3]}>
            <coneGeometry args={[0.07, h, 4]} />
            <meshStandardMaterial color={i % 3 ? "#5a6e34" : "#7a7a44"} />
          </mesh>
        );
      })}
        </Lod>
      ))}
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
  return (
    <group position={[x, 0, z]} rotation={[0, rotation, 0]}>
      {[-1, 1].flatMap((a) =>
        [-1, 1].map((b) => (
          <mesh key={`${a}${b}`} position={[a * 1.7, 1.2, b * 1]} castShadow>
            <cylinderGeometry args={[0.07, 0.08, 2.4, 6]} />
            <meshStandardMaterial color="#5a4230" />
          </mesh>
        )),
      )}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} position={[-1.75 + i * 0.5, 2.55 - 0.06 * Math.abs(i - 3.5), 0]} rotation={[0.35, 0, 0]} castShadow>
          <boxGeometry args={[0.5, 0.07, 2.5]} />
          <meshStandardMaterial color={i % 2 ? "#f1e6d2" : "#c2362e"} roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[0, 0.55, 0.7]} castShadow>
        <boxGeometry args={[3.2, 1.1, 0.9]} />
        <primitive object={shared("wood", 1, "#d8b890")} attach="material" />
      </mesh>
      {["#d9a441", "#b8442e", "#6c9a4a"].map((c, i) => (
        <mesh key={c} position={[-1 + i, 1.2, 0.7]}>
          <sphereGeometry args={[0.22, 10, 8]} />
          <meshStandardMaterial color={c} />
        </mesh>
      ))}
      <mesh position={[0, 2.3, 1.15]}>
        <boxGeometry args={[0.22, 0.28, 0.22]} />
        <meshStandardMaterial color="#ffd27a" emissive="#ff9a3a" emissiveIntensity={1.2} />
      </mesh>
    </group>
  );
}
function Crates({ x, z, rotation = 0 }: { x: number; z: number; rotation?: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, rotation, 0]}>
      {[
        [0, 0.45, 0, 0.9],
        [1, 0.4, 0.2, 0.8],
        [0.4, 1.25, 0.1, 0.7],
      ].map((p, i) => (
        <mesh key={i} position={[p[0], p[1], p[2]]} rotation={[0, i * 0.4, 0]} castShadow receiveShadow>
          <boxGeometry args={[p[3], p[3], p[3]]} />
          <primitive object={shared("wood", 0.9, i === 1 ? "#b08a64" : "#d6a870")} attach="material" />
        </mesh>
      ))}
    </group>
  );
}
function Crystals({ x, z, color, glow }: { x: number; z: number; color: string; glow: string }) {
  return (
    <group position={[x, 0, z]}>
      <Lod x={x} z={z} near={70}>
      {[
        [0, 0.9, 0, 0.5, 1.8, 0],
        [0.6, 0.55, 0.3, 0.32, 1.1, 0.4],
        [-0.5, 0.45, 0.2, 0.28, 0.9, -0.5],
        [0.1, 0.4, -0.6, 0.26, 0.8, 0.2],
      ].map((c, i) => (
        <mesh key={i} position={[c[0], c[1], c[2]]} rotation={[c[5], i, c[5]]} scale={[c[3], c[4], c[3]]}>
          <octahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color={color} emissive={glow} emissiveIntensity={1.4} roughness={0.15} metalness={0.2} flatShading transparent opacity={0.92} />
        </mesh>
      ))}
      </Lod>
      <pointLight position={[0, 1.2, 0]} color={glow} intensity={6} distance={9} />
    </group>
  );
}
function Waterfall({ x, z }: { x: number; z: number }) {
  const tex = useMemo(() => {
    const t = waterTexture("#8fd6e4", "#ffffff", 220, 0.9);
    t.repeat.set(1, 4);
    return t;
  }, []);
  useFrame((_, d) => {
    tex.offset.y -= d * 0.9;
  });
  return (
    <group position={[x, 0, z]}>
      {[
        [0, 5, 0, 16, 10, 6],
        [-9, 3, 1, 6, 6, 5],
        [9, 3.5, 1, 6, 7, 5],
        [-4, 10.4, -1, 9, 2.4, 4],
      ].map((b, i) => (
        <mesh key={i} position={[b[0], b[1], b[2]]} rotation={[0, (i - 1.5) * 0.04, 0]} castShadow receiveShadow>
          <boxGeometry args={[b[3], b[4], b[5]]} />
          <primitive object={shared("rock", 3, i % 2 ? "#c8c7d2" : "#b8b8c4")} attach="material" />
        </mesh>
      ))}
      <mesh position={[0, 10.15, 0]}>
        <boxGeometry args={[16, 0.35, 6]} />
        <meshStandardMaterial color="#5a7030" roughness={1} />
      </mesh>
      <mesh position={[0, 5, 3.06]}>
        <planeGeometry args={[3.4, 10]} />
        <meshBasicMaterial map={tex} transparent opacity={0.85} fog={false} />
      </mesh>
      <mesh position={[0, 0.04, 6.5]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[4.6, 24]} />
        <meshStandardMaterial color="#5fb2c4" metalness={0.4} roughness={0.15} transparent opacity={0.88} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[(i - 1) * 1.3, 0.8 + i * 0.2, 4]}>
          <sphereGeometry args={[1.2, 10, 8]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.14} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}
function Slabs() {
  // low mossy stone slabs; solid colliders come from the same SLABS list in @clash/shared
  return (
    <>
      {SLABS.map((s, i) => (
        <Lod key={i} x={s.x} z={s.z} near={75}>
          <group position={[s.x, 0, s.z]}>
            <mesh position={[0, s.h / 2, 0]} castShadow receiveShadow>
              <boxGeometry args={[s.w, s.h, s.w * 0.8]} />
              <primitive object={shared("rock", 1.4, i % 3 ? "#c2c0b8" : "#adadb2")} attach="material" />
            </mesh>
            <mesh position={[0, s.h + 0.02, 0]}>
              <boxGeometry args={[s.w * 0.96, 0.08, s.w * 0.76]} />
              <meshStandardMaterial color="#5a7030" roughness={1} />
            </mesh>
          </group>
        </Lod>
      ))}
    </>
  );
}
function Decor() {
  return (
    <>
      <CampfireProp />
      {DECOR.crates.map((c) => (
        <Lod key={c[0]} x={c[0]} z={c[1]} near={55}>
          <Crates x={c[0]} z={c[1]} />
        </Lod>
      ))}
      {DECOR.stalls.map((s) => (
        <Lod key={s[0]} x={s[0]} z={s[1]} near={65}>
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
      <Slabs />
      {/* beam of light rising from the crystal altar */}
      <mesh position={[0, 60, -44]}>
        <cylinderGeometry args={[0.5, 1.4, 120, 12, 1, true]} />
        <meshBasicMaterial color="#7be4ee" transparent opacity={0.08} depthWrite={false} blending={AdditiveBlending} fog={false} side={DoubleSide} />
      </mesh>
    </>
  );
}
function World({
  quality,
}: {
  quality: "low" | "medium" | "high";
}) {
  const ground = useMemo(() => groundMaterial([DECOR.campfire[0], DECOR.campfire[1]]), []);
  const sun = useRef<DirectionalLight>(null);
  useFrame(({ camera }) => {
    if (!sun.current) return;
    // Spend the shadow map around the player instead of the world origin.
    const { x, z } = camera.position;
    sun.current.position.set(x + SUN.x * 60, SUN.y * 60, z + SUN.z * 60);
    sun.current.target.position.set(x, 0, z);
    sun.current.target.updateMatrixWorld();
  });
  return (
    <>
      <color attach="background" args={["#aebfd0"]} />
      <fog attach="fog" args={["#aebfd0", 50, 150]} />
      <hemisphereLight args={["#c8dcf5", "#6a7048", 0.45]} />
      <directionalLight
        ref={sun}
        position={[SUN.x * 60, SUN.y * 60, SUN.z * 60]}
        color="#fff0dc"
        intensity={3.1}
        castShadow
        shadow-mapSize={[
          quality === "high" ? 2048 : quality === "medium" ? 1024 : 512,
          quality === "high" ? 2048 : quality === "medium" ? 1024 : 512,
        ]}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
        shadow-camera-far={110}
        shadow-normalBias={0.012}
        shadow-bias={-0.0001}
      />
      <directionalLight position={[-20, 12, -16]} color="#b9d3ef" intensity={0.45} />
      {quality !== "low" && <Effects />}
      <LodTicker quality={quality} />
      <Decor />
      <RigidBody type="fixed" colliders={false}>
        {MAP_COLLIDERS.map((o) => (
          <CuboidCollider
            key={o.id}
            position={o.position}
            args={[o.size[0] / 2, o.size[1] / 2, o.size[2] / 2]}
          />
        ))}
        {/* door colliders: always present, filtered per player by the open-door bitmask */}
        {DOOR_COLLIDERS.map((o, i) => (
          <CuboidCollider
            key={o.id}
            ref={(c) => {
              if (c) doorHandles.set(c.handle, i);
            }}
            position={o.position}
            args={[o.size[0] / 2, o.size[1] / 2, o.size[2] / 2]}
          />
        ))}
      </RigidBody>
      <Sky />
      {[
        [24, 96],
        [-53, 38],
      ].map(([z, depth]) => (
        <mesh key={z} position={[0, 0, z]} rotation={[-Math.PI / 2, 0, 0]} material={ground} receiveShadow>
          <planeGeometry args={[144, depth]} />
        </mesh>
      ))}
      <River />
      <group position={[0, 0, -29]}>
        {Array.from({ length: 18 }, (_, i) => (
          <mesh
            key={i}
            position={[0, 0.18, -5 + i * 0.58]}
            receiveShadow
            castShadow
          >
            <boxGeometry args={[5, 0.25, 0.5]} />
            <primitive object={shared("wood", 1.2, i % 2 ? "#d6ccba" : "#e6d9c0")} attach="material" />
          </mesh>
        ))}
        {[-1, 1].flatMap((side) =>
          [-4.4, -1.5, 1.5, 4.4].map((z) => (
            <mesh
              key={`${side}${z}`}
              position={[side * 2.4, 0.6, z]}
              castShadow
            >
              <boxGeometry args={[0.25, 1.5, 0.25]} />
              <meshStandardMaterial color="#7b6e56" />
            </mesh>
          )),
        )}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 2.4, 1.2, 0]}>
            <boxGeometry args={[0.15, 0.15, 10]} />
            <meshStandardMaterial color="#5b513e" />
          </mesh>
        ))}
      </group>
      {BUILDINGS.map((d) => {
        const h = HOUSES.find((x) => x.id === d.id)!,
          img = houseImpostor(d.id, h.width, h.height);
        return (
          <Lod key={d.id} x={h.x} z={h.z} near={d.id === "castle" ? 170 : 125} r={Math.max(h.width, h.depth) / 2} camera image={{ ...img, x: h.x, z: h.z, cy: img.h / 2 }}>
            <Building def={d} />
          </Lod>
        );
      })}
      {TREES.map((t, i) => {
        const img = treeImpostor(TREE_COLORS[i % 5]),
          s = t[2];
        return (
          <Lod
            key={i}
            x={t[0]}
            z={t[1]}
            near={115}
            image={{ map: img.map, w: img.w * s, h: img.h * s, cy: img.cy * s }}
          >
            <Tree x={t[0]} z={t[1]} scale={s} index={i} />
          </Lod>
        );
      })}
      {ROCKS.map((r, i) => (
        <Lod
          key={i}
          x={r[0]}
          z={r[2]}
          near={85}
          camera
          image={rockImpostor(r[3], r[1] * 0.6, i % 2 ? "#929383" : "#858a7c")}
        >
          <mesh
            userData={{ cameraObstacle: true }}
            position={[r[0], r[1] * 0.6, r[2]]}
            rotation={[0.2, i, 0.1]}
            castShadow
            receiveShadow
          >
            <dodecahedronGeometry args={[r[3], 0]} />
            <primitive object={shared("rock", 2.2, i % 2 ? "#d2d0c2" : "#c2c6b8")} attach="material" />
          </mesh>
        </Lod>
      ))}
      <Vegetation quality={quality} />
      <Lod x={26} z={-39} near={110} image={{ ...windmillImpostor(), cy: 5.5 }}>
        <Windmill />
      </Lod>
      <Farm />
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
        <pointLight
          position={[0, 2, 0]}
          color="#83e3e9"
          intensity={4}
          distance={7}
        />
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
