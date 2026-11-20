import { ARENA_BENCHES, ARENA_SPECTATORS, BUILDINGS, CAMP_LAYOUT, CHAMPIONS_ARENA, DECOR, DISTRICTS, groundFloorBox, propBox, toWorld } from "@clash/shared";
// Places the local player can sit with E. Each seat is a line segment (a point for stools)
// at a surface height; the player sits at the point on it closest to where they stand.
type SeatDef = { ax: number; az: number; bx: number; bz: number; base: number; top: number; floor?: number; face?: [number, number] };
export type Sitting = { x: number; z: number; base: number; top: number; yaw: number };
/** the local player's current seat (client-only: other players still see them standing) */
export const seated: { current: Sitting | null } = { current: null };

/** log seats around the campfire, relative to its centre (also drawn by Props) */
export const CAMPFIRE_LOGS = [200, 280, 120].map((d) => {
  const a = (d * Math.PI) / 180;
  return { x: Math.cos(a) * 1.95, z: Math.sin(a) * 1.95, a };
});
const [fx, fz] = DECOR.campfire;
const SEATS: SeatDef[] = [
  ...ARENA_BENCHES.flatMap((bench) => [-13, -7, -4, -1, 1, 4, 7, 13].flatMap((offset) => {
    const z = bench.z + offset;
    if (ARENA_SPECTATORS.some((spectator) => spectator.x === bench.x && Math.abs(spectator.z - z) < 0.9)) return [];
    return [{ ax: bench.x, bx: bench.x, az: z, floor: bench.top, bz: z, base: bench.top - 0.45, top: bench.top, face: [CHAMPIONS_ARENA.x, CHAMPIONS_ARENA.z] as [number, number] }];
  })),
  ...DISTRICTS.filter((district) => district.kind === "camp").flatMap((district) =>
    CAMP_LAYOUT.benches.map((bench) => ({
      ax: district.x + bench.x, az: district.z + bench.z - CAMP_LAYOUT.bench.length / 2 + 0.35,
      bx: district.x + bench.x, bz: district.z + bench.z + CAMP_LAYOUT.bench.length / 2 - 0.35,
      base: CAMP_LAYOUT.ground, top: CAMP_LAYOUT.bench.top,
      face: [district.x, district.z] as [number, number],
    })),
  ),
  ...CAMPFIRE_LOGS.map((l) => {
    const tx = -Math.sin(l.a) * 0.37, tz = Math.cos(l.a) * 0.37; // along the log
    return { ax: fx + l.x - tx, az: fz + l.z - tz, bx: fx + l.x + tx, bz: fz + l.z + tz, base: 0, top: 0.33, face: [fx, fz] as [number, number] };
  }),
  // furniture: any solid, floor-standing box of sitting height that is narrow enough to sit on
  // (stools, benches, sofas); the wide castle dais is excluded by the depth limit
  ...BUILDINGS.flatMap((def) =>
    def.props
      .filter((p) => !p.y && p.solid !== false && !p.hidden && p.h >= 0.4 && p.h <= 0.55 && Math.min(p.w, p.d) <= 0.7)
      .map((p) => {
        const b = toWorld(def, propBox(def, p)),
          floor = groundFloorBox(def),
          alongX = b.w >= b.d,
          half = Math.max(0, (alongX ? b.w : b.d) / 2 - 0.3);
        return {
          ax: b.x - (alongX ? half : 0), az: b.z - (alongX ? 0 : half),
          bx: b.x + (alongX ? half : 0), bz: b.z + (alongX ? 0 : half),
          base: (p.floor ?? 0) === 0 ? floor.y + floor.h / 2 : b.y - b.h / 2,
          top: b.y + b.h / 2,
        };
      }),
  ),
];

/** nearest seat within reach of a player whose capsule centre is at (x, y, z) */
export function findSeat(x: number, y: number, z: number, max = 1.3): Sitting | null {
  let best: Sitting | null = null, bd = max;
  for (const s of SEATS) {
    if (Math.abs(y - 0.9 - (s.floor ?? s.base)) > 0.5) continue; // same floor only
    const dx = s.bx - s.ax, dz = s.bz - s.az, len = dx * dx + dz * dz,
      t = len ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len)) : 0,
      cx = s.ax + dx * t, cz = s.az + dz * t,
      dist = Math.hypot(x - cx, z - cz);
    if (dist >= bd) continue;
    bd = dist;
    // face the fire for the logs; otherwise face back toward where the player stood
    const yaw = s.face ? Math.atan2(s.face[0] - cx, s.face[1] - cz) : Math.atan2(x - cx, z - cz);
    best = { x: cx, z: cz, base: s.base, top: s.top, yaw };
  }
  return best;
}
