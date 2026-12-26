import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA_BENCHES, BIOME_SETTLEMENT_HOUSES, BLACKGLASS_BEDS, BLACKGLASS_HOMES, BUILDINGS, BUILD_PROJECTS, CAMP_LAYOUT, CHAMPIONS_ARENA, DECOR, DISTRICTS, DOORS, DOOR_COLLIDERS, DOOR_WORD_COUNT, DOORS_PER_WORD, OUTLAW_CROSSING, OUTLAW_WARD, PROTOCOL_VERSION, WATERFALL_BOXES, WORLD_SHOPS, civicLineOfSight, doorIsOpen, groundFloorBox, inOutlawWard, landmarkBoxes, MAP_COLLIDERS, MOVE, shopBoxes, toWorld, withDoorOpen } from "@clash/shared";
import { NEUTRAL_INPUT, WORLD_HZ } from "@clash/shared/motion";
import { worldInputSchema } from "@clash/shared/multiplayer";
import { initializePhysics, WorldPhysics } from "./multiplayer/physics.ts";

test("expanded lobby landmarks and buildings fit inside the playable world", () => {
  assert.equal(new Set(MAP_COLLIDERS.map((c) => c.id)).size, MAP_COLLIDERS.length);
  for (const district of DISTRICTS) {
    assert.ok(Math.abs(district.x) + 24 < MOVE.bounds, district.name);
    assert.ok(Math.abs(district.z) + 24 < MOVE.bounds, district.name);
  }
  for (const building of BUILDINGS) {
    assert.ok(Math.abs(building.x) + Math.max(Math.abs(building.foot.x0), Math.abs(building.foot.x1)) < MOVE.bounds, building.id);
    assert.ok(Math.abs(building.z) + Math.max(Math.abs(building.foot.z0), Math.abs(building.foot.z1)) < MOVE.bounds, building.id);
  }
  assert.equal(DOOR_WORD_COUNT, Math.ceil(DOORS.length / DOORS_PER_WORD));
  for (const house of BLACKGLASS_HOMES) assert.ok(DOORS.some((door) => door.building === house.id && door.exterior), house.id);

  // Ensure no shop stall or street stall overlaps any district landmark (fountains, springs, etc.) or the waterfall
  const boxOf = (cx: number, cz: number, w: number, d: number) => ({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 });
  const overlaps = (a: ReturnType<typeof boxOf>, b: ReturnType<typeof boxOf>) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
  const distBoxes = DISTRICTS.flatMap((d) =>
    landmarkBoxes(d.kind).map((b) => ({ id: d.id, ...boxOf(d.x + b.x, d.z + b.z, b.w, b.d) })),
  );
  const waterfallBoxes = WATERFALL_BOXES.map((b) => boxOf(DECOR.waterfall[0] + b[0], DECOR.waterfall[1] + b[2], b[3], b[5]));
  for (const [i, a] of distBoxes.entries()) for (const b of distBoxes.slice(i + 1)) {
    assert.ok(a.id === b.id || !overlaps(a, b), `district ${a.id} overlaps district ${b.id}`);
  }
  for (const shop of WORLD_SHOPS) {
    for (const sb of shopBoxes(shop)) {
      const box = boxOf(sb.x, sb.z, sb.w, sb.d);
      for (const db of distBoxes) {
        assert.ok(!overlaps(box, db), `shop ${shop.id} overlaps district ${db.id}`);
      }
      for (const wb of waterfallBoxes) {
        assert.ok(!overlaps(box, wb), `shop ${shop.id} overlaps waterfall`);
      }
    }
  }
});

test("indexed line of sight agrees with direct collision tests through the expanded lobby", () => {
  for (const { x, z } of DISTRICTS) {
    for (const [dx, dz] of [[0, 0], [1, -2], [26, 0], [-19, 23], [260, -220]]) {
      const a = { x, z }, b = { x: x + dx, z: z + dz };
      assert.equal(civicLineOfSight(a, b, MAP_COLLIDERS), MAP_COLLIDERS.every((box) => civicLineOfSight(a, b, [box])));
    }
  }
});

test("settled players skip idle collision queries and still jump from the ground", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  try {
    world.add("idle", { x: 0, y: 1.1, z: 12 });
    for (let tick = 0; tick < WORLD_HZ; tick++) {
      world.move("idle", NEUTRAL_INPUT);
      world.step();
    }
    const actor = world.actors.get("idle")!;
    assert.equal(actor.motion.grounded, true);
    const grounded = actor.motion;
    assert.equal(world.move("idle", NEUTRAL_INPUT), false);
    assert.equal(actor.motion, grounded, "idle movement did not run the Rapier collision step");
    assert.equal(world.move("idle", { ...NEUTRAL_INPUT, jump: true }), true);
    assert.ok(actor.motion.y > grounded.y);
  } finally {
    world.close();
  }
});

test("ridge tents have walkable entrances and camp benches remain solid", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  const district = DISTRICTS.find((d) => d.id === "craft")!;
  try {
    for (const [index, tent] of CAMP_LAYOUT.tents.entries()) {
      const id = `tent-entry-${index}`, front = district.z + tent.z + CAMP_LAYOUT.tent.depth / 2;
      world.add(id, { x: district.x + tent.x, y: 1.1, z: front + 1.2 });
      for (let tick = 0; tick < WORLD_HZ; tick++) {
        world.move(id, { ...NEUTRAL_INPUT, forward: 1, walk: true, yaw: Math.PI });
        world.step();
      }
      const p = world.actors.get(id)!.motion;
      assert.ok(p.z < front - 1, `tent ${index} blocks the entrance at ${p.z}`);
      assert.ok(p.y > 0.9 && p.y < 1.1, `tent ${index} loses ground`);
      world.remove(id);
    }
    const bench = CAMP_LAYOUT.benches[0], x = district.x + bench.x;
    world.add("bench-approach", { x: x - 1.5, y: 1.1, z: district.z + bench.z });
    for (let tick = 0; tick < WORLD_HZ; tick++) {
      world.move("bench-approach", NEUTRAL_INPUT); world.step();
    }
    for (let tick = 0; tick < WORLD_HZ; tick++) {
      world.move("bench-approach", { ...NEUTRAL_INPUT, forward: 1, yaw: Math.PI / 2 }); world.step();
    }
    assert.ok(world.actors.get("bench-approach")!.motion.x < x - 0.6, "player passes through the bench");
  } finally { world.close(); }
});

test("indoor feet remain above the rendered floor, including restored older positions", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  try {
    const locations: [string, number, number][] = [
      ["hearth", -1.5, 2], ["lodge", -1.5, 2.5], ["manor", 0.9, 2.8],
      ["tudor", -1.5, 2.2], ["barn", 0, 5],
    ];
    for (const [id, x, z] of locations) {
      const def = BUILDINGS.find((b) => b.id === id)!, floor = groundFloorBox(def);
      for (const y of [0.93, 1.1]) {
        const actor = `${id}-${y}`;
        world.add(actor, toWorld(def, { x, y, z, w: 0, h: 0, d: 0 }));
        for (let tick = 0; tick < WORLD_HZ; tick++) {
          world.move(actor, NEUTRAL_INPUT);
          world.step();
        }
        const motion = world.actors.get(actor)!.motion, bottom = motion.y - 0.9;
        assert.ok(bottom >= floor.y + floor.h / 2, `${actor} penetrates the floor`);
        assert.ok(bottom < floor.y + floor.h / 2 + 0.05, `${actor} floats above the floor`);
        assert.ok(motion.grounded, actor);
        world.remove(actor);
      }
    }
  } finally { world.close(); }
});

test("manor entry has a walkable landing before the stairs", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  const def = BUILDINGS.find((b) => b.id === "manor")!;
  const door = DOORS.find((d) => d.building === def.id && d.local.z === 4 && d.y0 === 0)!;
  const start = toWorld(def, { x: 0, y: 1.1, z: 5.3, w: 0, h: 0, d: 0 });
  const yaw = Math.PI + def.yaw;
  try {
    world.add("entry", start);
    for (let tick = 0; tick < 24; tick++) {
      world.move("entry", { ...NEUTRAL_INPUT, forward: 1, walk: true, yaw, doors: 1 << door.index });
      world.step();
    }
    const motion = world.actors.get("entry")!.motion;
    const localZ = -(motion.z - def.z);
    assert.ok(localZ < 3.5 && localZ > def.stairs[0].z + 0.3, `entry blocked or forced onto stairs at ${localZ}`);
    assert.ok(motion.y < 1.1, "entering the door should stay on the ground floor");
  } finally { world.close(); }
});

test("server door toggles require a reachable doorway and reject remote or backward interactions", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  const door = DOORS.find((d) => d.building === "hearth" && d.local.z === 3)!;
  try {
    for (const route of [
      { id: "at-door", offset: 1.1, yaw: Math.PI, opens: true },
      { id: "facing-away", offset: 1.1, yaw: 0, opens: false },
      { id: "too-far", offset: 3, yaw: Math.PI, opens: false },
    ]) {
      world.add(route.id, { x: door.x, y: 1.1, z: door.z + route.offset });
      world.move(route.id, { ...NEUTRAL_INPUT, yaw: route.yaw, doors: 1 << door.index });
      assert.equal(doorIsOpen(world.actors.get(route.id)!.doors, door.index), route.opens, route.id);
      world.remove(route.id);
    }
  } finally { world.close(); }
});

test("public lodging doors beyond the first word block movement until opened within reach", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  try {
    const door = DOORS.find((entry) => entry.building === BLACKGLASS_HOMES[0].id)!;
    assert.ok(door.index >= DOORS_PER_WORD);
    const { x, z } = door;
    const { input: command } = worldInputSchema.parse({
      protocolVersion: PROTOCOL_VERSION, locationRevision: "d0000000-0000-4000-8000-000000000000", inputSeq: 1,
      input: { ...NEUTRAL_INPUT, doors: withDoorOpen(0, door.index, true) },
    });
    const request = command.doors;
    world.add("lodging", { x, y: 1.1, z: z + 3 });
    const actor = world.actors.get("lodging")!;
    world.move("lodging", { ...NEUTRAL_INPUT, yaw: Math.PI, doors: request });
    assert.equal(doorIsOpen(actor.doors, door.index), false);
    world.teleport("lodging", { x, y: 1.1, z: z + 1.2 });
    const forward = { ...NEUTRAL_INPUT, forward: 1, walk: true, yaw: Math.PI };
    for (let i = 0; i < WORLD_HZ; i++) { world.move("lodging", forward); world.step(); }
    assert.ok(actor.motion.z > z, "closed door should stop the player outside");
    for (let i = 0; i < WORLD_HZ; i++) { world.move("lodging", { ...forward, doors: request }); world.step(); }
    assert.equal(doorIsOpen(actor.doors, door.index), true);
    assert.ok(actor.motion.z < z - 0.35, "open door should let the player through");
    assert.equal(doorIsOpen(actor.doors, door.index % DOORS_PER_WORD), false, "extra words must not toggle early doors");
    world.teleport("lodging", { x, y: 1.1, z: z + 1.2 });
    world.move("lodging", { ...NEUTRAL_INPUT, yaw: Math.PI, doors: 0 });
    assert.equal(doorIsOpen(actor.doors, door.index), false);
  } finally { world.close(); }
});

test("portal membrane, crystals, and shrine ornaments block the player from both sides", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  try {
    for (const side of [-1, 1]) {
      const id = `portal-${side}`;
      world.add(id, { x: 0, y: 1.1, z: 80 + side * 6 });
      for (let frame = 0; frame < WORLD_HZ * 3; frame++) {
        world.move(id, { ...NEUTRAL_INPUT, forward: 1, yaw: side === 1 ? Math.PI : 0 });
        world.step();
      }
      const p = world.actors.get(id)!.motion;
      assert.ok(side * (p.z - 80) > 0.35, `portal passed through at ${p.z}`);
      world.remove(id);
    }
    for (const solid of [
      { id: "portal-crystal", x: 6, z: 83, halfDepth: 0.65 },
      { id: "shrine-altar", x: 184, z: -96, halfDepth: 1.5 },
    ]) {
      world.add(solid.id, { x: solid.x, y: 1.1, z: solid.z + 4 });
      for (let frame = 0; frame < WORLD_HZ * 2; frame++) {
        world.move(solid.id, { ...NEUTRAL_INPUT, forward: 1, yaw: Math.PI });
        world.step();
      }
      assert.ok(world.actors.get(solid.id)!.motion.z > solid.z + solid.halfDepth, solid.id);
      world.remove(solid.id);
    }
  } finally { world.close(); }
});

test("detailed staircases remain climbable between the new railings", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  try {
    const routes = BUILDINGS.filter((b) => ["lodge", "manor", "tudor", "barn", "castle"].includes(b.id))
      .flatMap((def) => def.stairs.map((stair, index) => ({ def, stair, id: `${def.id}-stair-${index}` })));
    for (const { def, stair, id } of routes) {
      const dx = stair.dir === "+x" ? 1 : stair.dir === "-x" ? -1 : 0;
      const dz = stair.dir === "+z" ? 1 : stair.dir === "-z" ? -1 : 0;
      const start = toWorld(def, { x: stair.x - dx * 0.55, z: stair.z - dz * 0.55, y: 1.1, w: 0, h: 0, d: 0 });
      const yaw = Math.atan2(dx, dz) + def.yaw;
      world.add(id, start);
      const frames = Math.ceil((stair.steps * stair.run + 4) / MOVE.walk * WORLD_HZ) + WORLD_HZ * 3;
      for (let frame = 0; frame < frames; frame++) {
        world.move(id, { ...NEUTRAL_INPUT, forward: 1, walk: true, yaw });
        world.step();
      }
      assert.ok(world.actors.get(id)!.motion.y > def.floorH + 0.7, `${id} stairs blocked at ${world.actors.get(id)!.motion.y}`);
      world.remove(id);
    }
  } finally { world.close(); }
});

test("players cross both new bridges, enter the arena, and stay grounded in outer districts", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  try {
    const routes = [
      { id: "west-bridge", x: -112, z: -40, seconds: 5, minZ: -18 },
      { id: "east-bridge", x: 112, z: -40, seconds: 5, minZ: -18 },
      { id: "arena-entrance", x: 0, z: 131, seconds: 5, minZ: 152 },
      { id: "outer-west", x: -224, z: 190, seconds: 2, minZ: 198 },
      { id: "outer-east", x: 224, z: 190, seconds: 2, minZ: 198 },
      { id: "outer-north", x: 68, z: -224, seconds: 2, minZ: -216 },
    ];
    for (const route of routes) {
      world.add(route.id, { x: route.x, y: 1.1, z: route.z });
      for (let frame = 0; frame < route.seconds * WORLD_HZ; frame++) {
        world.move(route.id, { ...NEUTRAL_INPUT, forward: 1, yaw: 0 });
        world.step();
      }
      const motion = world.actors.get(route.id)!.motion;
      assert.ok(motion.z > route.minZ, `${route.id} blocked at ${motion.z}`);
      assert.ok(motion.y > 0.8 && motion.y < 1.5, `${route.id} lost ground at ${motion.y}`);
      world.remove(route.id);
    }
  } finally { world.close(); }
});

test("arena aisles are walkable from ground level to the upper spectator seats", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  try {
    for (const side of [-1, 1]) {
      const id = `arena-seats-${side}`;
      const lastBench = ARENA_BENCHES.find((bench) => Math.sign(bench.x - CHAMPIONS_ARENA.x) === side && bench.top > 4)!;
      world.add(id, { x: CHAMPIONS_ARENA.x + side * 11.5, y: 1.1, z: CHAMPIONS_ARENA.z + 10.5 });
      for (let tick = 0; tick < WORLD_HZ * 3; tick++) {
        world.move(id, { ...NEUTRAL_INPUT, forward: 1, walk: true, yaw: side * Math.PI / 2 });
        world.step();
        if (side * (world.actors.get(id)!.motion.x - lastBench.x) >= 0) break;
      }
      const motion = world.actors.get(id)!.motion;
      assert.ok(motion.y >= lastBench.top + 0.88, `${id} stalled at x=${motion.x}, y=${motion.y}`);
      world.remove(id);
    }
  } finally { world.close(); }
});

test("Blackglass gates, the far graveyard and shop counters are physically reachable", async () => {
  await initializePhysics();
  const world = new WorldPhysics();
  try {
    assert.ok(!inOutlawWard(OUTLAW_CROSSING));
    world.add("gate", { ...OUTLAW_CROSSING, y: 1.1 });
    for (let tick = 0; tick < WORLD_HZ * 15; tick++) {
      world.move("gate", { ...NEUTRAL_INPUT, forward: 1, yaw: 0 });
      world.step();
    }
    const gate = world.actors.get("gate")!.motion;
    assert.ok(inOutlawWard(gate) && gate.z > OUTLAW_WARD.z - 34);
    for (const { door, hall, approach } of BLACKGLASS_BEDS) {
      assert.ok(civicLineOfSight(door, hall, world.obstacles));
      assert.ok(civicLineOfSight(hall, approach, world.obstacles));
    }
    for (const shop of WORLD_SHOPS) {
      const facing = shop.stall?.[2] ?? 0;
      assert.ok(civicLineOfSight({ x: shop.x + Math.sin(facing) * 1.4, z: shop.z + Math.cos(facing) * 1.4 }, shop, world.obstacles), shop.id);
    }
    const grave = DISTRICTS.find(({ id }) => id === "winterrest")!;
    world.add("grave", { x: grave.x, z: grave.z + 16, y: 1.1 });
    for (let tick = 0; tick < WORLD_HZ * 2; tick++) {
      world.move("grave", { ...NEUTRAL_INPUT, forward: 1, yaw: Math.PI });
      world.step();
    }
    assert.ok(world.actors.get("grave")!.motion.z < grave.z + 11);
    const project = BUILD_PROJECTS[0];
    world.setConstruction({ [project.id]: 3 });
    assert.ok(world.obstacles.some((box) => box.id.startsWith(project.id)));
    assert.equal(civicLineOfSight({ x: project.x - 6, z: project.z }, project, world.obstacles), false);
    assert.equal(civicLineOfSight({ x: project.x, z: project.z + 6 }, project, world.obstacles), true);
  } finally { world.close(); }
});

test("every biome settlement house has an interactive door that opens and allows entry", async () => {
  const houses = BIOME_SETTLEMENT_HOUSES.filter((h) => h.kind !== "hearth_fire" && h.kind !== "desert_oasis");
  assert.equal(houses.length, 16);
  await initializePhysics();
  const world = new WorldPhysics();
  try {
    for (const house of houses) {
      assert.ok(BUILDINGS.some((b) => b.id === house.id), `${house.id} missing from BUILDINGS`);
      const door = DOORS.find((d) => d.building === house.id && d.exterior);
      assert.ok(door, `${house.id} missing exterior door in DOORS`);
      const outDir = Math.cos(house.yaw) >= 0 ? 1 : -1;
      const id = `walker-${house.id}`;
      const startZ = door.z + outDir * 1.4;
      const yaw = outDir > 0 ? Math.PI : 0;
      world.add(id, { x: door.x, y: 1.1, z: startZ });
      const openMask = withDoorOpen(0, door.index, true);
      for (let tick = 0; tick < WORLD_HZ; tick++) {
        world.move(id, { ...NEUTRAL_INPUT, forward: 1, yaw, doors: openMask });
        world.step();
      }
      const end = world.actors.get(id)!.motion;
      assert.ok(
        Math.sign(startZ - door.z) !== Math.sign(end.z - door.z) && Math.abs(end.z - door.z) > 0.4,
        `${house.id} door ${door.index} blocked entry (startZ=${startZ}, endZ=${end.z}, doorZ=${door.z})`,
      );
      world.remove(id);
    }
    assert.equal(DOOR_COLLIDERS.length, DOORS.length);
  } finally { world.close(); }
});
