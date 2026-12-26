import assert from "node:assert/strict";
import test from "node:test";
import { Vector3, type BufferGeometry } from "three";
import { sword } from "./avatar-parts.ts";
import { BAR, LOAF_TOP, bottle, bowl, hang, loaf, shieldBack } from "./held-gear.ts";

const points = (g: BufferGeometry) => { const p = g.getAttribute("position"); return Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i)); };
const FIST = 0.04; // half the width of a closed hand along the bar

test("what a hand holds has the thickness the closed fingers leave", () => {
  const around = (g: BufferGeometry, radius: number, slack: number) => {
    const held = points(g).filter((p) => Math.abs(p.y) <= FIST);
    assert.ok(held.length);
    for (const p of held) assert.ok(Math.abs(Math.hypot(p.x, p.z) - radius) < slack, `${Math.hypot(p.x, p.z).toFixed(4)} at ${p.y.toFixed(3)}`);
  };
  around(sword().grip, 0.012, 0.0016);
  for (const round of [true, false]) around(shieldBack(round).grip, BAR.radius, 0.0005);
  around(bottle().glass, 0.027, 0.0015);
  for (const [i, bread] of loaf().entries()) if (LOAF_TOP[i]! > FIST + 0.02) around(bread, 0.027, 0.0025);
  // the bowl's handle, but not the bowl
  for (const p of points(bowl().wood)) if (p.x < 0.02 && Math.abs(p.y) < 0.02) assert.ok(Math.hypot(p.x, p.z) < 0.0125);
});

test("nothing of a shield but its handle comes near the knuckles", () => {
  for (const round of [true, false]) {
    const back = shieldBack(round), [, , far] = hang(round);
    for (const p of points(back.battens)) assert.ok(Math.abs(p.y) > FIST + 0.02 || p.z > 0.05);
    // the plate bends back towards the arm at its sides, so only what faces the fist counts
    for (const p of points(back.boards)) if (Math.hypot(p.x, p.y) < 0.06) assert.ok(p.z + far > 0.045);
  }
});

test("the scabbard covers the whole blade", () => {
  // a 12-sided sleeve is narrower than its ellipse by cos(15 degrees) at worst
  const inner = (y: number, a: number, b: number) => (a + (b - a) * (y - 0.069) / 0.631) * Math.cos(Math.PI / 12);
  for (const p of points(sword().blade)) {
    assert.ok(p.y < 0.6751, `tip at ${p.y}`);
    if (p.y > 0.07) assert.ok(Math.hypot(p.x / inner(p.y, 0.0205, 0.015), p.z / inner(p.y, 0.0088, 0.0072)) < 1, `${p.toArray()}`);
  }
});

test("the cork is a piece of its own, and each bite shortens the loaf", () => {
  const { cork, tag } = bottle(), top = (g: BufferGeometry) => Math.max(...points(g).map((p) => p.y));
  assert.ok(top(cork) > 0.155 && top(tag) < 0.13);
  const tops = loaf().map(top);
  for (let i = 0; i < tops.length; i++) assert.ok(Math.abs(tops[i]! - LOAF_TOP[i]!) < 0.008 && (!i || tops[i]! < tops[i - 1]! - 0.02), `${tops}`);
});
