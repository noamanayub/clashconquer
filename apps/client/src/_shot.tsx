// TEMP screenshot harness (deleted after the graphics pass): World + Avatar without auth/network.
import { Suspense, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import type { Group } from "three";
import { DEFAULT_APPEARANCE, EMPTY_EQUIPPED_ITEMS, EMPTY_PUBLIC_EQUIPMENT, NPC_ROSTER, npcCombatProfile, type NpcState, type InventorySnapshot, type ItemId, INITIAL_VITALS, LEGENDARY_CHESTS, LEGENDARY_LOOT } from "@clash/shared";
import World from "./game/World";
import Avatar, { type AnimationName } from "./game/Avatar";
import Jail from "./game/Jail";
import InventoryPanel from "./game/InventoryPanel";
import ResourceNodes from "./game/ResourceNodes";
import Residents from "./game/Residents";
import PrisonMap from "./game/PrisonMap";
import "./styles.css";
import type { RealmConnection } from "./network/connection";
import type { WorldSnapshot } from "@clash/shared/multiplayer";
import { combat } from "./game/doors";
const q = new URLSearchParams(location.search),
  n = (k: string, d: number) => Number(q.get(k) ?? d),
  cam: [number, number, number] = [n("x", 0), n("y", 3), n("z", 19)],
  at: [number, number, number] = [n("tx", 0), n("ty", 1.2), n("tz", 12)];
// `v` = forward speed in m/s: the avatar really travels, so velocity-driven motion shows up
let frames = 0;
const hud = document.body.appendChild(document.createElement("div"));
hud.style.cssText = "position:fixed;left:0;bottom:0;color:#fff;font:14px monospace;z-index:9;background:#000;max-width:1250px";
function Mover() {
  const g = useRef<Group>(null),
    ry = n("ry", 0.5),
    v = n("v", 0);
  useFrame(() => {
    if (!q.has("action")) return;
    const action = q.get("action"), now = performance.now();
    combat.attackHand = q.get("hand") === "left" ? "offhand" : "weapon";
    combat.attack = action === "attack" ? now - n("time", 0.23) * 1000 : -10000;
    combat.drink = action === "drink" ? now - n("time", 0.75) * 1000 : -10000;
    combat.defend = action === "block";
  }, -10);
  useFrame(({ camera }, dt) => {
    if (!g.current) return;
    const rows: string[] = [];
    g.current.traverse((o) => {
      if ((o as { isBone?: boolean }).isBone) rows.push(o.rotation.x.toFixed(2) + "/" + o.rotation.z.toFixed(2));
    });
    frames++;
    hud.textContent = `f${frames} dt${dt.toFixed(3)} ` + rows.join(" ");
    if (!v) return;
    const d = v * Math.min(dt, 0.05);
    g.current.position.x += Math.sin(ry) * d;
    g.current.position.z += Math.cos(ry) * d;
    camera.position.x += Math.sin(ry) * d;
    camera.position.z += Math.cos(ry) * d;
  });
  return (
    <group ref={g} position={[n("px", 0), 0, n("pz", 12)]} rotation={[0, ry, 0]}>
      <Avatar reaching={q.has("action")} appearance={DEFAULT_APPEARANCE} animation={(q.get("a") ?? "Idle") as AnimationName} equipment={q.has("hand") ? { ...EMPTY_PUBLIC_EQUIPMENT, weapon: (q.get("weapon") ?? "sword") as ItemId, offhand: q.has("off") ? q.get("off") as ItemId : q.get("action") === "drink" ? "healing_potion" : q.get("hand") === "left" ? "sword" : "iron_shield" } : undefined} />
    </group>
  );
}
function CombatPreview() {
  const preview = useMemo(() => {
    const npcs = ["watch-lyra", "watch-rowan", "jail-guard-courtyard-1", "jail-guard-courtyard-2", "chamber-brawler-3"].map((id, i): NpcState => {
      const def = NPC_ROSTER.find((npc) => npc.id === id)!;
      return { ...def, x: (i - 2) * 3, z: 10, health: def.hp, respawnAt: null, facing: 0, activity: "Fighting back", friend: false, attackAgreed: false, tier: i === 3 ? 3 : 1 };
    });
    return { npcs, connection: { latest: { serverTime: 0, civic: { npcs } } as WorldSnapshot, frames: [], userId: "preview" } as unknown as RealmConnection };
  }, []);
  useFrame(() => {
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
function MapPreview() {
  const [expanded, setExpanded] = useState(false);
  const inventory: InventorySnapshot = { containerId: "preview", scope: "PUBLIC", scopeId: "public", revision: 0, capacity: 10, locked: false, equipment: EMPTY_EQUIPPED_ITEMS, publicEquipment: EMPTY_PUBLIC_EQUIPMENT, stats: { attack: 10, defense: 0 }, items: [{ id: "exit", slot: 0, definitionId: "key_exit", quantity: 1 }, { id: "treasure", slot: 1, definitionId: "treasure_key", quantity: 2 }] };
  return <div style={{ width: "100vw", height: "100vh", background: "#1d2b23" }}><PrisonMap inventory={inventory} expanded={expanded} onToggle={() => setExpanded((open) => !open)} player={{ x: 0, z: 65, yaw: Math.PI }} civic={{ zone: "jail", stars: 1, concealedUntil: 0, npcs: [], friends: [], attackTargets: [], friendshipOffers: [], hold: null, unlockedJailDoors: ["door-cell"], lootedJailChests: [] }} /></div>;
}
function InventoryPreview() {
  const items: InventorySnapshot["items"] = ["sword", "fire_sword", "lightning_sword", "fire_shield", "lightning_shield", "healing_potion", "poison_potion", "fire_potion", "lightning_potion", "fire_stone", "lightning_stone", "venom_stone"].map((definitionId, slot) => ({ id: `preview-${slot}`, definitionId: definitionId as ItemId, slot, quantity: 1 }));
  return <InventoryPanel inventory={{containerId:"preview",scope:"PUBLIC",scopeId:"public",revision:0,capacity:24,locked:false,items,equipment:EMPTY_EQUIPPED_ITEMS,publicEquipment:EMPTY_PUBLIC_EQUIPMENT,stats:{attack:10,defense:0}}} vitals={INITIAL_VITALS} pending={false} actions={{onMove:()=>{},onEquip:()=>{},onConsume:()=>{},onCraft:()=>{}}} />;
}
createRoot(document.getElementById("root")!).render(
  q.get("scene") === "inventory" ? <InventoryPreview /> : q.get("scene") === "map" ? <MapPreview /> : <Canvas
    shadows
    dpr={1}
    camera={{ position: cam, fov: n("fov", 52), near: 0.1, far: 300 }}
    onCreated={({ camera }) => camera.lookAt(...at)}
  >
    <Suspense fallback={null}>
      <Physics paused>
        {q.get("scene") === "npc" ? <CombatPreview /> : <>{q.get("scene") === "jail" ? <Jail unlockedDoors={q.get("open")?.split(",") ?? []} /> : q.get("scene") === "reliquary" ? <><color attach="background" args={["#313b43"]} /><hemisphereLight intensity={2} /><directionalLight position={[3,8,8]} intensity={2} /><ResourceNodes activeNodeId={null} nodes={[{...LEGENDARY_CHESTS[0],x:0,z:0,definitionId:"fire_stone",quantity:6,kind:"chest",legendary:true,loot:LEGENDARY_LOOT,available:!q.has("opened"),opened:q.has("opened"),respawnAt:null}]} /></> : q.get("scene") === "hands" ? <><color attach="background" args={["#465b5f"]} /><hemisphereLight intensity={2} /><directionalLight position={[3, 8, 8]} intensity={2} /></> : <World quality="high" />}<Mover /></>}
      </Physics>
    </Suspense>
  </Canvas>,
);
