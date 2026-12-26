import { useState } from "react";
import {
  DUNGEON_GATE_MONSTER_VALLEY, MONSTER_VALLEY_REGIONS, MONSTER_VALLEY_ROSTER, WORLD_HALF, isMonsterNpc, monsterRegionAt,
  type CivicSnapshot,
} from "@clash/shared";
import { VALLEY_COLORS, ValleyMapArt } from "./valley-map-art";
import { WorldMap, WorldMinimap, type Atlas, type Place, type PlayerPosition } from "./WorldMap";
import type { Waypoint } from "./world-route";

const [sanctuary, ...lands] = MONSTER_VALLEY_REGIONS;
const regions: Place[] = lands.map(({ id, name, x, z, color, danger }) => ({ id, name, x, z, color, note: danger }));
const leaders: Place[] = ["mv-deo-boss", "mv-dragon-elder", "mv-orc-warlord", "mv-goblin-chief", "mv-elf-elder"].map((id) => {
  const { name, title, x, z, color } = MONSTER_VALLEY_ROSTER.find((npc) => npc.id === id)!;
  return { id, name, x, z, color, note: title };
});
const landmarks: Place[] = [
  { id: "moonstone-plaza", name: "Moonstone Plaza", x: -210, z: -178, color: "#0f9d8c" },
  { id: "elven-lodges", name: "Elven Lodges", x: -218, z: -222, color: "#1d6b50" },
  { id: "goblin-campfires", name: "Goblin Campfires", x: 202, z: -172, color: "#ea6a12" },
  { id: "goblin-watchtower", name: "Goblin Watchtower", x: 214, z: -224, color: "#6b5a34" },
  { id: "ironjaw-firepit", name: "Ironjaw Firepit", x: -220, z: 200, color: "#ea6a12" },
  { id: "ironjaw-palisade", name: "Ironjaw Palisade", x: -264, z: 202, color: "#4a3324" },
  { id: "dragon-hoard", name: "Dragon Hoard", x: 244, z: 210, color: "#c08a12" },
  { id: "obsidian-ring", name: "Obsidian Ring", x: 0, z: -312, color: "#3b2f45" },
];
const gate: Place = { id: "dungeon-gate", name: "Dungeon Gate (Greenvalley)", x: DUNGEON_GATE_MONSTER_VALLEY.x, z: DUNGEON_GATE_MONSTER_VALLEY.z, color: "#06b6d4", note: `${sanctuary.name}, ${sanctuary.danger}` };
const areaName = ({ x, z }: { x: number; z: number }) => monsterRegionAt(x, z)?.name ?? "Ashen Outlands";
const ELF = "#10a36f", MONSTER = "#dc2626", BOSS = "#f97316";

const valley: Atlas = {
  title: "Monster Valley Map", world: "Whole valley", home: "Sanctuary", homeSpan: 200, gate,
  startSpan: () => WORLD_HALF * 2,
  types: { street: "Trails", terrain: "Terrain" },
  places: [
    { name: "Dungeon Gate", entries: [gate] },
    { name: "Lands", entries: regions },
    { name: "Bosses and leaders", entries: leaders },
    { name: "Landmarks", entries: landmarks },
  ],
  pins: (_overview, detail) => detail ? [...regions, ...landmarks] : regions,
  regionNames: lands.map(({ id, x, z, radius, danger }) => ({ x, z: z + (z < 0 ? -0.62 : 0.66) * radius, name: danger, color: id === "elven_glade" ? "#0b6b4a" : "#a3271a" })),
  areaName,
  viewName: (_overview, player) => {
    const region = monsterRegionAt(player.x, player.z);
    return `You are in ${areaName(player)}${region ? ` · ${region.danger}` : ""}`;
  },
  miniScale: 1.6,
  miniPlaces: [],
  Art: ValleyMapArt,
  legend: <>
    <i style={{ background: VALLEY_COLORS.street.trail }} />Trail <i style={{ background: VALLEY_COLORS.street.lava }} />Lava
    <i className="atlas-key-dot" style={{ background: ELF }} />Elf <i className="atlas-key-dot" style={{ background: MONSTER }} />Monster
    <i className="atlas-key-dot" style={{ background: BOSS }} />Boss
  </>,
};

export default function MonsterValleyMap({ civic, player, expanded, onToggle }: {
  civic: CivicSnapshot | null; player: PlayerPosition; expanded: boolean; onToggle: () => void;
}) {
  const [waypoint, setWaypoint] = useState<Waypoint | null>(null);
  // shortcut: a straight line, since the valley is open ground; use planWorldRoute with MONSTER_VALLEY_BOXES if walls ever block the way
  const route = waypoint && { points: [{ x: waypoint.x, z: waypoint.z }], distance: 0 };
  const alive = (civic?.npcs ?? []).filter((npc) => isMonsterNpc(npc) && npc.respawnAt == null && npc.health > 0);
  const markers = (units: number) => <g pointerEvents="none">
    {alive.map((npc) => {
      const boss = npc.race === "deo" || npc.race === "dragon";
      return <g key={npc.id} transform={`translate(${npc.x} ${npc.z}) scale(${units})`}>
        {boss && <circle r="9.5" fill={BOSS} fillOpacity="0.3" stroke={BOSS} />}
        <circle r={boss ? 5 : 3.4} fill={boss ? BOSS : npc.hostile ? MONSTER : ELF} stroke="#fffdf7" strokeWidth="1.1" />
      </g>;
    })}
  </g>;
  const shared = { atlas: valley, markers, player, waypoint, route, routePending: false };
  return <>
    <WorldMinimap {...shared} onOpen={onToggle} onClear={() => setWaypoint(null)} />
    {expanded && <WorldMap {...shared} onClose={onToggle} onWaypoint={setWaypoint} />}
  </>;
}
