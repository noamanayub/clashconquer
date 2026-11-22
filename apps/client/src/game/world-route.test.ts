import assert from "node:assert/strict";
import { test } from "node:test";
import { BLACKGLASS_BEDS, BLACKGLASS_PIT, DISTRICTS, HUB_ROADS, MAP_COLLIDERS, civicLineOfSight } from "@clash/shared";
import { mapDistance, planWorldRoute } from "./world-route";

const start = { x: 0, z: 12 };

test("the route to Blackglass Ward follows clear segments and updates from the player's new position", () => {
  const ward = DISTRICTS.find((place) => place.id === "blackglass")!;
  const route = planWorldRoute(start, ward);
  assert.ok(route);
  assert.deepEqual(route.points[0], start);
  assert.deepEqual(route.points.at(-1), { x: ward.x, z: ward.z });
  assert.ok(route.points.slice(1).every((point, index) => civicLineOfSight(route.points[index], point, MAP_COLLIDERS)));
  const advanced = planWorldRoute(route.points[1], ward);
  assert.ok(advanced && advanced.distance < route.distance);
});

test("routes cross the river at a bridge and approach inaccessible pins from outside", () => {
  const watchtower = DISTRICTS.find((place) => place.id === "frostfang")!;
  const towerRoute = planWorldRoute(start, watchtower);
  assert.ok(towerRoute);
  const bridge = towerRoute.points.slice(1).find((point, index) => point.z <= -29 && towerRoute.points[index].z >= -29);
  assert.ok(bridge && HUB_ROADS.some((x) => Math.abs(x - bridge.x) <= 2));
  for (const id of ["market", "farm"]) {
    const place = DISTRICTS.find((district) => district.id === id)!;
    const route = planWorldRoute(start, place);
    assert.ok(route, id);
    assert.ok(mapDistance(route.points.at(-1)!, place) <= 10, id);
    assert.ok(route.points.slice(1).every((point, index) => civicLineOfSight(route.points[index], point, MAP_COLLIDERS)), id);
  }
});

test("Blackglass lodging routes lead through the door to the fighting pit", () => {
  const route = planWorldRoute(BLACKGLASS_BEDS[0].approach, BLACKGLASS_PIT);
  assert.ok(route);
  assert.ok(mapDistance(route.points.at(-1)!, BLACKGLASS_PIT) <= 2);
  assert.ok(route.points.slice(1).every((point, index) => civicLineOfSight(route.points[index], point, MAP_COLLIDERS)));
});
