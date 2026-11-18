// TEMP screenshot harness (deleted after the graphics pass): World + Avatar without auth/network.
import { Suspense, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import type { Group } from "three";
import { DEFAULT_APPEARANCE } from "@clash/shared";
import World from "./game/World";
import Avatar, { type AnimationName } from "./game/Avatar";
const q = new URLSearchParams(location.search),
  n = (k: string, d: number) => Number(q.get(k) ?? d),
  cam: [number, number, number] = [n("x", 0), n("y", 3), n("z", 19)],
  at: [number, number, number] = [n("tx", 0), n("ty", 1.2), n("tz", 12)];
// `v` = forward speed in m/s: the avatar really travels, so velocity-driven motion shows up
let frames = 0;
const hud = document.body.appendChild(document.createElement("div"));
hud.style.cssText = "position:fixed;left:0;bottom:0;color:#fff;font:14px monospace;z-index:9;background:#000;max-width:1250px";
function Mover() {
  const g = useRef<Group>(null),
    ry = n("ry", 0.5),
    v = n("v", 0);
  useFrame(({ camera }, dt) => {
    if (!g.current) return;
    const rows: string[] = [];
    g.current.traverse((o) => {
      if ((o as { isBone?: boolean }).isBone) rows.push(o.rotation.x.toFixed(2) + "/" + o.rotation.z.toFixed(2));
    });
    frames++;
    hud.textContent = `f${frames} dt${dt.toFixed(3)} ` + rows.join(" ");
    if (!v) return;
    const d = v * Math.min(dt, 0.05);
    g.current.position.x += Math.sin(ry) * d;
    g.current.position.z += Math.cos(ry) * d;
    camera.position.x += Math.sin(ry) * d;
    camera.position.z += Math.cos(ry) * d;
  });
  return (
    <group ref={g} position={[n("px", 0), 0, n("pz", 12)]} rotation={[0, ry, 0]}>
      <Avatar appearance={DEFAULT_APPEARANCE} animation={(q.get("a") ?? "Idle") as AnimationName} />
    </group>
  );
}
createRoot(document.getElementById("root")!).render(
  <Canvas
    shadows
    dpr={1}
    camera={{ position: cam, fov: n("fov", 52), near: 0.1, far: 150 }}
    onCreated={({ camera }) => camera.lookAt(...at)}
  >
    <Suspense fallback={null}>
      <Physics paused>
        <World quality="high" />
        <Mover />
      </Physics>
    </Suspense>
  </Canvas>,
);
