import { Suspense, useEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { Group } from "three";
import { Heart, Shield, Sparkles, Swords, Timer, Wind } from "lucide-react";
import {
  ABILITY_DEFINITIONS,
  ARENA_BOUNDS,
  ARENA_HZ,
  isShield,
  type AbilityId,
  type ArenaControlInput,
  type ArenaFighterState,
  type Preferences,
} from "@clash/shared";
import type { ArenaSnapshot } from "@clash/shared/multiplayer";
import type { RealmConnection } from "../network/connection";
import Avatar, { type AnimationName } from "./Avatar";

function fighterAnimation(fighter: ArenaFighterState): AnimationName {
  if (fighter.phase === "ko") return "KO";
  if (fighter.phase === "victory") return "Victory";
  if (fighter.phase === "hit" || fighter.phase === "guard_break") return "Hit";
  if (fighter.phase === "block" || fighter.blocking) return "Block";
  if (fighter.phase === "dodge" || fighter.moveId === "dodge") return "Dodge";
  if (
    fighter.phase === "startup" ||
    fighter.phase === "active" ||
    fighter.phase === "recovery"
  ) {
    return fighter.moveId === "kick" || fighter.moveId === "combo_kick"
      ? "Kick"
      : "Punch";
  }
  if (fighter.phase === "jump" || !fighter.grounded) return "Jump";
  if (fighter.phase === "move") return "Run";
  return "Idle";
}

function ArenaCamera({
  fighterA,
  fighterB,
  reducedMotion,
  hitFlash,
}: {
  fighterA: ArenaFighterState;
  fighterB: ArenaFighterState;
  reducedMotion: boolean;
  hitFlash: boolean;
}) {
  const { camera } = useThree();
  const shakeRef = useRef(0);
  useEffect(() => {
    if (hitFlash && !reducedMotion) {
      shakeRef.current = 0.14;
    }
  }, [hitFlash, reducedMotion]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const midX = (fighterA.x + fighterB.x) * 0.5;
    const dist = Math.abs(fighterA.x - fighterB.x);
    const targetZ = Math.max(6.8, Math.min(12.5, 5.6 + dist * 0.58));
    const targetY =
      2.15 + Math.max(fighterA.y, fighterB.y) * 0.35 + dist * 0.04;
    const rate = reducedMotion ? 1 : 1 - Math.exp(-dt * 12);
    shakeRef.current = Math.max(0, shakeRef.current - dt * 0.6);
    const shakeX =
      !reducedMotion && shakeRef.current > 0
        ? (Math.random() - 0.5) * shakeRef.current
        : 0;
    const shakeY =
      !reducedMotion && shakeRef.current > 0
        ? (Math.random() - 0.5) * shakeRef.current
        : 0;

    camera.position.x += (midX - camera.position.x) * rate + shakeX;
    camera.position.y += (targetY - camera.position.y) * rate + shakeY;
    camera.position.z += (targetZ - camera.position.z) * rate;
    camera.lookAt(midX, 1.25 + Math.max(fighterA.y, fighterB.y) * 0.25, 0);
  });
  return null;
}

function ArenaFighter({
  fighter,
  reducedMotion,
}: {
  fighter: ArenaFighterState;
  reducedMotion: boolean;
}) {
  const groupRef = useRef<Group>(null);
  useFrame((_, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const rate = reducedMotion ? 1 : 1 - Math.exp(-Math.min(delta, 0.05) * 24);
    g.position.x += (fighter.x - g.position.x) * rate;
    g.position.y += (fighter.y - g.position.y) * rate;
    g.position.z = 0;
    // Facing +1 looks right (+X -> yaw = PI/2), facing -1 looks left (-X -> yaw = -PI/2)
    const targetYaw = fighter.facing === 1 ? Math.PI / 2 : -Math.PI / 2;
    g.rotation.y = targetYaw;
  });

  return (
    <group ref={groupRef} position={[fighter.x, fighter.y, 0]}>
      <Avatar
        appearance={fighter.appearance}
        equipment={fighter.equipment}
        animation={fighterAnimation(fighter)}
        animated={!reducedMotion}
        shieldStamina={fighter.stamina}
        reducedMotion={reducedMotion}
      />
      {fighter.invulnerable && (
        <mesh position={[0, 1.0, 0]}>
          <cylinderGeometry args={[0.55, 0.55, 1.9, 18, 1, true]} />
          <meshStandardMaterial
            color="#6fd8ff"
            emissive="#6fd8ff"
            emissiveIntensity={0.6}
            transparent
            opacity={0.22}
          />
        </mesh>
      )}
      {fighter.blocking && !isShield(fighter.equipment.offhand) && (
        <mesh position={[fighter.facing * 0.42, 1.15, 0]}>
          <boxGeometry args={[0.12, 1.2, 0.85]} />
          <meshStandardMaterial
            color="#ffd166"
            emissive="#ff9f1c"
            emissiveIntensity={0.45}
            transparent
            opacity={0.38}
          />
        </mesh>
      )}
    </group>
  );
}

function ArenaStage() {
  return (
    <group>
      <ambientLight intensity={0.75} />
      <directionalLight
        castShadow
        position={[8, 14, 10]}
        intensity={1.45}
        shadow-mapSize={[1024, 1024]}
      />
      <pointLight position={[-6.5, 3.4, -2.4]} intensity={2.2} color="#ff8a2a" />
      <pointLight position={[6.5, 3.4, -2.4]} intensity={2.2} color="#ff8a2a" />

      {/* Bounded stone fighting platform */}
      <mesh receiveShadow position={[0, -0.25, 0]}>
        <boxGeometry args={[ARENA_BOUNDS * 2 + 2.4, 0.5, 4.6]} />
        <meshStandardMaterial color="#4b463d" roughness={0.85} />
      </mesh>
      <mesh receiveShadow position={[0, 0.005, 0]}>
        <boxGeometry args={[ARENA_BOUNDS * 2, 0.02, 2.2]} />
        <meshStandardMaterial color="#6e6556" roughness={0.78} />
      </mesh>

      {/* Left and right arena boundary pillars */}
      {[-ARENA_BOUNDS - 0.35, ARENA_BOUNDS + 0.35].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh castShadow receiveShadow position={[0, 1.4, -1.1]}>
            <boxGeometry args={[0.55, 2.8, 0.55]} />
            <meshStandardMaterial color="#35312b" roughness={0.8} />
          </mesh>
          <mesh position={[0, 2.95, -1.1]}>
            <sphereGeometry args={[0.2, 12, 12]} />
            <meshStandardMaterial
              color="#ffb703"
              emissive="#fb8500"
              emissiveIntensity={1.6}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export default function ArenaView({
  arena,
  connection,
  userId,
  preferences,
}: {
  arena: ArenaSnapshot;
  connection: RealmConnection;
  userId: string;
  preferences: Preferences;
}) {
  const keysRef = useRef({
    left: false,
    right: false,
    jump: false,
    punch: false,
    kick: false,
    block: false,
    dodge: false,
  });
  const latchRef = useRef<{
    jump: boolean;
    punch: boolean;
    kick: boolean;
    dodge: boolean;
    abilityId: AbilityId | null;
  }>({
    jump: false,
    punch: false,
    kick: false,
    dodge: false,
    abilityId: null,
  });

  useEffect(() => {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      )
        return;
      switch (event.code) {
        case "KeyA":
        case "ArrowLeft":
          keysRef.current.left = true;
          break;
        case "KeyD":
        case "ArrowRight":
          keysRef.current.right = true;
          break;
        case "KeyW":
        case "Space":
        case "ArrowUp":
          keysRef.current.jump = true;
          if (!event.repeat) latchRef.current.jump = true;
          break;
        case "KeyJ":
          keysRef.current.punch = true;
          if (!event.repeat) latchRef.current.punch = true;
          break;
        case "KeyK":
        case "KeyZ":
          keysRef.current.kick = true;
          if (!event.repeat) latchRef.current.kick = true;
          break;
        case "KeyX":
          // Weapon special: available only if a weapon is equipped
          if (
            arena.state.fighters.find((f) => f.userId === userId)?.equipment
              .weapon
          ) {
            keysRef.current.punch = true;
            keysRef.current.kick = true;
            if (!event.repeat) {
              latchRef.current.punch = true;
              latchRef.current.kick = true;
            }
          }
          break;
        case "KeyC":
          // Shield special: available only if an offhand shield is equipped
          if (
            arena.state.fighters.find((f) => f.userId === userId)?.equipment
              .offhand
          ) {
            keysRef.current.block = true;
          }
          break;
        case "KeyV":
          // Gear/Crystal surge: available if crystal sword or armor is equipped
          {
            const eq = arena.state.fighters.find((f) => f.userId === userId)
              ?.equipment;
            if (
              eq &&
              (eq.weapon === "gem_sword" || eq.chest !== null || eq.helmet !== null)
            ) {
              keysRef.current.dodge = true;
              if (!event.repeat) latchRef.current.dodge = true;
            }
          }
          break;
        case "KeyL":
        case "KeyF":
          keysRef.current.block = true;
          break;
        case "ShiftLeft":
        case "ShiftRight":
        case "AltLeft":
          keysRef.current.dodge = true;
          if (!event.repeat) latchRef.current.dodge = true;
          break;
        case "KeyQ":
          if (!event.repeat) {
            const self = arena.state.fighters.find((f) => f.userId === userId);
            if (self?.slotQ) latchRef.current.abilityId = self.slotQ;
          }
          break;
        case "KeyR":
          if (!event.repeat) {
            const self = arena.state.fighters.find((f) => f.userId === userId);
            if (self?.slotR) latchRef.current.abilityId = self.slotR;
          }
          break;
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      switch (event.code) {
        case "KeyA":
        case "ArrowLeft":
          keysRef.current.left = false;
          break;
        case "KeyD":
        case "ArrowRight":
          keysRef.current.right = false;
          break;
        case "KeyW":
        case "Space":
        case "ArrowUp":
          keysRef.current.jump = false;
          break;
        case "KeyJ":
          keysRef.current.punch = false;
          break;
        case "KeyK":
        case "KeyZ":
          keysRef.current.kick = false;
          break;
        case "KeyX":
          keysRef.current.punch = false;
          keysRef.current.kick = false;
          break;
        case "KeyC":
        case "KeyL":
        case "KeyF":
          keysRef.current.block = false;
          break;
        case "KeyV":
        case "ShiftLeft":
        case "ShiftRight":
        case "AltLeft":
          keysRef.current.dodge = false;
          break;
      }
    };
    const onMouseDown = (event: MouseEvent) => {
      if (event.target instanceof HTMLButtonElement) return;
      if (event.button === 0) {
        keysRef.current.punch = true;
        latchRef.current.punch = true;
      } else if (event.button === 2) {
        keysRef.current.block = true;
      }
    };
    const onMouseUp = (event: MouseEvent) => {
      if (event.button === 0) keysRef.current.punch = false;
      else if (event.button === 2) keysRef.current.block = false;
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, [arena.state.fighters, userId]);

  useEffect(() => {
    const interval = setInterval(() => {
      const k = keysRef.current;
      const l = latchRef.current;
      const horizontalAxis =
        k.left === k.right ? 0 : k.left ? -1 : 1;
      const input: ArenaControlInput = {
        horizontalAxis,
        jump: k.jump || l.jump,
        punch: k.punch || l.punch,
        kick: k.kick || l.kick,
        block: k.block,
        dodge: k.dodge || l.dodge,
        ...(l.abilityId ? { abilityId: l.abilityId } : {}),
      };
      l.jump = false;
      l.punch = false;
      l.kick = false;
      l.dodge = false;
      l.abilityId = null;
      connection.sendArenaInput(arena.duelId, input);
    }, Math.round(1000 / ARENA_HZ));
    return () => clearInterval(interval);
  }, [arena.duelId, connection]);

  const { state } = arena;
  const [fighterA, fighterB] = state.fighters;
  const selfFighter = fighterA.userId === userId ? fighterA : fighterB;
  const oppFighter = fighterA.userId === userId ? fighterB : fighterA;
  const secondsRemaining = Math.ceil(state.remainingFrames / ARENA_HZ);
  const lastHit = state.lastHits[state.lastHits.length - 1] ?? null;

  const renderFighterHud = (f: ArenaFighterState, side: "left" | "right") => (
    <div
      className="hud-panel"
      data-fighter-hud={side}
      data-fighter-id={f.userId}
      style={{
        minWidth: 280,
        padding: "12px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
        }}
      >
        <strong>
          {f.username} {f.userId === userId ? "(YOU)" : ""}
        </strong>
        <span style={{ fontSize: 12, opacity: 0.82 }}>
          ATK {f.stats.attack} · DEF {f.stats.defense}
        </span>
      </div>
      <div
        className="stat-bar health"
        role="meter"
        aria-label={`${f.username} Health`}
        aria-valuenow={f.hp}
        aria-valuemin={0}
        aria-valuemax={f.maxHp}
      >
        <span style={{ width: `${(f.hp / f.maxHp) * 100}%` }} />
        <label>
          <Heart size={10} />
          {f.hp} / {f.maxHp}
        </label>
      </div>
      <div
        className="stat-bar stamina"
        role="meter"
        aria-label={`${f.username} Stamina`}
        aria-valuenow={Math.round(f.stamina)}
        aria-valuemin={0}
        aria-valuemax={f.maxStamina}
      >
        <span style={{ width: `${(f.stamina / f.maxStamina) * 100}%` }} />
        <label>
          <Wind size={10} />
          {Math.round(f.stamina)} / {f.maxStamina}
        </label>
      </div>
      <div
        className="stat-bar energy"
        role="meter"
        aria-label={`${f.username} Energy`}
        aria-valuenow={f.energy}
        aria-valuemin={0}
        aria-valuemax={f.maxEnergy}
      >
        <span
          style={{
            width: `${(f.energy / f.maxEnergy) * 100}%`,
            background: "#4c86b8",
          }}
        />
        <label>
          <Sparkles size={9} />
          {f.energy} / {f.maxEnergy}
        </label>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 11,
          letterSpacing: "0.05em",
          textTransform: "uppercase",
          color: "#ffe2a3",
        }}
      >
        <span>
          STATE: {f.moveId.toUpperCase()} ({f.phase.toUpperCase()})
        </span>
        {f.comboHits > 0 && <span>COMBO ×{f.comboHits}</span>}
        {(f.statuses ?? []).map((s) => (
          <span
            key={s.kind}
            style={{
              color:
                s.kind === "burn"
                  ? "#ff752f"
                  : s.kind === "slow"
                    ? "#72d6ff"
                    : "#ffd166",
              fontWeight: 700,
            }}
          >
            {s.kind.toUpperCase()} ×{s.stacks}
          </span>
        ))}
        {!f.connected && <span style={{ color: "#ff7a7a" }}>DISCONNECTED (10S GRACE)</span>}
      </div>
    </div>
  );

  return (
    <section
      className="arena-shell"
      aria-label="1v1 Combat Arena"
      data-arena-duel-id={arena.duelId}
      data-arena-frame={state.frame}
      data-self-hp={selfFighter.hp}
      data-opp-hp={oppFighter.hp}
      data-self-action={selfFighter.phase}
      style={{
        position: "relative",
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        background: "#161311",
      }}
    >
      <div
        className="arena-canvas"
        style={{ width: "100%", height: "100%" }}
        onMouseDown={(e) => {
          if (e.button === 0) latchRef.current.punch = true;
          if (e.button === 2) latchRef.current.kick = true;
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Canvas
          shadows
          camera={{ position: [0, 2.4, 9.2], fov: 46, near: 0.1, far: 120 }}
          aria-label="1v1 Side-View Fighting Arena"
        >
          <Suspense fallback={null}>
            <ArenaStage />
            <ArenaFighter
              fighter={fighterA}
              reducedMotion={preferences.reducedMotion}
            />
            <ArenaFighter
              fighter={fighterB}
              reducedMotion={preferences.reducedMotion}
            />
            <ArenaCamera
              fighterA={fighterA}
              fighterB={fighterB}
              reducedMotion={preferences.reducedMotion}
              hitFlash={state.lastHits.length > 0}
            />
          </Suspense>
        </Canvas>
      </div>

      {/* Top opposing fighter HUD */}
      <header
        style={{
          position: "absolute",
          top: 18,
          left: 24,
          right: 24,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 16,
          pointerEvents: "none",
        }}
      >
        {renderFighterHud(fighterA, "left")}
        <div
          className="hud-panel"
          role="timer"
          aria-label="Arena round timer"
          style={{
            padding: "10px 22px",
            textAlign: "center",
            minWidth: 160,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              fontSize: 24,
              fontWeight: 800,
              color: state.suddenDeath ? "#ff6b6b" : "#ffe2a3",
            }}
          >
            <Timer size={20} />
            {secondsRemaining}s
          </div>
          <small
            style={{
              display: "block",
              fontSize: 11,
              letterSpacing: "0.08em",
              color: state.suddenDeath ? "#ff8787" : "#d8c8a8",
            }}
          >
            {state.suddenDeath
              ? "SUDDEN DEATH · +50% DMG"
              : "1V1 ARENA DUEL · 60 HZ"}
          </small>
        </div>
        {renderFighterHud(fighterB, "right")}
      </header>

      {/* Center combat callout for hits, blocks, dodges, guard breaks */}
      {lastHit && (
        <div
          role="status"
          style={{
            position: "absolute",
            top: 128,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "6px 16px",
            borderRadius: 999,
            background: "rgba(20,16,12,0.88)",
            border: "1px solid rgba(255,183,3,0.65)",
            color: "#ffe2a3",
            fontWeight: 700,
            fontSize: 13,
            pointerEvents: "none",
          }}
        >
          {lastHit.guardBroken
            ? "GUARD BREAK! (STUNNED)"
            : lastHit.blocked
              ? "BLOCKED (0 DMG)"
              : `${lastHit.moveId.toUpperCase()} HIT · -${lastHit.damage} HP`}
        </div>
      )}

      {/* Bottom arena control strip + quick action buttons for accessibility */}
      <footer
        style={{
          position: "absolute",
          bottom: 20,
          left: "50%",
          transform: "translateX(-50%)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              latchRef.current.punch = true;
            }}
          >
            <Swords size={15} /> Punch (J)
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              latchRef.current.kick = true;
            }}
          >
            Kick (K)
          </button>
          <button
            type="button"
            className="button button-quiet"
            onMouseDown={() => {
              keysRef.current.block = true;
            }}
            onMouseUp={() => {
              keysRef.current.block = false;
            }}
            onMouseLeave={() => {
              keysRef.current.block = false;
            }}
          >
            <Shield size={15} /> Hold Block (L)
          </button>
          <button
            type="button"
            className="button button-quiet"
            onClick={() => {
              latchRef.current.dodge = true;
            }}
          >
            Dodge (Shift)
          </button>
          {([
            ["Q", selfFighter.slotQ],
            ["R", selfFighter.slotR],
          ] as const).map(([slotKey, abId]) => {
            if (!abId) return null;
            const def = ABILITY_DEFINITIONS[abId];
            const readyFrame = selfFighter.cooldowns?.[abId] ?? 0;
            const cdSeconds = Math.max(
              0,
              Math.ceil((readyFrame - state.frame) / ARENA_HZ),
            );
            const canCast =
              cdSeconds === 0 &&
              selfFighter.energy >= def.energyCost &&
              selfFighter.stunFrames === 0;
            return (
              <button
                key={slotKey}
                type="button"
                className="button button-secondary"
                disabled={!canCast}
                onClick={() => {
                  latchRef.current.abilityId = abId;
                }}
              >
                <Sparkles size={14} /> {def.name} ({slotKey}) ·{" "}
                {cdSeconds > 0 ? `${cdSeconds}s` : `${def.energyCost} EN`}
              </button>
            );
          })}
        </div>
        <div className="control-strip hud-panel">
          <span>
            <kbd>A / D</kbd>Move
          </span>
          <span>
            <kbd>W / Space</kbd>Jump
          </span>
          <span>
            <kbd>LMB / J</kbd>Attack
          </span>
          <span>
            <kbd>RMB / L</kbd>Block
          </span>
          <span>
            <kbd>Z</kbd>Kick (Ready)
          </span>
          <span>
            <kbd>X</kbd>Weapon Slash (
            {arena.state.fighters.find((f) => f.userId === userId)?.equipment
              .weapon
              ? "Ready"
              : "Locked"}
            )
          </span>
          <span>
            <kbd>C</kbd>Shield Guard (
            {arena.state.fighters.find((f) => f.userId === userId)?.equipment
              .offhand
              ? "Ready"
              : "Locked"}
            )
          </span>
          <span>
            <kbd>V</kbd>Gear Surge (
            {(() => {
              const eq = arena.state.fighters.find((f) => f.userId === userId)
                ?.equipment;
              return eq &&
                (eq.weapon === "gem_sword" ||
                  eq.chest !== null ||
                  eq.helmet !== null)
                ? "Ready"
                : "Locked";
            })()}
            )
          </span>
        </div>
      </footer>
    </section>
  );
}
