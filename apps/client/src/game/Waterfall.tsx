import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, NormalBlending, ShaderMaterial } from "three";
import { shared, worldDaylightFactor } from "./materials";
import { WaterSurface } from "./Water";
import { waterfallMaterial } from "./water-material";

// The sheet's path from the upper stream over the lip and down in front of the cliff: [height, forward]
const PATH: [number, number][] = [[10.52, -1.4], [10.5, 0.6], [10.36, 1.7], [9.9, 2.5], [9.0, 3.05], [7.4, 3.45], [5.2, 3.75], [2.8, 3.95], [0.05, 4.1]];
const FALL_LENGTH = PATH.slice(1).reduce((sum, [y, z], i) => sum + Math.hypot(y - PATH[i]![0], z - PATH[i]![1]), 0);

function sheetGeometry(width: number, forward: number) {
  const across = 14, position: number[] = [], uv: number[] = [], index: number[] = [];
  let fallen = 0;
  PATH.forEach(([y, z], j) => {
    if (j) fallen += Math.hypot(y - PATH[j - 1]![0], z - PATH[j - 1]![1]);
    for (let i = 0; i <= across; i++) {
      const u = i / across, x = (u - 0.5) * width * (0.86 + 0.24 * (j / (PATH.length - 1)));
      // the middle of the sheet bows out further than its edges
      position.push(x, y, z + forward + (j > 2 ? 0.35 * Math.cos((u - 0.5) * Math.PI) : 0));
      uv.push(u, fallen);
      if (j && i) {
        const a = j * (across + 1) + i, up = a - across - 1;
        index.push(up - 1, a - 1, up, up, a - 1, a);
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** soft puffs: `spray` droplets leap and fall back, mist rolls outward and thins */
function particles(count: number, spray: boolean, time: { value: number }) {
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.abs(Math.sin(i * 12.9898 + (spray ? 4 : 0)) * 43758.5453) % 1;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(seed, 3));
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: spray ? AdditiveBlending : NormalBlending,
    uniforms: { uTime: time, uDay: worldDaylightFactor, uColor: { value: new Color(spray ? "#dff0f2" : "#e8f3f5") } },
    vertexShader: `uniform float uTime; varying float vAlpha;
      void main() {
        float life = fract(uTime * ${spray ? "(0.8 + position.y * 0.5)" : "(0.14 + position.y * 0.08)"} + position.z);
        float a = position.x * 6.283;
        vec3 at = vec3((position.x - 0.5) * 3.6, 0.1, 4.2 + (position.y - 0.5) * 0.7);
        ${spray ? "at += vec3(cos(a) * 1.1 * life, (2.2 + position.z * 2.0) * life * (1.0 - life), abs(sin(a)) * 1.3 * life);"
          : "at += vec3(cos(a) * 1.7 * life, 0.25 + 1.7 * life * (0.4 + position.y), sin(a) * 0.5 + 2.2 * life);"}
        vAlpha = ${spray ? "(1.0 - life) * 0.13" : "sin(life * 3.1416) * 0.13"};
        vec4 view = modelViewMatrix * vec4(at, 1.0);
        gl_Position = projectionMatrix * view;
        // metres to pixels; the canvas height is close enough to 900 for soft puffs
        gl_PointSize = min(${spray ? "0.04 + 0.09 * position.y" : "0.9 + 1.5 * life"}, 3.0) * projectionMatrix[1][1] * 450.0 / -view.z;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uDay; varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(uColor * (0.18 + 0.82 * uDay), vAlpha * smoothstep(1.0, ${spray ? "0.1" : "0.0"}, d));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return { geometry, material };
}

export function Waterfall({ x, z, reducedMotion }: { x: number; z: number; reducedMotion: boolean }) {
  const time = useRef({ value: 0 });
  const water = useMemo(() => ({
    sheets: [sheetGeometry(4.2, 0), sheetGeometry(2.9, 0.16)],
    material: waterfallMaterial(time.current, FALL_LENGTH),
    clouds: [particles(26, false, time.current), particles(260, true, time.current)],
  }), []);
  useEffect(() => () => {
    water.sheets.forEach((g) => g.dispose());
    water.material.dispose();
    water.clouds.forEach((c) => { c.geometry.dispose(); c.material.dispose(); });
  }, [water]);
  const rockLight = useMemo(() => shared("rock", 2.4, "#b8b9be", 0.35), []);
  const rockDark = useMemo(() => shared("rock", 2.4, "#92949c", 0.45), []);
  const mossMat = useMemo(() => shared("grass", 2.2, "#4f692b", 0.55), []);
  useFrame((_, d) => { if (!reducedMotion) time.current.value += Math.min(d, 0.05); });
  return (
    <group position={[x, 0, z]}>
      {[
        [0, 4.8, -0.4, 7.6, 5.2, 3.4, 0.1],
        [-5.6, 4.1, 0.6, 4.6, 4.4, 3.0, -0.25],
        [5.8, 4.3, 0.4, 4.8, 4.6, 3.2, 0.28],
        [-9.2, 2.6, 1.5, 3.4, 3.0, 2.6, 0.4],
        [9.4, 2.8, 1.4, 3.6, 3.2, 2.7, -0.35],
        [-4.6, 9.4, -1.2, 3.4, 2.2, 2.8, 0.15],
        [4.7, 9.2, -1.4, 3.3, 2.1, 2.6, -0.2],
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
          <dodecahedronGeometry args={[1, 2]} />
        </mesh>
      ))}
      {/* mossy ledge carrying the upper stream */}
      <mesh position={[0, 9.95, -0.8]} scale={[6.4, 0.5, 2.9]} receiveShadow material={mossMat}>
        <dodecahedronGeometry args={[1, 2]} />
      </mesh>
      {water.sheets.map((g, i) => <mesh key={i} geometry={g} material={water.material} renderOrder={3 + i} />)}
      <WaterSurface width={11} depth={9} position={[0, 0.07, 5.8]} kind="pool" reducedMotion={reducedMotion} />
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
          <dodecahedronGeometry args={[1, 2]} />
        </mesh>
      ))}
      {!reducedMotion && water.clouds.map((c, i) => <points key={i} geometry={c.geometry} material={c.material} frustumCulled={false} renderOrder={6 + i} />)}
    </group>
  );
}
