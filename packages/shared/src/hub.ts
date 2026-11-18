// Shared layout for rendering, navigation, and authoritative collision.
export const WORLD_HALF = 240;
export const HUB_ROADS = [-112, 0, 112] as const;
export const HUB_CROSSROADS = [-176, -96, 64, 144] as const;
export type LandmarkKind = "fountain" | "tower" | "ruins" | "mine" | "shrine" | "arena" | "portal" | "spring" | "dock" | "camp";
export interface District {
  id: string;
  name: string;
  x: number;
  z: number;
  color: string;
  kind: LandmarkKind;
}
export const DISTRICTS: District[] = [
  { id: "market", name: "Grand Bazaar", x: -112, z: 32, color: "#d2a455", kind: "fountain" },
  { id: "guild", name: "Adventurers' Guild", x: -112, z: -112, color: "#678caa", kind: "fountain" },
  { id: "royal", name: "Crown Courtyard", x: 0, z: -160, color: "#bd9856", kind: "fountain" },
  { id: "academy", name: "Arcane Academy", x: 112, z: -112, color: "#a28bce", kind: "tower" },
  { id: "forest", name: "Moonwood Sanctuary", x: -184, z: -176, color: "#7fbcb1", kind: "shrine" },
  { id: "ruins", name: "Forgotten Temple", x: -184, z: -96, color: "#a1a58b", kind: "ruins" },
  { id: "mine", name: "Dragonstone Mine", x: 184, z: -176, color: "#b28f6c", kind: "mine" },
  { id: "shrine", name: "Dawnlight Shrine", x: 184, z: -96, color: "#e3c7a1", kind: "shrine" },
  { id: "farm", name: "Golden Acre Farmlands", x: 112, z: 80, color: "#b8b15c", kind: "fountain" },
  { id: "harbor", name: "Riverwatch Docks", x: 184, z: -16, color: "#7ea7b4", kind: "dock" },
  { id: "homes", name: "Hearthside Village", x: -112, z: 144, color: "#c79878", kind: "fountain" },
  { id: "craft", name: "Artisans' Quarter", x: -184, z: 64, color: "#bd8964", kind: "camp" },
  { id: "arena", name: "Champions' Arena", x: 0, z: 160, color: "#bc7864", kind: "arena" },
  { id: "caravan", name: "Wanderers' Caravan", x: -184, z: 144, color: "#c7ab7c", kind: "camp" },
  { id: "springs", name: "Jade Hot Springs", x: 112, z: 176, color: "#88b7a6", kind: "spring" },
  { id: "portal", name: "Wayfarer Portal Garden", x: 0, z: 80, color: "#91b8d3", kind: "portal" },
];
export function districtAt(x: number, z: number) {
  let nearest: District | undefined, distance = 43;
  for (const district of DISTRICTS) {
    const d = Math.hypot(x - district.x, z - district.z);
    if (d < distance) { distance = d; nearest = district; }
  }
  return nearest;
}
export function onHubRoad(x: number, z: number, margin = 4) {
  return HUB_ROADS.some((r) => Math.abs(x - r) < margin) ||
    HUB_CROSSROADS.some((r) => Math.abs(z - r) < margin);
}
export const HUB_STALLS = [-132, -122, -102, -92].flatMap((x) =>
  [16, 48].map((z) => [x, z, z === 16 ? 0 : Math.PI] as const),
);
export const HUB_TREES = Array.from({ length: 210 }, (_, i) => {
  const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
  return [(hash(i + 2) - 0.5) * 448, (hash(i + 713) - 0.5) * 448, 0.9 + hash(i + 51) * 0.8] as const;
}).filter(([x, z]) => (Math.abs(x) > 76 || Math.abs(z) > 76) &&
  !(z > -39 && z < -19) && !onHubRoad(x, z, 8) &&
  !DISTRICTS.some((d) => Math.hypot(x - d.x, z - d.z) < 35) &&
  !(x > 72 && x < 155 && z > 75 && z < 135));

// Local boxes are also used to construct the landmark geometry.
export interface LandmarkBox { x: number; y: number; z: number; w: number; h: number; d: number; color: string }
export function landmarkBoxes(kind: LandmarkKind): LandmarkBox[] {
  const boxes: LandmarkBox[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color = "#a3a18c") => boxes.push({ x, y, z, w, h, d, color });
  if (kind === "fountain" || kind === "spring") {
    for (const side of [-1, 1]) {
      box(side * 4.5, 0.45, 0, 0.6, 0.9, 9.6);
      box(0, 0.45, side * 4.5, 8.4, 0.9, 0.6);
    }
    if (kind === "fountain") { box(0, 1.2, 0, 1.5, 2.4, 1.5); box(0, 2.5, 0, 3.6, 0.3, 3.6); }
  } else if (kind === "tower") {
    box(0, 9, 0, 8, 18, 8, "#88879d");
    for (const y of [1, 8, 16, 18]) box(0, y, 0, 9.2, 0.5, 9.2, "#b8b0cb");
  } else if (kind === "portal") {
    for (const x of [-4, 4]) box(x, 4.5, 0, 1.5, 9, 2, "#777f96");
    box(0, 9, 0, 9.5, 1.4, 2, "#b2abc2");
  } else if (kind === "shrine" || kind === "ruins") {
    for (const x of [-6, 6]) for (const z of [-5, 5]) {
      const h = kind === "ruins" && z > 0 ? 3 : 7;
      box(x, h / 2, z, 1.6, h, 1.6);
      box(x, h, z, 2.2, 0.5, 2.2, "#c4bea7");
    }
    box(0, 0.5, 0, 3, 1, 3, "#c4bea7");
    box(0, 7.5, -5, 14, 1, 2, "#b8b29b");
    if (kind === "shrine") box(0, 7.5, 5, 14, 1, 2, "#b8b29b");
  } else if (kind === "mine") {
    for (const x of [-5, 5]) box(x, 3.5, 0, 4, 7, 7, "#77766e");
    box(0, 7.5, 0, 14, 3, 8, "#77766e");
    box(0, 3, -3.5, 6, 6, 0.5, "#272d30");
    for (const x of [-2.8, 2.8]) box(x, 2.8, 1, 0.45, 5.6, 0.5, "#70523a");
    box(0, 5.5, 1, 6.4, 0.5, 0.5, "#70523a");
  } else if (kind === "arena") {
    for (const side of [-1, 1]) for (let step = 0; step < 4; step++) {
      box(side * (14 + step * 1.6), 0.5 + step * 0.55, 0, 1.6, 1 + step * 1.1, 30, "#9b998a");
      box(0, 0.5 + step * 0.55, side * (14 + step * 1.6), 26, 1 + step * 1.1, 1.6, "#9b998a");
    }
  } else if (kind === "dock") {
    box(0, 0.12, -9, 12, 0.24, 18, "#95724e");
    for (const x of [-5, 5]) for (const z of [-16, -8, -1]) box(x, 0.8, z, 0.35, 1.6, 0.35, "#614b34");
  } else {
    box(0, 0.4, 0, 3, 0.8, 3, "#6b665b");
    for (const x of [-6, 6]) box(x, 0.5, 0, 1.1, 1, 5, "#8a6441");
  }
  return boxes;
}
