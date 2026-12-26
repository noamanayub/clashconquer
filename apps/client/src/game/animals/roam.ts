// Where an animal goes: to a spot in its home range, a while there, on to the next one; never through a wall.
import { MAP_COLLIDERS } from "@clash/shared";
import { SHAPES, type Kind } from "./shapes";
import type { Doing, Drive } from "./rig";

export interface Home { kind: Kind; nth: number; cx: number; cz: number; rx: number; rz: number; scale: number }
/** metres a second, strolling and in a hurry; and what it does when it arrives, the likelier the more often it is named */
const HABITS: Record<Kind, { walk: number; run: number; hurry: number; does: readonly Doing[] }> = (() => {
  const grazer: Doing[] = ["graze", "graze", "graze", "look", "stand"], hunter: Doing[] = ["sniff", "look", "stand", "sit"];
  return {
    cat: { walk: 0.55, run: 1.5, hurry: 0.15, does: ["sit", "sit", "sniff", "look", "stand"] }, dog: { walk: 0.95, run: 2.1, hurry: 0.35, does: ["sniff", "sniff", "sit", "look"] },
    stag: { walk: 0.95, run: 2.6, hurry: 0.08, does: grazer }, doe: { walk: 0.9, run: 2.5, hurry: 0.08, does: grazer }, goat: { walk: 0.75, run: 1.9, hurry: 0.12, does: grazer }, rabbit: { walk: 1.1, run: 2.4, hurry: 0.3, does: grazer },
    camel: { walk: 1.15, run: 1.15, hurry: 0, does: grazer }, bactrian: { walk: 1.1, run: 1.1, hurry: 0, does: grazer },
    wolf: { walk: 1.1, run: 2.6, hurry: 0.4, does: hunter }, fox: { walk: 0.75, run: 1.9, hurry: 0.45, does: hunter }, bear: { walk: 0.95, run: 0.95, hurry: 0, does: ["sniff", "graze", "look", "stand"] }, polarBear: { walk: 1, run: 1, hurry: 0, does: ["sniff", "look", "stand"] },
    lion: { walk: 0.95, run: 0.95, hurry: 0, does: ["look", "stand", "sit", "sit"] }, lioness: { walk: 1, run: 1, hurry: 0, does: ["look", "sniff", "sit", "stand"] }, penguin: { walk: 0.32, run: 0.32, hurry: 0, does: ["look", "stand", "stand"] },
  };
})();

export class Roamer {
  readonly drive: Drive;
  /** the others it could bump into */ neighbours: Roamer[] = [];
  /** half its length, about */ readonly round: number;
  private boxes: Float64Array; private tx = 0; private tz = 0; private left = 0; private going = false; private top = 0; private pace = 0; private stuck = 0; private seed: number;

  constructor(readonly home: Home, seed: number) {
    const { kind, cx, cz, rx, rz, scale } = home, round = (this.round = SHAPES[kind].size * scale * 0.55 + 0.12), list: number[] = [];
    this.seed = seed * 7919 + 13;
    // everything that stands on the ground and is not the ground
    for (const { position: [x, y, z], size: [w, h, d] } of MAP_COLLIDERS)
      if (y + h / 2 > 0.06 && y - h / 2 < SHAPES[kind].size * scale * 1.4 && Math.abs(x - cx) < rx + w / 2 + round && Math.abs(z - cz) < rz + d / 2 + round) list.push(x - w / 2 - round, x + w / 2 + round, z - d / 2 - round, z + d / 2 + round);
    this.boxes = new Float64Array(list);
    this.drive = { x: cx, z: cz, yaw: this.chance() * 6.28, scale, doing: "stand", gaze: 0, watching: false, dt: 0, time: 0, motion: 1 };
    for (let i = 0; i < 60; i++) { this.spot(); this.drive.x = this.tx; this.drive.z = this.tz; if (this.free(this.tx, this.tz)) break; }
    this.rest();
    this.left *= this.chance();
  }
  private chance() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  private spot() { const { cx, cz, rx, rz } = this.home, a = this.chance() * Math.PI * 2, r = Math.sqrt(this.chance()); this.tx = cx + Math.cos(a) * r * rx; this.tz = cz + Math.sin(a) * r * rz; }
  free(x: number, z: number) { const b = this.boxes; for (let i = 0; i < b.length; i += 4) if (x > b[i]! && x < b[i + 1]! && z > b[i + 2]! && z < b[i + 3]!) return false; return true; }
  /** nothing in the way, looking every fifteen centimetres */
  private open(x0: number, z0: number, x1: number, z1: number) { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.15); for (let i = 1; i <= n; i++) if (!this.free(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n)) return false; return true; }
  private rest() { const { does } = HABITS[this.home.kind]; this.going = false; this.drive.doing = does[Math.floor(this.chance() * does.length)]!; this.left = (this.drive.doing === "sit" ? 9 : 4) + this.chance() * 8; }
  private leave() {
    const { drive } = this, habit = HABITS[this.home.kind];
    for (let i = 0; i < 8; i++) {
      this.spot();
      const far = Math.hypot(this.tx - drive.x, this.tz - drive.z);
      if (far < this.round * 1.5 || !this.open(drive.x, drive.z, this.tx, this.tz)) continue;
      this.going = true; this.stuck = 0; drive.doing = "stand"; this.top = (far > 3 && this.chance() < habit.hurry ? habit.run : habit.walk) * (0.88 + 0.24 * this.chance());
      return;
    }
    this.left = 1.5;
  }
  /** `eyeX, eyeZ`: who is looking; it looks back when it has nothing better to do */
  step(dt: number, time: number, eyeX: number, eyeZ: number, still: boolean) {
    const { drive, home } = this, wasAt = this.pace;
    drive.dt = dt; drive.time = time + this.round * 9 + home.cx; drive.motion = still ? 0.15 : 1;
    const ex = eyeX - drive.x, ez = eyeZ - drive.z, near = ex * ex + ez * ez;
    drive.watching = !this.going && drive.doing !== "graze" && drive.doing !== "sniff" && near < 81 && near > 0.5;
    drive.gaze = Math.atan2(ex, ez);
    if (still) { if (drive.doing === "graze" || drive.doing === "sniff") drive.doing = "stand"; return; }
    if (!this.going) { this.pace = 0; if ((this.left -= dt) <= 0) this.leave(); return; }
    const dx = this.tx - drive.x, dz = this.tz - drive.z, far = Math.hypot(dx, dz), turn = Math.atan2(Math.sin(Math.atan2(dx, dz) - drive.yaw), Math.cos(Math.atan2(dx, dz) - drive.yaw)), quick = 1.1 + 0.8 / (0.4 + this.round);
    drive.yaw += Math.max(-quick, Math.min(quick, turn * 2.6)) * dt;
    // it slows down to turn and to stop
    const want = this.top * Math.max(0, Math.min(1, 1.35 - Math.abs(turn) * 1.1)) * Math.min(1, 0.3 + far / (this.top * 1.1));
    this.pace = wasAt + Math.max(-3 * dt, Math.min(1.6 * dt, want - wasAt));
    const go = this.pace * dt, x = drive.x + Math.sin(drive.yaw) * go, z = drive.z + Math.cos(drive.yaw) * go;
    let clear = this.free(x, z);
    for (const o of this.neighbours) { const nx = o.drive.x - x, nz = o.drive.z - z, d = this.round + o.round; if (nx * nx + nz * nz < d * d && nx * Math.sin(drive.yaw) + nz * Math.cos(drive.yaw) > 0) clear = false; }
    if (clear) { drive.x = x; drive.z = z; } else { this.pace = 0; this.stuck += dt; }
    if (far < 0.25 + this.round * 0.3 || this.stuck > 1.2) this.rest();
  }
}
/** tells animals whose ranges meet about each other */
export function acquaint(all: readonly Roamer[]) {
  for (const a of all) a.neighbours = all.filter((b) => b !== a && Math.abs(a.home.cx - b.home.cx) < a.home.rx + b.home.rx + 2 && Math.abs(a.home.cz - b.home.cz) < a.home.rz + b.home.rz + 2);
}
