import assert from "node:assert/strict";
import test from "node:test";
import { BUILDINGS, propBox } from "@clash/shared";
import { furnitureGeometry, pieceFor, type PieceKind } from "./furniture";

type Piece = { kind: PieceKind; w: number; h: number; d: number; face: "+x" | "+z" };
const pieces = new Map<string, Piece>();
for (const def of BUILDINGS) for (const p of def.props) {
  const b = propBox(def, p), kind = p.kind ?? (p.hidden ? undefined : pieceFor(b, p.color, p.glow));
  const along = kind === "bed" || kind === "bunk";
  if (kind) pieces.set([kind, b.w, b.h, b.d].join(" "), { kind, w: b.w, h: b.h, d: b.d, face: !p.kind || (b.w > b.d) !== along ? "+z" : "+x" });
}

test("every piece stays inside its collider's footprint, stands on the floor and keeps its budget", () => {
  assert.ok(pieces.size > 40);
  const over: string[] = [];
  for (const [name, { kind, w, h, d, face }] of pieces) {
    let tris = 0;
    // cloth, straw and the globe's brass ring are light; everything else is what a player bumps into
    const slack = kind === "banner" || kind === "globe" || kind === "hay" ? 0.12 : 0.03;
    for (const [slot, g] of Object.entries(furnitureGeometry(kind, w, h, d, face))) {
      const pos = g.getAttribute("position").array, uv = g.getAttribute("uv").array;
      assert.ok(pos.every(Number.isFinite) && uv.every(Number.isFinite) && g.getAttribute("normal").array.every(Number.isFinite), `${name} ${slot} has broken numbers`);
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      for (const [axis, half, a, b] of [["x", w / 2, min.x, max.x], ["z", d / 2, min.z, max.z]] as const) if (a < -half - slack || b > half + slack) over.push(`${name} ${slot} ${axis} ${a.toFixed(3)}..${b.toFixed(3)} of ${half}`);
      if (min.y < -0.05) over.push(`${name} ${slot} sinks to ${min.y.toFixed(3)}`);
      tris += g.index!.count / 3;
    }
    const limit = kind === "chair" ? 1500 : kind === "bookshelf" && Math.max(w, d) > 3 ? 9500 : 5600;
    if (tris > limit) over.push(`${name} has ${tris} triangles`);
  }
  assert.deepEqual(over, []);
});

test("the same piece is built once and shared", () => {
  assert.equal(furnitureGeometry("chair", 0.45, 0.45, 0.45, "+z"), furnitureGeometry("chair", 0.45, 0.45, 0.45, "+z"));
});

test("plain blocks are recognised by shape and the rest stay blocks", () => {
  assert.equal(pieceFor({ w: 3, h: 0.03, d: 13 }, "#8a1f2a"), "rug");
  assert.equal(pieceFor({ w: 1.4, h: 0.35, d: 1.4 }, "#ffc860", true), "chandelier");
  assert.equal(pieceFor({ w: 8, h: 0.45, d: 3.4 }, "#6a6a72"), undefined);
});
