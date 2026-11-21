import { useCallback, useEffect, useMemo } from "react";
import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  ConeGeometry,
  Object3D,
  PlaneGeometry,
  SphereGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CROP_PLOTS, FARM, FENCES, type CropKind, type CropView, type LandmarkBox } from "@clash/shared";
import { timberPartsGeometry } from "./camp-geometry";
import { Lod } from "./lod";
import { shared } from "./materials";

const rnd = (n: number) => {
  const s = Math.sin(n * 12.9898 + 4.1) * 43758.5453;
  return s - Math.floor(s);
};
// paint a geometry with one vertex colour so a single merged mesh can hold several colours
function paint(g: BufferGeometry, c: string) {
  const col = new Color(c),
    n = g.getAttribute("position").count,
    a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute("color", new Float32BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}
const at = (g: BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0) => {
  g.rotateX(rx);
  g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
};
function cropGeometry(crop: string): BufferGeometry {
  const parts: BufferGeometry[] = [];
  if (crop === "wheat")
    for (let i = 0; i < 4; i++) {
      const ox = (rnd(i) - 0.5) * 0.16,
        oz = (rnd(i + 9) - 0.5) * 0.16,
        lean = (rnd(i + 4) - 0.5) * 0.25;
      parts.push(paint(at(new CylinderGeometry(0.012, 0.02, 0.95, 4), ox, 0.47, oz, 0, lean), "#c9b45a"));
      parts.push(paint(at(new ConeGeometry(0.05, 0.26, 5), ox + lean * -0.45, 1.02, oz, 0, lean), "#e6c65a"));
    }
  else if (crop === "corn") {
    parts.push(paint(at(new CylinderGeometry(0.035, 0.05, 2.1, 6), 0, 1.05, 0), "#5f9a3a"));
    for (let i = 0; i < 6; i++) {
      const g = new PlaneGeometry(0.62, 0.1);
      g.rotateY((i * Math.PI) / 3);
      g.translate(0, 0.5 + i * 0.28, 0);
      parts.push(paint(at(g, 0.22 * Math.cos(i * 1.05), 0, 0.22 * Math.sin(i * 1.05), 0, i % 2 ? -0.5 : 0.5), "#6fb043"));
    }
    parts.push(paint(at(new CylinderGeometry(0.06, 0.05, 0.4, 6), 0.1, 1.35, 0, 0, -0.2), "#e8c850"));
  } else if (crop === "cabbage") {
    const a = new IcosahedronGeometry(0.26, 1);
    a.scale(1, 0.8, 1);
    parts.push(paint(at(a, 0, 0.2, 0), "#7cb860"));
    const b = new IcosahedronGeometry(0.34, 1);
    b.scale(1, 0.38, 1);
    parts.push(paint(at(b, 0, 0.14, 0), "#4f8a3c"));
  } else {
    const a = new SphereGeometry(0.32, 10, 8);
    a.scale(1, 0.75, 1);
    parts.push(paint(at(a, 0, 0.24, 0), "#e8801c"));
    parts.push(paint(at(new CylinderGeometry(0.03, 0.04, 0.16, 5), 0, 0.5, 0), "#5a7a30"));
  }
  return mergeGeometries(parts)!;
}
const SPACING: Record<string, number> = { wheat: 0.5, corn: 1.0, cabbage: 0.8, pumpkin: 1.4 };
const SOIL: Record<string, string> = { wheat: "#6a5236", corn: "#5a4630", cabbage: "#5c4a34", pumpkin: "#66503a" };

type FieldLayout = { crop: CropKind; x0: number; x1: number; z0: number; z1: number };
function FieldProxy({ f, stage }: { f: FieldLayout; stage: number }) {
  const cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2;
  const width = f.x1 - f.x0, depth = f.z1 - f.z0;
  const cropColor = { wheat: "#b7a157", corn: "#6f9346", cabbage: "#73995a", pumpkin: "#a98b49" }[f.crop];
  return <group>
    <mesh position={[cx, 0.025, cz]} rotation={[-Math.PI / 2, 0, 0]} material={shared("dirt", 2.2, SOIL[f.crop], 3)}><planeGeometry args={[width, depth]} /></mesh>
    {stage > 0 && Array.from({ length: 8 }, (_, row) => <mesh key={row} position={[f.x0 + (row + 0.5) * width / 8, 0.035, cz]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[width / 11, depth - 1]} /><meshStandardMaterial color={cropColor} roughness={1} />
    </mesh>)}
  </group>;
}
const cropGeoCache = new Map<string, BufferGeometry>();
function getCropGeometry(crop: string): BufferGeometry {
  let cached = cropGeoCache.get(crop);
  if (!cached) cropGeoCache.set(crop, (cached = cropGeometry(crop)));
  return cached;
}
function Field({ f, stage = 3 }: { f: FieldLayout; stage?: number }) {
  const geometry = useMemo(() => getCropGeometry(f.crop), [f.crop]);
  const sp = SPACING[f.crop],
    nx = Math.floor((f.x1 - f.x0 - 1.2) / sp),
    nz = Math.floor((f.z1 - f.z0 - 1.2) / sp),
    count = nx * nz;
  const populate = useCallback((m: InstancedMesh | null) => {
    if (!m) return;
    const o = new Object3D(),
      c = new Color(), seedling = new Color("#71994d");
    let i = 0;
    for (let a = 0; a < nx; a++)
      for (let b = 0; b < nz; b++) {
        const k = a * 131 + b;
        o.position.set(f.x0 + 0.6 + a * sp + (rnd(k) - 0.5) * sp * 0.25, 0.04, f.z0 + 0.6 + b * sp + (rnd(k + 7) - 0.5) * sp * 0.25);
        o.rotation.set(0, rnd(k + 3) * 6.28, 0);
        const s = (0.8 + rnd(k + 5) * 0.45) * (stage === 1 ? 0.3 : stage === 2 ? 0.68 : 1);
        o.scale.set(s, s * (0.85 + rnd(k + 11) * 0.3), s);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, c.setScalar(0.85 + rnd(k + 2) * 0.3).lerp(seedling, stage === 3 ? 0 : 0.35));
        i++;
      }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [nx, nz, sp, f.x0, f.z0, stage]);
  const cx = (f.x0 + f.x1) / 2,
    cz = (f.z0 + f.z1) / 2,
    w = f.x1 - f.x0,
    d = f.z1 - f.z0;
  return (
    <Lod x={cx} z={cz} near={70} r={Math.hypot(w, d) / 2} proxy={<FieldProxy f={f} stage={stage} />}>
      <mesh position={[cx, 0.02, cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[w, d]} />
        <primitive object={shared("dirt", 2.2, SOIL[f.crop], 3)} attach="material" />
      </mesh>
      {stage > 0 && <instancedMesh ref={populate} args={[geometry, undefined, count]} frustumCulled={false}>
        <meshStandardMaterial vertexColors roughness={0.9} side={2} />
      </instancedMesh>}
    </Lod>
  );
}
function FenceModel({ length, alongX, x, z, detailed = true }: { length: number; alongX: boolean; x: number; z: number; detailed?: boolean }) {
  const geometry = useMemo(() => {
    const count = Math.max(1, Math.round(length / (detailed ? 2.4 : 8)));
    const boxes: LandmarkBox[] = [0.45, 0.9].map(y => ({ x: 0, y, z: 0, w: length, h: 0.09, d: 0.07, color: "#ffffff" }));
    for (let i = 0; i <= count; i++) boxes.push({ x: -length / 2 + i * length / count, y: 0.6, z: 0, w: 0.14, h: 1.2, d: 0.14, color: "#ffffff" });
    return timberPartsGeometry(boxes, false);
  }, [length, detailed]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh position={[x, 0, z]} rotation={[0, alongX ? 0 : -Math.PI / 2, 0]} geometry={geometry} material={shared("wood", 0.9, "#cdb894", 2)} castShadow={detailed} />;
}
function Fences() {
  return <>{FENCES.map((s, i) => {
    const alongX = s.z0 === s.z1, length = alongX ? s.x1 - s.x0 : s.z1 - s.z0;
    const x = (s.x0 + s.x1) / 2, z = (s.z0 + s.z1) / 2;
    return <Lod key={i} x={x} z={z} near={70} r={length / 2} proxy={<FenceModel length={length} alongX={alongX} x={x} z={z} detailed={false} />}>
      <FenceModel length={length} alongX={alongX} x={x} z={z} />
    </Lod>;
  })}</>;
}
function Scarecrow({ x, z }: { x: number; z: number }) {
  return (
    <Lod x={x} z={z} near={70}>
      <group position={[x, 0, z]}>
        <mesh position={[0, 1, 0]} castShadow><cylinderGeometry args={[0.05, 0.06, 2, 6]} /><meshStandardMaterial color="#6a4a2a" /></mesh>
        <mesh position={[0, 1.55, 0]} castShadow><boxGeometry args={[1.5, 0.08, 0.08]} /><meshStandardMaterial color="#6a4a2a" /></mesh>
        <mesh position={[0, 1.2, 0]} castShadow><boxGeometry args={[0.55, 0.8, 0.3]} /><meshStandardMaterial color="#8a5a3a" roughness={1} /></mesh>
        <mesh position={[0, 1.85, 0]} castShadow><sphereGeometry args={[0.24, 10, 8]} /><meshStandardMaterial color="#d8c08a" roughness={1} /></mesh>
        <mesh position={[0, 2.1, 0]} castShadow><coneGeometry args={[0.36, 0.34, 8]} /><meshStandardMaterial color="#4a3a2a" /></mesh>
        <mesh position={[0, 2.0, 0]}><cylinderGeometry args={[0.38, 0.38, 0.05, 10]} /><meshStandardMaterial color="#4a3a2a" /></mesh>
        {[-0.75, 0.75].map((s) => (
          <mesh key={s} position={[s, 1.45, 0]} rotation={[0, 0, s > 0 ? 0.4 : -0.4]}><boxGeometry args={[0.08, 0.35, 0.05]} /><meshStandardMaterial color="#d6b45a" roughness={1} /></mesh>
        ))}
      </group>
    </Lod>
  );
}
function HayBale({ x, z, i }: { x: number; z: number; i: number }) {
  return (
    <Lod x={x} z={z} near={70}>
      <group position={[x, 0.5, z]} rotation={[0, i * 0.4, 0]}>
        <mesh castShadow receiveShadow><boxGeometry args={[1.6, 1, 1.2]} /><meshStandardMaterial color="#d8b85a" roughness={1} /></mesh>
        {[-0.45, 0.45].map((s) => (
          <mesh key={s} position={[s, 0, 0]}><boxGeometry args={[0.05, 1.03, 1.23]} /><meshStandardMaterial color="#7a6a3a" /></mesh>
        ))}
      </group>
    </Lod>
  );
}
function Well({ x, z }: { x: number; z: number }) {
  const stone = useMemo(() => shared("stone", 1.2, "#ffffff", 2), []);
  return (
    <Lod x={x} z={z} near={80}>
      <group position={[x, 0, z]}>
        <mesh position={[0, 0.5, 0]} material={stone} castShadow><cylinderGeometry args={[1, 1.08, 1, 14]} /></mesh>
        <mesh position={[0, 0.78, 0]}><cylinderGeometry args={[0.8, 0.8, 0.05, 14]} /><meshStandardMaterial color="#3a7a9a" roughness={0.2} metalness={0.3} /></mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.95, 1.5, 0]} castShadow><boxGeometry args={[0.12, 2, 0.12]} /><meshStandardMaterial color="#5a3a22" /></mesh>
        ))}
        <mesh position={[0, 2.5, 0]} rotation={[0, 0, 0]} castShadow><coneGeometry args={[1.6, 0.9, 4]} /><meshStandardMaterial color="#8a4a30" roughness={1} /></mesh>
        <mesh position={[0, 1.9, 0]}><boxGeometry args={[1.9, 0.08, 0.08]} /><meshStandardMaterial color="#5a3a22" /></mesh>
        <mesh position={[0.3, 1.5, 0]}><cylinderGeometry args={[0.18, 0.15, 0.26, 8]} /><meshStandardMaterial color="#6a4a2a" /></mesh>
      </group>
    </Lod>
  );
}
function Silo({ x, z }: { x: number; z: number }) {
  return (
    <Lod x={x} z={z} near={100}>
      <group position={[x, 0, z]}>
        <mesh position={[0, 4.25, 0]} castShadow receiveShadow><cylinderGeometry args={[2.1, 2.2, 8.5, 16]} /><meshStandardMaterial color="#c9c6bc" roughness={0.7} metalness={0.2} /></mesh>
        {[1.5, 3.5, 5.5, 7.5].map((y) => (
          <mesh key={y} position={[0, y, 0]}><cylinderGeometry args={[2.16, 2.16, 0.1, 16]} /><meshStandardMaterial color="#8a8a84" metalness={0.3} /></mesh>
        ))}
        <mesh position={[0, 8.5, 0]} castShadow><sphereGeometry args={[2.1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color="#a8472f" roughness={0.8} /></mesh>
        <mesh position={[2.2, 3.5, 0]}><boxGeometry args={[0.1, 7, 0.5]} /><meshStandardMaterial color="#6a6a66" /></mesh>
      </group>
    </Lod>
  );
}
export function Farm({ crops }: { crops?: CropView[] }) {
  return (
    <>
      {FARM.fields.map((f) => (
        <Field key={f.id} f={f} />
      ))}
      {CROP_PLOTS.map((plot) => <Field key={plot.id} f={plot} stage={crops?.find((crop) => crop.id === plot.id)?.stage ?? 3} />)}
      <Fences />
      {FARM.scarecrows.map((s) => (
        <Scarecrow key={s[0] + "," + s[1]} x={s[0]} z={s[1]} />
      ))}
      {FARM.hay.map((h, i) => (
        <HayBale key={i} x={h[0]} z={h[1]} i={i} />
      ))}
      <Well x={FARM.well[0]} z={FARM.well[1]} />
      <Silo x={FARM.silo[0]} z={FARM.silo[1]} />
    </>
  );
}
