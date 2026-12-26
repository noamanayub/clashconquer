import RAPIER from "@dimforge/rapier3d-compat";
import { BUILDINGS, BUILD_PROJECTS, canReachDoor, constructionObstacles, DOORS, DOOR_COLLIDERS, groundFloorBox, MAP_COLLIDERS, JAIL_BOXES, JAIL_DOORS, MONSTER_VALLEY_BOXES, projectBoxes, toWorld, WORLD_HALF, type BuildProject, type CivicZone, type ConstructionView, type Obstacle } from "@clash/shared";
import {
  initialMotion,
  NEUTRAL_INPUT,
  stepMotion,
  WORLD_DT,
  type MotionState,
} from "@clash/shared/motion";
import type { GameInput } from "@clash/shared";
import { doorIsOpen, doorWord, DOOR_WORD_COUNT, DOORS_PER_WORD, withDoorOpen, type DoorState } from "@clash/shared";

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
const MV_GROUND_TILE = 120;
const monsterValleyGround = (() => {
  const tiles: Obstacle[] = [];
  for (let x = -WORLD_HALF; x < WORLD_HALF; x += MV_GROUND_TILE) {
    for (let z = -WORLD_HALF; z < WORLD_HALF; z += MV_GROUND_TILE) {
      tiles.push({
        id: `mv-ground-${x}-${z}`,
        position: [x + MV_GROUND_TILE / 2, -0.5, z + MV_GROUND_TILE / 2],
        size: [MV_GROUND_TILE, 1, MV_GROUND_TILE],
      });
    }
  }
  return tiles;
})();
const monsterValleyObstacles: Obstacle[] = MONSTER_VALLEY_BOXES.map((b, i) => ({
  id: `mv-box-${i}`,
  position: b.position,
  size: b.size,
}));
interface Actor {
  combatYaw?: number;
  guardingUntil?: number;
  doors: DoorState;
  checkedDoors: DoorState;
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
  readonly zone: CivicZone;
  get jail(): boolean { return this.zone === "jail"; }
  constructor(zone: CivicZone | boolean = "village") {
    this.zone = zone === true ? "jail" : zone === false ? "village" : zone;
    this.world.timestep = WORLD_DT;
    if (this.zone === "monster_valley") {
      this.villageBoxes = monsterValleyObstacles;
      for (const tile of monsterValleyGround) {
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(
            tile.size[0] / 2,
            tile.size[1] / 2,
            tile.size[2] / 2,
          ).setTranslation(...tile.position),
        );
      }
      for (const box of monsterValleyObstacles) {
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(
            box.size[0] / 2,
            box.size[1] / 2,
            box.size[2] / 2,
          ).setTranslation(...box.position),
        );
      }
      this.world.step();
      return;
    }
    const jail = this.zone === "jail";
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
    for (const floor of this.zone === "village" ? groundFloors : []) {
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
  move(id: string, input: GameInput, shieldEquipped = false): boolean {
    const actor = this.actors.get(id);
    if (!actor) return false;
    if (input !== NEUTRAL_INPUT) {
      actor.combatYaw = input.yaw;
      actor.guardingUntil = input.block ? Date.now() + 500 : 0;
    } else if (shieldEquipped && (actor.guardingUntil ?? 0) > Date.now()) {
      input = {
        ...input, yaw: actor.combatYaw ?? actor.motion.facing, block: true,
        jump: actor.motion.jumpHeld, dodge: actor.motion.dodgeHeld,
      };
    }
    // accept door toggles only for doors the player is actually standing near
    if (this.zone === "village" && input.doors !== undefined && input.doors !== actor.doors) {
      const desired = input.doors;
      const p = actor.motion;
      for (let word = 0; word < DOOR_WORD_COUNT; word++) {
        const requested = doorWord(desired, word);
        let changed = requested ^ doorWord(actor.doors, word);
        while (changed) {
          const bit = changed & -changed;
          changed &= changed - 1;
          const d = DOORS[word * DOORS_PER_WORD + 31 - Math.clz32(bit)];
          if (d && canReachDoor(d, p.x, p.y, p.z, input.yaw, 2.8) &&
            ((requested & bit) !== 0 || Math.hypot(p.x - d.x, p.z - d.z) >= 0.9))
            actor.doors = withDoorOpen(actor.doors, d.index, (requested & bit) !== 0);
        }
      }
    }
    const m = actor.motion;
    const braced = shieldEquipped && input.block;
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
      (braced || (input.forward === 0 && input.right === 0 && !input.jump && !input.dodge))
    ) {
      m.tick += 1;
      m.animation = braced ? "Block" : "Idle";
      m.jumpHeld = input.jump;
      m.dodgeHeld = input.dodge;
      if (braced) m.facing = input.yaw;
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
          return di === undefined || !doorIsOpen(actor.doors, di);
        },
      );
      const delta = actor.controller.computedMovement();
      return {
        x: delta.x,
        y: delta.y,
        z: delta.z,
        grounded: actor.controller.computedGrounded(),
      };
    }, shieldEquipped);
    actor.body.setNextKinematicTranslation(actor.motion);
    const stable =
      m.grounded &&
      actor.motion.grounded &&
      Math.abs(actor.motion.y - prevY) < 0.001 &&
      Math.abs(actor.motion.x - prevX) < 0.001 &&
      Math.abs(actor.motion.z - prevZ) < 0.001;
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
  private closed = false;
  close() {
    if (this.closed) return;
    this.closed = true;
    this.world.free();
    this.actors.clear();
  }
}
