import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, MeshBasicMaterial, PlaneGeometry, TorusGeometry, type MeshStandardMaterial, type Object3D } from "three";
import { BUILDINGS, type BuildingDef } from "@clash/shared";
import { BuildingProxy } from "../Buildings";
import { swordMaterials } from "../avatar-gear";
import { sword } from "../avatar-parts";
import { grassTuftGeometry } from "../grass-geometry";
import { rubble, Soup, wood } from "../house-geometry";
import { barkMaterial, boulderMaterial, leafMaterial, leafShadowMaterial, rubbleMaterial, shared, timberMaterial, worldMaterial } from "../materials";
import { boulderGeometry } from "../rock-geometry";
import { TREE_COLORS, getTreeGeo } from "../World";
import { Built, Instances, Kit, drawn, fernGeometry, plain, rand, type V } from "./sets";

// A small hill, and at its foot a house nobody has come home to. The house stands on the origin with its door to +z.
const smooth = (a: number, b: number, v: number) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const X = 3.2, Z = 2.8, H = 2.8, RIDGE = 1.9, HILL = 4.3;
/** the way down the slope and on to the door is kept clear */
const lane = (x: number, z: number) => (Math.abs(x - 0.6 + smooth(11, 4, z) * 1.8) < 1.5 && z > 2.4) || (x > -1.5 && Math.abs(z - trail(x)) < 1);
/** the path from the door east to the town */
const trail = (x: number) => 6.5 + 1.2 * Math.sin((x - 4) * 0.12);
/** The ground everywhere: level round the house, up over the hill where the path ends, and far hills all round. */
export function groundY(x: number, z: number) {
  const side = Math.exp(-(((x - 1) / 15) ** 2)), up = smooth(12.2, 18.4, z) * side, far = Math.hypot(x, z);
  const rough = 0.1 * Math.sin(x * 1.7 + z * 0.6) + 0.07 * Math.sin(z * 2.3 - x * 0.8);
  return up * (HILL + rough - 1.6 * smooth(22, 42, z)) + smooth(48, 120, far) * (7 + 5 * Math.sin(Math.atan2(z, x) * 5) + 3 * Math.sin(Math.atan2(z, x) * 11 + 1));
}
function hillGeometry() {
  const g = new PlaneGeometry(2, 2, 190, 190).rotateX(-Math.PI / 2), at = g.getAttribute("position"), color: number[] = [];
  for (let i = 0; i < at.count; i++) {
    // small squares where the camera is, large ones far out
    const spread = (u: number) => 15 * u + 135 * u ** 5, x = spread(at.getX(i)), z = spread(at.getZ(i)) + 6, y = groundY(x, z);
    at.setXYZ(i, x, Math.abs(x) < X + 0.1 && Math.abs(z) < Z + 0.1 ? -0.16 : y, z);
    const steep = smooth(0.45, 0.8, Math.hypot(groundY(x + 0.1, z) - y, groundY(x, z + 0.1) - y) / 0.1), worn = Math.max(steep, 0.75 * +lane(x, z) * smooth(20, 16, z), 0.6 * smooth(5.2, 3.4, Math.max(Math.abs(x), Math.abs(z)))), blot = 0.85 + 0.15 * Math.sin(x * 0.9) * Math.sin(z * 1.1) + 0.08 * Math.sin(x * 3.1 + z * 2.7);
    // grass, and bare earth where rain and feet took it away
    color.push((0.92 + worn * 0.55) * blot, (0.95 - worn * 0.08) * blot, (0.82 + worn * 0.5) * blot);
  }
  g.setAttribute("color", new Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}
/** where the path leads: roofs on the next rise, and the castle behind them */
const TOWN = ([["tudor", 84, 0, 0], ["hearth", 88, 17, 3], ["lodge", 97, -9, 0], ["tudor", 100, 21, 3], ["manor", 108, 4, 3], ["tudor", 111, -20, 0], ["hearth", 114, 32, 3], ["castle", 165, 6, 3]] as const)
  .map(([id, x, z, turn]): BuildingDef => ({ ...BUILDINGS.find((b) => b.id === id)!, x, z, yaw: (turn === 3 ? -Math.PI / 2 : 0) as BuildingDef["yaw"] }));
export function Hill() {
  const set = useMemo(() => {
    const earth = worldMaterial("grass", 3.2, "#ffffff", 0.4);
    earth.vertexColors = true;
    const stones: { p: V; s: V; r: V }[][] = [[], [], []], tufts: { p: V; s: number; r: V; c: string }[] = [], weeds: typeof tufts = [], trees: { p: V; s: number; r: V; c: string }[] = [];
    // rock breaks through where the slope is steep and along its edge
    for (let i = 0; i < 74; i++) {
      const edge = i % 3 === 0, x = (rand(i) - 0.5) * 30, z = edge ? 18 + rand(i + 9) * 1.6 : 12.4 + rand(i + 9) * 6, s = 0.25 + rand(i + 21) ** 2 * (Math.abs(x) > 4 ? 1.7 : 0.75);
      if (lane(x, z)) continue;
      stones[i % 3]!.push({ p: [x, groundY(x, z) + s * 0.08, z], s: [s * 1.15, s * 0.9, s], r: [0, rand(i + 5) * 6, 0] });
    }
    for (let i = 0; i < 16; i++) { const x = 1.6 + (rand(i + 70) - 0.5) * 7, z = 9.4 + rand(i + 71) * 2.6, s = 0.07 + rand(i + 72) * 0.12; if (!lane(x, z)) stones[i % 3]!.push({ p: [x, 0.02, z], s: [s, s, s], r: [0, i, 0] }); }
    for (let i = 0; i < 2600; i++) {
      const a = rand(i + 200) * Math.PI * 2, r = 3 + rand(i + 201) * 25, x = Math.cos(a) * r, z = 7 + Math.sin(a) * r;
      if ((Math.abs(x) < X + 0.25 && Math.abs(z) < Z + 0.25) || (lane(x, z) && rand(i + 3) > 0.12)) continue;
      const wild = Math.abs(x) < 5.5 && Math.abs(z) < 5 ? 1.5 : 1;
      tufts.push({ p: [x, groundY(x, z) - 0.02, z], s: (0.6 + rand(i + 202) * 0.7) * wild, r: [0, a * 7, 0], c: ["#7d8f43", "#6b8038", "#94964f", "#5f7434"][i % 4]! });
    }
    // weeds against the walls, and a few that have come inside
    for (let i = 0; i < 60; i++) {
      const wall = i % 4, u = rand(i + 90) * 2 - 1, out = 0.35 + rand(i + 91) * 0.5, p: V = wall === 0 ? [u * X, 0, Z + out] : wall === 1 ? [u * X, 0, -Z - out] : [(wall === 2 ? -1 : 1) * (X + out), 0, u * Z];
      if (lane(p[0], p[2])) continue;
      weeds.push({ p, s: 0.35 + rand(i + 92) * 0.5, r: [0, i, 0], c: ["#5d7a35", "#6d8439", "#4d6a30"][i % 3]! });
    }
    for (const [x, z] of [[-2.9, 1.2], [-2.75, 2.45], [2.95, 2.5], [2.9, 1.5], [-2.95, -0.2]] as const) weeds.push({ p: [x, 0, z], s: 0.3 + rand(x * 9) * 0.2, r: [0, x * 9, 0], c: "#5d7a35" });
    for (let i = 0; i < 54; i++) {
      const a = rand(i + 301) * Math.PI * 2, r = 24 + rand(i + 302) * 46, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if ((z > 8 && Math.abs(x) < 24) || (x > 0 && Math.abs(z - trail(x)) < 9)) continue;
      trees.push({ p: [x, groundY(x, z), z], s: 0.9 + rand(i + 303) * 0.7, r: [0, a * 3, 0], c: TREE_COLORS[i % 5]! });
    }
    return { earth, land: hillGeometry(), stones, rocks: [1, 2, 3].map((seed) => boulderGeometry(seed, 3)), tufts, tuft: grassTuftGeometry(16), blade: plain("#ffffff", 0.9, 0, { side: DoubleSide }), weeds, weed: fernGeometry(), frond: plain("#ffffff", 0.8, 0, { side: DoubleSide, vertexColors: true }), trees, tree: getTreeGeo() };
  }, []);
  useEffect(() => () => { for (const g of [set.land, ...set.rocks, set.tuft, set.weed]) g.dispose(); for (const m of [set.earth, set.blade, set.frond]) m.dispose(); }, [set]);
  return <>
    <mesh geometry={set.land} material={set.earth} castShadow receiveShadow />
    {set.rocks.map((rock, i) => <Instances key={i} geometry={rock} material={boulderMaterial()} at={set.stones[i]!} />)}
    <Instances geometry={set.tuft} material={set.blade} at={set.tufts} castShadow={false} />
    <Instances geometry={set.weed} material={set.frond} at={set.weeds} />
    <Instances geometry={set.tree.trunk} material={barkMaterial()} at={set.trees.map(({ p, s, r }) => ({ p, s, r }))} />
    <Instances geometry={set.tree.crown} material={leafMaterial("#ffffff")} at={set.trees} depth={leafShadowMaterial()} />
    {TOWN.map((def, i) => <group key={i} position={[0, groundY(def.x, def.z) - 0.3, 0]}><BuildingProxy def={def} /></group>)}
  </>;
}

// ------------------------------------------------ the broken house ------------------------------------------------
export interface HouseState { /** 0 closed, 1 open */ door: number; /** the old clothes, thrown over the screen */ drape: number; /** the sword is still on its stand */ sword: boolean }
export const HOUSE_TABLE: V = [1.6, 0.8, -0.85];
/** the middle of the grip; the blade points to +x, along the north wall */
export const SWORD_STAND: V = [0.642, 1.05, -2.434];
const STONES = ["#8f8878", "#a09684", "#7d776b", "#99907f", "#8a7f6c"].map(rubble), OAK = wood("#5b4532"), PALE = wood("#7d6750"), GREY = wood("#6f665a");
/** Walls laid stone by stone, so that they can miss some. `along` runs the length of the wall, `y` up. */
function walls(s: Soup) {
  const course = 0.28;
  const lay = (from: number, to: number, y: number, seed: number, put: (mid: number, long: number, jut: number, tint: readonly number[]) => void, stands: (mid: number) => boolean) => {
    for (let at = from, i = 0; at < to - 0.02; i++) {
      const long = Math.min(to - at, 0.3 + rand(seed + i * 3.7) * 0.32), rest = to - at - long < 0.14 ? to - at : long, mid = at + rest / 2;
      if (stands(mid)) put(mid, rest, (rand(seed + i * 5.1) - 0.5) * 0.05, STONES[Math.floor(rand(seed + i * 9.3) * 5)]!.map((c) => c * (y < 0.4 ? 0.72 : y < 0.8 ? 0.88 : 1)));
      at += rest;
    }
  };
  for (let row = 0; row < 17; row++) {
    const y = (row + 0.5) * course, high = y > H, reach = high ? Z * (1 - (y - H) / RIDGE) : Z;
    const gone = (mid: number) => y > 0.8 && rand(row * 17.3 + mid * 5) > 0.975;
    for (const side of [-1, 1]) {
      // the long walls; the door is in the south one, and the north one has lost a corner
      if (!high) for (const [a, b] of side > 0 && y < 2.24 ? [[-X - 0.2, -1.74], [-0.66, X + 0.2]] as const : [[-X - 0.2, X + 0.2]] as const)
        lay(a, b, y, row * 31 + side * 7, (mid, long, jut, tint) => s.box(mid, y, side * (Z + 0.12 + jut), long, course, 0.26, tint), (mid) => !gone(mid) && y < (side < 0 ? 1.9 + smooth(-2.6, -0.8, mid) * 1.2 : 1.4 + smooth(-3.3, -1.9, mid) * 1.6) + rand(mid * 7) * 0.3);
      // the gable walls: a window in the east one, and little left of the west one above a man's height
      if (reach > 0.15) for (const [a, b] of side > 0 && y > 1.05 && y < 2.05 ? [[-reach, -0.1], [1.2, reach]] as const : [[-reach, reach]] as const)
        lay(a, b, y, row * 43 + side * 11, (mid, long, jut, tint) => s.box(side * (X + 0.12 + jut), y, mid, 0.26, course, long, tint), (mid) => !gone(mid) && (side > 0 ? y < 4 + rand(mid * 3) * 0.5 : y < 1.95 + 0.55 * smooth(-0.6, 2.4, mid) + 0.35 * Math.sin(mid * 2.6) ** 2));
    }
  }
  // what fell lies where it fell
  for (let i = 0; i < 70; i++) {
    const inside = i > 46, r = rand(i + 11), a = rand(i + 12) * 6.3, near = Math.sqrt(rand(i + 13)), size = 0.12 + rand(i + 14) * 0.2,
      x = inside ? -2.75 + r * 0.5 : -X - 0.75 - near * 1.1 * r, z = inside ? 0.2 + rand(i + 15) * 1.6 : -1.6 + Math.cos(a) * near * 2, tint = STONES[i % 5]!;
    s.beam([x - size * 0.6, size * 0.4 + (inside ? 0 : 0.3 * (1 - near) * r), z], [x + size * 0.6, size * 0.45, z + (r - 0.5) * size], size, size * 0.8, tint);
  }
}
/** Rafters and overlapping boards. West of the break the roof has come down. */
function roof(s: Soup) {
  const eave = Z + 0.42, slope = RIDGE / (Z + 0.12), top = H + RIDGE + 0.06, on = (x: number, out: number, side: number, lift = 0): V => [x, top - out * slope + lift, side * out];
  const broken = (row: number, side: number) => (side > 0 ? 0.1 : 0.95) + 0.75 * (rand(row * 3 + side) - 0.5) - (row > 6 ? 1.1 : 0);
  s.beam([-0.5, top - 0.1, 0], [X + 0.4, top - 0.1, 0], 0.16, 0.2, OAK);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const x = -X + i * 0.8, whole = x > 0.2, from = whole ? 0.02 : 1.1 + rand(i + side * 5) * 1.7;
      if (x > -2.9 || side > 0) s.beam(on(x, from, side, -0.12), on(x + (whole ? 0 : 0.05), eave, side, -0.12), 0.1, 0.13, OAK);
    }
    for (let row = 0; row < 9; row++) for (let x = X + 0.42, i = 0; x > -X - 0.4; i++) {
      const long = 0.6 + rand(row * 13 + i * 3 + side) * 0.6, out = eave - row * (eave / 9), seed = row * 7 + i * 11 + side * 3;
      // on the fallen side a few boards still cling to the eaves
      if (x - long * 0.6 > broken(8 - row, side) ? rand(seed) > 0.05 : row < 2 && rand(seed) > 0.62) {
        const lift = 0.03 + rand(seed + 1) * 0.03, sag = (rand(seed + 2) - 0.5) * 0.06, tint = [OAK, PALE, GREY, GREY][Math.floor(rand(seed + 4) * 4)]!, mid = out - 0.16;
        s.beam(on(x, mid, side, lift), on(x - long + 0.015, mid, side, lift + sag), 0.42, 0.035, tint, [0, 1, side * (slope + 0.12)]);
      }
      x -= long;
    }
  }
  // tie beams; the one over the door has snapped and hangs into the room
  s.box(0, H - 0.1, -1.9, X * 2 + 0.3, 0.18, 0.18, OAK); s.box(1.6, H - 0.1, 0, X + 0.2, 0.18, 0.18, OAK);
  s.beam([X, H - 0.1, 1.9], [0.15, H - 0.16, 1.9], 0.18, 0.18, OAK); s.beam([-1.75, 2.35, 1.35], [-3, 0.06, 0.35], 0.16, 0.18, OAK); s.beam([-1.2, H + 0.9, -0.6], [-3.1, 1.95, -2.2], 0.14, 0.16, OAK);
}
function webTexture() {
  return drawn(256, 256, (g) => {
    g.strokeStyle = "rgba(255,255,255,0.7)"; g.lineWidth = 1.1;
    const spokes = Array.from({ length: 8 }, (_, i) => (i / 7) * Math.PI / 2 + (i % 7 ? (rand(i + 5) - 0.5) * 0.09 : 0));
    for (const a of spokes) { g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 250, Math.sin(a) * 250); g.stroke(); }
    g.lineWidth = 0.8;
    for (let ring = 1; ring < 12; ring++) for (let i = 1; i < 8; i++) {
      if (rand(ring * 9 + i) > 0.86) continue;
      const r = ring * 20 * (1 + (rand(ring) - 0.5) * 0.1), a = spokes[i - 1]!, b = spokes[i]!, m = (a + b) / 2;
      g.beginPath(); g.moveTo(Math.cos(a) * r, Math.sin(a) * r); g.quadraticCurveTo(Math.cos(m) * r * 0.86, Math.sin(m) * r * 0.86, Math.cos(b) * r, Math.sin(b) * r); g.stroke();
    }
  });
}
/** light through a hole in the roof: from `foot` on the floor up along `sun`, brightest in the middle */
function shafts(sun: V) {
  const at: number[] = [], color: number[] = [];
  for (const [x, z, w, k] of [[1.5, -0.8, 0.55, 1], [0.3, -2, 0.5, 0.8], [-0.7, 0.3, 0.4, 0.7], [0.55, 0.6, 0.24, 0.9]] as const) for (const turn of [0.4, 2]) {
    const cx = Math.cos(turn) * w, cz = Math.sin(turn) * w, point = (e: number, h: number) => at.push(x + cx * e + sun[0] / sun[1] * h, h, z + cz * e + sun[2] / sun[1] * h), glow = (v: number) => color.push(v, v * 0.86, v * 0.62);
    for (const [e0, e1] of [[-1, 0], [0, 1]] as const) for (const [h0, h1, k0, k1] of [[0.02, 1.4, 0.5, 1], [1.4, 3.6, 1, 0]] as const)
      for (const [e, h, v] of [[e0, h0, k0], [e1, h0, k0], [e1, h1, k1], [e0, h0, k0], [e1, h1, k1], [e0, h1, k1]] as const) { point(e, h); glow(e ? 0 : v * k * 0.17); }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(at, 3)); g.setAttribute("color", new Float32BufferAttribute(color, 3));
  return g;
}
/** One room under half a roof: a crooked door, a table with folded clothes, a screen to change behind and a wooden sword on its stand. */
export function House({ state, sun }: { state: HouseState; sun: V }) {
  const door = useRef<Object3D>(null), drape = useRef<Object3D>(null), blade = useRef<Object3D>(null);
  const { room, leaf, cloth, rest, webs, web, beams, ray } = useMemo(() => {
    const kit = new Kit(), beam = shared("wood", 1.5, "#5a4a3a", 0.5), plank = shared("wood", 1.5, "#8c7b66", 0.5), linen = shared("canvas", 0.9, "#cbbd9c", 0.6), rug = shared("canvas", 0.5, "#6b3a30", 0.6),
      iron = plain("#2a2826", 0.5, 0.8), clay = plain("#94583c", 0.85), dark = plain("#4a4640", 0.9), timber = timberMaterial();
    const stone = new Soup("color"), boards = new Soup("color");
    walls(stone); roof(boards);
    // frames of the doorway and the window, and a floor that has lost a board or two
    boards.box(-1.76, 1.12, Z + 0.1, 0.14, 2.24, 0.34, OAK); boards.box(-0.64, 1.12, Z + 0.1, 0.14, 2.24, 0.34, OAK); boards.box(-1.2, 2.3, Z + 0.1, 1.5, 0.16, 0.36, OAK);
    boards.box(X + 0.12, 1.02, 0.55, 0.34, 0.1, 1.5, OAK); boards.box(X + 0.12, 2.1, 0.55, 0.34, 0.12, 1.6, OAK); boards.beam([X + 0.1, 1.05, 0.55], [X + 0.1, 1.7, 0.72], 0.06, 0.05, OAK);
    for (let i = 0; i < 26; i++) for (let j = 0, x = -X; x < X - 0.05; j++) {
      const long = Math.min(X - x, 1.3 + rand(i * 7 + j) * 1.4), z = -Z + (i + 0.5) * (Z * 2 / 26);
      if (rand(i * 3 + j * 11) > 0.07 || Math.abs(x + long / 2) < 1.4) boards.box(x + long / 2, -0.03 + (rand(i + j * 5) - 0.5) * 0.008, z, long - 0.012, 0.05, Z * 2 / 26 - 0.012, [OAK, PALE, GREY][Math.floor(rand(i * 5 + j) * 3)]!);
      x += long;
    }
    for (let i = 0; i < 9; i++) { const a = rand(i + 60) * 3, x = i % 2 ? 2.5 + rand(i) * 0.4 : -2.55 + rand(i) * 0.7, z = i % 2 ? 1.7 + rand(i + 4) * 0.7 : 1.5 + rand(i + 4) * 1; boards.beam([x, 0.03 + i * 0.012, z], [x + Math.cos(a) * 0.7, 0.05 + rand(i + 8) * 0.12, z + Math.sin(a) * 0.4], 0.16, 0.03, i % 3 ? GREY : PALE); }
    kit.add(rubbleMaterial(), stone.build()!).add(timber, boards.build()!);
    kit.add(shared("stone", 1.4, "#8e877c", 0.5), new CylinderGeometry(0.62, 0.7, 0.12, 9).scale(1.2, 1, 0.6), [-1.2, 0, Z + 0.55]);
    // table, chest, and a shelf that has lost its bracket
    const [tx, ty, tz] = HOUSE_TABLE;
    kit.box(plank, [1.35, 0.06, 0.7], [tx, ty - 0.03, tz]);
    for (const x of [-0.58, 0.58]) for (const z of [-0.26, 0.26]) kit.box(beam, [0.08, ty - 0.06, 0.08], [tx + x, (ty - 0.06) / 2, tz + z]);
    kit.box(beam, [1.1, 0.5, 0.55], [2.4, 0.25, -2.4]).box(iron, [1.12, 0.05, 0.57], [2.4, 0.38, -2.4]);
    kit.box(plank, [1.5, 0.05, 0.28], [0.4, 1.72, -2.65], [0, 0, -0.09]);
    for (const [i, x] of [-0.12, 0.22, 0.95].entries()) kit.add(i % 2 ? dark : clay, new CylinderGeometry(0.09, 0.07, 0.2 + i * 0.03, 14), [x, 1.86 - (x - 0.4) * 0.09 + i * 0.015, -2.65]);
    kit.add(clay, new CylinderGeometry(0.1, 0.07, 0.2, 12, 1, true, 0, 4.2), [1.05, 0.09, -2.1], [1.4, 0.6, 0]);
    // the folding screen: three panels of old cloth in wooden frames, taller than the shoulders
    for (let i = 0; i < 3; i++) {
      const turn = i % 2 ? 0.34 : -0.34, at: V = [-2.68 + i * 0.86, 0, -0.95];
      const place = (size: V, dx: number, y: number) => new BoxGeometry(...size).translate(dx, y, 0).rotateY(turn).translate(...at);
      kit.add(linen, place([0.8, 1.42, 0.02], 0, 0.84));
      for (const x of [-0.42, 0.42]) kit.add(beam, place([0.055, 1.66, 0.055], x, 0.83));
      for (const y of [0.14, 1.56]) kit.add(beam, place([0.86, 0.06, 0.045], 0, y));
    }
    // a low cupboard with a faded cloth, and on it the stand: two forked uprights the sword lies across
    const [sx, sy, sz] = SWORD_STAND, mid = sx - 0.29;
    kit.box(plank, [1.16, 0.7, 0.36], [mid, 0.35, sz - 0.05]).box(beam, [1.24, 0.05, 0.42], [mid, 0.725, sz - 0.05]).box(rug, [0.86, 0.012, 0.424], [mid, 0.756, sz - 0.05]).box(rug, [0.86, 0.22, 0.008], [mid, 0.65, sz + 0.166]);
    kit.box(beam, [0.72, 0.035, 0.17], [mid, 0.78, sz]).box(beam, [0.5, 0.035, 0.03], [mid, 0.9, sz]);
    for (const x of [sx - 0.12, sx - 0.52]) kit.box(beam, [0.035, sy - 0.81, 0.05], [x, (sy + 0.77) / 2, sz]).box(beam, [0.035, 0.055, 0.016], [x, sy, sz + 0.02]).box(beam, [0.035, 0.055, 0.016], [x, sy, sz - 0.02]);
    const rest = new Kit(), { blade, hilt, grip } = sword();
    [blade, hilt, grip].forEach((part, i) => rest.add(swordMaterials("wooden_sword")[i]!, part.clone(), [0, 0, 0], [0, 0, Math.PI / 2]));
    const leaf = new Kit();
    for (let i = 0; i < 5; i++) if (i !== 3) leaf.box(plank, [0.185, i === 1 ? 1.7 : 2.1, 0.05], [0.1 + i * 0.19, i === 1 ? 1.29 : 1.09, 0]); else leaf.box(plank, [0.185, 0.9, 0.05], [0.1 + i * 0.19, 1.6, 0]);
    for (const y of [0.45, 1.75]) leaf.box(beam, [0.92, 0.1, 0.05], [0.46, y, 0.04]);
    leaf.add(iron, new TorusGeometry(0.06, 0.012, 6, 16), [0.86, 1.05, 0.05]);
    // the kameez hangs over the top rail, front and back
    const cloth = new PlaneGeometry(0.62, 1.1, 14, 20), at = cloth.getAttribute("position");
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), along = at.getY(i), side = Math.sign(along) || 1, down = Math.max(0, Math.abs(along) - 0.05);
      at.setXYZ(i, x * (1 + down * 0.25), 0.045 - down + Math.min(Math.abs(along), 0.05) * -0.2, side * (0.05 + down * 0.05) + Math.sin(x * 26 + side) * 0.02 * (0.4 + down * 2));
    }
    cloth.computeVertexNormals();
    return { room: kit, leaf, cloth, rest, web: new MeshBasicMaterial({ map: webTexture(), color: "#c9c2b2", transparent: true, opacity: 0.34, depthWrite: false, side: DoubleSide }), webs: new PlaneGeometry(0.75, 0.75),
      beams: shafts(sun), ray: new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide, fog: false }) };
  }, [sun]);
  const hung = useMemo(() => shared("canvas", 0.6, "#d9d2c0", 0.4).clone() as MeshStandardMaterial, []);
  useEffect(() => { hung.side = DoubleSide; hung.vertexColors = false; return () => hung.dispose(); }, [hung]);
  useEffect(() => () => { for (const g of [cloth, webs, beams]) g.dispose(); web.map?.dispose(); web.dispose(); ray.dispose(); }, [cloth, webs, beams, web, ray]);
  useFrame(() => {
    // one hinge is gone: it leans, and drops a little as it opens
    if (door.current) door.current.rotation.set(0, state.door * 1.6, -0.055, "YXZ");
    if (blade.current) blade.current.visible = state.sword;
    if (drape.current) { drape.current.visible = state.drape > 0; drape.current.position.y = 1.6 + (1 - state.drape) * 0.55; drape.current.rotation.z = (1 - state.drape) * 0.5; }
  });
  return <>
    <Built kit={room} />
    <group ref={door as never} position={[-1.68, 0.03, 2.78]}><Built kit={leaf} /></group>
    <group ref={blade as never} position={SWORD_STAND}><Built kit={rest} /></group>
    <group ref={drape as never} position={[-1.82, 1.6, -0.95]} rotation={[0, 0.34, 0]}><mesh geometry={cloth} material={hung} castShadow receiveShadow /></group>
    {([[-2.8, 2.2, 2.76, 0], [1.05, 2.3, -2.76, 0], [0.45, 1.3, -2.6, 0], [2.82, 2.35, 2.7, Math.PI], [3.16, 2.4, -2.35, -Math.PI / 2]] as const).map(([x, y, z, turn], i) => <mesh key={i} geometry={webs} material={web} position={[x, y, z]} rotation={[0, turn, 0]} />)}
    <mesh geometry={beams} material={ray} />
  </>;
}
