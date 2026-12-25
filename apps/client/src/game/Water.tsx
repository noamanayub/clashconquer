import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { QuadraticBezierCurve3, TubeGeometry, Vector3, type Mesh } from "three";
import { jetMaterial, waterMaterial, type WaterKind } from "./water-material";

export function WaterSurface({ width, depth, position, kind = "basin", reducedMotion = false }: {
  width: number; depth: number; position: [number, number, number]; kind?: WaterKind; reducedMotion?: boolean;
}) {
  const time = useRef({ value: 0 });
  const material = useMemo(() => waterMaterial(time.current, kind), [kind]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame((_, delta) => { if (!reducedMotion) time.current.value += Math.min(delta, 0.05); });
  return <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} material={material} renderOrder={2}>
    <planeGeometry args={[width, depth, kind === "river" ? 1 : 12, kind === "river" ? 1 : 8]} />
  </mesh>;
}

function FountainJets({ reducedMotion }: { reducedMotion: boolean }) {
  const splash = useRef<Mesh>(null), clock = useRef({ value: 0 });
  const material = useMemo(() => jetMaterial(clock.current), []);
  useEffect(() => () => material.dispose(), [material]);
  const jets = useMemo(() => Array.from({ length: 8 }, (_, i) => {
    const a = i * Math.PI / 4, x = Math.cos(a), z = Math.sin(a);
    return new TubeGeometry(new QuadraticBezierCurve3(new Vector3(x * 0.18, 2.92, z * 0.18), new Vector3(x * 1.65, 4.45, z * 1.65), new Vector3(x * 3.2, 0.36, z * 3.2)), 32, 0.03, 6, false);
  }), []);
  useEffect(() => () => jets.forEach((g) => g.dispose()), [jets]);
  useFrame((_, delta) => {
    if (reducedMotion || !splash.current) return;
    clock.current.value += Math.min(delta, 0.05);
    splash.current.scale.setScalar(0.96 + Math.sin(clock.current.value * 3) * 0.04);
  });
  return <>
    <mesh position={[0, 2.79, 0]}><cylinderGeometry args={[0.18, 0.25, 0.28, 20]} /><meshStandardMaterial color="#8c8973" metalness={0.75} roughness={0.28} /></mesh>
    {jets.map((g, i) => <mesh key={i} geometry={g} material={material} />)}
    <mesh ref={splash} position={[0, 0.36, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[3.09, 3.26, 96]} /><meshStandardMaterial color="#dbebe1" transparent opacity={0.38} depthWrite={false} />
    </mesh>
  </>;
}
export function FountainWater({ spring = false, detailed = true, reducedMotion = false }: { spring?: boolean; detailed?: boolean; reducedMotion?: boolean }) {
  return <>
    <WaterSurface width={8.4} depth={8.4} position={[0, 0.34, 0]} reducedMotion={reducedMotion} />
    {!spring && <>
      <WaterSurface width={3.35} depth={3.35} position={[0, 2.665, 0]} reducedMotion={reducedMotion} />
      {detailed && <FountainJets reducedMotion={reducedMotion} />}
    </>}
  </>;
}
