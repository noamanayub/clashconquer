import { ARENA_BENCH_ROWS, DISTRICTS } from "./hub.ts";

export const CHAMPIONS_ARENA = DISTRICTS.find((district) => district.id === "arena")!;
export const ARENA_STEWARD_ID = "arena-steward";
export const ARENA_KNOCKDOWN_HP = 20;
export const SPAR_RANGE = 2.5;
export const ARENA_RING_RADIUS = 10.5;
export const ARENA_ENTRY = { x: CHAMPIONS_ARENA.x + 5, z: CHAMPIONS_ARENA.z - 10 };
export const ARENA_JOIN_RANGE = 3;

export function nearArenaSteward(pos: { x: number; y: number; z: number }) {
  return Math.abs(pos.y - 1.1) <= 1.3 && Math.hypot(pos.x - ARENA_ENTRY.x, pos.z - ARENA_ENTRY.z) <= ARENA_JOIN_RANGE;
}

export const ARENA_BENCHES = [-1, 1].flatMap((side) => ARENA_BENCH_ROWS.map((bench) => ({
  x: CHAMPIONS_ARENA.x + side * bench.x,
  z: CHAMPIONS_ARENA.z,
  top: bench.height,
})));

export const ARENA_SPECTATORS = ARENA_BENCHES.flatMap((bench, index) => [-9 + index % 4, 3 + index % 4].map((offset) => ({
  x: bench.x, y: bench.top, z: bench.z + offset,
})));

export type ArenaActivity = "steward" | "spectator" | "waiting" | "fighting" | "bandaging" | "drinking" | "returning";
export interface ChampionsArenaState {
  phase: "calling" | "fighting" | "recovery";
  player: "queued" | "fighting" | null;
  opponentId: string | null;
  fighters: { id: string; name: string; hp: number; maxHp: number; level?: number }[];
  /** every arena regular, best record first (scoreboard) */
  standings?: { id: string; name: string; level: number; wins: number; losses: number }[];
  bouts: number;
  call: string;
  cheerAt: number;
}

export const WORLD_MINUTE_MS = 1200;
const MINUTES_PER_DAY = 1440;
const START_MINUTE = 8 * 60;

export function worldClock(epoch: number, now: number) {
  const elapsed = Math.floor(Math.max(0, now - epoch) / WORLD_MINUTE_MS);
  const minute = elapsed + START_MINUTE;
  return { day: 1 + Math.floor(minute / MINUTES_PER_DAY), minute: minute % MINUTES_PER_DAY };
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** "Monday · 8:05 AM" — day 1 is a Monday */
export function weekdayTime(day: number, minute: number) {
  const hour = Math.floor(minute / 60), hour12 = hour % 12 || 12;
  return `${WEEKDAYS[(day - 1) % 7]} · ${hour12}:${String(minute % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

export function worldDaylight(minute: number) {
  const sunHeight = Math.sin((minute / MINUTES_PER_DAY - 0.25) * 2 * Math.PI);
  const twilight = Math.min(1, Math.max(0, (sunHeight + 0.12) / 0.3));
  return twilight * twilight * (3 - 2 * twilight);
}

export interface SettlementState {
  day: number;
  minute: number;
  stage: number;
  provisions: number;
  materials: number;
}
