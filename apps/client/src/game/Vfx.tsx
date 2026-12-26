import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial, Vector3, type Object3D } from "three";
import {
  BIOME_SETTLEMENT_HOUSES,
  CAMPFIRE_HAZARD_RADIUS,
  DECOR,
  ELEMENT_COLORS,
  ITEM_DEFINITIONS,
  MONSTER_VALLEY_STRUCTURES,
  isShield,
  npcAttackProgress,
  npcCombatProfile,
  npcFightsBack,
  type Element,
} from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { worldDaylightFactor } from "./materials";
import { npcRenderTime } from "./NpcCombat";
import { combat } from "./doors";
import { isWoman } from "./face-looks";
import { playPainSfx, playSfx, playSpatialSfx } from "./sfx";
import { VfxPool, flush, vfxGeometry, vfxMaterial, type EffectName } from "./vfx-pool";

const VILLAGE_FIRES: readonly { x: number; z: number }[] = [
  { x: DECOR.campfire[0], z: DECOR.campfire[1] },
  ...BIOME_SETTLEMENT_HOUSES.filter((h) => h.kind === "hearth_fire").map((h) => ({ x: h.x, z: h.z })),
];
const MONSTER_VALLEY_FIRES: readonly { x: number; z: number }[] = MONSTER_VALLEY_STRUCTURES.filter(
  (s) => s.kind === "goblin_campfire" || s.kind === "orc_firepit",
).map((s) => ({ x: s.x, z: s.z }));

const pool = new VfxPool();
const clock = () => performance.now() / 1000;
export const emitVfx = (name: EffectName, x: number, y: number, z: number, dx = 0, dy = 0, dz = 0, color?: string) =>
  pool.emit(name, clock() % 4096, x, y, z, dx, dy, dz, color);

/** Draws every particle and turns what the server reports (wounds, spells, burning) into effects. */
export default memo(function Vfx({ connection, reduced = false }: { connection?: RealmConnection; reduced?: boolean }) {
  const geometry = useMemo(() => vfxGeometry(pool), []), material = useMemo(() => vfxMaterial(), []);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  const seen = useRef({
    health: new Map<string, number>(),
    attacks: new Map<string, number>(),
    releases: new Map<string, number>(),
    activeElements: new Map<string, Element>(),
    prevEffects: new Set<string>(),
    nextEffects: new Set<string>(),
    launchedShots: new Set<string>(),
    playerHp: -1,
    fireClock: 0,
    beat: 0,
    camRight: { x: 1, z: 0 },
    listener: { x: 0, z: 0 },
  });
  useFrame(({ camera }, dt) => {
    material.uniforms.uTime.value = clock() % 4096;
    material.uniforms.uLight.value = 0.12 + 0.75 * worldDaylightFactor.value;
    const civic = connection?.latest?.civic;
    if (civic) {
      const { health, attacks, releases, activeElements, prevEffects, nextEffects, launchedShots, camRight, listener } = seen.current;
      const now = npcRenderTime(connection!), eye = camera.position;
      camRight.x = camera.matrixWorld.elements[0];
      camRight.z = camera.matrixWorld.elements[2];
      const crLen = Math.hypot(camRight.x, camRight.z) || 1;
      camRight.x /= crLen;
      camRight.z /= crLen;
      listener.x = eye.x;
      listener.z = eye.z;

      // Ambient fire crackling near campfires and hearth pits
      seen.current.fireClock += dt;
      if (seen.current.fireClock >= 1.25) {
        seen.current.fireClock = 0;
        const fires = civic.zone === "monster_valley" ? MONSTER_VALLEY_FIRES : civic.zone === "village" ? VILLAGE_FIRES : null;
        if (fires) {
          let bestFire: { x: number; z: number } | null = null;
          let bestDist = 14;
          for (const f of fires) {
            const d = Math.hypot(f.x - eye.x, f.z - eye.z);
            if (d < bestDist) {
              bestDist = d;
              bestFire = f;
            }
          }
          if (bestFire) {
            playSpatialSfx("fire_crackle", bestFire, listener, camRight, Math.max(0.25, 1 - bestDist / 14));
          }
        }
      }

      // Track active elemental effects and trigger onset bursts immediately
      activeElements.clear();
      nextEffects.clear();
      for (const effect of civic.effects ?? []) {
        if (effect.expiresAt <= now) continue;
        activeElements.set(effect.targetId, effect.element);
        const key = `${effect.targetId}:${effect.element}`;
        nextEffects.add(key);
        if (!prevEffects.has(key)) {
          const target =
            connection!.npcById(effect.targetId) ??
            (effect.targetId === connection!.userId
              ? connection!.latest!.self
              : connection!.latest!.players.find((p) => p.id === effect.targetId));
          if (target) {
            const ev =
              effect.element === "fire"
                ? "fire_burst"
                : effect.element === "lightning"
                  ? "lightning_strike"
                  : "poison_tick";
            if (effect.targetId === connection!.userId) playSfx(ev);
            else playSpatialSfx(ev, target, listener, camRight);
          }
        }
      }
      prevEffects.clear();
      for (const key of nextEffects) prevEffects.add(key);

      // Player pain, elemental burn, shield block, and death audio
      const playerVitals = connection!.latest?.vitals;
      const selfPos = connection!.latest?.self;
      if (playerVitals) {
        const inCampfire =
          civic.zone === "village" &&
          !!selfPos &&
          selfPos.y < 1.8 &&
          Math.hypot(selfPos.x - DECOR.campfire[0], selfPos.z - DECOR.campfire[1]) <= CAMPFIRE_HAZARD_RADIUS + 0.6;
        const playerElement = activeElements.get(connection!.userId) ?? (inCampfire ? "fire" : null);
        const prevHp = seen.current.playerHp;
        seen.current.playerHp = playerVitals.hp;
        if (prevHp > 0 && playerVitals.hp < prevHp - 0.5) {
          const dead = playerVitals.hp <= 0;
          const blocking =
            !inCampfire &&
            !dead &&
            combat.defend &&
            isShield(connection!.getView().inventory.publicEquipment.offhand);
          if (blocking) {
            playSfx("shield_clash");
            if (playerElement === "fire") playSfx("fire_burn", { volume: 0.65 });
            else if (playerElement === "lightning") playSfx("lightning_zap", { volume: 0.7 });
          } else {
            playPainSfx("player", { element: playerElement, dead });
          }
        }
        if (playerVitals.hp > 0 && playerVitals.maxHp > 0 && playerVitals.hp / playerVitals.maxHp < 0.25) {
          playSfx("low_health");
        }
      }

      seen.current.beat += dt;
      const beat = seen.current.beat > (reduced ? 0.2 : 0.05);
      if (beat) seen.current.beat = 0;
      const near = (p: { x: number; z: number }) => Math.abs(p.x - eye.x) < 45 && Math.abs(p.z - eye.z) < 45;
      for (const npc of civic.npcs) {
        const before = health.get(npc.id);
        if (before !== npc.health) {
          health.set(npc.id, npc.health);
          if (before !== undefined && npc.health < before - 0.5 && near(npc)) {
            const away = Math.hypot(npc.x - eye.x, npc.z - eye.z) || 1;
            emitVfx("hit", npc.x - (npc.x - eye.x) / away * 0.25, (npc.elevation ?? 0) + 1.25, npc.z - (npc.z - eye.z) / away * 0.25, -(npc.x - eye.x) / away, 0.5, -(npc.z - eye.z) / away);
            const npcElement = activeElements.get(npc.id) ?? null;
            const role = npc.race ? "monster" : npcFightsBack(npc.job) || npc.combatant ? "warrior" : "civilian";
            playPainSfx(role, {
              element: npcElement,
              dead: npc.health <= 0,
              female: isWoman(npc.name),
              source: npc,
              listener,
              camRight,
            });
            if (!npcElement) playSpatialSfx("melee_hit", npc, listener, camRight, 0.85);
          }
        }
        const attack = npc.attack;
        if (!attack || !near(npc)) continue;
        const profile = npcCombatProfile(npc);
        if (!profile) continue;
        if (attack.outcome === "pending") {
          if (now >= attack.releasedAt && releases.get(npc.id) !== attack.startedAt) {
            releases.set(npc.id, attack.startedAt);
            if (npc.race === "deo" || npc.race === "dragon" || npc.race === "orc") {
              playSpatialSfx("monster_roar", npc, listener, camRight, 0.82);
            }
            if (profile.projectileSpeed) {
              playSpatialSfx(npc.race === "dragon" ? "dragonfire" : npc.job === "magician" || npc.race === "elf" ? "spell_cast" : "magic_shot", npc, listener, camRight);
            } else {
              playSpatialSfx(npc.race === "deo" || npc.race === "orc" ? "heavy_swing" : "sword_swing", npc, listener, camRight);
            }
          }
          if (beat && profile.projectileSpeed && now >= attack.releasedAt && now <= attack.impactAt) {
            const { flight } = npcAttackProgress(attack, now), { from, to } = attack;
            emitVfx("trail", from.x + (to.x - from.x) * flight, from.y + (to.y - from.y) * flight, from.z + (to.z - from.z) * flight, 0, 0, 0, profile.color);
          }
        } else if (attacks.get(npc.id) !== attack.startedAt) {
          const fresh = attack.finishedAt !== null && now - attack.finishedAt < 400;
          attacks.set(npc.id, attack.startedAt);
          if (fresh && attack.outcome === "hit") {
            emitVfx(profile.projectileSpeed ? "spell" : "hit", attack.to.x, attack.to.y + 0.2, attack.to.z, 0, 0.6, 0, profile.color);
            if (attack.targetId === connection!.userId) {
              const blocking = combat.defend && isShield(connection!.getView().inventory.publicEquipment.offhand);
              if (blocking) playSfx("shield_clash");
              else playSfx("melee_hit");
            } else {
              playSpatialSfx(profile.projectileSpeed ? "heavy_hit" : "melee_hit", attack.to, listener, camRight, 0.85);
            }
          }
        }
      }
      if (beat) {
        for (const shot of civic.projectiles ?? []) {
          const el = ITEM_DEFINITIONS[shot.itemId].element ?? "fire";
          if (!launchedShots.has(shot.id) && near(shot.from)) {
            launchedShots.add(shot.id);
            playSpatialSfx(
              el === "fire" ? "fire_burst" : el === "lightning" ? "lightning_zap" : "poison_tick",
              shot.from,
              listener,
              camRight,
              0.75,
            );
            if (launchedShots.size > 120) launchedShots.clear();
          }
          const t = (now - shot.startedAt) / (shot.impactAt - shot.startedAt);
          if (t < 0 || t > 1) continue;
          emitVfx("trail", shot.from.x + (shot.to.x - shot.from.x) * t, shot.from.y + (shot.to.y - shot.from.y) * t, shot.from.z + (shot.to.z - shot.from.z) * t, 0, 0, 0, ELEMENT_COLORS[el]);
        }
        for (const effect of civic.effects ?? []) {
          const target = connection!.npcById(effect.targetId) ?? (effect.targetId === connection!.userId ? connection!.latest!.self : connection!.latest!.players.find((p) => p.id === effect.targetId));
          if (target && near(target)) emitVfx(effect.element, target.x, ("y" in target ? target.y - 1.1 : 0) + 0.85, target.z);
        }
      }
    }
    flush(pool, geometry);
  });
  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={3} raycast={() => null} />;
});

const RIBBON = 40, ARC = 4;
/** The arc a blade leaves in the air: its edge remembered for a few frames, fading from the tip of the swing back. */
export class SwordRibbon {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly edges = new Float32Array(RIBBON * 6);
  private readonly ages = new Float32Array(RIBBON * 2).fill(9);
  private readonly point = new Vector3();
  private readonly root = new Vector3();
  private readonly tip = new Vector3();
  private readonly lastRoot = new Vector3();
  private readonly lastTip = new Vector3();
  private readonly turn = new Vector3();
  private live = false;
  constructor() {
    const geometry = new BufferGeometry(), index: number[] = [], side: number[] = [];
    for (let i = 0; i < RIBBON; i++) {
      side.push(0, 1);
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
    }
    geometry.setAttribute("position", new BufferAttribute(this.edges, 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute("aAge", new BufferAttribute(this.ages, 1).setUsage(DynamicDrawUsage));
    geometry.setAttribute("aSide", new BufferAttribute(new Float32Array(side), 1));
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      vertexShader: "attribute float aAge, aSide; varying float vAge, vSide; void main(){ vAge = aAge; vSide = aSide; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying float vAge, vSide; void main(){
        float a = pow(clamp(vSide, 0.0, 1.0), 2.2) * max(0.0, 1.0 - vAge / 0.16);
        gl_FragColor = vec4(vec3(0.75, 0.88, 1.0) * a * 0.75, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }));
    // points are kept in world space, whatever the hero does
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.frustumCulled = this.mesh.visible = false;
  }
  update(dt: number, blade: Object3D | null) {
    if (!blade && !this.live) return;
    const { edges, ages } = this;
    for (let i = 0; i < ages.length; i++) ages[i]! += dt;
    if (blade) {
      blade.updateWorldMatrix(true, false);
      const root = this.root.set(0, 0.2, 0).applyMatrix4(blade.matrixWorld), tip = this.tip.set(0, 0.675, 0).applyMatrix4(blade.matrixWorld).sub(root);
      const length = tip.length(), fresh = !this.live, lastRoot = this.lastRoot.fromArray(edges, 0), lastTip = this.lastTip.fromArray(edges, 3).sub(lastRoot);
      // a blade turns between frames: fill in the arc, not the chord
      for (let i = 1; i <= ARC; i++) {
        edges.copyWithin(6, 0, (RIBBON - 1) * 6);
        ages.copyWithin(2, 0, (RIBBON - 1) * 2);
        const k = fresh ? 1 : i / ARC;
        this.point.copy(lastRoot).lerp(root, k).toArray(edges, 0);
        this.point.addScaledVector(this.turn.copy(lastTip).lerp(tip, k).normalize(), length).toArray(edges, 3);
        ages[0] = ages[1] = dt * (1 - k);
      }
      // a new swing starts from here, not from where the last one ended
      if (fresh) for (let i = 1; i < RIBBON; i++) edges.copyWithin(i * 6, 0, 6);
    }
    this.live = !!blade || ages[0]! < 0.16;
    this.mesh.visible = this.live;
    this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.aAge.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
