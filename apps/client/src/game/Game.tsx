import { Suspense, useCallback, useEffect, useState, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Compass,
  Footprints,
  Heart,
  MapPin,
  Maximize,
  Settings,
  Shield,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import { CONTENT_VERSION, HOUSES, MANIFEST } from "@clash/shared";
import { useSession } from "../session";
import { api, errorMessage } from "../api";
import { Modal, Notice, Spinner } from "../components/ui";
import { SettingsForm } from "../App";
import { WORLD_DT } from "@clash/shared/motion";
import { useRealm } from "../network/use-realm";
import RemotePlayers from "./RemotePlayers";
import World from "./World";
import Player, { type PlayerState } from "./Player";
import { useAmbience } from "./audio";
import { isDoorOpen, nearestDoor } from "./doors";
function SceneReady({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return null;
}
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
  return <ConnectedGame />;
}
function ConnectedGame() {
  const { profile } = useSession();
  const navigate = useNavigate();
  const { connection, view } = useRealm(profile!.id, "public");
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
    [locked, setLocked] = useState(false),
    [sound, setSound] = useState(false),
    [focusLost, setFocusLost] = useState(false),
    [contextLost, setContextLost] = useState(false);
  const [player, setPlayer] = useState<PlayerState>({
    y: 1.1,
    x: 0,
    z: 12,
    yaw: Math.PI,
    stamina: 100,
    grounded: true,
  });
  const onState = useCallback((next: PlayerState) => setPlayer(next), []);
  const onCapture = useCallback((next: boolean) => setLocked(next), []);
  const onReady = useCallback(() => setSceneReady(true), []);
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
      if (event.code === "Escape" && !settings && !document.pointerLockElement)
        setSettings(true);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [settings]);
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
  useAmbience(prefs.volume, sound && !focusLost);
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
  return (
    <main
      className="game-shell"
      aria-label="Greenvalley exploration"
      data-player-x={player.x}
      data-player-y={player.y}
      data-player-z={player.z}
      data-grounded={player.grounded}
      data-server-x={player.serverX}
      data-server-z={player.serverZ}
      data-pending-inputs={player.pendingInputs}
      data-network={view.status}
    >
      <h1 className="sr-only">Explore Greenvalley</h1>
      <div
        className="game-canvas"
        onClick={(event) => {
          if (!settings && !contextLost) {
            setSound(true);
            const canvas = event.currentTarget.querySelector("canvas");
            if (canvas && document.pointerLockElement !== canvas)
              void canvas.requestPointerLock().catch(() => {});
          }
        }}
      >
        <Canvas
          shadows="percentage"
          dpr={
            prefs.quality === "low"
              ? 1
              : [1, prefs.quality === "high" ? 1.75 : 1.25]
          }
          camera={{ position: [0, 4, 19], fov: 52, near: 0.1, far: 150 }}
          gl={{
            antialias: prefs.quality !== "low",
            powerPreference: "high-performance",
          }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener("webglcontextlost", (event) => {
              event.preventDefault();
              setSettings(false);
              setContextLost(true);
            });
          }}
          aria-label="Playable 3D fantasy village"
        >
          <Suspense fallback={null}>
            <Physics timeStep={WORLD_DT} updatePriority={-100} gravity={[0, -20, 0]}>
              <World quality={prefs.quality} />
              <SceneReady onReady={onReady} />
              <RemotePlayers
                players={view.players}
                connection={connection}
                labels={labels.current}
              />
              <Player
                connection={connection}
                appearance={profile!.appearance}
                preferences={prefs}
                blocked={
                  settings ||
                  focusLost ||
                  contextLost ||
                  view.status !== "connected"
                }
                onState={onState}
                onCapture={onCapture}
              />
            </Physics>
          </Suspense>
        </Canvas>
      </div>
      <div className="player-labels" aria-label="Nearby players">
        {view.players
          .filter((p) => p.id !== profile!.id)
          .map((p) => (
            <div
              className="player-nameplate"
              key={p.id}
              ref={(node) => {
                if (node) labels.current.set(p.id, node);
                else labels.current.delete(p.id);
              }}
            >
              {p.username}
              {!p.connected && " ? reconnecting"}
            </div>
          ))}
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
          <span className="hud-class">WAYFARER · PUBLIC EXPLORATION</span>
          <div
            className="stat-bar health"
            role="meter"
            aria-label="Health"
            aria-valuenow={100}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: "100%" }} />
            <label>
              <Heart size={10} />
              100 / 100
            </label>
          </div>
          <div
            className="stat-bar stamina"
            role="meter"
            aria-label="Stamina"
            aria-valuenow={Math.round(player.stamina)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: `${player.stamina}%` }} />
            <label>
              <Wind size={10} />
              {Math.round(player.stamina)} / 100
            </label>
          </div>
        </div>
      </div>
      <div className="world-location">
        <Compass size={20} />
        <span>
          GREENVALLEY<small>THE EMBER KINGDOM</small>
        </span>
      </div>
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
      <aside className="minimap hud-panel" aria-label="Greenvalley minimap">
        <svg
          viewBox="-48 -48 96 96"
          role="img"
          aria-label={`Your position: ${Math.round(player.x)}, ${Math.round(player.z)}`}
        >
          <rect x="-48" y="-48" width="96" height="96" fill="#71825c" />
          <path d="M-48 -29 H48" stroke="#79aaa3" strokeWidth="8" />
          <path d="M0 48 V-48" stroke="#b6a17c" strokeWidth="3" />
          {HOUSES.map((h) => (
            <rect
              key={h.id}
              x={h.x - 3}
              y={h.z - 3}
              width="6"
              height="6"
              fill="#534f3b"
            />
          ))}
          <circle cx="0" cy="-44" r="2.4" fill="#a1e2d8" />
          <g
            transform={`translate(${Math.max(-44, Math.min(44, player.x))},${Math.max(-44, Math.min(44, player.z))}) rotate(${(-player.yaw * 180) / Math.PI})`}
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
          {player.z < -35
            ? "Crystal overlook"
            : player.z < -20
              ? "The old bridge"
              : "Greenvalley village"}
        </p>
      </aside>
      {!locked && !settings && !contextLost && (
        <div className="capture-hint">
          <span className="mouse-symbol" />
          <strong>Click to look around</strong>
          <span>WASD to move · Esc to release camera</span>
        </div>
      )}
      {(() => {
        const door = nearestDoor(player.x, player.y, player.z);
        return door ? (
          <div
            role="status"
            style={{
              position: "absolute",
              left: "50%",
              bottom: "22%",
              transform: "translateX(-50%)",
              padding: "6px 14px",
              borderRadius: 8,
              background: "rgba(20,16,12,0.72)",
              color: "#fff",
              font: "600 14px system-ui, sans-serif",
              pointerEvents: "none",
            }}
          >
            <kbd>E</kbd> {isDoorOpen(door.index) ? "Close" : "Open"} door
          </div>
        ) : null;
      })()}
      <div className="game-bottom">
        <div className="world-note">
          <i className="status-dot" />A quiet beginning
          <small>Take the path north to the crystal overlook.</small>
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
            <kbd>E</kbd>Door
          </span>
          <span>
            <kbd>V</kbd>View
          </span>
        </div>
        <span className="solo-marker">
          <Footprints size={15} />
          {view.population} / 10 PLAYERS /{" "}
          {view.rtt === null ? "CONNECTING" : `${view.rtt} MS`}
        </span>
      </div>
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
