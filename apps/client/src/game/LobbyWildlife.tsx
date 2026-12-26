import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { DynamicDrawUsage, Euler, Matrix4, Quaternion, Vector3, type Group } from "three";
import { Beast } from "./animals/beast";
import { LAYERS, setLayers } from "./animals/coat";
import { HOMES } from "./animals/homes";
import { acquaint, Roamer } from "./animals/roam";
import { shoal, type Shoal, type Swimmer } from "./animals/swimmers";

type Quality = "low" | "medium" | "high";

/** something that swims round and round: the middle and half width and depth of its lap */
interface SwimSpec { species: Swimmer; cx: number; cz: number; rx: number; rz: number; y: number; speed: number; phase: number; scale: number }

const LAND_CULL_DIST = 105;
const RIVER_CULL_DIST_SQ = 115 * 115;
const SEA_GATE_X = 180;
const SEA_SURFACE_Y = -2.6;
const RIVER_Z_MIN = -32.0;
const RIVER_Z_MAX = -26.0;
const RIVER_Y_MIN = -0.74;
const RIVER_Y_MAX = -0.46;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function keepForQuality(index: number, total: number, quality: Quality): boolean {
  if (quality === "high") return true;
  const ratio = quality === "medium" ? 0.85 : 0.6;
  const limit = Math.max(1, Math.round(total * ratio));
  return index < limit;
}
/** the first few of each kind, as many as the quality allows */
function some<T>(list: readonly T[], kind: (item: T) => string, quality: Quality) {
  const seen = new Map<string, number>(), total = new Map<string, number>();
  for (const item of list) total.set(kind(item), (total.get(kind(item)) ?? 0) + 1);
  return list.filter((item) => { const k = kind(item), n = seen.get(k) ?? 0; seen.set(k, n + 1); return keepForQuality(n, total.get(k)!, quality); });
}

// Deterministic pseudo-random helper for spawning aquatic placements cleanly.
function seeded(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// 28 River Fish across x in [-220, 220], z in [-32.0, -26.0], strictly submerged y in [-0.74, -0.46].
const RIVER_FISH: SwimSpec[] = Array.from({ length: 28 }, (_, i) => {
  const speciesOrder: readonly ("trout" | "koi" | "bass")[] = ["trout", "koi", "bass"];
  const species = speciesOrder[i % 3]!;
  const span = 420 / 28;
  const cx = -210 + i * span + (seeded(i + 1) - 0.5) * 6;
  const rz = 0.8 + seeded(i + 41) * 0.95;
  const czBase = -29.0 + (seeded(i + 17) - 0.5) * 2.2;
  const cz = clamp(czBase, RIVER_Z_MIN + rz + 0.05, RIVER_Z_MAX - rz - 0.05);
  const rx = 3.5 + seeded(i + 73) * 5.0;
  const y = RIVER_Y_MIN + 0.05 + seeded(i + 99) * (RIVER_Y_MAX - RIVER_Y_MIN - 0.1);
  return {
    species,
    cx,
    cz,
    rx,
    rz,
    y,
    speed: 0.28 + seeded(i + 149) * 0.22,
    phase: seeded(i + 181) * Math.PI * 2,
    scale: 0.78 + seeded(i + 211) * 0.48,
  };
});

// 36 Ocean Fish in 6 schooling clusters of 6 inside x in [622, 748], z in [-220, 220], y in [-3.15, -2.76].
const OCEAN_SCHOOL_CENTERS: readonly [number, number, "tang" | "reef" | "mackerel", number][] = [
  [652, -165, "tang", -2.92],
  [712, -95, "mackerel", -2.98],
  [644, -12, "reef", -2.86],
  [724, 52, "tang", -3.02],
  [668, 128, "reef", -2.90],
  [708, 185, "mackerel", -2.96],
];

const OCEAN_FISH: SwimSpec[] = OCEAN_SCHOOL_CENTERS.flatMap(([scx, scz, species, sy], sIdx) =>
  Array.from({ length: 6 }, (_, fIdx) => {
    const idx = sIdx * 6 + fIdx;
    const rx = 8 + seeded(idx + 301) * 10;
    const rz = 12 + seeded(idx + 337) * 14;
    return {
      species,
      cx: clamp(scx + (fIdx - 2.5) * 2.2, 622 + rx, 748 - rx),
      cz: clamp(scz + (seeded(idx + 373) - 0.5) * 8, -220 + rz, 220 - rz),
      rx,
      rz,
      y: clamp(sy + (seeded(idx + 409) - 0.5) * 0.22, -3.14, -2.78),
      speed: 0.28 + seeded(idx + 431) * 0.14,
      phase: sIdx * 1.1 + fIdx * 0.34,
      scale: 0.85 + seeded(idx + 467) * 0.45,
    };
  }),
);

// 4 Leaping Dolphins around (665, -2.6, -40) and (680, -2.6, 85).
const DOLPHINS: SwimSpec[] = [
  { species: "dolphin", cx: 665, cz: -40, rx: 16, rz: 16, y: -2.225, speed: 0.28, phase: 0.0, scale: 1.08 },
  { species: "dolphin", cx: 665, cz: -40, rx: 19, rz: 19, y: -2.225, speed: 0.28, phase: 0.55, scale: 0.96 },
  { species: "dolphin", cx: 680, cz: 85, rx: 18, rz: 18, y: -2.225, speed: 0.25, phase: 1.8, scale: 1.12 },
  { species: "dolphin", cx: 680, cz: 85, rx: 15, rz: 15, y: -2.225, speed: 0.25, phase: 2.38, scale: 1.0 },
];

// 4 Manta Rays gliding smoothly just under y = -2.92.
const MANTA_RAYS: SwimSpec[] = [
  { species: "ray", cx: 646, cz: -128, rx: 14, rz: 18, y: -2.92, speed: 0.13, phase: 0.3, scale: 1.1 },
  { species: "ray", cx: 702, cz: -18, rx: 16, rz: 20, y: -2.92, speed: 0.11, phase: 2.1, scale: 1.2 },
  { species: "ray", cx: 654, cz: 108, rx: 13, rz: 17, y: -2.92, speed: 0.12, phase: 3.9, scale: 1.0 },
  { species: "ray", cx: 722, cz: 158, rx: 15, rz: 18, y: -2.92, speed: 0.10, phase: 5.0, scale: 1.15 },
];

// 4 Sea Turtles paddling gracefully at y = -2.84.
const SEA_TURTLES: SwimSpec[] = [
  { species: "turtle", cx: 636, cz: -82, rx: 9, rz: 12, y: -2.84, speed: 0.10, phase: 0.6, scale: 1.05 },
  { species: "turtle", cx: 688, cz: 18, rx: 11, rz: 13, y: -2.84, speed: 0.09, phase: 2.4, scale: 1.15 },
  { species: "turtle", cx: 648, cz: 62, rx: 10, rz: 11, y: -2.84, speed: 0.11, phase: 4.1, scale: 0.96 },
  { species: "turtle", cx: 708, cz: -146, rx: 12, rz: 12, y: -2.84, speed: 0.095, phase: 5.5, scale: 1.08 },
];

const RIVER = new Set<Swimmer>(["trout", "koi", "bass"]);
/** strokes a second, times two pi */
const BEAT: Record<Swimmer, number> = { trout: 9, koi: 6.5, bass: 7.5, tang: 8, reef: 9.5, mackerel: 13, dolphin: 7.2, ray: 2.2, turtle: 2.6 };
const at = new Vector3(), turn = new Quaternion(), tilt = new Euler(0, 0, 0, "YXZ"), size = new Vector3(), place = new Matrix4();

/** puts `f` where it is at `t` into the shared matrix */
function swim(f: SwimSpec, t: number, still: boolean) {
  const river = RIVER.has(f.species), theta = still ? f.phase : t * f.speed + f.phase, turns = river ? 2 : 1;
  at.set(f.cx + Math.cos(theta) * f.rx, f.y, f.cz + Math.sin(theta * turns) * f.rz);
  tilt.set(0, Math.atan2(-Math.sin(theta) * f.rx, Math.cos(theta * turns) * turns * f.rz), 0);
  if (river) { at.y = clamp(f.y + (still ? 0 : Math.sin(t * 1.4 + f.phase) * 0.04), RIVER_Y_MIN, RIVER_Y_MAX); at.z = clamp(at.z, RIVER_Z_MIN, RIVER_Z_MAX); }
  else if (f.species === "dolphin") {
    // it leaps to about -1.05 and dives to about -3.4, nose along the way it flies
    const leap = theta * 2;
    if (still) at.y = SEA_SURFACE_Y - 0.18;
    else { at.y = f.y + Math.sin(leap) * 1.175; tilt.x = -Math.atan2(Math.cos(leap) * 1.175 * 2, f.rx); tilt.z = -0.12; }
  } else if (!still) at.y += Math.sin(t * 1.3 + f.phase) * 0.04;
  place.compose(at, turn.setFromEuler(tilt), size.setScalar(f.scale));
}

export default function LobbyWildlife({ quality, reducedMotion }: { quality: Quality; reducedMotion: boolean }) {
  const root = useRef<Group>(null), clock = useRef(0);
  const land = useMemo(() => {
    const list = some(HOMES, (h) => h.kind, quality).map((home) => ({ beast: new Beast(home.kind, home.nth), roamer: new Roamer(home, HOMES.indexOf(home) + 1) }));
    acquaint(list.map((a) => a.roamer));
    return list;
  }, [quality]);
  const shoals = useMemo(() => {
    const all = some([...RIVER_FISH, ...OCEAN_FISH, ...DOLPHINS, ...MANTA_RAYS, ...SEA_TURTLES], (f) => (RIVER.has(f.species) ? "river" : f.species), quality);
    return [...new Set(all.map((f) => f.species))].map((kind): { kind: Swimmer; specs: SwimSpec[]; made: Shoal | null } => ({ kind, specs: all.filter((f) => f.species === kind), made: null }));
  }, [quality]);

  useEffect(() => {
    setLayers(LAYERS[quality]);
    for (const { beast } of land) root.current!.add(beast.body);
    return () => { for (const { beast } of land) beast.dispose(); };
  }, [land, quality]);
  useEffect(() => () => { for (const s of shoals) { s.made?.dispose(); s.made = null; } }, [shoals]);

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.05), t = (clock.current += dt), eyeX = camera.position.x, eyeZ = camera.position.z;
    for (const { beast, roamer } of land) {
      const { home, drive } = roamer, reach = LAND_CULL_DIST + Math.max(home.rx, home.rz);
      if ((home.cx - eyeX) ** 2 + (home.cz - eyeZ) ** 2 > reach * reach) { beast.body.visible = false; continue; }
      roamer.step(dt, t, eyeX, eyeZ, reducedMotion);
      const away = Math.hypot(drive.x - eyeX, drive.z - eyeZ, camera.position.y);
      if (away > LAND_CULL_DIST) beast.body.visible = false;
      else beast.update(drive, away);
    }
    for (const s of shoals) {
      const river = RIVER.has(s.kind);
      if (!river && eyeX <= SEA_GATE_X) { if (s.made) s.made.mesh.visible = false; continue; }
      if (!s.made) {
        // made when they are first needed: most players never see the ocean
        s.made = shoal(s.kind, s.specs.length);
        s.made.mesh.instanceMatrix.setUsage(DynamicDrawUsage); s.made.beats.setUsage(DynamicDrawUsage);
        root.current!.add(s.made.mesh);
      }
      const { mesh, beats } = s.made;
      let n = 0;
      for (const f of s.specs) {
        if (river && (f.cx - eyeX) ** 2 + (f.cz - eyeZ) ** 2 > RIVER_CULL_DIST_SQ) continue;
        swim(f, t, reducedMotion);
        mesh.setMatrixAt(n, place);
        beats.setX(n++, reducedMotion ? f.phase : t * BEAT[s.kind] + f.phase * 4);
      }
      mesh.count = n; mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = beats.needsUpdate = true;
    }
  });
  return <group ref={root} name="lobby-wildlife" />;
}
