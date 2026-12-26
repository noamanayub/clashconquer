import { test } from "node:test";
import assert from "node:assert/strict";
import { DOORS, THICK } from "@clash/shared";
import { doorFrame, doorLeaf, doorLook, gateSurround, leafTop, stepDoor } from "./door-geometry.ts";

test("every door is sound, fits its opening and stays light", () => {
  for (const door of DOORS) for (const near of [true, false]) {
    const width = door.archRise && door.w > 3 ? door.w / 2 - 0.05 : door.w - (door.archRise ? 0.06 : 0.12), top = leafTop(door);
    const { body, handle, grip } = doorLeaf(doorLook(door), width, door.h, top, near), p = body.getAttribute("position"), name = `${door.building} ${door.index}`;
    for (const g of [body, handle, doorFrame(door, THICK), door.archRise ? gateSurround(door, THICK) : null]) if (g)
      for (const key of Object.keys(g.attributes)) assert.ok(g.getAttribute(key).array.every(Number.isFinite), `${name}: ${key}`);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      assert.ok(x > -0.05 && x < width + 0.06 && y > 0.04 && y < door.h && Math.abs(z) < 0.12, `${name}: sticks out at ${x},${y},${z}`);
      if (door.archRise && x > 0 && x < width) assert.ok(y <= top(x) + 0.035, `${name}: through the arch at ${x},${y}`);
    }
    assert.ok(grip[0] > width / 2 && grip[1] > 0.9 && grip[1] < 1.4, name);
    assert.ok(p.count / 3 < (near ? 9000 : 700), `${name}: ${p.count / 3} triangles`);
  }
});

test("the handle turns first, the leaf starts slowly, goes a little too far and settles", () => {
  for (const heavy of [true, false]) for (const dt of [1 / 144, 1 / 60, 0.05]) {
    const s = { open: 0, speed: 0, turn: 0 };
    let far = 0, time = 0, first = 0;
    stepDoor(s, 1, 0.05, heavy);
    assert.ok(s.turn > 0 && s.open === 0);
    while (stepDoor(s, 1, dt, heavy) && time < 5) { time += dt; far = Math.max(far, s.open); if (!first && s.open > 0.8) first = time; }
    assert.deepEqual(s, { open: 1, speed: 0, turn: 0 });
    assert.ok(far > 1.003 && far < 1.08, `goes to ${far}`);
    assert.ok(first > 0.3 && first < 1, `open enough after ${first} s`);
    time = 0;
    while (stepDoor(s, 0, dt, heavy) && time < 5) { time += dt; assert.ok(s.open >= 0); }
    assert.deepEqual(s, { open: 0, speed: 0, turn: 0 });
  }
});
