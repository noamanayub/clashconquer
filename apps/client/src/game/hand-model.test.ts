import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { BAR, BAR_GRIP, BOTTLE, BOTTLE_GRIP, GRIP_AXIS, PINCH, firstPersonHands } from "./hand-model";

const hands = firstPersonHands();

test("each hand is one closed skin within the triangle budget", () => {
  for (const hand of hands) {
    const index = hand.getIndex()!, sides = new Map<string, number>();
    assert.ok(index.count / 3 <= 16000, `${index.count / 3} triangles`);
    // on a closed skin every edge is walked once each way
    for (let i = 0; i < index.count; i++) {
      const a = index.getX(i), b = index.getX(i % 3 === 2 ? i - 2 : i + 1);
      sides.set(`${a},${b}`, (sides.get(`${a},${b}`) ?? 0) + 1);
    }
    const torn = [...sides].filter(([side, times]) => times !== (sides.get(side.split(",").reverse().join()) ?? 0));
    assert.equal(torn.length, 0);
  }
});

test("every pose moves the same vertices", () => {
  for (const hand of hands) {
    const count = hand.getAttribute("position").count;
    for (const name of ["position", "normal"] as const) {
      assert.equal(hand.morphAttributes[name]!.length, PINCH);
      for (const target of hand.morphAttributes[name]!) {
        assert.equal(target.count, count);
        assert.ok(target.array.every(Number.isFinite));
      }
    }
  }
});

test("each finger closes on what it holds without sinking in", () => {
  const hand = hands[1], relaxed = hand.getAttribute("position"), place = hand.getAttribute("place"), point = new Vector3();
  for (const [grip, held] of [[BAR_GRIP, BAR], [BOTTLE_GRIP, BOTTLE]] as const) {
    const skin = hand.morphAttributes.position![grip - 1], tips = Array<number>(5).fill(Infinity);
    for (let i = 0; i < skin.count; i++) {
      point.fromBufferAttribute(skin, i).sub(new Vector3(...held.at));
      const gap = point.addScaledVector(GRIP_AXIS, -point.dot(GRIP_AXIS)).length() - held.radius;
      assert.ok(gap > -0.001, `sinks ${gap}`);
      // relaxed fingertips hang side by side; the thumb's is above them
      const digit = relaxed.getY(i) > -0.1 && relaxed.getZ(i) > 0.03 ? 4 : [0.0186, 0, -0.0186, -1].findIndex((edge) => relaxed.getZ(i) > edge);
      if (place.getX(i) > 2.3) tips[digit] = Math.min(tips[digit], gap);
    }
    // the thumb closes over the fingers, not on a thin bar
    for (const gap of tips.slice(0, grip === BAR_GRIP ? 4 : 5)) assert.ok(gap < 0.0015, `floats ${gap}`);
  }
});
