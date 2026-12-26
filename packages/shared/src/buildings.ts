import { BLACKGLASS_BEDS, BLACKGLASS_HOMES } from "./hub.ts";
import { BIOME_SETTLEMENT_HOUSES, type BiomeHouseDef } from "./biome-settlements.ts";

// Enterable buildings. One data model drives BOTH the client meshes and the Rapier colliders
// (client + server), so what you see is exactly what you collide with.
// Local space: origin = building centre, +z = front (door side). yaw must be a multiple of 90°.
export interface Box {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}
export interface Opening {
  t: number; // distance from wall start to opening centre
  w: number;
  h?: number; // door default 2.4, window default 1.2
  sill?: number; // windows only
  door?: boolean; // true = walkable gap
  arch?: boolean; // open archway: walkable, no door leaf, not interactive
  archRise?: number; // rise of the curved top above the jambs
}
export interface WallDef {
  a: [number, number];
  b: [number, number];
  floor?: number;
  inner?: boolean;
  open?: Opening[];
}
export interface StairDef {
  x: number; // centre of the lowest step's near edge
  z: number;
  dir: "+x" | "-x" | "+z" | "-z";
  steps: number;
  width: number;
  run: number;
  floor?: number;
}
export interface SlabDef {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  floor: number;
  hole?: { x0: number; x1: number; z0: number; z1: number };
}
export interface PropDef {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  floor?: number;
  y?: number; // base above floor level
  color: string;
  solid?: boolean;
  glow?: boolean;
  hidden?: boolean; // collider only (its visual is drawn elsewhere)
  kind?: FurnitureKind; // drawn as real furniture fitted to this box instead of a plain block
  face?: "+x" | "-x" | "+z" | "-z"; // front of the piece; defaults to facing away from the nearest wall
}
export type FurnitureKind =
  | "table" | "desk" | "chair" | "bench" | "pew" | "bookshelf" | "bed" | "bunk" | "wardrobe" | "nightstand"
  | "counter" | "stove" | "fireplace" | "sofa" | "crate" | "barrel" | "chest" | "hay" | "anvil" | "rack" | "column" | "throne";
export type BuildingStyle = "cottage" | "forge" | "lodge" | "manor" | "tudor" | "castle" | "barn";
export interface BuildingDef {
  id: string;
  style: BuildingStyle;
  template?: string;
  x: number;
  z: number;
  yaw: 0 | 1.5707963267948966 | 3.141592653589793 | -1.5707963267948966;
  floorH: number;
  floors: number;
  thick?: number; // wall thickness (default THICK)
  foot: { x0: number; x1: number; z0: number; z1: number };
  walls: WallDef[];
  stairs: StairDef[];
  slabs: SlabDef[];
  props: PropDef[]; // furniture, steps, railings
}
export const THICK = 0.3;
export const SLAB_T = 0.2;
const DOOR_H = 2.4;
const WIN_H = 1.2;
const levelY = (def: BuildingDef, floor = 0) => floor * def.floorH;
export function doorTop(width: number, height: number, rise: number, offset: number) {
  return height - rise + rise * Math.sqrt(Math.max(0, 1 - (offset / (width / 2)) ** 2));
}

// Rendering cuts out glass openings; collision callers keep solid window barriers.
export function wallBoxes(def: BuildingDef, { windowOpenings = false } = {}) {
  const th = def.thick ?? THICK;
  const out: { box: Box; wall: number; inner: boolean; lintel: boolean }[] = [];
  def.walls.forEach((wl, wi) => {
    const base = levelY(def, wl.floor ?? 0),
      alongX = wl.a[1] === wl.b[1],
      L = alongX ? Math.abs(wl.b[0] - wl.a[0]) : Math.abs(wl.b[1] - wl.a[1]),
      sign = alongX ? Math.sign(wl.b[0] - wl.a[0]) : Math.sign(wl.b[1] - wl.a[1]),
      cuts = (wl.open ?? [])
        .filter((o) => o.door || windowOpenings)
        .sort((p, q) => p.t - q.t);
    const push = (s: number, e: number, y0: number, y1: number, lintel: boolean) => {
      if (e - s < 0.01 || y1 - y0 < 0.01) return;
      const m = (s + e) / 2,
        len = e - s,
        cx = alongX ? wl.a[0] + sign * m : wl.a[0],
        cz = alongX ? wl.a[1] : wl.a[1] + sign * m;
      out.push({
        box: {
          x: cx,
          y: (y0 + y1) / 2,
          z: cz,
          w: alongX ? len : th,
          h: y1 - y0,
          d: alongX ? th : len,
        },
        wall: wi,
        inner: !!wl.inner,
        lintel,
      });
    };
    const ext = wl.inner ? 0 : th / 2; // partitions stop at the exterior wall centre line
    let cursor = -ext;
    for (const o of cuts) {
      push(cursor, o.t - o.w / 2, base, base + def.floorH, false);
      const sill = o.door ? 0 : (o.sill ?? 0.9);
      push(o.t - o.w / 2, o.t + o.w / 2, base, base + sill, false);
      const height = o.h ?? (o.door ? DOOR_H : WIN_H);
      if (o.archRise) {
        const slices = 16, step = o.w / slices;
        for (let index = 0; index < slices; index++) {
          const start = index * step - o.w / 2, end = start + step;
          const edge = Math.abs(start) <= Math.abs(end) ? start : end;
          push(o.t + start, o.t + end, base + doorTop(o.w, height, o.archRise, edge), base + def.floorH, true);
        }
      } else {
        push(o.t - o.w / 2, o.t + o.w / 2, base + sill + height, base + def.floorH, true);
      }
      cursor = o.t + o.w / 2;
    }
    push(cursor, L + ext, base, base + def.floorH, false);
  });
  return out;
}
export function stairBoxes(def: BuildingDef): Box[] {
  const out: Box[] = [];
  for (const s of def.stairs) {
    const base = levelY(def, s.floor ?? 0),
      rise = def.floorH / s.steps,
      dx = s.dir === "+x" ? 1 : s.dir === "-x" ? -1 : 0,
      dz = s.dir === "+z" ? 1 : s.dir === "-z" ? -1 : 0;
    for (let i = 0; i < s.steps; i++) {
      const h = (i + 1) * rise;
      out.push({
        x: s.x + dx * (i + 0.5) * s.run,
        z: s.z + dz * (i + 0.5) * s.run,
        y: base + h / 2,
        w: dx ? s.run : s.width,
        d: dx ? s.width : s.run,
        h,
      });
    }
  }
  return out;
}
export interface StairRail {
  from: [number, number, number];
  to: [number, number, number];
  width: number;
}
export function stairRails(def: BuildingDef): StairRail[] {
  return def.stairs.flatMap((s) => {
    const dx = s.dir === "+x" ? 1 : s.dir === "-x" ? -1 : 0;
    const dz = s.dir === "+z" ? 1 : s.dir === "-z" ? -1 : 0;
    const base = levelY(def, s.floor ?? 0), rise = def.floorH / s.steps;
    const rails: StairRail[] = [];
    for (const side of [-1, 1]) {
      const point = (step: number, height: number): [number, number, number] => [
        s.x + dx * (step + 0.5) * s.run + dz * side * (s.width / 2 - 0.04),
        base + (step + 1) * rise + height,
        s.z + dz * (step + 0.5) * s.run - dx * side * (s.width / 2 - 0.04),
      ];
      rails.push({ from: point(0, 0.9), to: point(s.steps - 1, 0.9), width: 0.075 });
      for (let step = 0; step < s.steps; step++) {
        if (step % 3 === 0 || step === s.steps - 1)
          rails.push({ from: point(step, 0.02), to: point(step, 0.9), width: 0.055 });
      }
    }
    return rails;
  });
}
function stairRailBoxes(def: BuildingDef): Box[] {
  return stairRails(def).flatMap((rail) => {
    const delta = rail.to.map((n, i) => n - rail.from[i]);
    const count = Math.max(1, Math.ceil(Math.hypot(...delta) / 0.3));
    return Array.from({ length: count }, (_, i) => ({
      x: rail.from[0] + delta[0] * (i + 0.5) / count,
      y: rail.from[1] + delta[1] * (i + 0.5) / count,
      z: rail.from[2] + delta[2] * (i + 0.5) / count,
      w: Math.abs(delta[0]) / count + rail.width,
      h: Math.abs(delta[1]) / count + rail.width,
      d: Math.abs(delta[2]) / count + rail.width,
    }));
  });
}
export function slabBoxes(def: BuildingDef): Box[] {
  const out: Box[] = [];
  for (const s of def.slabs) {
    const y = levelY(def, s.floor) - SLAB_T / 2,
      add = (x0: number, x1: number, z0: number, z1: number) => {
        if (x1 - x0 > 0.01 && z1 - z0 > 0.01)
          out.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, y, w: x1 - x0, d: z1 - z0, h: SLAB_T });
      };
    const h = s.hole;
    if (!h) add(s.x0, s.x1, s.z0, s.z1);
    else {
      add(s.x0, s.x1, s.z0, h.z0);
      add(s.x0, s.x1, h.z1, s.z1);
      add(s.x0, h.x0, h.z0, h.z1);
      add(h.x1, s.x1, h.z0, h.z1);
    }
  }
  return out;
}
export const propBox = (def: BuildingDef, p: PropDef): Box => ({
  x: p.x,
  z: p.z,
  w: p.w,
  d: p.d,
  h: p.h,
  y: levelY(def, p.floor ?? 0) + (p.y ?? 0) + p.h / 2,
});
/** local → world, yaw is a multiple of 90° so boxes stay axis-aligned */
export function toWorld(def: BuildingDef, b: Box): Box {
  const c = Math.round(Math.cos(def.yaw)),
    s = Math.round(Math.sin(def.yaw)),
    swap = Math.abs(s) === 1;
  return {
    x: def.x + b.x * c + b.z * s,
    z: def.z - b.x * s + b.z * c,
    y: b.y,
    w: swap ? b.d : b.w,
    d: swap ? b.w : b.d,
    h: b.h,
  };
}
export function groundFloorBox(def: BuildingDef): Box {
  return {
    x: (def.foot.x0 + def.foot.x1) / 2,
    y: 0.04,
    z: (def.foot.z0 + def.foot.z1) / 2,
    w: def.foot.x1 - def.foot.x0 - 0.2,
    h: 0.08,
    d: def.foot.z1 - def.foot.z0 - 0.2,
  };
}
export function buildingObstacles(def: BuildingDef) {
  const boxes: Box[] = [
    groundFloorBox(def),
    ...wallBoxes(def).map((w) => w.box),
    ...stairBoxes(def),
    ...stairRailBoxes(def),
    ...slabBoxes(def),
    ...def.props.filter((p) => p.solid !== false).map((p) => propBox(def, p)),
  ];
  return boxes.map((b, i) => {
    const w = toWorld(def, b);
    return {
      id: `${def.id}-${i}`,
      position: [w.x, w.y, w.z] as [number, number, number],
      size: [w.w, w.h, w.d] as [number, number, number],
    };
  });
}

const win = (t: number, w = 1.1): Opening => ({ t, w, sill: 0.9, h: WIN_H });
const door = (t: number, w = 1.4, h = DOOR_H): Opening => ({ t, w, h, door: true });

// ---- Hearth cottage: L-shaped, 4 rooms (living, bedroom, kitchen, study wing) ----
const hearth: BuildingDef = {
  id: "hearth",
  style: "cottage",
  x: -14,
  z: 3,
  yaw: 0,
  floorH: 3.2,
  floors: 1,
  foot: { x0: -4, x1: 4, z0: -7, z1: 3 },
  walls: [
    { a: [-4, 3], b: [4, 3], open: [door(2.5), win(5.8)] },
    { a: [4, 3], b: [4, -3], open: [win(1.5), win(4.5)] },
    { a: [4, -3], b: [0, -3], open: [win(2)] },
    { a: [0, -3], b: [-4, -3], inner: true, open: [door(2, 1.2)] },
    { a: [-4, -3], b: [-4, 3], open: [win(1.5), win(4.5)] },
    { a: [-4, -3], b: [-4, -7], open: [win(2)] },
    { a: [-4, -7], b: [0, -7], open: [win(2)] },
    { a: [0, -7], b: [0, -3], open: [win(2)] },
    { a: [1, 3], b: [1, -3], inner: true, open: [door(1.5, 1.2), door(4.5, 1.2)] },
    { a: [1, 0], b: [4, 0], inner: true, open: [door(1.5, 1.2)] },
  ],
  stairs: [],
  slabs: [],
  props: [
    { x: -2, z: 0.2, w: 1.6, d: 1, h: 0.78, color: "#7a5636", kind: "table" },
    { x: -3.2, z: 0.2, w: 0.45, d: 0.45, h: 0.45, color: "#6a4a30", kind: "chair", face: "+x" },
    { x: -0.8, z: 0.2, w: 0.45, d: 0.45, h: 0.45, color: "#6a4a30", kind: "chair", face: "-x" },
    { x: -3.5, z: -1.8, w: 0.7, d: 1.6, h: 1.8, color: "#8a8578", kind: "fireplace" },
    { x: -3.6, z: 1.8, w: 0.45, d: 1.4, h: 1.9, color: "#5f4630", kind: "bookshelf" },
    { x: 3, z: 1.75, w: 1.6, d: 2.1, h: 0.55, color: "#9c3c33", kind: "bed" },
    { x: 3.55, z: 0.45, w: 0.5, d: 0.5, h: 0.55, color: "#6a4a30", kind: "nightstand" },
    { x: 2.4, z: -2.45, w: 2.6, d: 0.6, h: 0.92, color: "#7a5636", kind: "counter" },
    { x: 3.45, z: -1.05, w: 0.7, d: 0.7, h: 1.2, color: "#3a3a3e", kind: "stove" },
    { x: -2, z: -6.35, w: 1.6, d: 0.7, h: 0.78, color: "#7a5636", kind: "desk" },
    { x: -2, z: -5.6, w: 0.45, d: 0.45, h: 0.45, color: "#6a4a30", kind: "chair", face: "-z" },
    { x: -0.4, z: -5, w: 0.45, d: 1.4, h: 1.9, color: "#5f4630", kind: "bookshelf" },
    { x: -1.5, z: 3.7, w: 1.8, d: 0.8, h: 0.12, color: "#8a8578" }, // doorstep
  ],
};
// ---- Forge: workshop + storeroom ----
const forge: BuildingDef = {
  id: "forge",
  style: "forge",
  x: 14,
  z: -8,
  yaw: -1.5707963267948966,
  floorH: 3.4,
  floors: 1,
  foot: { x0: -5, x1: 5, z0: -3, z1: 3 },
  walls: [
    { a: [-5, 3], b: [5, 3], open: [door(3.5, 2.2, 2.8), win(8)] },
    { a: [5, 3], b: [5, -3], open: [win(3)] },
    { a: [5, -3], b: [-5, -3], open: [win(2.5), win(5.5), win(8.2)] },
    { a: [-5, -3], b: [-5, 3], open: [win(3)] },
    { a: [2, 3], b: [2, -3], inner: true, open: [door(1.8, 1.3)] },
  ],
  stairs: [],
  slabs: [],
  props: [
    { x: -4.1, z: -1.2, w: 1.5, d: 2.4, h: 1.3, color: "#6f6a62" }, // forge hearth
    { x: -4.1, z: -1.2, w: 1.0, d: 1.8, h: 0.12, y: 1.3, color: "#ff7a20", glow: true, solid: false },
    { x: -1.8, z: -0.8, w: 0.9, d: 0.5, h: 0.85, color: "#2c2c30", kind: "anvil" },
    { x: -1, z: -2.45, w: 3.2, d: 0.7, h: 0.92, color: "#6a4a30", kind: "table" }, // workbench
    { x: -2.6, z: 1.8, w: 0.7, d: 0.7, h: 0.8, color: "#5a3f2b", kind: "barrel" }, // quench barrel
    { x: 4.3, z: -2.2, w: 1, d: 1, h: 1, color: "#8a6440", kind: "crate" },
    { x: 4.3, z: -2.2, w: 0.8, d: 0.8, h: 0.8, y: 1, color: "#7a5636", kind: "crate" },
    { x: 3.2, z: 2.3, w: 0.7, d: 0.7, h: 0.9, color: "#5a3f2b", kind: "barrel" },
    { x: 3.6, z: -0.3, w: 1.6, d: 0.4, h: 1.8, color: "#5f4630", kind: "rack" },
  ],
};
// ---- Lodge: 2-storey log cabin, hall / dining / kitchen + two bedrooms ----
const FH_LODGE = 3.2;
const lodge: BuildingDef = {
  id: "lodge",
  style: "lodge",
  x: -18,
  z: -16,
  yaw: 0,
  floorH: FH_LODGE,
  floors: 2,
  foot: { x0: -4.5, x1: 4.5, z0: -3.5, z1: 3.5 },
  walls: [
    { a: [-4.5, 3.5], b: [4.5, 3.5], open: [door(3, 1.5), win(7)] },
    { a: [4.5, 3.5], b: [4.5, -3.5], open: [win(2), win(5)] },
    { a: [4.5, -3.5], b: [-4.5, -3.5], open: [win(2.2), win(6.8)] },
    { a: [-4.5, -3.5], b: [-4.5, 3.5], open: [win(2), win(5)] },
    { a: [0.5, 3.5], b: [0.5, -3.5], inner: true, open: [door(2, 1.2)] },
    { a: [0.5, 0], b: [4.5, 0], inner: true, open: [door(2.2, 1.2)] },
    // upper floor
    { a: [-4.5, 3.5], b: [4.5, 3.5], floor: 1, open: [win(2.4), win(6.6)] },
    { a: [4.5, 3.5], b: [4.5, -3.5], floor: 1, open: [win(2), win(5)] },
    { a: [4.5, -3.5], b: [-4.5, -3.5], floor: 1, open: [win(2.2), win(6.8)] },
    { a: [-4.5, -3.5], b: [-4.5, 3.5], floor: 1, open: [win(2), win(5)] },
    { a: [0.5, 3.5], b: [0.5, -3.5], floor: 1, inner: true, open: [door(5, 1.2)] },
  ],
  stairs: [{ x: -3.7, z: 2.3, dir: "-z", steps: 10, width: 1.3, run: 0.37 }],
  slabs: [{ x0: -4.5, x1: 4.5, z0: -3.5, z1: 3.5, floor: 1, hole: { x0: -4.35, x1: -3.05, z0: -1.55, z1: 3.0 } }],
  props: [
    { x: -1.6, z: -1.6, w: 1.7, d: 1, h: 0.78, color: "#7a5636", kind: "table" }, // hall table
    { x: -0.7, z: -3.05, w: 1, d: 0.45, h: 1.8, color: "#5f4630", kind: "bookshelf" },
    { x: 2.6, z: 2.4, w: 2, d: 1, h: 0.78, color: "#7a5636", kind: "table" }, // dining
    { x: 2.6, z: 1.5, w: 1.6, d: 0.4, h: 0.45, color: "#6a4a30", kind: "bench" },
    { x: 2.6, z: -2.95, w: 3, d: 0.6, h: 0.92, color: "#7a5636", kind: "counter" },
    { x: 4, z: -1.2, w: 0.7, d: 0.8, h: 1.3, color: "#3a3a3e", kind: "stove" },
    { x: -2.4, z: -3, w: 1.2, d: 0.6, h: 1.2, color: "#6f6a62", floor: 0, kind: "fireplace" },
    { x: -2.5, z: -2.8, w: 2, d: 1, h: 0.55, color: "#9c3c33", floor: 1, kind: "bed" },
    { x: -3.95, z: -2.2, w: 0.55, d: 1.2, h: 1.8, color: "#5f4630", floor: 1, kind: "wardrobe" },
    { x: 2.6, z: -2.8, w: 2, d: 1, h: 0.55, color: "#33509c", floor: 1, kind: "bed" },
    { x: 4, z: 1.6, w: 0.7, d: 0.6, h: 0.6, color: "#6a4a30", floor: 1, kind: "chest" },
    { x: -1.5, z: 4.9, w: 3, d: 2.2, h: 0.18, color: "#7a5636" }, // porch deck
  ],
};
// ---- Manor: red-brick, 2 storeys, central hall with stairs, 8 rooms + balcony ----
const FH_MANOR = 3.4;
const manorWalls = (floor: number): WallDef[] => [
  { a: [-2, 4], b: [-2, -4], floor, inner: true, open: [door(2, 1.2), door(6, 1.2)] },
  { a: [2, 4], b: [2, -4], floor, inner: true, open: [door(2, 1.2), door(6, 1.2)] },
  { a: [-6, 0], b: [-2, 0], floor, inner: true, open: [door(2, 1.1)] },
  { a: [2, 0], b: [6, 0], floor, inner: true, open: [door(2, 1.1)] },
];
const manor: BuildingDef = {
  id: "manor",
  style: "manor",
  x: 24,
  z: 36,
  yaw: 3.141592653589793,
  floorH: FH_MANOR,
  floors: 2,
  foot: { x0: -6, x1: 6, z0: -4, z1: 5.8 },
  walls: [
    { a: [-6, 4], b: [6, 4], open: [door(6, 1.7, 2.6), win(2), win(10)] },
    { a: [6, 4], b: [6, -4], open: [win(2), win(6)] },
    { a: [6, -4], b: [-6, -4], open: [win(2), win(6), win(10)] },
    { a: [-6, -4], b: [-6, 4], open: [win(2), win(6)] },
    ...manorWalls(0),
    { a: [-6, 4], b: [6, 4], floor: 1, open: [win(2), door(6, 1.4), win(10)] },
    { a: [6, 4], b: [6, -4], floor: 1, open: [win(2), win(6)] },
    { a: [6, -4], b: [-6, -4], floor: 1, open: [win(2), win(6), win(10)] },
    { a: [-6, -4], b: [-6, 4], floor: 1, open: [win(2), win(6)] },
    ...manorWalls(1),
  ],
  stairs: [{ x: 0, z: 1.8, dir: "-z", steps: 11, width: 1.2, run: 0.42 }],
  slabs: [
    { x0: -6, x1: 6, z0: -4, z1: 4, floor: 1, hole: { x0: -0.75, x1: 0.75, z0: -2.97, z1: 1.95 } },
    { x0: -1.9, x1: 1.9, z0: 4, z1: 5.7, floor: 1 }, // balcony
  ],
  props: [
    { x: 0, z: 4.55, w: 3.4, d: 0.8, h: 0.28, color: "#9a9a94" }, // entry steps
    { x: 0, z: 5.35, w: 3.4, d: 0.8, h: 0.14, color: "#9a9a94" },
    { x: -1.9, z: 4.87, w: 0.12, d: 1.42, h: 1, color: "#e8dcc4", floor: 1 }, // balcony rails
    { x: 1.9, z: 4.87, w: 0.12, d: 1.42, h: 1, color: "#e8dcc4", floor: 1 },
    { x: 0, z: 5.65, w: 3.92, d: 0.12, h: 1, color: "#e8dcc4", floor: 1 },
    { x: -4, z: 2.3, w: 1.6, d: 0.8, h: 0.45, color: "#6a4a30", kind: "table" }, // living room coffee table
    { x: -4, z: 3.45, w: 2.2, d: 0.8, h: 0.8, color: "#7a3340", kind: "sofa" },
    { x: 4, z: 2.4, w: 2.4, d: 1.1, h: 0.78, color: "#7a5636", kind: "table" }, // dining
    { x: 4, z: 1.45, w: 2, d: 0.4, h: 0.45, color: "#6a4a30", kind: "bench" },
    { x: -4, z: -2.5, w: 2, d: 0.8, h: 0.78, color: "#5f4630", kind: "desk" }, // study
    { x: -4, z: -1.6, w: 0.45, d: 0.45, h: 0.45, color: "#5f4630", kind: "chair", face: "-z" },
    { x: -5.55, z: -1.05, w: 0.45, d: 1.6, h: 2, color: "#5f4630", kind: "bookshelf" },
    { x: 4.6, z: -3.45, w: 2.4, d: 0.6, h: 0.92, color: "#7a5636", kind: "counter" }, // kitchen
    { x: 2.9, z: -3.4, w: 0.75, d: 0.7, h: 1.2, color: "#3a3a3e", kind: "stove" },
    { x: -4, z: 2.6, w: 1.8, d: 2.2, h: 0.55, color: "#9c3c33", floor: 1, kind: "bed", face: "-z" }, // beds
    { x: 4, z: 2.6, w: 1.8, d: 2.2, h: 0.55, color: "#33509c", floor: 1, kind: "bed", face: "-z" },
    { x: -4, z: -2.6, w: 1.8, d: 2.2, h: 0.55, color: "#3c8a5a", floor: 1, kind: "bed", face: "+z" },
    { x: 4, z: -2.6, w: 1.8, d: 2.2, h: 0.55, color: "#8a6a2c", floor: 1, kind: "bed", face: "+z" },
  ],
};
// ---- Tudor: tall half-timber townhouse, 2 storeys, bay window ----
const FH_TUDOR = 3;
const tudor: BuildingDef = {
  id: "tudor",
  style: "tudor",
  x: -26,
  z: 36,
  yaw: 3.141592653589793,
  floorH: FH_TUDOR,
  floors: 2,
  foot: { x0: -3.5, x1: 3.5, z0: -3, z1: 3.8 },
  walls: [
    { a: [-3.5, 3], b: [3.5, 3], open: [door(2, 1.3), win(5.2)] },
    { a: [3.5, 3], b: [3.5, -3], open: [win(2), win(4.5)] },
    { a: [3.5, -3], b: [-3.5, -3], open: [win(2), win(5)] },
    { a: [-3.5, -3], b: [-3.5, 3], open: [win(2), win(4.5)] },
    { a: [1.5, 3], b: [1.5, -3], inner: true, open: [door(5, 1.1)] },
    { a: [-3.5, 3], b: [3.5, 3], floor: 1, open: [win(1.5, 0.9), win(5.5, 0.9)] },
    { a: [3.5, 3], b: [3.5, -3], floor: 1, open: [win(2), win(4.5)] },
    { a: [3.5, -3], b: [-3.5, -3], floor: 1, open: [win(2), win(5)] },
    { a: [-3.5, -3], b: [-3.5, 3], floor: 1, open: [win(2), win(4.5)] },
    { a: [1.5, 3], b: [1.5, -3], floor: 1, inner: true, open: [door(5, 1.1)] },
  ],
  stairs: [{ x: 2.5, z: 1.9, dir: "-z", steps: 10, width: 1.2, run: 0.32 }],
  slabs: [
    { x0: -3.5, x1: 3.5, z0: -3, z1: 3, floor: 1, hole: { x0: 1.85, x1: 3.15, z0: -1.4, z1: 2.8 } },
    { x0: -2.2, x1: 0.6, z0: 3, z1: 3.8, floor: 1 }, // bay window overhang
  ],
  props: [
    { x: -1.6, z: 0.8, w: 1.8, d: 1, h: 0.78, color: "#7a5636", kind: "table" },
    { x: -1.6, z: 1.65, w: 0.45, d: 0.45, h: 0.45, color: "#6a4a30", kind: "chair", face: "-z" },
    { x: -1.6, z: -0.05, w: 0.45, d: 0.45, h: 0.45, color: "#6a4a30", kind: "chair", face: "+z" },
    { x: -3.05, z: -1.5, w: 0.45, d: 1.6, h: 1.9, color: "#5f4630", kind: "bookshelf" },
    { x: 2.9, z: -2.5, w: 0.55, d: 0.55, h: 0.8, color: "#7a5636", kind: "crate" },
    { x: -1.6, z: -1.5, w: 2.2, d: 1.6, h: 0.55, color: "#9c3c33", floor: 1, kind: "bed", face: "+x" },
    { x: 2.9, z: -2.5, w: 0.9, d: 0.55, h: 0.6, color: "#5f4630", floor: 1, kind: "chest" },
    { x: -2.2, z: 1.8, w: 1.2, d: 0.6, h: 0.55, color: "#33509c", floor: 1, kind: "chest" },
    { x: -0.8, z: 4.2, w: 2.6, d: 1.1, h: 0.28, color: "#9a9a94" },
  ],
};
// ---- helpers for the big buildings ----
/** bookshelf with coloured book blocks on its face; face = which side the books show on */
function shelf(x: number, z: number, len: number, alongX: boolean, face: 1 | -1, floor = 0, h = 3.4, color = "#4a2f1c"): PropDef[] {
  // the renderer fills the shelves with books, so one prop is the whole bookcase
  const d = 0.6;
  return [{ x, z, w: alongX ? len : d, d: alongX ? d : len, h, floor, color, kind: "bookshelf", face: `${face > 0 ? "+" : "-"}${alongX ? "z" : "x"}` }];
}
const tbl = (x: number, z: number, w: number, d: number, floor = 0, h = 0.8, color = "#7a5636"): PropDef => ({ x, z, w, d, h, floor, color, kind: "table" });
const lamp = (x: number, z: number, floor = 0, y = 4.5): PropDef => ({ x, z, w: 1.4, d: 1.4, h: 0.35, y, floor, color: "#ffc860", glow: true, solid: false });
const rug = (x: number, z: number, w: number, d: number, floor = 0, color = "#8a1f2a"): PropDef => ({ x, z, w, d, h: 0.03, floor, color, solid: false });
const banner = (x: number, z: number, alongX: boolean, floor = 0, color = "#7a1f2a"): PropDef => ({ x, z, w: alongX ? 1.8 : 0.05, d: alongX ? 0.05 : 1.8, h: 3.4, y: 1.4, floor, color, solid: false });
// head of the bed at -z
const bed = (x: number, z: number, floor: number, color: string, big = false): PropDef[] => [
  { x, z, w: big ? 3.2 : 1.8, d: big ? 2.6 : 2.2, h: 0.6, floor, color, kind: "bed", face: "+z" },
];
const chest = (x: number, z: number, floor = 0): PropDef[] => [{ x, z, w: 1.2, d: 0.8, h: 0.8, floor, color: "#6a4a2a", kind: "chest" }];
// columns stop under the upper floor slab instead of poking through it
const column = (x: number, z: number, floor = 0, h = FH_C - SLAB_T): PropDef => ({ x, z, w: 1.1, d: 1.1, h, floor, color: "#9a968c", kind: "column" });

// ---- Castle: 2 storeys, great hall + throne room, library, armory, kitchen, barracks, chapel, treasury ----
const FH_C = 5.5;
const cwin = (t: number): Opening => ({ t, w: 1.4, sill: 1.6, h: 2.2 });
const arch = (t: number, w = 3.2, h = 4): Opening => ({ t, w, h, door: true, arch: true });
const castleInner = (floor: number): WallDef[] => [
  { a: [-10, 10], b: [-10, -10], floor, inner: true, open: [arch(4), arch(16)] },
  { a: [10, 10], b: [10, -10], floor, inner: true, open: [arch(4), arch(16)] },
  { a: [-10, -3], b: [10, -3], floor, inner: true, open: [arch(10, 4, 4.2)] },
  { a: [-24, 0], b: [-10, 0], floor, inner: true, open: [arch(7, 3, 3.8)] },
  { a: [10, 0], b: [24, 0], floor, inner: true, open: [arch(7, 3, 3.8)] },
];
const castle: BuildingDef = {
  id: "castle",
  style: "castle",
  x: 0,
  z: -62,
  yaw: 0,
  floorH: FH_C,
  floors: 2,
  thick: 0.7,
  foot: { x0: -24, x1: 24, z0: -10, z1: 10 },
  walls: [
    { a: [-24, 10], b: [24, 10], open: [{ t: 24, w: 5, h: 4.6, door: true, archRise: 1.25 }, cwin(6), cwin(13), cwin(35), cwin(42)] },
    { a: [24, 10], b: [24, -10], open: [{ t: 5, w: 2.2, h: 3.2, door: true, archRise: 0.58 }, cwin(15)] },
    { a: [24, -10], b: [-24, -10], open: [cwin(6), cwin(14), cwin(24), cwin(34), cwin(42)] },
    { a: [-24, -10], b: [-24, 10], open: [cwin(5), cwin(15)] },
    ...castleInner(0),
    { a: [-24, 10], b: [24, 10], floor: 1, open: [cwin(6), cwin(13), cwin(20), cwin(28), cwin(35), cwin(42)] },
    { a: [24, 10], b: [24, -10], floor: 1, open: [cwin(5), cwin(15)] },
    { a: [24, -10], b: [-24, -10], floor: 1, open: [cwin(6), cwin(14), cwin(24), cwin(34), cwin(42)] },
    { a: [-24, -10], b: [-24, 10], floor: 1, open: [cwin(5), cwin(15)] },
    ...castleInner(1),
  ],
  stairs: [
    { x: -2.7, z: -1, dir: "-x", steps: 16, width: 3, run: 0.42 }, // grand staircase
    { x: -16.5, z: 8.1, dir: "-x", steps: 16, width: 1.6, run: 0.42 }, // library loft (runs along the front wall)
    { x: 16.5, z: 8.1, dir: "+x", steps: 16, width: 1.6, run: 0.42 }, // kitchen / guest wing
  ],
  slabs: [
    { x0: -24, x1: -10, z0: -10, z1: 10, floor: 1, hole: { x0: -23.3, x1: -16.4, z0: 7.2, z1: 9 } },
    { x0: -10, x1: 10, z0: -10, z1: 10, floor: 1, hole: { x0: -9.55, x1: -2.7, z0: -2.55, z1: 0.55 } },
    { x0: 10, x1: 24, z0: -10, z1: 10, floor: 1, hole: { x0: 16.4, x1: 23.3, z0: 7.2, z1: 9 } },
  ],
  props: [
    // corner turrets (solid)
    ...[-25.2, 25.2].flatMap((x) => [-11.2, 11.2].map((z) => ({ x, z, w: 4.4, d: 4.4, h: 2 * FH_C + 5, color: "#a9a59a", hidden: true }))),
    // ---- ground floor: great hall ----
    rug(0, 3.5, 3, 13),
    tbl(4.2, 4.5, 8.4, 1.6),
    { x: 4.2, z: 3.2, w: 8.4, d: 0.5, h: 0.48, color: "#6a4a30", kind: "bench" },
    { x: 4.2, z: 5.8, w: 8.4, d: 0.5, h: 0.48, color: "#6a4a30", kind: "bench" },
    column(-6.5, 8.5), column(6.5, 8.5), column(6.5, -1),
    { x: 9.2, z: 2, w: 0.8, d: 3, h: 3.4, color: "#6f6a62", kind: "fireplace" },
    { x: -9.2, z: 9, w: 0.8, d: 0.8, h: 2.2, color: "#8a8f98" }, { x: 9.2, z: 9, w: 0.8, d: 0.8, h: 2.2, color: "#8a8f98" },
    lamp(0, 7), lamp(0, 2), lamp(0, -1.2),
    banner(-6, 9.6, true), banner(6, 9.6, true), banner(0, 9.6, true, 1, "#c9a24a"),
    // ---- throne room ----
    rug(0, -6.5, 3, 7),
    { x: 0, z: -8, w: 8, d: 3.4, h: 0.45, color: "#6a6a72" },
    { x: 0, z: -9.05, w: 1.5, d: 1, h: 2.6, y: 0.45, color: "#7a1f2a", kind: "throne", face: "+z" },
    { x: 3.5, z: -5.2, w: 0.8, d: 0.8, h: 1.1, color: "#3a3a3e" }, { x: -3.5, z: -5.2, w: 0.8, d: 0.8, h: 1.1, color: "#3a3a3e" },
    { x: 3.5, z: -5.2, w: 0.5, d: 0.5, h: 0.3, y: 1.1, color: "#ff8a2a", glow: true, solid: false },
    { x: -3.5, z: -5.2, w: 0.5, d: 0.5, h: 0.3, y: 1.1, color: "#ff8a2a", glow: true, solid: false },
    column(-7, -6.5), column(7, -6.5),
    banner(-5, -9.6, true), banner(5, -9.6, true), lamp(0, -6.5),
    // ---- library ----
    ...shelf(-20.5, 0.75, 3.5, true, 1), ...shelf(-13, 0.75, 4, true, 1),
    ...shelf(-13.5, 3.6, 5, true, 1), ...shelf(-13.5, 6.2, 5, true, -1),
    tbl(-19, 5.5, 2.4, 1.2), { x: -19, z: 5.5, w: 0.6, d: 0.6, h: 0.6, y: 0.8, color: "#3a6fa8" },
    { x: -19, z: 4.6, w: 0.45, d: 0.45, h: 0.45, color: "#6a4a30", kind: "chair", face: "+z" },
    { x: -19, z: 6.4, w: 0.45, d: 0.45, h: 0.45, color: "#6a4a30", kind: "chair", face: "-z" },
    rug(-17, 4.5, 4, 3.5, 0, "#2a4a7a"), lamp(-17, 5), lamp(-13.5, 8),
    // ---- armory ----
    ...[-2.5, -5.5, -8.4].map((z): PropDef => ({ x: -23.2, z, w: 0.5, d: 2.4, h: 1.8, color: "#5a3a22", kind: "rack" })),
    { x: -18, z: -7, w: 0.8, d: 0.8, h: 2, color: "#8a8f98" }, { x: -14.5, z: -7, w: 0.8, d: 0.8, h: 2, color: "#8a8f98" },
    { x: -18, z: -2.6, w: 0.8, d: 0.8, h: 2, color: "#8a8f98" },
    tbl(-16, -4.5, 3.4, 1.2),
    { x: -11.6, z: -8.8, w: 0.9, d: 0.9, h: 1.1, color: "#5a3f2b", kind: "barrel" }, { x: -12.9, z: -8.8, w: 0.9, d: 0.9, h: 1.1, color: "#5a3f2b", kind: "barrel" },
    lamp(-16, -5),
    // ---- kitchen ----
    { x: 11.2, z: 2.6, w: 1.2, d: 2.6, h: 2.4, color: "#3a3a3e", kind: "fireplace", face: "+x" }, // cooking hearth
    tbl(16, 5, 5, 1.4), tbl(16, 2.6, 3, 1, 0, 0.9, "#8a6a4a"),
    ...shelf(13, 0.75, 4, true, 1, 0, 3, "#5a4430"),
    { x: 12, z: 8.6, w: 0.9, d: 0.9, h: 1.1, color: "#5a3f2b", kind: "barrel" }, { x: 13.2, z: 8.6, w: 0.9, d: 0.9, h: 1.1, color: "#5a3f2b", kind: "barrel" },
    { x: 11, z: 6.4, w: 1, d: 1, h: 0.9, color: "#b8a070", kind: "crate" }, { x: 12.2, z: 6.9, w: 1, d: 1, h: 0.7, color: "#b8a070", kind: "crate" },
    lamp(16, 4, 0, 4.2),
    // ---- barracks ----
    ...[12.5, 16, 19.5, 22.5].map((x): PropDef => ({ x, z: -8.9, w: 2, d: 1.1, h: 1.9, color: "#33509c", kind: "bunk" })),
    ...[12.5, 16, 19.5].map((x): PropDef => ({ x, z: -3.8, w: 2, d: 1.1, h: 1.9, color: "#33509c", kind: "bunk" })),
    tbl(17, -6.4, 4, 1.2), lamp(17, -6),
    // ---- first floor: gallery / banquet ----
    rug(0, 3.5, 3, 13, 1, "#2a4a7a"),
    tbl(4.5, 6.4, 8, 1.6, 1),
    { x: 4.5, z: 5.1, w: 8, d: 0.5, h: 0.48, floor: 1, color: "#6a4a30", kind: "bench" },
    { x: 4.5, z: 7.65, w: 8, d: 0.5, h: 0.48, floor: 1, color: "#6a4a30", kind: "bench" },
    column(6.5, 8.5, 1), column(-6.5, 8.5, 1), lamp(0, 7, 1), lamp(0, 2, 1),
    banner(-6, 9.6, true, 1, "#2a4a7a"), banner(6, 9.6, true, 1, "#2a4a7a"),
    // ---- royal chamber ----
    ...bed(0, -8.2, 1, "#7a1f2a", true),
    { x: -4.2, z: -9.3, w: 0.15, d: 0.15, h: 3, floor: 1, color: "#c9a24a" }, { x: 4.2, z: -9.3, w: 0.15, d: 0.15, h: 3, floor: 1, color: "#c9a24a" },
    { x: -8.6, z: -6.5, w: 1, d: 2.6, h: 2.6, floor: 1, color: "#4a2f1c", kind: "wardrobe" }, { x: 8.6, z: -6.5, w: 1, d: 2.6, h: 2.6, floor: 1, color: "#4a2f1c", kind: "wardrobe" },
    tbl(6, -4.6, 2.4, 1.2, 1), rug(0, -5, 5, 3, 1, "#c9a24a"), lamp(0, -6, 1),
    // ---- scriptorium ----
    tbl(-16, 6, 2.2, 1.2, 1), tbl(-16, 3.6, 2.2, 1.2, 1), tbl(-12.8, 4.8, 2.2, 1.2, 1),
    ...shelf(-12.7, 9.35, 5.4, true, -1, 1), ...shelf(-13, 0.75, 4, true, 1, 1), lamp(-16, 5, 1),
    // ---- chapel ----
    { x: -17, z: -8.7, w: 3.2, d: 1, h: 1.1, floor: 1, color: "#d8d0c0" },
    { x: -17, z: -8.7, w: 0.3, d: 0.3, h: 0.5, y: 1.1, floor: 1, color: "#ffd27a", glow: true, solid: false },
    ...[-2.2, -4, -5.8].flatMap((z) => [-20.5, -13.5].map((x): PropDef => ({ x, z, w: 4.6, d: 0.7, h: 0.45, floor: 1, color: "#6a4a30", kind: "pew", face: "-z" }))),
    { x: -23.55, z: -5, w: 0.1, d: 3, h: 3, y: 1.2, floor: 1, color: "#d85a7a", glow: true, solid: false },
    // ---- guest chambers ----
    ...bed(13, 6, 1, "#33509c"), ...bed(19.5, 6, 1, "#3c8a5a"), tbl(16.2, 2.4, 1.6, 1.6, 1, 0.8),
    { x: 11.4, z: 3, w: 1, d: 2, h: 2.4, floor: 1, color: "#4a2f1c", kind: "wardrobe" },
    // ---- treasury ----
    ...[12.5, 15.5, 18.5, 21.5].flatMap((x) => chest(x, -8.6, 1)), ...[13, 17, 21].flatMap((x) => chest(x, -4, 1)),
    { x: 16.5, z: -6.3, w: 0.9, d: 0.9, h: 1.2, floor: 1, color: "#8a8f98" },
    { x: 16.5, z: -6.3, w: 0.4, d: 0.4, h: 0.4, y: 1.2, floor: 1, color: "#5ae0f0", glow: true, solid: false },
    lamp(17, -6, 1),
  ],
};
// ---- Barn: red timber, big arched door, hay loft ----
const FH_B = 5;
function cwinB(t: number): Opening {
  return { t, w: 1.2, sill: 1.4, h: 1.2 };
}
const barn: BuildingDef = {
  id: "barn",
  style: "barn",
  x: 58,
  z: 8,
  yaw: -1.5707963267948966,
  floorH: FH_B,
  floors: 2,
  foot: { x0: -5, x1: 5, z0: -7, z1: 7 },
  walls: [
    { a: [-5, 7], b: [5, 7], open: [{ t: 5, w: 3.8, h: 3.8, door: true, arch: true }] },
    { a: [5, 7], b: [5, -7], open: [cwinB(4), cwinB(10)] },
    { a: [5, -7], b: [-5, -7], open: [cwinB(5)] },
    { a: [-5, -7], b: [-5, 7], open: [cwinB(4), cwinB(10)] },
    { a: [-5, 7], b: [5, 7], floor: 1, open: [{ t: 5, w: 1.6, sill: 0.4, h: 2.2 }] },
    { a: [5, 7], b: [5, -7], floor: 1, open: [cwinB(7)] },
    { a: [5, -7], b: [-5, -7], floor: 1, open: [{ t: 5, w: 1.6, sill: 0.4, h: 2.2 }] },
    { a: [-5, -7], b: [-5, 7], floor: 1, open: [cwinB(7)] },
  ],
  stairs: [{ x: -3.9, z: 5.5, dir: "-z", steps: 14, width: 1.4, run: 0.4 }],
  slabs: [
    { x0: -5, x1: 5, z0: -7, z1: 0.1, floor: 1 },
    { x0: -5, x1: -2.6, z0: 0.1, z1: 7, floor: 1, hole: { x0: -4.6, x1: -3.2, z0: 0.1, z1: 5.7 } },
  ],
  props: [
    { x: 3.4, z: 3.5, w: 2.4, d: 0.2, h: 1.2, color: "#8a6440" },
    { x: 3.4, z: 0.9, w: 2.4, d: 1, h: 0.6, color: "#6a4a30" },
    { x: -2.8, z: -3, w: 1.6, d: 1.2, h: 1, color: "#d6b45a", kind: "hay" },
    { x: -2.8, z: -3, w: 1.4, d: 1.1, h: 1, y: 1, color: "#d6b45a", kind: "hay" },
    { x: 3, z: -4, w: 1.8, d: 1.2, h: 1, color: "#d6b45a", kind: "hay" },
    { x: 0, z: -6.2, w: 3, d: 0.8, h: 0.92, color: "#7a5636", kind: "table" },
    { x: -3.8, z: -6.2, w: 0.9, d: 0.9, h: 1.1, color: "#5a3f2b", kind: "barrel" },
    { x: 2.2, z: -4.4, w: 1.6, d: 1.2, h: 0.8, floor: 1, color: "#d6b45a", kind: "hay" },
    { x: -2.2, z: -5.6, w: 1.6, d: 1.2, h: 1, floor: 1, color: "#d6b45a", kind: "hay" },
    { x: 3.4, z: -2.4, w: 1.4, d: 1.4, h: 0.7, floor: 1, color: "#d6b45a", kind: "hay" },
  ],
};
// Public interiors retain open passages between rooms.
const publicBuilding = (source: BuildingDef, id: string, x: number, z: number): BuildingDef => ({
  ...source, id, template: source.id, x, z, yaw: 0,
  walls: source.walls.map((wall) => ({ ...wall, open: wall.open?.map((opening) =>
    wall.inner && opening.door ? { ...opening, arch: true } : opening) })),
});
const blackglassLodging: BuildingDef = {
  id: "blackglass-lodging", style: "cottage", x: 0, z: 0, yaw: 0, floorH: 3, floors: 1,
  foot: { x0: -5, x1: 5, z0: -4.5, z1: 4.5 },
  walls: [
    { a: [-5, 4.5], b: [5, 4.5], open: [win(1.8), door(5, 2), win(8.2)] },
    { a: [5, 4.5], b: [5, -4.5], open: [win(4.6)] },
    { a: [5, -4.5], b: [-5, -4.5], open: [win(2.5), win(7.5)] },
    { a: [-5, -4.5], b: [-5, 4.5], open: [win(4.4)] },
  ],
  slabs: [], stairs: [], props: [],
};
/** Pushes furniture that clips a wall face back into the room, so nothing sinks into walls (visual and collider). */
function settleProps(def: BuildingDef): BuildingDef {
  const th = def.thick ?? THICK, walls = wallBoxes(def).map((w) => w.box);
  return {
    ...def,
    props: def.props.map((p) => {
      if (p.hidden) return p;
      let { x, z } = p;
      for (const wb of walls) {
        const b = propBox(def, { ...p, x, z }),
          ox = (b.w + wb.w) / 2 - Math.abs(b.x - wb.x),
          oz = (b.d + wb.d) / 2 - Math.abs(b.z - wb.z),
          oy = (b.h + wb.h) / 2 - Math.abs(b.y - wb.y);
        if (ox <= 0.005 || oz <= 0.005 || oy <= 0.005) continue;
        // only shallow clips along the wall's thickness axis; deeper overlaps are layout bugs for the audit test
        if (Math.abs(wb.w - th) < 1e-6 && wb.d > th && ox <= 0.4) x += Math.sign(b.x - wb.x) * (ox + 0.02);
        else if (Math.abs(wb.d - th) < 1e-6 && wb.w > th && oz <= 0.4) z += Math.sign(b.z - wb.z) * (oz + 0.02);
      }
      return x === p.x && z === p.z ? p : { ...p, x, z };
    }),
  };
}
function biomeSettlementBuilding(house: BiomeHouseDef): BuildingDef {
  const hw = house.w / 2;
  const hd = house.d / 2;
  const yaw: BuildingDef["yaw"] = Math.cos(house.yaw) >= 0 ? 0 : 3.141592653589793;
  const style: BuildingStyle =
    house.kind === "snow_lodge" || house.kind === "forest_cabin" ? "lodge" : "cottage";
  const woodColor =
    house.kind === "snow_lodge"
      ? "#5f4938"
      : house.kind === "desert_adobe"
        ? "#8f6948"
        : house.kind === "forest_cabin"
          ? "#5a422e"
          : "#665c52";
  return {
    id: house.id,
    template: house.kind,
    style,
    x: house.x,
    z: house.z,
    yaw,
    floorH: 3.1,
    floors: 1,
    foot: { x0: -hw, x1: hw, z0: -hd, z1: hd },
    walls: [
      { a: [-hw, hd], b: [hw, hd], open: [door(house.w / 2, 1.5)] },
      { a: [hw, hd], b: [hw, -hd], open: [win(house.d / 2)] },
      { a: [hw, -hd], b: [-hw, -hd], open: [win(house.w / 2)] },
      { a: [-hw, -hd], b: [-hw, hd], open: [win(house.d / 2)] },
    ],
    slabs: [],
    stairs: [],
    props: [
      { x: -hw + 1.25, z: -hd + 1.4, w: 1.4, d: 2.0, h: 0.55, color: "#7b4c3a", kind: "bed", face: "+z" },
      { x: hw - 1.35, z: -hd + 1.2, w: 1.3, d: 0.9, h: 0.82, color: woodColor, kind: "table" },
      { x: hw - 0.95, z: hd - 0.95, w: 0.7, d: 0.7, h: 0.9, color: "#5e432c", kind: "barrel" },
    ],
  };
}
export const BUILDINGS: BuildingDef[] = [hearth, forge, lodge, manor, tudor, castle, barn,
  publicBuilding(tudor, "bazaar-inn", -139, 32),
  publicBuilding(hearth, "bakery", -86, 32),
  publicBuilding(lodge, "guild-hall", -112, -136),
  publicBuilding(tudor, "guild-tavern", -138, -112),
  publicBuilding(forge, "guild-armory", -86, -112),
  publicBuilding(castle, "royal-palace", 0, -201),
  publicBuilding(manor, "royal-library", -40, -161),
  publicBuilding(manor, "royal-embassy", 40, -161),
  publicBuilding(manor, "academy-library", 88, -112),
  publicBuilding(tudor, "alchemy-house", 136, -112),
  publicBuilding(lodge, "academy-dormitory", 112, -140),
  publicBuilding(hearth, "forest-herbalist", -184, -204),
  publicBuilding(forge, "mine-smelter", 184, -204),
  publicBuilding(lodge, "shrine-hospice", 184, -120),
  publicBuilding(barn, "golden-acre-barn", 140, 64),
  publicBuilding(hearth, "farmhouse", 84, 64),
  publicBuilding(lodge, "dock-warehouse", 207, 0),
  publicBuilding(tudor, "fisher-inn", 161, 0),
  publicBuilding(hearth, "hearthside-west", -138, 128),
  publicBuilding(tudor, "hearthside-east", -86, 128),
  publicBuilding(lodge, "hearthside-inn", -138, 160),
  publicBuilding(hearth, "hearthside-bakery", -86, 160),
  publicBuilding(forge, "artisan-smith", -207, 64),
  publicBuilding(forge, "artisan-jeweler", -161, 64),
  publicBuilding(tudor, "artisan-tailor", -184, 90),
  publicBuilding(lodge, "caravan-inn", -184, 175),
  publicBuilding(lodge, "spring-bathhouse", 112, 202),
  publicBuilding(forge, "blackglass-forge", 132, 488),
  ...BLACKGLASS_HOMES.map((home) => ({
    ...publicBuilding(blackglassLodging, home.id, home.x, home.z),
    props: BLACKGLASS_BEDS.filter((bed) => bed.homeId === home.id).map((bed): PropDef =>
      ({ x: bed.x - home.x, z: bed.z - home.z, w: 1.7, d: 2.65, h: 0.55, color: "#8b4539", kind: "bed", face: "+z" })),
  })),
  ...BIOME_SETTLEMENT_HOUSES
    .filter((house) => house.kind !== "hearth_fire" && house.kind !== "desert_oasis")
    .map(biomeSettlementBuilding),
].map(settleProps);


// ---- interactive doors: collider closed, swing open with a key press ----
export interface DoorDef {
  index: number;
  building: string;
  x: number; // world centre
  z: number;
  y0: number; // floor level
  w: number;
  h: number;
  archRise?: number;
  exterior: boolean;
  local: { x: number; z: number; alongX: boolean; sign: number; base: number };
  swing: number; // leaf rotation (radians) when open
}
export const DOORS: DoorDef[] = BUILDINGS.flatMap((def) =>
  def.walls.flatMap((wl) => {
    const alongX = wl.a[1] === wl.b[1],
      sign = alongX ? Math.sign(wl.b[0] - wl.a[0]) : Math.sign(wl.b[1] - wl.a[1]),
      cx = (def.foot.x0 + def.foot.x1) / 2,
      cz = (def.foot.z0 + def.foot.z1) / 2,
      nsign = Math.sign(alongX ? cz - wl.a[1] : cx - wl.a[0]) || 1,
      swing = (alongX ? -nsign * sign : nsign * sign) > 0 ? Math.PI / 2 : -Math.PI / 2,
      base = levelY(def, wl.floor ?? 0);
    return (wl.open ?? [])
      .filter((o) => o.door && !o.arch)
      .map((o) => {
        const lx = alongX ? wl.a[0] + sign * o.t : wl.a[0],
          lz = alongX ? wl.a[1] : wl.a[1] + sign * o.t,
          w = toWorld(def, { x: lx, y: 0, z: lz, w: 0, h: 0, d: 0 });
        return { building: def.id, x: w.x, z: w.z, y0: base, w: o.w, h: o.h ?? DOOR_H, archRise: o.archRise, exterior: !wl.inner, local: { x: lx, z: lz, alongX, sign, base }, swing, index: 0 };
      });
  }),
)
  .map((d, index) => ({ ...d, index }));

export const DOORS_PER_WORD = 31;
export const DOOR_WORD_COUNT = Math.ceil(DOORS.length / DOORS_PER_WORD);
export type DoorState = number | readonly number[];
export function doorWord(state: DoorState, word: number) {
  return typeof state === "number" ? (word === 0 ? state : 0) : state[word] ?? 0;
}
export function doorIsOpen(state: DoorState, index: number) {
  return !!(doorWord(state, Math.floor(index / DOORS_PER_WORD)) & (1 << (index % DOORS_PER_WORD)));
}
export function withDoorOpen(state: DoorState, index: number, open: boolean): DoorState {
  const word = Math.floor(index / DOORS_PER_WORD), bit = 1 << (index % DOORS_PER_WORD);
  const current = doorWord(state, word), next = open ? current | bit : current & ~bit;
  if (current === next) return state;
  if (word === 0 && typeof state === "number") return next;
  const words = typeof state === "number" ? [state] : [...state];
  while (words.length <= word) words.push(0);
  words[word] = next;
  while (words.length > 1 && words[words.length - 1] === 0) words.pop();
  return words.length === 1 ? words[0] : words;
}
export const DOOR_COLLIDERS = DOORS.map((d) => {
  const w = toWorld(BUILDINGS.find((b) => b.id === d.building)!, {
    x: d.local.x,
    y: d.local.base + d.h / 2,
    z: d.local.z,
    w: d.local.alongX ? d.w : 0.12,
    h: d.h,
    d: d.local.alongX ? 0.12 : d.w,
  });
  return {
    id: `door-${d.index}`,
    position: [w.x, w.y, w.z] as [number, number, number],
    size: [w.w, w.h, w.d] as [number, number, number],
  };
});

const INTERACTION_WALLS = BUILDINGS.flatMap((building) =>
  wallBoxes(building).map(({ box }) => toWorld(building, box)),
);
function wallBlocksReach(wall: Box, from: number[], to: number[]) {
  const center = [wall.x, wall.y, wall.z], size = [wall.w, wall.h, wall.d];
  let entry = 0.001, exit = 0.995;
  for (let axis = 0; axis < 3; axis++) {
    const min = center[axis] - size[axis] / 2, max = center[axis] + size[axis] / 2;
    const delta = to[axis] - from[axis];
    if (Math.abs(delta) < 1e-8) {
      if (from[axis] < min || from[axis] > max) return false;
    } else {
      const a = (min - from[axis]) / delta, b = (max - from[axis]) / delta;
      entry = Math.max(entry, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
      if (entry > exit) return false;
    }
  }
  return entry <= exit;
}
export function hasWallLineOfSight(from: [number, number, number], to: [number, number, number]) {
  return !INTERACTION_WALLS.some((wall) => wallBlocksReach(wall, from, to));
}
export function canReachDoor(door: DoorDef, x: number, y: number, z: number, yaw?: number, max = 1.6) {
  if (Math.abs(y - (door.y0 + 1)) > 0.8) return false;
  const dx = door.x - x, dz = door.z - z, distance = Math.hypot(dx, dz);
  if (distance > max) return false;
  const shape = DOOR_COLLIDERS[door.index];
  const tangent = shape.size[0] > shape.size[2] ? dx : dz;
  if (Math.abs(tangent) > door.w / 2 + 0.2) return false;
  if (yaw !== undefined && distance > 0.35 &&
    (Math.sin(yaw) * dx + Math.cos(yaw) * dz) / distance < 0.2) return false;
  return hasWallLineOfSight([x, y, z], [door.x, door.y0 + 1.2, door.z]);
}
/** Which enclosed building (and floor) contains this point, for the indoor camera. */
export function buildingAt(x: number, y: number, z: number) {
  for (const d of BUILDINGS) {
    const c = Math.round(Math.cos(d.yaw)),
      s = Math.round(Math.sin(d.yaw)),
      dx = x - d.x,
      dz = z - d.z,
      lx = dx * c - dz * s,
      lz = dx * s + dz * c;
    if (
      lx > d.foot.x0 + 0.15 && lx < d.foot.x1 - 0.15 &&
      lz > d.foot.z0 + 0.15 && lz < d.foot.z1 - 0.15 &&
      y >= 0.5 && y < d.floors * d.floorH + 0.5
    ) {
      // A footprint rectangle also covers empty corners of L-shaped houses.
      // Use the ground-floor exterior outline before switching to the indoor camera.
      let enclosed = false;
      for (const wall of d.walls) {
        if (wall.inner || (wall.floor ?? 0) !== 0) continue;
        const [ax, az] = wall.a, [bx, bz] = wall.b;
        if ((az > lz) !== (bz > lz) && lx < ax + (bx - ax) * (lz - az) / (bz - az))
          enclosed = !enclosed;
      }
      if (enclosed)
        return { id: d.id, floor: Math.min(d.floors - 1, Math.max(0, Math.floor((y + 0.2) / d.floorH))) };
    }
  }
  return null;
}
