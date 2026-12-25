import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { PlaneGeometry, type Mesh } from "three";
import { WORLD_HALF } from "@clash/shared";
import { oceanMaterial } from "./ocean-material";

export function Ocean({ position, size, segments, reducedMotion = false }: {
  position: [number, number, number]; size: [number, number]; segments: [number, number]; reducedMotion?: boolean;
}) {
  const [width, depth] = size, [across, along] = segments;
  const time = useRef({ value: 0 });
  const material = useMemo(() => oceanMaterial(time.current), []);
  // laid flat in the geometry, so the waves can be written in plain world axes
  const geometry = useMemo(() => new PlaneGeometry(width, depth, across, along).rotateX(-Math.PI / 2), [width, depth, across, along]);
  useEffect(() => () => { material.dispose(); geometry.dispose(); }, [material, geometry]);
  useFrame((_, delta) => { if (!reducedMotion) time.current.value += Math.min(delta, 0.05); });
  return <mesh position={position} geometry={geometry} material={material} frustumCulled={false} />;
}

/** z range of the open coast on the world's eastern edge */
export const COAST = 330;
const SEA: [number, number, number] = [WORLD_HALF + 215, -2.6, 0];
/** The eastern sea: only drawn once the traveller is close enough to see past the haze. */
export function EasternSea({ reducedMotion }: { reducedMotion?: boolean }) {
  const sea = useRef<Mesh>(null);
  useFrame(({ camera }) => { if (sea.current) sea.current.visible = camera.position.x > 180; });
  return <group ref={sea as never}>
    <Ocean position={SEA} size={[420, 1100]} segments={[110, 220]} reducedMotion={reducedMotion} />
  </group>;
}
