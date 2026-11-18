import { useEffect, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, SRGBColorSpace, Vector3, type Group, type Object3D } from "three";
import { HOUSE_LOOK } from "./Buildings";

// ---- Distance LOD -------------------------------------------------------
// Close: full 3D model. Mid range: one flat image (billboard). Far: nothing.
// One throttled ticker (5x/sec) updates every item, so cost stays tiny.
export type Impostor = { map: CanvasTexture; w: number; h: number; cy: number };
type LodItem = {
  x: number;
  z: number;
  near: number;
  far: number;
  r: number;
  model: Object3D;
  sprite: Object3D | null;
};
const lods = new Set<LodItem>();
let lodScale = 1;
const impostors = new Map<string, CanvasTexture>();
function impostorTexture(
  key: string,
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
) {
  let t = impostors.get(key);
  if (!t) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d")!);
    t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    impostors.set(key, t);
  }
  return t;
}
const blob = (g: CanvasRenderingContext2D, x: number, y: number, r: number, c: string) => {
  const grad = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  grad.addColorStop(0, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(0,0,0,0.25)");
  g.fillStyle = c;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
  g.fillStyle = grad;
  g.fill();
};
export const treeImpostor = (color: string): Impostor => ({
  map: impostorTexture(`tree${color}`, 128, 200, (g) => {
    g.fillStyle = "#5b4732";
    g.fillRect(58, 90, 12, 110);
    [[64, 50, 36], [34, 82, 30], [94, 74, 32], [64, 94, 28], [48, 28, 24], [84, 34, 24]].forEach(
      ([x, y, r]) => blob(g, x, y, r, color),
    );
    // leaf flecks over the blob only
    g.globalCompositeOperation = "source-atop";
    for (let i = 0; i < 260; i++) {
      const l = i % 3 === 0;
      g.fillStyle = l ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.22)";
      g.beginPath();
      g.ellipse(((i * 37) % 128), ((i * 53) % 130) + 10, 4, 1.8, i, 0, 7);
      g.fill();
    }
    g.globalCompositeOperation = "source-over";
  }),
  w: 5,
  h: 7.6,
  cy: 3.8,
});
export const houseImpostor = (id: string, w: number, h: number): Impostor => ({
  map: impostorTexture("house" + id, 256, 192, (g) => {
    const look = HOUSE_LOOK[id] ?? HOUSE_LOOK.hearth;
    g.fillStyle = look.wall;
    g.fillRect(16, 80, 224, 112);
    g.fillStyle = look.roof;
    g.beginPath();
    if (look.hipped) {
      g.moveTo(0, 84); g.lineTo(128, 6); g.lineTo(256, 84);
    } else {
      g.moveTo(0, 84); g.lineTo(40, 20); g.lineTo(216, 20); g.lineTo(256, 84);
    }
    g.fill();
    g.fillStyle = "#4c3426";
    g.fillRect(110, 124, 36, 68);
    g.fillStyle = "#f8c66b";
    g.fillRect(40, 108, 34, 30);
    g.fillRect(182, 108, 34, 30);
    g.fillStyle = "#6c6c60";
    g.fillRect(id === "forge" ? 30 : 200, 0, 22, 50);
  }),
  w: w * 1.15,
  h: h + 3.4,
  cy: (h + 3.4) / 2,
});
export const rockImpostor = (r: number, cy: number, tone: string): Impostor => ({
  map: impostorTexture(`rock${tone}`, 128, 128, (g) => {
    g.fillStyle = tone;
    g.beginPath();
    g.moveTo(8, 118);
    g.lineTo(20, 60);
    g.lineTo(52, 16);
    g.lineTo(96, 24);
    g.lineTo(122, 70);
    g.lineTo(118, 118);
    g.fill();
    g.fillStyle = "rgba(0,0,0,0.2)";
    g.fillRect(8, 90, 112, 28);
  }),
  w: r * 2.4,
  h: r * 2.4,
  cy,
});
export const windmillImpostor = (): Impostor => ({
  map: impostorTexture("windmill", 128, 160, (g) => {
    g.fillStyle = "#b8b198";
    g.beginPath();
    g.moveTo(36, 160);
    g.lineTo(52, 50);
    g.lineTo(76, 50);
    g.lineTo(92, 160);
    g.fill();
    g.fillStyle = "#675447";
    g.beginPath();
    g.moveTo(46, 52);
    g.lineTo(64, 24);
    g.lineTo(82, 52);
    g.fill();
    g.strokeStyle = "#d8c6a0";
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(64, 58);
    g.lineTo(64, -10);
    g.moveTo(30, 58);
    g.lineTo(98, 58);
    g.stroke();
  }),
  w: 9,
  h: 11,
  cy: 5.5,
});
export function Lod({
  x,
  z,
  near,
  far = 135,
  r = 0,
  camera = false,
  image,
  children,
}: {
  x: number;
  z: number;
  near: number;
  far?: number;
  r?: number;
  camera?: boolean;
  image?: Impostor & { x?: number; z?: number };
  children: ReactNode;
}) {
  const model = useRef<Group>(null),
    sprite = useRef<Object3D>(null);
  useEffect(() => {
    const item: LodItem = { x, z, near, far, r, model: model.current!, sprite: sprite.current };
    lods.add(item);
    return () => void lods.delete(item);
  }, [x, z, near, far, r]);
  return (
    <>
      <group ref={model} userData={{ cameraRoot: camera }}>{children}</group>
      {image && (
        <sprite
          ref={sprite}
          visible={false}
          position={[image.x ?? x, image.cy, image.z ?? z]}
          scale={[image.w, image.h, 1]}
        >
          <spriteMaterial map={image.map} alphaTest={0.4} />
        </sprite>
      )}
    </>
  );
}
const fwd = new Vector3();
export function LodTicker({ quality }: { quality: "low" | "medium" | "high" }) {
  const acc = useRef(1);
  lodScale = { low: 0.85, medium: 1, high: 1.3 }[quality];
  useFrame(({ camera }, d) => {
    acc.current += d;
    if (acc.current < 0.1) return;
    acc.current = 0;
    const cx = camera.position.x,
      cz = camera.position.z;
    // camera heading on the ground plane: anything clearly behind it cannot be on screen
    camera.getWorldDirection(fwd);
    const fl = Math.hypot(fwd.x, fwd.z) || 1,
      fx = fwd.x / fl,
      fz = fwd.z / fl;
    for (const l of lods) {
      const dx = l.x - cx,
        dz = l.z - cz,
        dist = Math.hypot(dx, dz),
        behind = dx * fx + dz * fz < -(l.r + 12) && dist > l.r + 12,
        full = !behind && dist < (l.near + l.r) * lodScale,
        img = !behind && !full && dist < l.far + l.r;
      if (l.model.visible !== full) l.model.visible = full;
      if (l.sprite && l.sprite.visible !== img) l.sprite.visible = img;
    }
  });
  return null;
}
