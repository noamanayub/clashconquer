import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { BAR, BAR_GRIP, BOTTLE, BOTTLE_GRIP, GRIP_AXIS, PINCH, bodyHands, firstPersonHands } from "./hand-model";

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

test("hands seen from outside are light, and close round what they hold", () => {
  for (const far of [false, true]) for (const woman of [false, true]) {
    const hand = bodyHands(far, woman)[1], closed = hand.morphAttributes.position![0]!, p = new Vector3();
    assert.ok(hand.getIndex()!.count / 3 <= (far ? 720 : 2300));
    assert.equal(closed.count, hand.getAttribute("position").count);
    let low = 0, sunk = 0;
    for (let i = 0; i < closed.count; i++) {
      low = Math.min(low, hand.getAttribute("position").getY(i));
      p.fromBufferAttribute(closed, i).sub(new Vector3(...BAR.at));
      sunk = Math.max(sunk, BAR.radius - p.addScaledVector(GRIP_AXIS, -p.dot(GRIP_AXIS)).length());
    }
    assert.ok(low < -0.14 && low > -0.2, `fingertips at ${low}`);
    assert.ok(sunk < 0.003, `sinks ${sunk}`);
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
