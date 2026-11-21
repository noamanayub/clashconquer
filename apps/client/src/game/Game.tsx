import { memo, Suspense, useCallback, useEffect, useMemo, useState, useRef, type RefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Backpack,
  Compass,
  Footprints,
  Heart,
  MapPin,
  Maximize,
  Settings,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import {
  CHALLENGE_RANGE,
  BUILD_PROJECTS, OUTLAW_WARD, WORLD_SHOPS, nearbyCrop,
  ARENA_KNOCKDOWN_HP, ARENA_STEWARD_ID, CHAMPIONS_ARENA, nearArenaSteward,
  CONTENT_VERSION,
  HOUSES,
  ITEM_DEFINITIONS,
  LEGENDARY_CHESTS, LEGENDARY_LOOT,
  JAIL_BEDS,
  JAIL_BOXES,
  civicLineOfSight,
  JAIL_CHESTS,
  JAIL_DOORS,
  MANIFEST,
  WORLD_HALF,
  weekdayTime,
  HUB_HALF,
  HUB_ROADS,
  HUB_CROSSROADS,
  DISTRICTS,
  FARM,
  districtAt,
  effectiveItemStats,
  isCastleGuardian,
  nearestResourceNode,
  npcFightsBack,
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
import ResourceNodes from "./ResourceNodes";
import InventoryPanel from "./InventoryPanel";
import ArenaView from "./ArenaView";
import Residents from "./Residents";
import CivicEffects from "./CivicEffects";
import Jail from "./Jail";
import PrisonMap from "./PrisonMap";
import CivicHud from "./CivicHud";
import { useAmbience } from "./audio";
import { focusGameCanvas, requestGamePointer } from "./controls";
import { isDoorOpen, nearestDoor } from "./doors";
import { findSeat } from "./seats";
function SceneReady({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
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

// Memoized static minimap SVG backdrop so 5x/sec player movement updates never re-diff 80 SVG shapes.
const MinimapStatic = memo(function MinimapStatic({ mapOpen, construction }: { mapOpen: boolean; construction?: NonNullable<ConnectionView["civic"]>["construction"] }) {
  return (
    <>
      {([["#dfe6ea", -1, 0], ["#d7c08d", 1, 0], ["#4f6b3a", 0, -1], ["#8d9468", 0, 1]] as const).map(([fill, nz, nx]) => {
        const W = WORLD_HALF, H = HUB_HALF, pts = nz
          ? [[-W, nz * W], [W, nz * W], [H, nz * H], [-H, nz * H]]
          : [[nx * W, -W], [nx * W, W], [nx * H, H], [nx * H, -H]];
        return <polygon key={fill} points={pts.map((p) => p.join(",")).join(" ")} fill={fill} />;
      })}
      <rect x={-HUB_HALF} y={-HUB_HALF} width={HUB_HALF * 2} height={HUB_HALF * 2} fill="#71825c" />
      <path d={`M${-WORLD_HALF} -29 H${WORLD_HALF}`} stroke="#79aaa3" strokeWidth="10" />
      {HUB_ROADS.map((x) => <path key={x} d={`M${x} ${-WORLD_HALF} V${WORLD_HALF}`} stroke="#b6a17c" strokeWidth="5" />)}
      {HUB_CROSSROADS.map((z) => <path key={z} d={`M${-WORLD_HALF} ${z} H${WORLD_HALF}`} stroke="#b6a17c" strokeWidth="5" />)}
      {FARM.fields.map((f) => <rect key={f.id} x={f.x0} y={f.z0} width={f.x1 - f.x0} height={f.z1 - f.z0} fill="#c5b164" />)}
      {DISTRICTS.map((d) => <circle key={d.id} cx={d.x} cy={d.z} r="8" fill={d.color} stroke="#3d4937" strokeWidth="2"><title>{d.name}</title></circle>)}
      {mapOpen && <rect x={OUTLAW_WARD.x - OUTLAW_WARD.radius} y={OUTLAW_WARD.z - OUTLAW_WARD.radius} width={2 * OUTLAW_WARD.radius} height={2 * OUTLAW_WARD.radius} fill="#a85a4544" stroke="#d88c71" strokeWidth="2" strokeDasharray="3 3"><title>Blackglass Ward · open combat</title></rect>}
      {mapOpen && WORLD_SHOPS.map((shop) => <circle key={shop.id} cx={shop.x} cy={shop.z} r="3.2" fill="#e6c785"><title>{shop.name}</title></circle>)}
      {mapOpen && BUILD_PROJECTS.map((project) => <rect key={project.id} x={project.x - 3} y={project.z - 3} width="6" height="6" fill="#b9aa8c"><title>{project.name} · {construction?.[project.id] ?? 0}/3 built</title></rect>)}
      {mapOpen && DISTRICTS.map((d) => <text key={d.id} x={d.x} y={d.z - 12} fontSize="11" textAnchor="middle" fill="#fff9d9" stroke="#2b3326" strokeWidth="2.5" paintOrder="stroke">{d.name}</text>)}
      {HOUSES.map((h) => (
        <rect
          key={h.id}
          x={h.x - h.width / 2}
          y={h.z - h.depth / 2}
          width={h.width}
          height={h.depth}
          fill="#534f3b"
        />
      ))}
      <circle cx="0" cy="-44" r="2.4" fill="#a1e2d8" />
    </>
  );
});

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
  blocked: boolean;
  onState: (state: PlayerState) => void;
  onCapture: (locked: boolean) => void;
  onReady: () => void;
  onContextLost: () => void;
}) {
  const reducedMotion = prefs.reducedMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <Canvas
      shadows="percentage"
      dpr={
        quality === "low"
          ? 0.85
          : [1, quality === "high" ? 1.25 : 1]
      }
      camera={{ position: [0, 4, 19], fov: 52, near: 0.1, far: 380 }}
      gl={{
        antialias: prefs.quality !== "low",
        powerPreference: "high-performance",
      }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (event) => {
          event.preventDefault();
          onContextLost();
        });
      }}
      aria-label="Playable 3D fantasy village"
    >
      <Suspense fallback={null}>
        <SceneFrameBudget quality={quality} onSlow={reduceSceneQuality} />
        <Physics key={civic?.zone ?? "village"} timeStep={WORLD_DT} updatePriority={-100} gravity={[0, -20, 0]}>
          {civic?.zone === "jail" ? (
            <Jail
              unlockedDoors={civic.unlockedJailDoors}
              lootedChests={civic.lootedJailChests}
            />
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
          <ResourceNodes
            nodes={zoneNodes}
            activeNodeId={activeNodeId}
            reducedMotion={prefs.reducedMotion}
          />
          {groundDrops.map((drop) => (
            <group key={drop.id} position={[drop.x, Math.max(0.25, drop.y - 0.8), drop.z]}>
              <mesh castShadow>
                <dodecahedronGeometry args={[0.24, 0]} />
                <meshStandardMaterial
                  color={drop.expiresAt ? "#ff8c42" : "#5eead4"}
                  emissive={drop.expiresAt ? "#d95d16" : "#14b8a6"}
                  emissiveIntensity={1.4}
                />
              </mesh>
              <mesh position={[0, 0.55, 0]}>
                <octahedronGeometry args={[0.1, 0]} />
                <meshStandardMaterial color="#fde68a" emissive="#f59e0b" emissiveIntensity={1.8} />
              </mesh>
            </group>
          ))}
          <SceneReady onReady={onReady} />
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
            blocked={blocked}
            onState={onState}
            onCapture={onCapture}
          />
        </Physics>
      </Suspense>
    </Canvas>
  );
});

export default function Game() {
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
  return <PublicConnectedGame />;
}
function PublicConnectedGame() {
  const { profile } = useSession();
  const realm = useRealm(profile!.id, "public");
  return <ConnectedGame realm={realm} />;
}
export function ConnectedGame({
  realm,
  isOwner = false,
}: {
  realm: { connection: RealmConnection; view: ConnectionView };
  isOwner?: boolean;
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
    [sound, setSound] = useState(false),
    [focusLost, setFocusLost] = useState(false),
    [mapOpen, setMapOpen] = useState(false),
    [contextLost, setContextLost] = useState(false);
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
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.code === "Escape" && mapOpen) { setMapOpen(false); return; }
      if (
        event.code === "Escape" &&
        !settings &&
        !inventoryOpen &&
        !document.pointerLockElement
      )
        setSettings(true);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [settings, inventoryOpen, mapOpen]);
  // I: open / close the 24-slot backpack and equipment loadout modal
  useEffect(() => {
    const toggleInventory = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyI" ||
        event.repeat ||
        settings ||
        contextLost ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
        return;
      event.preventDefault();
      connection.clearInventoryNotice();
      setInventoryOpen((open) => !open);
    };
    window.addEventListener("keydown", toggleInventory);
    return () => window.removeEventListener("keydown", toggleInventory);
  }, [settings, contextLost, connection]);
  // M: open / close the full world map
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyM" ||
        event.repeat ||
        settings ||
        inventoryOpen ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
        return;
      setMapOpen((open) => !open);
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [settings, inventoryOpen]);
  // F: challenge nearest nearby player to a 1v1 duel; Y/N: respond to incoming challenge
  useEffect(() => {
    const onDuelHotkey = (event: KeyboardEvent) => {
      if (
        event.repeat ||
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
  const inJailZone = view.civic?.zone === "jail";
  const zoneNodes = useMemo(() => [
    ...LEGENDARY_CHESTS.filter((c) => c.zone === (inJailZone ? "jail" : "village")).map((c) => {
      const opened = legendaryChests?.find((state) => state.id === c.id)?.opened !== false;
      return { ...c, definitionId: "fire_stone" as const, quantity: 6, kind: "chest" as const, legendary: true, loot: LEGENDARY_LOOT, available: !opened, opened, respawnAt: null };
    }),
    ...view.nodes.filter((n) => inJailZone ? n.id.startsWith("jail-node-") : !n.id.startsWith("jail-node-")),
  ], [inJailZone, view.nodes, legendaryChests]);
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
  const activeNode = nearestResourceNode(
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
          if (!settings && !inventoryOpen && !contextLost) {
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
          blocked={settings || inventoryOpen || contextLost || isSpectator || !!view.tradeTarget || (inJailZone && mapOpen)}
          onState={onState}
          onCapture={onCapture}
          onReady={onReady}
          onContextLost={onContextLost}
        />
      </div>
      <CivicHud connection={connection} view={view} blocked={settings || inventoryOpen || contextLost || isSpectator || (inJailZone && mapOpen)} />
      <div className="player-labels" aria-label="Village residents">
        {(view.civic?.npcs ?? [])
          .filter((npc) => {
            if (npc.health <= 0) return false;
            const inFight = view.civic?.attackTargets.includes(npc.id);
            const dist = Math.hypot(npc.x - player.x, npc.z - player.z);
            return dist <= (inFight ? 24 : 6);
          })
          .map((npc) => {
            const inFight = view.civic?.attackTargets.includes(npc.id);
            const isFightingNow =
              npc.fightingPlayer ||
              npc.activity === "Fighting back" ||
              inFight;
            const isSkeleton = isCastleGuardian(npc.id);
            const hasWantedStars =
              (view.civic?.stars ?? 0) > 0 &&
              (view.civic?.concealedUntil ?? 0) <= Date.now();
            const isGuard =
              npc.job === "warrior" ||
              npc.job === "magician" ||
              npc.job === "jail_guard";
            const alwaysAggressive =
              isSkeleton ||
              npc.id.startsWith("chamber-") ||
              (isGuard && hasWantedStars);
            // peaceful villagers who have fought turn into combatants (yellow); killers are criminals (red)
            const canFightBack = npcFightsBack(npc.job) || !!npc.combatant;
            const labelColor = npc.criminal ? "#ff453a" : npc.honor ? "#efcc81" : npc.arenaActivity ? "#e6c998" : !canFightBack
              ? "#4da6ff"
              : alwaysAggressive || isFightingNow
                ? "#ff453a"
                : "#ffd60a";
            return (
              <div
                className="resident-nameplate"
                key={npc.id}
                style={{ borderColor: labelColor }}
                ref={(node) => {
                  if (node) labels.current.set(npc.id, node);
                  else labels.current.delete(npc.id);
                }}
              >
                {inFight && (
                  <span
                    title="In fighting mode"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      color: "#ff3b30",
                      fontWeight: 700,
                    }}
                  >
                    <Swords size={14} color="#ff3b30" />
                  </span>
                )}
                <strong style={{ color: labelColor }}>
                  {npc.name}
                  {npc.level ? ` · Lv.${npc.level}` : ""}
                  {npc.friend ? " · Friend" : ""}
                </strong>
                <small>
                  {npc.arenaActivity ? npc.activity : `${npc.job} · ${npc.activity}`}
                </small>
                {(!npc.arenaActivity || npc.arenaActivity === "fighting" || npc.arenaActivity === "bandaging" || npc.arenaActivity === "drinking") && <><progress
                  value={npc.health}
                  max={npc.hp}
                  aria-label={`${npc.name} health`}
                />
                <span>
                  {npc.health} / {npc.hp}
                </span></>}
              </div>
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
      {!sceneReady && (
        <div className="world-loading" role="status">
          <Compass size={25} />
          <span>Preparing terrain & character…</span>
        </div>
      )}
      <div className="game-profile hud-panel">
        <div className="hud-portrait">
          <Shield size={28} />
        </div>
        <div>
          <strong>{profile!.username}</strong>
          {inventory.shadow !== undefined && <span className="world-wallet" aria-label="Shadow wallet">{inventory.shadow} Shadow</span>}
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
                  LV {progression.level} ({progression.xp} XP) · {dmgText} · DEF{" "}
                  {inventory.stats.defense} · BAG {inventory.items.length}/
                  {inventory.capacity}
                  {view.penaltyUntil && view.penaltyUntil > Date.now()
                    ? ` · PENALTY -25% (${Math.ceil((view.penaltyUntil - Date.now()) / 60_000)}m)`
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
              {vitals.hp <= 30 ? " · LOW" : ""}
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
            <span style={{ width: `${player.stamina}%` }} />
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
                background: "#4c86b8",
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
          {view.civic?.zone === "jail" ? "GREYKEEP PENITENTIARY" : districtAt(player.x, player.z)?.name.toUpperCase() ?? "GREENVALLEY"}
          {!worldClock && <small>THE EMBER KINGDOM · EXPLORATION LOBBY</small>}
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
        <small>{championsArena.player === "queued" ? "You’re next. Stay by the steward." : championsArena.player === "fighting" ? "Right click to punch · Hold left click to guard · 20 HP ends the bout" : "Hand-to-hand sparring · 20 HP ends the bout"}</small>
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
      {view.civic?.zone === "jail" ? (
        <PrisonMap civic={view.civic} player={player} inventory={inventory} expanded={mapOpen} onToggle={() => setMapOpen((open) => !open)} />
      ) : (
        <aside
          className={`minimap hud-panel${mapOpen ? " map-open" : ""}`}
          aria-label={mapOpen ? "Greenvalley world map" : "Greenvalley minimap"}
        >
        <svg
          viewBox={`${-WORLD_HALF} ${-WORLD_HALF} ${WORLD_HALF * 2} ${WORLD_HALF * 2}`}
          role="img"
          aria-label={`Your position: ${Math.round(player.x)}, ${Math.round(player.z)}`}
        >
          <MinimapStatic mapOpen={mapOpen} construction={view.civic?.construction} />
          <g
            transform={`translate(${player.x},${player.z}) rotate(${(-player.yaw * 180) / Math.PI}) scale(3)`}
          >
            <path
              d="M0 4 L-3 -3 L0 -1 L3 -3 Z"
              fill="#ffe2a3"
              stroke="#503d20"
              strokeWidth=".7"
            />
          </g>
        </svg>
        <span>N</span>
        <p>
          <MapPin size={12} />
          {districtAt(player.x, player.z)?.name ?? (player.z < -24 && player.z > -34
            ? "River crossing" : Math.abs(player.x) < 72 && Math.abs(player.z) < 72
              ? "Greenvalley village" : "Kingdom roads")}
        </p>
      </aside>
      )}
      {!locked && !player.seated && !settings && !inventoryOpen && !contextLost && !view.tradeTarget && (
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
        const inJail = view.civic?.zone === "jail";
        const crop = inJail ? undefined : nearbyCrop(player, view.civic?.crops ?? []);
        const cropAction = crop ? crop.stage === 3 ? `Harvest ${ITEM_DEFINITIONS[crop.crop].name}` : `${ITEM_DEFINITIONS[crop.crop].name} is growing` : null;
        const sparAction = championsArena?.player === "fighting" ? "Leave bout" : championsArena?.player === "queued" ? "Leave the queue" : championsArena && !player.seated && nearArenaSteward(player)
          ? vitals.hp <= ARENA_KNOCKDOWN_HP ? "Recover above 20 HP to fight" : "Ask Steward Talin to fight" : null;
        const door =
          inJail || activeNode || player.seated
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
            d.zone === (inJail ? "jail" : "village") &&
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
              : player.grounded && findSeat(player.x, player.y, player.z)
                ? "Sit"
                : null;
        const prompt = player.seated ? "Stand up" : sparAction ?? cropAction ?? action;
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
            {(!crop || crop.stage === 3 || player.seated || sparAction) && <kbd>E</kbd>} {prompt}
          </div>
        ) : null;
      })()}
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
            view.matchResult.status === "winner"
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
              {view.matchResult.status === "winner" ? (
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
              connection.setEquipment(slot, itemInstanceId);
            },
            onConsume: (stackId) => {
              connection.consumeItem(stackId);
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
      <button className="sr-only" onClick={() => setSettings(true)}>
        <Maximize />
        Open game settings
      </button>
    </main>
  );
}
