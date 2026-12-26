import assert from "node:assert/strict";
import { test } from "node:test";
import { FACE_CHOICES, NPC_ROSTER, isCastleGuardian, type NpcState } from "@clash/shared";
import { EYE_AT, FACE_SHAPES, eyePlace, faceLook, isWoman, playerLook, warpHead, type FaceShape } from "./face-looks.ts";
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
    assert.ok(Math.abs(a[0] + b[0]) < 1e-9 || p[0] === 0);
    assert.ok(a[1] === b[1] && a[2] === b[2]);
    assert.ok(moved < 0.02, `${p} moved ${moved}`);
  }
  for (const [i, s] of FACE_SHAPES.entries()) for (const t of FACE_SHAPES.slice(i + 1))
    assert.ok(Math.max(...LANDMARKS.map((p) => { const a = at(p, s), b = at(p, t); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); })) > 0.0015);
});

test("the lids stay on the eyeball in every face", () => {
  for (const s of FACE_SHAPES) {
    const { at: c, scale } = eyePlace(s);
    for (const [dx, dy, dz] of [[0, 0, 0.016], [0.0149, 0, 0.005], [-0.0149, 0, 0.005], [0, 0.0051, 0.0151]] as V3[]) {
      const p = at([EYE_AT[0] + dx, EYE_AT[1] + dy, EYE_AT[2] + dz], s);
      assert.ok(Math.hypot(p[0] - c[0] - dx * scale, p[1] - c[1] - dy * scale, p[2] - c[2] - dz * scale) < 2e-4);
    }
  }
});

test("women in the roster have women's faces, and no two people are the same", () => {
  const people = NPC_ROSTER.filter(({ id }) => !isCastleGuardian(id)), faces = people.map((npc) => getNpcProfile(npc as unknown as NpcState).roleGear.face!);
  assert.equal(new Set(faces.map((f) => f.key)).size, people.length);
  people.forEach(({ name }, i) => assert.equal(faces[i]!.female, isWoman(name), name));
  for (const name of ["Ada Wheatley", "Warden Lyra", "Guard Rhea", "Watch Captain Orla", "Professor Iris", "Nyra Blackstep", "Wenna Threadgood", "Odette Moth"]) assert.ok(isWoman(name), name);
  for (const name of ["Borin Ironhand", "Captain Rowan", "Vale Wren"]) assert.ok(!isWoman(name), name);
  for (const { build: [, height] } of faces) assert.ok(height >= 0.93 && height <= 1.05);
});
