import RAPIER from "@dimforge/rapier3d-compat";
import { BUILDINGS, canReachDoor, DOORS, DOOR_COLLIDERS, groundFloorBox, MAP_COLLIDERS, toWorld } from "@clash/shared";
import {
  initialMotion,
  stepMotion,
  WORLD_DT,
  type MotionState,
} from "@clash/shared/motion";
import type { GameInput } from "@clash/shared";

let ready: Promise<void> | undefined;
const groundFloors = BUILDINGS.map((building) => toWorld(building, groundFloorBox(building)));
export const initializePhysics = () => (ready ??= RAPIER.init());
interface Actor {
  doors: number; // bitmask of doors this player has open
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  motion: MotionState;
}
export class WorldPhysics {
  readonly world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  readonly actors = new Map<string, Actor>();
  // door colliders always exist; open doors are filtered out of each player's movement query
  readonly doorByHandle = new Map<number, number>();
  constructor() {
    this.world.timestep = WORLD_DT;
    for (const shape of MAP_COLLIDERS)
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(
          ...(shape.size.map((n) => n / 2) as [number, number, number]),
        ).setTranslation(...shape.position),
      );
    DOOR_COLLIDERS.forEach((shape, i) => {
      const c = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(
          ...(shape.size.map((n) => n / 2) as [number, number, number]),
        ).setTranslation(...shape.position),
      );
      this.doorByHandle.set(c.handle, i);
    });
    this.world.step();
  }
  add(id: string, position: { x: number; y: number; z: number }) {
    // Saved positions from before the floor collider existed may start inside its surface.
    for (const floor of groundFloors) {
      const standingY = floor.y + floor.h / 2 + 0.6 + 0.3 + 0.03;
      if (Math.abs(position.x - floor.x) <= floor.w / 2 &&
        Math.abs(position.z - floor.z) <= floor.d / 2 &&
        position.y >= 0.5 && position.y < standingY)
        position = { ...position, y: standingY };
    }
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
        position.x,
        position.y,
        position.z,
      ),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(0.6, 0.3),
      body,
    );
    const controller = this.world.createCharacterController(0.03);
    controller.enableAutostep(0.45, 0.2, true);
    controller.enableSnapToGround(0.3);
    controller.setMaxSlopeClimbAngle(Math.PI / 4);
    this.actors.set(id, {
      doors: 0,
      body,
      collider,
      controller,
      motion: initialMotion(position),
    });
  }
  move(id: string, input: GameInput) {
    const actor = this.actors.get(id);
    if (!actor) return;
    // accept door toggles only for doors the player is actually standing near
    if (input.doors !== undefined && input.doors !== actor.doors) {
      let next = actor.doors;
      const p = actor.motion;
      for (const d of DOORS)
        if (
          ((input.doors ^ actor.doors) >> d.index) & 1 &&
          canReachDoor(d, p.x, p.y, p.z, input.yaw, 2)
        )
          next ^= 1 << d.index;
      actor.doors = next;
    }
    actor.motion = stepMotion(actor.motion, input, (desired) => {
      actor.controller.computeColliderMovement(
        actor.collider,
        desired,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS |
          RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC |
          RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC,
        undefined,
        (c) => {
          const di = this.doorByHandle.get(c.handle);
          return di === undefined || !((actor.doors >> di) & 1);
        },
      );
      const delta = actor.controller.computedMovement();
      return {
        x: delta.x,
        y: delta.y,
        z: delta.z,
        grounded: actor.controller.computedGrounded(),
      };
    });
    actor.body.setNextKinematicTranslation(actor.motion);
  }
  step() {
    this.world.step();
  }
  remove(id: string) {
    const a = this.actors.get(id);
    if (a) {
      this.world.removeCharacterController(a.controller);
      this.world.removeRigidBody(a.body);
      this.actors.delete(id);
    }
  }
  close() {
    this.world.free();
    this.actors.clear();
  }
}
