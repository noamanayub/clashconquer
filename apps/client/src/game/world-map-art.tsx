import { memo, useId } from "react";
import {
  ARENA_RING_RADIUS, BIOME_PROPS, BIOME_SETTLEMENT_HOUSES, BUILDINGS, BUILD_PROJECTS, CAMP_LAYOUT, DECOR,
  BLACKGLASS_STREETS, DISTRICTS, FARM, HUB_CROSSROADS, HUB_ROADS, OUTLAW_WARD, TREES, WORLD_HALF,
  WORLD_SHOPS, biomeMix, landmarkBoxes, projectBoxes, shopBoxes, type ConstructionView,
} from "@clash/shared";

const edge = WORLD_HALF;
const riverZ = -29;
const palettes = {
  street: {
    woodland: "#a8ca93", meadow: "#e4edd0", snow: "#d6e8f2", upland: "#cdd5b0",
    dunes: "#eed19d", lawn: "#bada9c", water: "#79c2df", bank: "#549fb9",
    roof: "#c89f87", roofEdge: "#987963", stone: "#aeb0b7", roadEdge: "#bdb09b",
    road: "#fffdf5", highway: "#f7df9c", plaza: "#e2d3ba", crops: "#d3ca77",
    trees: "#729d63", treeLight: "#b3d29a", grassInk: "#99b56d", duneInk: "#bd8f50",
    snowInk: "#83aec7", highlandInk: "#9ba47f", outlaw: "#e7b6a5",
  },
  terrain: {
    woodland: "#709d66", meadow: "#b5ce87", snow: "#c4ddea", upland: "#aeb499",
    dunes: "#dcb47a", lawn: "#a2c175", water: "#4da9ce", bank: "#337993",
    roof: "#b67b60", roofEdge: "#734f47", stone: "#9699a7", roadEdge: "#9c8d67",
    road: "#efe1bf", highway: "#e9cc93", plaza: "#cbb28e", crops: "#b6b65d",
    trees: "#365c3f", treeLight: "#8fb67c", grassInk: "#6e8d49", duneInk: "#a16d3e",
    snowInk: "#6c9db7", highlandInk: "#7d886a", outlaw: "#c98671",
  },
} as const;
export type WorldMapType = keyof typeof palettes;
const snowArea = `M${-edge} ${-edge}H${edge}C510-575 395-430 230-286L0-158-231-278C-368-430-475-533 ${-edge} ${-edge}Z`;
const duneArea = `M${-edge} ${edge}H${edge}C478 550 365 405 240 283L0 150-246 288C-380 405-493 535 ${-edge} ${edge}Z`;
const woodsArea = `M${-edge} ${-edge}C-473-548-378-401-239-279L-173 0-242 287C-382 412-492 553 ${-edge} ${edge}Z`;

// Sample the same transition the terrain renderer uses along the edge of the valley.
const meadowOutline = Array.from({ length: 96 }, (_, index) => {
  const angle = (index / 96) * Math.PI * 2;
  const x = Math.cos(angle), z = Math.sin(angle);
  let low = 0, high = edge;
  for (let step = 0; step < 10; step++) {
    const radius = (low + high) / 2;
    if (biomeMix(x * radius, z * radius).outer < 0.5) low = radius;
    else high = radius;
  }
  return `${(x * low).toFixed(1)},${(z * low).toFixed(1)}`;
}).join(" ");

function circles(points: readonly (readonly [number, number, number])[]) {
  return points.map(([x, z, r]) => `M${(x - r).toFixed(1)} ${z.toFixed(1)}a${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(2 * r).toFixed(1)} 0a${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(-2 * r).toFixed(1)} 0`).join("");
}

const canopy = BIOME_PROPS.filter((prop) => prop.kind === "oak" || prop.kind === "pine" || prop.kind === "snowpine");
const forestTexture = circles(canopy.filter((_, index) => index % 3 === 0).map(({ x, z, scale }) => [x, z, scale * 5]));
const forestDetail = circles(canopy.map(({ x, z, scale }) => [x, z, scale * 2.6]));
const canopyHighlights = circles(canopy.filter((_, index) => index % 3 === 0).map(({ x, z, scale }) => [x - scale, z - scale, scale * 2.15]));
const villageTrees = circles(TREES.map(([x, z, scale]) => [x, z, scale * 2.45]));
const crossroads = HUB_CROSSROADS.map((z) => ({ d: `M${-edge} ${z}H${edge}`, main: z === 64 }));
const roads = [
  ...HUB_ROADS.map((x) => ({ d: `M${x} ${-edge}V${edge}`, main: x === 0 })),
  ...crossroads,
  ...BLACKGLASS_STREETS.map(([x1, z1, x2, z2]) => ({ d: `M${x1} ${z1}L${x2} ${z2}`, main: false })),
];
const sites = DISTRICTS.map((district) => ({ ...district, boxes: landmarkBoxes(district.kind) }));
const shops = WORLD_SHOPS.map((shop) => ({ ...shop, boxes: shopBoxes(shop) }));
const roofs = BUILDINGS.map(({ id, style, x, z, yaw, slabs, foot }) => ({
  id, style, x, z, yaw,
  pieces: slabs.some((slab) => slab.floor === 0) ? slabs.filter((slab) => slab.floor === 0) : [foot],
}));

export const WorldMapArt = memo(function WorldMapArt({ detail, overview, construction, type = "street" }: {
  detail: boolean; overview: boolean; construction?: ConstructionView; type?: WorldMapType;
}) {
  const id = useId();
  const colors = palettes[type];
  const illustrated = type === "terrain";
  const texture = (surface: string) => `url(#${id}-${surface})`;
  return <g pointerEvents="none">
    <defs>
      <pattern id={`${id}-grass`} width="26" height="23" patternUnits="userSpaceOnUse">
        <path d="M4 8l1.5-2M6 8l0.5-2M16 16l2.8-1.8M19 7l1-1M8 20h1.3" fill="none" stroke={colors.grassInk}
          strokeWidth="1.1" strokeLinecap="round" opacity={illustrated ? 0.58 : 0.37} />
      </pattern>
      <pattern id={`${id}-dunes`} width="44" height="28" patternUnits="userSpaceOnUse">
        <path d="M1 10q9-5 18-1t22-2M10 23q6-3 12-1t12-1" fill="none" stroke={colors.duneInk}
          strokeWidth="1.2" strokeLinecap="round" opacity={illustrated ? 0.58 : 0.42} />
      </pattern>
      <pattern id={`${id}-snow`} width="28" height="23" patternUnits="userSpaceOnUse">
        <path d="M1 16l4-4 3 2 4-5 4 5M20 6l2-2 2 2M24 19h1" fill="none" stroke={colors.snowInk}
          strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" opacity={illustrated ? 0.57 : 0.38} />
      </pattern>
      <pattern id={`${id}-stone`} width="30" height="26" patternUnits="userSpaceOnUse">
        <path d="M3 9l3-4 3 4zM15 18l4-5 4 5zM23 7h2" fill="none" stroke={colors.highlandInk}
          strokeWidth="1" strokeLinecap="round" opacity={illustrated ? 0.58 : 0.36} />
      </pattern>
      <pattern id={`${id}-water`} width="16" height="6" patternUnits="userSpaceOnUse">
        <path d="M1 2q3 1.3 6 0M10 5h3" fill="none" stroke="#eefbff" strokeWidth="0.65" strokeLinecap="round"
          opacity={illustrated ? 0.68 : 0.58} />
      </pattern>
      <pattern id={`${id}-roof`} width="3.4" height="3.4" patternUnits="userSpaceOnUse">
        <path d="M0 0h3.4M0 1.7h3.4M0.8 0v1.7M2.5 1.7v1.7" stroke={colors.roofEdge} strokeWidth="0.24"
          fill="none" opacity={illustrated ? 0.47 : 0.25} />
      </pattern>
    </defs>
    <rect x={-edge} y={-edge} width={2 * edge} height={2 * edge} fill={colors.upland} />
    <rect x={-edge} y={-edge} width={2 * edge} height={2 * edge} fill={texture("stone")} />
    <path d={snowArea} fill={colors.snow} />
    <path d={snowArea} fill={texture("snow")} />
    <path d={duneArea} fill={colors.dunes} />
    <path d={duneArea} fill={texture("dunes")} />
    <path d={woodsArea} fill={colors.woodland} />
    <path d={woodsArea} fill={texture("grass")} />
    <polygon points={meadowOutline} fill={colors.meadow} />
    <polygon points={meadowOutline} fill={texture("grass")} />
    <path d={detail ? forestDetail : forestTexture} fill={colors.trees} opacity={illustrated ? 0.67 : 0.49} />
    {illustrated && <path d={canopyHighlights} fill={colors.treeLight} opacity="0.66" />}
    <path d={villageTrees} fill={colors.trees} opacity={illustrated ? 0.74 : 0.52} />
    {sites.map(({ id, x, z, kind }) => (
      <circle key={id} cx={x} cy={z} r={kind === "arena" ? 23 : 12} fill={kind === "spring" ? colors.lawn : colors.plaza} />
    ))}
    <rect x={OUTLAW_WARD.x - OUTLAW_WARD.radius} y={OUTLAW_WARD.z - OUTLAW_WARD.radius} width={2 * OUTLAW_WARD.radius} height={2 * OUTLAW_WARD.radius}
      rx="3" fill={colors.outlaw} stroke="#a86c5c" strokeDasharray="4 3" strokeWidth="1.25" />
    <g fill="none" strokeLinejoin="round">
      {roads.map(({ d, main }) => <path key={d} d={d} stroke={colors.roadEdge} strokeWidth={overview ? main ? 5 : 3.4 : main ? 8.2 : 6.5}
        vectorEffect={overview ? "non-scaling-stroke" : undefined} />)}
      {roads.map(({ d, main }) => <path key={d} d={d} stroke={main ? colors.highway : colors.road} strokeWidth={overview ? main ? 3.5 : 2.2 : main ? 6.5 : 5.1}
        vectorEffect={overview ? "non-scaling-stroke" : undefined} />)}
    </g>
    <path d={`M${-edge} ${riverZ}H${edge}`} fill="none" stroke={colors.bank} strokeWidth="11.6" />
    <path d={`M${-edge} ${riverZ}H${edge}`} fill="none" stroke={colors.water} strokeWidth="10" />
    <rect x={-edge} y={riverZ - 5} width={2 * edge} height="10" fill={texture("water")} />
    {HUB_ROADS.map((x) => <g key={x} transform={`translate(${x} ${riverZ})`}>
      <rect x="-3.7" y="-6.2" width="7.4" height="12.4" rx="0.5" fill={colors.road} stroke="#af9e84" strokeWidth="0.9" />
    </g>)}
    {FARM.fields.map(({ id, x0, x1, z0, z1 }) => <g key={id}>
      <rect x={x0} y={z0} width={x1 - x0} height={z1 - z0} rx="0.65" fill={colors.crops} stroke="#c2b786" strokeWidth="0.65" />
      <path d={Array.from({ length: detail ? 6 : 4 }, (_, row) =>
        `M${x0 + (row + 1) * (x1 - x0) / (detail ? 7 : 5)} ${z0 + 1.4}V${z1 - 1.4}`).join("")}
        stroke={illustrated ? "#83894a" : "#a6a15e"} strokeWidth={detail ? "0.7" : "0.9"} />
    </g>)}
    <g fill={colors.roof} stroke={colors.roofEdge} strokeWidth="0.7">
      {roofs.map(({ id, style, x, z, yaw, pieces }) => <g key={id} transform={`translate(${x} ${z}) rotate(${-yaw * 180 / Math.PI})`} fill={style === "castle" ? colors.stone : colors.roof}>
        {pieces.map(({ x0, x1, z0, z1 }, index) => <g key={index}>
          <rect x={x0} y={z0} width={x1 - x0} height={z1 - z0} />
          {detail && <rect x={x0} y={z0} width={x1 - x0} height={z1 - z0} fill={texture("roof")} stroke="none" />}
        </g>)}
      </g>)}
      {sites.map(({ id, x, z, kind, boxes }) => <g key={id} transform={`translate(${x} ${z})`}>
        {boxes.filter((box) => detail || box.w * box.d >= 8).map(({ x, z, w, d }, index) => <rect key={index} x={x - w / 2} y={z - d / 2}
          width={w} height={d} fill={kind === "dock" ? "#c8af92" : undefined} />)}
        {(kind === "spring" || kind === "fountain") && <rect x="-4" y="-4" width="8" height="8" rx="1.5" fill={colors.water} stroke={colors.bank} />}
        {kind === "arena" && <circle r={ARENA_RING_RADIUS} fill="#ecd2bc" stroke="#b99174" />}
        {kind === "camp" && CAMP_LAYOUT.tents.map((tent) => <rect key={tent.x} x={tent.x - CAMP_LAYOUT.tent.width / 2} y={tent.z - CAMP_LAYOUT.tent.depth / 2}
          width={CAMP_LAYOUT.tent.width} height={CAMP_LAYOUT.tent.depth} fill="#d6c2a3" />)}
      </g>)}
      {DECOR.stalls.map(([x, z, yaw]) => <rect key={`${x},${z}`} x="-2.05" y="-1.25" width="4.1" height="2.5"
        transform={`translate(${x} ${z}) rotate(${-yaw * 180 / Math.PI})`} fill="#ceaa93" />)}
      {shops.flatMap(({ id, boxes }) => boxes.filter((box) => box.w > 4).map(({ x, z, w, d }) =>
        <rect key={id} x={x - w / 2} y={z - d / 2} width={w} height={d} fill="#ceaa93" />))}
      {BUILD_PROJECTS.map((project) => {
        const stage = construction?.[project.id] ?? 0;
        const [box] = projectBoxes(project, stage);
        const w = box?.w ?? 8, d = box?.d ?? 7;
        return <rect key={project.id} x={project.x - w / 2} y={project.z - d / 2} width={w} height={d}
          fill={stage > 0 ? colors.roof : colors.plaza} strokeDasharray={stage > 0 ? undefined : "1.8 1.25"} />;
      })}
      {BIOME_SETTLEMENT_HOUSES.map((house) => {
        if (house.kind === "desert_oasis") {
          return <circle key={house.id} cx={house.x} cy={house.z} r={house.w / 2}
            fill="#2dd4bf" stroke={colors.bank} strokeWidth="0.65" />;
        }
        if (house.kind === "hearth_fire") {
          return <circle key={house.id} cx={house.x} cy={house.z} r={Math.max(1.3, house.w / 2)}
            fill="#f97316" stroke="#7c2d12" strokeWidth="0.45" />;
        }
        return <g key={house.id} transform={`translate(${house.x} ${house.z}) rotate(${-house.yaw * 180 / Math.PI})`}>
          <rect x={-house.w / 2} y={-house.d / 2} width={house.w} height={house.d} />
          {detail && <rect x={-house.w / 2} y={-house.d / 2} width={house.w} height={house.d} fill={texture("roof")} stroke="none" />}
        </g>;
      })}
      <circle cx={DECOR.windmill[0]} cy={DECOR.windmill[1]} r="2.3" />
    </g>
    <ellipse cx={DECOR.waterfall[0]} cy={DECOR.waterfall[1]} rx="8" ry="2.4" fill={colors.water} stroke={colors.bank} strokeWidth="0.7" />
    {detail && <circle cx={FARM.well[0]} cy={FARM.well[1]} r="1.25" fill={colors.water} stroke={colors.bank} strokeWidth="0.55" />}
  </g>;
});
