import { memo, useEffect, useMemo, useRef, useState } from "react";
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
  PerspectiveCamera,
  Vector3,
  type Group,
  type Mesh,
} from "three";
import {
  SKIN_COLORS,
  buildingAt,
  ARENA_STEWARD_ID, nearArenaSteward, nearbyCrop,
  CIVIC_RANGE,
  CIVIC_STRIKE_COOLDOWN_MS,
  ITEM_DEFINITIONS, DRINK_TIME_MS, STRIKE_CONTACT_MS, isPotion, isShield, ELEMENT_COLORS,
  instrumentAbility, isArtisanGear, weaponAbility, type ArtisanGearId,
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
  doorHandles,
  doorMask,
  isDoorOpen,
  nearestDoor,
  reach,
  toggleDoor,
  view,
} from "./doors";
import { bindExplorationCombat, bindExplorationControls } from "./controls";
import { nearbyCivicTarget } from "./civic-target";
import { findSeat, seated } from "./seats";
import { createGearModel } from "./GearModel";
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
  blocked,
  onState,
  onCapture,
}: {
  connection: RealmConnection;
  appearance: Appearance;
  equipment?: PublicEquippedItems;
  preferences: Preferences;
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
  const fpPotion = useRef<Group>(null);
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
  const camDist = useRef(7);
  const activeCamDist = useRef(7);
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
  useEffect(() => {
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
    const disposeControls = bindExplorationControls({
      keyboard: window, pointer: document, canvas: gl.domElement, keys: keys.current,
      bindings: preferences.bindings, sensitivity: preferences.sensitivity, look: look.current,
      blocked: () => blocked, firstPerson: () => firstPerson.current, onCapture,
      onMovementKey: () => { seated.current = null; },
      onClear: () => { combat.defend = false; combat.attack = -10000; combat.drink = -10000; },
    });
    let contactTimer: ReturnType<typeof setTimeout> | undefined;
    let drinkTimer: ReturnType<typeof setTimeout> | undefined;
    let strikeReadyAt = 0;
    const attack = (hand: "weapon" | "offhand") => {
      const now = performance.now(), inventory = connection.getView().inventory;
      const sparring = connection.latest?.civic?.arena?.player === "fighting";
      if (now < strikeReadyAt || now - combat.drink < DRINK_TIME_MS) return;
      const held = sparring ? null : inventory.publicEquipment[hand];
      if (held && ITEM_DEFINITIONS[held].category !== "weapon" && !isPotion(held)) return;
      const profile = weaponAbility(held);
      const throwing = isPotion(held);
      strikeReadyAt = now + (throwing ? 1500 : profile?.cooldownMs ?? CIVIC_STRIKE_COOLDOWN_MS);
      combat.defend = false; combat.attack = now; combat.attackHand = hand;
      // Bare-hand punch enters boxing stance (auto-relaxes after 4s) and chains natural 4-punch boxing combos
      const hasAnyWeapon = !sparring && (
        (inventory.publicEquipment.weapon && ITEM_DEFINITIONS[inventory.publicEquipment.weapon].category === "weapon") ||
        (inventory.publicEquipment.offhand && (ITEM_DEFINITIONS[inventory.publicEquipment.offhand].category === "weapon" || isShield(inventory.publicEquipment.offhand)))
      );
      if (!held && !hasAnyWeapon) {
        const withinCombo = now - combat.lastPunchAt < 1250;
        const prev = withinCombo ? combat.punchKind : null;
        if (hand === "offhand") {
          combat.punchKind = prev === "cross" || prev === "jab" ? "hook" : "jab";
        } else if (prev === "jab") {
          combat.punchKind = "cross";
        } else if (prev === "cross") {
          combat.punchKind = "hook";
        } else if (prev === "hook") {
          combat.punchKind = "uppercut";
        } else if (prev === "uppercut") {
          combat.punchKind = "jab";
        } else {
          combat.punchKind = "cross";
        }
        combat.lastPunchAt = now;
        combat.boxingStance = true;
      } else if (held) {
        combat.boxingStance = false;
      }
      const stackId = inventory.equipment[hand];
      contactTimer = setTimeout(() => {
        if (blocked || combat.attack !== now || (connection.latest?.civic?.arena?.player === "fighting") !== sparring || (!sparring && connection.getView().inventory.equipment[hand] !== stackId)) return;
        const target = nearbyCivicTarget(connection.latest, connection.userId, true, look.current.yaw, throwing ? 8 : profile?.range ?? CIVIC_RANGE, false, profile?.minimumDot);
        if (target) connection.civicCommand(throwing ? "throw_potion" : "strike", target.id, "complete", crypto.randomUUID(), undefined, hand);
      }, profile?.contactMs ?? STRIKE_CONTACT_MS);
    };
    const disposeCombat = bindExplorationCombat({
      pointer: document, canvas: gl.domElement, blocked: () => blocked || !!seated.current,
      onGuard: (active) => { combat.defend = active; },
      onAttack: () => attack("weapon"),
      onLeftAction: () => {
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
          if (!stackId) return;
          combat.defend = false; combat.drink = now;
          drinkTimer = setTimeout(() => {
            if (combat.drink === now && connection.getView().inventory.equipment.offhand === stackId) connection.consumeItem(stackId);
          }, 750);
        } else if (isShield(offhand)) {
          if (now - combat.attack >= CIVIC_STRIKE_COOLDOWN_MS) combat.defend = true;
        } else attack("offhand");
      },
    });
    return () => {
      disposeControls();
      disposeCombat();
      clearTimeout(contactTimer); clearTimeout(drinkTimer); combat.defend = false;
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
      const inJail = connection.latest?.civic?.zone === "jail";
      const arena = connection.latest?.civic?.arena;
      if (arena?.player) {
        connection.civicCommand("spar_leave", ARENA_STEWARD_ID);
        return;
      }
      if (arena && nearArenaSteward(s)) {
        connection.civicCommand("spar_join", ARENA_STEWARD_ID);
        return;
      }
      const crop = nearbyCrop(s, connection.latest?.civic?.crops ?? []);
      if (crop) {
        if (crop.stage === 3) {
          reach.start = performance.now();
          reach.dx = crop.x - s.x;
          reach.dz = crop.z - s.z;
          connection.civicCommand("harvest_crop", crop.id);
        }
        return;
      }
      const groundDrop = connection
        .getView()
        .groundDrops.find(
          (d) =>
            d.zone === (inJail ? "jail" : "village") &&
            Math.hypot(d.x - s.x, d.z - s.z) <= 3.0,
        );
      if (groundDrop) {
        reach.start = performance.now();
        reach.dx = groundDrop.x - s.x;
        reach.dz = groundDrop.z - s.z;
        connection.pickupGroundDrop(groundDrop.id);
        return;
      }
      const zoneNodes = connection
        .getView()
        .nodes.filter((n) =>
          inJail ? n.id.startsWith("jail-node-") : !n.id.startsWith("jail-node-"),
        );
      const node = nearestResourceNode(
        zoneNodes,
        s.x,
        s.y,
        s.z,
        undefined,
        !inJail,
      );
      if (node) {
        reach.start = performance.now();
        reach.dx = node.x - s.x;
        reach.dz = node.z - s.z;
        connection.interact(node.id);
        return;
      }
      if (inJail) return;
      if (performance.now() - reach.start < REACH_TIME * 1000) return;
      const d = nearestDoor(s.x, s.y, s.z, look.current.yaw);
      if (!d) {
        seated.current = s.grounded ? findSeat(s.x, s.y, s.z) : null;
        if (seated.current) { combat.defend = false; combat.boxingStance = false; }
        return;
      }
      // never close a door on yourself
      if (isDoorOpen(d.index) && Math.hypot(s.x - d.x, s.z - d.z) < 0.9) return;
      reach.start = performance.now();
      reach.dx = d.x - s.x;
      reach.dz = d.z - s.z;
      window.setTimeout(() => {
        const current = state.current;
        const reachable = nearestDoor(current.x, current.y, current.z, look.current.yaw);
        if (reachable?.index === d.index) toggleDoor(d.index);
      }, 280);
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
    const simulate = (motion: MotionState, input: GameInput) => {
      // Fast-path: stationary grounded idle with no forces skips Rapier WASM queries completely (0.00ms!)
      if (
        motion.grounded &&
        !motion.knockbackX &&
        !motion.knockbackZ &&
        motion.vertical <= 0 &&
        motion.dodgeUntil <= motion.tick &&
        input.forward === 0 &&
        input.right === 0 &&
        !input.jump &&
        !input.dodge
      ) {
        const next = { ...motion, tick: motion.tick + 1, animation: "Idle" as const, jumpHeld: false, dodgeHeld: false };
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
            return di === undefined || !(((input.doors ?? 0) >> di) & 1);
          },
        );
        return { ...c.computedMovement(), grounded: c.computedGrounded() };
      });
    };
    const snapshot = connection.latest;
    const sparring = snapshot.civic?.arena?.player === "fighting";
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
    const importantChange = state.current.grounded !== lastGrounded.current || seatedNow !== lastSeated.current;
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
    p.add(reconcileOffset.current);
    // seated: the body stays where the player stood; the visible character moves onto the seat
    const seat = seated.current;
    if (seat && Math.hypot(seat.x - p.x, seat.z - p.z) > 2) seated.current = null; // moved away (server correction)
    if (visual.current) {
      if (seated.current && seat) {
        visual.current.position.set(seat.x - p.x, seat.base - p.y, seat.z - p.z);
        visual.current.rotation.y = seat.yaw;
        p.set(seat.x, seat.base + 0.9, seat.z); // camera follows the seated character
      } else {
        visual.current.position.set(reconcileOffset.current.x, -0.9 + reconcileOffset.current.y, reconcileOffset.current.z);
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
    if (firstPerson.current) {
      // eye level, slightly forward of the neck; the body is hidden so it never blocks the view
      if (visual.current) visual.current.visible = false;
      const eye = p.y + 0.72;
      camera.position.set(
        p.x + Math.sin(yaw) * 0.12,
        eye,
        p.z + Math.cos(yaw) * 0.12,
      );
      camera.lookAt(
        camera.position.x + Math.sin(yaw) * Math.cos(pitch),
        eye - Math.sin(pitch),
        camera.position.z + Math.cos(yaw) * Math.cos(pitch),
      );
      if (fpHands.current) {
        fpHands.current.visible = true;
        fpHands.current.position.copy(camera.position);
        fpHands.current.quaternion.copy(camera.quaternion);
        const nowMs = performance.now();
        if (fpPotion.current) fpPotion.current.visible = isPotion(equipment?.offhand) || nowMs - combat.drink < DRINK_TIME_MS;
        const isMoving = animation === "Walk" || animation === "Run";
        const bob = isMoving ? Math.sin(nowMs * 0.012) * 0.018 : Math.sin(nowMs * 0.003) * 0.005;
        const atkElapsed = (nowMs - combat.attack) / 1000;
        const atkSwing =
          atkElapsed >= 0 && atkElapsed < ATTACK_TIME
            ? Math.sin((atkElapsed / ATTACK_TIME) * Math.PI)
            : 0;
        const atkP = atkElapsed / ATTACK_TIME;
        const punchEnv =
          atkP >= 0 && atkP < 0.85
            ? atkP < 0.12
              ? -(atkP / 0.12) * 0.12
              : atkP < 0.34
                ? -0.12 + 1.12 * (1 - (1 - (atkP - 0.12) / 0.22) ** 3)
                : atkP < 0.44
                  ? 1
                  : 1 - (atkP - 0.44) / 0.41
            : 0;
        const fpBoxing = combat.boxingStance && nowMs - combat.lastPunchAt < BOXING_STANCE_TIMEOUT_MS;
        const guardLift = fpBoxing ? 1 : 0;
        const weaponIn = (id?: string | null) => !!id && ITEM_DEFINITIONS[id as keyof typeof ITEM_DEFINITIONS].category === "weapon";
        const rightBare = !weaponIn(equipment?.weapon);
        const leftBare = !equipment?.offhand;
        const pk = combat.punchKind;
        if (fpRightHand.current) {
          if (rightBare) {
            const j = pk === "cross" || pk === "uppercut" ? punchEnv : 0;
            const upper = pk === "uppercut" ? j : 0;
            const cross = pk === "cross" ? j : 0;
            fpRightHand.current.position.set(
              0.24 - cross * 0.18 - upper * 0.15,
              -0.27 + guardLift * 0.08 + bob + cross * 0.09 + (upper < 0 ? upper * 0.45 : upper * 0.22),
              -0.44 + guardLift * 0.02 - cross * 0.38 - Math.max(0, upper) * 0.22,
            );
            fpRightHand.current.rotation.set(-0.1 + cross * 0.15 + upper * 0.5, 0.2 - cross * 0.25, 0.15 - cross * 0.65);
          } else {
            const swing = combat.attackHand === "weapon" ? atkSwing : 0;
            fpRightHand.current.position.set(0.32, -0.26 + bob, -0.46 - swing * 0.14);
            fpRightHand.current.rotation.set(-0.35 - swing * 1.15, 0.25 + swing * 0.5, 0.15);
          }
        }
        if (fpLeftHand.current && leftBare && !combat.defend && nowMs - combat.drink >= DRINK_TIME_MS) {
          const j = pk === "jab" || pk === "hook" ? punchEnv : 0;
          const jab = pk === "jab" ? j : 0;
          const hook = pk === "hook" ? j : 0;
          fpLeftHand.current.position.set(
            -0.24 + jab * 0.18 + (hook < 0 ? hook * 0.55 : hook * 0.36),
            -0.27 + guardLift * 0.08 + bob + jab * 0.08 + Math.max(0, hook) * 0.07,
            -0.44 + guardLift * 0.04 - jab * 0.36 - Math.sin(Math.max(0, hook) * Math.PI) * 0.18,
          );
          fpLeftHand.current.rotation.set(-0.1 + jab * 0.15, -0.2 + jab * 0.25 + hook * 0.7, -0.15 + jab * 0.65 + hook * 0.35);
        } else if (fpLeftHand.current) {
          const blocking = combat.defend ? 1 : 0;
          const swing = combat.attackHand === "offhand" ? atkSwing : 0;
          const drinkTime = (nowMs - combat.drink) / DRINK_TIME_MS;
          const drink = drinkTime >= 0 && drinkTime < 1 ? Math.min(1, drinkTime / 0.28, (1 - drinkTime) / 0.25) : 0;
          fpLeftHand.current.position.set(
            -0.32 + blocking * 0.14 + drink * 0.22,
            -0.28 + bob + blocking * 0.12 + drink * 0.22,
            -0.46 + blocking * 0.04 + drink * 0.28 - swing * 0.14,
          );
          fpLeftHand.current.rotation.set(-0.25 + blocking * 0.15 - swing * 1.15 + drink * 1.2, -0.25 + blocking * 0.75 - swing * 0.5, -0.15 - drink * 0.4);
        }
        if (fpBarrier.current) {
          fpBarrier.current.visible = combat.defend && isShield(equipment?.offhand);
        }
      }
      return;
    }
    if (fpHands.current) fpHands.current.visible = false;
    if (visual.current) visual.current.visible = true;
    // closer camera indoors so it stays inside the room
    camDist.current +=
      ((inside ? (inside.id === "castle" ? 5.6 : 3.4) : 7) - camDist.current) * (1 - Math.exp(-delta * 6));
    const dist = camDist.current;
    target.current.set(p.x, p.y + 0.9, p.z);
    desired.current.set(
      p.x - Math.sin(yaw) * dist * Math.cos(pitch),
      p.y + 1.1 + Math.sin(pitch) * dist,
      p.z - Math.cos(yaw) * dist * Math.cos(pitch),
    );
    const nowMs = performance.now();
    const boxingActive = combat.boxingStance && nowMs - combat.lastPunchAt < BOXING_STANCE_TIMEOUT_MS;
    if (combat.boxingStance && !boxingActive) combat.boxingStance = false;
    if (seated.current) {
      // facing was set with the seat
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
        return di === undefined || !((mask >> di) & 1);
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
    camera.lookAt(target.current);
  }, -50);
  const skinColor = SKIN_COLORS[appearance.skin] ?? "#d7a279";
  const sleeveColor =
    equipment?.chest === "guard_uniform"
      ? "#9c2b2b"
      : equipment?.chest === "leather_tunic"
        ? "#6b472b"
        : equipment?.chest === "chest_armor"
          ? "#7c8996"
          : "#534131";
  const rightWeapon = equipment?.weapon ?? null;
  const leftOffhand = equipment?.offhand ?? null;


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
            reaching
          />
        </group>
      </RigidBody>
      {/* First-person V-mode hands & equipped right/left hand weapons */}
      <group ref={fpHands} visible={false}>
        <group ref={fpRightHand} position={[0.32, -0.26, -0.46]} rotation={[-0.35, 0.25, 0.15]}>
          <mesh position={[0, -0.06, 0.14]} rotation={[Math.PI / 2, 0, 0]}>
            <capsuleGeometry args={[0.048, 0.22, 4, 8]} />
            <meshStandardMaterial color={sleeveColor} roughness={0.85} />
          </mesh>
          <mesh position={[0, -0.02, -0.02]}>
            <sphereGeometry args={[0.055, 10, 10]} />
            <meshStandardMaterial color={skinColor} roughness={0.75} />
          </mesh>
          {isArtisanGear(rightWeapon) ? <HeldGear itemId={rightWeapon} /> : rightWeapon && ITEM_DEFINITIONS[rightWeapon].category === "weapon" && <HeldSword itemId={rightWeapon} />}
        </group>
        <group ref={fpLeftHand} position={[-0.32, -0.28, -0.46]} rotation={[-0.25, -0.25, -0.15]}>
          <mesh position={[0, -0.06, 0.14]} rotation={[Math.PI / 2, 0, 0]}>
            <capsuleGeometry args={[0.048, 0.22, 4, 8]} />
            <meshStandardMaterial color={sleeveColor} roughness={0.85} />
          </mesh>
          <mesh position={[0, -0.02, -0.02]}>
            <sphereGeometry args={[0.055, 10, 10]} />
            <meshStandardMaterial color={skinColor} roughness={0.75} />
          </mesh>
          {isArtisanGear(leftOffhand) ? <HeldGear itemId={leftOffhand} /> : leftOffhand && ITEM_DEFINITIONS[leftOffhand].category === "weapon" && <HeldSword itemId={leftOffhand} />}
          <group ref={fpPotion} visible={isPotion(leftOffhand)} position={[0, 0.03, -0.05]}>
            <mesh><sphereGeometry args={[0.065, 12, 10]} /><meshStandardMaterial color={leftOffhand && ITEM_DEFINITIONS[leftOffhand].element ? ELEMENT_COLORS[ITEM_DEFINITIONS[leftOffhand].element!] : "#be343b"} roughness={0.18} /></mesh>
            <mesh position={[0, 0.075, 0]}><cylinderGeometry args={[0.02, 0.025, 0.07, 10]} /><meshStandardMaterial color="#bacbd0" metalness={0.4} roughness={0.2} /></mesh>
          </group>
          {leftOffhand === "wooden_shield" && (
            <group position={[0.04, 0.04, -0.08]} rotation={[0, 0.45, 0]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.19, 0.19, 0.032, 16]} />
                <meshStandardMaterial color="#8c6239" roughness={0.8} />
              </mesh>
              <mesh position={[0, 0, -0.02]}>
                <sphereGeometry args={[0.045, 10, 8]} />
                <meshStandardMaterial color="#8a96a3" metalness={0.7} roughness={0.35} />
              </mesh>
            </group>
          )}
          {(leftOffhand === "iron_shield" || leftOffhand === "fire_shield" || leftOffhand === "lightning_shield") && (
            <group position={[0.04, 0.04, -0.08]} rotation={[0, 0.45, 0]}>
              <mesh>
                <boxGeometry args={[0.28, 0.38, 0.036]} />
                <meshStandardMaterial color={leftOffhand && ITEM_DEFINITIONS[leftOffhand].element ? ELEMENT_COLORS[ITEM_DEFINITIONS[leftOffhand].element!] : "#8a96a3"} metalness={0.75} roughness={0.3} />
              </mesh>
              <mesh position={[0, 0, -0.022]}>
                <boxGeometry args={[0.04, 0.32, 0.015]} />
                <meshStandardMaterial color="#c7a354" metalness={0.75} roughness={0.3} />
              </mesh>
            </group>
          )}
        </group>
        <mesh ref={fpBarrier} position={[0, -0.05, -0.68]} visible={false}>
          <sphereGeometry args={[0.52, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
          <meshStandardMaterial
            color="#60efff"
            emissive="#0ea5e9"
            emissiveIntensity={1.6}
            transparent
            opacity={0.28}
            depthWrite={false}
          />
        </mesh>
      </group>
    </>
  );
});
export default Player;

function HeldGear({ itemId }: { itemId: ArtisanGearId }) {
  const model = useMemo(() => createGearModel(itemId), [itemId]);
  return <group rotation={[-0.55, 0, -0.2]} scale={0.65}><primitive object={model} /></group>;
}

function HeldSword({ itemId }: { itemId: NonNullable<PublicEquippedItems["weapon"]> }) {
  const bladeColor = ITEM_DEFINITIONS[itemId].element ? ELEMENT_COLORS[ITEM_DEFINITIONS[itemId].element!] : itemId === "wooden_sword" ? "#8c6239" : itemId === "stone_sword" ? "#8f9499" : itemId === "gem_sword" ? "#54d0ff" : "#d8e2ec";
  return (<group position={[0, 0.04, -0.04]} rotation={[-0.55, 0, 0]}>
              <mesh position={[0, 0, 0]}>
                <cylinderGeometry args={[0.018, 0.018, 0.14, 8]} />
                <meshStandardMaterial color="#4e3422" roughness={0.8} />
              </mesh>
              <mesh position={[0, 0.08, 0]}>
                <boxGeometry args={[0.16, 0.03, 0.04]} />
                <meshStandardMaterial
                  color={itemId === "wooden_sword" ? "#6d4c2f" : "#c7a354"}
                  metalness={itemId === "wooden_sword" ? 0.1 : 0.7}
                  roughness={0.35}
                />
              </mesh>
              <mesh position={[0, 0.36, 0]}>
                <boxGeometry args={[0.055, 0.54, 0.016]} />
                <meshStandardMaterial
                  color={bladeColor}
                  emissive={ITEM_DEFINITIONS[itemId].element ? bladeColor : itemId === "gem_sword" ? "#1e7fa8" : "#000000"}
                  metalness={itemId === "wooden_sword" || itemId === "stone_sword" ? 0.1 : 0.75}
                  roughness={0.3}
                />
              </mesh>
            </group>);
}
