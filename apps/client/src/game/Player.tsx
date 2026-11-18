import { useEffect, useRef, useState } from "react";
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
  Raycaster,
  Vector3,
  type Group,
  type Mesh,
} from "three";
import {
  buildingAt,
  type GameInput,
  type Appearance,
  type Preferences,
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
import { cameraBlocker } from "./camera-collision";
import { bindExplorationControls } from "./controls";
import { findSeat, seated } from "./seats";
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
export default function Player({
  connection,
  appearance,
  preferences,
  blocked,
  onState,
  onCapture,
}: {
  connection: RealmConnection;
  appearance: Appearance;
  preferences: Preferences;
  blocked: boolean;
  onState: (state: PlayerState) => void;
  onCapture: (locked: boolean) => void;
}) {
  const body = useRef<RapierRigidBody>(null);
  const visual = useRef<Group>(null);
  const keys = useRef(new Set<string>());
  const look = useRef({ yaw: Math.PI, pitch: 0.12 });
  const initial = useRef(connection.latest?.self ?? initialMotion());
  const state = useRef<MotionState>({ ...initial.current });
  const pending = useRef<WorldInput[]>([]);
  const epoch = useRef("");
  const lastSnapshot = useRef(-1);
  const hudTick = useRef(0);
  const camDist = useRef(7);
  const firstPerson = useRef(false); // V toggles between third and first person
  const [animation, setAnimation] = useState<AnimationName>("Idle");
  const { world, rapier } = useRapier();
  const { camera, gl, scene } = useThree();
  const controller = useRef<ReturnType<
    typeof world.createCharacterController
  > | null>(null);
  const raycaster = useRef(new Raycaster());
  const cameraTargets = useRef<Mesh[]>([]);
  const desired = useRef(new Vector3()),
    target = useRef(new Vector3()),
    renderedPosition = useRef(new Vector3());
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
      onClear: () => { combat.defend = false; },
    });
    // only while the camera is captured, so the capturing click itself never swings
    const press = (event: MouseEvent) => {
      if (document.pointerLockElement !== gl.domElement || blocked || seated.current) return;
      if (event.button === 0) combat.defend = true;
      if (
        event.button === 2 &&
        performance.now() - combat.attack > ATTACK_TIME * 1000
      )
        combat.attack = performance.now();
    };
    const release = (event: MouseEvent) => {
      if (event.button === 0) combat.defend = false;
    };
    const noMenu = (event: MouseEvent) => event.preventDefault();
    document.addEventListener("mousedown", press);
    document.addEventListener("mouseup", release);
    gl.domElement.addEventListener("contextmenu", noMenu);
    return () => {
      disposeControls();
      document.removeEventListener("mousedown", press);
      document.removeEventListener("mouseup", release);
      gl.domElement.removeEventListener("contextmenu", noMenu);
    };
  }, [blocked, preferences.bindings, preferences.sensitivity, gl, onCapture]);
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
  // E: stand up if seated, else open / close the nearest door, else sit on the nearest seat
  useEffect(() => {
    const interact = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyE" ||
        event.repeat ||
        blocked ||
        connection.getView().status !== "connected" ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      )
        return;
      if (seated.current) {
        seated.current = null;
        return;
      }
      if (performance.now() - reach.start < REACH_TIME * 1000) return;
      const s = state.current,
        d = nearestDoor(s.x, s.y, s.z, look.current.yaw);
      if (!d) {
        seated.current = s.grounded ? findSeat(s.x, s.y, s.z) : null;
        if (seated.current) combat.defend = false;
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
    const simulate = (motion: MotionState, input: GameInput) => {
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
    if (
      snapshot.serverTick !== lastSnapshot.current ||
      snapshot.locationRevision !== epoch.current
    ) {
      if (snapshot.locationRevision !== epoch.current) {
        pending.current = [];
        epoch.current = snapshot.locationRevision;
      }
      pending.current = pending.current.filter(
        (p) => p.inputSeq > snapshot.lastProcessedInputSeq,
      );
      state.current = { ...snapshot.self };
      for (const command of pending.current)
        state.current = simulate(state.current, command.input);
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
        };
    const command = connection.sendInput(input);
    if (command) {
      pending.current.push(command);
      if (pending.current.length > 120) pending.current.shift();
      state.current = simulate(state.current, input);
    }
    rigid.setNextKinematicTranslation({
      x: state.current.x,
      y: state.current.y,
      z: state.current.z,
    });
    if (animation !== state.current.animation)
      setAnimation(state.current.animation);
    if (++hudTick.current % 3 === 0)
      onState({
        ...state.current,
        seated: !!seated.current,
        yaw: look.current.yaw,
        serverX: snapshot.self.x,
        serverZ: snapshot.self.z,
        pendingInputs: pending.current.length,
      });
  });
  useFrame((_, delta) => {
    if (!body.current) return;
    if (visual.current) {
      // turn toward the movement direction the short way round instead of snapping to it
      const rot = visual.current.rotation,
        d = state.current.facing - rot.y;
      rot.y += Math.atan2(Math.sin(d), Math.cos(d)) * (reduced ? 1 : 1 - Math.exp(-delta * 12));
    }
    // Follow the same interpolated transform the player sees, not the fixed physics tick.
    const p = renderedPosition.current;
    if (visual.current?.parent) visual.current.parent.getWorldPosition(p);
    else p.copy(body.current.translation());
    // seated: the body stays where the player stood; the visible character moves onto the seat
    const seat = seated.current;
    if (seat && Math.hypot(seat.x - p.x, seat.z - p.z) > 2) seated.current = null; // moved away (server correction)
    if (visual.current) {
      if (seated.current && seat) {
        visual.current.position.set(seat.x - p.x, seat.base - p.y, seat.z - p.z);
        visual.current.rotation.y = seat.yaw;
        p.set(seat.x, seat.base + 0.9, seat.z); // camera follows the seated character
      } else visual.current.position.set(0, -0.9, 0);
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
      return;
    }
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
    if (seated.current) {
      // facing was set with the seat
    } else if (
      visual.current &&
      (performance.now() - reach.start) / 1000 < REACH_TIME
    )
      visual.current.rotation.y = Math.atan2(reach.dx, reach.dz);
    // swing and guard toward where the camera looks
    else if (
      visual.current &&
      (combat.defend ||
        (performance.now() - combat.attack) / 1000 < ATTACK_TIME)
    )
      visual.current.rotation.y = yaw;
    // Raycast only opaque authored obstacles; terrain stays below the intended eye line.
    const direction = desired.current.clone().sub(target.current);
    const distance = direction.length();
    raycaster.current.set(target.current, direction.normalize());
    raycaster.current.far = distance;
    const hit = cameraBlocker(scene.children, raycaster.current, camera, cameraTargets.current);
    if (hit)
      desired.current
        .copy(target.current)
        .addScaledVector(direction, Math.max(0.6, hit.distance - 0.25));
    camera.position.lerp(
      desired.current,
      reduced ? 1 : 1 - Math.exp(-delta * 9),
    );
    camera.lookAt(target.current);
  }, -50);
  return (
    <RigidBody
      ref={body}
      type="kinematicPosition"
      colliders={false}
      position={[initial.current.x, initial.current.y, initial.current.z]}
      enabledRotations={[false, false, false]}
    >
      <CapsuleCollider args={[0.6, 0.3]} />
      <group ref={visual} position={[0, -0.9, 0]}>
        <Avatar appearance={appearance} animation={animation} reaching />
      </group>
    </RigidBody>
  );
}
