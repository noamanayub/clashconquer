import { memo, useId } from "react";
import { DUNGEON_GATE_MONSTER_VALLEY, MONSTER_VALLEY_REGIONS, MONSTER_VALLEY_STRUCTURES, WORLD_HALF, type MonsterRegion, type MonsterStructure } from "@clash/shared";
import type { WorldMapType } from "./world-map-art";

const edge = WORLD_HALF;
export const VALLEY_COLORS = {
  street: {
    slate: "#d3d0ca", slateInk: "#a9a59d", trailEdge: "#a99c87", trail: "#fffaf0", plaza: "#d5ebe6", plazaInk: "#79b3ab",
    elven_glade: "#b5d9a4", goblin_warren: "#d3d49c", orc_stronghold: "#e8bf97", dragon_spire: "#dcb1a8", deos_rift: "#d3aa9d",
    tree: "#74a96c", bramble: "#949a55", rock: "#bd8a62", ash: "#8d6a68", lava: "#ef6a34",
    elfRoof: "#4f9a7c", hide: "#8f8b56", basalt: "#8b6656", timber: "#7d5b3f", obsidian: "#5d4d5c", ink: "#4d4238",
  },
  terrain: {
    slate: "#9b9893", slateInk: "#7b7872", trailEdge: "#6f6455", trail: "#dccdb2", plaza: "#b0cfca", plazaInk: "#4f938b",
    elven_glade: "#7fb573", goblin_warren: "#a4a568", orc_stronghold: "#c58656", dragon_spire: "#9a6a66", deos_rift: "#8d5f57",
    tree: "#2f7048", bramble: "#626b30", rock: "#7e4a2c", ash: "#493539", lava: "#ff7a2f",
    elfRoof: "#1d6b50", hide: "#5c6443", basalt: "#4e3a35", timber: "#4a3324", obsidian: "#2a2230", ink: "#2f2620",
  },
} as const;

const [, ...lands] = MONSTER_VALLEY_REGIONS;
// The world's ground shader fades each land out a little inside its radius, along a wavy border.
const outline = ({ x, z, radius }: MonsterRegion, seed: number) => `M${Array.from({ length: 72 }, (_, index) => {
  const a = index / 72 * Math.PI * 2;
  const r = radius * 0.97 + Math.sin(a * 3 + seed) * 7 + Math.sin(a * 5 + seed * 2.3) * 5 + Math.sin(a * 11 + seed) * 2.5;
  return `${(x + Math.cos(a) * r).toFixed(1)} ${(z + Math.sin(a) * r).toFixed(1)}`;
}).join("L")}Z`;
const shapes = lands.map((region, index) => ({ id: region.biome, d: outline(region, index * 1.7) }));
let seed = 41;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const spots = ({ x, z, radius }: { x: number; z: number; radius: number }, count: number) => Array.from({ length: count }, () => {
  const a = random() * Math.PI * 2, r = Math.sqrt(random()) * radius * 0.85;
  return [x + Math.cos(a) * r, z + Math.sin(a) * r, random()] as const;
});
const f = (value: number) => value.toFixed(1);
const [elves, goblins, orcs, dragons, deo] = lands;
const blobs = (points: ReturnType<typeof spots>, size: number) => points.map(([x, z, k]) => {
  const r = size * (0.5 + k);
  return `M${f(x - r)} ${f(z)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`;
}).join("");
const peaks = (points: ReturnType<typeof spots>, size: number) => points.map(([x, z, k]) => {
  const r = size * (0.6 + k);
  return `M${f(x - r)} ${f(z + r)}L${f(x)} ${f(z - r * 1.3)}L${f(x + r)} ${f(z + r)}Z`;
}).join("");
const cracks = (points: ReturnType<typeof spots>, length: number) => points.map(([x, z, k]) => {
  let a = k * Math.PI * 2, px = x, pz = z, d = `M${f(x)} ${f(z)}`;
  for (let step = 0; step < 5; step++) {
    a += (random() - 0.5) * 1.7;
    px += Math.cos(a) * length;
    pz += Math.sin(a) * length;
    d += `L${f(px)} ${f(pz)}`;
  }
  return d;
}).join("");
// Cracks start well inside so that none runs out over the border.
const inner = (region: MonsterRegion) => ({ ...region, radius: region.radius * 0.72 });
const nature = {
  trees: blobs(spots(elves, 210), 4.6), brambles: blobs(spots(goblins, 110), 3.4), limestone: peaks(spots(goblins, 70), 3.2),
  boulders: blobs(spots(orcs, 80), 2.8), clay: cracks(spots(inner(orcs), 34), 8),
  spires: peaks([...spots(dragons, 60), ...spots(deo, 46)], 3.6), lava: cracks([...spots(inner(dragons), 26), ...spots(inner(deo), 26)], 9),
  ridges: peaks(Array.from({ length: 300 }, () => [(random() * 2 - 1) * (edge - 20), (random() * 2 - 1) * (edge - 20), random()] as const)
    .filter(([x, z]) => Math.hypot(x, z) > 90 && lands.every((land) => Math.hypot(x - land.x, z - land.z) > land.radius + 22)), 8),
};
const trails = lands.map(({ x, z }) => `M0 0L${x} ${z}`).join("");
const sides = (count: number, r: number, turn = 0) => Array.from({ length: count }, (_, index) => {
  const a = (index + 0.5) / count * Math.PI * 2 + turn;
  return `${(Math.sin(a) * r).toFixed(2)},${(Math.cos(a) * r).toFixed(2)}`;
}).join(" ");
const crag = (r: number) => Array.from({ length: 10 }, (_, index) => {
  const a = index / 10 * Math.PI * 2, reach = r * (index % 2 ? 0.55 : 1.05);
  return `${(Math.sin(a) * reach).toFixed(2)},${(Math.cos(a) * reach).toFixed(2)}`;
}).join(" ");

type Colors = (typeof VALLEY_COLORS)[WorldMapType];
function Building({ structure: { kind, radius, boxSize }, colors }: { structure: MonsterStructure; colors: Colors }) {
  switch (kind) {
    case "elven_lodge": return <><polygon points={sides(8, radius)} fill={colors.elfRoof} /><polygon points={sides(8, radius * 0.5)} fill={colors.elfRoof} stroke="#e2c46a" /></>;
    case "elven_pavilion": return <><polygon points={sides(6, radius)} fill={colors.elfRoof} stroke="#e2c46a" /><circle r="0.9" fill="#a7f3d0" stroke="none" /></>;
    case "goblin_hut": return <><polygon points={sides(5, radius * 1.1)} fill={colors.hide} /><path d={`M0 0L0 ${radius * 0.95}`} /></>;
    case "goblin_watchtower": return <><rect x="-2.6" y="-2.6" width="5.2" height="5.2" fill={colors.timber} /><path d="M-2.6-2.6L2.6 2.6M2.6-2.6L-2.6 2.6" stroke="#e8dcc0" /></>;
    case "orc_longhouse": return <><polygon points={sides(6, radius)} fill={colors.basalt} /><circle r={radius * 0.5} fill={colors.rock} /></>;
    case "orc_palisade": return <rect x={-boxSize![0] / 2} y={-boxSize![2] / 2} width={boxSize![0]} height={boxSize![2]} fill={colors.timber} />;
    case "goblin_campfire":
    case "orc_firepit": return <circle r={radius * 1.3} fill="#f97316" stroke="#7c2d12" />;
    case "dragon_crag": return <><polygon points={crag(radius)} fill={colors.obsidian} /><circle r={radius * 0.22} fill={colors.lava} stroke="none" /></>;
    case "dragon_hoard": return <circle r={radius} fill="#f0c23e" stroke="#8a6414" />;
    case "obsidian_monolith": return <polygon points={sides(4, radius)} fill={colors.obsidian} stroke={colors.lava} />;
  }
}

// shortcut: trees, rocks and lava are placed for looks, not each at its real spot; share the scatter in MonsterValley.tsx if that matters
export const ValleyMapArt = memo(function ValleyMapArt({ detail, overview, type = "street" }: { detail: boolean; overview: boolean; type?: WorldMapType }) {
  const id = useId();
  const colors = VALLEY_COLORS[type];
  const illustrated = type === "terrain";
  const { x, z, safeRadius } = DUNGEON_GATE_MONSTER_VALLEY;
  return <g pointerEvents="none">
    <defs>
      <pattern id={`${id}-flags`} width="9" height="9" patternUnits="userSpaceOnUse">
        <path d="M0 0H9M0 4.5H9M3 0V4.5M7 4.5V9" fill="none" stroke={colors.plazaInk} strokeWidth="0.5" opacity="0.55" />
      </pattern>
    </defs>
    <rect x={-edge} y={-edge} width={2 * edge} height={2 * edge} fill={colors.slate} />
    <rect x={-edge} y={-edge} width={2 * edge} height={2 * edge} fill="none" stroke={colors.ink} strokeWidth="5" />
    <path d={nature.ridges} fill={colors.slateInk} fillOpacity="0.32" stroke={colors.slateInk} strokeWidth="1" strokeLinejoin="round" />
    {shapes.map(({ id: land, d }) => <path key={land} d={d} fill={colors[land as keyof Colors]} stroke={colors.ink} strokeOpacity="0.28" strokeWidth="2" />)}
    <path d={nature.trees} fill={colors.tree} opacity={illustrated ? 0.72 : 0.5} />
    <path d={nature.limestone} fill={colors.slateInk} opacity="0.6" />
    <path d={nature.brambles} fill={colors.bramble} opacity="0.55" />
    <path d={nature.boulders} fill={colors.rock} opacity="0.6" />
    <path d={nature.clay} fill="none" stroke={colors.rock} strokeWidth="1.2" strokeLinejoin="round" opacity="0.7" />
    <path d={nature.lava} fill="none" stroke={colors.lava} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" opacity={illustrated ? 0.9 : 0.7} />
    <path d={nature.spires} fill={colors.ash} opacity="0.7" />
    <circle cx="0" cy="-360" r="36" fill={colors.ash} fillOpacity="0.55" stroke={colors.lava} strokeWidth="4" />
    <path d={trails} fill="none" stroke={colors.trailEdge} strokeWidth={overview ? 5 : 11} vectorEffect={overview ? "non-scaling-stroke" : undefined} />
    <path d={trails} fill="none" stroke={colors.trail} strokeWidth={overview ? 3.4 : 8.4} vectorEffect={overview ? "non-scaling-stroke" : undefined} />
    <circle cx={x} cy={z} r="62" fill={colors.plaza} stroke={colors.plazaInk} strokeWidth="1.6" />
    <circle cx={x} cy={z} r="62" fill={`url(#${id}-flags)`} />
    <circle cx={x} cy={z} r={safeRadius} fill="none" stroke={colors.plazaInk} strokeWidth="1.4" strokeDasharray="5 3.5" />
    <circle cx={x} cy={z} r="17.5" fill="none" stroke="#2cb5ab" strokeWidth="1" />
    <circle cx="-210" cy="-190" r="13" fill={colors.plaza} stroke={colors.plazaInk} />
    <g strokeWidth="0.7" stroke={colors.ink} strokeLinejoin="round">
      {MONSTER_VALLEY_STRUCTURES.map((structure) => <g key={structure.id}
        transform={`translate(${structure.x} ${structure.z}) rotate(${-structure.rotation * 180 / Math.PI})${detail ? "" : " scale(1.25)"}`}>
        <Building structure={structure} colors={colors} />
      </g>)}
    </g>
  </g>;
});
