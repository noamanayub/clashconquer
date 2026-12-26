// TEMP screenshot harness (deleted after the graphics pass): World + Avatar without auth/network.
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import type { Group } from "three";
import { type Appearance, DEFAULT_APPEARANCE, DRINK_TIME_MS, EMPTY_EQUIPPED_ITEMS, EMPTY_PUBLIC_EQUIPMENT, NPC_ROSTER, isMonsterNpc, npcCombatProfile, type NpcState, type InventorySnapshot, type ItemId, INITIAL_VITALS, LEGENDARY_CHESTS, LEGENDARY_LOOT } from "@clash/shared";
import Intro, { type StoryClock } from "./game/intro/Intro";
import World from "./game/World";
import Vfx, { emitVfx } from "./game/Vfx";
import type { EffectName } from "./game/vfx-pool";
import Avatar, { type AnimationName } from "./game/Avatar";
import Jail from "./game/Jail";
import InventoryPanel from "./game/InventoryPanel";
import ResourceNodes from "./game/ResourceNodes";
import Residents from "./game/Residents";
import PrisonMap from "./game/PrisonMap";
import MonsterValley from "./game/MonsterValley";
import MonsterValleyMap from "./game/MonsterValleyMap";
import { WorldMap, WorldMinimap } from "./game/WorldMap";
import { MemoryRouter } from "react-router-dom";
import { Star } from "lucide-react";
import { Spinner } from "./components/ui";
import "./styles.css";
import type { RealmConnection } from "./network/connection";
import type { WorldSnapshot } from "@clash/shared/multiplayer";
import { combat } from "./game/doors";
import { FirstPersonArm } from "./game/FirstPersonArm";
import { applyFirstPersonUsing } from "./game/first-person-using";
import { poseFirstPersonArms } from "./game/first-person-swing";
import { usingKind } from "./game/using";
import { seated } from "./game/seats";
import { cinematicFor, drawInFront } from "./game/cinematic";
const quality = (new URLSearchParams(location.search).get("quality") ?? "high") as "low" | "medium" | "high";
function Cinema() { useFrame(({ gl, scene, camera }, delta) => cinematicFor(gl, quality).render(gl, scene, camera as import("three").PerspectiveCamera, delta), 1); return null; }
const q = new URLSearchParams(location.search),
  n = (k: string, d: number) => Number(q.get(k) ?? d),
  cam: [number, number, number] = [n("x", 0), n("y", 3), n("z", 19)],
  at: [number, number, number] = [n("tx", 0), n("ty", 1.2), n("tz", 12)];
/** &look=woman or &look=dark: another person than the default */
const LOOK: Appearance = q.has("look") ? { ...DEFAULT_APPEARANCE, skin: "deep", hair: "onyx", face: 2, ...(q.get("look") === "woman" ? { body: "woman", clothes: "kirtle" } : { clothes: "labourer" }) } : DEFAULT_APPEARANCE;
// `v` = forward speed in m/s: the avatar really travels, so velocity-driven motion shows up
let frames = 0;
const hud = document.body.appendChild(document.createElement("div"));
hud.style.cssText = "position:fixed;left:0;bottom:0;color:#fff;font:14px monospace;z-index:9;background:#000;max-width:1250px";
const warmed = () => { (window as unknown as { __ready: boolean }).__ready = true; };
function Warm({ on }: { on: () => void }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => { gl.debug.checkShaderErrors = false; if (!q.has("raw")) gl.setRenderTarget(cinematicFor(gl, quality).scene); void gl.compileAsync(scene, camera).then(on, on); gl.setRenderTarget(null); }, [gl, scene, camera, on]);
  return null;
}
function VfxLoop() {
  const last = useRef(0);
  useFrame(() => {
    const now = performance.now();
    if (q.has("swing")) { const t = now % 1100; combat.attackHand = "weapon"; if (combat.attack < now - t - 5) combat.attack = now - t; }
    if (now - last.current < 60) return;
    last.current = now;
    (q.get("vfx") ?? "").split(",").filter(Boolean).forEach((name, i) => {
      if (["hit", "spell", "land"].includes(name) && now % 700 > 70) return;
      emitVfx(name as EffectName, -3 + i * 1.3, name === "land" || name === "step" ? 0.05 : 1, 10, 0, 0.4, 1, name === "spell" ? "#9f7bff" : name === "trail" ? "#82cfff" : undefined);
    });
  }, -9);
  return <Vfx />;
}
const clock = q.has("minute") ? ({ latest: { civic: { settlement: { minute: n("minute", 720) } } } } as unknown as RealmConnection) : undefined;
function Mover() {
  const g = useRef<Group>(null),
    ry = n("ry", 0.5),
    v = n("v", 0);
  // `live`: a script plays the moves through window.__combat and window.__anim (see scratch script)
  const [live, setLive] = useState((q.get("a") ?? "Idle") as AnimationName);
  const speed = useRef(v), pace = useRef(0);
  useEffect(() => { Object.assign(window, { __combat: combat, __anim: (a: AnimationName, s = 0) => { setLive(a); speed.current = s; pace.current = 0; } }); }, []);
  useFrame(() => {
    if (!q.has("action") || q.has("live")) return;
    const action = q.get("action"), now = performance.now();
    combat.attackHand = q.get("hand") === "left" ? "offhand" : "weapon";
    combat.attack = action === "attack" ? now - n("time", 0.23) * 1000 : -10000;
    combat.drink = action === "drink" ? now - n("time", 0.75) * 1000 : -10000;
    combat.defend = action === "block";
  }, -10);
  useFrame(() => { if (frozen.item) { combat.using = frozen.item; combat.drink = performance.now() - frozen.u * DRINK_TIME_MS; } else if (!q.has("action")) combat.drink = -10000; }, -9);
  useFrame(({ camera }, dt) => {
    if (!g.current) return;
    const rows: string[] = [];
    g.current.traverse((o) => {
      if ((o as { isBone?: boolean }).isBone) rows.push(o.rotation.x.toFixed(2) + "/" + o.rotation.z.toFixed(2));
    });
    frames++;
    hud.textContent = `f${frames} dt${dt.toFixed(3)} ` + rows.join(" ");
    if (!speed.current) return;
    pace.current += dt;
    // a dodge travels as in stepMotion
    const d = (live === "Dodge" ? speed.current * (0.36 + 0.36 * Math.max(0, 1 - pace.current / 0.64)) : speed.current) * Math.min(dt, 0.05);
    g.current.position.x += Math.sin(ry) * d;
    g.current.position.z += Math.cos(ry) * d;
    camera.position.x += Math.sin(ry) * d;
    camera.position.z += Math.cos(ry) * d;
  });
  return (
    <group ref={g} position={[n("px", 0), 0, n("pz", 12)]} rotation={[0, ry, 0]}>
      <Avatar reaching={q.has("action")} appearance={DEFAULT_APPEARANCE} animation={live} reducedMotion={q.has("reduced")} equipment={q.has("hand") ? { ...EMPTY_PUBLIC_EQUIPMENT, weapon: (q.get("weapon") ?? "sword") as ItemId || null, back: (q.get("back") || null) as ItemId | null, offhand: q.has("off") ? (q.get("off") || null) as ItemId : q.get("action") === "drink" ? "healing_potion" : q.get("hand") === "left" ? "sword" : "iron_shield" } : undefined} />
    </group>
  );
}
function CombatPreview() {
  const preview = useMemo(() => {
    const npcs = ["watch-lyra", "watch-rowan", "jail-guard-courtyard-1", "jail-guard-courtyard-2", "chamber-brawler-3"].map((id, i): NpcState => {
      const def = NPC_ROSTER.find((npc) => npc.id === id)!;
      return { ...def, x: (i - 2) * 3, z: 10, health: def.hp, respawnAt: null, facing: n("face", 0) * i, activity: "Fighting back", friend: false, attackAgreed: false, tier: i === 3 ? 3 : 1 };
    });
    return { npcs, connection: { latest: { serverTime: 0, civic: { npcs } } as WorldSnapshot, frames: [], userId: "preview", npcById: (id: string) => npcs.find((npc) => npc.id === id) } as unknown as RealmConnection };
  }, []);
  useFrame(() => {
    if (q.has("fall")) for (const npc of preview.npcs) npc.health = performance.now() % 6000 > 2500 ? 0 : 50;
    if (q.has("drinking")) for (const npc of preview.npcs) npc.arenaActivity = performance.now() % 2000 < 1450 ? "drinking" : "waiting";
    const now = q.has("phase") ? n("phase", 300) : performance.now() % 3500;
    preview.connection.latest!.serverTime = now;
    for (const npc of preview.npcs) {
      const profile = npcCombatProfile(npc)!;
      const releasedAt = profile.windupMs, impactAt = releasedAt + (profile.projectileSpeed ? 4000 / profile.projectileSpeed : 0);
      npc.attack = { sequence: 1, abilityId: profile.id, targetId: "preview", startedAt: 0, releasedAt, impactAt, finishedAt: now >= impactAt ? impactAt : null, outcome: now >= impactAt ? "hit" : "pending", from: { x: npc.x, y: 1.5, z: 10 }, to: { x: npc.x, y: 1.1, z: profile.projectileSpeed ? 14 : 12 } };
    }
  }, -100);
  return <>
    <color attach="background" args={["#4b5b62"]} /><hemisphereLight intensity={2} /><directionalLight position={[8, 10, 15]} intensity={2} />
    <mesh rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[80, 80]} /><meshStandardMaterial color="#79796b" /></mesh>
    <Residents connection={preview.connection} npcs={preview.npcs} labels={new Map()} />
  </>;
}
function WorldResidents({ valley = false }) {
  const { npcs, connection } = useMemo(() => {
    const npcs = NPC_ROSTER.filter((npc) => !npc.id.startsWith("jail") && isMonsterNpc(npc) === valley).map((def): NpcState => ({ ...def, health: def.hp, respawnAt: null, facing: 0, activity: "", friend: false, attackAgreed: false }));
    return { npcs, connection: { latest: { serverTime: 0, civic: { npcs } } as unknown as WorldSnapshot, frames: [], userId: "preview", npcById: (id: string) => npcs.find((npc) => npc.id === id) } as unknown as RealmConnection };
  }, [valley]);
  return <Residents connection={connection} npcs={npcs} labels={new Map()} />;
}
function MapPreview() {
  const [expanded, setExpanded] = useState(false);
  const inventory: InventorySnapshot = { containerId: "preview", scope: "PUBLIC", scopeId: "public", revision: 0, capacity: 10, locked: false, equipment: EMPTY_EQUIPPED_ITEMS, publicEquipment: EMPTY_PUBLIC_EQUIPMENT, stats: { attack: 10, defense: 0 }, items: [{ id: "exit", slot: 0, definitionId: "key_exit", quantity: 1 }, { id: "treasure", slot: 1, definitionId: "treasure_key", quantity: 2 }] };
  return <div style={{ width: "100vw", height: "100vh", background: "#1d2b23" }}><PrisonMap inventory={inventory} expanded={expanded} onToggle={() => setExpanded((open) => !open)} player={{ x: 0, z: 65, yaw: Math.PI }} civic={{ zone: "jail", stars: 1, concealedUntil: 0, npcs: [], friends: [], attackTargets: [], friendshipOffers: [], hold: null, unlockedJailDoors: ["door-cell"], lootedJailChests: [] }} /></div>;
}
/** scene=atlas shows the Greenvalley map, &valley the Monster Valley one; px and pz place the player */
function AtlasPreview() {
  const [open, setOpen] = useState(!q.has("closed"));
  const player = { x: n("px", 0), z: n("pz", 12), yaw: n("ry", 0) }, toggle = () => setOpen((was) => !was);
  const npcs = NPC_ROSTER.map((def): NpcState => ({ ...def, health: def.hp, respawnAt: null, facing: 0, activity: "", friend: false, attackAgreed: false }));
  const world = { player, waypoint: null, route: null, routePending: false };
  return <div className="game-shell">{q.has("valley")
    ? <MonsterValleyMap civic={{ npcs } as unknown as Parameters<typeof MonsterValleyMap>[0]["civic"]} player={player} expanded={open} onToggle={toggle} />
    : <><WorldMinimap {...world} onOpen={toggle} onClear={() => {}} />{open && <WorldMap {...world} onClose={toggle} onWaypoint={() => {}} />}</>}</div>;
}
function InventoryPreview() {
  const items: InventorySnapshot["items"] = ["sword", "fire_sword", "lightning_sword", "fire_shield", "lightning_shield", "healing_potion", "blackglass_bread", "blackglass_stew", "poison_potion", "fire_potion", "lightning_potion", "fire_stone", "lightning_stone", "venom_stone"].map((definitionId, slot) => ({ id: `preview-${slot}`, definitionId: definitionId as ItemId, slot, quantity: 1 }));
  return <InventoryPanel inventory={{containerId:"preview",scope:"PUBLIC",scopeId:"public",revision:0,capacity:24,locked:false,items,equipment:EMPTY_EQUIPPED_ITEMS,publicEquipment:EMPTY_PUBLIC_EQUIPMENT,stats:{attack:10,defense:0}}} vitals={INITIAL_VITALS} pending={false} actions={{onMove:()=>{},onEquip:()=>{},onConsume:()=>{},onCraft:()=>{}}} />;
}
// first-person hands as in Player: `r` and `l` name the held items (empty = bare), pose `block` raises the shield; window.__hold(r, l, pose) swaps them without a reload; window.__use(item, u) freezes a drink or a meal part way, in both views (null ends it)
if (q.has("seat")) seated.current = { x: 0, z: 0, yaw: 0, top: 0.45, base: 0 };
const frozen = { item: null as ItemId | null, u: 0 };
Object.assign(window, { __use: (item: ItemId | null, u = 0) => { Object.assign(frozen, { item, u }); } });
function Hands() {
  const all = useRef<Group>(null), right = useRef<Group>(null), left = useRef<Group>(null);
  const [[r, l, pose], hold] = useState([q.get("r") ?? "sword", q.get("l") ?? "iron_shield", q.get("pose") ?? ""] as [ItemId, ItemId, string]);
  useEffect(() => { Object.assign(window, { __hold: (...next: [ItemId, ItemId, string]) => hold(next) }); }, []);
  useEffect(() => { if (all.current) drawInFront(all.current); }, [r, l]);
  useFrame(() => {
    const block = pose === "block" ? 1 : 0;
    if (r) { right.current?.position.set(0.26, -0.22, -0.62); right.current?.rotation.set(-0.37, 0.19, 0.15); }
    else { right.current?.position.set(0.24, -0.235, -0.58); right.current?.rotation.set(-0.1, 0.2, 0.15); }
    if (l) { left.current?.position.set(-0.26 + block * 0.05, -0.23 + block * 0.09, -0.62 - block * 0.025); left.current?.rotation.set(-0.31 + block * 0.23, -0.22 + block * 0.46, -0.15); }
    else { left.current?.position.set(-0.24, -0.235, -0.58); left.current?.rotation.set(-0.1, -0.2, -0.15); }
    if (q.has("live") && right.current && left.current) poseFirstPersonArms(right.current, left.current, { ...EMPTY_PUBLIC_EQUIPMENT, weapon: r || null, offhand: l || null }, false, performance.now(), q.has("reduced"));
    if (frozen.item && left.current && right.current) applyFirstPersonUsing(left.current, right.current, usingKind(frozen.item), frozen.u, frozen.item !== l, !!r, q.has("reduced"));
  }, -8);
  useFrame(({ camera }) => { all.current?.position.copy(camera.position); all.current?.quaternion.copy(camera.quaternion); });
  return <group ref={all}><FirstPersonArm armRef={right} side={1} appearance={LOOK} equipment={{ ...EMPTY_PUBLIC_EQUIPMENT, outfit: (q.get("outfit") ?? null) as ItemId | null }} item={r || null} reducedMotion /><FirstPersonArm armRef={left} side={-1} appearance={LOOK} equipment={{ ...EMPTY_PUBLIC_EQUIPMENT, outfit: (q.get("outfit") ?? null) as ItemId | null }} item={l || null} reducedMotion /></group>;
}
const storyClock: StoryClock = { time: n("t", 0), hold: q.has("hold") };
Object.assign(window, { __intro: storyClock });
function HudPreview() {
  const bar = (kind: string, value: number, color?: string) => <div className={`stat-bar ${kind}`}><span style={{ width: `${value}%`, background: color }} /><label>{value} / 100</label></div>;
  return <div className="game-shell">{q.has("loading") ? <Spinner label="Raising the village and lighting the lanterns…" /> : <>
    <div className="game-profile hud-panel"><div className="hud-portrait" /><div><strong>Preview</strong><span className="world-wallet">120 Shadow</span><span className="hud-class">LV 3 (240 XP) · DMG 10 + 4 (14) · DEF 6 · BAG 8/24</span>{bar("health", 72)}{bar("stamina", 88)}{bar("energy", 60, "#4c86b8")}{bar("xp", 40, "#8d6be0")}</div></div>
    <aside className="civic-reputation hud-panel"><span className="civic-stars">{Array.from({ length: 5 }, (_, i) => <Star key={i} size={17} className={i < 3 ? "active" : ""} />)}</span><strong>3★ WANTED · 11 Kills</strong><small>3★: Powerful Guards hunt you! High bounty (20 kills for 4★)</small></aside></>}
  </div>;
}
createRoot(document.getElementById("root")!).render(
  q.get("scene") === "intro" ? <Intro appearance={LOOK} quality={quality} volume={n("volume", 0)} reducedMotion={q.has("reduced")} clock={storyClock} onDone={() => { document.title = "story done"; }} /> : q.get("scene") === "hud" ? <MemoryRouter><HudPreview /></MemoryRouter> : q.get("scene") === "inventory" ? <InventoryPreview /> : q.get("scene") === "map" ? <MapPreview /> : q.get("scene") === "atlas" ? <AtlasPreview /> : <Canvas
    shadows
    dpr={1}
    camera={{ position: cam, fov: n("fov", 52), near: 0.1, far: 540 }}
    onCreated={({ camera, scene, gl }) => {
      camera.lookAt(...at);
      Object.assign(window, { __scene: scene, __gl: gl, __camera: camera, __cam: (x: number, y: number, z: number, tx: number, ty: number, tz: number) => { camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); } });
    }}
  >
    <Suspense fallback={null}>
      <Physics paused>
        {q.get("scene") === "npc" ? <CombatPreview /> : <>{q.get("scene") === "valley" ? <><MonsterValley quality={quality} reducedMotion={q.has("reduced")} />{q.has("npcs") && <WorldResidents valley />}</> : q.get("scene") === "jail" ? <Jail unlockedDoors={q.get("open")?.split(",") ?? []} /> : q.get("scene") === "reliquary" ? <><color attach="background" args={["#313b43"]} /><hemisphereLight intensity={2} /><directionalLight position={[3,8,8]} intensity={2} /><ResourceNodes activeNodeId={null} nodes={[{...LEGENDARY_CHESTS[0],x:0,z:0,definitionId:"fire_stone",quantity:6,kind:"chest",legendary:true,loot:LEGENDARY_LOOT,available:!q.has("opened"),opened:q.has("opened"),respawnAt:null}]} /></> : q.get("scene") === "hands" ? <><color attach="background" args={["#465b5f"]} /><hemisphereLight intensity={2} /><directionalLight position={[3, 8, 8]} intensity={2} />{q.has("floor") && <><mesh rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[60, 60]} /><meshStandardMaterial color="#77705f" /></mesh><gridHelper args={[60, 120, "#333333", "#5c574a"]} position-y={0.001} /></>}</> : <><World quality={quality} connection={clock} />{q.has("npcs") && <WorldResidents />}</>}<Mover /><Warm on={warmed} />{!q.has("raw") && <Cinema />}{q.has("fp") && <Hands />}<VfxLoop /></>}
      </Physics>
    </Suspense>
  </Canvas>,
);
