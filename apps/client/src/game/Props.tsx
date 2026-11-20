import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  Points,
  PointsMaterial,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DECOR } from "@clash/shared";
import { CAMPFIRE_LOGS } from "./seats";
import { Lod } from "./lod";
import { shared } from "./materials";

const rnd = (n: number) => {
  const s = Math.sin(n * 12.9898 + 1.7) * 43758.5453;
  return s - Math.floor(s);
};
const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3();
type V3 = [number, number, number];
function G(geo: BufferGeometry, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]) {
  _m.compose(_p.set(...p), _q.setFromEuler(_e.set(...r)), _s.set(...s));
  geo.applyMatrix4(_m);
  return geo.index ? geo.toNonIndexed() : geo;
}
const merge = (g: BufferGeometry[]) => mergeGeometries(g)!;
function glowTexture(inner: string, outer = "rgba(255,160,60,0)") {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!,
    gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.35, "rgba(255,170,70,0.35)");
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// =============================== street lantern ===============================
// wrought-iron post on a stone plinth, scroll brackets, a four-post glass lantern with a flame,
// a pointed cap with finial and a soft halo. Geometry is built once and shared by every lantern.
let LANTERN: { iron: BufferGeometry; stone: BufferGeometry; glass: BufferGeometry; flame: BufferGeometry } | null = null;
function lanternGeo() {
  if (LANTERN) return LANTERN;
  const PI = Math.PI,
    top = 2.62; // lantern floor height
  const iron = merge([
    G(new CylinderGeometry(0.036, 0.05, 2.3, 10), [0, 1.43, 0]), // pole
    G(new CylinderGeometry(0.07, 0.09, 0.14, 10), [0, 0.35, 0]), // base collar
    ...[0.62, 1.15, 2.2].map((y) => G(new TorusGeometry(0.052, 0.013, 6, 14), [0, y, 0], [PI / 2, 0, 0])),
    G(new CylinderGeometry(0.075, 0.04, 0.12, 10), [0, 2.48, 0]), // neck
    G(new BoxGeometry(0.27, 0.035, 0.27), [0, top, 0]), // lantern floor
    G(new BoxGeometry(0.29, 0.03, 0.29), [0, top + 0.37, 0]), // rim
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => G(new CylinderGeometry(0.011, 0.011, 0.36, 6), [sx * 0.115, top + 0.19, sz * 0.115]))),
    G(new ConeGeometry(0.22, 0.17, 4), [0, top + 0.47, 0], [0, PI / 4, 0]), // cap
    G(new SphereGeometry(0.03, 8, 6), [0, top + 0.6, 0]), // finial
    G(new ConeGeometry(0.014, 0.1, 6), [0, top + 0.67, 0]),
    // scroll brackets either side of the neck
    ...[-1, 1].map((s) => G(new TorusGeometry(0.1, 0.009, 5, 14, PI), [s * 0.09, 2.3, 0], [0, 0, s > 0 ? 0 : PI])),
  ]);
  const stone = merge([
    G(new BoxGeometry(0.36, 0.2, 0.36), [0, 0.1, 0]),
    G(new BoxGeometry(0.27, 0.12, 0.27), [0, 0.25, 0]),
  ]);
  const glass = merge([G(new BoxGeometry(0.2, 0.34, 0.2), [0, top + 0.2, 0])]);
  const flame = merge([G(new ConeGeometry(0.04, 0.16, 6), [0, top + 0.14, 0]), G(new SphereGeometry(0.03, 6, 5), [0, top + 0.07, 0])]);
  LANTERN = { iron, stone, glass, flame };
  return LANTERN;
}
const lanternMats = {
  iron: null as MeshStandardMaterial | null,
  glass: null as MeshStandardMaterial | null,
  flame: null as MeshBasicMaterial | null,
  halo: null as SpriteMaterial | null,
};
function getLanternMats() {
  lanternMats.iron ??= new MeshStandardMaterial({ color: "#2a2a30", metalness: 0.75, roughness: 0.42 });
  lanternMats.glass ??= new MeshStandardMaterial({ color: "#ffe6b0", emissive: "#ffa83a", emissiveIntensity: 1.5, roughness: 0.3, transparent: true, opacity: 0.93 });
  lanternMats.flame ??= new MeshBasicMaterial({ color: "#fff6c8", fog: false });
  lanternMats.halo ??= new SpriteMaterial({ map: glowTexture("rgba(255,220,150,0.9)"), blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false, opacity: 0.22 });
  return lanternMats as { iron: MeshStandardMaterial; glass: MeshStandardMaterial; flame: MeshBasicMaterial; halo: SpriteMaterial };
}
export function Lantern({ x, z, illuminates = false }: { x: number; z: number; illuminates?: boolean }) {
  const g = lanternGeo(),
    m = getLanternMats(),
    stone = useMemo(() => shared("stone", 0.8, "#cfcac0", 1.5), []);
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={g.iron} material={m.iron} castShadow />
      <mesh geometry={g.stone} material={stone} castShadow receiveShadow />
      <mesh geometry={g.glass} material={m.glass} />
      <mesh geometry={g.flame} material={m.flame} />
      <sprite material={m.halo} position={[0, 2.85, 0]} scale={[2.4, 2.4, 1]} />
      {illuminates && <pointLight position={[0, 2.85, 0]} color="#ffc784" intensity={72} distance={24} />}
    </group>
  );
}
export function Lanterns() {
  const m = getLanternMats();
  // one shared flicker for every lantern (cheap)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime,
      f = 1 + Math.sin(t * 7.3) * 0.06 + Math.sin(t * 13.1) * 0.04;
    m.glass.emissiveIntensity = 1.5 * f;
    m.halo.opacity = 0.22 * f;
  });
  return (
    <>
      {DECOR.lanternZ.flatMap((z) =>
        DECOR.lanternX.map((x) => (
          <Lod key={`${x}${z}`} x={x} z={z} near={80}>
            <Lantern x={x} z={z} />
          </Lod>
        )),
      )}
    </>
  );
}

// ================================ campfire ================================
// stone ring, charred crossed logs with glowing embers, shader flames (3 crossed ribbons),
// rising sparks, a warm ground glow and log seats around it.
const FIRE_FRAG = `
  uniform float uTime; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
  void main(){
    vec2 uv = vUv;
    float x = (uv.x - 0.5) * 2.0;
    float t = uTime;
    x += (n(vec2(uv.x * 3.0, uv.y * 2.2 - t * 1.9)) - 0.5) * 0.7 * uv.y;
    float width = (1.0 - uv.y) * 0.95;
    float shape = smoothstep(width, width * 0.25, abs(x));
    float flick = n(vec2(uv.x * 4.0 + 3.0, uv.y * 3.2 - t * 2.8));
    float body = shape * smoothstep(1.0, 0.05, uv.y + flick * 0.4);
    vec3 col = mix(vec3(0.95, 0.15, 0.02), vec3(1.0, 0.62, 0.08), smoothstep(0.0, 0.55, body + (1.0 - uv.y) * 0.3));
    col = mix(col, vec3(1.0, 0.95, 0.65), smoothstep(0.5, 0.95, body * (1.0 - uv.y) * 1.7));
    gl_FragColor = vec4(col, clamp(body * 1.5, 0.0, 1.0));
  }`;
const SPARKS = 28;
export function Campfire({ x, z, withSeats = true }: { x: number; z: number; withSeats?: boolean }) {
  const light = useRef<PointLight>(null),
    embers = useRef<Group>(null),
    sparks = useRef<Points>(null),
    fireMat = useMemo(
      () =>
        new ShaderMaterial({
          uniforms: { uTime: { value: 0 } },
          vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
          fragmentShader: FIRE_FRAG,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          side: DoubleSide,
          fog: false,
        }),
      [],
    ),
    sparkMat = useMemo(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 32;
      const g = c.getContext("2d")!,
        gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, "rgba(255,240,180,1)");
      gr.addColorStop(1, "rgba(255,120,30,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, 32, 32);
      return new PointsMaterial({ map: new CanvasTexture(c), size: 0.1, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, color: "#ffb060" });
    }, []),
    sparkGeo = useMemo(() => {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(new Float32Array(SPARKS * 3), 3));
      return g;
    }, []),
    groundGlow = useMemo(() => new SpriteMaterial({ map: glowTexture("rgba(255,170,80,0.65)"), blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false, opacity: 0.55 }), []),
    stones = useMemo(
      () =>
        Array.from({ length: 13 }, (_, i) => {
          const a = (i / 13) * Math.PI * 2 + rnd(i) * 0.2,
            r = 0.78 + rnd(i + 5) * 0.1,
            s = 0.16 + rnd(i + 9) * 0.1;
          return { x: Math.cos(a) * r, z: Math.sin(a) * r, s, a, ry: rnd(i + 2) * 6 };
        }),
      [],
    ),
    logs = useMemo(() => [0, 1.26, 2.5, 3.8, 5.05].map((a, i) => ({ a, len: 0.85 + rnd(i) * 0.25, r: 0.065 + rnd(i + 3) * 0.025 })), []),
    seats = CAMPFIRE_LOGS;
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    fireMat.uniforms.uTime.value = t;
    if (light.current) light.current.intensity = 14 + Math.sin(t * 11) * 3 + Math.sin(t * 5.3) * 2 + Math.sin(t * 23) * 1.2;
    groundGlow.opacity = 0.5 + Math.sin(t * 9) * 0.05 + Math.sin(t * 17) * 0.04;
    embers.current?.children.forEach((e, i) => {
      const m = (e as unknown as { material: MeshBasicMaterial }).material;
      m.color.setRGB(1, 0.3 + 0.25 * (0.5 + 0.5 * Math.sin(t * 3 + i * 1.7)), 0.05);
    });
    // sparks: drift up with sway, respawn at the logs (unmounted while the Lod is far away)
    if (!sparks.current) return;
    const p = sparkGeo.getAttribute("position"),
      life = (sparks.current.userData.life ??= Array.from({ length: SPARKS }, (_, i) => rnd(i) * 2)) as number[];
    for (let i = 0; i < SPARKS; i++) {
      life[i] += dt * (0.35 + rnd(i + 11) * 0.4);
      if (life[i] > 2) life[i] = 0;
      const l = life[i];
      p.setXYZ(i, Math.sin(l * 3 + i) * 0.25 * l + (rnd(i) - 0.5) * 0.3, 0.3 + l * 1.4, Math.cos(l * 2.6 + i * 2) * 0.25 * l + (rnd(i + 4) - 0.5) * 0.3);
    }
    p.needsUpdate = true;
  });
  useEffect(
    () => () => {
      fireMat.dispose();
      sparkGeo.dispose();
    },
    [fireMat, sparkGeo],
  );
  const rock = useMemo(() => shared("rock", 1.2, "#bdbab0", 1.5), []),
    bark = useMemo(() => shared("bark", 0.9, "#5a4a40", 2), []);
  return (
    <group position={[x, 0, z]}>
      <Lod x={x} z={z} near={70}>
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.8, 20]} />
          <meshStandardMaterial color="#231e1a" roughness={1} />
        </mesh>
        {stones.map((s, i) => (
          <mesh key={i} position={[s.x, s.s * 0.5, s.z]} rotation={[0.2, s.ry, 0.1]} scale={[1, 0.72, 0.9]} castShadow receiveShadow material={rock}>
            <dodecahedronGeometry args={[s.s, 0]} />
          </mesh>
        ))}
        {logs.map((l, i) => (
          <group key={i} rotation={[0, l.a, 0]}>
            <mesh position={[0.36, 0.15 + (i % 2) * 0.07, 0]} rotation={[0, 0, 1.28]} castShadow material={bark}>
              <cylinderGeometry args={[l.r, l.r * 1.1, l.len, 8]} />
            </mesh>
          </group>
        ))}
        <group ref={embers}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <mesh key={i} position={[Math.cos(i * 1.05) * 0.28, 0.16 + (i % 2) * 0.06, Math.sin(i * 1.05) * 0.28]}>
              <boxGeometry args={[0.16, 0.07, 0.1]} />
              <meshBasicMaterial color="#ff7a20" fog={false} />
            </mesh>
          ))}
        </group>
        {/* flames: three crossed ribbons */}
        {[0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => (
          <mesh key={a} position={[0, 1.08, 0]} rotation={[0, a, 0]} material={fireMat} renderOrder={3}>
            <planeGeometry args={[1.35, 2.1]} />
          </mesh>
        ))}
        <points ref={sparks} geometry={sparkGeo} material={sparkMat} frustumCulled={false} />
        <sprite material={groundGlow} position={[0, 0.06, 0]} scale={[4.4, 4.4, 1]} />
        {/* log seats */}
        {withSeats && seats.map((s, i) => (
          <mesh key={i} position={[s.x, 0.17, s.z]} rotation={[0, -s.a + Math.PI / 2, Math.PI / 2]} castShadow receiveShadow material={bark}>
            <cylinderGeometry args={[0.16, 0.17, 1.35, 10]} />
          </mesh>
        ))}
      </Lod>
      <pointLight ref={light} position={[0, 1.1, 0]} color="#ff9b45" intensity={14} distance={16} castShadow={false} />
    </group>
  );
}
export function CampfireProp() {
  return <Campfire x={DECOR.campfire[0]} z={DECOR.campfire[1]} />;
}
