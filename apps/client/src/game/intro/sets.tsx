import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh,
  Matrix4, MeshStandardMaterial, Object3D, PlaneGeometry, SRGBColorSpace, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BUILDINGS } from "@clash/shared";
import { BuildingProxy } from "../Buildings";
import { Decor, InstancedRocks, InstancedTrees, TREE_COLORS, getTreeGeo } from "../World";
import { Grass } from "../Grass";
import { LodTicker } from "../lod";
import { Ocean } from "../Ocean";
import { slabGeometry } from "../sdf";
import { groundMaterial, leafMaterial, leafShadowMaterial, shared } from "../materials";
import type { RenderQuality } from "../lod-policy";

export const rand = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
export type V = [number, number, number];

/** Collects boxes and pipes by material, then draws each material once. */
export class Kit {
  private readonly parts = new Map<Material, BufferGeometry[]>();
  add(material: Material, geometry: BufferGeometry, at: V = [0, 0, 0], turn: V = [0, 0, 0]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (turn[0]) g.rotateX(turn[0]);
    if (turn[1]) g.rotateY(turn[1]);
    if (turn[2]) g.rotateZ(turn[2]);
    g.translate(...at);
    if (!g.getAttribute("color")) g.setAttribute("color", new Float32BufferAttribute(new Float32Array(g.getAttribute("position").count * 3).fill(1), 3));
    const list = this.parts.get(material);
    if (list) list.push(g); else this.parts.set(material, [g]);
    return this;
  }
  box(material: Material, size: V, at: V, turn?: V) { return this.add(material, new BoxGeometry(...size), at, turn); }
  build() { return [...this.parts].map(([material, list]) => ({ material, geometry: mergeGeometries(list)! })); }
}
export function Built({ kit, castShadow = true }: { kit: Kit; castShadow?: boolean }) {
  const meshes = useMemo(() => kit.build(), [kit]);
  useEffect(() => () => meshes.forEach((m) => m.geometry.dispose()), [meshes]);
  return <>{meshes.map((m, i) => <mesh key={i} geometry={m.geometry} material={m.material} castShadow={castShadow} receiveShadow />)}</>;
}
export function Instances({ geometry, material, at, castShadow = true, depth }: {
  geometry: BufferGeometry; material: Material; at: readonly { p: V; s?: number | V; r?: V; c?: string }[]; castShadow?: boolean; depth?: Material;
}) {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current, dummy = new Object3D(), color = new Color();
    if (!mesh) return;
    at.forEach(({ p, s = 1, r = [0, 0, 0], c }, i) => {
      dummy.position.set(...p); dummy.rotation.set(...r);
      if (typeof s === "number") dummy.scale.setScalar(s); else dummy.scale.set(...s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (c) mesh.setColorAt(i, color.set(c));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [at]);
  return <instancedMesh ref={ref} args={[geometry, material, at.length]} castShadow={castShadow} receiveShadow customDepthMaterial={depth as never} dispose={null} />;
}
export function drawn(width: number, height: number, paint: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  paint(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
export const plain = (color: string, roughness: number, metalness = 0, extra: object = {}) => new MeshStandardMaterial({ color, roughness, metalness, ...extra });

// ------------------------------------------------ Lahore bazaar ------------------------------------------------
const ROWS = 9, SHOP = 5.2, FRONT = 3.7, STORE_ROW = 5;
const rowZ = (row: number) => (row - 4) * SHOP + 0.8;
const SIGNS: [string, string, string, string][] = [
  ["بٹ سویٹس", "BUTT SWEETS", "#a5281f", "#ffe7b0"], ["کتاب گھر", "KITAB GHAR", "#1f4d3a", "#f3e6c4"], ["لاہور کلاتھ ہاؤس", "LAHORE CLOTH HOUSE", "#243b73", "#ffffff"],
  ["موبائل سنٹر", "MOBILE CENTRE", "#0f6b74", "#ffffff"], ["چائے خانہ", "CHAI KHANA", "#8a4a16", "#ffeccb"], ["احمد جنرل اسٹور", "AHMED GENERAL STORE", "#0d5a34", "#fff6d8"],
  ["شاہی حلوہ پوری", "SHAHI HALWA PURI", "#b06a12", "#fff3d6"], ["نیو فیشن ٹیلرز", "NEW FASHION TAILORS", "#5c2350", "#ffe9f6"], ["پاک الیکٹرک", "PAK ELECTRIC", "#20303a", "#ffd76a"],
];
const signTexture = ([urdu, english, back, ink]: (typeof SIGNS)[number]) => drawn(512, 112, (g) => {
  g.fillStyle = back; g.fillRect(0, 0, 512, 112);
  g.strokeStyle = ink; g.globalAlpha = 0.6; g.lineWidth = 4; g.strokeRect(7, 7, 498, 98); g.globalAlpha = 1;
  g.fillStyle = ink; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "700 46px 'Noto Nastaliq Urdu','Urdu Typesetting','Segoe UI',Tahoma,sans-serif"; g.direction = "rtl"; g.fillText(urdu, 256, 44, 470);
  g.font = "700 21px 'Segoe UI',Arial,sans-serif"; g.direction = "ltr"; g.fillText(english, 256, 91, 470);
});

export interface BazaarLights { /** share of the street still lit, counted from the store outward */ power: number }
export function Bazaar({ lights }: { lights: BazaarLights }) {
  const set = useMemo(() => {
    const kit = new Kit(), walls = ["#b9a58a", "#a88f78", "#9fa39a", "#b7a27b", "#a58a80"].map((c) => shared("plaster", 3.2, c, 0.5)),
      concrete = shared("stone", 2.6, "#8f8a82", 0.4), wood = shared("timber", 1.4, "#6a4a33", 0.4), dark = plain("#1a1614", 0.95), steel = plain("#7f868a", 0.42, 0.75),
      road = shared("pavers", 3.4, "#77716a", 0.5), shutter = plain("#5c6a70", 0.5, 0.6);
    kit.box(road, [7.4, 0.2, 90], [0, -0.1, 0]);
    // each row has its own lamp material, so the street can go dark one shop at a time
    const glow = Array.from({ length: ROWS }, () => plain("#ffd9a0", 0.6, 0, { emissive: new Color("#ffab4d"), emissiveIntensity: 1.6 })),
      signs = SIGNS.map((s) => { const map = signTexture(s); return new MeshStandardMaterial({ map, emissiveMap: map, emissive: new Color("#ffffff"), emissiveIntensity: 0.55, roughness: 0.5 }); });
    for (let row = 0; row < ROWS; row++) for (const side of [-1, 1]) {
      const z = rowZ(row), id = row * 2 + (side > 0 ? 1 : 0), wall = walls[id % walls.length]!, floors = 2 + Math.floor(rand(id + 3) * 2.2), top = 3.1 + floors * 2.9, store = side < 0 && row === STORE_ROW;
      const out = (d: number) => side * (FRONT + d);
      // pillars, lintel and the storeys above
      for (const e of [-1, 1]) kit.box(wall, [0.5, 3.1, 0.55], [out(0.25), 1.55, z + e * (SHOP / 2 - 0.27)]);
      kit.box(wall, [5.6, top - 3, SHOP], [out(2.8), 3 + (top - 3) / 2, z]);
      kit.box(concrete, [0.34, 0.14, SHOP + 0.05], [out(-0.12), 3.05, z]).box(concrete, [0.5, 0.26, SHOP + 0.05], [out(0.1), top + 0.1, z]);
      kit.box(concrete, [1.1, 0.16, SHOP], [side * (FRONT - 0.35), 0.08, z]);
      if (store) {
        // the general store is a real room: we leave it through this door
        kit.box(concrete, [6, 0.12, SHOP], [out(3), 0.04, z]).box(wall, [0.2, 3, SHOP], [out(5.9), 1.5, z]).box(wall, [5.9, 0.12, SHOP], [out(3), 3, z]);
        for (const e of [-1, 1]) {
          kit.box(wall, [5.9, 3, 0.14], [out(3), 1.5, z + e * (SHOP / 2 - 0.07)]);
          kit.box(wall, [0.2, 3, 1.05], [out(0.1), 1.5, z + e * 1.8]);
          kit.box(wood, [0.26, 2.5, 0.13], [out(0.08), 1.25, z + e * 1.22]);
          for (let shelf = 0; shelf < 4; shelf++) kit.box(wood, [4.4, 0.05, 0.4], [out(3.2), 0.5 + shelf * 0.6, z + e * 2.28]);
        }
        kit.box(wood, [0.26, 0.16, 2.6], [out(0.08), 2.52, z]).box(wall, [0.2, 0.5, 2.6], [out(0.1), 2.82, z]);
        kit.box(wood, [0.7, 1, 1.7], [out(4.3), 0.5, z + 1.1]);
      } else {
        const open = rand(id + 9) > 0.22;
        kit.box(dark, [1.6, 3, SHOP - 0.1], [out(1.6), 1.5, z]);
        if (open) {
          kit.box(glow[row]!, [0.06, 0.12, SHOP * 0.6], [out(0.62), 2.7, z]);
          kit.box(wood, [0.9, 0.95, SHOP - 1.3], [out(0.35), 0.48, z]);
          for (let shelf = 0; shelf < 3; shelf++) kit.box(wood, [0.25, 0.05, SHOP - 1.1], [out(0.75), 1.3 + shelf * 0.45, z]);
        } else kit.box(shutter, [0.1, 2.9, SHOP - 1.1], [out(0.3), 1.45, z]);
      }
      const canopy = shared("canvas", 1.2, ["#9c3b2e", "#2f6b52", "#c08a2f", "#3b5a86"][id % 4]!, 0.6);
      if (!store) kit.box(canopy, [1.5, 0.05, SHOP - 0.5], [side * (FRONT - 0.7), 2.72, z], [0, 0, side * 0.24]);
      const board = new PlaneGeometry(SHOP - 0.9, 0.92);
      kit.add(signs[store ? 5 : id % 9 === 5 ? 1 : id % 9]!, board, [side * (FRONT - 0.2), 3.5, z], [0, -side * Math.PI / 2, 0]);
      // storeys: shuttered windows, some lit, and a jharokha balcony on every other house
      for (let f = 0; f < floors; f++) for (const e of [-1, 1]) {
        const y = 4.9 + f * 2.8, lit = rand(id * 7 + f * 3 + e) > 0.45;
        if (y + 1 > top) continue;
        kit.box(wood, [0.1, 1.5, 1.1], [side * (FRONT - 0.03), y, z + e * 1.25]).box(lit ? glow[row]! : dark, [0.06, 1.2, 0.8], [side * (FRONT - 0.08), y, z + e * 1.25]);
        if (f === 0 && row % 2 === (side > 0 ? 1 : 0)) kit.box(wood, [0.08, 0.7, 1.5], [side * (FRONT - 0.75), y - 0.75, z + e * 1.25]).box(concrete, [0.8, 0.09, 1.6], [side * (FRONT - 0.38), y - 1.12, z + e * 1.25]);
        if (rand(id + f * 5 + e * 2) > 0.7) kit.box(steel, [0.36, 0.5, 0.75], [side * (FRONT - 0.2), y - 1.25, z + e * 0.2]);
      }
    }
    // poles, sagging wires and the skyline: a dome between minarets, far off in the haze
    const wire = plain("#15130f", 0.8);
    for (const z of [-26, -9, 13, 30]) {
      kit.add(steel, new CylinderGeometry(0.07, 0.1, 8, 7), [3.1, 4, z]).box(steel, [1.2, 0.08, 0.08], [3.1, 7.6, z]);
      for (let i = 0; i < 3; i++) kit.add(wire, new TubeGeometry(new CatmullRomCurve3([new Vector3(2.7 + i * 0.4, 7.6, z), new Vector3(1.2 - i, 6.4 - i * 0.2, z - 5), new Vector3(-3.6, 7.2 + i * 0.3, z - 9)]), 12, 0.013, 4));
    }
    const far = plain("#7d5a54", 1);
    const onion = (r: number, x: number, y: number) => kit.add(far, new SphereGeometry(r, 24, 16).scale(1, 0.94, 1), [x, y + r * 0.62, -92]).add(far, new CylinderGeometry(r * 0.8, r * 0.84, r * 0.6, 20), [x, y + r * 0.2, -92])
      .add(far, new ConeGeometry(r * 0.42, r * 0.7, 16), [x, y + r * 1.72, -92]).add(far, new CylinderGeometry(0.07, 0.12, r * 0.7, 6), [x, y + r * 2.2, -92]);
    onion(5.2, -9, 13); onion(3.4, -18, 11.5); onion(3.4, 0, 11.5);
    kit.box(far, [27, 11.5, 6], [-9, 5.75, -92]).box(far, [9, 15, 6.6], [-9, 7.5, -92]);
    for (let i = 0; i < 16; i++) kit.box(far, [0.7, 0.8, 0.5], [-22 + i * 1.73, 11.8, -89.2]);
    // roofs of the old city close the other end of the street
    for (let i = 0; i < 26; i++) { const tall = 7 + rand(i + 61) * 11; kit.box(far, [6, tall, 6], [-62 + i * 5, tall / 2, 74 + rand(i + 80) * 14]); }
    for (const x of [-24, 6]) kit.add(far, new CylinderGeometry(1.1, 1.4, 27, 10), [x, 13.5, -92]).add(far, new SphereGeometry(1.5, 12, 8), [x, 28, -92]).add(far, new ConeGeometry(0.4, 3, 8), [x, 30.5, -92]);
    return { kit, glow, signs };
  }, []);
  const goods = useMemo(() => {
    const x = -FRONT - 3.2, z = rowZ(STORE_ROW), colors = ["#c8412f", "#e0a93a", "#2f7d5b", "#2d62a3", "#efe6d2", "#7b3f8c", "#d9772b"];
    return Array.from({ length: 200 }, (_, i) => {
      const e = i % 2 ? 1 : -1, shelf = Math.floor(i / 2) % 4, along = Math.floor(i / 8);
      return { p: [x - 2.05 + along * 0.17, 0.63 + shelf * 0.6, z + e * 2.24] as V, s: [0.12, 0.17 + rand(i) * 0.13, 0.2] as V, c: colors[Math.floor(rand(i + 40) * 7)]! };
    });
  }, []);
  const fruit = useMemo(() => Array.from({ length: 150 }, (_, i) => {
    const cart = i % 3;
    return { p: [2.35 + (rand(i) - 0.5) * 0.75, 0.98 + rand(i + 9) * 0.17, -1.2 + cart * 0.62 + (rand(i + 20) - 0.5) * 0.5] as V, s: 0.065 + rand(i + 5) * 0.015, c: ["#e08a1e", "#c23327", "#8fae3a"][cart]! };
  }), []);
  // strings of bulbs, one after another down the whole street
  const bulbs = useMemo(() => Array.from({ length: ROWS * 11 }, (_, i) => {
    const row = Math.floor(i / 11), u = (i % 11) / 10;
    return { p: [-FRONT + u * FRONT * 2, 4.35 - Math.sin(u * Math.PI) * 0.75, rowZ(row) + 2.4] as V, s: 0.055 };
  }), []);
  const small = useMemo(() => ({
    box: new BoxGeometry(1, 1, 1), ball: new SphereGeometry(1, 10, 8), paint: plain("#ffffff", 0.55), peel: plain("#ffffff", 0.5),
    bulb: Array.from({ length: ROWS }, () => plain("#fff1d0", 0.4, 0, { emissive: new Color("#ffc46a"), emissiveIntensity: 5 })), cart: shared("wood", 1.1, "#a77f55", 0.4),
  }), []);
  const strings = useMemo(() => {
    const kit = new Kit(), cord = plain("#1b1712", 0.9);
    for (let row = 0; row < ROWS; row++) kit.add(cord, new TubeGeometry(new CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => new Vector3(-FRONT + i / 8 * FRONT * 2, 4.42 - Math.sin(i / 8 * Math.PI) * 0.75, rowZ(row) + 2.4))), 24, 0.012, 4));
    kit.box(small.cart, [1.1, 0.12, 2.1], [2.35, 0.86, -0.6]).box(small.cart, [0.08, 0.2, 2.1], [1.8, 0.96, -0.6]).box(small.cart, [0.08, 0.2, 2.1], [2.9, 0.96, -0.6]);
    for (const z of [-1.35, 0.15]) for (const x of [1.82, 2.88]) kit.add(small.cart, new TorusGeometry(0.33, 0.045, 6, 18).rotateY(Math.PI / 2), [x, 0.36, z]);
    return kit;
  }, [small]);
  // the director turns `power` down; rows go out from the far end toward the hero, stuttering as they die
  useStreetPower(lights, set.glow, small.bulb, set.signs);
  return <>
    <Built kit={set.kit} /><Built kit={strings} />
    <Instances geometry={small.box} material={small.paint} at={goods} castShadow={false} />
    <Instances geometry={small.ball} material={small.peel} at={fruit} castShadow={false} />
    {small.bulb.map((material, row) => <Instances key={row} geometry={small.ball} material={material} at={bulbs.slice(row * 11, row * 11 + 11)} castShadow={false} />)}
    <Rickshaw position={[2.15, 0, 9.5]} turn={0.12} />
    <Rickshaw position={[-2.3, 0, -14]} turn={Math.PI - 0.1} />
  </>;
}
function useStreetPower(lights: BazaarLights, glow: MeshStandardMaterial[], bulbs: MeshStandardMaterial[], signs: MeshStandardMaterial[]) {
  useFrame(({ clock }) => {
    for (let row = 0; row < ROWS; row++) {
      const left = Math.max(0, Math.min(1, lights.power * (ROWS + 1) - (ROWS - 1 - row)));
      // a dying lamp dips slowly (about twice a second): nothing here strobes
      const on = left > 0 && left < 1 ? left * (0.65 + 0.35 * Math.sin(clock.elapsedTime * 11 + row)) : left;
      glow[row]!.emissiveIntensity = 1.6 * on;
      bulbs[row]!.emissiveIntensity = 5 * on;
    }
    for (const sign of signs) sign.emissiveIntensity = 0.55 * Math.min(1, lights.power * 1.4);
  });
}
/** a three-wheeled auto-rickshaw, green below and yellow above */
function Rickshaw({ position, turn }: { position: V; turn: number }) {
  const kit = useMemo(() => {
    const k = new Kit(), green = plain("#1f6e3c", 0.35, 0.25), yellow = plain("#d8a21f", 0.4, 0.2), rubber = plain("#17171a", 0.9), chrome = plain("#c9ced2", 0.2, 0.95), seat = shared("canvas", 0.8, "#5a2a22", 0.5),
      lamp = plain("#fff0c0", 0.3, 0, { emissive: new Color("#ffd37a"), emissiveIntensity: 2.2 });
    k.box(green, [1.25, 0.55, 1.5], [0, 0.62, -0.35]).box(green, [0.85, 0.75, 0.5], [0, 0.72, 0.75], [-0.2, 0, 0]).box(green, [1.2, 0.1, 1.2], [0, 0.4, 0.4]);
    k.box(yellow, [1.35, 0.1, 2], [0, 1.78, -0.1]).box(yellow, [1.28, 0.95, 0.08], [0, 1.32, -1.08]).box(seat, [1.1, 0.16, 0.5], [0, 0.98, -0.6]).box(seat, [1.1, 0.5, 0.12], [0, 1.25, -0.88]);
    for (const x of [-0.6, 0.6]) k.add(chrome, new CylinderGeometry(0.025, 0.025, 0.95, 6), [x, 1.3, 0.05]).add(chrome, new CylinderGeometry(0.025, 0.025, 1.05, 6), [x * 0.75, 1.28, 0.78], [0.12, 0, 0]);
    for (const [x, z] of [[-0.62, -0.75], [0.62, -0.75], [0, 1.02]] as const) k.add(rubber, new TorusGeometry(0.21, 0.075, 8, 20).rotateY(Math.PI / 2), [x, 0.28, z]).add(chrome, new CylinderGeometry(0.12, 0.12, 0.09, 12).rotateZ(Math.PI / 2), [x, 0.28, z]);
    return k.add(lamp, new SphereGeometry(0.1, 12, 10), [0, 0.92, 1.05]);
  }, []);
  return <group position={position} rotation={[0, turn, 0]}><Built kit={kit} /></group>;
}

// ------------------------------------------------ jungle and cliff ------------------------------------------------
/** x where the land ends, and how far below the sea lies */
export const CLIFF = 42, SEA_LEVEL = -16;
/** Everything grows clear of this strip, so the chase always has ground to run on. */
const clear = (z: number) => Math.abs(z) > 2.3;
export function fernGeometry() {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (let f = 0; f < 9; f++) {
    const a = f / 9 * Math.PI * 2 + rand(f) * 0.5, length = 0.8 + rand(f + 4) * 0.45, cx = Math.cos(a), sz = Math.sin(a), first = pos.length / 3;
    for (let i = 0; i <= 7; i++) {
      const u = i / 7, r = u * length, y = Math.sin(u * 2.3) * 0.55 * length, w = 0.13 * Math.sin(Math.min(1, u * 1.3 + 0.12) * Math.PI) * (i % 2 ? 1 : 0.62);
      for (const e of [-1, 1]) { pos.push(cx * r - sz * w * e, y - w * 0.35, sz * r + cx * w * e); const shade = 0.4 + u * 0.6; col.push(shade * 0.95, shade, shade * 0.8); }
      if (i) { const k = first + i * 2; idx.push(k - 2, k - 1, k, k, k - 1, k + 1); }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
export function Jungle({ reducedMotion }: { reducedMotion: boolean }) {
  const parts = useMemo(() => {
    const bark = shared("bark", 1.7, "#7d6f60", 0.8), kit = new Kit();
    // land: a slab whose seaward side is a broken cliff
    const face = new PlaneGeometry(150, 26, 90, 18), at = face.getAttribute("position");
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), y = at.getY(i), depth = (13 - y) / 26;
      const jag = Math.sin(x * 0.55) * 1.1 + Math.sin(x * 1.7 + y * 0.6) * 0.6 + Math.sin(y * 1.3 + x * 0.3) * 0.7;
      at.setXYZ(i, x, y, jag * Math.min(1, depth * 5) + depth * 3.5);
    }
    face.computeVertexNormals();
    face.rotateY(Math.PI / 2);
    face.translate(CLIFF, -13, 0);
    const rock = shared("rock", 3.2, "#8b8780", 1.2);
    kit.add(rock, face);
    kit.add(shared("forest", 4.5, "#8f8a78", 0.8), new PlaneGeometry(CLIFF + 110, 150, 1, 1).rotateX(-Math.PI / 2), [(CLIFF - 110) / 2, 0, 0]);
    // the fallen giants: long diagonals that point the way
    kit.add(bark, new CylinderGeometry(0.5, 0.75, 17, 12), [13, 0.7, -5.4], [0, 0, Math.PI / 2 - 0.1]).add(bark, new CylinderGeometry(0.42, 0.6, 15, 12), [27, 3.1, 5.2], [0.25, 0, Math.PI / 2 - 0.42]);
    const trunks: { p: V; s: V; r: V }[] = [], crowns: { p: V; s: number; r: V; c: string }[] = [], ferns: { p: V; s: number; r: V; c: string }[] = [], stones: { p: V; s: V; r: V }[] = [], vines = new Kit(), vine = plain("#33401f", 0.9);
    for (let i = 0; i < 150; i++) {
      const x = -72 + i / 150 * (CLIFF + 62), spread = 3.2 + rand(i + 1) ** 1.6 * 34, z = (i % 2 ? 1 : -1) * spread;
      const wide = 0.7 + rand(i + 2) * 1.1, tall = 0.85 + rand(i + 6) * 0.5;
      trunks.push({ p: [x, 0, z], s: [wide, tall, wide], r: [(rand(i) - 0.5) * 0.1, rand(i + 3) * 6, (rand(i + 8) - 0.5) * 0.1] });
      crowns.push({ p: [x, 4.6 * tall, z], s: 1.35 + rand(i + 4) * 0.6, r: [0, rand(i + 5) * 6, 0], c: TREE_COLORS[i % 5]! });
      if (i % 6 === 0) vines.add(vine, new TubeGeometry(new CatmullRomCurve3([new Vector3(x, 9, z), new Vector3(x + 2.4, 4.2 + rand(i) * 1.5, z * 0.75), new Vector3(x + 5.5, 9, z * 0.5)]), 14, 0.035, 5));
    }
    for (let i = 0; i < 620; i++) {
      const x = -68 + rand(i + 11) * (CLIFF + 60), z = (rand(i + 12) - 0.5) * 34;
      if (!clear(z) || x > CLIFF - 6) continue;
      ferns.push({ p: [x, 0, z], s: 0.6 + rand(i + 13) * 1.15, r: [0, rand(i + 14) * 6, 0], c: ["#4a7a34", "#39652c", "#5e8a3a"][i % 3]! });
    }
    // rocks thicken toward the edge
    for (let i = 0; i < 46; i++) {
      const edge = i < 26, x = edge ? CLIFF - 1.4 + rand(i) * 1.6 : -60 + rand(i) * 92, z = (rand(i + 30) - 0.5) * (edge ? 62 : 26);
      if (!clear(z)) continue;
      const w = 0.7 + rand(i + 31) * 1.7;
      stones.push({ p: [x, w * 0.16, z], s: [w * 1.3, w * 0.8, w], r: [0, rand(i + 32) * 6, (rand(i + 33) - 0.5) * 0.3] });
    }
    // sea stacks out in the swell
    for (const [x, z, h] of [[62, -26, 13], [71, -31, 8], [88, 30, 17], [59, 20, 6]] as const) stones.push({ p: [CLIFF - 42 + x, SEA_LEVEL + h * 0.3, z], s: [h * 0.55, h, h * 0.6], r: [0, x, 0.08] });
    return { kit, vines, bark, rock, trunks, crowns, ferns, stones, trunk: trunkGeometry(), fern: fernGeometry(), frond: plain("#ffffff", 0.75, 0, { side: DoubleSide, vertexColors: true }), slab: slabGeometry(), stone: shared("rock", 1.6, "#8f8b84", 1), tree: getTreeGeo() };
  }, []);
  return <>
    <Built kit={parts.kit} /><Built kit={parts.vines} castShadow={false} />
    <Instances geometry={parts.trunk} material={parts.bark} at={parts.trunks} />
    <Instances geometry={parts.tree.crown} material={leafMaterial("#ffffff")} at={parts.crowns} depth={leafShadowMaterial()} />
    <Instances geometry={parts.fern} material={parts.frond} at={parts.ferns} castShadow={false} />
    <Instances geometry={parts.slab} material={parts.stone} at={parts.stones} />
    <Ocean position={[CLIFF + 196, SEA_LEVEL, 0]} size={[400, 760]} segments={[190, 240]} reducedMotion={reducedMotion} />
  </>;
}
/** a tall jungle trunk whose roots flare into buttresses */
function trunkGeometry() {
  const g = new CylinderGeometry(0.3, 0.42, 11, 18, 14, true).translate(0, 5.5, 0), at = g.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), a = Math.atan2(z, x), flare = 1 + Math.exp(-y * 1.1) * (0.9 + 0.9 * Math.max(0, Math.sin(a * 5)) ** 2) + 0.05 * Math.sin(y * 2.3 + a * 3);
    at.setXYZ(i, x * flare, y, z * flare);
  }
  g.computeVertexNormals();
  g.setAttribute("color", new Float32BufferAttribute(new Float32Array(at.count * 3).fill(1), 3));
  return g;
}

// ------------------------------------------------ the village, where the game begins ------------------------------------------------
export function Village({ quality, reducedMotion }: { quality: RenderQuality; reducedMotion: boolean }) {
  const ground = useMemo(() => groundMaterial([9, 5], quality !== "low"), [quality]);
  useEffect(() => () => ground.dispose(), [ground]);
  return <>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} material={ground} receiveShadow><planeGeometry args={[700, 700]} /></mesh>
    {BUILDINGS.filter((b) => Math.abs(b.x) < 60 && b.z > -80 && b.z < 60).map((b) => <BuildingProxy key={b.id} def={b} />)}
    <LodTicker quality={quality} stay={90} />
    <Decor castShadow={quality !== "low"} reducedMotion={reducedMotion} />
    <InstancedTrees castShadow={quality !== "low"} />
    <InstancedRocks castShadow={quality !== "low"} />
    <Grass quality={quality === "high" ? "medium" : "low"} reducedMotion={reducedMotion} />
  </>;
}

// ------------------------------------------------ the gaming window ------------------------------------------------
export const WINDOW_SIZE = [17, 9.6] as const;
export function windowParts() {
  const [w, h] = WINDOW_SIZE;
  const map = drawn(1024, 578, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 578);
    sky.addColorStop(0, "#031a26"); sky.addColorStop(0.6, "#06323d"); sky.addColorStop(1, "#021016");
    g.fillStyle = sky; g.fillRect(0, 0, 1024, 578);
    // the world waiting on the other side: hills, a castle, a road running in
    g.fillStyle = "#0a5560"; g.beginPath(); g.moveTo(0, 400); for (let x = 0; x <= 1024; x += 32) g.lineTo(x, 350 + Math.sin(x * 0.012) * 40 + Math.sin(x * 0.031) * 18); g.lineTo(1024, 578); g.lineTo(0, 578); g.fill();
    g.fillStyle = "#04222b"; for (const [x, t, tall] of [[430, 60, 150], [512, 74, 200], [594, 60, 150]] as const) { g.fillRect(x - t / 2, 400 - tall, t, tall); for (let i = 0; i < 3; i++) g.fillRect(x - t / 2 + i * t / 2.6, 388 - tall, t / 5, 14); }
    g.fillRect(400, 340, 224, 70);
    g.strokeStyle = "#5ff2ff"; g.lineWidth = 5; g.strokeRect(14, 14, 996, 550);
    g.lineWidth = 2; g.strokeRect(26, 26, 972, 526);
    g.textAlign = "center"; g.fillStyle = "#eafdff"; g.shadowColor = "#39e6ff"; g.shadowBlur = 22;
    g.font = "700 82px Georgia, serif"; g.fillText("CLASH & CONQUER", 512, 122);
    g.font = "600 32px Consolas, monospace"; g.fillStyle = "#8ff6ff"; g.fillText("SEARCHING FOR PLAYER ONE", 512, 176);
    g.font = "600 25px Consolas, monospace"; g.fillText("ENTERING WORLD", 512, 470);
    g.shadowBlur = 0; g.strokeStyle = "#8ff6ff"; g.lineWidth = 3; g.strokeRect(262, 492, 500, 26);
  });
  const screen = new MeshStandardMaterial({ color: "#000000", emissive: new Color("#ffffff"), emissiveMap: map, emissiveIntensity: 1.9, roughness: 0.3, side: DoubleSide }),
    edge = plain("#0b3038", 0.3, 0.4, { emissive: new Color("#34e3ff"), emissiveIntensity: 5 });
  const frame = mergeGeometries([[w + 0.5, 0.16, 0, h / 2 + 0.17], [w + 0.5, 0.16, 0, -h / 2 - 0.17], [0.16, h + 0.5, w / 2 + 0.17, 0], [0.16, h + 0.5, -w / 2 - 0.17, 0]].map(([a, b, x, y]) => new BoxGeometry(a, b, 0.16).applyMatrix4(new Matrix4().makeTranslation(x!, y!, 0))))!;
  return { screen, edge, frame, face: new PlaneGeometry(w, h), bar: new PlaneGeometry(500 / 1024 * w, 18 / 578 * h).translate(250 / 1024 * w, 0, 0), barAt: [(262 - 512) / 1024 * w, (289 - 505) / 578 * h, 0.03] as V };
}
