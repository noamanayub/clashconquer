import assert from "node:assert/strict";
import test from "node:test";
import { EASE, shotAt, valueAt, vectorAt, type Track } from "./timeline.ts";
import { WAVES, waveHeight } from "../ocean-material.ts";

test("every easing starts at 0 and ends at 1", () => {
  for (const [name, ease] of Object.entries(EASE)) {
    assert.ok(Math.abs(ease(0)) < 1e-9, name);
    assert.ok(Math.abs(ease(1) - 1) < 1e-9, name);
  }
});
test("keyframes hold before the first and after the last key, and pass through each one", () => {
  const track: Track<number> = [[1, 10], [2, 20, "in"], [4, -5, "linear"]];
  assert.equal(valueAt(track, 0), 10);
  assert.equal(valueAt(track, 2), 20);
  assert.equal(valueAt(track, 3), 7.5);
  assert.equal(valueAt(track, 99), -5);
  assert.deepEqual(vectorAt([[0, [1, 2]]], 5, []), [1, 2]);
});
test("the clock finds the right shot and stays on the last one", () => {
  const shots = [{ length: 2 }, { length: 3 }];
  assert.deepEqual(shotAt(shots, 1.5), { index: 0, start: 0, t: 1.5 });
  assert.deepEqual(shotAt(shots, 2), { index: 1, start: 2, t: 0 });
  assert.deepEqual(shotAt(shots, 50), { index: 1, start: 2, t: 3 });
});
test("ocean crests never fold through themselves", () => {
  assert.ok(WAVES.reduce((sum, wave) => sum + wave[2], 0) < 1);
  for (let i = 0; i < 200; i++) assert.ok(Math.abs(waveHeight(i * 7.3, i * -3.1, i * 0.7)) < 2.5);
});

test("the story uses every composition rule, keeps its lines apart and readable and ends where the game begins", async () => {
  const { LINES, SHOTS } = await import("./story.ts"), { SPAWN } = await import("@clash/shared");
  assert.equal(new Set(SHOTS.flatMap((shot) => shot.composition)).size, 8);
  LINES.forEach(({ id, from, to, caption }, i) => {
    assert.ok(to - from >= caption.length / 18, `${id}: caption is gone before it can be read`);
    assert.ok(i === LINES.length - 1 || to <= LINES[i + 1]!.from, `${id}: still speaking when the next line starts`);
  });
  // the hero may be a woman or a man: the story says "you"
  for (const { id, caption } of LINES) assert.doesNotMatch(caption, /\b(he|him|his|she|her|hers)\b/i, id);
  // hill and broken house first, then the market, then the place where the game begins
  assert.deepEqual([...new Set(SHOTS.slice(SHOTS.findIndex(({ id }) => id === "quiet") + 1).map(({ act }) => act))], ["house", "market", "village"]);
  const last = SHOTS.at(-1)!.hero.path.at(-1)![1];
  assert.deepEqual(last, [SPAWN[0], SPAWN[2]]);
});
