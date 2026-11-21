import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Group, IcosahedronGeometry,
  DoubleSide, InstancedMesh, type Material, MeshStandardMaterial, Object3D, SphereGeometry,
} from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BIOME_PROPS, WORLD_HALF, type BiomeProp, type BiomePropKind } from "@clash/shared";
import { leafMaterial, shared } from "./materials";
import { getTreeGeo, TREE_COLORS, treeProxyGeometry } from "./World";
import { WORLD_FOG, type RenderQuality } from "./lod-policy";

const rnd = (n: number) => { const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); };
const paint = (g: BufferGeometry, color: (y: number, ny: number, i: number) => [number, number, number]) => {
  const p = g.getAttribute("position"), n = g.getAttribute("normal"), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.set(color(p.getY(i), n.getY(i), i), i * 3);
  g.setAttribute("color", new Float32BufferAttribute(c, 3));
  return g;
};
const merge = (parts: BufferGeometry[]) => {
  const merged = mergeGeometries(parts.map((g) => { g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g; }))!;
  merged.computeBoundingSphere();
  return merged;
};
/** layered pine: jagged cone skirts, optional snow caps on the upward faces */
function pineFoliage(snow: boolean) {
  const tiers = [0, 1, 2, 3, 4].map((i) => {
    const r = 2.1 - i * 0.38, h = 2.3 - i * 0.18, cone = new ConeGeometry(r, h, 8, 1, true);
    const p = cone.getAttribute("position");
    for (let k = 0; k < p.count; k++) if (p.getY(k) < -h / 2 + 0.01) { // ragged bottom rim
      const j = 0.75 + rnd(i * 50 + k) * 0.45;
      p.setXYZ(k, p.getX(k) * j, p.getY(k) - rnd(i * 70 + k) * 0.35, p.getZ(k) * j);
    }
    cone.computeVertexNormals();
    cone.translate(0, 2.4 + i * 1.15 + h / 2, 0);
    return cone;
  });
  const g = merge(tiers);
  const deep = new Color("#2c4a2a"), light = new Color("#4d6d3a"), white = new Color("#edf2f6"), c = new Color();
  return paint(g, (_y, ny, i) => {
    c.copy(deep).lerp(light, Math.min(1, Math.max(0, ny)) * 0.7 + rnd(i) * 0.2);
    if (snow && ny > 0.35) c.lerp(white, Math.min(1, (ny - 0.35) * 3 + 0.25));
    return [c.r, c.g, c.b];
  });
}
function trunk(height: number, radius: number) {
  const g = new CylinderGeometry(radius * 0.55, radius, height, 9);
  g.translate(0, height / 2, 0);
  return paint(g, () => [1, 1, 1]);
}
/** saguaro: ribbed column with two arms */
function cactus() {
  const rib = (g: BufferGeometry) => {
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.13 * Math.cos(a * 12);
      p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return g;
  };
  const column = (r: number, h: number, x: number, y: number) => {
    const body = rib(new CylinderGeometry(r, r * 1.05, h, 12, 2));
    body.translate(x, y + h / 2, 0);
    const top = rib(new SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2));
    top.translate(x, y + h, 0);
    return [body, top];
  };
  const elbow = (side: number, y: number) => {
    const arm = new CylinderGeometry(0.22, 0.22, 0.7, 8);
    arm.rotateZ(Math.PI / 2);
    arm.translate(side * 0.55, y, 0);
    return arm;
  };
  const g = merge([...column(0.36, 3.4, 0, 0), elbow(-1, 1.5), ...column(0.24, 1.1, -0.85, 1.4), elbow(1, 2.1), ...column(0.24, 0.9, 0.85, 2.0)]);
  const base = new Color("#4f7038"), tip = new Color("#7c9a52"), c = new Color();
  return paint(g, (_y, ny, i) => { c.copy(base).lerp(tip, Math.max(0, ny) * 0.6 + rnd(i) * 0.12); return [c.r, c.g, c.b]; });
}
function boulder() {
  const ico = new IcosahedronGeometry(1.35, 2);
  ico.deleteAttribute("normal"); ico.deleteAttribute("uv");
  const g = mergeVertices(ico), p = g.getAttribute("position"); // welded, so the normals come out smooth
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.18 * Math.sin(x * 2.1 + z * 1.3) + 0.09 * Math.sin(y * 4.7 - x * 3.1) + 0.05 * Math.sin(z * 7.3 + y * 5.1);
    p.setXYZ(i, x * k * 1.1, Math.max(-0.35, y * k * 0.72), z * k);
  }
  g.computeVertexNormals();
  g.translate(0, 0.3, 0);
  g.computeBoundingSphere();
  return g;
}
function deadBush() {
  const parts = Array.from({ length: 7 }, (_, i) => {
    const b = new CylinderGeometry(0.015, 0.05, 0.9 + rnd(i) * 0.7, 5);
    b.translate(0, 0.45, 0);
    b.rotateZ(0.35 + rnd(i + 9) * 0.5);
    b.rotateY((i / 7) * Math.PI * 2);
    return b;
  });
  return paint(merge(parts), () => [0.48, 0.38, 0.28]);
}

type Part = { geometry: BufferGeometry; far?: BufferGeometry; material: Material; tint?: (p: BiomeProp, i: number) => Color };
const BOULDER_TINT: Record<string, string> = { snow: "#dfe4ea", desert: "#d9b98f", forest: "#a7ad9c", highlands: "#b1b0a6" };
function useParts(): Record<BiomePropKind, Part[]> {
  return useMemo(() => {
    const foliage = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: DoubleSide });
    const bark = shared("bark", 1.4, "#a08a74"), trunkMaterial = shared("bark", 1.2, "#8f7a66");
    const tree = getTreeGeo(), pineTrunk = trunk(3.2, 0.26);
    const color = new Color();
    return {
      pine: [{ geometry: pineTrunk, material: trunkMaterial }, { geometry: pineFoliage(false), material: foliage }],
      snowpine: [{ geometry: pineTrunk, material: trunkMaterial }, { geometry: pineFoliage(true), material: foliage }],
      oak: [
        { geometry: tree.trunk, material: bark },
        { geometry: tree.crown, far: treeProxyGeometry(), material: leafMaterial("#ffffff"), tint: (_, i) => color.set(TREE_COLORS[i % TREE_COLORS.length]) },
      ],
      cactus: [{ geometry: cactus(), material: new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }) }],
      boulder: [{ geometry: boulder(), material: shared("rock", 2.4, "#ffffff", 0.55), tint: (p) => color.set(BOULDER_TINT[p.biome] ?? "#b1b0a6") }],
      deadbush: [{ geometry: deadBush(), material: new MeshStandardMaterial({ vertexColors: true, roughness: 1 }) }],
    };
  }, []);
}

const CHUNK = 96;
type Chunk = { x: number; z: number; group: Group; meshes: InstancedMesh[]; swaps: { mesh: InstancedMesh; near: BufferGeometry; far: BufferGeometry }[] };
type PendingChunk = { cx: number; cz: number; x: number; z: number; props: BiomeProp[] };
/** Wilderness scatter: incrementally streams 96m instanced chunks across frames so startup never blocks! */
export function Biomes({ quality }: { quality: RenderQuality }) {
  const parts = useParts(), root = useRef<Group>(null), chunks = useRef<Chunk[]>([]), pending = useRef<PendingChunk[]>([]), tick = useRef(1);
  const scratchDummy = useMemo(() => new Object3D(), []);
  useEffect(() => {
    const parent = root.current!, byChunk = new Map<string, BiomeProp[]>();
    BIOME_PROPS.forEach((p) => {
      const key = `${Math.floor((p.x + WORLD_HALF) / CHUNK)},${Math.floor((p.z + WORLD_HALF) / CHUNK)}`;
      const list = byChunk.get(key);
      if (list) list.push(p); else byChunk.set(key, [p]);
    });
    const queue: PendingChunk[] = [];
    for (const [key, props] of byChunk) {
      const [cx, cz] = key.split(",").map(Number);
      queue.push({ cx: cx!, cz: cz!, x: (cx! + 0.5) * CHUNK - WORLD_HALF, z: (cz! + 0.5) * CHUNK - WORLD_HALF, props });
    }
    // Sort closest to village center first so nearby wilderness appears immediately on frame 1
    queue.sort((a, b) => (a.x * a.x + a.z * a.z) - (b.x * b.x + b.z * b.z));
    chunks.current = [];
    pending.current = queue;
    return () => {
      pending.current = [];
      for (const c of chunks.current) {
        parent.remove(c.group);
        c.group.children.forEach((m) => (m as InstancedMesh).dispose());
      }
      chunks.current = [];
    };
  }, [parts]);
  useFrame(({ camera }, delta) => {
    // Stream up to 6 wilderness chunks per frame until all chunks are ready (zero mount stall!)
    if (pending.current.length > 0 && root.current) {
      const parent = root.current;
      const batch = Math.min(6, pending.current.length);
      for (let b = 0; b < batch; b++) {
        const next = pending.current.shift()!;
        const group = new Group(), meshes: InstancedMesh[] = [], swaps: Chunk["swaps"] = [];
        for (const kind of Object.keys(parts) as BiomePropKind[]) {
          const list = next.props.filter((p) => p.kind === kind);
          if (!list.length) continue;
          for (const part of parts[kind]) {
            const mesh = new InstancedMesh(part.geometry, part.material, list.length);
            list.forEach((p, i) => {
              scratchDummy.position.set(p.x, 0, p.z);
              scratchDummy.rotation.set(0, p.yaw, 0);
              scratchDummy.scale.setScalar(p.scale);
              scratchDummy.updateMatrix();
              mesh.setMatrixAt(i, scratchDummy.matrix);
              if (part.tint) mesh.setColorAt(i, part.tint(p, i));
            });
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            mesh.computeBoundingSphere();
            group.add(mesh);
            meshes.push(mesh);
            if (part.far) swaps.push({ mesh, near: part.geometry, far: part.far });
          }
        }
        parent.add(group);
        chunks.current.push({ x: next.x, z: next.z, group, meshes, swaps });
      }
      tick.current = 1;
    }
    if ((tick.current += delta) < 0.25) return;
    tick.current = 0;
    const view = WORLD_FOG[quality][1] + CHUNK * 0.55, detail = 48 + CHUNK * 0.55;
    const shadowRange = quality === "low" ? -1 : 32 + CHUNK * 0.55;
    for (const c of chunks.current) {
      const d = Math.hypot(c.x - camera.position.x, c.z - camera.position.z);
      c.group.visible = d < view;
      if (!c.group.visible) continue;
      const cast = d < shadowRange;
      for (let i = 0; i < c.meshes.length; i++) {
        c.meshes[i]!.castShadow = cast;
        c.meshes[i]!.receiveShadow = cast;
      }
      for (const s of c.swaps) s.mesh.geometry = d < detail ? s.near : s.far;
    }
  });
  return <group ref={root} />;
}
