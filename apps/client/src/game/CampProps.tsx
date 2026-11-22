import { useEffect, useMemo } from "react";
import { CatmullRomCurve3, DoubleSide, MeshStandardMaterial, PlaneGeometry, Quaternion, Shape, ShapeGeometry, TubeGeometry, Vector2, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CAMP_LAYOUT } from "@clash/shared";
import { benchGeometry, tentCanopy, tentSurface, weatherTentCanvas } from "./camp-geometry";
import { getNormal, getTexture, shared } from "./materials";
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
  const canvas = useMemo(() => new MeshStandardMaterial({
    color, map: getTexture("canvas"), normalMap: getNormal("canvas"),
    normalScale: new Vector2(0.7, 0.7),
    side: DoubleSide, roughness: 0.94, vertexColors: true,
  }), [color]);
  const geometry = useMemo(() => {
    const halfWidth = tent.width / 2, halfDepth = tent.depth / 2, halfDoor = tent.doorWidth / 2;
    const top = ground + tent.height, doorTop = ground + tent.doorHeight;
    const front = [-1, 1].map((side) => {
      // Allocate rows independently above and below the doorway so the binding follows its sharp corner.
      const flap = new PlaneGeometry(1, 1, detailed ? 12 : 4, detailed ? 20 : 4);
      const positions = flap.getAttribute("position"), uv = flap.getAttribute("uv");
      for (let i = 0; i < positions.count; i++) {
        const u = uv.getX(i), v = uv.getY(i);
        const height = v <= 0.5 ? v * 2 * tent.doorHeight : tent.doorHeight + (v * 2 - 1) * (tent.height - tent.doorHeight);
        const outer = halfWidth * (1 - height / tent.height);
        const inner = halfDoor * (1 - Math.max(0, height - tent.doorHeight) / (tent.height - tent.doorHeight));
        const x = side * (inner + u * (outer - inner));
        const fold = Math.sin(Math.PI * u) * (0.13 * Math.sin(u * 9 + v * 2) - 0.1) * (1 - v);
        positions.setXYZ(i, x, ground + height, fold);
        uv.setXY(i, x * 1.25, height * 1.25);
      }
      flap.computeVertexNormals();
      return flap;
    });
    const back = new Shape();
    back.moveTo(-tent.width / 2, ground); back.lineTo(tent.width / 2, ground);
    back.lineTo(0, ground + tent.height); back.closePath();
    const panels = [tentCanopy(-1, detailed), tentCanopy(1, detailed)];
    const rear = new ShapeGeometry(back);
    panels.forEach((geometry) => weatherTentCanvas(geometry, z));
    front.forEach((geometry) => weatherTentCanvas(geometry, z + halfDepth));
    weatherTentCanvas(rear, z - halfDepth);

    const edges: TubeGeometry[] = [], joins: TubeGeometry[] = [];
    if (detailed) {
      const tube = (points: Vector3[], radius: number) => new TubeGeometry(
        new CatmullRomCurve3(points, false, "centripetal"), points.length === 2 ? 1 : 20, radius, 5, false);
      const line = (from: [number, number, number], to: [number, number, number], radius: number) =>
        tube([new Vector3(...from), new Vector3(...to)], radius);
      edges.push(line([0, top + 0.014, -halfDepth], [0, top + 0.014, halfDepth], 0.036));
      for (const side of [-1, 1]) {
        edges.push(line([side * halfWidth, ground + 0.013, -halfDepth], [side * halfWidth, ground + 0.013, halfDepth], 0.026));
        edges.push(line([side * halfDoor, ground, halfDepth + 0.008], [side * halfDoor, doorTop, halfDepth + 0.008], 0.024));
        edges.push(line([side * halfDoor, doorTop, halfDepth + 0.008], [0, top, halfDepth + 0.008], 0.024));
        for (const v of [0, 1 / 3, 2 / 3, 1]) {
          const points = Array.from({ length: 11 }, (_, i) => {
            const p = tentSurface(side, i / 10, v);
            p.y += 0.01;
            return p;
          });
          (v === 0 || v === 1 ? edges : joins).push(tube(points, v === 0 || v === 1 ? 0.023 : 0.014));
        }
      }
    }
    const hems = edges.length ? mergeGeometries(edges) : null;
    const seams = joins.length ? mergeGeometries(joins) : null;
    [...edges, ...joins].forEach((geometry) => geometry.dispose());
    return { panels, front, back: rear, hems, seams };
  }, [detailed, tent, ground, z]);
  useEffect(() => () => { canvas.dispose(); }, [canvas]);
  useEffect(() => () => [...geometry.panels, ...geometry.front, geometry.back, geometry.hems, geometry.seams].forEach((g) => g?.dispose()), [geometry]);
  const rope = shared("canvas", 0.35, "#b3a083", 0.08), pole = shared("oak", 1.5, "#bca17d", 0.08);
  const frontPostZ = tent.depth / 2 - 0.25;
  return <group position={[x, 0, z]} userData={{ cameraObstacle: true }}>
    {geometry.panels.map((g, i) => <mesh key={i} geometry={g} material={canvas} castShadow={detailed} receiveShadow />)}
    {geometry.front.map((g, i) => <mesh key={i} geometry={g} material={canvas} position={[0, 0, tent.depth / 2]} castShadow={detailed} receiveShadow />)}
    <mesh geometry={geometry.back} material={canvas} position={[0, 0, -tent.depth / 2]} castShadow={detailed} receiveShadow />
    <mesh position={[0, ground + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shared("dirt", 1.8, "#aaa18a", 0.12)} receiveShadow><planeGeometry args={[tent.width, tent.depth]} /></mesh>
    {detailed && <>
      {geometry.hems && <mesh geometry={geometry.hems} material={shared("canvas", 0.4, "#897659", 0.15)} receiveShadow />}
      {geometry.seams && <mesh geometry={geometry.seams} material={shared("canvas", 0.55, color, 0.15)} receiveShadow />}
      <Beam from={[0, ground + tent.height - 0.05, -4.1]} to={[0, ground + tent.height - 0.05, 4.1]} radius={0.045} material={pole} />
      <Beam from={[0, ground, -3.93]} to={[0, ground + tent.height, -3.93]} radius={0.045} material={pole} />
      {[-1, 1].map((side) => <group key={side}>
        <Beam from={[side * 0.95, ground, frontPostZ]} to={[side * 0.95, ground + 2.2, frontPostZ]} radius={0.04} material={pole} />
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
      {CAMP_LAYOUT.tents.map((tent, i) => <CanvasTent key={tent.x} x={tent.x} z={tent.z} color={i ? "#c1a682" : "#cec0a1"} detailed={detailed} />)}
      {!detailed && <mesh position={[0, 0.15, 0]} rotation={[-Math.PI / 2, 0, 0]} material={shared("rock", 1.5, "#aaa28f", 0.1)}><torusGeometry args={[0.8, 0.16, 6, 16]} /></mesh>}
    </group>
    {detailed && <Campfire x={x} z={z} withSeats={false} />}
  </>;
}
