import { useEffect, useMemo } from "react";
import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace, type Vector3Tuple } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { SIGN_BOARD, type District } from "@clash/shared";
import { getTexture } from "./materials";

function Timber({ size, position, material }: { size: Vector3Tuple; position: Vector3Tuple; material: MeshStandardMaterial }) {
  const [w, h, d] = size;
  const geometry = useMemo(() => new RoundedBoxGeometry(w, h, d, 3, Math.min(0.018, h / 6, w / 6)), [w, h, d]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh position={position} geometry={geometry} material={material} castShadow receiveShadow />;
}

export function DistrictSign({ district, shop = false }: { district: Pick<District, "x" | "z" | "name">; shop?: boolean }) {
  const board = SIGN_BOARD;
  const lettering = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2048; canvas.height = 512;
    const ctx = canvas.getContext("2d")!;
    ctx.textAlign = "center";
    ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 3; ctx.shadowOffsetY = 3;
    let size = 136;
    do { ctx.font = `bold ${size}px Georgia, serif`; size -= 2; }
    while (ctx.measureText(district.name).width > 1830 && size > 76);
    ctx.fillStyle = "#fff3d8"; ctx.fillText(district.name, 1024, 230);
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.strokeStyle = "#c5b28a"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(786, 282); ctx.lineTo(1262, 282); ctx.stroke();
    ctx.font = "46px Georgia, serif"; ctx.fillStyle = "#e5d5b4";
    ctx.fillText(shop ? "BUY AND SELL · SHADOW" : "GREENVALLEY  ·  THE EMBER KINGDOM", 1024, 366);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace; texture.anisotropy = 8;
    return texture;
  }, [district.name, shop]);
  const materials = useMemo(() => {
    const grain = getTexture("oak"), across = grain.clone();
    across.center.set(0.5, 0.5); across.rotation = Math.PI / 2;
    const vertical = new MeshStandardMaterial({ map: grain, bumpMap: grain, bumpScale: 0.012,
      color: "#ae9575", roughness: 0.85 });
    const horizontal = vertical.clone(); horizontal.map = across; horizontal.bumpMap = across;
    const paint = new MeshStandardMaterial({ map: across, bumpMap: across, bumpScale: 0.008,
      color: "#34483a", roughness: 0.95 });
    return { vertical, horizontal, paint, across };
  }, []);
  useEffect(() => () => lettering.dispose(), [lettering]);
  useEffect(() => () => {
    materials.vertical.dispose(); materials.horizontal.dispose(); materials.paint.dispose(); materials.across.dispose();
  }, [materials]);
  if (shop) return <group position={[district.x, 2.48, district.z - 0.28]}>
    <Timber size={[3.55, 0.61, 0.11]} position={[0, 0, 0]} material={materials.paint} />
    <mesh position={[0, 0, 0.058]}><planeGeometry args={[3.35, 0.58]} /><meshBasicMaterial map={lettering} transparent depthWrite={false} toneMapped={false} /></mesh>
  </group>;
  return <group position={[district.x + board.x, 0, district.z + board.z]} userData={{ cameraObstacle: true }}>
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
        scale={[1, 1, 0.3]}>
        <sphereGeometry args={[0.025, 12, 8]} />
        <meshStandardMaterial color="#8a7755" metalness={0.65} roughness={0.65} />
      </mesh>))}
    </group>)}
  </group>;
}
