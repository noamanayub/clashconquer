import assert from "node:assert/strict";
import { test } from "node:test";
import { DEO_BONES, sculptDeo } from "./deo-model";
import type { Packed } from "./dragon-clay";
import { BONES, sculptDragon } from "./dragon-model";
import { DragonRig, type DragonAct } from "./dragon-motion";

const act = (change: Partial<DragonAct>): DragonAct => ({ moving: false, attacking: false, dead: false, hit: 0, travel: 0, turn: 0, dt: 1 / 60, time: 0, motion: 1, ...change });

/** every point is a number, hangs on real bones, and by exactly its whole weight */
function sound(name: string, { pos, nor, bone, pull, near, far }: Packed, bones: number) {
  assert.ok(pos.every(Number.isFinite) && nor.every(Number.isFinite), `${name}: broken point`);
  assert.ok(bone.every((b) => b < bones), `${name}: unknown bone`);
  for (let i = 0; i < pull.length; i += 4) assert.ok(Math.abs(pull[i]! + pull[i + 1]! + pull[i + 2]! + pull[i + 3]! - 1) < 1e-4, `${name}: weights of point ${i / 4}`);
  assert.ok(near.every((i) => i < pos.length / 3) && far.length < near.length * 0.32, `${name}: triangles`);
}

test("dragons and giants are whole and stand on the ground", () => {
  const { body, horn } = sculptDragon("broken");
  sound("hide", body!.hide, BONES); sound("web", body!.web, BONES); sound("horn", horn, BONES);
  const giant = sculptDeo("ember");
  sound("deo", giant, DEO_BONES);
  for (const { pos } of [body!.hide, giant]) { let low = 9; for (let i = 1; i < pos.length; i += 3) low = Math.min(low, pos[i]!); assert.ok(Math.abs(low) < 0.06, `lowest point ${low}`); }
});

test("a foot that is down stays where it is while the dragon walks over it", () => {
  const rig = new DragonRig(), step = 2.2 / 60;
  for (let i = 0; i < 180; i++) rig.pose(act({ moving: true, travel: step, time: i / 60 }));
  let held = 0;
  for (let i = 180; i < 300; i++) {
    const before = rig.legs.map((leg) => leg.foot.clone());
    rig.pose(act({ moving: true, travel: step, time: i / 60 }));
    rig.legs.forEach((leg, n) => {
      // both ends of the frame on the ground, and not the frame that turns the stride over
      if (leg.foot.y > 0.101 || before[n]!.y > 0.101 || leg.foot.z > before[n]!.z) return;
      held++;
      assert.ok(Math.abs(before[n]!.z - leg.foot.z - step) < 0.002, `leg ${n} slides ${before[n]!.z - leg.foot.z - step}`);
    });
  }
  assert.ok(held > 120, `only ${held} planted frames`);
});

test("it breathes fire only while it attacks, and lies low when it is dead", () => {
  const rig = new DragonRig();
  for (let i = 0; i < 60; i++) rig.pose(act({ attacking: true, time: i / 60 }));
  assert.ok(rig.fire > 0.8);
  for (let i = 60; i < 200; i++) rig.pose(act({ dead: true, time: i / 60 }));
  assert.ok(rig.fire < 0.01 && rig.bones[0]!.position.y < 0.8);
});
