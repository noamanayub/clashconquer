import { useEffect, useMemo } from "react";
import { CatmullRomCurve3, DoubleSide, MeshStandardMaterial, Quaternion, Shape, ShapeGeometry, TubeGeometry, Vector3 } from "three";
import { CAMP_LAYOUT } from "@clash/shared";
import { benchGeometry, tentCanopy, tentSurface } from "./camp-geometry";
import { getTexture, shared } from "./materials";
import { Campfire } from "./Props";

function Beam({ from, to, radius, material }: { from: [number, number, number]; to: [number, number, number]; radius: number; material: MeshStandardMaterial }) {
  const transform = useMemo(() => {
    const a = new Vector3(...from), b = new Vector3(...to), direction = b.clone().sub(a);
    return { center: a.add(b).multiplyScalar(0.5), length: direction.length(),
      rotation: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize()) };
  }, [from, to]);
  return <mesh position={transform.center} quaternion={transform.rotation} material={material} castShadow>
    <cylinderGeometry args={[radius, radius, transform.length, 8]} />
  </mesh>;
}
function CanvasTent({ x, z, color, detailed }: { x: number; z: number; color: string; detailed: boolean }) {
  const { tent, ground } = CAMP_LAYOUT;
  const canvas = useMemo(() => new MeshStandardMaterial({ color, map: getTexture("canvas"), bumpMap: getTexture("canvas"),
    bumpScale: 0.012, side: DoubleSide, roughness: 0.98 }), [color]);
  const geometry = useMemo(() => {
    const front: ShapeGeometry[] = [];
    for (const side of [-1, 1]) {
      const flap = new Shape();
      flap.moveTo(side * tent.width / 2, ground);
      flap.lineTo(side * tent.doorWidth / 2, ground);
      flap.lineTo(side * tent.doorWidth / 2, ground + tent.doorHeight);
      flap.lineTo(0, ground + tent.height); flap.closePath();
      front.push(new ShapeGeometry(flap));
    }
    const back = new Shape();
    back.moveTo(-tent.width / 2, ground); back.lineTo(tent.width / 2, ground);
    back.lineTo(0, ground + tent.height); back.closePath();
    const seams = [-1, 1].map((side) => new TubeGeometry(new CatmullRomCurve3(
      Array.from({ length: 21 }, (_, i) => tentSurface(side, i / 20, 1))), 24, 0.014, 5, false));
    return { panels: [tentCanopy(-1, detailed), tentCanopy(1, detailed)], front, back: new ShapeGeometry(back), seams };
  }, [detailed, tent, ground]);
  useEffect(() => () => { canvas.dispose(); }, [canvas]);
  useEffect(() => () => [...geometry.panels, ...geometry.front, geometry.back, ...geometry.seams].forEach((g) => g.dispose()), [geometry]);
  const rope = shared("canvas", 0.35, "#b3a083", 0.08), pole = shared("oak", 1.5, "#bca17d", 0.08);
  return <group position={[x, 0, z]} userData={{ cameraObstacle: true }}>
    {geometry.panels.map((g, i) => <mesh key={i} geometry={g} material={canvas} castShadow={detailed} receiveShadow />)}
    {geometry.front.map((g, i) => <mesh key={i} geometry={g} material={canvas} position={[0, 0, tent.depth / 2]} castShadow={detailed} receiveShadow />)}
    <mesh geometry={geometry.back} material={canvas} position={[0, 0, -tent.depth / 2]} castShadow={detailed} receiveShadow />
    <mesh position={[0, ground + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shared("dirt", 1.8, "#aaa18a", 0.12)} receiveShadow><planeGeometry args={[tent.width, tent.depth]} /></mesh>
    {detailed && <>
      {geometry.seams.map((g, i) => <mesh key={i} geometry={g} material={rope} />)}
      <Beam from={[0, ground + tent.height - 0.05, -4.1]} to={[0, ground + tent.height - 0.05, 4.1]} radius={0.045} material={pole} />
      <Beam from={[0, ground, -3.93]} to={[0, ground + tent.height, -3.93]} radius={0.045} material={pole} />
      {[-1, 1].map((side) => <group key={side}>
        <Beam from={[side * 0.95, ground, 3.94]} to={[side * 0.95, ground + 2.2, 3.94]} radius={0.04} material={pole} />
        {[-1, 1].map((end) => <group key={end}>
          <Beam from={[side * tent.width / 2, ground + 0.18, end * 3.7]} to={[side * 3.1, ground + 0.08, end * 4.5]} radius={0.016} material={rope} />
          <Beam from={[side * 3.1, ground - 0.02, end * 4.5]} to={[side * 3.13, ground + 0.22, end * 4.5]} radius={0.035} material={pole} />
        </group>)}
      </group>)}
    </>}
  </group>;
}
export function CampProps({ x, z, detailed }: { x: number; z: number; detailed: boolean }) {
  const benches = useMemo(() => benchGeometry(detailed), [detailed]);
  const wood = useMemo(() => new MeshStandardMaterial({ map: getTexture("oak"), bumpMap: getTexture("oak"),
    bumpScale: 0.018, roughness: 0.84, vertexColors: true, envMapIntensity: 0.35 }), []);
  useEffect(() => () => benches.dispose(), [benches]);
  useEffect(() => () => wood.dispose(), [wood]);
  return <>
    <group position={[x, 0, z]}>
      {CAMP_LAYOUT.benches.map((bench) => <group key={bench.x} position={[bench.x, 0, bench.z]} userData={{ cameraObstacle: true }}>
        <mesh geometry={benches} material={wood} castShadow={detailed} receiveShadow />
        {detailed && [-1.7, 1.7].flatMap((along) => [-0.3, 0.3].map((across) =>
          <mesh key={`${along}-${across}`} position={[across, CAMP_LAYOUT.bench.top + 0.002, along]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.018, 8]} /><meshStandardMaterial color="#675b48" roughness={0.65} metalness={0.4} />
          </mesh>))}
      </group>)}
      {CAMP_LAYOUT.tents.map((tent, i) => <CanvasTent key={tent.x} x={tent.x} z={tent.z} color={i ? "#b7a080" : "#b5a28f"} detailed={detailed} />)}
      {!detailed && <mesh position={[0, 0.15, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shared("rock", 1.5, "#aaa28f", 0.1)}><torusGeometry args={[0.8, 0.16, 6, 16]} /></mesh>}
    </group>
    {detailed && <Campfire x={x} z={z} withSeats={false} />}
  </>;
}
