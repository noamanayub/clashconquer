import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, DoubleSide, MeshStandardMaterial, Shape, type Group } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { StairStep, StairRailings } from "./Stairs";
import { shared } from "./materials";
import { isDoorOpen, view } from "./doors";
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
  type DoorDef,
  type BuildingStyle,
} from "@clash/shared";

const flat = (color: string, extra: Partial<ConstructorParameters<typeof MeshStandardMaterial>[0]> = {}) =>
  new MeshStandardMaterial({ color, roughness: 1, ...extra });

function WindowGlass({ color }: { color: string }) {
  return (
    <meshStandardMaterial
      color={color}
      transparent
      opacity={0.16}
      depthWrite={false}
      side={DoubleSide}
      roughness={0.15}
      metalness={0}
    />
  );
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
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, 0, s * (d / 2 + 0.01)]} rotation={[0, s > 0 ? 0 : Math.PI, 0]} material={wall}>
          <shapeGeometry args={[gable(w, (rh * (w / 2)) / half)]} />
        </mesh>
      ))}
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
              <boxGeometry args={[1.1, 0.9, 0.06]} />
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
      // flat battlemented roof + a central keep tower with a flag
      const stone = shared("stone", 3.2),
        crenel = [];
      for (let i = -11; detailed && i <= 11; i++) {
        crenel.push([i * 2.2, top + 0.85, 10.15, 1.2, 1.3, 0.8]);
        crenel.push([i * 2.2, top + 0.85, -10.15, 1.2, 1.3, 0.8]);
      }
      for (let i = -4; detailed && i <= 4; i++) {
        crenel.push([24.15, top + 0.85, i * 2.2, 0.8, 1.3, 1.2]);
        crenel.push([-24.15, top + 0.85, i * 2.2, 0.8, 1.3, 1.2]);
      }
      return (
        <>
          <mesh position={[0, top + 0.2, 0]} material={stone} castShadow receiveShadow>
            <boxGeometry args={[49.4, 0.4, 21.4]} />
          </mesh>
          {crenel.map((c, i) => (
            <mesh key={i} position={[c[0], c[1], c[2]]} material={stone} castShadow>
              <boxGeometry args={[c[3], c[4], c[5]]} />
            </mesh>
          ))}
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
          <mesh position={[0.9, top + 16.6, -1]}>
            <boxGeometry args={[1.8, 1, 0.05]} />
            <meshStandardMaterial color="#b82a32" />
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
              <mesh position={[0.7, top + 9.5, 0]}>
                <boxGeometry args={[1.4, 0.8, 0.05]} />
                <meshStandardMaterial color="#b82a32" />
              </mesh>
            </group>
          )))}
        </>
      );
    }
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
  if (!m) propMats.set(k, (m = flat(color, glow ? { emissive: color, emissiveIntensity: 1.4 } : {})));
  return m;
};

/** a hinged door leaf that swings open/closed smoothly with the door state */
function DoorLeaf({ d, mat }: { d: DoorDef; mat: MeshStandardMaterial }) {
  const hinge = useRef<Group>(null),
    angle = useRef(0),
    dir = d.local.alongX ? [d.local.sign, 0] : [0, d.local.sign],
    lw = d.w - 0.18;
  useFrame((_, dt) => {
    const target = isDoorOpen(d.index) ? d.swing : 0;
    angle.current += (target - angle.current) * (1 - Math.exp(-Math.min(dt, 0.05) * 7));
    if (hinge.current) hinge.current.rotation.y = angle.current;
  });
  const args: [number, number, number] = d.local.alongX ? [lw, d.h - 0.05, 0.07] : [0.07, d.h - 0.05, lw];
  return (
    <group ref={hinge} position={[d.local.x - (dir[0] * d.w) / 2, d.local.base, d.local.z - (dir[1] * d.w) / 2]}>
      <mesh position={[dir[0] * (lw / 2 + 0.09), d.h / 2, dir[1] * (lw / 2 + 0.09)]} material={mat} castShadow receiveShadow>
        <boxGeometry args={args} />
      </mesh>
      <mesh position={[dir[0] * (lw + 0.0), d.h * 0.45, dir[1] * (lw + 0.0)]}>
        <boxGeometry args={[0.16, 0.06, 0.16]} />
        <meshStandardMaterial color="#c9a24a" metalness={0.7} roughness={0.35} />
      </mesh>
    </group>
  );
}
type Item =
  | { t: "wall" | "slab" | "stair"; b: Box }
  | { t: "prop"; b: Box; color: string; glow?: boolean };
const CELL = 8;
export function Building({ def }: { def: BuildingDef }) {
  const bigRef = useRef<Group>(null),
    cellRefs = useRef<(Group | null)[]>([]),
    tick = useRef(0),
    doorMat = useMemo(() => shared("wood", 0.9, "#a87a52", 0.5), []);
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
    trimMat = useMemo(() => flat(theme.trim), [theme]);
  const { cells, bigSolid, bigRest } = useMemo(() => {
    const map = new Map<string, { x: number; z: number; solid: Item[]; rest: Item[] }>(),
      bigSolid: Item[] = [],
      bigRest: Item[] = [],
      add = (item: Item) => {
        const b = item.b,
          solid = item.t === "wall" || item.t === "slab" || item.t === "stair";
        if (Math.max(b.w, b.d) > 9) return void (solid ? bigSolid : bigRest).push(item);
        const gx = Math.floor(b.x / CELL),
          gz = Math.floor(b.z / CELL),
          k = gx + "," + gz;
        let c = map.get(k);
        if (!c) map.set(k, (c = { x: (gx + 0.5) * CELL, z: (gz + 0.5) * CELL, solid: [], rest: [] }));
        (solid ? c.solid : c.rest).push(item);
      };
    walls.filter((w) => w.inner).forEach((w) => add({ t: "wall", b: w.box }));
    slabBoxes(def).forEach((b) => add({ t: "slab", b }));
    stairBoxes(def).forEach((b) => add({ t: "stair", b }));
    def.props.forEach((p) => {
      if (!p.hidden) add({ t: "prop", b: propBox(def, p), color: p.color, glow: p.glow });
    });
    return {
      cells: [...map.values()].map((c) => ({ ...c, w: toWorld(def, { x: c.x, z: c.z, y: 0, w: 0, h: 0, d: 0 }) })),
      bigSolid,
      bigRest,
    };
  }, [def, walls]);
  const cellsRef = useRef(cells);
  cellsRef.current = cells;
  const mesh = (it: Item, i: number) => it.t === "stair" ? (
    <StairStep key={i} box={it.b} stone={def.style === "castle"} />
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
      {/* exterior shell: camera is kept from clipping through it */}
      <group userData={{ cameraObstacle: true }}>
        {walls
          .filter((w) => !w.inner)
          .map((w, i) => (
            <mesh key={i} position={[w.box.x, w.box.y, w.box.z]} material={theme.wall} castShadow receiveShadow>
              <boxGeometry args={[w.box.w, w.box.h, w.box.d]} />
            </mesh>
          ))}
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
      <group userData={{ cameraObstacle: true, lodInterior: true }}>{bigSolid.map(mesh)}</group>
      <group ref={bigRef} userData={{ lodInterior: true }}>{bigRest.map(mesh)}</group>
      {cells.map((c, i) => (
        <group
          key={i}
          userData={{ lodInterior: true }}
        >
          <group userData={{ cameraObstacle: true }}>{c.solid.map(mesh)}</group>
          <group ref={(g) => { cellRefs.current[i] = g; }}>{c.rest.map(mesh)}</group>
        </group>
      ))}
      <StairRailings def={def} />
      {DOORS.filter((d) => d.building === def.id).map((d) => (
        <DoorLeaf key={d.index} d={d} mat={doorMat} />
      ))}
      {/* windows (glass + frame on both faces) and door frames */}
      {def.walls.map((wl, wi) => {
        const alongX = wl.a[1] === wl.b[1],
          sign = alongX ? Math.sign(wl.b[0] - wl.a[0]) : Math.sign(wl.b[1] - wl.a[1]),
          base = (wl.floor ?? 0) * def.floorH;
        return (wl.open ?? []).map((o, oi) => {
          const cx = alongX ? wl.a[0] + sign * o.t : wl.a[0],
            cz = alongX ? wl.a[1] : wl.a[1] + sign * o.t,
            h = o.h ?? (o.door ? 2.4 : 1.2),
            y = base + (o.door ? h / 2 : (o.sill ?? 0.9) + h / 2);
          if (o.door)
            return [-1, 1].map((s) => (
              <mesh
                key={`${wi}-${oi}-${s}`}
                position={[alongX ? cx + (s * o.w) / 2 : cx, y, alongX ? cz : cz + (s * o.w) / 2]}
                material={trimMat}
                castShadow
              >
                <boxGeometry args={alongX ? [0.14, h, th + 0.1] : [th + 0.1, h, 0.14]} />
              </mesh>
            ));
          return <group key={`${wi}-${oi}`}>
            <mesh position={[cx, y, cz]} rotation={[0, alongX ? 0 : Math.PI / 2, 0]}>
              <planeGeometry args={[o.w, h]} />
              <WindowGlass color={theme.glass} />
            </mesh>
            {[-1, 1].map((side) => (
            <group
              key={`${wi}-${oi}-${side}`}
              position={[alongX ? cx : cx + side * (th / 2 + 0.02), y, alongX ? cz + side * (th / 2 + 0.02) : cz]}
              rotation={[0, alongX ? 0 : Math.PI / 2, 0]}
            >
              <mesh material={trimMat}>
                <boxGeometry args={[0.07, h + 0.12, 0.09]} />
              </mesh>
              <mesh material={trimMat}>
                <boxGeometry args={[o.w + 0.14, 0.07, 0.09]} />
              </mesh>
              <mesh position={[0, -h / 2 - 0.05, side * 0.06]} material={trimMat}>
                <boxGeometry args={[o.w + 0.3, 0.1, 0.22]} />
              </mesh>
            </group>
          ))}</group>;
        });
      })}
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
      {def.style === "tudor" && (
        <>
          {/* bay window glass under the overhang */}
          <mesh position={[-0.8, def.floorH + 1.4, 3.84]}>
            <boxGeometry args={[2.4, 1.6, 0.06]} />
            <WindowGlass color={theme.glass} />
          </mesh>
          <mesh position={[-0.8, def.floorH + 0.5, 3.4]} material={trimMat} castShadow>
            <boxGeometry args={[2.9, 0.3, 0.9]} />
          </mesh>
        </>
      )}
      {def.style === "cottage" && (
        <mesh position={[1.8, 0.78, 3.25]} material={trimMat}>
          <boxGeometry args={[1.3, 0.26, 0.35]} />
        </mesh>
      )}
    </group>
  );
}
export const HOUSE_LOOK: Record<string, { wall: string; roof: string; hipped: boolean }> = {
  hearth: { wall: "#ecdcb8", roof: "#b04a32", hipped: true },
  forge: { wall: "#7d7a74", roof: "#3a3d45", hipped: false },
  lodge: { wall: "#8b5d38", roof: "#58763c", hipped: false },
  manor: { wall: "#a8432e", roof: "#34363f", hipped: true },
  tudor: { wall: "#e3d3b4", roof: "#6a3a2c", hipped: false },
  castle: { wall: "#a9a59a", roof: "#6a6e7c", hipped: false },
  barn: { wall: "#c4624a", roof: "#8a3a30", hipped: false },
};

// The distant shell uses the same wall openings, materials, and roof shapes, without rooms or furniture.
export function BuildingProxy({ def }: { def: BuildingDef }) {
  const theme = useMemo(() => makeTheme(def.style), [def.style]);
  const walls = useMemo(() => {
    const parts = wallBoxes(def, { windowOpenings: true }).filter((w) => !w.inner).map(({ box }) => {
      const geo = new BoxGeometry(box.w, box.h, box.d);
      geo.translate(box.x, box.y, box.z);
      return geo;
    });
    const merged = mergeGeometries(parts)!;
    parts.forEach((g) => g.dispose());
    return merged;
  }, [def]);
  useEffect(() => () => walls.dispose(), [walls]);
  return <group position={[def.x, 0, def.z]} rotation={[0, def.yaw, 0]}>
    <mesh geometry={walls} material={theme.wall} />
    <Roofs def={def} theme={theme} detailed={false} />
    {def.style === "castle" && [-1, 1].flatMap((sx) => [-1, 1].map((sz) =>
      <mesh key={`${sx}-${sz}`} position={[sx * 25.2, (2 * def.floorH + 5) / 2, sz * 11.2]} material={theme.wall}>
        <cylinderGeometry args={[2.4, 2.6, 2 * def.floorH + 5, 8]} />
      </mesh>))}
    {DOORS.filter((d) => d.building === def.id).map((d) =>
      <mesh key={d.index} position={[d.local.x, d.y0 + d.h / 2, d.local.z]} material={shared("wood", 0.9, "#a87a52")}>
        <boxGeometry args={d.local.alongX ? [d.w, d.h, 0.08] : [0.08, d.h, d.w]} />
      </mesh>)}
  </group>;
}
