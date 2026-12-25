import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3, type Group } from "three";
import { lodRanges, lodRepresentation } from "./lod-policy";

// The main renderer draws either a nearby model or its lightweight 3D shell.
// Never clone scenes, compile alternate lighting passes, or render offscreen from this ticker.
type LodItem = {
  x: number; z: number; near: number; far: number; r: number;
  model: Group; proxy: Group; hasProxy: boolean; ready: boolean;
  mounted: boolean; full: boolean; setMounted: (mounted: boolean) => void;
};
const lods = new Set<LodItem>();
const forward = new Vector3();
function mount(item: LodItem, value: boolean) {
  if (item.mounted === value) return;
  item.mounted = value;
  item.setMounted(value);
}
export function Lod({ x, z, near, far = 520, r = 0, camera = false, proxy, children }: {
  x: number; z: number; near: number; far?: number; r?: number;
  camera?: boolean; proxy?: ReactNode; children: ReactNode;
}) {
  const model = useRef<Group>(null), fallback = useRef<Group>(null);
  const [mounted, setMounted] = useState(false);
  const item = useRef<LodItem | null>(null), hasProxy = proxy != null;
  useEffect(() => {
    const entry: LodItem = { x, z, near, far, r, model: model.current!, proxy: fallback.current!,
      hasProxy, mounted: false, ready: false, full: false, setMounted };
    item.current = entry;
    lods.add(entry);
    return () => { lods.delete(entry); };
  }, [x, z, near, far, r, hasProxy]);
  useEffect(() => { if (item.current) item.current.ready = mounted; }, [mounted]);
  return <>
    <group ref={model} visible={false} userData={{ cameraRoot: camera }}>{mounted && children}</group>
    <group ref={fallback} visible={false} userData={{ cameraRoot: camera, cameraObstacle: camera }}>{proxy}</group>
  </>;
}
/** `stay`: everything this near the middle of the map is built at once and kept, so a film can cut there without a wait */
export function LodTicker({ quality, stay = 0 }: { quality: "low" | "medium" | "high"; stay?: number }) {
  const acc = useRef(1);
  useFrame(({ camera }, delta) => {
    acc.current += delta;
    if (acc.current < 0.1) return;
    acc.current = 0;
    camera.getWorldDirection(forward);
    const length = Math.hypot(forward.x, forward.z) || 1;
    let incoming: LodItem | null = null, incomingDistance = Infinity;
    for (const item of lods) {
      const dx = item.x - camera.position.x, dz = item.z - camera.position.z;
      const distance = Math.hypot(dx, dz);
      const behind = (dx * forward.x + dz * forward.z) / length < -(item.r + 16) && distance > item.r + 16;
      const range = lodRanges(item.near, item.far, item.r, quality);
      const visible = !behind && distance < range.distant;
      const full = visible && distance < range.detail + (item.full ? 6 : 0);
      item.full = full;
      const representation = lodRepresentation(visible, full, item.ready, item.hasProxy);
      item.model.visible = representation === "model";
      item.proxy.visible = representation === "proxy";
      // Wider unmount hysteresis (+24m) stops looking left/right from destroying & recreating nearby buildings
      const kept = Math.hypot(item.x, item.z) < stay, resident = kept || distance < range.detail + (item.mounted ? 24 : 8) || (visible && !item.hasProxy);
      if (kept) mount(item, true);
      if (!resident) mount(item, false);
      if (resident && !item.mounted && distance < incomingDistance) { incoming = item; incomingDistance = distance; }
    }
    // Spread React model creation over frames rather than loading a whole district in one tick.
    if (incoming) mount(incoming, true);
  });
  return null;
}
