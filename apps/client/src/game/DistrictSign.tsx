import { memo, useMemo } from "react";
import { BoxGeometry, CanvasTexture, MeshStandardMaterial, SphereGeometry, SRGBColorSpace, type Vector3Tuple } from "three";
import { SIGN_BOARD, type District } from "@clash/shared";
import { getTexture } from "./materials";

const UNIT_BOX = new BoxGeometry(1, 1, 1);
const BOLT_GEO = new SphereGeometry(0.025, 8, 6);
const BOLT_MAT = new MeshStandardMaterial({ color: "#8a7755", metalness: 0.65, roughness: 0.65 });

let signMats: { vertical: MeshStandardMaterial; horizontal: MeshStandardMaterial; paint: MeshStandardMaterial } | null = null;
function getSignMats() {
  if (!signMats) {
    const grain = getTexture("oak"), across = grain.clone();
    across.center.set(0.5, 0.5); across.rotation = Math.PI / 2;
    const vertical = new MeshStandardMaterial({ map: grain, bumpMap: grain, bumpScale: 0.012, color: "#ae9575", roughness: 0.85 });
    const horizontal = vertical.clone(); horizontal.map = across; horizontal.bumpMap = across;
    const paint = new MeshStandardMaterial({ map: across, bumpMap: across, bumpScale: 0.008, color: "#34483a", roughness: 0.95 });
    signMats = { vertical, horizontal, paint };
  }
  return signMats;
}

const letteringCache = new Map<string, CanvasTexture>();
function getLetteringTexture(name: string, shop: boolean) {
  const key = `${name}|${shop}`;
  let tex = letteringCache.get(key);
  if (tex) return tex;
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.textAlign = "center";
  ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 2; ctx.shadowOffsetY = 1;
  let size = 34;
  do { ctx.font = `bold ${size}px Georgia, serif`; size -= 1; }
  while (ctx.measureText(name).width > 456 && size > 19);
  ctx.fillStyle = "#fff3d8"; ctx.fillText(name, 256, 58);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = "#c5b28a"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(196, 70); ctx.lineTo(316, 70); ctx.stroke();
  ctx.font = "12px Georgia, serif"; ctx.fillStyle = "#e5d5b4";
  ctx.fillText(shop ? "BUY AND SELL · SHADOW" : "GREENVALLEY  ·  THE EMBER KINGDOM", 256, 92);
  tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4;
  letteringCache.set(key, tex);
  return tex;
}

function Timber({ size, position, material }: { size: Vector3Tuple; position: Vector3Tuple; material: MeshStandardMaterial }) {
  return <mesh position={position} scale={size} geometry={UNIT_BOX} material={material} castShadow receiveShadow />;
}

export const DistrictSign = memo(function DistrictSign({ district, shop = false }: { district: Pick<District, "x" | "z" | "name">; shop?: boolean }) {
  const board = SIGN_BOARD;
  const lettering = useMemo(() => getLetteringTexture(district.name, shop), [district.name, shop]);
  const materials = useMemo(() => getSignMats(), []);
  if (shop) return <group position={[district.x, 2.48, district.z - 0.28]} dispose={null}>
    <Timber size={[3.55, 0.61, 0.11]} position={[0, 0, 0]} material={materials.paint} />
    <mesh position={[0, 0, 0.058]}><planeGeometry args={[3.35, 0.58]} /><meshBasicMaterial map={lettering} transparent depthWrite={false} toneMapped={false} /></mesh>
  </group>;
  return <group position={[district.x + board.x, 0, district.z + board.z]} userData={{ cameraObstacle: true }} dispose={null}>
    {[-1, 1].map((side) => <Timber key={`post-${side}`} size={[board.postWidth, board.postHeight, board.postWidth]}
      position={[side * board.postX, board.postHeight / 2, 0]} material={materials.vertical} />)}
    <Timber size={[board.width, board.height, board.depth]} position={[0, board.y, 0]} material={materials.paint} />
    {[-1, 1].map((side) => <group key={`frame-${side}`}>
      <Timber size={[board.width + board.frame * 2, board.frame, board.frameDepth]}
        position={[0, board.y + side * (board.height + board.frame) / 2, 0]} material={materials.horizontal} />
      <Timber size={[board.frame, board.height, board.frameDepth]}
        position={[side * (board.width + board.frame) / 2, board.y, 0]} material={materials.vertical} />
      {/* Each face has its own correctly oriented lettering, recessed into the timber frame. */}
      <mesh position={[0, board.y, side * (board.depth / 2 + 0.004)]} rotation={[0, side === 1 ? 0 : Math.PI, 0]}>
        <planeGeometry args={[board.width, board.height]} />
        <meshBasicMaterial map={lettering} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {[-1, 1].flatMap((sx) => [-1, 1].map((sy) => <mesh key={`${sx}-${sy}`}
        position={[sx * (board.width + board.frame) / 2, board.y + sy * (board.height + board.frame) / 2, side * (board.frameDepth / 2 + 0.004)]}
        scale={[1, 1, 0.3]} geometry={BOLT_GEO} material={BOLT_MAT} />))}
    </group>)}
  </group>;
});
