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
  type Object3D,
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
  REACH_TIME,
  doorHandles,
  doorMask,
  isDoorOpen,
  nearestDoor,
  reach,
  toggleDoor,
  view,
} from "./doors";
export interface PlayerState {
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
  const desired = useRef(new Vector3()),
    target = useRef(new Vector3()),
    renderedPosition = useRef(new Vector3());
  const reduced =
    preferences.reducedMotion ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
    const down = (event: KeyboardEvent) => {
      if (
        blocked ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
        return;
      if (Object.values(preferences.bindings).includes(event.code)) {
        event.preventDefault();
        keys.current.add(event.code);
      }
    };
    const up = (event: KeyboardEvent) => keys.current.delete(event.code);
    const clear = () => {
      keys.current.clear();
    };
    const move = (event: MouseEvent) => {
      if (document.pointerLockElement !== gl.domElement || blocked) return;
      look.current.yaw -= event.movementX * 0.002 * preferences.sensitivity;
      look.current.pitch = MathUtils.clamp(
        look.current.pitch + event.movementY * 0.002 * preferences.sensitivity,
        firstPerson.current ? -1.4 : -0.18,
        firstPerson.current ? 1.4 : 0.9,
      );
    };
    const lock = () => {
      onCapture(document.pointerLockElement === gl.domElement);
      clear();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    document.addEventListener("mousemove", move);
    document.addEventListener("pointerlockchange", lock);
    return () => {
      clear();
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
      document.removeEventListener("mousemove", move);
      document.removeEventListener("pointerlockchange", lock);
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
  // E: reach out and open / close the nearest door (same key both ways)
  useEffect(() => {
    const interact = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyE" ||
        event.repeat ||
        blocked ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        performance.now() - reach.start < REACH_TIME * 1000
      )
        return;
      const s = state.current,
        d = nearestDoor(s.x, s.y, s.z);
      if (!d) return;
      // never close a door on yourself
      if (isDoorOpen(d.index) && Math.hypot(s.x - d.x, s.z - d.z) < 0.9) return;
      reach.start = performance.now();
      reach.dx = d.x - s.x;
      reach.dz = d.z - s.z;
      window.setTimeout(() => toggleDoor(d.index), 280);
    };
    window.addEventListener("keydown", interact);
    return () => window.removeEventListener("keydown", interact);
  }, [blocked]);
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
    const input: GameInput = blocked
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
    if (
      visual.current &&
      (performance.now() - reach.start) / 1000 < REACH_TIME
    )
      visual.current.rotation.y = Math.atan2(reach.dx, reach.dz);
    // Raycast only opaque authored obstacles; terrain stays below the intended eye line.
    const direction = desired.current.clone().sub(target.current);
    const distance = direction.length();
    raycaster.current.set(target.current, direction.normalize());
    raycaster.current.far = distance;
    // Lod groups flagged cameraRoot hold the real obstacle meshes (houses, rocks); skip hidden ones
    const obstacles = scene.children.filter(
      (item) =>
        item.visible &&
        (item.userData.cameraObstacle || item.userData.cameraRoot),
    );
    // an obstacle is flagged somewhere up its chain and visible all the way up
    // (hidden things, e.g. the roof while you are indoors, must not block the camera)
    const isObstacle = (o: Object3D): boolean => {
      let flagged = false;
      for (let x: Object3D | null = o; x; x = x.parent) {
        if (!x.visible) return false;
        if (x.userData.cameraObstacle) flagged = true;
      }
      return flagged;
    };
    const hit = raycaster.current
      .intersectObjects(obstacles, true)
      .find((h) => h.distance > 0.45 && isObstacle(h.object));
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
