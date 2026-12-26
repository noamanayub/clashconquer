import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, type BufferGeometry, Color, DoubleSide, type Material, MeshStandardMaterial, type Group } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { StairStep, StairRailings } from "./Stairs";
import { BuildingDoor } from "./BuildingDoors";
import { furnitureGeometry, furnitureMaterial, pieceFor, type Facing, type PieceKind, type Slot } from "./furniture";
import { houseShell } from "./house-geometry";
import { roofMaterial, rubbleMaterial, shared, timberMaterial, type Weathering } from "./materials";
import { clothMaterial } from "./wind";
import { isDoorOpen, view } from "./doors";
import { isSphereVisible, quantizeGeometry, syncFrustum } from "./perf-utils";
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

// what wears off, what climbs up from the ground and which colours the houses of one kind come in
const meadow = { under: "stone", underScale: 1.7, underColor: "#b9ab94", loss: 0.32, grime: "#5b5240" } as const;
const WHITE: Weathering["tints"] = ["#ffffff", "#ffffff", "#ffffff", "#ffffff"], SOFT: Weathering["tints"] = ["#ffffff", "#e9e0d2", "#dfe0dc", "#f0dcc4"];
const LIME: Weathering = { ...meadow, tints: ["#f6efe2", "#eddcc0", "#e4dfd6", "#ecd6c4"] };
const ADOBE: Weathering = { under: "brick", underScale: 1.25, underColor: "#c6e0da", loss: 0.34, grime: "#c4a67c", tints: ["#efe2cc", "#e2c6a4", "#f2ece0", "#dcc0aa"] };
const MASONRY: Weathering = { ...meadow, loss: 0, tints: SOFT };
interface Theme {
  wall: MeshStandardMaterial;
  roof: MeshStandardMaterial;
  glass: string;
}
function makeTheme(def: BuildingDef): Theme {
  if (def.id.startsWith("blackglass-home"))
    return { wall: shared("plaster", 2.6, "#efe9df", 0.45, ADOBE), roof: roofMaterial("pantile", "#cc9c7e", "#a98c66", ["#ffffff", "#dcc4b4", "#f6e0cc", "#c8b4a8"]), glass: "#f8c66b" };
  switch (def.style) {
    case "forge":
      return { wall: shared("stone", 2.2, "#c2bdb4", 0.5, MASONRY), roof: roofMaterial("slate", "#6d7178", "#5a6138", WHITE), glass: "#ffb060" };
    case "lodge":
      return { wall: shared("plaster", 2.6), roof: roofMaterial("shingle", "#77614c", "#5c6a36", ["#ffffff", "#cfc6ba", "#e8d8c4", "#b8b0a8"]), glass: "#f8c66b" };
    case "manor":
      return { wall: shared("brick", 1.45, "#e4e8e6", 0.5, { ...MASONRY, loss: 0 }), roof: roofMaterial("slate", "#5c616c", "#555c38", WHITE), glass: "#a8c8e8" };
    case "tudor":
      return { wall: shared("plaster", 2.6, "#ece8e0", 0.45, { ...LIME, loss: 0.27 }), roof: roofMaterial("pantile", "#a07a68", "#6b6a50", ["#ffffff", "#dcd0c8", "#f2e0d0", "#c8bab0"]), glass: "#f8c66b" };
    case "castle":
      return { wall: shared("stone", 2.9, "#bdb7ab", 0.55, { ...MASONRY, tints: WHITE }), roof: roofMaterial("slate", "#535967", "#4f5638", WHITE), glass: "#f0c870" };
    case "barn":
      return { wall: shared("wood", 2.6, "#a87a6c", 0.5, { under: "wood", underScale: 2.6, underColor: "#9c9a96", loss: 0.3, grime: "#5b5240", tints: WHITE }), roof: roofMaterial("shingle", "#6b5a4c", "#5c6a36", WHITE), glass: "#f8c66b" };
    default:
      return { wall: shared("plaster", 2.6, "#ece8e0", 0.45, LIME), roof: roofMaterial("pantile", "#b28168", "#6e6c50", ["#ffffff", "#dcccc0", "#f4decc", "#c8b8ae"]), glass: "#f8c66b" };
  }
}

/** The outside of a house. The distant one leaves out single stones and tile ends but keeps outline, materials and colours. */
const Shell = memo(function Shell({ def, near, ground }: { def: BuildingDef; near: boolean; ground?: Material }) {
  const theme = useMemo(() => makeTheme(def), [def]), g = useMemo(() => houseShell(def, near), [def, near]), top = def.floors * def.floorH;
  return <group dispose={null}>
    {g.walls && <mesh geometry={g.walls} material={theme.wall} castShadow receiveShadow />}
    <mesh geometry={g.roof} material={theme.roof} castShadow receiveShadow />
    <mesh geometry={g.stone} material={rubbleMaterial()} castShadow={def.style === "castle"} receiveShadow />
    {/* frames and beams are thinner than a shadow texel; only log walls are worth a second draw */}
    <mesh geometry={g.timber} material={timberMaterial()} castShadow={!g.walls} receiveShadow />
    {ground && g.drift && <mesh geometry={g.drift} material={ground} receiveShadow />}
    {(def.template ?? def.id) === "forge" && <mesh position={[-4.2, top + 4.33, -1.2]} material={propMat("#ff6a10", true)}><boxGeometry args={[0.7, 0.12, 0.7]} /></mesh>}
    {def.style === "castle" && <CastleTop def={def} top={top} near={near} />}
  </group>;
});
function CastleTop({ def, top, near }: { def: BuildingDef; top: number; near: boolean }) {
  const stone = shared("stone", 2.9, "#bdb7ab", 0.55), pole = propMat("#5a4a3a");
  return <>
    <mesh position={[0, top + 0.2, 0]} material={stone} castShadow receiveShadow><boxGeometry args={[49.4, 0.4, 21.4]} /></mesh>
    <mesh position={[0, top + 5, -1]} material={stone} castShadow receiveShadow><boxGeometry args={[14, 9.6, 10]} /></mesh>
    <mesh position={[0, top + 15.8, -1]} material={pole}><cylinderGeometry args={[0.07, 0.07, 3.6, 6]} /></mesh>
    <mesh position={[0.95, top + 16.9, -1]} material={clothMaterial("flag", "#b82a32", 1.9, 1.1)}><planeGeometry args={[1.9, 1.1, 18, 6]} /></mesh>
    {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => <group key={`${sx}${sz}`} position={[sx * 25.2, 0, sz * 11.2]}>
      <mesh position={[0, (2 * def.floorH + 5) / 2, 0]} material={stone} castShadow receiveShadow><cylinderGeometry args={[2.4, 2.6, 2 * def.floorH + 5, near ? 20 : 10]} /></mesh>
      <mesh position={[0, top + 11, 0]} material={pole}><cylinderGeometry args={[0.06, 0.06, 2.2, 6]} /></mesh>
      <mesh position={[0.75, top + 11.65, 0]} material={clothMaterial("flag", "#b82a32", 1.5, 0.85)}><planeGeometry args={[1.5, 0.85, 14, 5]} /></mesh>
    </group>))}
  </>;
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
  | { t: "prop"; b: Box; color: string; glow?: boolean; kind?: PieceKind; face: Facing };

/** furniture backs onto the nearest wall and faces into the room; beds and bunks lie along their long side */
function autoFace(b: Box, kind: PieceKind | undefined, walls: Box[]): Facing {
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
function FurniturePiece({ it }: { it: Extract<Item, { t: "prop" }> & { kind: PieceKind } }) {
  const geos = furnitureGeometry(it.kind, it.b.w, it.b.h, it.b.d, it.face);
  return <group position={[it.b.x, it.b.y - it.b.h / 2, it.b.z]} dispose={null}>
    {(Object.entries(geos) as [Slot, BufferGeometry][]).map(([slot, g]) =>
      <mesh key={slot} geometry={g} material={furnitureMaterial(slot, it.color, it.kind)} castShadow={slot !== "glow"} receiveShadow />)}
  </group>;
}
const CELL = 8;
/** Normalizes a geometry to non-indexed with position/normal/uv so furniture batches merge cleanly. */
function normForMerge(src: BufferGeometry): BufferGeometry | null {
  const pos = src.getAttribute("position");
  const nrm = src.getAttribute("normal");
  if (!pos || !nrm) return null;
  const g = src.index ? src.toNonIndexed() : src.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
  }
  return g.getAttribute("uv") ? g : null;
}
function batchItemsByMaterial(items: Item[], def: BuildingDef, inner: Material, floorMat: Material) {
  const byMat = new Map<Material, BufferGeometry[]>();
  const unbatched: Item[] = [];
  const push = (mat: Material, geo: BufferGeometry) => {
    let arr = byMat.get(mat);
    if (!arr) byMat.set(mat, (arr = []));
    arr.push(geo);
  };
  for (const it of items) {
    if (it.t === "stair") {
      unbatched.push(it);
      continue;
    }
    if (it.t === "prop" && it.kind) {
      const geos = furnitureGeometry(it.kind, it.b.w, it.b.h, it.b.d, it.face);
      const entries = Object.entries(geos) as [Slot, BufferGeometry][];
      let ok = true;
      const prepared: [Material, BufferGeometry][] = [];
      for (const [slot, g] of entries) {
        const mat = furnitureMaterial(slot, it.color, it.kind);
        const norm = normForMerge(g);
        if (!norm) {
          ok = false;
          break;
        }
        norm.translate(it.b.x, it.b.y - it.b.h / 2, it.b.z);
        prepared.push([mat, norm]);
      }
      if (ok && prepared.length) {
        for (const [mat, g] of prepared) push(mat, g);
      } else {
        for (const [, g] of prepared) g.dispose();
        unbatched.push(it);
      }
      continue;
    }
    const raw = new BoxGeometry(it.b.w, it.b.h, it.b.d);
    raw.translate(it.b.x, it.b.y, it.b.z);
    const norm = raw.toNonIndexed();
    raw.dispose();
    const mat = it.t === "wall" ? inner : it.t === "prop" ? propMat(it.color, it.glow) : floorMat;
    push(mat, norm);
  }
  const batches: { mat: Material; geo: BufferGeometry; castShadow: boolean }[] = [];
  for (const [mat, geos] of byMat) {
    if (!geos.length) continue;
    const merged = mergeGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    quantizeGeometry(merged);
    batches.push({
      mat,
      geo: merged,
      castShadow: !(mat as MeshStandardMaterial).emissiveIntensity && def.style !== "castle",
    });
  }
  return { batches, unbatched };
}
export const Building = memo(function Building({ def, ground }: { def: BuildingDef; ground?: Material }) {
  const bigRef = useRef<Group>(null),
    cellRefs = useRef<(Group | null)[]>([]),
    tick = useRef(0);
  const extDoors = useMemo(() => DOORS.filter((d) => d.building === def.id && d.exterior).map((d) => d.index), [def.id]);
  // Stream and occlusion-cull interior decoration: keep hidden when outside with doors shut or off-screen.
  useFrame(({ camera }, dt) => {
    tick.current += dt;
    if (tick.current < 0.15) return;
    tick.current = 0;
    const fp = def.foot,
      c = Math.round(Math.cos(def.yaw)),
      s = Math.round(Math.sin(def.yaw)),
      dx = camera.position.x - def.x,
      dz = camera.position.z - def.z,
      lx = dx * c - dz * s,
      lz = dx * s + dz * c,
      ox = Math.max(fp.x0 - lx, 0, lx - fp.x1),
      oz = Math.max(fp.z0 - lz, 0, lz - fp.z1),
      edgeDist = Math.hypot(ox, oz),
      indoor = view.indoor === def.id;
    let showInterior = indoor;
    if (!showInterior && edgeDist < 28) {
      syncFrustum(camera);
      const radius = Math.max(fp.x1 - fp.x0, fp.z1 - fp.z0) * 0.65 + 4;
      const inView = edgeDist < 4 || isSphereVisible(def.x, 2.5, def.z, radius);
      const doorOpen = extDoors.length === 0 || extDoors.some(isDoorOpen);
      showInterior = inView && (doorOpen || edgeDist < 6.5);
    }
    if (bigRef.current) bigRef.current.visible = showInterior;
    for (let i = 0; i < cellsRef.current.length; i++) {
      const g = cellRefs.current[i],
        w = cellsRef.current[i].w;
      if (g) g.visible = showInterior && Math.hypot(camera.position.x - w.x, camera.position.z - w.z) < 20;
    }
  });
  const inner = useMemo(() => shared("plaster", 2, "#f4ecdc", 0.12), []),
    floorMat = useMemo(() => shared("wood", 3), []),
    walls = useMemo(() => wallBoxes(def, { windowOpenings: true }), [def]),
    groundFloor = groundFloorBox(def),
    glass = houseShell(def, true).glass,
    th = def.thick ?? THICK;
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
      const kind = p.kind ?? pieceFor(b, p.color, p.glow);
      add({ t: "prop", b, color: p.color, glow: p.glow, kind, face: p.face ?? autoFace(b, kind, walls.map((w) => w.box)) });
    });
    return {
      cells: [...map.values()].map((c) => ({ ...c, w: toWorld(def, { x: c.x, z: c.z, y: 0, w: 0, h: 0, d: 0 }) })),
      bigRest,
    };
  }, [def, walls]);
  const cellsRef = useRef(cells);
  cellsRef.current = cells;
  const { innerWallGeo, slabGeo, stairs } = useMemo(() => {
    const innerParts: BufferGeometry[] = [];
    for (const w of walls) if (w.inner) innerParts.push(new BoxGeometry(w.box.w, w.box.h, w.box.d).translate(w.box.x, w.box.y, w.box.z));
    const slabParts: BufferGeometry[] = [];
    for (const b of slabBoxes(def)) {
      const g = new BoxGeometry(b.w, b.h, b.d);
      g.translate(b.x, b.y, b.z);
      slabParts.push(g);
    }
    const mergeAndFree = (arr: BufferGeometry[]) => {
      if (!arr.length) return null;
      const merged = mergeGeometries(arr);
      for (const g of arr) g.dispose();
      return merged ? quantizeGeometry(merged) : null;
    };
    return {
      innerWallGeo: mergeAndFree(innerParts),
      slabGeo: mergeAndFree(slabParts),
      stairs: stairBoxes(def),
    };
  }, [def, walls]);
  const bigBatch = useMemo(() => batchItemsByMaterial(bigRest, def, inner, floorMat), [bigRest, def, inner, floorMat]);
  const cellBatches = useMemo(
    () => cells.map((c) => batchItemsByMaterial(c.rest, def, inner, floorMat)),
    [cells, def, inner, floorMat],
  );
  useEffect(
    () => () => {
      innerWallGeo?.dispose();
      slabGeo?.dispose();
    },
    [innerWallGeo, slabGeo],
  );
  useEffect(
    () => () => {
      for (const b of bigBatch.batches) b.geo.dispose();
      for (const cb of cellBatches) for (const b of cb.batches) b.geo.dispose();
    },
    [bigBatch, cellBatches],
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
      <group userData={{ cameraObstacle: true }}><Shell def={def} near ground={ground} /></group>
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
      <group ref={bigRef} userData={{ lodInterior: true }}>
        {bigBatch.batches.map((b, i) => <mesh key={`b${i}`} geometry={b.geo} material={b.mat} castShadow={b.castShadow} receiveShadow />)}
        {bigBatch.unbatched.map(mesh)}
      </group>
      {cells.map((_, i) => (
        <group
          key={i}
          ref={(g) => { cellRefs.current[i] = g; }}
          userData={{ lodInterior: true }}
        >
          {cellBatches[i]!.batches.map((b, j) => <mesh key={`b${j}`} geometry={b.geo} material={b.mat} castShadow={b.castShadow} receiveShadow />)}
          {cellBatches[i]!.unbatched.map(mesh)}
        </group>
      ))}
      <StairRailings def={def} />
      {DOORS.filter((d) => d.building === def.id).map((d) => (
        <BuildingDoor key={d.index} door={d} thick={th} />
      ))}
      {glass && <mesh geometry={glass} material={getGlassMat(makeTheme(def).glass)} dispose={null} />}
    </group>
  );
});

// The distant shell has the same walls, roof and glass, without rooms or furniture.
export const BuildingProxy = memo(function BuildingProxy({ def }: { def: BuildingDef }) {
  const { glass } = houseShell(def, false);
  return <group position={[def.x, 0, def.z]} rotation={[0, def.yaw, 0]} dispose={null}>
    <Shell def={def} near={false} />
    {glass && <mesh geometry={glass} material={getGlassMat(makeTheme(def).glass)} />}
    {DOORS.filter((d) => d.building === def.id && d.exterior).map((d) =>
      <BuildingDoor key={d.index} door={d} thick={def.thick ?? THICK} animate={false} />)}
  </group>;
});
