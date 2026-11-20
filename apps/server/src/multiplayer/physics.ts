import RAPIER from "@dimforge/rapier3d-compat";
import { BUILDINGS, BUILD_PROJECTS, canReachDoor, constructionObstacles, DOORS, DOOR_COLLIDERS, groundFloorBox, MAP_COLLIDERS, JAIL_BOXES, JAIL_DOORS, projectBoxes, toWorld, type BuildProject, type ConstructionView, type Obstacle } from "@clash/shared";
import {
  initialMotion,
  NEUTRAL_INPUT,
  stepMotion,
  WORLD_DT,
  type MotionState,
} from "@clash/shared/motion";
import type { GameInput } from "@clash/shared";

let ready: Promise<void> | undefined;
const groundFloors = BUILDINGS.map((building) => toWorld(building, groundFloorBox(building)));
const mapHalfExtents = MAP_COLLIDERS.map((shape) => ({
  half: shape.size.map((n) => n / 2) as [number, number, number],
  position: shape.position,
}));
const doorHalfExtents = DOOR_COLLIDERS.map((shape) => ({
  half: shape.size.map((n) => n / 2) as [number, number, number],
  position: shape.position,
}));
export const initializePhysics = () => (ready ??= RAPIER.init());
interface Actor {
  combatYaw?: number;
  guardingUntil?: number;
  doors: number; // bitmask of doors this player has open
  checkedDoors: number;
  checkedConstruction: number;
  groundedRestTicks: number;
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
  private readonly constructionStages: ConstructionView = {};
  private readonly projectColliders = new Map<string, RAPIER.Collider[]>();
  private villageBoxes: Obstacle[] = MAP_COLLIDERS;
  private constructionRevision = 0;
  get obstacles() { return this.villageBoxes; }

  canBuild(project: BuildProject, stage: number) {
    const newParts = projectBoxes(project, stage).slice(projectBoxes(project, stage - 1).length);
    return newParts.every((box) => [...this.actors.values()].every(({ motion }) => (
      Math.abs(motion.x - box.x) > box.w / 2 + 0.34 || Math.abs(motion.z - box.z) > box.d / 2 + 0.34 || Math.abs(motion.y - box.y) > box.h / 2 + 0.92
    )));
  }

  setConstruction(stages: ConstructionView) {
    let changed = false;
    for (const project of BUILD_PROJECTS) {
      const stage = stages[project.id] ?? 0;
      if (stage === (this.constructionStages[project.id] ?? 0)) continue;
      this.constructionStages[project.id] = stage;
      for (const collider of this.projectColliders.get(project.id) ?? []) this.world.removeCollider(collider, false);
      this.projectColliders.set(project.id, projectBoxes(project, stage).map((box) => this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(box.w / 2, box.h / 2, box.d / 2).setTranslation(box.x, box.y, box.z),
      )));
      changed = true;
    }
    if (!changed) return;
    this.world.step();
    this.villageBoxes = [...MAP_COLLIDERS, ...constructionObstacles(stages)];
    this.constructionRevision++;
  }
  constructor(readonly jail = false) {
    this.world.timestep = WORLD_DT;
    for (const shape of jail ? JAIL_BOXES.map((b) => ({ half: b.size.map((n) => n / 2) as [number, number, number], position: b.position })) : mapHalfExtents)
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(...shape.half).setTranslation(
          ...shape.position,
        ),
      );
    (jail ? JAIL_DOORS.map((d) => ({ half: [d.w / 2, 2.5, d.d / 2] as [number, number, number], position: [d.x, 2.5, d.z] as [number, number, number] })) : doorHalfExtents).forEach((shape, i) => {
      const c = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(...shape.half).setTranslation(
          ...shape.position,
        ),
      );
      this.doorByHandle.set(c.handle, i);
    });
    this.world.step();
  }
  add(
    id: string,
    position: { x: number; y: number; z: number },
    stamina = 100,
  ) {
    // Saved positions from before the floor collider existed may start inside its surface.
    for (const floor of this.jail ? [] : groundFloors) {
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
      doors: 0, checkedDoors: -1, checkedConstruction: -1, groundedRestTicks: 0,
      body,
      collider,
      controller,
      motion: { ...initialMotion(position), stamina }, combatYaw: Math.PI,
    });
  }
  teleport(
    id: string,
    position: { x: number; y: number; z: number },
    stamina = 100,
  ) {
    const actor = this.actors.get(id);
    if (!actor) return;
    actor.motion = {
      ...initialMotion(position),
      tick: actor.motion.tick,
      stamina,
    };
    actor.groundedRestTicks = 0;
    actor.body.setTranslation(position, false);
    actor.body.setNextKinematicTranslation(position);
  }
  move(id: string, input: GameInput): boolean {
    const actor = this.actors.get(id);
    if (!actor) return false;
    if (input !== NEUTRAL_INPUT) {
      actor.combatYaw = input.yaw;
      actor.guardingUntil = input.block ? Date.now() + 500 : 0;
    }
    // accept door toggles only for doors the player is actually standing near
    if (!this.jail && input.doors !== undefined && input.doors !== actor.doors) {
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
    const m = actor.motion;
    // Fast-path: stationary grounded players with full stamina and no input skip Rapier queries.
    if (
      m.grounded &&
      m.stamina >= (m.maxStamina ?? 100) &&
      !m.exhausted &&
      !m.knockbackX && !m.knockbackZ &&
      m.vertical <= 0 &&
      actor.checkedDoors === actor.doors &&
      actor.checkedConstruction === this.constructionRevision &&
      actor.groundedRestTicks >= 3 &&
      m.dodgeUntil <= m.tick &&
      m.dodgeReady <= m.tick &&
      input.forward === 0 &&
      input.right === 0 &&
      !input.jump &&
      !input.dodge
    ) {
      m.tick += 1;
      m.animation = "Idle";
      m.jumpHeld = m.dodgeHeld = false;
      if (input.block) m.spentTick = m.tick;
      return false;
    }
    const prevX = m.x;
    const prevY = m.y;
    const prevZ = m.z;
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
    const stable = m.grounded && actor.motion.grounded && Math.abs(actor.motion.y - prevY) < 0.001 &&
      actor.motion.x === prevX && actor.motion.z === prevZ;
    actor.groundedRestTicks = stable ? actor.groundedRestTicks + 1 : 0;
    actor.checkedDoors = actor.doors;
    actor.checkedConstruction = this.constructionRevision;
    return (
      actor.motion.x !== prevX ||
      actor.motion.y !== prevY ||
      actor.motion.z !== prevZ
    );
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
