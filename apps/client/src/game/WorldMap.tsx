import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { LocateFixed, MapPin, Minus, Plus, Route, X } from "lucide-react";
import {
  BUILD_PROJECTS, BUILDINGS, DECOR, DISTRICTS, FARM, HUB_HALF, OUTLAW_CROSSING,
  WORLD_HALF, WORLD_SHOPS, districtAt, inOutlawWard, type ConstructionView,
} from "@clash/shared";
import { Modal } from "../components/ui";
import { WorldMapArt, type WorldMapType } from "./world-map-art";
import { mapDistance, type MapPoint as Point, type Waypoint, type WorldRoute } from "./world-route";

type PlayerPosition = Point & { yaw: number };
type Place = Waypoint & { color: string };
type Camera = Point & { span: number };
type Pixel = { x: number; y: number };
type Viewport = { width: number; height: number };
type Gesture = { pointers: Map<number, Pixel>; start: Pixel; dragged: boolean; place?: string };

const worldSpan = WORLD_HALF * 2;
const regionSpan = HUB_HALF * 2 + 46;
const placeSpan = 154;
const minSpan = 64;
const origin = { x: 0, z: 0 };
const blue = "#287cf4";
const castle = BUILDINGS.find((building) => building.id === "castle")!;
const landmarks: Place[] = [
  { id: "village", name: "Greenvalley Village", x: 0, z: 12, color: "#607f58" },
  { id: "castle", name: "Royal Castle", x: castle.x, z: castle.z, color: "#726c89" },
  { id: "altar", name: "Crystal Altar", x: 0, z: -44, color: "#467d89" },
  { id: "village-farm", name: "Village Crop Fields", x: FARM.well[0] - 4.5, z: 19, color: "#8d793d" },
  { id: "windmill", name: "Greenvalley Windmill", x: DECOR.windmill[0], z: DECOR.windmill[1], color: "#89684f" },
  { id: "waterfall", name: "Greenvalley Waterfall", x: DECOR.waterfall[0], z: DECOR.waterfall[1], color: "#397f98" },
  { id: "crossing", name: "Blackglass Crossing", ...OUTLAW_CROSSING, color: "#8f644c" },
];
const places = [
  { name: "Districts", entries: DISTRICTS },
  { name: "Landmarks", entries: landmarks },
  { name: "Shops and stalls", entries: WORLD_SHOPS },
  { name: "Construction sites", entries: BUILD_PROJECTS },
];
const directory = places.flatMap(({ entries }) => [...entries]);
const placeById = new Map(directory.map((place) => [place.id, place]));
const isValley = ({ x, z }: Point) => Math.abs(x) <= HUB_HALF && Math.abs(z) <= HUB_HALF;
const outerPlaces = DISTRICTS.filter((district) => !isValley(district));
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
const midpoint = (a: Pixel, b: Pixel): Pixel => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const gap = (a: Pixel, b: Pixel) => Math.hypot(a.x - b.x, a.y - b.y);
const regionNames = [
  { x: -315, z: -188, name: "Western Woodlands" },
  { x: 285, z: -412, name: "Northern Snowfields" },
  { x: 340, z: 169, name: "Eastern Highlands" },
  { x: -265, z: 426, name: "Southern Dunes" },
];

function unitsPerPixel(span: number, viewport: Viewport) {
  return span / Math.min(viewport.width, viewport.height);
}

function constrain(camera: Camera, viewport: Viewport) {
  const units = unitsPerPixel(camera.span, viewport);
  return {
    span: camera.span,
    x: clamp(camera.x, Math.max(0, WORLD_HALF - viewport.width * units / 2)),
    z: clamp(camera.z, Math.max(0, WORLD_HALF - viewport.height * units / 2)),
  };
}

function PlayerMarker({ player, units }: { player: PlayerPosition; units: number }) {
  return <g transform={`translate(${player.x} ${player.z}) scale(${units})`} pointerEvents="none">
    <circle r="12" fill="#277587" fillOpacity="0.18" />
    <circle r="8" fill="#22677a" stroke="#fff" strokeWidth="1.7" />
    <path d="M0 5 L-3.9 -3 L0 -1.4 L3.9 -3 Z" transform={`rotate(${-player.yaw * 180 / Math.PI})`} fill="#fff" />
  </g>;
}

function WaypointMarker({ point, units }: { point: Point; units: number }) {
  return <g transform={`translate(${point.x} ${point.z}) scale(${units})`} pointerEvents="none">
    <path d="M0 1C-2-3-7-6-7-12a7 7 0 0 1 14 0C7-6 2-3 0 1Z" fill={blue} stroke="#f7fbff" strokeWidth="1.5" />
    <circle cy="-12" r="2.4" fill="#f7fbff" />
  </g>;
}

function routeDistance(player: Point, route: WorldRoute) {
  return route.distance + mapDistance(player, route.points[0]);
}

function RouteLine({ player, route, compact }: { player: Point; route: WorldRoute; compact?: boolean }) {
  if (routeDistance(player, route) <= 3) return null;
  const d = [player, ...route.points].map(({ x, z }, index) => `${index === 0 ? "M" : "L"}${x} ${z}`).join(" ");
  return <g data-map-route="" fill="none" pointerEvents="none" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} stroke="#e9f5ff" strokeWidth={compact ? 5.5 : 8} vectorEffect="non-scaling-stroke" />
    <path d={d} stroke={blue} strokeWidth={compact ? 3.5 : 5} vectorEffect="non-scaling-stroke" />
  </g>;
}

export function WorldMinimap({ player, onOpen, waypoint, route, routePending, onClear }: {
  player: PlayerPosition; onOpen: () => void; waypoint: Waypoint | null; route: WorldRoute | null; routePending: boolean; onClear: () => void;
}) {
  const name = districtAt(player.x, player.z)?.name ??
    (inOutlawWard(player) ? "Blackglass Ward" : Math.hypot(player.x, player.z) < 72 ? "Greenvalley Village" : "Kingdom roads");
  const x = clamp(player.x, WORLD_HALF - 78), z = clamp(player.z, WORLD_HALF - 51);
  const remaining = route ? routeDistance(player, route) : null;
  return <aside className="minimap hud-panel" aria-label="Minimap">
    <button type="button" className="minimap-open" onClick={onOpen} aria-label="Open world map">
      <span className="minimap-caption"><MapPin size={13} aria-hidden="true" /><span>{name}</span><kbd>M</kbd></span>
      <span className="minimap-picture">
        <svg viewBox={`${x - 78} ${z - 51} 156 102`} aria-hidden="true">
          <WorldMapArt detail={false} overview={false} />
          {DISTRICTS.filter((district) => Math.abs(district.x - x) <= 80 && Math.abs(district.z - z) <= 53).map((district) =>
            <circle key={district.id} cx={district.x} cy={district.z} r="2.6" fill={district.color} stroke="#fffdf5" strokeWidth="1" />)}
          {route && <RouteLine player={player} route={route} compact />}
          {waypoint && <WaypointMarker point={route?.points.at(-1) ?? waypoint} units={0.72} />}
          <PlayerMarker player={player} units={0.7} />
        </svg>
        <span className="minimap-compass" aria-hidden="true">N</span>
      </span>
    </button>
    {waypoint && <div className="minimap-route">
      <Route size={15} aria-hidden="true" />
      <div><strong>{waypoint.name}</strong><span>{routePending ? "Planning route…" : remaining === null ? "No walkable route" : remaining <= 3 ? "Arrived" : `${Math.round(remaining)} m remaining`}</span></div>
      <button type="button" onClick={onClear} aria-label="Clear waypoint"><X size={15} /></button>
    </div>}
  </aside>;
}

function placeLabels(candidates: Place[], camera: Camera, viewport: Viewport, scaleWidth: number, focusId?: string) {
  const units = unitsPerPixel(camera.span, viewport);
  const labels: { place: Place; dx: number; dy: number }[] = [];
  const boxes = [
    { x: viewport.width - 47, y: 6, w: 43, h: 49 },
    { x: viewport.width - 60, y: viewport.height - 104, w: 56, h: 100 },
    { x: 6, y: viewport.height - 42, w: scaleWidth + 14, h: 36 },
  ];
  for (const place of candidates) {
    const x = (place.x - camera.x) / units + viewport.width / 2;
    const y = (place.z - camera.z) / units + viewport.height / 2;
    if (x < 0 || x > viewport.width || y < 0 || y > viewport.height) continue;
    const w = place.name.length * (place.id === focusId ? 6.2 : 5.9) + 10, h = 18;
    for (const [dx, dy] of [[0, -12], [0, 22], [w / 2 + 8, 4], [-w / 2 - 8, 4]]) {
      const box = { x: x + dx - w / 2, y: y + dy - 13, w, h };
      if (box.x < 7 || box.y < 6 || box.x + w > viewport.width - 7 || box.y + h > viewport.height - 6 ||
        boxes.some((other) => box.x < other.x + other.w && other.x < box.x + w && box.y < other.y + other.h && other.y < box.y + h)) continue;
      boxes.push(box);
      labels.push({ place, dx, dy });
      break;
    }
  }
  return labels;
}

function fitWaypoint(player: Point, point: Point): Camera {
  return {
    x: (player.x + point.x) / 2,
    z: (player.z + point.z) / 2,
    span: Math.min(worldSpan, Math.max(placeSpan, Math.max(Math.abs(player.x - point.x), Math.abs(player.z - point.z)) * 1.35)),
  };
}

export function WorldMap({ player, construction, onClose, waypoint, route, routePending, onWaypoint }: {
  player: PlayerPosition; construction?: ConstructionView; onClose: () => void;
  waypoint: Waypoint | null; route: WorldRoute | null; routePending: boolean; onWaypoint: (waypoint: Waypoint | null) => void;
}) {
  const [camera, setCamera] = useState<Camera>(() => waypoint ? fitWaypoint(player, waypoint) : { ...origin, span: isValley(player) ? regionSpan : worldSpan });
  const [focused, setFocused] = useState<Place | null>(() => waypoint ? { ...waypoint, color: blue } : null);
  const [mapType, setMapType] = useState<WorldMapType>("street");
  const [query, setQuery] = useState("");
  const [viewport, setViewport] = useState<Viewport>({ width: 600, height: 520 });
  const svgRef = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture>({ pointers: new Map(), start: { x: 0, y: 0 }, dragged: false });
  const filter = query.trim().toLowerCase();
  const units = unitsPerPixel(camera.span, viewport);
  const width = viewport.width * units;
  const height = viewport.height * units;
  const position = constrain(camera, viewport);
  const viewBox = `${position.x - width / 2} ${position.z - height / 2} ${width} ${height}`;
  const overview = camera.span >= 700;
  const detail = camera.span <= 280;
  const selectedWaypoint = focused && focused.id !== "player" ? focused : null;
  const alreadyPinned = selectedWaypoint && waypoint && mapDistance(selectedWaypoint, waypoint) < 0.1;
  const pins = overview ? [landmarks[0], ...outerPlaces] : detail ? directory : [...DISTRICTS, ...landmarks];
  const ordered = focused && focused.id !== "player" ? [focused, ...pins.filter((place) => place.id !== focused.id)] : pins;
  const ruler = [10, 20, 50, 100, 200, 500].reduce((best, length) =>
    Math.abs(length / units - 82) < Math.abs(best / units - 82) ? length : best);
  const labels = placeLabels(ordered, position, viewport, ruler / units, focused?.id);
  const filtered = places.map(({ name, entries }) => ({ name, entries: entries.filter((place) => place.name.toLowerCase().includes(filter)) }));

  const focusPlace = (place: Place) => {
    setFocused(place);
    setCamera({ x: place.x, z: place.z, span: placeSpan });
  };
  const selectPoint = (point: Point) => {
    setFocused({ x: clamp(point.x, WORLD_HALF - 2), z: clamp(point.z, WORLD_HALF - 2), id: "map-point", name: "Dropped pin", color: blue });
  };
  const reset = (span: number) => {
    setFocused(null);
    setCamera({ ...origin, span });
  };
  const zoomAt = useCallback((ratio: number, from?: Pixel, to = from) => {
    const rect = svgRef.current?.getBoundingClientRect();
    setCamera((previous) => {
      const current = constrain(previous, viewport);
      const span = Math.min(worldSpan, Math.max(minSpan, current.span * ratio));
      if (!rect || !from || !to) return constrain({ ...current, span }, viewport);
      const scale = unitsPerPixel(current.span, viewport), nextScale = unitsPerPixel(span, viewport);
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      return constrain({
        x: current.x + (from.x - x) * scale - (to.x - x) * nextScale,
        z: current.z + (from.y - y) * scale - (to.y - y) * nextScale,
        span,
      }, viewport);
    });
  }, [viewport]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setViewport({ width, height });
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1;
      zoomAt(Math.exp(clamp(event.deltaY * step, 150) * 0.003), { x: event.clientX, y: event.clientY });
    };
    svg.addEventListener("wheel", wheel, { passive: false });
    return () => svg.removeEventListener("wheel", wheel);
  }, [zoomAt]);

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || gesture.current.pointers.size >= 2) return;
    const point = { x: event.clientX, y: event.clientY };
    const active = gesture.current;
    if (!active.pointers.size) {
      active.start = point;
      active.dragged = false;
      active.place = (event.target as Element).closest("[data-map-place]")?.getAttribute("data-map-place") ?? undefined;
    } else active.dragged = true;
    active.pointers.set(event.pointerId, point);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    const previous = active.pointers.get(event.pointerId);
    if (!previous) return;
    const point = { x: event.clientX, y: event.clientY };
    active.pointers.set(event.pointerId, point);
    if (!active.dragged && gap(active.start, point) < 5) return;
    active.dragged = true;
    const other = [...active.pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) zoomAt(Math.max(1, gap(previous, other)) / Math.max(1, gap(point, other)), midpoint(previous, other), midpoint(point, other));
    else zoomAt(1, previous, point);
  };
  const onPointerEnd = (event: PointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    if (!active.pointers.delete(event.pointerId)) return;
    if (event.type !== "pointerup" || active.dragged) return;
    const place = active.place && (placeById.get(active.place) ?? (focused?.id === active.place ? focused : undefined));
    if (place) { focusPlace(place); return; }
    const rect = event.currentTarget.getBoundingClientRect();
    const x = position.x + ((event.clientX - rect.left) / rect.width - 0.5) * width;
    const z = position.z + ((event.clientY - rect.top) / rect.height - 0.5) * height;
    if (Math.abs(x) <= WORLD_HALF && Math.abs(z) <= WORLD_HALF) selectPoint({ x, z });
  };
  const onMapKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const directions: Record<string, Pixel> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
    const direction = directions[event.key];
    if (direction) setCamera((previous) => constrain({ ...previous, x: previous.x + direction.x * units * 60, z: previous.z + direction.y * units * 60 }, viewport));
    else if (event.key === "+" || event.key === "=") zoomAt(0.68);
    else if (event.key === "-") zoomAt(1 / 0.68);
    else if (event.key === "Enter") selectPoint(position);
    else return;
    event.preventDefault();
  };

  return <Modal title="Greenvalley World Map" onClose={onClose} className="atlas-dialog street-atlas">
    <div className="atlas-layout">
      <section className="atlas-chart" aria-label="World map" data-map-type={mapType}>
        <div className="atlas-toolbar">
          <button type="button" aria-pressed={camera.span === worldSpan} onClick={() => reset(worldSpan)}>Kingdom</button>
          <button type="button" aria-pressed={camera.span === regionSpan} onClick={() => reset(regionSpan)}>Greenvalley</button>
          <div className="atlas-map-types" role="group" aria-label="Map type">
            <button type="button" aria-pressed={mapType === "street"} onClick={() => setMapType("street")}>Streets</button>
            <button type="button" aria-pressed={mapType === "terrain"} onClick={() => setMapType("terrain")}>Terrain</button>
          </div>
          <button type="button" className="atlas-locate" onClick={() => focusPlace({ ...player, id: "player", name: "Your position", color: "#216d80" })}>
            <LocateFixed size={15} /> Find me
          </button>
        </div>
        <div className="atlas-graphic street-atlas-graphic">
          <svg ref={svgRef} viewBox={viewBox} tabIndex={0} role="img" aria-label={focused ? `Map near ${focused.name}` : "Greenvalley roads and landmarks"}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd} onLostPointerCapture={onPointerEnd} onKeyDown={onMapKeyDown}>
            <WorldMapArt overview={overview} detail={detail} construction={construction} type={mapType} />
            {route && <RouteLine player={player} route={route} />}
            {overview && regionNames.map(({ x, z, name }) => <text key={name} className="atlas-terrain-label" x={x} y={z} textAnchor="middle" fontSize={units * 10}>{name}</text>)}
            {ordered.map((place) => <g key={place.id} data-map-place={place.id} transform={`translate(${place.x} ${place.z}) scale(${units})`}>
              <title>{place.name}</title>
              <circle r="10" fill="transparent" />
              {place.id === focused?.id && <circle r="9" fill="none" stroke="#216d80" strokeWidth="1.6" />}
              <circle r={place.id === focused?.id ? 5 : 4} fill={place.color} stroke="#fffdf7" strokeWidth="1.3" />
            </g>)}
            {labels.map(({ place, dx, dy }) => <text key={place.id} className={`atlas-place-label${place.id === focused?.id ? " selected" : ""}`}
              x={place.x + dx * units} y={place.z + dy * units} textAnchor="middle" fontSize={units * 12} strokeWidth={units * 3}
              data-map-place={place.id}>{place.name}</text>)}
            {waypoint && <WaypointMarker point={route?.points.at(-1) ?? waypoint} units={units} />}
            <PlayerMarker player={player} units={units} />
          </svg>
          <span className="atlas-compass" aria-label="North is up"><i aria-hidden="true" />N</span>
          <div className="atlas-zoom" role="group" aria-label="Zoom controls">
            <button type="button" aria-label="Zoom in" disabled={camera.span === minSpan} onClick={() => zoomAt(0.68)}><Plus size={19} /></button>
            <button type="button" aria-label="Zoom out" disabled={camera.span === worldSpan} onClick={() => zoomAt(1 / 0.68)}><Minus size={19} /></button>
          </div>
          <div className="atlas-scale" style={{ width: ruler / units }} aria-label={`Map scale ${ruler} meters`}>{ruler} m</div>
        </div>
        <div className="atlas-caption">
          <span aria-live="polite"><MapPin size={14} />{focused?.name ?? (overview ? "The kingdom" : "Greenvalley and surroundings")}
            {focused && BUILD_PROJECTS.some((project) => project.id === focused.id) ? ` · ${construction?.[focused.id] ?? 0}/3 built` : ""}</span>
          <span className="atlas-route-actions">
            {selectedWaypoint && !alreadyPinned && <button type="button" className="atlas-pin-button" onClick={() => {
              onWaypoint(selectedWaypoint);
              setCamera(fitWaypoint(player, selectedWaypoint));
            }}><Route size={15} /> Set waypoint</button>}
            {waypoint && <button type="button" className="atlas-clear-button" onClick={() => onWaypoint(null)} aria-label="Clear waypoint"><X size={15} /> Clear</button>}
            {!selectedWaypoint && !waypoint && <span>Select a place or click the map to set a waypoint</span>}
            {waypoint && !route && <span role="status">{routePending ? "Planning route…" : "No walkable route"}</span>}
          </span>
          <span className="atlas-legend"><i className="atlas-key-road" />Road <i className="atlas-key-water" />Water <i className="atlas-key-building" />Building <i className="atlas-key-fields" />Fields</span>
        </div>
      </section>
      <section className="atlas-directory" aria-label="Location directory">
        <label htmlFor="map-search">Locations</label>
        <input id="map-search" type="search" placeholder="Search places" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="atlas-directory-list">
          {filtered.map(({ name, entries }) => entries.length > 0 && <section key={name}><h3>{name}</h3>
            {entries.map((place) => <button key={place.id} type="button" aria-pressed={focused?.id === place.id}
              onClick={() => focusPlace(place)}><i style={{ background: place.color }} />{place.name}</button>)}
          </section>)}
          {filtered.every(({ entries }) => !entries.length) && <p>No matching locations.</p>}
        </div>
      </section>
    </div>
  </Modal>;
}
