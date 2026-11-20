import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, SRGBColorSpace } from "three";
import { ARENA_BENCH_ROWS, CHAMPIONS_ARENA, type ChampionsArenaState } from "@clash/shared";
import type { RealmConnection } from "../network/connection";
import { shared } from "./materials";

const W = 1024, H = 640;
function draw(g: CanvasRenderingContext2D, arena: ChampionsArenaState | undefined) {
  g.fillStyle = "#14110d";
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "#b8914f";
  g.lineWidth = 8;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.fillStyle = "#f2d38a";
  g.font = "700 50px Georgia";
  g.textAlign = "center";
  g.fillText("CHAMPIONS’ ARENA · STANDINGS", W / 2, 76);
  g.font = "italic 30px Georgia";
  g.fillStyle = "#d9c9a3";
  const live = arena?.phase === "fighting" && arena.fighters.length === 2 ? `Now fighting: ${arena.fighters[0].name} vs ${arena.fighters[1].name}` : arena?.call ?? "The crowd is gathering.";
  g.fillText(live.length > 58 ? `${live.slice(0, 57)}…` : live, W / 2, 124);
  const cols = [70, 560, 700, 820, 930];
  g.font = "700 30px Georgia";
  g.fillStyle = "#b8914f";
  g.textAlign = "left";
  ["FIGHTER", "LV", "WINS", "LOSSES"].forEach((label, i) => g.fillText(label, cols[i], 180));
  const rows = arena?.standings ?? [];
  const fighting = new Set(arena?.phase === "fighting" ? arena.fighters.map((f) => f.id) : []);
  rows.slice(0, 8).forEach((row, i) => {
    const y = 232 + i * 50;
    if (i % 2 === 0) { g.fillStyle = "#211b14"; g.fillRect(40, y - 36, W - 80, 50); }
    g.fillStyle = fighting.has(row.id) ? "#ffcf6a" : "#efe6d2";
    g.font = `${fighting.has(row.id) ? "700" : "500"} 32px Georgia`;
    g.fillText(`${i + 1}. ${row.name}`.slice(0, 30), cols[0], y);
    g.fillText(String(row.level), cols[1], y);
    g.fillStyle = "#9fdc8f"; g.fillText(String(row.wins), cols[2], y);
    g.fillStyle = "#ec8f7d"; g.fillText(String(row.losses), cols[3], y);
  });
}

/** Double-sided standings board over the south gate of the Champions' Arena */
export function ArenaScoreboard({ connection }: { connection: RealmConnection }) {
  const canvas = useMemo(() => Object.assign(document.createElement("canvas"), { width: W, height: H }), []);
  const texture = useMemo(() => {
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [canvas]);
  const signature = useRef("-"), acc = useRef(1);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame((_, dt) => {
    if ((acc.current += dt) < 0.5) return;
    acc.current = 0;
    const arena = connection.latest?.civic?.arena;
    const next = JSON.stringify([arena?.standings, arena?.phase, arena?.call, arena?.fighters.map((f) => f.id)]);
    if (next === signature.current) return;
    signature.current = next;
    draw(canvas.getContext("2d")!, arena);
    texture.needsUpdate = true;
  });
  const z = CHAMPIONS_ARENA.z + ARENA_BENCH_ROWS[ARENA_BENCH_ROWS.length - 1].x, top = ARENA_BENCH_ROWS[ARENA_BENCH_ROWS.length - 1].height;
  const wood = shared("wood", 1.2, "#8a6a4a");
  return (
    <group position={[CHAMPIONS_ARENA.x, 0, z]}>
      {[-5.2, 5.2].map((x) => <mesh key={x} position={[x, (top + 11) / 2, 0]} material={wood} castShadow><boxGeometry args={[0.35, 11 - top, 0.35]} /></mesh>)}
      <mesh position={[0, 8.2, 0]} material={wood} castShadow><boxGeometry args={[10.6, 6.6, 0.3]} /></mesh>
      {[0, Math.PI].map((ry) => (
        <mesh key={ry} position={[0, 8.2, ry ? 0.16 : -0.16]} rotation={[0, ry ? 0 : Math.PI, 0]}>
          <planeGeometry args={[10, 6.25]} />
          <meshBasicMaterial map={texture} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
