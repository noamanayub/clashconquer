import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, type BufferGeometry, Color, DoubleSide, MeshStandardMaterial, PlaneGeometry, Shape, type Group } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { StairStep, StairRailings } from "./Stairs";
import { BuildingDoor } from "./BuildingDoors";
import { furnitureGeometry, furnitureMaterial, type Facing, type Slot } from "./furniture";
import { shared } from "./materials";
import { clothMaterial } from "./wind";
import { view } from "./doors";
import {
  DOORS,
  groundFloorBox,
  THICK,
  propBox,
  slabBoxes,
  stairBoxes,
  toWorld,
  wallBoxes,
  type Box,
  type BuildingDef,
  type BuildingStyle,
  type FurnitureKind,
} from "@clash/shared";

const flat = (color: string, extra: Partial<ConstructorParameters<typeof MeshStandardMaterial>[0]> = {}) =>
  new MeshStandardMaterial({ color, roughness: 1, ...extra });

const glassCache = new Map<string, MeshStandardMaterial>();
function getGlassMat(color: string) {
  let m = glassCache.get(color);
  if (!m) {
    // Realistic architectural glass: cool sky-reflective panes by day, cozy warm candlelight glow by dusk/night
    m = new MeshStandardMaterial({
      color: "#6b8ba8",
      emissive: color,
      emissiveIntensity: 0.14,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: DoubleSide,
      roughness: 0.08,
      metalness: 0.72,
    });
    glassCache.set(color, m);
  }
  return m;
}
/** Smoothly transitions window glass from cool daytime sky reflections to warm golden interior candlelight at dusk/night. */
export function updateWindowGlassLighting(daylight: number) {
  const night = Math.max(0, Math.min(1, 1.1 - daylight * 1.15));
  const emissiveIntensity = 0.08 + night * 0.88;
  const opacity = 0.46 + night * 0.28;
  const metalness = 0.76 - night * 0.42;
  for (const m of glassCache.values()) {
    m.emissiveIntensity = emissiveIntensity;
    m.opacity = opacity;
    m.metalness = metalness;
  }
}

function WindowGlass({ color }: { color: string }) {
  return <primitive object={getGlassMat(color)} attach="material" />;
}

interface Theme {
  wall: MeshStandardMaterial;
  trim: string;
  roof: MeshStandardMaterial;
  glow: string;
  glass: string;
}
function makeTheme(style: BuildingStyle): Theme {
  switch (style) {
    case "forge":
      return { wall: shared("stone", 2.4), trim: "#2f2a28", roof: shared("tiles", 1.6, "#7a7e8c"), glow: "#ff6a10", glass: "#ffb060" };
    case "lodge":
      return { wall: shared("log", 1.6), trim: "#5a3b22", roof: shared("tiles", 1.6, "#9cc268"), glow: "#e9983f", glass: "#f8c66b" };
    case "manor":
      return { wall: shared("brick", 2.2), trim: "#eadfc8", roof: shared("tiles", 1.5, "#767a8a"), glow: "#e9983f", glass: "#a8c8e8" };
    case "tudor":
      return { wall: shared("timber", 2.4), trim: "#4a3020", roof: shared("tiles", 1.5, "#c07458"), glow: "#e9983f", glass: "#f8c66b" };
    case "castle":
      return { wall: shared("stone", 3.2), trim: "#8a8478", roof: shared("tiles", 2, "#6a6e7c"), glow: "#ffb35a", glass: "#f0c870" };
    case "barn":
      return { wall: shared("wood", 1.3, "#d97a5c"), trim: "#f2e8d8", roof: shared("tiles", 1.6, "#8a3a30"), glow: "#e9983f", glass: "#f8c66b" };
    default:
      return { wall: shared("plaster", 2), trim: "#5a3f2b", roof: shared("tiles", 1.5, "#f07a52"), glow: "#e9983f", glass: "#f8c66b" };
  }
}
const gable = (w: number, rh: number) => {
  const s = new Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, rh);
  s.closePath();
  return s;
};
/** gable roof, ridge along z. `rot` turns the ridge to run along x. */
function GableRoof({
  w, d, y, rh, over, color, wall, x = 0, z = 0, rot = false,
}: { w: number; d: number; y: number; rh: number; over: number; color: MeshStandardMaterial; wall: THREE_Mat; x?: number; z?: number; rot?: boolean }) {
  const half = w / 2 + over,
    len = Math.hypot(half, rh),
    ang = Math.atan2(rh, half);
  return (
    <group position={[x, y, z]} rotation={[0, rot ? Math.PI / 2 : 0, 0]}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * half) / 2, rh / 2, 0]} rotation={[0, 0, -s * ang]} castShadow>
          <boxGeometry args={[len, 0.2, d + over * 2]} />
          <primitive object={color} attach="material" />
        </mesh>
      ))}
      {/* gable ends: an outward face plus an inward one so the triangle isn't see-through from inside */}
      {[-1, 1].flatMap((s) => [1, -1].map((face) => (
        <mesh key={`${s}${face}`} position={[0, 0, s * (d / 2 + 0.01 * face)]} rotation={[0, s * face > 0 ? 0 : Math.PI, 0]} material={wall}>
          <shapeGeometry args={[gable(w, (rh * (w / 2)) / half)]} />
        </mesh>
      )))}
    </group>
  );
}
type THREE_Mat = MeshStandardMaterial;
function HipRoof({
  w, d, y, rh, color, x = 0, z = 0,
}: { w: number; d: number; y: number; rh: number; color: MeshStandardMaterial; x?: number; z?: number }) {
  return (
    <mesh position={[x, y + rh / 2, z]} rotation={[0, Math.PI / 4, 0]} scale={[w / Math.SQRT2, rh, d / Math.SQRT2]} castShadow>
      <coneGeometry args={[1, 1, 4]} />
      <primitive object={color} attach="material" />
    </mesh>
  );
}
const Chimney = ({ x, y, z, h = 2.6, glow = false }: { x: number; y: number; z: number; h?: number; glow?: boolean }) => (
  <group position={[x, y, z]}>
    <mesh position={[0, h / 2, 0]} castShadow>
      <boxGeometry args={[0.9, h, 0.9]} />
      <meshStandardMaterial color="#6c6862" roughness={1} flatShading />
    </mesh>
    <mesh position={[0, h + 0.05, 0]}>
      <boxGeometry args={[0.7, 0.12, 0.7]} />
      <meshStandardMaterial color={glow ? "#ff8a2a" : "#2f2a28"} emissive={glow ? "#ff6a10" : "#000000"} emissiveIntensity={glow ? 1.6 : 0} />
    </mesh>
  </group>
);

const castleCrenelCache = new Map<number, BufferGeometry>();
function getCastleCrenelGeo(top: number) {
  let g = castleCrenelCache.get(top);
  if (g) return g;
  const parts: BufferGeometry[] = [];
  const push = (x: number, y: number, z: number, w: number, h: number, d: number) => {
    const b = new BoxGeometry(w, h, d);
    b.translate(x, y, z);
    parts.push(b);
  };
  for (let i = -11; i <= 11; i++) {
    push(i * 2.2, top + 0.85, 10.15, 1.2, 1.3, 0.8);
    push(i * 2.2, top + 0.85, -10.15, 1.2, 1.3, 0.8);
  }
  for (let i = -4; i <= 4; i++) {
    push(24.15, top + 0.85, i * 2.2, 0.8, 1.3, 1.2);
    push(-24.15, top + 0.85, i * 2.2, 0.8, 1.3, 1.2);
  }
  g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  castleCrenelCache.set(top, g);
  return g;
}

function Roofs({ def, theme, detailed = true }: { def: BuildingDef; theme: Theme; detailed?: boolean }) {
  const top = def.floors * def.floorH,
    f = def.foot;
  switch (def.template ?? def.id) {
    case "hearth":
      return (
        <>
          <HipRoof w={9.4} d={7.4} y={top} rh={2.8} color={theme.roof} x={0} z={0} />
          <HipRoof w={5} d={5} y={top} rh={2.2} color={theme.roof} x={-2} z={-5} />
          <Chimney x={2.6} y={top + 0.8} z={-1.2} />
        </>
      );
    case "forge":
      return (
        <>
          <GableRoof w={6} d={10} y={top} rh={2.2} over={0.5} color={theme.roof} wall={theme.wall} rot />
          <Chimney x={-4.2} y={top - 0.2} z={-1.2} h={4.4} glow />
        </>
      );
    case "lodge":
      return (
        <>
          <GableRoof w={9} d={7} y={top} rh={2.8} over={0.8} color={theme.roof} wall={theme.wall} />
          <mesh position={[0, top + 2.85, 0]}>
            <boxGeometry args={[0.2, 0.2, 8.6]} />
            <meshStandardMaterial color="#3f5a2c" />
          </mesh>
          <Chimney x={-3.6} y={top - 0.2} z={-2.6} h={3.8} />
        </>
      );
    case "manor":
      return (
        <>
          <HipRoof w={13} d={9.6} y={top} rh={3.2} color={theme.roof} z={0.4} />
          {/* front dormer */}
          <group position={[0, top + 0.2, 2.6]}>
            <mesh position={[0, 0.8, 0]} castShadow>
              <boxGeometry args={[3, 1.6, 1.6]} />
              <meshStandardMaterial color="#b04a32" roughness={1} />
            </mesh>
            <GableRoof w={3} d={1.6} y={1.6} rh={1} over={0.25} color={theme.roof} wall={flat("#b04a32")} />
            <mesh position={[0, 0.8, 0.82]}>
              <planeGeometry args={[1.1, 0.9]} />
              <WindowGlass color={theme.glass} />
            </mesh>
          </group>
          <Chimney x={-4.2} y={top + 0.6} z={-1.5} h={3} />
          <Chimney x={4.2} y={top + 0.6} z={-1.5} h={3} />
        </>
      );
    case "barn":
      return (
        <>
          <GableRoof w={10} d={14} y={top} rh={3.4} over={0.7} color={theme.roof} wall={theme.wall} />
          <mesh position={[0, top + 2.2, 7.7]}>
            <boxGeometry args={[1.2, 0.5, 0.1]} />
            <meshStandardMaterial color="#f2e8d8" />
          </mesh>
        </>
      );
    case "castle": {
      // flat battlemented roof (64 crenellations merged into 1 draw call!) + central keep tower with flags
      const stone = shared("stone", 3.2);
      const crenelGeo = detailed ? getCastleCrenelGeo(top) : null;
      return (
        <>
          <mesh position={[0, top + 0.2, 0]} material={stone} castShadow receiveShadow>
            <boxGeometry args={[49.4, 0.4, 21.4]} />
          </mesh>
          {crenelGeo && <mesh geometry={crenelGeo} material={stone} castShadow />}
          <mesh position={[0, top + 5, -1]} material={stone} castShadow>
            <boxGeometry args={[14, 9.6, 10]} />
          </mesh>
          <mesh position={[0, top + 11.2, -1]} rotation={[0, Math.PI / 4, 0]} scale={[7.6, 4.4, 5.6]} castShadow>
            <coneGeometry args={[1, 1, 4]} />
            <primitive object={theme.roof} attach="material" />
          </mesh>
          <mesh position={[0, top + 15.8, -1]}>
            <cylinderGeometry args={[0.07, 0.07, 3.6, 6]} />
            <meshStandardMaterial color="#5a4a3a" />
          </mesh>
          <mesh position={[0.95, top + 16.9, -1]} material={clothMaterial("flag", "#b82a32", 1.9, 1.1)}>
            <planeGeometry args={[1.9, 1.1, 18, 6]} />
          </mesh>
          {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
            <group key={`${sx}${sz}`} position={[sx * 25.2, 0, sz * 11.2]}>
              <mesh position={[0, top + 5.2, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
                <coneGeometry args={[3.4, 5.4, 8]} />
                <primitive object={theme.roof} attach="material" />
              </mesh>
              <mesh position={[0, top + 8.9, 0]}>
                <cylinderGeometry args={[0.06, 0.06, 2.2, 6]} />
                <meshStandardMaterial color="#5a4a3a" />
              </mesh>
              <mesh position={[0.75, top + 9.55, 0]} material={clothMaterial("flag", "#b82a32", 1.5, 0.85)}>
                <planeGeometry args={[1.5, 0.85, 14, 5]} />
              </mesh>
            </group>
          )))}
        </>
      );
    }
    case "blackglass-lodging":
      // roof spans the whole 10x9 footprint; no chimney since the open interior would show it hanging
      return <GableRoof w={f.x1 - f.x0} d={f.z1 - f.z0} y={top} rh={3} over={0.5} color={theme.roof} wall={theme.wall} />;
    default:
      return (
        <>
          <GableRoof w={7} d={f.z1 - f.z0 - 0.8} y={top} rh={3.6} over={0.5} color={theme.roof} wall={theme.wall} z={-0.4} />
          <Chimney x={-2.6} y={top - 0.2} z={-1.6} h={4.4} />
        </>
      );
  }
}
const propMats = new Map<string, MeshStandardMaterial>();
const propMat = (color: string, glow?: boolean) => {
  const k = color + (glow ? "g" : "");
  let m = propMats.get(k);
  if (m) return m;
  if (glow) m = flat(color, { emissive: color, emissiveIntensity: 1.4 });
  else {
    // grey props (steps, daises, plinths) read as stone, everything else as stained timber
    const hsl = { h: 0, s: 0, l: 0 };
    new Color(color).getHSL(hsl);
    m = hsl.s < 0.12 ? shared("stone", 1.2, color, 0.4) : shared("oak", 0.9, color, 0.35);
  }
  propMats.set(k, m);
  return m;
};

type Item =
  | { t: "wall" | "slab" | "stair"; b: Box }
  | { t: "prop"; b: Box; color: string; glow?: boolean; kind?: FurnitureKind; face: Facing };

/** furniture backs onto the nearest wall and faces into the room; beds and bunks lie along their long side */
function autoFace(b: Box, kind: FurnitureKind | undefined, walls: Box[]): Facing {
  const along = kind === "bed" || kind === "bunk";
  const axes: ("x" | "z")[] = Math.abs(b.w - b.d) < 0.05 ? ["x", "z"] : [(b.w > b.d) === along ? "x" : "z"];
  let best: { gap: number; face: Facing } = { gap: Infinity, face: "+z" };
  for (const axis of axes)
    for (const s of [1, -1]) {
      for (const w of walls) {
        if (Math.abs(w.y - b.y) >= (w.h + b.h) / 2) continue;
        const across = axis === "x" ? Math.abs(w.z - b.z) < (w.d + b.d) / 2 : Math.abs(w.x - b.x) < (w.w + b.w) / 2;
        if (!across) continue;
        const gap = axis === "x" ? s * (w.x - b.x) - (w.w + b.w) / 2 : s * (w.z - b.z) - (w.d + b.d) / 2;
        if (gap > -0.05 && gap < best.gap) best = { gap, face: `${s > 0 ? "-" : "+"}${axis}` };
      }
    }
  return best.face;
}
function FurniturePiece({ it }: { it: Extract<Item, { t: "prop" }> & { kind: FurnitureKind } }) {
  const geos = furnitureGeometry(it.kind, it.b.w, it.b.h, it.b.d, it.face);
  return <group position={[it.b.x, it.b.y - it.b.h / 2, it.b.z]} dispose={null}>
    {(Object.entries(geos) as [Slot, BufferGeometry][]).map(([slot, g]) =>
      <mesh key={slot} geometry={g} material={furnitureMaterial(slot, it.color, it.kind)} castShadow={slot !== "glow"} receiveShadow />)}
  </group>;
}
const CELL = 8;
export const Building = memo(function Building({ def }: { def: BuildingDef }) {
  const bigRef = useRef<Group>(null),
    cellRefs = useRef<(Group | null)[]>([]),
    tick = useRef(0);
  // Stream decoration by room; the building shell, floors, and roof stay intact.
  useFrame(({ camera }, dt) => {
    tick.current += dt;
    if (tick.current < 0.15) return;
    tick.current = 0;
    // distance from the camera to the footprint rectangle (in the building's own frame)
    const fp = def.foot,
      c = Math.round(Math.cos(def.yaw)),
      s = Math.round(Math.sin(def.yaw)),
      dx = camera.position.x - def.x,
      dz = camera.position.z - def.z,
      lx = dx * c - dz * s,
      lz = dx * s + dz * c,
      ox = Math.max(fp.x0 - lx, 0, lx - fp.x1),
      oz = Math.max(fp.z0 - lz, 0, lz - fp.z1),
      near = view.indoor === def.id || Math.hypot(ox, oz) < 28;
    // Stream nearby room decorations without removing the structure around them.
    if (bigRef.current) bigRef.current.visible = near;
    for (let i = 0; i < cellsRef.current.length; i++) {
      const g = cellRefs.current[i],
        w = cellsRef.current[i].w;
      if (g) g.visible = near && Math.hypot(camera.position.x - w.x, camera.position.z - w.z) < 20;
    }
  });
  const theme = useMemo(() => makeTheme(def.style), [def.style]),
    inner = useMemo(() => shared("plaster", 2, "#f4ecdc"), []),
    floorMat = useMemo(() => shared("wood", 1.6), []),
    walls = useMemo(() => wallBoxes(def, { windowOpenings: true }), [def]),
    f = def.foot,
    groundFloor = groundFloorBox(def),
    th = def.thick ?? THICK,
    trimMat = useMemo(() => flat(theme.trim), [theme]),
    frameMat = useMemo(() => shared("oak", 0.78, "#967653", 0.34), []);
  const { cells, bigRest } = useMemo(() => {
    const map = new Map<string, { x: number; z: number; rest: Item[] }>(),
      bigRest: Item[] = [],
      add = (item: Item) => {
        const b = item.b;
        if (Math.max(b.w, b.d) > 9) return void bigRest.push(item);
        const gx = Math.floor(b.x / CELL),
          gz = Math.floor(b.z / CELL),
          k = gx + "," + gz;
        let c = map.get(k);
        if (!c) map.set(k, (c = { x: (gx + 0.5) * CELL, z: (gz + 0.5) * CELL, rest: [] }));
        c.rest.push(item);
      };
    def.props.forEach((p) => {
      if (p.hidden) return;
      const b = propBox(def, p);
      add({ t: "prop", b, color: p.color, glow: p.glow, kind: p.kind, face: p.face ?? autoFace(b, p.kind, walls.map((w) => w.box)) });
    });
    return {
      cells: [...map.values()].map((c) => ({ ...c, w: toWorld(def, { x: c.x, z: c.z, y: 0, w: 0, h: 0, d: 0 }) })),
      bigRest,
    };
  }, [def, walls]);
  const cellsRef = useRef(cells);
  cellsRef.current = cells;
  const { extWallGeo, innerWallGeo, slabGeo, trimGeo, doorFrameGeo, glassGeo, stairs } = useMemo(() => {
    const extParts: BufferGeometry[] = [];
    const innerParts: BufferGeometry[] = [];
    for (const w of walls) {
      const g = new BoxGeometry(w.box.w, w.box.h, w.box.d);
      g.translate(w.box.x, w.box.y, w.box.z);
      if (w.inner) innerParts.push(g);
      else extParts.push(g);
    }
    const slabParts: BufferGeometry[] = [];
    for (const b of slabBoxes(def)) {
      const g = new BoxGeometry(b.w, b.h, b.d);
      g.translate(b.x, b.y, b.z);
      slabParts.push(g);
    }
    const trimParts: BufferGeometry[] = [];
    const doorFrames: BufferGeometry[] = [];
    const glassParts: BufferGeometry[] = [];
    const addBox = (arr: BufferGeometry[], bw: number, bh: number, bd: number, x: number, y: number, z: number) => {
      const g = new BoxGeometry(bw, bh, bd);
      g.translate(x, y, z);
      arr.push(g);
    };
    for (const wl of def.walls) {
      const alongX = wl.a[1] === wl.b[1],
        sign = alongX ? Math.sign(wl.b[0] - wl.a[0]) : Math.sign(wl.b[1] - wl.a[1]),
        base = (wl.floor ?? 0) * def.floorH;
      for (const o of wl.open ?? []) {
        const cx = alongX ? wl.a[0] + sign * o.t : wl.a[0],
          cz = alongX ? wl.a[1] : wl.a[1] + sign * o.t,
          h = o.h ?? (o.door ? 2.4 : 1.2),
          y = base + (o.door ? h / 2 : (o.sill ?? 0.9) + h / 2);
        if (o.door) {
          if (o.archRise) continue;
          for (const s of [-1, 1]) {
            addBox(
              doorFrames,
              alongX ? 0.14 : th + 0.1,
              h,
              alongX ? th + 0.1 : 0.14,
              alongX ? cx + (s * o.w) / 2 : cx,
              y,
              alongX ? cz : cz + (s * o.w) / 2,
            );
          }
          addBox(doorFrames, alongX ? o.w + 0.22 : th + 0.095, 0.13,
            alongX ? th + 0.095 : o.w + 0.22, cx, base + h, cz);
          continue;
        }
        const gp = new PlaneGeometry(o.w, h);
        if (!alongX) gp.rotateY(Math.PI / 2);
        gp.translate(cx, y, cz);
        glassParts.push(gp);
        // One sash holds the pane, with a sill spanning the wall reveal.
        const sashDepth = Math.min(0.145, th);
        const sash = (offset: number, height: number, w: number, bh: number, depth = sashDepth) =>
          addBox(trimParts, alongX ? w : depth, bh, alongX ? depth : w,
            alongX ? cx + offset : cx, height, alongX ? cz : cz + offset);
        for (const side of [-1, 1]) sash(side * (o.w / 2 - 0.035), y, 0.073, h);
        sash(0, y + h / 2 - 0.035, o.w, 0.073);
        sash(0, y - h / 2, o.w + 0.14, 0.095, th + 0.15);
        sash(0, y, 0.049, h);
        sash(0, y, o.w, 0.049);
      }
    }
    const mergeAndFree = (arr: BufferGeometry[]) => {
      if (!arr.length) return null;
      const merged = mergeGeometries(arr);
      for (const g of arr) g.dispose();
      return merged;
    };
    return {
      extWallGeo: mergeAndFree(extParts),
      innerWallGeo: mergeAndFree(innerParts),
      slabGeo: mergeAndFree(slabParts),
      trimGeo: mergeAndFree(trimParts),
      doorFrameGeo: mergeAndFree(doorFrames),
      glassGeo: mergeAndFree(glassParts),
      stairs: stairBoxes(def),
    };
  }, [def, th, walls]);
  useEffect(
    () => () => {
      extWallGeo?.dispose();
      innerWallGeo?.dispose();
      slabGeo?.dispose();
      trimGeo?.dispose();
      doorFrameGeo?.dispose();
      glassGeo?.dispose();
    },
    [extWallGeo, innerWallGeo, slabGeo, trimGeo, doorFrameGeo, glassGeo],
  );
  const mesh = (it: Item, i: number) => it.t === "stair" ? (
    <StairStep key={i} box={it.b} stone={def.style === "castle"} />
  ) : it.t === "prop" && it.kind ? (
    <FurniturePiece key={i} it={{ ...it, kind: it.kind }} />
  ) : (
    <mesh
      key={i}
      position={[it.b.x, it.b.y, it.b.z]}
      material={it.t === "wall" ? inner : it.t === "prop" ? propMat(it.color, it.glow) : floorMat}
      receiveShadow
    >
      <boxGeometry args={[it.b.w, it.b.h, it.b.d]} />
    </mesh>
  );
  return (
    <group position={[def.x, 0, def.z]} rotation={[0, def.yaw, 0]}>
      {/* exterior shell: merged into 1 wall draw call for fast rendering */}
      <group userData={{ cameraObstacle: true }}>
        {extWallGeo && <mesh geometry={extWallGeo} material={theme.wall} castShadow receiveShadow />}
        {def.style === "castle" &&
          [-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
            <mesh key={`${sx}${sz}`} position={[sx * 25.2, (2 * def.floorH + 5) / 2, sz * 11.2]} material={theme.wall} castShadow receiveShadow>
              <cylinderGeometry args={[2.4, 2.6, 2 * def.floorH + 5, 14]} />
            </mesh>
          )))}
        <Roofs def={def} theme={theme} />
      </group>
      {/* ground floor */}
      <mesh position={[groundFloor.x, groundFloor.y, groundFloor.z]} material={floorMat} receiveShadow>
        <boxGeometry args={[groundFloor.w, groundFloor.h, groundFloor.d]} />
      </mesh>
      {/* merged interior walls, floor slabs, and stairs (cuts 100+ meshes per building to ~3!) */}
      <group userData={{ cameraObstacle: true, lodInterior: true }}>
        {innerWallGeo && <mesh geometry={innerWallGeo} material={inner} receiveShadow />}
        {slabGeo && <mesh geometry={slabGeo} material={floorMat} receiveShadow />}
        {stairs.map((b, i) => <StairStep key={i} box={b} stone={def.style === "castle"} />)}
      </group>
      <group ref={bigRef} userData={{ lodInterior: true }}>{bigRest.map(mesh)}</group>
      {cells.map((c, i) => (
        <group
          key={i}
          ref={(g) => { cellRefs.current[i] = g; }}
          userData={{ lodInterior: true }}
        >
          {c.rest.map(mesh)}
        </group>
      ))}
      <StairRailings def={def} />
      {DOORS.filter((d) => d.building === def.id).map((d) => (
        <BuildingDoor key={d.index} door={d} thick={th} />
      ))}
      {/* Glass and trim are batched across the building. */}
      {trimGeo && <mesh geometry={trimGeo} material={trimMat} castShadow />}
      {doorFrameGeo && <mesh geometry={doorFrameGeo} material={frameMat} castShadow receiveShadow />}
      {glassGeo && <mesh geometry={glassGeo} material={getGlassMat(theme.glass)} />}
      {def.style === "manor" && (
        <>
          {/* cream plinth and corner quoins */}
          <mesh position={[0, 0.2, 0.0]} material={trimMat}>
            <boxGeometry args={[f.x1 - f.x0 + 0.22, 0.4, 8.22]} />
          </mesh>
          {[-1, 1].flatMap((a) => [-1, 1].map((b) => (
            <mesh key={`${a}${b}`} position={[a * 6, def.floors * def.floorH * 0.5, b * 4]} material={trimMat}>
              <boxGeometry args={[0.46, def.floors * def.floorH, 0.46]} />
            </mesh>
          )))}
        </>
      )}
      {def.style === "lodge" && (
        <>
          {[-1, 1].map((a) => (
            <mesh key={a} position={[a * 1.6 - 1.5, 1.6, 5.7]} material={trimMat} castShadow>
              <boxGeometry args={[0.22, 3.2, 0.22]} />
            </mesh>
          ))}
          <mesh position={[-1.5, 3.2, 4.9]} rotation={[0.1, 0, 0]} castShadow>
            <boxGeometry args={[3.6, 0.16, 2.6]} />
            <primitive object={theme.roof} attach="material" />
          </mesh>
        </>
      )}
      {/* window planter under the hearth cottage's front window (other cottage layouts have no window there) */}
      {(def.template ?? def.id) === "hearth" && (
        <mesh position={[1.8, 0.78, 3.25]} material={trimMat}>
          <boxGeometry args={[1.3, 0.26, 0.35]} />
        </mesh>
      )}
    </group>
  );
});
export const HOUSE_LOOK: Record<string, { wall: string; roof: string; hipped: boolean }> = {
  hearth: { wall: "#ecdcb8", roof: "#b04a32", hipped: true },
  forge: { wall: "#7d7a74", roof: "#3a3d45", hipped: false },
  lodge: { wall: "#8b5d38", roof: "#58763c", hipped: false },
  manor: { wall: "#a8432e", roof: "#34363f", hipped: true },
  tudor: { wall: "#e3d3b4", roof: "#6a3a2c", hipped: false },
  castle: { wall: "#a9a59a", roof: "#6a6e7c", hipped: false },
  barn: { wall: "#c4624a", roof: "#8a3a30", hipped: false },
};

const proxyGeoCache = new Map<string, { walls: BufferGeometry; glassGeo: BufferGeometry | null }>();
function getBuildingProxyGeos(def: BuildingDef) {
  let cached = proxyGeoCache.get(def.id);
  if (cached) return cached;
  const parts = wallBoxes(def, { windowOpenings: true }).filter((w) => !w.inner).map(({ box }) => {
    const geo = new BoxGeometry(box.w, box.h, box.d);
    geo.translate(box.x, box.y, box.z);
    return geo;
  });
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  const glassParts: BufferGeometry[] = [];
  for (const wl of def.walls) {
    const alongX = wl.a[1] === wl.b[1],
      sign = alongX ? Math.sign(wl.b[0] - wl.a[0]) : Math.sign(wl.b[1] - wl.a[1]),
      base = (wl.floor ?? 0) * def.floorH;
    for (const o of wl.open ?? []) {
      if (o.door) continue;
      const cx = alongX ? wl.a[0] + sign * o.t : wl.a[0],
        cz = alongX ? wl.a[1] : wl.a[1] + sign * o.t,
        h = o.h ?? 1.2,
        y = base + (o.sill ?? 0.9) + h / 2;
      const gp = new PlaneGeometry(o.w, h);
      if (!alongX) gp.rotateY(Math.PI / 2);
      gp.translate(cx, y, cz);
      glassParts.push(gp);
    }
  }
  const glassMerged = glassParts.length ? mergeGeometries(glassParts) : null;
  glassParts.forEach((g) => g.dispose());
  cached = { walls: merged, glassGeo: glassMerged };
  proxyGeoCache.set(def.id, cached);
  return cached;
}

// The distant shell uses the same wall openings, reflective window glass, materials, and roof shapes, without rooms or furniture.
export const BuildingProxy = memo(function BuildingProxy({ def }: { def: BuildingDef }) {
  const theme = useMemo(() => makeTheme(def.style), [def.style]);
  const { walls, glassGeo } = useMemo(() => getBuildingProxyGeos(def), [def]);
  return <group position={[def.x, 0, def.z]} rotation={[0, def.yaw, 0]} dispose={null}>
    <mesh geometry={walls} material={theme.wall} castShadow receiveShadow />
    {glassGeo && <mesh geometry={glassGeo} material={getGlassMat(theme.glass)} />}
    <Roofs def={def} theme={theme} detailed={false} />
    {def.style === "castle" && [-1, 1].flatMap((sx) => [-1, 1].map((sz) =>
      <mesh key={`${sx}-${sz}`} position={[sx * 25.2, (2 * def.floorH + 5) / 2, sz * 11.2]} material={theme.wall} castShadow>
        <cylinderGeometry args={[2.4, 2.6, 2 * def.floorH + 5, 8]} />
      </mesh>))}
    {DOORS.filter((d) => d.building === def.id && d.exterior).map((d) =>
      <BuildingDoor key={d.index} door={d} thick={def.thick ?? THICK} animate={false} />)}
  </group>;
});
