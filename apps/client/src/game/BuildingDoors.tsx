import { memo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, ExtrudeGeometry, Group, MeshStandardMaterial, Shape, TorusGeometry, type BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { doorTop, type DoorDef } from "@clash/shared";
import { isDoorOpen } from "./doors";
import { getNormal, getTexture, shared } from "./materials";

const iron = new MeshStandardMaterial({ color: "#4f514d", roughness: 0.66, metalness: 0.46 });
const plankBacking = new MeshStandardMaterial({ color: "#352419", roughness: 1 });
let wood: { house: MeshStandardMaterial; gate: MeshStandardMaterial } | undefined;

function doorOak(gate: boolean) {
  if (!wood) {
    const map = getTexture("oak"), normalMap = getNormal("oak");
    wood = {
      house: new MeshStandardMaterial({ map, normalMap, color: "#c29a70", roughness: 0.87 }),
      gate: new MeshStandardMaterial({ map, normalMap, color: "#94714d", roughness: 0.93 }),
    };
  }
  return gate ? wood.gate : wood.house;
}

function mergeParts(parts: BufferGeometry[]) {
  const surfaces = parts.map((part) => part.index ? part.toNonIndexed() : part);
  const merged = mergeGeometries(surfaces)!;
  surfaces.forEach((surface, index) => { if (surface !== parts[index]) surface.dispose(); });
  parts.forEach((part) => part.dispose());
  return merged;
}

const leafCache = new Map<string, { core: BufferGeometry; boards: BufferGeometry; fittings: BufferGeometry }>();
function doorLeaf(door: DoorDef, width: number) {
  const key = `${door.w}|${door.h}|${door.archRise ?? 0}|${width}`;
  const cached = leafCache.get(key);
  if (cached) return cached;
  const rise = door.archRise ?? 0;
  const depth = rise ? 0.15 : 0.085;
  const top = (x: number) => doorTop(door.w, door.h, rise, x + 0.045 - door.w / 2) - 0.04;
  const plank = (start: number, end: number, thickness: number, z: number) => {
    const shape = new Shape();
    shape.moveTo(start, 0.06);
    shape.lineTo(end, 0.06);
    const samples = rise ? Math.ceil((end - start) * 14) : 1;
    for (let j = 0; j <= samples; j++) {
      const x = end - (end - start) * j / samples;
      shape.lineTo(x, top(x));
    }
    shape.closePath();
    return new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }).translate(0, 0, z);
  };
  const core = plank(0, width, depth - 0.03, -depth / 2 + 0.015);
  const count = Math.ceil(width / (rise ? 0.35 : 0.26));
  const boards = Array.from({ length: count }, (_, i) =>
    plank(width * i / count + 0.004, width * (i + 1) / count - 0.004, depth, -depth / 2));
  const fittings: BufferGeometry[] = [];
  const length = width * (rise ? 0.74 : 0.64), band = rise ? 0.102 : 0.063;
  for (const side of [-1, 1]) {
    const face = side * (depth / 2 + 0.012);
    for (const height of rise ? [0.23, 0.46, 0.66] : [0.25, 0.72]) {
      const plate = new Shape();
      plate.moveTo(0.035, -band / 2);
      plate.lineTo(length - 0.09, -band / 2);
      plate.lineTo(length, 0);
      plate.lineTo(length - 0.09, band / 2);
      plate.lineTo(0.035, band / 2);
      plate.closePath();
      fittings.push(new ExtrudeGeometry(plate, { depth: 0.022, bevelEnabled: false })
        .translate(0, door.h * height, face - 0.011));
      const stud = rise ? 0.031 : 0.023;
      for (const x of [0.12, length * 0.53, length - 0.11])
        fittings.push(new BoxGeometry(stud, stud, 0.023).rotateZ(Math.PI / 4)
          .translate(x, door.h * height, face + side * 0.013));
    }
    const gripX = width - Math.min(0.22, width * 0.15), gripY = Math.min(1.32, door.h * 0.48);
    const ring = rise ? 0.102 : 0.068;
    fittings.push(new BoxGeometry(ring * 1.25, ring * 2.5, 0.028).translate(gripX, gripY + 0.025, face));
    fittings.push(new TorusGeometry(ring, rise ? 0.022 : 0.015, 8, 16).translate(gripX, gripY, face + side * 0.038));
  }
  const model = { core, boards: mergeParts(boards), fittings: mergeParts(fittings) };
  leafCache.set(key, model);
  return model;
}

const surroundCache = new Map<string, BufferGeometry>();
function gateSurround(door: DoorDef, thick: number) {
  const key = `${door.w}|${door.h}|${door.archRise}|${thick}`;
  let geometry = surroundCache.get(key);
  if (geometry) return geometry;
  const radius = door.w / 2, rise = door.archRise ?? 0, spring = door.h - rise;
  const stoneWidth = door.w > 3 ? 0.3 : 0.22;
  const depth = thick + 0.13;
  const blocks = [];
  const courses = Math.ceil(spring / 0.48);
  for (const side of [-1, 1]) for (let i = 0; i < courses; i++) {
    blocks.push(new BoxGeometry(stoneWidth, spring / courses - 0.014, depth)
      .translate(side * (radius + stoneWidth / 2), (i + 0.5) * spring / courses, 0));
  }
  const count = door.w > 3 ? 13 : 9;
  for (let i = 0; i < count; i++) {
    const start = i * Math.PI / count + 0.006, end = (i + 1) * Math.PI / count - 0.006;
    const shape = new Shape();
    const sx = Math.cos(start) * radius, sy = spring + Math.sin(start) * rise;
    shape.moveTo(sx, sy);
    for (let j = 1; j <= 6; j++) {
      const theta = start + (end - start) * j / 6;
      shape.lineTo(Math.cos(theta) * radius, spring + Math.sin(theta) * rise);
    }
    for (let j = 6; j >= 0; j--) {
      const theta = start + (end - start) * j / 6;
      shape.lineTo(Math.cos(theta) * (radius + stoneWidth), spring + Math.sin(theta) * (rise + stoneWidth));
    }
    shape.closePath();
    blocks.push(new ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2));
  }
  geometry = mergeParts(blocks);
  surroundCache.set(key, geometry);
  return geometry;
}

function HingedLeaf({ door, width, side, animate }: { door: DoorDef; width: number; side: number; animate: boolean }) {
  const hinge = useRef<Group>(null), angle = useRef(0);
  const inset = door.w / 2 - 0.045;
  const geometry = doorLeaf(door, width);
  useFrame((_, delta) => {
    if (!animate || !hinge.current) return;
    const target = isDoorOpen(door.index) ? door.swing * side : 0;
    angle.current += (target - angle.current) * (1 - Math.exp(-Math.min(delta, 0.05) * 8));
    hinge.current.rotation.y = angle.current;
  });
  return <group position={[-inset * side, 0, 0]} rotation={[0, side < 0 ? Math.PI : 0, 0]}>
    <group ref={hinge}>
      <mesh geometry={geometry.core} material={plankBacking} />
      <mesh geometry={geometry.boards} material={doorOak(!!door.archRise)} castShadow receiveShadow />
      <mesh geometry={geometry.fittings} material={iron} castShadow receiveShadow />
    </group>
  </group>;
}

export const BuildingDoor = memo(function BuildingDoor({ door, thick, animate = true }: { door: DoorDef; thick: number; animate?: boolean }) {
  const { local } = door;
  const leafDirection = local.alongX ? (local.sign > 0 ? 0 : Math.PI) : -local.sign * Math.PI / 2;
  const split = !!door.archRise && door.w > 3;
  const width = split ? door.w / 2 - 0.055 : door.w - 0.09;
  return <group position={[local.x, local.base, local.z]} rotation={[0, leafDirection, 0]} dispose={null}>
    {door.archRise && <mesh geometry={gateSurround(door, thick)} material={shared("stone", 0.85, "#a39b8e", 0.46)} castShadow receiveShadow />}
    <HingedLeaf door={door} width={width} side={1} animate={animate} />
    {split && <HingedLeaf door={door} width={width} side={-1} animate={animate} />}
  </group>;
});
