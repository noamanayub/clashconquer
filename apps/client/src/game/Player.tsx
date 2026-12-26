import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  CapsuleCollider,
  RigidBody,
  useBeforePhysicsStep,
  useRapier,
  type RapierRigidBody,
} from "@react-three/rapier";
import {
  MathUtils,
  Mesh,
  PerspectiveCamera,
  Texture,
  Vector3,
  type Group,
} from "three";
import {
  restingBlackglassBed,
  biomeAt,
  buildingAt,
  doorIsOpen,
  monsterRegionAt,
  onHubRoad,
  ARENA_STEWARD_ID, cropInteraction, nearArenaSteward, nearbyCrop,
  CIVIC_RANGE,
  CIVIC_STRIKE_COOLDOWN_MS,
  DUNGEON_GATE_MONSTER_VALLEY,
  DUNGEON_GATE_VILLAGE,
  ITEM_DEFINITIONS, DRINK_TIME_MS, STRIKE_CONTACT_MS, isPotion, isShield,
  instrumentAbility, weaponAbility,
  nearestResourceNode,
  type GameInput,
  type Appearance,
  type Preferences,
  type PublicEquippedItems,
} from "@clash/shared";
import {
  initialMotion,
  stepMotion,
  NEUTRAL_INPUT,
  type MotionState,
} from "@clash/shared/motion";
import type { WorldInput } from "@clash/shared/multiplayer";
import type { RealmConnection } from "../network/connection";
import Avatar, { type AnimationName } from "./Avatar";
import {
  ATTACK_TIME,
  BOXING_STANCE_TIMEOUT_MS,
  REACH_TIME,
  combat,
  nextBlow,
  nextHand,
  doorHandles,
  doorMask,
  isDoorOpen,
  nearestDoor,
  reach,
  toggleDoor,
  view,
} from "./doors";
import { emitVfx } from "./Vfx";
import { cinematicFor, drawInFront } from "./cinematic";
import type { RenderQuality } from "./lod-policy";
import { bindExplorationCombat, bindExplorationControls } from "./controls";
import { nearbyCivicTarget } from "./civic-target";
import { findSeat, seated } from "./seats";
import { ShieldBarrier } from "./ShieldBarrier";
import { FirstPersonArm } from "./FirstPersonArm";
import { playUsing } from "./audio";
import { playSfx, playWeaponSwing, type SfxEvent } from "./sfx";

function footstepSurface(
  zone: string,
  x: number,
  y: number,
  z: number,
  indoor: string | null,
): SfxEvent {
  if (zone === "village" && z > -34 && z < -24 && y < 0.35) return "water_step";
  if (indoor !== null || (zone === "village" && z > -34.2 && z < -23.8 && y >= 0.35)) {
    return "footstep_wood";
  }
  if (zone === "jail") return "footstep_stone";
  if (zone === "monster_valley") {
    const region = monsterRegionAt(x, z);
    if (region?.biome === "elven_glade") return "footstep_grass";
    if (region?.biome === "goblin_warren" || region?.biome === "orc_stronghold") return "footstep_dirt";
    return "footstep_stone";
  }
  if (onHubRoad(x, z, 4.5)) return "footstep_stone";
  const biome = biomeAt(x, z);
  if (biome === "snow") return "footstep_snow";
  if (biome === "desert") return "footstep_dirt";
  if (biome === "highlands") return "footstep_stone";
  return "footstep_grass";
}
import { CONSUME_AT, usingKind } from "./using";
import { poseFirstPersonArms } from "./first-person-swing";
import { applyFirstPersonUsing } from "./first-person-using";
export interface PlayerState {
  seated?: boolean;
  serverX?: number;
  serverZ?: number;
  pendingInputs?: number;
  y: number;
  x: number;
  z: number;
  yaw: number;
  stamina: number;
  grounded: boolean;
}
const Player = memo(function Player({
  connection,
  appearance,
  equipment,
  preferences,
  quality,
  blocked,
  onState,
  onCapture,
}: {
  connection: RealmConnection;
  appearance: Appearance;
  equipment?: PublicEquippedItems;
  preferences: Preferences;
  quality: RenderQuality;
  blocked: boolean;
  onState: (state: PlayerState) => void;
  onCapture: (locked: boolean) => void;
}) {
  const body = useRef<RapierRigidBody>(null);
  const visual = useRef<Group>(null);
  const fpHands = useRef<Group>(null);
  const fpRightHand = useRef<Group>(null);
  const fpLeftHand = useRef<Group>(null);
  const fpBarrier = useRef<Mesh>(null);
  const shieldStamina = useRef(100);
  const guardEyeDrop = useRef(0);
  const rollDip = useRef(0);
  const keys = useRef(new Set<string>());
  const look = useRef({ yaw: Math.PI, pitch: 0.12 });
  const sparringMode = useRef(false);
  const initial = useRef(connection.latest?.self ?? initialMotion());
  const state = useRef<MotionState>({ ...initial.current });
  const pending = useRef<WorldInput[]>([]);
  const epoch = useRef("");
  const lastSnapshot = useRef(-1);
  const hudTick = useRef(0);
  const stepsThisFrame = useRef(0);
  const lastGrounded = useRef(true);
  const lastSeated = useRef(false);
  const lastAnimRef = useRef<AnimationName>("Idle");
  const stepTimer = useRef(0);
  const tread = useRef({ y: NaN, lift: 0, grounded: true, peak: 0, x: 0, z: 0, walked: 0 });
  const sleeping = useRef(false);
  const camDist = useRef(5.4);
  const activeCamDist = useRef(5.4);
  const firstPerson = useRef(false); // V toggles between third and first person
  const [animation, setAnimation] = useState<AnimationName>("Idle");
  const [sprinting, setSprinting] = useState(false);
  const initialPos = useMemo<[number, number, number]>(
    () => [initial.current.x, initial.current.y, initial.current.z],
    [],
  );
  const { world, rapier } = useRapier();
  const { camera, gl } = useThree();
  const controller = useRef<ReturnType<
    typeof world.createCharacterController
  > | null>(null);
  const desired = useRef(new Vector3()),
    target = useRef(new Vector3()),
    directionRef = useRef(new Vector3()),
    renderedPosition = useRef(new Vector3()),
    reconcileOffset = useRef(new Vector3());
  const reduced =
    preferences.reducedMotion ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    seated.current = null;
    return () => { seated.current = null; };
  }, [connection]);
  useLayoutEffect(() => {
    const c = world.createCharacterController(0.03);
    c.enableAutostep(0.45, 0.2, true);
    c.enableSnapToGround(0.3);
    c.setMaxSlopeClimbAngle(Math.PI / 4);
    controller.current = c;
    return () => {
      world.removeCharacterController(c);
      controller.current = null;
    };
  }, [world]);
  useEffect(() => {
    let stopSound: (() => void) | undefined;
    const disposeControls = bindExplorationControls({
      keyboard: window, pointer: document, canvas: gl.domElement, keys: keys.current,
      bindings: preferences.bindings, sensitivity: preferences.sensitivity, look: look.current,
      blocked: () => blocked, firstPerson: () => firstPerson.current, onCapture,
      onMovementKey: () => { seated.current = null; },
      onClear: () => { combat.defend = false; combat.attack = -10000; combat.drink = -10000; stopSound?.(); },
    });
    let contactTimer: ReturnType<typeof setTimeout> | undefined;
    let drinkTimer: ReturnType<typeof setTimeout> | undefined;
    let strikeReadyAt = 0;
    const use = (stackId: string) => {
      const now = performance.now(), held = () => connection.getView().inventory.items.find((item) => item.id === stackId), item = held()?.definitionId;
      if (!item || now - combat.drink < DRINK_TIME_MS) return;
      // no hands free in bed or in a sparring match
      if (sleeping.current || connection.latest?.civic?.arena?.player === "fighting") { connection.consumeItem(stackId); return; }
      combat.defend = false; combat.boxingStance = false; combat.drink = now; combat.using = item;
      stopSound = playUsing(usingKind(item));
      drinkTimer = setTimeout(() => { if (combat.drink === now && held()) connection.consumeItem(stackId); }, DRINK_TIME_MS * CONSUME_AT);
    };
    if (!blocked && combat.useNext) {
      use(combat.useNext);
      combat.useNext = null;
    }
    const attack = (hand: "weapon" | "offhand") => {
      const now = performance.now(), inventory = connection.getView().inventory;
      const sparring = connection.latest?.civic?.arena?.player === "fighting";
      if (now < strikeReadyAt || now - combat.drink < DRINK_TIME_MS) return;
      const held = sparring ? null : inventory.publicEquipment[hand];
      const bash = isShield(held);
      if (held && ITEM_DEFINITIONS[held].category !== "weapon" && !isPotion(held) && !bash) return;
      const profile = weaponAbility(held);
      const throwing = isPotion(held);
      if (bash) playSfx("punch");
      else if (throwing) playSfx("magic_shot");
      else if (held) playWeaponSwing(held);
      else playSfx("punch");
      strikeReadyAt = now + (throwing ? 1500 : profile?.cooldownMs ?? CIVIC_STRIKE_COOLDOWN_MS);
      combat.defend = false; combat.attack = now; combat.attackHand = hand;
      // Keep each punch on the hand that initiated it, even in a combination.
      const hasAnyWeapon = !sparring && (
        (inventory.publicEquipment.weapon && ITEM_DEFINITIONS[inventory.publicEquipment.weapon].category === "weapon") ||
        (inventory.publicEquipment.offhand && (ITEM_DEFINITIONS[inventory.publicEquipment.offhand].category === "weapon" || isShield(inventory.publicEquipment.offhand)))
      );
      if (!held || bash) {
        combat.punchKind = nextBlow(hand, bash, now);
        combat.lastPunchAt = now;
        combat.boxingStance = !hasAnyWeapon;
      } else {
        combat.boxingStance = false;
      }
      const stackId = inventory.equipment[hand];
      contactTimer = setTimeout(() => {
        if (blocked || combat.attack !== now || (connection.latest?.civic?.arena?.player === "fighting") !== sparring || (!sparring && connection.getView().inventory.equipment[hand] !== stackId)) return;
        const target = nearbyCivicTarget(connection.latest, connection.userId, true, look.current.yaw, throwing ? 8 : profile?.range ?? CIVIC_RANGE, false, profile?.minimumDot);
        if (target) {
          if (bash) playSfx("shield_bash");
          connection.civicCommand(throwing ? "throw_potion" : "strike", target.id, "complete", crypto.randomUUID(), undefined, hand);
        }
      }, profile?.contactMs ?? STRIKE_CONTACT_MS);
    };
    const disposeCombat = bindExplorationCombat({
      pointer: document, canvas: gl.domElement, blocked: () => blocked || !!seated.current || sleeping.current,
      onOffhandRelease: () => { combat.defend = false; },
      onMainAttack: () => {
        if (combat.defend && isShield(connection.getView().inventory.publicEquipment.offhand) &&
            connection.latest?.civic?.arena?.player !== "fighting") return;
        const bare = connection.latest?.civic?.arena?.player === "fighting";
        attack(nextHand(bare ? { weapon: null, offhand: null } : connection.getView().inventory.publicEquipment, performance.now()));
      },
      onOffhandUse: () => {
        if (connection.latest?.civic?.arena?.player === "fighting") {
          if (performance.now() - combat.attack >= CIVIC_STRIKE_COOLDOWN_MS) combat.defend = true;
          return;
        }
        const inventory = connection.getView().inventory, offhand = inventory.publicEquipment.offhand;
        const now = performance.now();
        if (now - combat.drink < DRINK_TIME_MS) return;
        if (offhand && instrumentAbility(offhand)) {
          combat.defend = false;
          connection.civicCommand("perform", offhand, "complete", crypto.randomUUID());
        } else if (offhand && isPotion(offhand) && ITEM_DEFINITIONS[offhand].stats.healHp > 0) {
          const vitals = connection.latest?.vitals;
          if (!vitals || vitals.hp >= vitals.maxHp || now - combat.attack < CIVIC_STRIKE_COOLDOWN_MS) return;
          const stackId = inventory.equipment.offhand;
          if (stackId) use(stackId);
        } else if (isShield(offhand)) {
          if (now - combat.attack >= CIVIC_STRIKE_COOLDOWN_MS) {
            if (!combat.defend) playSfx("shield_raise");
            combat.defend = true;
          }
        } else attack("offhand");
      },
    });
    return () => {
      disposeControls();
      disposeCombat();
      clearTimeout(contactTimer); clearTimeout(drinkTimer); stopSound?.(); combat.defend = false;
    };
  }, [blocked, preferences.bindings, preferences.sensitivity, gl, onCapture, connection]);
  // V: switch between third-person and first-person (see through the character's eyes)
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyV" ||
        event.repeat ||
        blocked ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      )
        return;
      firstPerson.current = !firstPerson.current;
      if (!firstPerson.current)
        look.current.pitch = MathUtils.clamp(look.current.pitch, -0.18, 0.9);
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [blocked]);
  // Standing up is local, so it still works while the realm reconnects.
  useEffect(() => {
    const interact = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyE" ||
        event.repeat ||
        blocked ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
        return;
      if (seated.current) {
        seated.current = null;
        return;
      }
      if (connection.getView().status !== "connected") return;
      const s = state.current;
      const zone = connection.latest?.civic?.zone ?? "village";
      const inJail = zone === "jail";
      if (
        zone === "village" &&
        Math.hypot(s.x - DUNGEON_GATE_VILLAGE.x, s.z - DUNGEON_GATE_VILLAGE.z) <=
          DUNGEON_GATE_VILLAGE.radius
      ) {
        window.dispatchEvent(new CustomEvent("clash:open-dungeon-gate"));
        return;
      }
      if (
        zone === "monster_valley" &&
        Math.hypot(
          s.x - DUNGEON_GATE_MONSTER_VALLEY.x,
          s.z - DUNGEON_GATE_MONSTER_VALLEY.z,
        ) <= DUNGEON_GATE_MONSTER_VALLEY.radius
      ) {
        window.dispatchEvent(new CustomEvent("clash:open-dungeon-gate"));
        return;
      }
      const arena = connection.latest?.civic?.arena;
      if (arena?.player) {
        connection.civicCommand("spar_leave", ARENA_STEWARD_ID);
        return;
      }
      if (arena && nearArenaSteward(s)) {
        connection.civicCommand("spar_join", ARENA_STEWARD_ID);
        return;
      }
      const crop = zone === "village" ? nearbyCrop(s, connection.latest?.civic?.crops ?? []) : undefined;
      if (crop) {
        const interaction = cropInteraction(crop);
        if (interaction) {
          reach.start = performance.now();
          reach.dx = crop.x - s.x;
          reach.dz = crop.z - s.z;
          connection.civicCommand(interaction.action, crop.id);
        }
        return;
      }
      const groundDrop = connection
        .getView()
        .groundDrops.find(
          (d) =>
            d.zone === zone &&
            Math.hypot(d.x - s.x, d.z - s.z) <= 3.0,
        );
      if (groundDrop) {
        reach.start = performance.now();
        reach.dx = groundDrop.x - s.x;
        reach.dz = groundDrop.z - s.z;
        playSfx("gold_drop");
        connection.pickupGroundDrop(groundDrop.id);
        return;
      }
      if (zone === "monster_valley") return;
      const zoneNodes = connection
        .getView()
        .nodes.filter((n) =>
          inJail ? n.id.startsWith("jail-node-") : !n.id.startsWith("jail-node-"),
        );
      const d = !inJail ? nearestDoor(s.x, s.y, s.z, look.current.yaw) : null;
      const node = nearestResourceNode(
        zoneNodes,
        s.x,
        s.y,
        s.z,
        undefined,
        !inJail,
      );
      const doorDist = d ? Math.hypot(d.x - s.x, d.z - s.z) : Infinity;
      const nodeDist = node ? Math.hypot(node.x - s.x, node.z - s.z) : Infinity;
      if (node && !(d && doorDist <= nodeDist + 0.25)) {
        reach.start = performance.now();
        reach.dx = node.x - s.x;
        reach.dz = node.z - s.z;
        playSfx(node.kind === "chest" ? "chest_open" : "item_get");
        connection.interact(node.id);
        return;
      }
      if (inJail) return;
      if (!d) {
        seated.current = s.grounded ? findSeat(s.x, s.y, s.z) : null;
        if (seated.current) { combat.defend = false; combat.boxingStance = false; }
        return;
      }
      if (performance.now() - reach.start < 240) return;
      // never close a door on yourself
      if (isDoorOpen(d.index) && Math.hypot(s.x - d.x, s.z - d.z) < 0.9) return;
      reach.start = performance.now();
      reach.dx = d.x - s.x;
      reach.dz = d.z - s.z;
      playSfx("door_open");
      toggleDoor(d.index);
    };
    window.addEventListener("keydown", interact);
    return () => window.removeEventListener("keydown", interact);
  }, [blocked, connection]);
  useEffect(() => {
    if (blocked) {
      keys.current.clear();
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }, [blocked]);
  useBeforePhysicsStep(() => {
    const rigid = body.current,
      c = controller.current;
    if (!rigid || !c || !connection.latest) return;
    const collider = rigid.collider(0);
    if (!collider) return;
    // Cap physics catch-up bursts to max 3 steps per render frame (smooth down to 10 FPS while preventing freeze spirals)
    if (++stepsThisFrame.current > 3) return;
    const snapshot = connection.latest;
    const sparring = snapshot.civic?.arena?.player === "fighting";
    const shieldEquipped = !sparring && isShield(connection.getView().inventory.publicEquipment.offhand);
    const simulate = (motion: MotionState, input: GameInput) => {
      const braced = shieldEquipped && input.block;
      // Fast-path: stationary grounded idle with no forces skips Rapier WASM queries completely (0.00ms!)
      if (
        motion.grounded &&
        !motion.knockbackX &&
        !motion.knockbackZ &&
        motion.vertical <= 0 &&
        motion.dodgeUntil <= motion.tick &&
        (braced || (input.forward === 0 && input.right === 0 && !input.jump && !input.dodge))
      ) {
        const next: MotionState = {
          ...motion, tick: motion.tick + 1,
          animation: braced ? "Block" : "Idle",
          facing: braced ? input.yaw : motion.facing,
          jumpHeld: input.jump, dodgeHeld: input.dodge,
        };
        if (input.block) next.spentTick = next.tick;
        else if (next.tick - next.spentTick > 30) {
          next.stamina = Math.min(next.maxStamina ?? 100, next.stamina + 10 / 30);
          if (next.stamina >= 20) next.exhausted = false;
        }
        return next;
      }
      rigid.setTranslation({ x: motion.x, y: motion.y, z: motion.z }, false);
      world.propagateModifiedBodyPositionsToColliders();
      return stepMotion(motion, input, (desired) => {
        c.computeColliderMovement(
          collider,
          desired,
          rapier.QueryFilterFlags.EXCLUDE_SENSORS |
            rapier.QueryFilterFlags.EXCLUDE_KINEMATIC |
            rapier.QueryFilterFlags.EXCLUDE_DYNAMIC,
          undefined,
          // doors this player has opened do not block them
          (other) => {
            const di = doorHandles.get(other.handle);
            return di === undefined || !doorIsOpen(input.doors ?? 0, di);
          },
        );
        return { ...c.computedMovement(), grounded: c.computedGrounded() };
      }, shieldEquipped);
    };
    if (sparring !== sparringMode.current) {
      sparringMode.current = sparring;
      pending.current = [];
      combat.defend = false;
      combat.drink = -10000;
      const opponent = sparring ? snapshot.civic?.npcs.find((npc) => npc.id === snapshot.civic?.arena?.opponentId) : null;
      if (opponent) look.current.yaw = Math.atan2(opponent.x - snapshot.self.x, opponent.z - snapshot.self.z);
    }
    if (
      snapshot.serverTick !== lastSnapshot.current ||
      snapshot.locationRevision !== epoch.current
    ) {
      const prevX = state.current.x, prevY = state.current.y, prevZ = state.current.z;
      const changedEpoch = snapshot.locationRevision !== epoch.current;
      if (changedEpoch) {
        pending.current = [];
        epoch.current = snapshot.locationRevision;
        reconcileOffset.current.set(0, 0, 0);
      }
      pending.current = pending.current.filter(
        (p) => p.inputSeq > snapshot.lastProcessedInputSeq,
      );
      if (pending.current.length > 32) {
        pending.current = pending.current.slice(-32);
      }
      state.current = { ...snapshot.self };
      for (const command of pending.current)
        state.current = simulate(state.current, command.input);
      if (!changedEpoch && lastSnapshot.current !== -1) {
        const dx = prevX - state.current.x;
        const dy = prevY - state.current.y;
        const dz = prevZ - state.current.z;
        const err = Math.hypot(dx, dy, dz);
        // Smooth small reconciliation corrections visually instead of snapping/rubber-banding
        if (err > 0.005 && err < 3.5) {
          reconcileOffset.current.x = MathUtils.clamp(reconcileOffset.current.x + dx, -1.2, 1.2);
          reconcileOffset.current.y = MathUtils.clamp(reconcileOffset.current.y + dy, -0.8, 0.8);
          reconcileOffset.current.z = MathUtils.clamp(reconcileOffset.current.z + dz, -1.2, 1.2);
        } else if (err >= 3.5) {
          reconcileOffset.current.set(0, 0, 0);
        }
      }
      lastSnapshot.current = snapshot.serverTick;
    }
    const k = keys.current,
      b = preferences.bindings;
    // a seated player stays put until E stands them up
    const input: GameInput = blocked || seated.current
      ? { ...NEUTRAL_INPUT, yaw: look.current.yaw, doors: doorMask() }
      : {
          forward: Number(k.has(b.forward)) - Number(k.has(b.backward)),
          right: Number(k.has(b.right)) - Number(k.has(b.left)),
          yaw: look.current.yaw,
          sprint: k.has(b.sprint),
          walk: k.has(b.walk),
          jump: k.has(b.jump),
          dodge: k.has(b.dodge),
          doors: doorMask(),
          block: combat.defend,
        };
    const command = connection.sendInput(input);
    if (command) {
      pending.current.push(command);
      if (pending.current.length > 36) pending.current.shift();
      state.current = simulate(state.current, input);
    } else if (state.current.animation === "Run" || state.current.animation === "Walk") {
      // Never leave legs pumping in place if input sending is paused during a reconnect
      state.current = { ...state.current, animation: "Idle" };
    }
    rigid.setNextKinematicTranslation({
      x: state.current.x,
      y: state.current.y,
      z: state.current.z,
    });
    if (animation !== state.current.animation)
      setAnimation(state.current.animation);
    const isSprintingNow =
      Boolean(input.sprint) &&
      !input.walk &&
      !input.block &&
      (input.forward !== 0 || input.right !== 0) &&
      !state.current.exhausted &&
      state.current.stamina > 0 &&
      state.current.animation === "Run";
    if (sprinting !== isSprintingNow) setSprinting(isSprintingNow);
    const seatedNow = !!seated.current;
    const prevGrounded = lastGrounded.current;
    const zoneNow = connection.latest?.civic?.zone ?? "village";
    const inRiverNow = zoneNow === "village" && state.current.z > -34 && state.current.z < -24 && state.current.y < 0.35;
    if (prevGrounded && !state.current.grounded && state.current.vertical > 2) {
      playSfx("jump");
    } else if (!prevGrounded && state.current.grounded) {
      if (inRiverNow) playSfx("water_splash");
      else {
        playSfx(
          footstepSurface(zoneNow, state.current.x, state.current.y, state.current.z, view.indoor),
          { volume: 1.25, rate: 0.9 },
        );
      }
    }
    if (state.current.animation === "Dodge" && lastAnimRef.current !== "Dodge") {
      playSfx("dodge");
    }
    lastAnimRef.current = state.current.animation;
    const importantChange = state.current.grounded !== prevGrounded || seatedNow !== lastSeated.current;
    if (importantChange || ++hudTick.current % 6 === 0) {
      lastGrounded.current = state.current.grounded;
      lastSeated.current = seatedNow;
      onState({
        ...state.current,
        seated: seatedNow,
        yaw: look.current.yaw,
        serverX: snapshot.self.x,
        serverZ: snapshot.self.z,
        pendingInputs: pending.current.length,
      });
    }
  });
  useFrame((_, delta) => {
    stepsThisFrame.current = 0;
    if (!body.current) return;
    const clampedDelta = Math.min(delta, 0.05);
    if (state.current.grounded && !seated.current && !sleeping.current && (state.current.animation === "Walk" || state.current.animation === "Run")) {
      const running = state.current.animation === "Run";
      const interval = running ? (sprinting ? 0.27 : 0.34) : 0.48;
      stepTimer.current += clampedDelta;
      if (stepTimer.current >= interval) {
        stepTimer.current = 0;
        const zoneNow = connection.latest?.civic?.zone ?? "village";
        const surface = footstepSurface(zoneNow, state.current.x, state.current.y, state.current.z, view.indoor);
        playSfx(surface, { volume: running ? (sprinting ? 1.05 : 0.9) : 0.72 });
      }
    } else {
      stepTimer.current = 0.28;
    }
    // Smoothly decay visual reconciliation error every render frame
    const decay = reduced ? 0 : Math.exp(-clampedDelta * 14);
    reconcileOffset.current.multiplyScalar(decay);
    if (reconcileOffset.current.lengthSq() < 1e-6) reconcileOffset.current.set(0, 0, 0);

    if (visual.current) {
      // turn toward the movement direction the short way round instead of snapping to it
      const rot = visual.current.rotation,
        d = state.current.facing - rot.y;
      rot.y += Math.atan2(Math.sin(d), Math.cos(d)) * (reduced ? 1 : 1 - Math.exp(-clampedDelta * 13));
    }
    // Follow the interpolated transform + smooth reconciliation offset
    const p = renderedPosition.current;
    if (visual.current?.parent) visual.current.parent.getWorldPosition(p);
    else p.copy(body.current.translation());
    const snapshot = connection.latest;
    shieldStamina.current = snapshot?.self.stamina ?? state.current.stamina;
    const bed = snapshot && restingBlackglassBed(snapshot.self, snapshot.civic?.blackglass);
    if (bed && !sleeping.current) {
      seated.current = null;
      combat.defend = false;
      combat.boxingStance = false;
      combat.attack = -10000;
      combat.drink = -10000;
    }
    sleeping.current = !!bed;
    if (!bed) p.add(reconcileOffset.current);
    // Steps lift the collider at once; what is seen glides up after it. Feet raise dust on the way.
    const foot = tread.current, { grounded, animation: gait } = state.current, rise = p.y - foot.y;
    if (grounded && foot.grounded && Math.abs(rise) < 0.5) foot.lift -= rise;
    foot.lift = reduced || !grounded || bed || seated.current ? 0 : foot.lift * Math.exp(-clampedDelta * 16);
    if (Math.abs(foot.lift) < 0.002) foot.lift = 0;
    foot.y = p.y;
    foot.peak = grounded ? foot.peak : Math.max(foot.peak, p.y);
    foot.walked += Math.min(1, Math.hypot(p.x - foot.x, p.z - foot.z));
    if (!reduced && !view.indoor && grounded) {
      if (!foot.grounded && foot.peak - p.y > 0.4) emitVfx("land", p.x, p.y - 0.85, p.z);
      else if (gait === "Run" && foot.walked > 1.2) { foot.walked = 0; emitVfx("step", p.x, p.y - 0.85, p.z, -(p.x - foot.x), 0, -(p.z - foot.z)); }
    }
    if (grounded) foot.peak = p.y;
    foot.grounded = grounded; foot.x = p.x; foot.z = p.z;
    p.y += foot.lift;
    // seated: the body stays where the player stood; the visible character moves onto the seat
    const seat = seated.current;
    if (seat && Math.hypot(seat.x - p.x, seat.z - p.z) > 2) seated.current = null; // moved away (server correction)
    if (visual.current) {
      if (bed) {
        // Keep the movement body beside the bed so standing up restores a clear position.
        const resting = bed.sleepPose;
        visual.current.position.set(resting.x - p.x, resting.y - p.y, resting.z - p.z);
        visual.current.rotation.set(resting.pitch, 0, 0);
        p.set(bed.x, resting.y, bed.z);
      } else if (seated.current && seat) {
        visual.current.position.set(seat.x - p.x, seat.base - p.y, seat.z - p.z);
        visual.current.rotation.x = 0;
        visual.current.rotation.y = seat.yaw;
        p.set(seat.x, seat.base + 0.9, seat.z); // camera follows the seated character
      } else {
        visual.current.position.set(reconcileOffset.current.x, -0.9 + reconcileOffset.current.y + foot.lift, reconcileOffset.current.z);
        visual.current.rotation.x = 0;
      }
    }
    // Dynamic sprint/dodge FOV feel (subtle speed sensation, respects reducedMotion)
    if (camera instanceof PerspectiveCamera) {
      const sprinting = !blocked && !seated.current && keys.current.has(preferences.bindings.sprint) && state.current.animation === "Run";
      const targetFov = reduced ? 52 : state.current.animation === "Dodge" ? 57.5 : sprinting ? 55.5 : 52;
      if (Math.abs(camera.fov - targetFov) > 0.04) {
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-clampedDelta * 7.5));
        camera.updateProjectionMatrix();
      }
    }
    const
      yaw = look.current.yaw,
      pitch = look.current.pitch;
    const inside = buildingAt(p.x, p.y, p.z);
    view.indoor = inside?.id ?? null;
    view.floor = inside?.floor ?? 0;
    const shieldRaised = combat.defend && isShield(equipment?.offhand) && !sparringMode.current;
    if (fpBarrier.current) fpBarrier.current.visible = firstPerson.current && !bed && shieldRaised;
    const eyeDrop = shieldRaised && state.current.grounded ? 0.19 : 0;
    guardEyeDrop.current += (eyeDrop - guardEyeDrop.current) * (reduced ? 1 : 1 - Math.exp(-clampedDelta * 16));
    // a roll seen from the inside is a dip with a slight tilt; the view never goes over, and it rises before the roll ends
    const dipping = !reduced && state.current.animation === "Dodge" && state.current.dodgeUntil - state.current.tick > 5;
    rollDip.current += (Number(dipping) - rollDip.current) * (reduced ? 1 : 1 - Math.exp(-clampedDelta * 11));
    if (firstPerson.current && !bed) {
      // eye level, slightly forward of the neck; the body is hidden so it never blocks the view
      if (visual.current) visual.current.visible = false;
      const eye = p.y + 0.72 - guardEyeDrop.current - rollDip.current * 0.45;
      camera.position.set(
        p.x + Math.sin(yaw) * 0.12,
        eye,
        p.z + Math.cos(yaw) * 0.12,
      );
      camera.lookAt(
        camera.position.x + Math.sin(yaw) * Math.cos(pitch),
        eye - Math.sin(pitch + rollDip.current * 0.09),
        camera.position.z + Math.cos(yaw) * Math.cos(pitch),
      );
      camera.rotateZ(rollDip.current * 0.05);
      if (fpHands.current) {
        fpHands.current.visible = true;
        fpHands.current.position.copy(camera.position);
        fpHands.current.quaternion.copy(camera.quaternion);
        const nowMs = performance.now();
        const isMoving = animation === "Walk" || animation === "Run";
        if (fpRightHand.current && fpLeftHand.current) poseFirstPersonArms(fpRightHand.current, fpLeftHand.current, equipment, isMoving, nowMs, reduced);
        if (camera instanceof PerspectiveCamera && camera.aspect < 1.2) {
          const spread = Math.max(0.38, camera.aspect / 1.2);
          if (fpLeftHand.current) fpLeftHand.current.position.x *= spread;
          if (fpRightHand.current) fpRightHand.current.position.x *= spread;
        }
        const using = (nowMs - combat.drink) / DRINK_TIME_MS;
        if (using >= 0 && using < 1 && combat.using && fpLeftHand.current && fpRightHand.current)
          applyFirstPersonUsing(fpLeftHand.current, fpRightHand.current, usingKind(combat.using), using, combat.using !== equipment?.offhand, !!equipment?.weapon, reduced);
      }
      return;
    }
    if (fpHands.current) fpHands.current.visible = false;
    if (visual.current) visual.current.visible = true;
    // closer camera indoors so it stays inside the room
    camDist.current +=
      ((inside ? (inside.id === "castle" ? 5 : 3.2) : 5.4) - camDist.current) * (1 - Math.exp(-delta * 6));
    const dist = camDist.current;
    target.current.set(p.x, p.y + (bed ? 0.13 : 0.72), p.z);
    // rule of thirds: the hero stands left of centre and the way ahead stays open
    const shoulder = bed || seated.current ? 0 : dist * 0.14;
    desired.current.set(
      p.x - Math.sin(yaw) * dist * Math.cos(pitch) - Math.cos(yaw) * shoulder,
      p.y + (bed ? 1.35 + Math.sin(Math.max(0, pitch)) * dist : 0.86 + Math.sin(pitch) * dist),
      p.z - Math.cos(yaw) * dist * Math.cos(pitch) + Math.sin(yaw) * shoulder,
    );
    const nowMs = performance.now();
    const boxingActive = combat.boxingStance && nowMs - combat.lastPunchAt < BOXING_STANCE_TIMEOUT_MS;
    if (combat.boxingStance && !boxingActive) combat.boxingStance = false;
    if (bed || seated.current) {
      // facing was set with the bed or seat
    } else if (
      visual.current &&
      (nowMs - reach.start) / 1000 < REACH_TIME
    )
      visual.current.rotation.y = Math.atan2(reach.dx, reach.dz);
    // swing, guard, and idle boxing stance smoothly square up toward camera aim
    else if (
      visual.current &&
      (combat.defend || (nowMs - combat.attack) / 1000 < ATTACK_TIME)
    ) {
      const rot = visual.current.rotation, dy = yaw - rot.y;
      rot.y += Math.atan2(Math.sin(dy), Math.cos(dy)) * (reduced ? 1 : 1 - Math.exp(-clampedDelta * 26));
    } else if (
      visual.current &&
      boxingActive &&
      state.current.animation === "Idle"
    ) {
      const rot = visual.current.rotation, dy = yaw - rot.y;
      rot.y += Math.atan2(Math.sin(dy), Math.cos(dy)) * (reduced ? 1 : 1 - Math.exp(-clampedDelta * 10));
    }
    // Ultra-fast Rapier physics raycast (< 0.03ms vs full Three.js scene traversal & triangle intersection)
    const direction = directionRef.current.copy(desired.current).sub(target.current);
    const maxDistance = direction.length();
    direction.normalize();
    const mask = doorMask();
    const selfCollider = body.current.collider(0);
    const physicsRay = new rapier.Ray(
      { x: target.current.x, y: target.current.y, z: target.current.z },
      { x: direction.x, y: direction.y, z: direction.z },
    );
    const hit = world.castRay(
      physicsRay,
      maxDistance,
      false,
      rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      selfCollider ?? undefined,
      body.current,
      (other) => {
        const di = doorHandles.get(other.handle);
        return di === undefined || !doorIsOpen(mask, di);
      },
    );
    const hitDist = hit ? (hit.timeOfImpact ?? (hit as unknown as { toi?: number }).toi ?? maxDistance) : maxDistance;
    const targetDist = hit && hitDist > 0.45 ? Math.max(0.65, hitDist - 0.28) : maxDistance;
    // Asymmetric spring-arm: pull in quickly to prevent clipping, glide back smoothly when clear
    const pullSpeed = targetDist < activeCamDist.current ? 24 : 7.5;
    activeCamDist.current = reduced
      ? targetDist
      : activeCamDist.current + (targetDist - activeCamDist.current) * (1 - Math.exp(-clampedDelta * pullSpeed));
    desired.current.copy(target.current).addScaledVector(direction, activeCamDist.current);
    if (desired.current.y < 0.35) desired.current.y = 0.35;
    camera.position.lerp(
      desired.current,
      reduced ? 1 : 1 - Math.exp(-clampedDelta * 12),
    );
    // look past the hero, by less the closer a wall pushes the camera in
    const past = shoulder * Math.min(1, activeCamDist.current / maxDistance);
    camera.lookAt(target.current.x - Math.cos(yaw) * past, target.current.y, target.current.z + Math.sin(yaw) * past);
  }, -50);
  const rightWeapon = equipment?.weapon ?? null;
  const leftOffhand = equipment?.offhand ?? null;

  useLayoutEffect(() => {
    if (fpHands.current) drawInFront(fpHands.current);
  }, [rightWeapon, leftOffhand]);
  // gear surfaces are painted when they are uploaded: one a frame, so neither equipping nor the V key freezes the game
  useEffect(() => {
    const maps = new Set<Texture>();
    fpHands.current?.traverse((o) => {
      if (o instanceof Mesh) for (const value of Object.values(o.material)) if (value instanceof Texture) maps.add(value);
    });
    const waiting = [...maps];
    let frame = requestAnimationFrame(function upload() {
      const next = waiting.pop();
      if (!next) return;
      gl.initTexture(next);
      frame = requestAnimationFrame(upload);
    });
    return () => cancelAnimationFrame(frame);
  }, [gl, rightWeapon, leftOffhand]);

  useFrame(({ gl, scene, camera }, delta) => cinematicFor(gl, quality).render(gl, scene, camera as PerspectiveCamera, delta), 1);


  return (
    <>
      <RigidBody
        ref={body}
        type="kinematicPosition"
        colliders={false}
        position={initialPos}
        enabledRotations={[false, false, false]}
      >
        <CapsuleCollider args={[0.6, 0.3]} />
        <group ref={visual} position={[0, -0.9, 0]}>
          <Avatar
            appearance={appearance}
            equipment={equipment}
            animation={animation}
            sprinting={sprinting}
            sleeping={sleeping}
            shieldStamina={shieldStamina}
            reducedMotion={reduced}
            reaching
          />
        </group>
      </RigidBody>
      {/* First-person V-mode hands & equipped right/left hand weapons */}
      <group ref={fpHands} visible={false}>
        <FirstPersonArm armRef={fpRightHand} side={1} appearance={appearance} equipment={equipment} item={rightWeapon} reducedMotion={reduced} />
        <FirstPersonArm armRef={fpLeftHand} side={-1} appearance={appearance} equipment={equipment} item={leftOffhand} reducedMotion={reduced} />
        {isShield(equipment?.offhand) && <ShieldBarrier meshRef={fpBarrier} shield={equipment?.offhand}
          stamina={shieldStamina} reducedMotion={reduced} firstPerson />}
      </group>
    </>
  );
});
export default Player;
