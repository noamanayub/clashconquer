import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Group, IcosahedronGeometry,
  DoubleSide, InstancedMesh, type Material, MeshStandardMaterial, Object3D, RepeatWrapping, SRGBColorSpace, SphereGeometry, TubeGeometry, Vector2, Vector3,
} from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BIOME_PROPS, WORLD_HALF, type BiomeProp, type BiomePropKind } from "@clash/shared";
import { leafMaterial, leafShadowMaterial, shared } from "./materials";
import { applyFoliageWind } from "./wind";
import { getTreeGeo, TREE_COLORS, treeProxyGeometry } from "./World";
import { WORLD_FOG, type RenderQuality } from "./lod-policy";

const rnd = (n: number) => { const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); };
const paint = (g: BufferGeometry, color: (y: number, ny: number, i: number) => [number, number, number]) => {
  const p = g.getAttribute("position"), n = g.getAttribute("normal"), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.set(color(p.getY(i), n.getY(i), i), i * 3);
  g.setAttribute("color", new Float32BufferAttribute(c, 3));
  return g;
};
const merge = (parts: BufferGeometry[], keepUv = false) => {
  const merged = mergeGeometries(parts.map((g) => {
    if (!keepUv && g.getAttribute("uv")) g.deleteAttribute("uv");
    return g.index ? g.toNonIndexed() : g;
  }))!;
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
/** Procedural tileable PBR texture set (albedo, normal, roughness) for waxy ribbed cactus skin. */
function cactusPbrMaterial() {
  const size = 256;
  const height = new Float32Array(size * size);
  const colorCanvas = document.createElement("canvas");
  const normalCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = colorCanvas.height = size;
  normalCanvas.width = normalCanvas.height = size;
  roughCanvas.width = roughCanvas.height = size;
  const cg = colorCanvas.getContext("2d")!;
  const ng = normalCanvas.getContext("2d")!;
  const rg = roughCanvas.getContext("2d")!;
  const cImg = cg.createImageData(size, size);
  const nImg = ng.createImageData(size, size);
  const rImg = rg.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const growthRing = Math.sin(v * Math.PI * 16) * 0.14 + Math.sin(v * Math.PI * 34 + 1.1) * 0.06;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const fine = rnd(x * 1.37 + y * 7.91) * 0.12 + rnd(Math.floor(x / 2) * 3.1 + Math.floor(y / 2) * 5.7) * 0.14;
      const striation = Math.sin(u * Math.PI * 24 + Math.sin(v * Math.PI * 6) * 0.6) * 0.22;
      const cell = Math.sin(u * Math.PI * 48) * Math.sin(v * Math.PI * 28) * 0.07;
      const h = 0.5 + striation + growthRing + cell + (fine - 0.13);
      height[idx] = h;

      // Waxy sage-olive albedo (multiplied by vertexColors + instance tint)
      const sunBleach = Math.max(0, striation) * 28 + fine * 22;
      const crevice = Math.max(0, -striation) * 42;
      const p = idx * 4;
      cImg.data[p] = Math.min(255, Math.max(0, Math.round(196 + sunBleach - crevice)));
      cImg.data[p + 1] = Math.min(255, Math.max(0, Math.round(218 + sunBleach * 0.85 - crevice * 0.75)));
      cImg.data[p + 2] = Math.min(255, Math.max(0, Math.round(168 + sunBleach * 0.6 - crevice * 0.9)));
      cImg.data[p + 3] = 255;

      // Waxy cuticle on ridges (lower roughness), dustier/matte in valleys
      const rough = Math.min(245, Math.max(110, Math.round((0.54 - striation * 0.22 + fine * 0.25) * 255)));
      rImg.data[p] = rough;
      rImg.data[p + 1] = rough;
      rImg.data[p + 2] = rough;
      rImg.data[p + 3] = 255;
    }
  }

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size, yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size;
      const dx = (height[y * size + xp]! - height[y * size + xm]!) * 2.2;
      const dy = (height[yp * size + x]! - height[ym * size + x]!) * 2.2;
      const len = Math.hypot(dx, dy, 1);
      const p = (y * size + x) * 4;
      nImg.data[p] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      nImg.data[p + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      nImg.data[p + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      nImg.data[p + 3] = 255;
    }
  }
  cg.putImageData(cImg, 0, 0);
  ng.putImageData(nImg, 0, 0);
  rg.putImageData(rImg, 0, 0);

  const map = new CanvasTexture(colorCanvas);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(2, 3);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;

  const normalMap = new CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = RepeatWrapping;
  normalMap.repeat.set(2, 3);

  const roughnessMap = new CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = RepeatWrapping;
  roughnessMap.repeat.set(2, 3);

  return new MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new Vector2(0.85, 0.85),
    roughnessMap,
    roughness: 0.78,
    metalness: 0,
    vertexColors: true,
  });
}

/** 3D saguaro cactus: 12 deep fluted ribs, organic curved arms, spine clusters, and crown buds */
function cactus(detailed = true) {
  const radSeg = detailed ? 36 : 16;
  const parts: BufferGeometry[] = [];
  const spineParts: BufferGeometry[] = [];
  const budParts: BufferGeometry[] = [];

  const flute = (a: number, ribs = 12, depth = 0.14) => 1 + depth * Math.cos(a * ribs);

  // Main trunk with organic swell, growth rings, and 12 fluted ribs
  const trunkH = 3.45, trunkR = 0.37;
  const trunkGeo = new CylinderGeometry(trunkR * 0.9, trunkR * 0.96, trunkH, radSeg, detailed ? 14 : 4);
  trunkGeo.translate(0, trunkH / 2, 0);
  const tp = trunkGeo.getAttribute("position");
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getY(i), z = tp.getZ(i);
    const a = Math.atan2(z, x);
    const swell = 1 + 0.08 * Math.sin((y / trunkH) * Math.PI) - 0.022 * Math.sin(y * 7.5);
    const k = flute(a) * swell;
    tp.setXYZ(i, x * k, y, z * k);
  }
  trunkGeo.computeVertexNormals();
  parts.push(trunkGeo);

  // Ribbed crown dome
  const crownGeo = new SphereGeometry(trunkR * 0.9, radSeg, detailed ? 8 : 4, 0, Math.PI * 2, 0, Math.PI / 2);
  const cp = crownGeo.getAttribute("position");
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i);
    const k = flute(Math.atan2(z, x), 12, 0.12);
    cp.setXYZ(i, x * k, y, z * k);
  }
  crownGeo.translate(0, trunkH, 0);
  crownGeo.computeVertexNormals();
  parts.push(crownGeo);

  // Curved organic saguaro arms
  const addArm = (pts: Vector3[], armR: number) => {
    const curve = new CatmullRomCurve3(pts);
    const tubSeg = detailed ? 16 : 7;
    const armGeo = new TubeGeometry(curve, tubSeg, armR, radSeg, false);
    const ap = armGeo.getAttribute("position");
    const ringStride = radSeg + 1;
    for (let s = 0; s <= tubSeg; s++) {
      const t = s / tubSeg;
      const center = curve.getPointAt(t);
      const taper = (t < 0.18 ? 0.82 + t : 1 - t * 0.1) * (1 - 0.02 * Math.sin(t * Math.PI * 5));
      for (let j = 0; j < ringStride; j++) {
        const idx = s * ringStride + j;
        if (idx >= ap.count) continue;
        const dx = ap.getX(idx) - center.x, dy = ap.getY(idx) - center.y, dz = ap.getZ(idx) - center.z;
        const theta = (j / radSeg) * Math.PI * 2;
        const k = flute(theta, 10, 0.12) * taper;
        ap.setXYZ(idx, center.x + dx * k, center.y + dy * k, center.z + dz * k);
      }
    }
    armGeo.computeVertexNormals();
    parts.push(armGeo);

    const tip = curve.getPointAt(1);
    const cap = new SphereGeometry(armR * 0.9, radSeg, detailed ? 6 : 3, 0, Math.PI * 2, 0, Math.PI / 2);
    const capP = cap.getAttribute("position");
    for (let i = 0; i < capP.count; i++) {
      const x = capP.getX(i), y = capP.getY(i), z = capP.getZ(i);
      const k = flute(Math.atan2(z, x), 10, 0.11);
      capP.setXYZ(i, x * k, y, z * k);
    }
    cap.translate(tip.x, tip.y, tip.z);
    cap.computeVertexNormals();
    parts.push(cap);
  };

  addArm([
    new Vector3(-0.18, 1.32, 0),
    new Vector3(-0.56, 1.36, 0.04),
    new Vector3(-0.82, 1.66, 0.06),
    new Vector3(-0.85, 2.52, 0.04),
  ], 0.24);
  addArm([
    new Vector3(0.18, 1.92, 0),
    new Vector3(0.54, 1.96, -0.05),
    new Vector3(0.78, 2.26, -0.06),
    new Vector3(0.80, 2.96, -0.03),
  ], 0.23);

  // 3D spine tufts (areoles) & desert blossom buds on near LOD
  if (detailed) {
    for (let ring = 0; ring < 6; ring++) {
      const y = 0.52 + ring * 0.5;
      for (let rib = 0; rib < 6; rib++) {
        const a = ((rib * 2 + (ring % 2)) / 12) * Math.PI * 2;
        const r = trunkR * 1.11;
        for (const tilt of [-0.35, 0.35]) {
          const sp = new ConeGeometry(0.011, 0.085, 4);
          sp.translate(0, 0.042, 0);
          sp.rotateZ(Math.PI / 2 + tilt);
          sp.rotateY(-a);
          sp.translate(Math.cos(a) * r, y, Math.sin(a) * r);
          spineParts.push(sp);
        }
      }
    }
    for (let b = 0; b < 3; b++) {
      const a = b * 2.1 + 0.4;
      const bud = new SphereGeometry(0.055, 7, 5);
      bud.scale(0.85, 1.35, 0.85);
      bud.translate(Math.cos(a) * 0.16, trunkH + trunkR * 0.82, Math.sin(a) * 0.16);
      budParts.push(bud);
    }
  }

  // Paint rich desert saguaro vertex colors: deep valleys, waxy crests, dusty base, sunlit tips
  const base = new Color("#3e5d2c"), mid = new Color("#5c843e"), tip = new Color("#84a858"), woody = new Color("#6c6742"), c = new Color();
  const bodyMesh = paint(merge(parts, true), (y, ny, i) => {
    const hT = Math.max(0, Math.min(1, y / 3.7));
    c.copy(base).lerp(mid, Math.max(0, ny) * 0.55 + hT * 0.35);
    c.lerp(tip, Math.max(0, ny - 0.2) * 0.65 + rnd(i) * 0.08);
    if (y < 0.45) c.lerp(woody, (0.45 - y) / 0.45 * 0.55);
    return [c.r, c.g, c.b];
  });

  if (!detailed) return bodyMesh;
  const spines = paint(merge(spineParts, true), () => [0.91, 0.85, 0.68]);
  const buds = paint(merge(budParts, true), () => [0.95, 0.78, 0.32]);
  return merge([bodyMesh, spines, buds], true);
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

type Part = { geometry: BufferGeometry; far?: BufferGeometry; material: Material; depth?: Material; tint?: (p: BiomeProp, i: number) => Color };
const BOULDER_TINT: Record<string, string> = { snow: "#dfe4ea", desert: "#d9b98f", forest: "#a7ad9c", highlands: "#b1b0a6" };
const CACTUS_TINTS = ["#ffffff", "#edf5e1", "#f4eed8", "#e2ecd4"];
function useParts(): Record<BiomePropKind, Part[]> {
  return useMemo(() => {
    const foliage = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: DoubleSide });
    applyFoliageWind(foliage);
    const bark = shared("bark", 1.4, "#a08a74"), trunkMaterial = shared("bark", 1.2, "#8f7a66");
    const tree = getTreeGeo(), pineTrunk = trunk(3.2, 0.26);
    const cactusMat = cactusPbrMaterial();
    const color = new Color();
    return {
      pine: [{ geometry: pineTrunk, material: trunkMaterial }, { geometry: pineFoliage(false), material: foliage }],
      snowpine: [{ geometry: pineTrunk, material: trunkMaterial }, { geometry: pineFoliage(true), material: foliage }],
      oak: [
        { geometry: tree.trunk, material: bark },
        { geometry: tree.crown, far: treeProxyGeometry(), material: leafMaterial("#ffffff"), depth: leafShadowMaterial(), tint: (_, i) => color.set(TREE_COLORS[i % TREE_COLORS.length]) },
      ],
      cactus: [{
        geometry: cactus(true),
        far: cactus(false),
        material: cactusMat,
        tint: (_, i) => color.set(CACTUS_TINTS[i % CACTUS_TINTS.length]),
      }],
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
            if (part.depth) mesh.customDepthMaterial = part.depth;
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
