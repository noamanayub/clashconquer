import { memo, useMemo } from "react";
import { CanvasTexture, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace, type Vector3Tuple } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { SIGN_BOARD, type District } from "@clash/shared";
import { getTexture } from "./materials";

const BOLT_GEO = new SphereGeometry(1, 8, 6);
const BOLT_MAT = new MeshStandardMaterial({ color: "#aa8454", metalness: 0.55, roughness: 0.56 });
const LETTERING_GEO = new PlaneGeometry(1, 1);
const timberGeometries = new Map<string, RoundedBoxGeometry>();

let signMats: { vertical: MeshStandardMaterial; horizontal: MeshStandardMaterial; painted: MeshStandardMaterial; stained: MeshStandardMaterial } | undefined;
function getSignMats() {
  if (!signMats) {
    const grain = getTexture("oak"), across = grain.clone();
    across.center.set(0.5, 0.5); across.rotation = Math.PI / 2;
    const vertical = new MeshStandardMaterial({ map: grain, bumpMap: grain, bumpScale: 0.013, color: "#a88158", roughness: 0.79 });
    const horizontal = new MeshStandardMaterial({ map: across, bumpMap: across, bumpScale: 0.013, color: "#c49c6b", roughness: 0.78 });
    const painted = new MeshStandardMaterial({ map: across, bumpMap: across, bumpScale: 0.009, color: "#66735d", roughness: 0.92 });
    const stained = new MeshStandardMaterial({ map: across, bumpMap: across, bumpScale: 0.009, color: "#846d56", roughness: 0.9 });
    signMats = { vertical, horizontal, painted, stained };
  }
  return signMats;
}

const letteringCache = new Map<string, MeshBasicMaterial>();
function getLetteringMaterial(name: string, aspect: number, compact: boolean) {
  const key = `${name}|${aspect.toFixed(2)}|${compact}`;
  const cached = letteringCache.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  const w = canvas.width = 768, h = canvas.height = Math.round(w / aspect);
  const ctx = canvas.getContext("2d")!;
  const inset = Math.round(h * 0.082);
  ctx.strokeStyle = compact ? "#d0a978" : "#d2bb8b";
  ctx.lineWidth = Math.max(1.25, h * 0.011);
  ctx.beginPath();
  ctx.roundRect(inset, inset, w - 2 * inset, h - 2 * inset, h * 0.047);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const maxTextWidth = w - 5 * inset;
  const size = Math.round(h * (compact ? 0.49 : 0.43));
  ctx.font = `bold ${size}px Georgia, serif`;
  const measured = ctx.measureText(name).width;
  if (measured > maxTextWidth) ctx.font = `bold ${Math.floor(size * maxTextWidth / measured)}px Georgia, serif`;
  const line = h * (compact ? 0.53 : 0.47);
  ctx.shadowColor = "#21180d"; ctx.shadowBlur = 3; ctx.shadowOffsetY = 2;
  ctx.fillStyle = "#f8e8c5";
  ctx.fillText(name, w / 2, line);
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  if (!compact) {
    const x = w / 2, y = h * 0.74, diamond = h * 0.023;
    ctx.strokeStyle = "#c8a873";
    ctx.lineWidth = Math.max(1.2, h * 0.008);
    ctx.beginPath();
    ctx.moveTo(x - w * 0.12, y); ctx.lineTo(x - diamond * 3, y);
    ctx.moveTo(x + diamond * 3, y); ctx.lineTo(x + w * 0.12, y);
    ctx.moveTo(x - diamond, y); ctx.lineTo(x, y - diamond);
    ctx.lineTo(x + diamond, y); ctx.lineTo(x, y + diamond); ctx.closePath();
    ctx.stroke();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4;
  const material = new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  letteringCache.set(key, material);
  return material;
}

function Timber({ size, position, material }: { size: Vector3Tuple; position: Vector3Tuple; material: MeshStandardMaterial }) {
  const key = size.join("|");
  let geometry = timberGeometries.get(key);
  if (!geometry) {
    geometry = new RoundedBoxGeometry(...size, 2, Math.min(0.026, ...size.map((value) => value / 4)));
    timberGeometries.set(key, geometry);
  }
  return <mesh position={position} geometry={geometry} material={material} castShadow receiveShadow />;
}

type SignDimensions = { width: number; height: number; depth: number; frame: number; frameDepth: number };
export const SignPanel = memo(function SignPanel({ name, dimensions, compact = false, doubleSided = false }: {
  name: string; dimensions: SignDimensions; compact?: boolean; doubleSided?: boolean;
}) {
  const { width, height, depth, frame, frameDepth } = dimensions;
  const aspect = width / height;
  const lettering = useMemo(() => getLetteringMaterial(name, aspect, compact), [name, aspect, compact]);
  const materials = useMemo(() => getSignMats(), []);
  const bolt = Math.min(0.035, frame * 0.3);
  return <group dispose={null}>
    <Timber size={[width + 0.025, height + 0.025, depth]} position={[0, 0, 0]} material={compact ? materials.stained : materials.painted} />
    {[-1, 1].map((side) => <group key={`frame-${side}`}>
      <Timber size={[width + frame * 2, frame, frameDepth]}
        position={[0, side * (height + frame) / 2, 0]} material={materials.horizontal} />
      <Timber size={[frame, height, frameDepth]}
        position={[side * (width + frame) / 2, 0, 0]} material={materials.vertical} />
    </group>)}
    {(doubleSided ? [1, -1] : [1]).map((side) => <group key={side} rotation={[0, side === 1 ? 0 : Math.PI, 0]}>
      <mesh position={[0, 0, depth / 2 + 0.004]} scale={[width, height, 1]} geometry={LETTERING_GEO} material={lettering} />
      {[-1, 1].flatMap((sx) => [-1, 1].map((sy) => <mesh key={`${sx}-${sy}`}
        position={[sx * (width + frame) / 2, sy * (height + frame) / 2, frameDepth / 2]}
        scale={[bolt, bolt, bolt * 0.3]} geometry={BOLT_GEO} material={BOLT_MAT} />))}
    </group>)}
  </group>;
});

const SHOP_PANEL = { width: 3.45, height: 0.55, depth: 0.1, frame: 0.05, frameDepth: 0.14 };
export const DistrictSign = memo(function DistrictSign({ district, shop = false, yaw = 0 }: { district: Pick<District, "x" | "z" | "name">; shop?: boolean; yaw?: number }) {
  const board = SIGN_BOARD;
  const materials = useMemo(() => getSignMats(), []);
  if (shop) return <group position={[district.x - 0.28 * Math.sin(yaw), 2.48, district.z - 0.28 * Math.cos(yaw)]} rotation={[0, yaw, 0]} dispose={null}>
    <SignPanel name={district.name} dimensions={SHOP_PANEL} compact doubleSided />
  </group>;
  return <group position={[district.x + board.x, 0, district.z + board.z]} userData={{ cameraObstacle: true }} dispose={null}>
    {[-1, 1].map((side) => <Timber key={side} size={[board.postWidth, board.postHeight, board.postWidth]}
      position={[side * board.postX, board.postHeight / 2, 0]} material={materials.vertical} />)}
    <group position={[0, board.y, 0]}><SignPanel name={district.name} dimensions={board} doubleSided /></group>
  </group>;
});
