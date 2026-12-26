import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useState, useRef, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { DodecahedronGeometry, MeshStandardMaterial, OctahedronGeometry } from "three";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Backpack,
  Clapperboard,
  Compass,
  DoorOpen,
  Footprints,
  Heart,
  Maximize,
  Pause,
  Settings,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  Wind,
  X,
} from "lucide-react";
import {
  CHALLENGE_RANGE,
  cropInteraction, nearbyCrop,
  districtAt,
  DUNGEON_GATE_MONSTER_VALLEY,
  DUNGEON_GATE_VILLAGE,
  ARENA_KNOCKDOWN_HP, ARENA_STEWARD_ID, CHAMPIONS_ARENA, nearArenaSteward,
  CONTENT_VERSION,
  ITEM_DEFINITIONS,
  LEGENDARY_CHESTS, LEGENDARY_LOOT,
  JAIL_BEDS,
  JAIL_BOXES,
  civicLineOfSight,
  JAIL_CHESTS,
  JAIL_DOORS,
  MANIFEST,
  weekdayTime,
  effectiveItemStats,
  isMonsterNpc,
  monsterRegionAt,
  nearestResourceNode,
} from "@clash/shared";
import { useSession } from "../session";
import { api, errorMessage } from "../api";
import { Modal, Notice, Spinner } from "../components/ui";
import { SettingsForm } from "../App";
import { WORLD_DT } from "@clash/shared/motion";
import { useRealm } from "../network/use-realm";
import type { ConnectionView, RealmConnection } from "../network/connection";
import RemotePlayers from "./RemotePlayers";
import World from "./World";
import Player, { type PlayerState } from "./Player";
import { NpcUnitFrame, resolveNpcFrameTone } from "./NpcUnitFrame";
import ResourceNodes from "./ResourceNodes";
import InventoryPanel from "./InventoryPanel";
import ArenaView from "./ArenaView";
import Residents from "./Residents";
import CivicEffects from "./CivicEffects";
import Vfx from "./Vfx";
import Jail from "./Jail";
import MonsterValley from "./MonsterValley";
import MonsterValleyMap from "./MonsterValleyMap";
import PrisonMap from "./PrisonMap";
import { WorldMap, WorldMinimap } from "./WorldMap";
import { routeConstructionKey, routeGridPosition, type RouteRequest, type RouteResponse, type Waypoint } from "./world-route";
import CivicHud from "./CivicHud";
import { cinematicFor } from "./cinematic";
import { useAmbience } from "./audio";
import { playSfx } from "./sfx";
import { bindPauseMenu, focusGameCanvas, requestGamePointer } from "./controls";
import { combat, isDoorOpen, nearestDoor } from "./doors";
import { findSeat } from "./seats";
function SceneReady({ quality, onReady }: { quality: SceneQuality; onReady: () => void }) {
  const { gl, scene, camera } = useThree();
  // Compile every material already in the world behind the loading screen: a shader compiled the
  // first time something comes into view freezes the game mid-stride.
  useEffect(() => {
    let live = true;
    const ready = () => { if (live) onReady(); };
    // materials are drawn into the cinematic target, which needs its own shader variants
    gl.setRenderTarget(cinematicFor(gl, quality).scene);
    gl.compileAsync(scene, camera).then(ready, ready);
    gl.setRenderTarget(null);
    return () => { live = false; };
    // only the first quality is warmed up, so `quality` is left out on purpose
  }, [gl, scene, camera, onReady]);
  return null;
}
type SceneQuality = "low" | "medium" | "high";
const sceneQualities = ["low", "medium", "high"] as const;
function SceneFrameBudget({ quality, onSlow }: { quality: SceneQuality; onSlow: () => void }) {
  const state = useRef({ warmup: 5, seconds: 0, frames: 0, strikes: 0 });
  useEffect(() => { state.current = { warmup: 4, seconds: 0, frames: 0, strikes: 0 }; }, [quality]);
  useFrame((_, delta) => {
    if (quality === "low" || document.hidden || delta > 2) return;
    const sample = state.current;
    // Wait out initial shader/texture warm-up so startup never triggers a false downgrade to low graphics.
    if (sample.warmup > 0) { sample.warmup -= delta; return; }
    sample.seconds += delta;
    sample.frames++;
    if (sample.seconds < 4 || sample.frames < 10) return;
    if (sample.seconds / sample.frames > 1 / 18) {
      sample.strikes++;
      if (sample.strikes >= 2) { sample.strikes = 0; onSlow(); }
    } else {
      sample.strikes = 0;
    }
    sample.seconds = sample.frames = 0;
  });
  return null;
}
const EMPTY_NPCS: NonNullable<ConnectionView["civic"]>["npcs"] = [];

// Shared ground drop geometries and materials (zero GPU allocations per drop)
const DROP_BODY_GEO = new DodecahedronGeometry(0.24, 0);
const DROP_GEM_GEO = new OctahedronGeometry(0.1, 0);
const DROP_MAT_EXPIRING = new MeshStandardMaterial({ color: "#ff8c42", emissive: "#d95d16", emissiveIntensity: 1.4 });
const DROP_MAT_LOOT = new MeshStandardMaterial({ color: "#5eead4", emissive: "#14b8a6", emissiveIntensity: 1.4 });
const DROP_MAT_GEM = new MeshStandardMaterial({ color: "#fde68a", emissive: "#f59e0b", emissiveIntensity: 1.8 });

// Memoized 3D Canvas subtree so frequent HUD updates (player position, stamina, pending inputs) never reconcile 3D components.
const WorldCanvas = memo(function WorldCanvas({
  quality,
  prefs,
  reduceSceneQuality,
  civic,
  connection,
  worldClockStage,
  labels,
  zoneNodes,
  activeNodeId,
  groundDrops,
  players,
  appearance,
  equipment,
  paused,
  blocked,
  onState,
  onCapture,
  onReady,
  onContextLost,
}: {
  quality: SceneQuality;
  prefs: NonNullable<ReturnType<typeof useSession>["profile"]>["preferences"];
  reduceSceneQuality: () => void;
  civic: ConnectionView["civic"];
  connection: RealmConnection;
  worldClockStage?: number;
  labels: RefObject<Map<string, HTMLDivElement>>;
  zoneNodes: readonly import("@clash/shared").WorldNodeState[];
  activeNodeId: string | null;
  groundDrops: ConnectionView["groundDrops"];
  players: ConnectionView["players"];
  appearance: NonNullable<ReturnType<typeof useSession>["profile"]>["appearance"];
  equipment: ConnectionView["inventory"]["publicEquipment"];
  paused: boolean;
  blocked: boolean;
  onState: (state: PlayerState) => void;
  onCapture: (locked: boolean) => void;
  onReady: () => void;
  onContextLost: () => void;
}) {
  const reducedMotion = prefs.reducedMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <Canvas
      shadows
      dpr={
        quality === "low"
          ? 0.85
          : [1, quality === "high" ? 1.25 : 1]
      }
      camera={{ position: [0, 4, 19], fov: 52, near: 0.1, far: 540 }}
      gl={{
        antialias: false, // the cinematic target is multisampled instead
        powerPreference: "high-performance",
      }}
      onCreated={({ gl }) => {
        gl.debug.checkShaderErrors = import.meta.env.DEV; // reading the logs stalls the GPU
        gl.domElement.addEventListener("webglcontextlost", (event) => {
          event.preventDefault();
          onContextLost();
        });
      }}
      aria-label="Playable 3D fantasy village"
    >
      <Suspense fallback={null}>
        <SceneFrameBudget quality={quality} onSlow={reduceSceneQuality} />
        <Physics key={civic?.zone ?? "village"} paused={paused} timeStep={WORLD_DT} updatePriority={-100} gravity={[0, -20, 0]}>
          {civic?.zone === "jail" ? (
            <Jail
              unlockedDoors={civic.unlockedJailDoors}
              lootedChests={civic.lootedJailChests}
            />
          ) : civic?.zone === "monster_valley" ? (
            <MonsterValley quality={quality} reducedMotion={prefs.reducedMotion} />
          ) : (
            <World
              quality={quality}
              reducedMotion={prefs.reducedMotion}
              connection={connection}
              settlementStage={worldClockStage}
              crops={civic?.crops}
              construction={civic?.construction}
            />
          )}
          <Residents connection={connection} npcs={civic?.npcs ?? EMPTY_NPCS} labels={labels.current} quality={quality} reduced={reducedMotion} />
          <CivicEffects connection={connection} civic={civic} />
          <Vfx connection={connection} reduced={reducedMotion} />
          <ResourceNodes
            nodes={zoneNodes}
            activeNodeId={activeNodeId}
            reducedMotion={prefs.reducedMotion}
          />
          {groundDrops.map((drop) => (
            <group key={drop.id} position={[drop.x, Math.max(0.25, drop.y - 0.8), drop.z]}>
              <mesh
                geometry={DROP_BODY_GEO}
                material={drop.expiresAt ? DROP_MAT_EXPIRING : DROP_MAT_LOOT}
                castShadow
              />
              <mesh position={[0, 0.55, 0]} geometry={DROP_GEM_GEO} material={DROP_MAT_GEM} />
            </group>
          ))}
          <SceneReady quality={quality} onReady={onReady} />
          <RemotePlayers
            players={players}
            connection={connection}
            labels={labels.current}
          />
          <Player
            connection={connection}
            appearance={appearance}
            equipment={equipment}
            preferences={prefs}
            quality={quality}
            blocked={blocked}
            onState={onState}
            onCapture={onCapture}
          />
        </Physics>
      </Suspense>
    </Canvas>
  );
});

const Intro = lazy(() => import("./intro/Intro"));
export default function Game() {
  // the opening story plays before the world connects, once per account on this browser
  const { profile } = useSession(), seen = `clash-story-seen:${profile!.id}`, prefs = profile!.preferences;
  const [story, setStory] = useState(() => { try { return !localStorage.getItem(seen); } catch { return false; } });
  const endStory = useCallback(() => { try { localStorage.setItem(seen, "1"); } catch { /* storage blocked: the story stays available from the pause menu */ } setStory(false); }, [seen]);
  if (window.matchMedia("(pointer: coarse) and (max-width: 767px)").matches)
    return (
      <main className="center-page">
        <h1>Adventure on a bigger screen.</h1>
        <p>Greenvalley needs a keyboard and mouse.</p>
        <Link to="/dashboard" className="button button-primary">
          Back to dashboard
        </Link>
      </main>
    );
  if (story)
    return (
      <Suspense fallback={<Spinner label="Once, in Lahore…" />}>
        <Intro appearance={profile!.appearance} quality={prefs.quality} volume={prefs.volume} reducedMotion={prefs.reducedMotion} onDone={endStory} />
      </Suspense>
    );
  return <PublicConnectedGame onStory={() => setStory(true)} />;
}
function PublicConnectedGame({ onStory }: { onStory: () => void }) {
  const { profile } = useSession();
  const realm = useRealm(profile!.id, "public");
  return <ConnectedGame realm={realm} onStory={onStory} />;
}
export function ConnectedGame({
  realm,
  isOwner = false,
  onStory,
}: {
  realm: { connection: RealmConnection; view: ConnectionView };
  isOwner?: boolean;
  onStory?: () => void;
}) {
  const { profile } = useSession();
  const navigate = useNavigate();
  const { connection, view } = realm;
  const labels = useRef(new Map<string, HTMLDivElement>());
  const leave = async () => {
    try {
      await connection.leave();
      navigate("/dashboard");
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const [ready, setReady] = useState(false),
    [sceneReady, setSceneReady] = useState(false),
    [error, setError] = useState(""),
    [settings, setSettings] = useState(false),
    [inventoryOpen, setInventoryOpen] = useState(false),
    [locked, setLocked] = useState(false),
    [sound, setSound] = useState(true),
    [focusLost, setFocusLost] = useState(false),
    [mapOpen, setMapOpen] = useState(false),
    [paused, setPaused] = useState(false),
    [contextLost, setContextLost] = useState(false),
    [gatePrompt, setGatePrompt] = useState<null | "monster_valley" | "village">(null);
  const gateDismissedRef = useRef(false);
  const prevZoneRef = useRef(view.civic?.zone ?? "village");
  const [waypoint, setWaypoint] = useState<Waypoint | null>(null);
  const [routeResult, setRouteResult] = useState<RouteResponse | null>(null);
  const routeWorker = useRef<Worker | null>(null);
  const [player, setPlayer] = useState<PlayerState>({
    y: 1.1,
    x: 0,
    z: 12,
    yaw: Math.PI,
    stamina: 100,
    grounded: true,
  });
  const onState = useCallback((next: PlayerState) => setPlayer((previous) =>
    previous.x === next.x && previous.y === next.y && previous.z === next.z &&
    previous.yaw === next.yaw && previous.seated === next.seated && previous.grounded === next.grounded &&
    Math.round(previous.stamina) === Math.round(next.stamina) &&
    previous.serverX === next.serverX && previous.serverZ === next.serverZ &&
    previous.pendingInputs === next.pendingInputs ? previous : next), []);
  const onCapture = useCallback((next: boolean) => {
    setLocked(next);
    if (next) setFocusLost(false);
  }, []);
  const onReady = useCallback(() => setSceneReady(true), []);
  const onContextLost = useCallback(() => {
    setSettings(false);
    setInventoryOpen(false);
    setContextLost(true);
  }, []);
  const load = useCallback(() => {
    setError("");
    void api<typeof MANIFEST>("/content/manifest")
      .then((manifest) => {
        if (manifest.version !== CONTENT_VERSION)
          throw new Error("Content mismatch");
        setReady(true);
      })
      .catch((e) =>
        setError(
          e instanceof Error && e.message === "Content mismatch"
            ? "A new world version is available. Reload to continue."
            : errorMessage(e),
        ),
      );
  }, []);
  useEffect(load, [load]);
  const inArena = (view.locationState === "ARENA" && !!view.arena) ||
    (view.spectatorProjection?.mode === "arena" && !!view.spectatorProjection.arenaState);
  useEffect(() => {
    if (inArena) setPaused(false);
  }, [inArena]);
  // Always the latest state for the handlers below, which stay bound for the whole session.
  const escapeState = useRef({ paused, mapOpen, inventoryOpen, settings, gateOpen: false, away: false });
  useLayoutEffect(() => {
    escapeState.current = { paused, mapOpen, inventoryOpen, settings, gateOpen: gatePrompt !== null, away: inArena || contextLost };
  });
  const resume = useCallback(() => {
    setPaused(false);
    const canvas = document.querySelector<HTMLCanvasElement>(".game-canvas canvas");
    if (canvas) void requestGamePointer(canvas);
  }, []);
  useEffect(() => bindPauseMenu({
    keyboard: window,
    pointer: document,
    paused: () => escapeState.current.paused,
    // Dialogs, Dungeon Gate modal, and backpack handle their own close; the arena has its own controls.
    blocked: () =>
      escapeState.current.away ||
      escapeState.current.inventoryOpen ||
      escapeState.current.settings ||
      escapeState.current.gateOpen ||
      !!document.querySelector("dialog[open]"),
    panelOpen: () => escapeState.current.mapOpen,
    closePanel: () => setMapOpen(false),
    onPause: () => setPaused(true),
    onResume: resume,
  }), [resume]);
  // I: open / close the 24-slot backpack and equipment loadout modal
  useEffect(() => {
    const toggleInventory = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyI" ||
        event.repeat ||
        paused ||
        mapOpen ||
        settings ||
        contextLost ||
        gatePrompt !== null ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
        return;
      event.preventDefault();
      escapeState.current.inventoryOpen = !escapeState.current.inventoryOpen;
      if (document.pointerLockElement) document.exitPointerLock();
      connection.clearInventoryNotice();
      setInventoryOpen((open) => !open);
    };
    window.addEventListener("keydown", toggleInventory);
    return () => window.removeEventListener("keydown", toggleInventory);
  }, [paused, settings, contextLost, gatePrompt, connection, mapOpen]);
  const toggleMap = useCallback(() => {
    if (document.pointerLockElement) document.exitPointerLock();
    setMapOpen((open) => !open);
  }, []);
  // M: open / close the full world map
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyM" ||
        event.repeat ||
        paused ||
        settings ||
        inventoryOpen ||
        contextLost ||
        gatePrompt !== null ||
        view.tradeTarget ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
        return;
      event.preventDefault();
      toggleMap();
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [paused, settings, inventoryOpen, contextLost, gatePrompt, view.tradeTarget, toggleMap]);
  // F: challenge nearest nearby player to a 1v1 duel; Y/N: respond to incoming challenge
  useEffect(() => {
    const onDuelHotkey = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        paused ||
        settings ||
        inventoryOpen ||
        contextLost ||
        view.locationState !== "WORLD" ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
        return;
      if (
        view.activeChallenge &&
        view.activeChallenge.targetUserId === profile!.id
      ) {
        if (event.code === "KeyY") {
          event.preventDefault();
          connection.respondChallenge(view.activeChallenge.challengeId, true);
          return;
        }
        if (event.code === "KeyN") {
          event.preventDefault();
          connection.respondChallenge(view.activeChallenge.challengeId, false);
          return;
        }
      }

    };
    window.addEventListener("keydown", onDuelHotkey);
    return () => window.removeEventListener("keydown", onDuelHotkey);
  }, [
    settings,
    inventoryOpen,
    contextLost,
    view.locationState,
    view.activeChallenge,
    view.players,
    player.x,
    player.z,
    profile,
    connection,
  ]);
  useEffect(() => {
    const blur = () => setFocusLost(true);
    const focus = () => setFocusLost(false);
    window.addEventListener("blur", blur);
    window.addEventListener("focus", focus);
    return () => {
      window.removeEventListener("blur", blur);
      window.removeEventListener("focus", focus);
      if (document.pointerLockElement) document.exitPointerLock();
    };
  }, []);
  const prefs = profile!.preferences;
  const [qualityLimit, setQualityLimit] = useState(2);
  useEffect(() => setQualityLimit(2), [prefs.quality]);
  const quality = sceneQualities[Math.min(sceneQualities.indexOf(prefs.quality), qualityLimit)]!;
  const reduceSceneQuality = useCallback(() => setQualityLimit(Math.max(0, sceneQualities.indexOf(quality) - 1)), [quality]);
  const legendaryChests = view.civic?.legendaryChests;
  const currentZone = view.civic?.zone ?? "village";
  const inJailZone = currentZone === "jail";
  const inMonsterValley = currentZone === "monster_valley";
  const activeGate = currentZone === "village"
    ? DUNGEON_GATE_VILLAGE
    : currentZone === "monster_valley"
      ? DUNGEON_GATE_MONSTER_VALLEY
      : null;
  const gateDistance = activeGate
    ? Math.hypot(player.x - activeGate.x, player.z - activeGate.z)
    : Infinity;
  const inGateRange = activeGate !== null && gateDistance <= activeGate.radius;
  const closeGatePrompt = useCallback(() => {
    gateDismissedRef.current = true;
    setGatePrompt(null);
  }, []);
  const confirmGateTeleport = useCallback(() => {
    if (!gatePrompt) return;
    gateDismissedRef.current = true;
    const destination = gatePrompt;
    setGatePrompt(null);
    connection.civicCommand("dungeon_gate", destination);
    playSfx("dungeon_gate");
    if (destination === "monster_valley") {
      window.setTimeout(() => playSfx("monster_valley_horn"), 350);
    }
  }, [connection, gatePrompt]);
  const lastNoticeAt = useRef(0);
  useEffect(() => {
    const notice = view.inventoryNotice;
    if (!notice || notice.at === lastNoticeAt.current) return;
    lastNoticeAt.current = notice.at;
    if (notice.kind === "error") playSfx("ui_error");
    else if (/legendary/i.test(notice.text)) playSfx("legendary_drop");
    else if (/bought|sold|trade/i.test(notice.text)) playSfx("shop_buy");
  }, [view.inventoryNotice]);
  const lastArenaOutcome = useRef("");
  useEffect(() => {
    const result = view.arenaResult;
    if (!result || result.outcomeId === lastArenaOutcome.current) return;
    lastArenaOutcome.current = result.outcomeId;
    if (result.winnerId === profile?.id) playSfx("victory");
    else playSfx("ko_defeat");
  }, [view.arenaResult, profile?.id]);
  useEffect(() => {
    if (prevZoneRef.current !== currentZone) {
      prevZoneRef.current = currentZone;
      gateDismissedRef.current = true;
      setGatePrompt(null);
      return;
    }
    if (activeGate === null) return;
    if (gateDistance > 6.5) {
      gateDismissedRef.current = false;
      return;
    }
    if (
      gateDistance <= activeGate.triggerRadius &&
      !gateDismissedRef.current &&
      gatePrompt === null &&
      !paused &&
      !settings &&
      !inventoryOpen &&
      !mapOpen &&
      !contextLost &&
      !view.tradeTarget
    ) {
      if (document.pointerLockElement) document.exitPointerLock();
      setGatePrompt(currentZone === "village" ? "monster_valley" : "village");
    }
  }, [
    activeGate,
    gateDistance,
    currentZone,
    gatePrompt,
    paused,
    settings,
    inventoryOpen,
    mapOpen,
    contextLost,
    view.tradeTarget,
  ]);
  useEffect(() => {
    const onOpenGate = () => {
      if (currentZone !== "village" && currentZone !== "monster_valley") return;
      if (paused || settings || inventoryOpen || mapOpen || contextLost || view.tradeTarget) return;
      if (document.pointerLockElement) document.exitPointerLock();
      setGatePrompt(currentZone === "village" ? "monster_valley" : "village");
    };
    window.addEventListener("clash:open-dungeon-gate", onOpenGate);
    return () => window.removeEventListener("clash:open-dungeon-gate", onOpenGate);
  }, [currentZone, paused, settings, inventoryOpen, mapOpen, contextLost, view.tradeTarget]);
  useEffect(() => {
    if (gatePrompt === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.code === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeGatePrompt();
      } else if (event.code === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        confirmGateTeleport();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [gatePrompt, closeGatePrompt, confirmGateTeleport]);
  const routeX = routeGridPosition(player.x), routeZ = routeGridPosition(player.z);
  const constructionKey = routeConstructionKey(view.civic?.construction);
  const routing = waypoint !== null && !inJailZone && !inMonsterValley;
  const routeKey = routing ? `${waypoint.x},${waypoint.z}:${constructionKey}` : "";
  const route = routeResult?.key === routeKey ? routeResult.route : null;
  const routePending = routing && routeResult?.key !== routeKey;
  useEffect(() => {
    if (!routing) return;
    const worker = new Worker(new URL("./world-route.worker.ts", import.meta.url), { type: "module" });
    routeWorker.current = worker;
    worker.onmessage = ({ data }: MessageEvent<RouteResponse>) => setRouteResult(data);
    return () => { worker.terminate(); routeWorker.current = null; };
  }, [routing]);
  useEffect(() => {
    const worker = routeWorker.current;
    if (!worker || !waypoint || !routeKey) return;
    const request: RouteRequest = { key: routeKey, from: { x: routeX, z: routeZ }, destination: waypoint, constructionKey };
    worker.onerror = () => setRouteResult({ key: routeKey, route: null });
    worker.postMessage(request);
  }, [waypoint, routeKey, routeX, routeZ, constructionKey]);
  const zoneNodes = useMemo(() => {
    if (inMonsterValley) return [];
    return [
      ...LEGENDARY_CHESTS.filter((c) => c.zone === (inJailZone ? "jail" : "village")).map((c) => {
        const opened = legendaryChests?.find((state) => state.id === c.id)?.opened !== false;
        return { ...c, definitionId: "fire_stone" as const, quantity: 6, kind: "chest" as const, legendary: true, loot: LEGENDARY_LOOT, available: !opened, opened, respawnAt: null };
      }),
      ...view.nodes.filter((n) => inJailZone ? n.id.startsWith("jail-node-") : !n.id.startsWith("jail-node-")),
    ];
  }, [inJailZone, inMonsterValley, view.nodes, legendaryChests]);
  const championsArena = view.civic?.arena;
  const worldClock = view.civic?.settlement;
  const arenaDistance = connection.latest ? Math.hypot(connection.latest.self.x - CHAMPIONS_ARENA.x, connection.latest.self.z - CHAMPIONS_ARENA.z) : Infinity;
  useAmbience(prefs.volume, sound && !focusLost, championsArena?.cheerAt, Math.min(1, Math.max(0, (45 - arenaDistance) / 25)),
    view.civic?.performances, connection.latest?.self, connection.latest?.serverTime);
  if (error)
    return (
      <main className="center-page">
        <Notice>{error}</Notice>
        <button className="button button-primary" onClick={load}>
          Retry
        </button>
        <Link className="text-link" to="/dashboard">
          Back to dashboard
        </Link>
      </main>
    );
  if (view.status === "error" || view.status === "left")
    return (
      <main className="center-page">
        <h1>Realm connection</h1>
        <Notice>{view.message}</Notice>
        <button
          className="button button-primary"
          onClick={() => window.location.reload()}
        >
          Reconnect
        </button>
        <button
          className="button button-quiet"
          onClick={() => {
            void leave();
          }}
        >
          Leave session
        </button>
      </main>
    );
  if (!ready || !connection.latest)
    return <Spinner label="Opening Greenvalley…" />;
  if (window.matchMedia("(pointer: coarse) and (max-width: 767px)").matches)
    return (
      <main className="center-page">
        <Compass size={36} />
        <h1>Adventure on a bigger screen.</h1>
        <p>
          Greenvalley currently needs a desktop with a keyboard and mouse.
          <br />
          Your character and settings are ready when you are.
        </p>
        <Link className="button button-primary" to="/dashboard">
          Back to your dashboard
        </Link>
      </main>
    );
  const key = (action: keyof typeof prefs.bindings) =>
    prefs.bindings[action].replace("Key", "").replace("Left", "");
  const activeNode = inMonsterValley
    ? null
    : nearestResourceNode(
        zoneNodes,
        player.x,
        player.y,
        player.z,
        undefined,
        !inJailZone,
      );
  const nearestPeer = (connection.latest?.players ?? view.players)
    .filter((p) => p.id !== profile!.id && p.connected && !p.inDuel)
    .map((p) => ({
      peer: p,
      distance: Math.hypot(p.x - player.x, p.z - player.z),
    }))
    .filter((entry) => entry.distance <= CHALLENGE_RANGE)
    .sort((a, b) => a.distance - b.distance)[0]?.peer ?? null;
  const vitals = view.vitals;
  const inventory = view.inventory;
  const progression = view.progression;
  const survival = view.survival;
  const isSpectator = !!survival && survival.role !== "ALIVE";
  if (view.locationState === "ARENA" && view.arena) {
    return (
      <ArenaView
        arena={view.arena}
        connection={connection}
        userId={profile!.id}
        preferences={prefs}
      />
    );
  }
  if (
    isSpectator &&
    view.spectatorProjection?.mode === "arena" &&
    view.spectatorProjection.arenaState
  ) {
    return (
      <div style={{ position: "relative" }}>
        <ArenaView
          arena={{
            kind: "arena",
            protocolVersion: 2,
            roomId: connection.room?.roomId ?? "spectator",
            duelId: view.spectatorProjection.arenaState.duelId,
            serverTick: view.spectatorProjection.arenaState.frame,
            serverTime: Date.now(),
            locationRevision: connection.latest?.locationRevision ?? "",
            userId: profile!.id,
            state: view.spectatorProjection.arenaState,
          }}
          connection={connection}
          userId={profile!.id}
          preferences={prefs}
        />
        <div
          role="status"
          className="hud-panel"
          style={{
            position: "absolute",
            top: 86,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "8px 18px",
            zIndex: 50,
            border: "1px solid rgba(255,183,3,0.75)",
          }}
        >
          SPECTATING ARENA ({Math.round(survival.spectatorDelayMs / 1000)}S
          DELAY) · FOLLOWING{" "}
          <strong>
            {view.spectatorProjection.targetUsername ?? "CONTESTANT"}
          </strong>
        </div>
      </div>
    );
  }
  return (
    <main
      className="game-shell"
      aria-label="Greenvalley exploration"
      data-render-quality={quality}
      data-player-x={player.x}
      data-player-y={player.y}
      data-player-z={player.z}
      data-grounded={player.grounded}
      data-server-x={player.serverX}
      data-server-z={player.serverZ}
      data-pending-inputs={player.pendingInputs}
      data-network={view.status}
      data-location-state={view.locationState}
      data-hp={vitals.hp}
      data-xp={progression.xp}
      data-level={progression.level}
      data-inventory-revision={inventory.revision}
      data-inventory-count={inventory.items.length}
      data-active-node={activeNode?.id ?? ""}
      data-nearest-peer={nearestPeer?.id ?? ""}
    >
      <h1 className="sr-only">Explore Greenvalley</h1>
      <div
        className="game-canvas"
        onClick={(event) => {
          if (!settings && !inventoryOpen && !contextLost && !mapOpen && !gatePrompt) {
            setSound(true);
            setFocusLost(false);
            const canvas = event.currentTarget.querySelector("canvas");
            if (canvas) {
              if (document.pointerLockElement !== canvas)
                void requestGamePointer(canvas).then((requested) => { if (!requested) setLocked(false); });
              else focusGameCanvas(canvas);
            }
          }
        }}
      >
        <WorldCanvas
          quality={quality}
          prefs={prefs}
          reduceSceneQuality={reduceSceneQuality}
          civic={view.civic}
          connection={connection}
          worldClockStage={worldClock?.stage}
          labels={labels}
          zoneNodes={zoneNodes}
          activeNodeId={activeNode?.id ?? null}
          groundDrops={view.groundDrops}
          players={view.players}
          appearance={profile!.appearance}
          equipment={inventory.publicEquipment}
          paused={paused}
          blocked={paused || settings || inventoryOpen || contextLost || isSpectator || !!view.tradeTarget || mapOpen || !!gatePrompt}
          onState={onState}
          onCapture={onCapture}
          onReady={onReady}
          onContextLost={onContextLost}
        />
      </div>
      <CivicHud connection={connection} view={view} reducedMotion={prefs.reducedMotion} blocked={paused || settings || inventoryOpen || contextLost || isSpectator || mapOpen || !!gatePrompt} />
      <div className="player-labels" aria-label="Village residents">
        {(view.civic?.npcs ?? [])
          .filter((npc) => {
            if (npc.health <= 0) return false;
            const inFight = view.civic?.attackTargets.includes(npc.id);
            const dist = Math.hypot(npc.x - player.x, npc.z - player.z);
            const isBossMonster = npc.race === "deo" || npc.race === "dragon";
            const isSpeaking = Boolean(npc.saying && !isMonsterNpc(npc));
            const maxDist = isBossMonster ? 28 : inFight ? 24 : isMonsterNpc(npc) ? 14 : isSpeaking ? 15 : 6;
            return dist <= maxDist;
          })
          .map((npc) => {
            const inFight = Boolean(view.civic?.attackTargets.includes(npc.id));
            const isFightingNow = Boolean(
              npc.fightingPlayer ||
              npc.activity === "Fighting back" ||
              npc.attack ||
              npc.arenaActivity === "fighting" ||
              inFight,
            );
            const hasWantedStars =
              (view.civic?.stars ?? 0) > 0 &&
              (view.civic?.concealedUntil ?? 0) <= Date.now();
            const tone = resolveNpcFrameTone(npc, { isFightingNow, hasWantedStars });
            return (
              <NpcUnitFrame
                key={npc.id}
                npc={npc}
                tone={tone}
                inFight={inFight}
                isFightingNow={isFightingNow}
                ref={(node) => {
                  if (node) labels.current.set(npc.id, node);
                  else labels.current.delete(npc.id);
                }}
              />
            );
          })}
      </div>
      <div className="player-labels" aria-label="Nearby players">
        {view.players
          .filter((p) => {
            if (p.id === profile!.id) return false;
            const inFight = view.civic?.attackTargets.includes(p.id);
            const isWanted = (p.wantedStars ?? 0) >= 2;
            const dist = Math.hypot(p.x - player.x, p.z - player.z);
            return dist <= (inFight || isWanted ? 24 : 6);
          })
          .map((p) => {
            const inFight = view.civic?.attackTargets.includes(p.id);
            const isWanted = (p.wantedStars ?? 0) >= 2;
            return (
              <div
                className="player-nameplate"
                key={p.id}
                style={{ borderColor: "rgba(76, 217, 100, 0.6)" }}
                ref={(node) => {
                  if (node) labels.current.set(p.id, node);
                  else labels.current.delete(p.id);
                }}
              >
                {isWanted && (
                  <span
                    title="Wanted — Free combat (no F needed)"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      marginRight: 4,
                      color: "#ff3b30",
                    }}
                  >
                    <Skull size={15} color="#ff3b30" />
                  </span>
                )}
                {inFight && !isWanted && (
                  <span
                    title="In fighting mode"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      marginRight: 4,
                      color: "#ff3b30",
                    }}
                  >
                    <Swords size={14} color="#ff3b30" />
                  </span>
                )}
                <strong style={{ color: "#4cd964" }}>{p.username}</strong>
                {!!p.wantedStars && (
                  <span className="wanted-nameplate">
                    {" "}
                    {"\u2605".repeat(p.wantedStars)}
                  </span>
                )}
                {view.civic?.friends.includes(p.id) && (
                  <small> Friend · protected</small>
                )}
                <progress
                  max={p.maxHp}
                  value={p.hp}
                  aria-label={`${p.username} health`}
                />
                {!p.connected && " · reconnecting"}
              </div>
            );
          })}
      </div>
      {view.status === "reconnecting" && (
        <div className="network-banner" role="status">
          {view.message}
        </div>
      )}
      {!sceneReady && <Spinner label="Raising the village and lighting the lanterns…" />}
      <div className="game-profile hud-panel">
        <div className="hud-crest-wrap">
          <div className="hud-portrait">
            <Shield size={24} />
          </div>
          <span className="hud-level-gem" title={`Level ${progression.level}`}>
            <span>{progression.level}</span>
          </span>
        </div>
        <div className="hud-bars-col">
          <div className="hud-name-row">
            <strong>{profile!.username}</strong>
            {inventory.shadow !== undefined && <span className="world-wallet" aria-label="Shadow wallet">{inventory.shadow} Shadow</span>}
          </div>
          <span className="hud-class">
            {(() => {
              const weaponId = inventory.publicEquipment.weapon;
              const weaponStack = inventory.equipment.weapon
                ? inventory.items.find((i) => i.id === inventory.equipment.weapon)
                : null;
              const weaponBonus = weaponId
                ? effectiveItemStats(
                    ITEM_DEFINITIONS[weaponId],
                    weaponStack?.upgradeLevel ?? 1,
                  ).attack
                : 0;
              const dmgText =
                weaponBonus > 0
                  ? `DMG 10 + ${weaponBonus} (${inventory.stats.attack})`
                  : `DMG ${inventory.stats.attack}`;
              return (
                <>
                  {progression.xp} XP, {dmgText}, DEF {inventory.stats.defense}, BAG {inventory.items.length}/{inventory.capacity}
                  {view.penaltyUntil && view.penaltyUntil > Date.now()
                    ? `, PENALTY -25% (${Math.ceil((view.penaltyUntil - Date.now()) / 60_000)}m)`
                    : ""}
                </>
              );
            })()}
          </span>
          <div
            className="stat-bar health"
            role="meter"
            aria-label="Health"
            aria-valuenow={vitals.hp}
            aria-valuemin={0}
            aria-valuemax={vitals.maxHp}
          >
            <span style={{ width: `${(vitals.hp / vitals.maxHp) * 100}%` }} />
            <label>
              <Heart size={10} />
              {vitals.hp} / {vitals.maxHp}
              {vitals.hp <= 30 ? " (LOW)" : ""}
            </label>
          </div>
          <div
            className="stat-bar stamina"
            role="meter"
            aria-label="Stamina"
            aria-valuenow={Math.round(player.stamina)}
            aria-valuemin={0}
            aria-valuemax={vitals.maxStamina}
          >
            <span style={{ width: `${(player.stamina / vitals.maxStamina) * 100}%` }} />
            <label>
              <Wind size={10} />
              {Math.round(player.stamina)} / {vitals.maxStamina}
            </label>
          </div>
          <div
            className="stat-bar energy"
            role="meter"
            aria-label="Energy"
            aria-valuenow={vitals.energy}
            aria-valuemin={0}
            aria-valuemax={vitals.maxEnergy}
          >
            <span
              style={{
                width: `${(vitals.energy / vitals.maxEnergy) * 100}%`,
              }}
            />
            <label>
              <Sparkles size={9} />
              {vitals.energy} / {vitals.maxEnergy}
            </label>
          </div>
          <div
            className="stat-bar xp"
            role="meter"
            aria-label="Level and Experience"
            aria-valuenow={progression.xp % 100}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{
              background: "rgba(32, 24, 52, 0.72)",
              borderColor: "rgba(182, 146, 255, 0.45)",
            }}
          >
            <span
              style={{
                width: `${progression.xp % 100}%`,
                background: "linear-gradient(90deg, #8b5cf6, #38bdf8)",
              }}
            />
            <label>
              LV {progression.level} · {progression.xp % 100}/100 XP ({progression.xp} total)
            </label>
          </div>
        </div>
      </div>
      <div className="world-location">
        <Compass size={20} />
        <span>
          {inJailZone
            ? "GREYKEEP PENITENTIARY"
            : inMonsterValley
              ? monsterRegionAt(player.x, player.z)?.name.toUpperCase() ?? "MONSTER VALLEY"
              : districtAt(player.x, player.z)?.name.toUpperCase() ?? "GREENVALLEY"}
          {inMonsterValley ? (
            <small>{monsterRegionAt(player.x, player.z)?.danger.toUpperCase() ?? "MONSTER VALLEY"}</small>
          ) : (
            !worldClock && <small>THE EMBER KINGDOM · EXPLORATION LOBBY</small>
          )}
        </span>
      </div>
      {worldClock && <div className="world-clock" aria-label="World time">
        <strong>{weekdayTime(worldClock.day, worldClock.minute)}</strong>
        <small>{["Building lamp posts", "Arena lit · Lighting the bazaar", "Bazaar lit · Lighting the farmlands", "Arena, bazaar and farmlands lit"][worldClock.stage]} · {worldClock.provisions} provisions</small>
      </div>}
      {championsArena && arenaDistance < 33 && <section className="champions-hud" aria-label="Champions’ Arena">
        <strong key={championsArena.call}>{championsArena.call}</strong>
        <div className="champions-fighters">
          {championsArena.fighters.map((fighter) => <div key={fighter.id}>
            <span>{fighter.name}{fighter.level ? ` · Lv. ${fighter.level}` : ""}</span>
            <progress value={fighter.hp} max={fighter.maxHp} aria-label={`${fighter.name} HP`} />
            <small>{fighter.hp} / {fighter.maxHp} HP</small>
          </div>)}
        </div>
        <small>{championsArena.player === "queued" ? "You’re next. Stay by the steward." : championsArena.player === "fighting" ? "Left-click to punch · Hold right click to guard · 20 HP ends the bout" : "Hand-to-hand sparring · 20 HP ends the bout"}</small>
      </section>}
      <div className="game-tools">
        <button
          className="hud-button"
          onClick={() => {
            void leave();
          }}
          aria-label="Leave world"
        >
          <ArrowLeft size={19} />
        </button>
        <button
          className="hud-button"
          aria-label="Open inventory"
          onClick={() => {
            connection.clearInventoryNotice();
            setInventoryOpen(true);
          }}
        >
          <Backpack size={19} />
        </button>
        <button
          className="hud-button"
          aria-label={sound ? "Mute ambience" : "Enable ambience"}
          onClick={() => setSound(!sound)}
        >
          {sound ? <Volume2 size={19} /> : <VolumeX size={19} />}
        </button>
        <button
          className="hud-button"
          aria-label="World settings"
          onClick={() => setSettings(true)}
        >
          <Settings size={19} />
        </button>
      </div>
      {inJailZone && view.civic ? (
        <PrisonMap civic={view.civic} player={player} inventory={inventory} expanded={mapOpen} onToggle={toggleMap} />
      ) : inMonsterValley ? (
        <MonsterValleyMap civic={view.civic} player={player} expanded={mapOpen} onToggle={toggleMap} />
      ) : (
        <>
          <WorldMinimap player={player} onOpen={toggleMap} waypoint={waypoint} route={route} routePending={routePending} onClear={() => setWaypoint(null)} />
          {mapOpen && <WorldMap player={player} construction={view.civic?.construction} onClose={toggleMap}
            waypoint={waypoint} route={route} routePending={routePending} onWaypoint={setWaypoint} />}
        </>
      )}
      {!locked && !mapOpen && !player.seated && !view.civic?.blackglass?.resting && !settings && !inventoryOpen && !contextLost && !view.tradeTarget && !gatePrompt && (
        <div className="capture-hint">
          <span className="mouse-symbol" />
          <strong>Click or drag to look around</strong>
          <span>WASD to move · E to gather · I for backpack · Esc to release</span>
        </div>
      )}
      {view.inventoryNotice && !inventoryOpen && (
        <div
          role={view.inventoryNotice.kind === "error" ? "alert" : "status"}
          className="network-banner"
        >
          {view.inventoryNotice.text}
        </div>
      )}
      {survival && (
        <div
          role="region"
          aria-label="Survival Match Status"
          data-survival-status={survival.status}
          data-survival-alive={survival.aliveCount}
          data-survival-role={survival.role}
          className="hud-panel"
          style={{
            position: "absolute",
            top: 18,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "10px 20px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 6,
            zIndex: 30,
            border: "1px solid rgba(255, 106, 0, 0.65)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <strong style={{ color: "#ffe2a3" }}>
              SURVIVAL · {survival.aliveCount} ALIVE
            </strong>
            {survival.activeArenaCount > 0 && (
              <span style={{ fontSize: 12, color: "#6fd8ff" }}>
                {survival.activeArenaCount} ACTIVE{" "}
                {survival.activeArenaCount === 1 ? "ARENA" : "ARENAS"}
              </span>
            )}
            <span style={{ fontSize: 12, opacity: 0.85 }}>
              {survival.frozenConfig.encounter === "automatic"
                ? "AUTO ENCOUNTERS (3M)"
                : "ACCEPTED CHALLENGES"}
            </span>
          </div>
          {survival.zone && survival.zone.enabled && (
            <div
              role="status"
              data-survival-zone-phase={survival.zone.phase}
              data-survival-zone-radius={survival.zone.currentRadius}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                fontSize: 12,
                color:
                  Math.hypot(
                    player.x - survival.zone.centerX,
                    player.z - survival.zone.centerZ,
                  ) > survival.zone.currentRadius
                    ? "#ff453a"
                    : "#a7f3d0",
                fontWeight: 700,
              }}
            >
              <span>
                ZONE STAGE {survival.zone.stageIndex} (
                {survival.zone.phase.toUpperCase()}) · RADIUS{" "}
                {survival.zone.currentRadius}M → {survival.zone.targetRadius}M (
                {Math.ceil(survival.zone.stageRemainingMs / 1000)}S)
              </span>
              {Math.hypot(
                player.x - survival.zone.centerX,
                player.z - survival.zone.centerZ,
              ) > survival.zone.currentRadius && (
                <span style={{ color: "#ff453a" }}>
                  WARNING: OUTSIDE SAFE ZONE · -{survival.zone.damagePerSecond}{" "}
                  HP/S
                </span>
              )}
            </div>
          )}
          {survival.finalDuelWarningEndsAt && (
            <div style={{ fontSize: 12, color: "#ffb703", fontWeight: 700 }}>
              FINAL 2 SURVIVORS — AUTOMATIC FINAL DUEL STARTING…
            </div>
          )}
          {isSpectator && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                color: "#ffb4a2",
              }}
            >
              <span>
                {survival.role === "ELIMINATED" ? "ELIMINATED · " : ""}
                SPECTATING ({Math.round(survival.spectatorDelayMs / 1000)}S
                DELAY):
              </span>
              {survival.participants
                .filter((p) => p.role === "ALIVE")
                .map((p) => (
                  <button
                    key={p.userId}
                    type="button"
                    className={
                      p.userId === survival.spectatingTargetId
                        ? "button button-primary"
                        : "button button-quiet"
                    }
                    style={{ padding: "2px 8px", fontSize: 11 }}
                    onClick={() => connection.selectSpectateTarget(p.userId)}
                  >
                    <strong style={{ color: "#4cd964" }}>{p.username}</strong>
                  </button>
                ))}
            </div>
          )}
        </div>
      )}
      {view.activeChallenge && (
        <div
          role="dialog"
          aria-label="1v1 Duel Challenge"
          className="hud-panel"
          style={{
            position: "absolute",
            top: 90,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "14px 20px",
            display: "flex",
            alignItems: "center",
            gap: 14,
            zIndex: 35,
            border: "1px solid rgba(255, 183, 3, 0.7)",
          }}
        >
          <Swords size={20} />
          {view.activeChallenge.targetUserId === profile!.id ? (
            <>
              <span>
                <strong>{view.activeChallenge.challengerUsername}</strong>{" "}
                challenged you to a 1v1 Arena Duel!
              </span>
              <button
                type="button"
                className="button button-primary"
                onClick={() =>
                  connection.respondChallenge(
                    view.activeChallenge!.challengeId,
                    true,
                  )
                }
              >
                Accept (Y)
              </button>
              <button
                type="button"
                className="button button-quiet"
                onClick={() =>
                  connection.respondChallenge(
                    view.activeChallenge!.challengeId,
                    false,
                  )
                }
              >
                Decline (N)
              </button>
            </>
          ) : (
            <span>
              Challenge sent to{" "}
              <strong>{view.activeChallenge.targetUsername}</strong> · waiting
              for response…
            </span>
          )}
        </div>
      )}
      {view.prepare && (
        <div
          role="status"
          aria-label="Arena Preparation"
          className="hud-panel"
          style={{
            position: "absolute",
            top: 90,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "14px 22px",
            display: "flex",
            alignItems: "center",
            gap: 12,
            zIndex: 35,
            border: "1px solid rgba(111, 216, 255, 0.75)",
          }}
        >
          <Swords size={20} />
          <span>
            Entering Arena vs <strong>{view.prepare.opponent.username}</strong>{" "}
            · Loadout Locked (ATK {view.prepare.stats.attack} / DEF{" "}
            {view.prepare.stats.defense})
          </span>
        </div>
      )}
      {(() => {
        const inJail = inJailZone;
        if (inGateRange && !gatePrompt && !inJail && !activeNode && !player.seated) {
          return (
            <div
              role="status"
              data-interact-prompt="dungeon-gate"
              style={{
                position: "absolute",
                left: "50%",
                bottom: "22%",
                transform: "translateX(-50%)",
                padding: "8px 16px",
                borderRadius: 10,
                background: "rgba(18, 20, 26, 0.86)",
                backdropFilter: "blur(16px)",
                WebkitBackdropFilter: "blur(16px)",
                border: "1px solid rgba(94, 234, 212, 0.45)",
                color: "#f8fafc",
                font: "600 14px system-ui, sans-serif",
                pointerEvents: "none",
                boxShadow: "0 12px 32px rgba(0, 0, 0, 0.4)",
              }}
            >
              <kbd>E</kbd>{" "}
              {inMonsterValley
                ? "Return via Dungeon Gate: Greenvalley"
                : "Enter Dungeon Gate: Monster Valley"}
            </div>
          );
        }
        const crop = inJail || inMonsterValley ? undefined : nearbyCrop(player, view.civic?.crops ?? []);
        const cropAction = crop ? cropInteraction(crop) : null;
        const sparAction = championsArena?.player === "fighting" ? "Leave bout" : championsArena?.player === "queued" ? "Leave the queue" : championsArena && !player.seated && nearArenaSteward(player)
          ? vitals.hp <= ARENA_KNOCKDOWN_HP ? "Recover above 20 HP to fight" : "Ask Steward Talin to fight" : null;
        const door =
          inJail || inMonsterValley || activeNode || player.seated
            ? null
            : nearestDoor(player.x, player.y, player.z, player.yaw);
        const nodeDef = activeNode
          ? ITEM_DEFINITIONS[activeNode.definitionId]
          : null;
        const canStackExisting =
          !!activeNode &&
          !!nodeDef &&
          inventory.items.some(
            (i) =>
              i.definitionId === activeNode.definitionId &&
              i.quantity + activeNode.quantity <= nodeDef.maxStack,
          );
        const legendarySlotsNeeded = activeNode?.legendary ? LEGENDARY_LOOT.reduce((slots, loot) => {
          const def = ITEM_DEFINITIONS[loot.definitionId];
          const room = inventory.items.filter((i) => i.definitionId === loot.definitionId).reduce((sum, i) => sum + def.maxStack - i.quantity, 0);
          return slots + Math.ceil(Math.max(0, loot.quantity - room) / def.maxStack);
        }, 0) : 0;
        const bagFullForNode = activeNode?.legendary
          ? inventory.items.length + legendarySlotsNeeded > inventory.capacity
          : !!activeNode && inventory.items.length >= inventory.capacity && !canStackExisting;
        const claimsTag =
          activeNode?.kind === "chest" &&
          "maxClaims" in activeNode &&
          activeNode.maxClaims &&
          activeNode.maxClaims > 1 &&
          "remainingClaims" in activeNode &&
          activeNode.remainingClaims !== undefined
            ? ` [${activeNode.remainingClaims}/${activeNode.maxClaims} left]`
            : "";
        const now = Date.now();
        const cooldownNode = !activeNode
          ? view.nodes.find(
              (n) =>
                n.infinite &&
                !n.available &&
                n.cooldownUntil &&
                n.cooldownUntil > now &&
                Math.hypot(n.x - player.x, n.z - player.z) <= 2.5,
            ) ?? null
          : null;
        const cooldownSec = cooldownNode?.cooldownUntil
          ? Math.max(1, Math.ceil((cooldownNode.cooldownUntil - now) / 1000))
          : 0;
        const jailChest =
          view.civic?.zone === "jail"
            ? JAIL_CHESTS.find(
                (c) =>
                  !view.civic?.lootedJailChests?.includes(c.id) &&
                  Math.hypot(c.x - player.x, c.z - player.z) <= 3.2 && civicLineOfSight(player, c, JAIL_BOXES),
              ) ?? null
            : null;
        const jailDoor =
          view.civic?.zone === "jail" && !jailChest
            ? JAIL_DOORS.find(
                (d) =>
                  !view.civic?.unlockedJailDoors?.includes(d.id) &&
                  Math.hypot(d.x - player.x, d.z - player.z) <= 4.2,
              ) ?? null
            : null;
        const hasJailKey =
          !!jailDoor &&
          inventory.items.some((i) => i.definitionId === jailDoor.keyId);
        const jailBed =
          view.civic?.zone === "jail" && !jailChest && !jailDoor && !activeNode
            ? JAIL_BEDS.find(
                (b) => Math.hypot(b.x - player.x, b.z - player.z) <= 3.0,
              ) ?? null
            : null;
        const groundDrop = view.groundDrops.find(
          (d) =>
            d.zone === currentZone &&
            Math.hypot(d.x - player.x, d.z - player.z) <= 3.0,
        );
        const dropDef = groundDrop ? ITEM_DEFINITIONS[groundDrop.definitionId] : null;
        const action = groundDrop && dropDef
          ? `Pick up ${dropDef.name}${groundDrop.upgradeLevel > 1 ? ` Lv.${groundDrop.upgradeLevel}` : ""} ×${groundDrop.quantity}`
          : jailChest
          ? jailChest.keyId && !inventory.items.some((item) => item.definitionId === jailChest.keyId && item.quantity > 0)
            ? `${jailChest.label} Locked — Requires ${ITEM_DEFINITIONS[jailChest.keyId].name}`
            : `Open ${jailChest.label}${jailChest.keyId ? ` (uses ${ITEM_DEFINITIONS[jailChest.keyId].name})` : " (supply cache, no key)"}`
          : jailDoor
            ? hasJailKey
              ? `Unlock ${jailDoor.label} (Use ${ITEM_DEFINITIONS[jailDoor.keyId].name})`
              : `${jailDoor.label} Locked — Requires ${ITEM_DEFINITIONS[jailDoor.keyId].name}`
            : jailBed
              ? `Rest on ${jailBed.label} (Recover HP)`
              : activeNode && nodeDef
          ? bagFullForNode
            ? `Backpack Full — Cannot collect ${activeNode.label}`
            : activeNode.legendary ? `Claim ${activeNode.label} ? rare elemental stones ? first explorer only`
            : `${activeNode.kind === "chest" ? "Open" : "Collect"} ${activeNode.label} (${nodeDef.name} ×${activeNode.quantity})${claimsTag}`
          : cooldownNode
            ? `${cooldownNode.label} regenerating — Ready in ${cooldownSec}s`
            : player.seated
            ? "Stand up"
            : door
              ? `${isDoorOpen(door.index) ? "Close" : "Open"} door`
              : player.grounded && !inMonsterValley && findSeat(player.x, player.y, player.z)
                ? "Sit"
                : null;
        if (crop && !player.seated && !sparAction && !mapOpen && !settings && !inventoryOpen && !view.tradeTarget) {
          return cropAction ? <button type="button" data-interact-prompt={crop.id} className="crop-prompt"
            onClick={() => connection.civicCommand(cropAction.action, crop.id)}><kbd>E</kbd> {cropAction.label}</button>
            : <div role="status" data-interact-prompt={crop.id} className="crop-prompt">{ITEM_DEFINITIONS[crop.crop].name} is growing</div>;
        }
        const prompt = player.seated ? "Stand up" : sparAction ?? action;
        return prompt ? (
          <div
            role="status"
            data-interact-prompt={sparAction ? ARENA_STEWARD_ID : crop?.id ?? activeNode?.id ?? "world"}
            style={{
              position: "absolute",
              left: "50%",
              bottom: "22%",
              transform: "translateX(-50%)",
              padding: "7px 16px",
              borderRadius: 8,
              background: "rgba(20,16,12,0.82)",
              border: activeNode
                ? "1px solid rgba(255,106,0,0.75)"
                : "1px solid rgba(255,255,255,0.18)",
              color: "#fff",
              font: "600 14px system-ui, sans-serif",
              pointerEvents: "none",
            }}
          >
            <kbd>E</kbd> {prompt}
          </div>
        ) : null;
      })()}
      {view.tdm && (
        <div
          className="hud-panel"
          data-tdm-hud={view.tdm.status}
          style={{
            position: "fixed",
            top: 16,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 35,
            display: "flex",
            alignItems: "center",
            gap: 16,
            padding: "10px 18px",
            borderRadius: 12,
            background: "rgba(10, 10, 10, 0.9)",
            border: "1px solid rgba(255, 106, 0, 0.45)",
          }}
        >
          <div style={{ color: "#ff8a80", fontWeight: 700 }}>
            ALPHA: {view.tdm.scores.alpha} / {view.tdm.scoreLimit}
          </div>
          <div style={{ fontSize: 13, opacity: 0.9 }}>
            <strong>TEAM DEATHMATCH</strong> ·{" "}
            {view.tdm.endsAt
              ? `${Math.max(0, Math.ceil((view.tdm.endsAt - Date.now()) / 1000))}s`
              : "5:00"}{" "}
            · YOUR TEAM: <strong>{view.tdm.selfTeam.toUpperCase()}</strong>
          </div>
          <div style={{ color: "#90caf9", fontWeight: 700 }}>
            BRAVO: {view.tdm.scores.bravo} / {view.tdm.scoreLimit}
          </div>
          {view.tdm.selfSpawnProtectedUntil &&
            view.tdm.selfSpawnProtectedUntil > Date.now() && (
              <span
                style={{
                  fontSize: 11,
                  padding: "2px 8px",
                  borderRadius: 6,
                  background: "rgba(76, 175, 80, 0.25)",
                  color: "#a5d6a7",
                }}
              >
                SPAWN PROTECTED
              </span>
            )}
          {view.tdm.selfRespawnAt && view.tdm.selfRespawnAt > Date.now() ? (
            <span
              style={{
                fontSize: 12,
                padding: "4px 10px",
                borderRadius: 6,
                background: "rgba(229, 57, 53, 0.3)",
                color: "#ffcdd2",
              }}
            >
              Respawning in{" "}
              {Math.max(
                1,
                Math.ceil((view.tdm.selfRespawnAt - Date.now()) / 1000),
              )}
              s…
            </span>
          ) : (
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className="button button-primary"
                style={{ padding: "4px 10px", fontSize: 12 }}
                onClick={() => connection.sendTdmAction({ punch: true })}
              >
                Punch
              </button>
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: "4px 10px", fontSize: 12 }}
                onClick={() => connection.sendTdmAction({ kick: true })}
              >
                Kick
              </button>
            </div>
          )}
        </div>
      )}
      <div className="game-bottom">
        <div className="world-note">
          <i className="status-dot" />A living frontier
          <small>
            Gather timber, stone, iron and gear around Greenvalley.
          </small>
        </div>
        <div className="control-strip hud-panel">
          <span>
            <kbd>W A S D</kbd>Move
          </span>
          <span>
            <kbd>{key("sprint")}</kbd>Sprint
          </span>
          <span>
            <kbd>{key("jump")}</kbd>Jump
          </span>
          <span>
            <kbd>{key("dodge")}</kbd>Dodge
          </span>
          <span>
            <kbd>E</kbd>Gather / Door
          </span>
          <span>
            <kbd>F</kbd>Hold: attack / duel
          </span>
          <span>
            <kbd>I</kbd>Backpack ({inventory.items.length}/{inventory.capacity})
          </span>
          <span>
            <kbd>V</kbd>View
          </span>
          <span>
            <kbd>G</kbd>Hold: friendship</span><span><kbd>M</kbd>Map
          </span>
        </div>
        <span className="solo-marker">
          <Footprints size={15} />
          {view.population} / {view.capacity} PLAYERS /{" "}
          {view.rtt === null ? "CONNECTING" : `${view.rtt} MS`}
        </span>
      </div>
      {view.matchResult && (
        <Modal
          title={
            view.matchResult.mode === "tdm"
              ? view.matchResult.status === "draw"
                ? "Team Deathmatch — Tie Draw!"
                : `Team Deathmatch Victory: ${view.matchResult.winnerUsername}!`
              : view.matchResult.status === "winner"
                ? `Survival Champion: ${view.matchResult.winnerUsername}!`
                : "Survival Match — No Winner"
          }
          onClose={() => {}}
        >
          <div
            data-match-result={view.matchResult.matchId}
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
          >
            <p style={{ margin: 0 }}>
              {view.matchResult.mode === "tdm" ? (
                view.matchResult.status === "draw" ? (
                  <>
                    Both teams finished tied at{" "}
                    <strong>
                      Alpha {view.matchResult.scores?.alpha ?? 0} –{" "}
                      {view.matchResult.scores?.bravo ?? 0} Bravo
                    </strong>{" "}
                    ({view.matchResult.reason.replace(/_/g, " ")}).
                  </>
                ) : (
                  <>
                    <strong>{view.matchResult.winnerUsername}</strong> won{" "}
                    <strong>
                      Alpha {view.matchResult.scores?.alpha ?? 0} –{" "}
                      {view.matchResult.scores?.bravo ?? 0} Bravo
                    </strong>{" "}
                    ({view.matchResult.reason.replace(/_/g, " ")}) in{" "}
                    {view.matchResult.durationSeconds}s.
                  </>
                )
              ) : view.matchResult.status === "winner" ? (
                <>
                  <strong>{view.matchResult.winnerUsername}</strong> triumphed as
                  the last surviving adventurer ({view.matchResult.reason.replace("_", " ")}) in{" "}
                  {view.matchResult.durationSeconds}s.
                </>
              ) : (
                <>
                  All remaining contestants were eliminated simultaneously (
                  {view.matchResult.reason.replace("_", " ")}).
                </>
              )}
            </p>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                padding: 12,
                borderRadius: 10,
                background: "rgba(255,255,255,0.04)",
              }}
            >
              {view.matchResult.standings.map((s) => (
                <div
                  key={s.userId}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 13,
                    padding: "4px 0",
                    borderBottom: "1px solid rgba(255,255,255,0.08)",
                  }}
                >
                  <span>
                    <strong>#{s.placement}</strong> {s.username} ({s.role})
                  </span>
                  <span>
                    {s.duelWins} Wins · {s.damageDealt} DMG
                  </span>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              {isOwner && (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => connection.command("lobby.reset")}
                >
                  Return Company to Lobby (Next Match)
                </button>
              )}
              <button
                type="button"
                className="button button-quiet"
                onClick={() => {
                  void leave();
                }}
              >
                Leave Room
              </button>
            </div>
          </div>
        </Modal>
      )}
      {view.arenaResult && !view.matchResult && (
        <Modal
          title={
            view.arenaResult.winnerId === null
              ? "Arena Duel — No Contest"
              : view.arenaResult.winnerId === profile!.id
                ? "Arena Victory!"
                : "Arena Defeat"
          }
          onClose={() => connection.dismissArenaResult()}
        >
          <div
            data-arena-result={view.arenaResult.outcomeId}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <p style={{ margin: 0 }}>
              {view.arenaResult.winnerId === null ? (
                <>The duel ended in a no-contest.</>
              ) : (
                <>
                  <strong>{view.arenaResult.winnerUsername}</strong> defeated{" "}
                  <strong>{view.arenaResult.loserUsername}</strong> by{" "}
                  <strong>
                    {view.arenaResult.reason.replace("_", " ").toUpperCase()}
                  </strong>{" "}
                  in {view.arenaResult.roundSeconds}s.
                </>
              )}
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
                padding: 12,
                borderRadius: 10,
                background: "rgba(255,255,255,0.04)",
              }}
            >
              <div>
                <strong>{view.arenaResult.summary.fighterA.username}</strong>
                <div style={{ fontSize: 13, opacity: 0.85 }}>
                  Final HP: {view.arenaResult.summary.fighterA.hp} · Damage
                  Dealt: {view.arenaResult.summary.fighterA.damageDealt}
                </div>
              </div>
              <div>
                <strong>{view.arenaResult.summary.fighterB.username}</strong>
                <div style={{ fontSize: 13, opacity: 0.85 }}>
                  Final HP: {view.arenaResult.summary.fighterB.hp} · Damage
                  Dealt: {view.arenaResult.summary.fighterB.damageDealt}
                </div>
              </div>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "10px 14px",
                borderRadius: 8,
                background: "rgba(255, 183, 3, 0.12)",
                border: "1px solid rgba(255, 183, 3, 0.35)",
              }}
            >
              <span>
                Reward:{" "}
                <strong>
                  {view.arenaResult.winnerId === profile!.id
                    ? `+${view.arenaResult.xpGranted} XP`
                    : "0 XP"}
                </strong>{" "}
                (Public Safe Rules: All Items Kept)
              </span>
              <span
                style={{
                  fontSize: 12,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                }}
              >
                {view.arenaResult.rewardStatus === "committed"
                  ? "Verified & Settled"
                  : "Pending Settlement"}
              </span>
            </div>
            <button
              type="button"
              className="button button-primary"
              onClick={() => connection.dismissArenaResult()}
            >
              Continue Exploring
            </button>
          </div>
        </Modal>
      )}
      {inventoryOpen && (
        <InventoryPanel
          appearance={profile!.appearance}
          inventory={inventory}
          vitals={vitals}
          pending={!!view.pendingRequestId}
          notice={view.inventoryNotice}
          onClose={() => setInventoryOpen(false)}
          actions={{
            onMove: (fromSlot, toSlot, quantity) => {
              connection.moveInventoryItem(fromSlot, toSlot, quantity);
            },
            onEquip: (slot, itemInstanceId) => {
              playSfx("equip");
              connection.setEquipment(slot, itemInstanceId);
            },
            onConsume: (stackId) => {
              // Player drinks or eats it once the bag is out of the way
              combat.useNext = stackId;
              setInventoryOpen(false);
            },
            onCraft: (cells) => {
              connection.craftItems(cells);
            },
            onCombine: (targetStackId, sourceStackId) => {
              connection.combineItems(targetStackId, sourceStackId);
            },
            onDrop: (stackId, quantity) => {
              connection.dropItem(stackId, quantity);
            },
          }}
        />
      )}
      {settings && (
        <Modal title="World settings" onClose={() => setSettings(false)}>
          <SettingsForm />
        </Modal>
      )}
      {contextLost && (
        <Modal
          title="Graphics connection lost"
          onClose={() => window.location.reload()}
        >
          <p>
            The world renderer needs to restart. Your account and appearance are
            safe.
          </p>
          <button
            className="button button-primary"
            onClick={() => window.location.reload()}
          >
            Reload world
          </button>
          <Link to="/dashboard" className="button button-quiet">
            Return to dashboard
          </Link>
        </Modal>
      )}
      {gatePrompt !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dungeon-gate-title"
          aria-describedby="dungeon-gate-desc"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeGatePrompt();
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            background: "rgba(6, 9, 14, 0.56)",
            backdropFilter: "blur(10px)",
            WebkitBackdropFilter: "blur(10px)",
            animation: "dungeonGateBackdropIn 220ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          <style>{`
            @keyframes dungeonGateBackdropIn {
              from { opacity: 0; }
              to { opacity: 1; }
            }
            @keyframes dungeonGatePanelIn {
              from { opacity: 0; transform: translateY(10px) scale(0.97); }
              to { opacity: 1; transform: translateY(0) scale(1); }
            }
            @media (prefers-reduced-motion: reduce) {
              .dungeon-gate-modal, .dungeon-gate-modal * {
                animation: none !important;
                transition: none !important;
              }
            }
            .dungeon-gate-btn-cancel:hover {
              background: rgba(255, 255, 255, 0.11) !important;
            }
            .dungeon-gate-btn-confirm:hover {
              filter: brightness(1.08);
            }
            .dungeon-gate-btn-cancel:active,
            .dungeon-gate-btn-confirm:active,
            .dungeon-gate-btn-close:active {
              transform: scale(0.97);
            }
            .dungeon-gate-btn-close:hover {
              background: rgba(255, 255, 255, 0.1) !important;
              color: #f8fafc !important;
            }
          `}</style>
          <div
            className="dungeon-gate-modal"
            style={{
              width: "100%",
              maxWidth: 440,
              padding: 24,
              borderRadius: 18,
              background: "rgba(18, 20, 26, 0.86)",
              backdropFilter: "blur(24px)",
              WebkitBackdropFilter: "blur(24px)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
              boxShadow: "0 24px 64px rgba(0, 0, 0, 0.55)",
              color: "#f8fafc",
              fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', sans-serif",
              animation: "dungeonGatePanelIn 280ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: "rgba(56, 189, 248, 0.14)",
                    border: "1px solid rgba(94, 234, 212, 0.28)",
                    flexShrink: 0,
                  }}
                >
                  <DoorOpen size={20} color="#5eead4" strokeWidth={1.75} />
                </div>
                <h2
                  id="dungeon-gate-title"
                  style={{
                    margin: 0,
                    fontSize: 19,
                    fontWeight: 600,
                    letterSpacing: "-0.02em",
                    lineHeight: 1.25,
                    color: "#f8fafc",
                  }}
                >
                  {gatePrompt === "monster_valley"
                    ? "Enter Monster Valley?"
                    : "Return to Greenvalley?"}
                </h2>
              </div>
              <button
                type="button"
                className="dungeon-gate-btn-close"
                aria-label="Close Dungeon Gate dialog"
                onClick={closeGatePrompt}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 9,
                  border: "1px solid rgba(255, 255, 255, 0.1)",
                  background: "rgba(255, 255, 255, 0.04)",
                  color: "rgba(248, 250, 252, 0.72)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  flexShrink: 0,
                  transition: "background 180ms cubic-bezier(0.22, 1, 0.36, 1), color 180ms cubic-bezier(0.22, 1, 0.36, 1), transform 150ms cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              >
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>
            <p
              id="dungeon-gate-desc"
              style={{
                margin: "16px 0 18px",
                fontSize: 14,
                lineHeight: 1.55,
                color: "rgba(226, 232, 240, 0.86)",
              }}
            >
              {gatePrompt === "monster_valley"
                ? "Step through the Dungeon Gate beam of light into Monster Valley, home to Sylvan Elves, Goblins, Orcs, Dragons, and The Deo. Monsters cannot cross this gate into Greenvalley."
                : "Step back through the Dungeon Gate beam of light to return safely to Greenvalley. Monsters and valley races cannot follow you across."}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 22 }}>
              {(gatePrompt === "monster_valley"
                ? ["1200m x 1200m World", "5 Fantasy Races", "Monsters Blocked at Gate"]
                : ["Safe Return", "Items Preserved"]
              ).map((badge) => (
                <span
                  key={badge}
                  style={{
                    fontSize: 12,
                    fontWeight: 500,
                    color: "#99f6e4",
                    padding: "4px 10px",
                    borderRadius: 999,
                    background: "rgba(56, 189, 248, 0.1)",
                    border: "1px solid rgba(94, 234, 212, 0.22)",
                    letterSpacing: "0.01em",
                  }}
                >
                  {badge}
                </span>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                className="dungeon-gate-btn-cancel"
                onClick={closeGatePrompt}
                style={{
                  minHeight: 40,
                  padding: "0 16px",
                  borderRadius: 10,
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                  background: "rgba(255, 255, 255, 0.06)",
                  color: "#f1f5f9",
                  fontSize: 14,
                  fontWeight: 500,
                  cursor: "pointer",
                  transition: "background 180ms cubic-bezier(0.22, 1, 0.36, 1), transform 150ms cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                autoFocus
                className="dungeon-gate-btn-confirm"
                onClick={confirmGateTeleport}
                style={{
                  minHeight: 40,
                  padding: "0 18px",
                  borderRadius: 10,
                  border: "1px solid rgba(94, 234, 212, 0.45)",
                  background: "linear-gradient(135deg, #0ea5e9, #14b8a6)",
                  color: "#041417",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                  boxShadow: "0 8px 24px rgba(20, 184, 166, 0.3)",
                  transition: "filter 180ms cubic-bezier(0.22, 1, 0.36, 1), transform 150ms cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              >
                {gatePrompt === "monster_valley"
                  ? "Teleport to Monster Valley"
                  : "Return to Greenvalley"}
              </button>
            </div>
          </div>
        </div>
      )}
      {paused && (
        <div className="pause-overlay" role="dialog" aria-modal="true" aria-label="Game paused">
          <div className="pause-card">
            <div className="pause-icon">
              <Pause size={22} />
            </div>
            <h2>Game Paused</h2>
            <p>
              Press <span className="pause-key">Esc</span> to resume
            </p>
            <button className="button button-primary" autoFocus onClick={resume}>
              Resume
            </button>
            <button className="button button-quiet" onClick={() => { setPaused(false); setSettings(true); }}>
              <Settings size={16} /> Settings
            </button>
            {onStory && (
              <button className="button button-quiet" onClick={onStory}>
                <Clapperboard size={16} /> Watch story
              </button>
            )}
          </div>
        </div>
      )}
      <button className="sr-only" onClick={() => setSettings(true)}>
        <Maximize />
        Open game settings
      </button>
    </main>
  );
}
