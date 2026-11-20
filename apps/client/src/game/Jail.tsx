import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { CanvasTexture, Group, MeshStandardMaterial, SRGBColorSpace } from "three";
import { JAIL_BEDS, JAIL_BOXES, JAIL_CELLS, JAIL_CHAMBER_BOUNDS, JAIL_CHESTS, JAIL_DOORS, JAIL_ESCAPE, type JailDoorDef } from "@clash/shared";
import { worldMaterial } from "./materials";
import { prisonGateGeometry, prisonGeometry, type PrisonMaterial } from "./jail-geometry";

function usePrisonMaterials() {
  const materials = useMemo((): Record<PrisonMaterial, MeshStandardMaterial> => ({
    stone: worldMaterial("stone", 3, "#85817a", 0.48),
    floor: worldMaterial("pavers", 4, "#77756a", 0.35),
    wood: worldMaterial("timber", 2, "#796044", 0.28),
    iron: new MeshStandardMaterial({ color: "#373b39", roughness: 0.72, metalness: 0.72 }),
    straw: worldMaterial("grass", 0.8, "#cab277", 0.18),
    cloth: worldMaterial("canvas", 1, "#716b57", 0.1),
    paper: new MeshStandardMaterial({ color: "#c8b58a", roughness: 1 }),
    flame: new MeshStandardMaterial({ color: "#f7a241", emissive: "#f87618", emissiveIntensity: 2.2 }),
    ember: new MeshStandardMaterial({ color: "#ffe2a0", emissive: "#ffc36a", emissiveIntensity: 3 }),
  }), []);
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  return materials;
}
type PrisonMaterials = Record<PrisonMaterial, MeshStandardMaterial>;
function PrisonStructure({ materials }: { materials: PrisonMaterials }) {
  const geometry = useMemo(prisonGeometry, []);
  useEffect(() => () => geometry.forEach((g) => g.geometry.dispose()), [geometry]);
  return geometry.map((g) => <mesh key={g.material} geometry={g.geometry} material={materials[g.material]} castShadow receiveShadow />);
}
function IronGate({ width, materials }: { width: number; materials: PrisonMaterials }) {
  const geometry = useMemo(() => prisonGateGeometry(width), [width]);
  useEffect(() => () => geometry.forEach((g) => g.geometry.dispose()), [geometry]);
  return geometry.map((g) => <mesh key={g.material} geometry={g.geometry} material={materials[g.material]} castShadow receiveShadow />);
}

function Sign({
  text,
  position,
  width = 6,
  rotation = [0, 0, 0],
}: {
  text: string;
  position: [number, number, number];
  width?: number;
  rotation?: [number, number, number];
}) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#3a2d20";
    ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = "#95876a";
    ctx.strokeRect(5, 5, 502, 86);
    ctx.fillStyle = "#e3d7b7";
    ctx.font = "500 29px Georgia";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 256, 48);
    const result = new CanvasTexture(canvas);
    result.colorSpace = SRGBColorSpace;
    return result;
  }, [text]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <group position={position} rotation={rotation}>
      <mesh><boxGeometry args={[width + 0.1, width * 96 / 512 + 0.1, 0.09]} /><meshStandardMaterial color="#493721" /></mesh>
      <mesh position={[0, 0, 0.051]}><planeGeometry args={[width, width * 96 / 512]} /><meshBasicMaterial map={texture} /></mesh>
    </group>
  );
}

function PrisonDoor({ door, open, materials }: { door: JailDoorDef; open: boolean; materials: PrisonMaterials }) {
  const pivot = useRef<Group>(null);
  const width = Math.max(door.w, door.d), vertical = door.d > door.w;
  const base = vertical ? Math.PI / 2 : 0;
  const angle = base + (open ? Math.PI / 2 : 0);
  useFrame((_, dt) => {
    if (pivot.current) pivot.current.rotation.y += (angle - pivot.current.rotation.y) * (1 - Math.exp(-dt * 10));
  });
  return <group>
    {!open && <RigidBody type="fixed" colliders={false}>
      <CuboidCollider args={[door.w / 2, 2.5, door.d / 2]} position={[door.x, 2.5, door.z]} />
    </RigidBody>}
    <group ref={pivot} position={[door.x - (vertical ? 0 : width / 2), 0, door.z + (vertical ? width / 2 : 0)]} rotation={[0, base, 0]}>
      <group position={[width / 2, 0, 0]}><IronGate width={width} materials={materials} /></group>
    </group>
  </group>;
}

export default function Jail({
  unlockedDoors = [],
  lootedChests = [],
}: {
  unlockedDoors?: readonly string[];
  lootedChests?: readonly string[];
}) {
  const unlockedSet = new Set(unlockedDoors);
  const lootedSet = new Set(lootedChests);
  const materials = usePrisonMaterials();
  return (
    <>
      <color attach="background" args={["#505a60"]} />
      <fog attach="fog" args={["#505a60", 65, 160]} />
      <hemisphereLight args={["#c8c2b2", "#342b22", 1.3]} />
      <directionalLight position={[20, 45, 22]} intensity={1.6} color="#c2ccd1" />
      <PrisonStructure materials={materials} />
      <RigidBody type="fixed" colliders={false}>
        {JAIL_BOXES.map((box, i) => (
          <group key={i}>
            <CuboidCollider
              args={box.size.map((s) => s / 2) as [number, number, number]}
              position={box.position}
            />
          </group>
        ))}
      </RigidBody>
      {JAIL_DOORS.map((door) => <PrisonDoor key={door.id} door={door} open={unlockedSet.has(door.id)} materials={materials} />)}

      {/* Hidden Prison Treasure Chests */}
      {JAIL_CHESTS.map((chest) => {
        const looted = lootedSet.has(chest.id);
        return (
          <group key={chest.id} position={[chest.x, 0, chest.z]}>
            <mesh position={[0, 0.25, 0]} material={materials.wood} castShadow receiveShadow>
              <boxGeometry args={[0.9, 0.45, 0.6]} />
            </mesh>
            <mesh
              position={[0, looted ? 0.62 : 0.52, looted ? -0.24 : 0]}
              rotation={[looted ? -1.1 : 0, 0, 0]}
              material={materials.wood}
            >
              <boxGeometry args={[0.92, 0.14, 0.62]} />
            </mesh>
            <mesh position={[0, 0.34, 0.31]}>
              <boxGeometry args={[0.14, 0.14, 0.04]} />
              <meshStandardMaterial
                color={looted ? "#666" : chest.keyId ? "#78d5c4" : "#f0c36a"}
                emissive={looted ? "#000" : chest.keyId ? "#317d70" : "#ff8c28"}
                emissiveIntensity={looted ? 0 : 0.8}
              />
            </mesh>
            {!looted && (
              <mesh position={[0, 1.35, 0]}>
                <octahedronGeometry args={[0.18, 0]} />
                <meshStandardMaterial color="#f5c542" emissive="#d99a1e" emissiveIntensity={1.6} />
              </mesh>
            )}
          </group>
        );
      })}

      {/* Cell Block B, Cell Block C & Guard Barracks Beds */}
      {JAIL_BEDS.filter((b) => !b.id.startsWith("cell-bed-")).map((bed) => (
        <group key={bed.id} position={[bed.x, 0, bed.z]}>
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider args={[1.05, 0.45, 1.65]} position={[0, 0.45, 0]} />
          </RigidBody>
          <mesh position={[0, 0.25, 0]} material={materials.wood} castShadow receiveShadow>
            <boxGeometry args={[2.1, 0.5, 3.3]} />
          </mesh>
          <mesh position={[0, 0.56, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.85, 0.2, 2.95]} />
            <meshStandardMaterial color={bed.owner === "guard" ? "#8b2f2f" : "#c5ad73"} roughness={0.9} />
          </mesh>
          <mesh position={[0, 0.72, -1.05]} material={materials.cloth}>
            <boxGeometry args={[1.3, 0.16, 0.55]} />
          </mesh>
        </group>
      ))}

      {/* Wing & Cell Block Signs */}
      <Sign text="GREYKEEP · THE KING'S GAOL" position={[0, 4.6, 89.1]} rotation={[0, Math.PI, 0]} width={7} />
      {JAIL_CELLS.map((cell) => <Sign key={cell.id} text={`CELL ${cell.id}`} position={[cell.side * 4.85, 3.8, cell.z - 1.5]} rotation={[0, -cell.side * Math.PI / 2, 0]} width={1.35} />)}
      <Sign text="CELL BLOCK A" position={[0, 5, 53.35]} width={5} />
      <Sign text="CELL BLOCK B" position={[-54, 5, 53.35]} width={5} />
      <Sign text="CELL BLOCK C" position={[54, 5, 53.35]} width={5} />
      <Sign text="GUARD BARRACKS · SLEEPING ROOM" position={[-31.35, 5, -66]} rotation={[0, Math.PI / 2, 0]} width={6} />
      <Sign text="GUARD ARMORY" position={[-44.35, 5, 12]} rotation={[0, Math.PI / 2, 0]} width={5} />
      <Sign text="WARDEN'S ARCHIVE" position={[44.35, 5, 12]} rotation={[0, -Math.PI / 2, 0]} width={5} />
      <Sign text="NORTH CHECKPOINT · FIGHTING STAGE" position={[0, 5, -9.2]} width={6} />
      <Sign text="NORTH WATCH GATE" position={[0, 5, -54.1]} width={5} />
      {/* Shining Freedom Exit Door behind North Exit Gate */}
      <group position={[JAIL_ESCAPE.x, 0, JAIL_ESCAPE.z]}>
        <pointLight color="#7df9ff" intensity={10} distance={26} position={[0, 2.8, 2]} />
        <mesh position={[-2.2, 2.2, 0]} material={materials.stone} castShadow>
          <boxGeometry args={[0.7, 4.4, 0.9]} />
        </mesh>
        <mesh position={[2.2, 2.2, 0]} material={materials.stone} castShadow>
          <boxGeometry args={[0.7, 4.4, 0.9]} />
        </mesh>
        <mesh position={[0, 4.5, 0]}>
          <boxGeometry args={[5.2, 0.65, 1]} />
          <meshStandardMaterial color="#d9a841" metalness={0.75} roughness={0.3} />
        </mesh>
        <mesh position={[0, 2.15, 0]}>
          <boxGeometry args={[3.7, 4.1, 0.25]} />
          <meshStandardMaterial
            color="#a6f7ff"
            emissive="#4ee2ff"
            emissiveIntensity={2.4}
            transparent
            opacity={0.86}
          />
        </mesh>
        <Sign text="SHINING FREEDOM EXIT" position={[0, 5.2, 0.55]} width={5.5} />
      </group>

      <pointLight position={[0, 4.5, 70]} color="#efb774" intensity={80} distance={34} />
      <pointLight position={[0, 4.5, 82]} color="#efb774" intensity={55} distance={25} />
      <pointLight position={[0, 4.5, 58]} color="#efb774" intensity={55} distance={25} />
      <pointLight position={[0, 6, 20]} color="#e7bd7e" intensity={65} distance={65} />
      <pointLight position={[-62, 6, 10]} color="#e7bd7e" intensity={50} distance={50} />
      <pointLight position={[62, 6, 10]} color="#e7bd7e" intensity={50} distance={50} />
      <pointLight position={[0, 6, -65]} color="#9cd6c4" intensity={45} distance={45} />
      {/* Outer Escape Tunnel and the Punishment Pit */}
      <Sign text="OUTER ESCAPE TUNNEL" position={[0, 5, -91]} rotation={[0, Math.PI, 0]} width={5} />
      <pointLight position={[0, 6, -108]} color="#e7bd7e" intensity={55} distance={40} />
      <pointLight position={[0, 6, -140]} color="#e7bd7e" intensity={55} distance={40} />
      <Sign text="THE PUNISHMENT PIT" position={[0, 6.5, JAIL_CHAMBER_BOUNDS.maxZ - 0.9]} rotation={[0, Math.PI, 0]} width={6} />
      <pointLight position={[0, 7, -244]} color="#f08a5a" intensity={70} distance={45} />
      <pointLight position={[0, 7, -272]} color="#f08a5a" intensity={70} distance={45} />
    </>
  );
}
