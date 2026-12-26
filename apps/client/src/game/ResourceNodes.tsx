// Resource nodes batched onto a single 512x512 trim sheet with quantized geometries and centralized frustum culling.
import { memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Euler,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  RingGeometry,
  Vector3,
  type BufferGeometry,
  type Group,
  type Mesh,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RESOURCE_NODES, type WorldNodeState } from "@clash/shared";
import { isSphereVisible, quantizeGeometry, syncFrustum } from "./perf-utils";
import { mapTrimUv, trimSheetMaterial, type TrimCell } from "./trim-sheet";

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();

function part(
  geo: BufferGeometry,
  cell: TrimCell,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  mapTrimUv(g, cell);
  _m.compose(_p.set(...pos), _q.setFromEuler(_e.set(...rot)), _s.set(1, 1, 1));
  g.applyMatrix4(_m);
  return g;
}

function mergeTrim(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return quantizeGeometry(merged);
}

interface NodeAtlas {
  trimMat: MeshStandardMaterial;
  woodAvail: BufferGeometry;
  woodEmpty: BufferGeometry;
  stoneAvail: BufferGeometry;
  stoneEmpty: BufferGeometry;
  ironAvail: BufferGeometry;
  ironEmpty: BufferGeometry;
  gemBase: BufferGeometry;
  gemCrystals: BufferGeometry;
  gemMatAvail: MeshStandardMaterial;
  gemMatEmpty: MeshStandardMaterial;
  chestClosed: BufferGeometry;
  chestOpen: BufferGeometry;
  chestLockClosed: BufferGeometry;
  chestLockOpen: BufferGeometry;
  lockMatClosed: MeshStandardMaterial;
  lockMatOpen: MeshStandardMaterial;
  beaconRing: BufferGeometry;
  beaconRingHi: BufferGeometry;
  beaconMat: MeshBasicMaterial;
  beaconMatHi: MeshBasicMaterial;
}

let cachedAtlas: NodeAtlas | null = null;
function getNodeAtlas(): NodeAtlas {
  if (cachedAtlas) return cachedAtlas;

  const woodLogs: BufferGeometry[] = [
    part(new CylinderGeometry(0.72, 0.82, 0.12, 10), "moss", [0, 0.06, 0]),
  ];
  for (const [x, y, z, rot] of [
    [-0.22, 0.2, 0, 0.08],
    [0.22, 0.2, 0.04, -0.06],
    [0, 0.42, -0.02, 0.12],
  ] as const) {
    woodLogs.push(part(new CylinderGeometry(0.14, 0.15, 0.95, 10), "bark", [x, y, z], [0, rot, Math.PI / 2]));
    woodLogs.push(part(new CylinderGeometry(0.12, 0.12, 0.02, 10), "woodCut", [x - 0.48 * Math.cos(rot), y, z + 0.48 * Math.sin(rot)], [0, rot, Math.PI / 2]));
    woodLogs.push(part(new CylinderGeometry(0.12, 0.12, 0.02, 10), "woodCut", [x + 0.48 * Math.cos(rot), y, z - 0.48 * Math.sin(rot)], [0, rot, Math.PI / 2]));
  }

  const woodEmpty = mergeTrim([
    part(new CylinderGeometry(0.72, 0.82, 0.12, 10), "moss", [0, 0.06, 0]),
    part(new CylinderGeometry(0.25, 0.32, 0.22, 8), "bark", [0, 0.16, 0]),
  ]);

  const stoneAvail = mergeTrim([
    part(new CylinderGeometry(0.75, 0.85, 0.12, 10), "stone", [0, 0.06, 0]),
    part(new DodecahedronGeometry(0.38, 0), "stone", [-0.12, 0.35, 0.06], [0.2, 0.5, -0.1]),
    part(new DodecahedronGeometry(0.27, 0), "stone", [0.26, 0.25, -0.12], [-0.15, 1.1, 0.2]),
    part(new DodecahedronGeometry(0.2, 0), "stone", [0.05, 0.2, 0.28], [0.4, 0.2, 0.1]),
  ]);

  const stoneEmpty = mergeTrim([
    part(new CylinderGeometry(0.75, 0.85, 0.12, 10), "stone", [0, 0.06, 0]),
    part(new DodecahedronGeometry(0.22, 0), "stone", [0, 0.12, 0]),
  ]);

  const ironAvail = mergeTrim([
    part(new CylinderGeometry(0.76, 0.86, 0.12, 10), "stone", [0, 0.06, 0]),
    part(new DodecahedronGeometry(0.4, 0), "iron", [0, 0.34, 0], [0.1, 0.4, 0.15]),
    part(new DodecahedronGeometry(0.24, 0), "iron", [0.32, 0.22, 0.18], [0.5, 0.2, -0.2]),
    part(new DodecahedronGeometry(0.18, 0), "iron", [-0.26, 0.24, -0.18], [-0.3, 0.8, 0.3]),
  ]);

  const ironEmpty = mergeTrim([
    part(new CylinderGeometry(0.76, 0.86, 0.12, 10), "stone", [0, 0.06, 0]),
    part(new DodecahedronGeometry(0.2, 0), "iron", [0, 0.12, 0]),
  ]);

  const gemBase = mergeTrim([
    part(new DodecahedronGeometry(0.48, 0), "stone", [0, 0.14, 0]),
  ]);
  const gemCrystals = mergeTrim([
    part(new ConeGeometry(0.15, 0.62, 6), "gem", [0, 0.52, 0], [0.08, 0.2, 0.12]),
    part(new ConeGeometry(0.11, 0.45, 6), "gem", [-0.22, 0.42, 0.14], [0.25, 0, -0.35]),
    part(new ConeGeometry(0.1, 0.42, 6), "gem", [0.24, 0.4, -0.12], [-0.2, 0.4, 0.38]),
  ]);

  const makeChest = (isOpen: boolean) =>
    mergeTrim([
      part(new BoxGeometry(0.82, 0.42, 0.54), "chestWood", [0, 0.22, 0]),
      part(new BoxGeometry(0.07, 0.44, 0.57), "brass", [-0.34, 0.23, 0]),
      part(new BoxGeometry(0.07, 0.44, 0.57), "brass", [0.34, 0.23, 0]),
      part(
        new BoxGeometry(0.84, 0.14, 0.56),
        "chestWood",
        [0, isOpen ? 0.58 : 0.46, isOpen ? -0.22 : 0],
        [isOpen ? -1.15 : 0, 0, 0],
      ),
    ]);

  const chestLockClosed = quantizeGeometry(new BoxGeometry(0.12, 0.14, 0.04).translate(0, 0.3, 0.28));
  const chestLockOpen = quantizeGeometry(new BoxGeometry(0.12, 0.14, 0.04).translate(0, 0.3, 0.28));

  cachedAtlas = {
    trimMat: trimSheetMaterial(),
    woodAvail: mergeTrim(woodLogs),
    woodEmpty,
    stoneAvail,
    stoneEmpty,
    ironAvail,
    ironEmpty,
    gemBase,
    gemCrystals,
    gemMatAvail: new MeshStandardMaterial({
      color: "#3be8b0",
      emissive: "#00d4aa",
      emissiveIntensity: 0.95,
      roughness: 0.18,
      metalness: 0.35,
    }),
    gemMatEmpty: new MeshStandardMaterial({
      color: "#3a5a52",
      emissive: "#0a2a24",
      emissiveIntensity: 0.15,
      roughness: 0.28,
      metalness: 0.35,
    }),
    chestClosed: makeChest(false),
    chestOpen: makeChest(true),
    chestLockClosed,
    chestLockOpen,
    lockMatClosed: new MeshStandardMaterial({
      color: "#f0c36a",
      emissive: "#ff7a1c",
      emissiveIntensity: 0.65,
      metalness: 0.8,
      roughness: 0.3,
    }),
    lockMatOpen: new MeshStandardMaterial({
      color: "#6c6a61",
      metalness: 0.8,
      roughness: 0.4,
    }),
    beaconRing: new RingGeometry(0.72, 0.82, 20),
    beaconRingHi: new RingGeometry(0.72, 0.95, 24),
    beaconMat: new MeshBasicMaterial({ color: "#d7b778", transparent: true, opacity: 0.35 }),
    beaconMatHi: new MeshBasicMaterial({ color: "#ff6a00", transparent: true, opacity: 0.85 }),
  };
  return cachedAtlas;
}

const ResourceNodeItem = memo(function ResourceNodeItem({
  node,
  highlighted,
  atlas,
  register,
}: {
  node: WorldNodeState;
  highlighted: boolean;
  atlas: NodeAtlas;
  register: (id: string, root: Group | null, floatGroup: Group | null, beacon: Mesh | null, node: WorldNodeState) => void;
}) {
  const rootRef = useRef<Group | null>(null);
  const floatRef = useRef<Group | null>(null);
  const beaconRef = useRef<Mesh | null>(null);
  const isOpen = Boolean(node.opened || !node.available);

  return (
    <group
      ref={(g) => {
        rootRef.current = g;
        register(node.id, g, floatRef.current, beaconRef.current, node);
      }}
      position={[node.x, 0, node.z]}
    >
      <group
        ref={(g) => {
          floatRef.current = g;
          register(node.id, rootRef.current, g, beaconRef.current, node);
        }}
        scale={node.legendary ? 1.8 : 1}
      >
        {node.kind === "wood" ? (
          <mesh geometry={node.available ? atlas.woodAvail : atlas.woodEmpty} material={atlas.trimMat} castShadow receiveShadow />
        ) : node.kind === "stone" ? (
          <mesh geometry={node.available ? atlas.stoneAvail : atlas.stoneEmpty} material={atlas.trimMat} castShadow receiveShadow />
        ) : node.kind === "iron" ? (
          <mesh geometry={node.available ? atlas.ironAvail : atlas.ironEmpty} material={atlas.trimMat} castShadow receiveShadow />
        ) : node.kind === "rare_gem" ? (
          <>
            <mesh geometry={atlas.gemBase} material={atlas.trimMat} castShadow receiveShadow />
            <mesh
              geometry={atlas.gemCrystals}
              material={node.available ? atlas.gemMatAvail : atlas.gemMatEmpty}
              castShadow
            />
          </>
        ) : (
          <>
            <mesh
              geometry={isOpen ? atlas.chestOpen : atlas.chestClosed}
              material={atlas.trimMat}
              castShadow
              receiveShadow
            />
            <mesh
              geometry={isOpen ? atlas.chestLockOpen : atlas.chestLockClosed}
              material={isOpen ? atlas.lockMatOpen : atlas.lockMatClosed}
            />
          </>
        )}
      </group>
      {node.available && (!node.legendary || highlighted) && (
        <mesh
          ref={(m) => {
            beaconRef.current = m;
            register(node.id, rootRef.current, floatRef.current, m, node);
          }}
          geometry={highlighted ? atlas.beaconRingHi : atlas.beaconRing}
          material={highlighted ? atlas.beaconMatHi : atlas.beaconMat}
          position={[0, 0.03, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        />
      )}
    </group>
  );
});

const CULL_DIST_SQ = 64 * 64;

function ResourceNodes({
  nodes,
  activeNodeId,
  reducedMotion = false,
}: {
  nodes: readonly WorldNodeState[];
  activeNodeId: string | null;
  reducedMotion?: boolean;
}) {
  const atlas = useMemo(() => getNodeAtlas(), []);
  const registry = useRef(
    new Map<string, { root: Group | null; floatGroup: Group | null; beacon: Mesh | null; node: WorldNodeState }>(),
  );
  const cullTick = useRef(0.25);

  const register = useMemo(
    () =>
      (id: string, root: Group | null, floatGroup: Group | null, beacon: Mesh | null, node: WorldNodeState) => {
        if (!root) {
          registry.current.delete(id);
          return;
        }
        registry.current.set(id, { root, floatGroup, beacon, node });
      },
    [],
  );

  // Single centralized useFrame replaces dozens of per-node hooks: frustum + distance cull all nodes and animate active node.
  useFrame(({ camera, clock }, delta) => {
    cullTick.current += delta;
    const doCull = cullTick.current >= 0.2;
    if (doCull) {
      cullTick.current = 0;
      syncFrustum(camera);
      for (const entry of registry.current.values()) {
        if (!entry.root) continue;
        const dx = entry.node.x - camera.position.x;
        const dz = entry.node.z - camera.position.z;
        const d2 = dx * dx + dz * dz;
        entry.root.visible = d2 < CULL_DIST_SQ && (d2 < 36 || isSphereVisible(entry.node.x, 0.8, entry.node.z, 2.2));
      }
    }
    if (reducedMotion || !activeNodeId) return;
    const active = registry.current.get(activeNodeId);
    if (!active || !active.root?.visible || !active.node.available) return;
    const t = clock.elapsedTime;
    if (active.beacon) {
      const scale = 1.08 + Math.sin(t * 5) * 0.08;
      active.beacon.scale.set(scale, scale, 1);
    }
    if (active.floatGroup) {
      active.floatGroup.position.y = Math.sin(t * 3.5) * 0.04;
    }
  });

  const list: readonly WorldNodeState[] = nodes.length
    ? nodes
    : RESOURCE_NODES.map((n) => ({ ...n, available: true, respawnAt: null }));
  return (
    <group>
      {list.map((node) => (
        <ResourceNodeItem
          key={node.id}
          node={node}
          highlighted={node.id === activeNodeId}
          atlas={atlas}
          register={register}
        />
      ))}
    </group>
  );
}
export default memo(ResourceNodes);
