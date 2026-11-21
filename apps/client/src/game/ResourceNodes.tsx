import { memo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group, Mesh } from "three";
import { RESOURCE_NODES, type WorldNodeState } from "@clash/shared";
import { shared } from "./materials";

function WoodNodeMesh({ available }: { available: boolean }) {
  return (
    <group>
      {/* Split logs resting on a mossy base */}
      <mesh position={[0, 0.06, 0]} receiveShadow>
        <cylinderGeometry args={[0.72, 0.82, 0.12, 10]} />
        <meshStandardMaterial color="#4e5c34" roughness={0.95} />
      </mesh>
      {available ? (
        <>
          {[
            [-0.22, 0.2, 0, 0.08],
            [0.22, 0.2, 0.04, -0.06],
            [0, 0.42, -0.02, 0.12],
          ].map(([x, y, z, rot], i) => (
            <group key={i} position={[x, y, z]} rotation={[0, rot, Math.PI / 2]}>
              <mesh castShadow receiveShadow>
                <cylinderGeometry args={[0.14, 0.15, 0.95, 10]} />
                <primitive
                  object={shared("bark", 1.2, "#7c5a3c")}
                  attach="material"
                />
              </mesh>
              <mesh position={[0, 0.48, 0]}>
                <cylinderGeometry args={[0.12, 0.12, 0.02, 10]} />
                <meshStandardMaterial color="#d9b98b" roughness={0.8} />
              </mesh>
              <mesh position={[0, -0.48, 0]}>
                <cylinderGeometry args={[0.12, 0.12, 0.02, 10]} />
                <meshStandardMaterial color="#d9b98b" roughness={0.8} />
              </mesh>
            </group>
          ))}
        </>
      ) : (
        <mesh position={[0, 0.16, 0]} receiveShadow>
          <cylinderGeometry args={[0.25, 0.32, 0.22, 8]} />
          <meshStandardMaterial color="#5c4631" roughness={0.9} />
        </mesh>
      )}
    </group>
  );
}

function StoneNodeMesh({ available }: { available: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.06, 0]} receiveShadow>
        <cylinderGeometry args={[0.75, 0.85, 0.12, 10]} />
        <meshStandardMaterial color="#676961" roughness={0.9} />
      </mesh>
      {available ? (
        <>
          <mesh
            position={[-0.12, 0.35, 0.06]}
            rotation={[0.2, 0.5, -0.1]}
            castShadow
            receiveShadow
          >
            <dodecahedronGeometry args={[0.38, 0]} />
            <primitive
              object={shared("rock", 1.5, "#9ea39a")}
              attach="material"
            />
          </mesh>
          <mesh
            position={[0.26, 0.25, -0.12]}
            rotation={[-0.15, 1.1, 0.2]}
            castShadow
            receiveShadow
          >
            <dodecahedronGeometry args={[0.27, 0]} />
            <primitive
              object={shared("rock", 1.5, "#b7bbb2")}
              attach="material"
            />
          </mesh>
          <mesh
            position={[0.05, 0.2, 0.28]}
            rotation={[0.4, 0.2, 0.1]}
            castShadow
          >
            <dodecahedronGeometry args={[0.2, 0]} />
            <meshStandardMaterial color="#878c84" roughness={0.85} />
          </mesh>
        </>
      ) : (
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <dodecahedronGeometry args={[0.22, 0]} />
          <meshStandardMaterial color="#686b64" roughness={0.95} />
        </mesh>
      )}
    </group>
  );
}

function IronNodeMesh({ available }: { available: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.06, 0]} receiveShadow>
        <cylinderGeometry args={[0.76, 0.86, 0.12, 10]} />
        <meshStandardMaterial color="#443c38" roughness={0.9} />
      </mesh>
      {available ? (
        <>
          <mesh
            position={[0, 0.34, 0]}
            rotation={[0.1, 0.4, 0.15]}
            castShadow
            receiveShadow
          >
            <dodecahedronGeometry args={[0.4, 0]} />
            <meshStandardMaterial
              color="#4f545c"
              roughness={0.55}
              metalness={0.5}
            />
          </mesh>
          {[
            [0.18, 0.48, 0.14, 0.3],
            [-0.2, 0.38, -0.12, -0.4],
            [0.02, 0.56, -0.15, 0.15],
          ].map(([x, y, z, r], i) => (
            <mesh
              key={i}
              position={[x, y, z]}
              rotation={[r, i * 1.1, -r]}
              castShadow
            >
              <octahedronGeometry args={[0.16, 0]} />
              <meshStandardMaterial
                color="#ff8b36"
                emissive="#e05316"
                emissiveIntensity={0.85}
                metalness={0.65}
                roughness={0.25}
              />
            </mesh>
          ))}
        </>
      ) : (
        <mesh position={[0, 0.15, 0]}>
          <dodecahedronGeometry args={[0.24, 0]} />
          <meshStandardMaterial color="#3c3f44" roughness={0.85} />
        </mesh>
      )}
    </group>
  );
}

function ChestNodeMesh({
  available,
  opened,
  legendary = false,
}: {
  available: boolean;
  opened: boolean;
  legendary?: boolean;
}) {
  const isOpen = opened || !available;
  return (
    <group>
      {legendary && <>
        <mesh position={[0, -0.04, 0]} receiveShadow><cylinderGeometry args={[0.6, 0.65, 0.12, 8]} /><meshStandardMaterial color="#454849" roughness={0.85} /></mesh>
        {[-1, 1].flatMap((x) => [-1, 1].map((z) => <mesh key={`${x}:${z}`} position={[x * 0.37, 0.2, z * 0.24]}>
          <boxGeometry args={[0.12, 0.4, 0.12]} /><meshStandardMaterial color="#c5a25a" metalness={0.8} roughness={0.3} />
        </mesh>))}
        {["#ef743f", "#82cfff", "#8fb64a"].map((color, i) => <mesh key={color} position={[(i - 1) * 0.15, 0.3, 0.31]}>
          <octahedronGeometry args={[0.055]} /><meshStandardMaterial color={isOpen ? "#49463c" : color} emissive={isOpen ? "#000000" : color} emissiveIntensity={0.2} metalness={0.4} roughness={0.25} />
        </mesh>)}
      </>}
      {/* Timber & iron-banded chest */}
      <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.82, 0.42, 0.54]} />
        <primitive object={shared("wood", 1, "#6e492c")} attach="material" />
      </mesh>
      {isOpen && (
        <mesh position={[0, 0.435, 0]}>
          <boxGeometry args={[0.7, 0.02, 0.42]} />
          <meshStandardMaterial color="#1f1a16" roughness={0.95} />
        </mesh>
      )}
      {[-0.28, 0.28].map((x) => (
        <mesh key={x} position={[x, 0.23, 0]} castShadow>
          <boxGeometry args={[0.07, 0.44, 0.57]} />
          <meshStandardMaterial
            color="#b89b5e"
            metalness={0.75}
            roughness={0.35}
          />
        </mesh>
      ))}
      <mesh
        position={[0, isOpen ? 0.58 : 0.46, isOpen ? -0.22 : 0]}
        rotation={[isOpen ? -1.15 : 0, 0, 0]}
        castShadow
      >
        <boxGeometry args={[0.84, 0.14, 0.56]} />
        <primitive object={shared("wood", 1, "#825736")} attach="material" />
      </mesh>
      <mesh position={[0, 0.3, 0.28]}>
        <boxGeometry args={[0.12, 0.14, 0.04]} />
        <meshStandardMaterial
          color={isOpen ? "#6c6a61" : "#f0c36a"}
          emissive={isOpen ? "#000000" : "#ff7a1c"}
          emissiveIntensity={isOpen ? 0 : 0.65}
          metalness={0.8}
          roughness={0.3}
        />
      </mesh>
    </group>
  );
}

function RareGemNodeMesh({ available }: { available: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.48, 0]} />
        <primitive object={shared("stone", 1, "#4e5664")} attach="material" />
      </mesh>
      {[
        { pos: [0, 0.52, 0] as [number, number, number], rot: [0.08, 0.2, 0.12] as [number, number, number], h: 0.62, r: 0.15 },
        { pos: [-0.22, 0.42, 0.14] as [number, number, number], rot: [0.25, 0, -0.35] as [number, number, number], h: 0.45, r: 0.11 },
        { pos: [0.24, 0.4, -0.12] as [number, number, number], rot: [-0.2, 0.4, 0.38] as [number, number, number], h: 0.42, r: 0.1 },
      ].map((crystal, i) => (
        <mesh
          key={i}
          position={crystal.pos}
          rotation={crystal.rot}
          castShadow
        >
          <coneGeometry args={[crystal.r, crystal.h, 6]} />
          <meshStandardMaterial
            color={available ? "#3be8b0" : "#3a5a52"}
            emissive={available ? "#00d4aa" : "#0a2a24"}
            emissiveIntensity={available ? 0.95 : 0.15}
            roughness={0.18}
            metalness={0.35}
          />
        </mesh>
      ))}
    </group>
  );
}

const ResourceNodeItem = memo(function ResourceNodeItem({
  node,
  highlighted,
  reducedMotion,
}: {
  node: WorldNodeState;
  highlighted: boolean;
  reducedMotion: boolean;
}) {
  const beacon = useRef<Mesh>(null);
  const floatGroup = useRef<Group>(null);
  const root = useRef<Group>(null);
  const cullTick = useRef(Math.random() * 0.25);
  useFrame(({ clock, camera }, delta) => {
    if (!root.current) return;
    cullTick.current += delta;
    if (cullTick.current >= 0.25) {
      cullTick.current = 0;
      root.current.visible = (node.x - camera.position.x) ** 2 + (node.z - camera.position.z) ** 2 < 64 ** 2;
    }
    if (!root.current.visible || reducedMotion || !highlighted) return;
    const t = clock.elapsedTime;
    if (beacon.current && node.available) {
      const scale = 1.08 + Math.sin(t * 5) * 0.08;
      beacon.current.scale.set(scale, scale, 1);
    }
    if (floatGroup.current && node.available) {
      floatGroup.current.position.y = Math.sin(t * 3.5) * 0.04;
    }
  });
  return (
    <group ref={root} position={[node.x, 0, node.z]}>
      <group ref={floatGroup} scale={node.legendary ? 1.8 : 1}>
        {node.kind === "wood" ? (
          <WoodNodeMesh available={node.available} />
        ) : node.kind === "stone" ? (
          <StoneNodeMesh available={node.available} />
        ) : node.kind === "iron" ? (
          <IronNodeMesh available={node.available} />
        ) : node.kind === "rare_gem" ? (
          <RareGemNodeMesh available={node.available} />
        ) : (
          <ChestNodeMesh
            available={node.available}
            opened={Boolean(node.opened)}
            legendary={node.legendary}
          />
        )}
      </group>
      {node.available && (!node.legendary || highlighted) && (
        <mesh
          ref={beacon}
          position={[0, 0.03, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[0.72, highlighted ? 0.95 : 0.82, 24]} />
          <meshBasicMaterial
            color={highlighted ? "#ff6a00" : "#d7b778"}
            transparent
            opacity={highlighted ? 0.85 : 0.35}
          />
        </mesh>
      )}
    </group>
  );
});

function ResourceNodes({
  nodes,
  activeNodeId,
  reducedMotion = false,
}: {
  nodes: readonly WorldNodeState[];
  activeNodeId: string | null;
  reducedMotion?: boolean;
}) {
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
          reducedMotion={reducedMotion}
        />
      ))}
    </group>
  );
}
export default memo(ResourceNodes);
