import assert from "node:assert/strict";
import { test } from "node:test";
import { FACE_CHOICES, NPC_ROSTER, SKIN_COLORS, isCastleGuardian, type NpcState } from "@clash/shared";
import { FACE_SHAPES, eyePlace, faceLook, isWoman, playerLook, skinTone, warpHead, type FaceShape } from "./face-looks.ts";
import { EYE, TOP, headOf, upperLid } from "./head-mesh.ts";
import { getNpcProfile } from "./npc-gear.ts";
import type { V3 } from "./avatar-geo.ts";

const at = (p: V3, s: FaceShape) => warpHead(p[0], p[1], p[2], s, [0, 0, 0]);
// chin, tip of the nose, brow, cheekbone, jaw, crown, nape
const LANDMARKS: V3[] = [[0, 0.012, 0.095], [0, 0.078, 0.121], [0.03, 0.137, 0.1], [0.055, 0.099, 0.075], [0.055, 0.045, 0.02], [0, 0.238, -0.008], [0, 0.08, -0.074]];

test("the same person always gets the same face, and another person another one", () => {
  const o = { skinHex: "#d0a081" };
  assert.deepEqual(faceLook("farmer-ada", o), faceLook("farmer-ada", o));
  assert.notEqual(faceLook("farmer-ada", o).key, faceLook("farm-adela", o).key);
  const choice = { skin: "umber", hair: "onyx", body: "woman" } as const, faces = Array.from({ length: FACE_CHOICES }, (_, face) => playerLook({ ...choice, face }));
  assert.equal(playerLook({ ...choice, face: 1 }), faces[1]);
  assert.equal(new Set(faces.map((f) => f.shape)).size, FACE_CHOICES);
  assert.ok(faces.every((f) => f.female && f.beard === "none"));
});

test("faces are mirrored, stay human, and differ from each other by millimetres", () => {
  for (const s of FACE_SHAPES) for (const p of LANDMARKS) {
    const a = at(p, s), b = at([-p[0], p[1], p[2]], s), moved = Math.hypot(a[0] - p[0], a[1] - p[1], a[2] - p[2]);
    assert.ok(Math.hypot(a[0] + b[0], a[1] - b[1], a[2] - b[2]) < 2e-4, `${p} leans`);
    assert.ok(moved < 0.02, `${p} moved ${moved}`);
  }
  for (const [i, s] of FACE_SHAPES.entries()) for (const t of FACE_SHAPES.slice(i + 1))
    assert.ok(Math.max(...LANDMARKS.map((p) => { const a = at(p, s), b = at(p, t); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); })) > 0.0015);
});

test("the lids lie on the eyeball in every face, thin, fat or old", () => {
  for (const own of FACE_SHAPES) for (const flesh of [-1, 0, 1]) {
    const s = { ...own, flesh }, { points } = headOf(s), { at: c, scale } = eyePlace(s);
    let gap = Infinity;
    for (let i = 0; i < points.length; i += 3) {
      const d = Math.hypot(Math.abs(points[i]!) - c[0], points[i + 1]! - c[1], points[i + 2]! - c[2]) - EYE.r * scale;
      if (points[i + 2]! > c[2]) gap = Math.min(gap, d);
    }
    assert.ok(gap > 0 && gap < 0.0005, `${gap}`);
    // the edge of the upper lid touches the ball (the corners of the eye lie beside it)
    for (const p of upperLid()) if (Math.abs(p[0] - EYE.x) < 0.009) { const q = at(p, s), off = Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) - EYE.r * scale; assert.ok(Math.abs(off) < 0.0025, `${off}`); }
  }
});

test("every skull fits under a hat", () => {
  for (const s of FACE_SHAPES) {
    const { points } = headOf({ ...s, flesh: 1 });
    for (let i = 0; i < points.length; i += 3) if (points[i + 1]! > 0.19) assert.ok(points[i + 1]! < TOP + 0.004 && Math.abs(points[i]!) < 0.083 && Math.abs(points[i + 2]! + 0.008) < 0.112, `${points.slice(i, i + 3)}`);
  }
});

test("dark swatches stay as they are, and no skin is brighter than skin can be", () => {
  const luma = (hex: string) => [1, 3, 5].reduce((sum, i, k) => sum + [0.2126, 0.7152, 0.0722][k]! * (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2, 0);
  assert.equal(skinTone("#5b3825"), "#5b3825");
  for (const hex of Object.values(SKIN_COLORS)) assert.ok(luma(skinTone(hex)) < 0.58, hex);
});

test("women in the roster have women's faces, and no two people are the same", () => {
  const people = NPC_ROSTER.filter(({ id }) => !isCastleGuardian(id)), faces = people.map((npc) => getNpcProfile(npc as unknown as NpcState).roleGear.face!);
  assert.equal(new Set(faces.map((f) => f.key)).size, people.length);
  people.forEach(({ name }, i) => assert.equal(faces[i]!.female, isWoman(name), name));
  for (const name of ["Ada Wheatley", "Warden Lyra", "Guard Rhea", "Watch Captain Orla", "Professor Iris", "Nyra Blackstep", "Wenna Threadgood", "Odette Moth"]) assert.ok(isWoman(name), name);
  for (const name of ["Borin Ironhand", "Captain Rowan", "Vale Wren"]) assert.ok(!isWoman(name), name);
  for (const { build: [, height] } of faces) assert.ok(height >= 0.93 && height <= 1.05);
});
