import { type LandmarkBox } from "@clash/shared";

// Keep the deck and rail positions aligned with the existing shared bridge colliders.
export function bridgeParts(x: number, detailed: boolean) {
  const width = x === 0 ? 5.2 : 7, rail = x === 0 ? 2.4 : 3.4;
  const wood: LandmarkBox[] = [], stone: LandmarkBox[] = [];
  const box = (parts: LandmarkBox[], a: number, y: number, z: number, w: number, h: number, d: number, color: string) => parts.push({ x: a, y, z, w, h, d, color });
  const count = detailed ? 28 : 10, spacing = 10.4 / count;
  for (let i = 0; i < count; i++) box(wood, 0, 0.225, -5.2 + (i + 0.5) * spacing, width, 0.16, spacing - 0.012, i % 3 ? "#b8a182" : "#a78d6c");
  for (const side of [-1, 1]) {
    box(wood, side * (rail - 0.3), -0.16, 0, 0.3, 0.5, 10.4, "#80705c");
    for (const y of [0.65, 1.22]) box(wood, side * rail, y, 0, 0.14, 0.14, 10.4, "#b39c7a");
    for (const z of [-4.95, -2.5, 0, 2.5, 4.95]) {
      box(wood, side * rail, 0.65, z, 0.24, 1.3, 0.24, "#927958");
      if (detailed) box(wood, side * rail, 1.33, z, 0.32, 0.08, 0.32, "#c2ab87");
    }
    for (const z of [-4.6, 4.6]) {
      box(stone, side * (rail - 0.25), -0.55, z, 0.85, 1.1, 1.15, "#a7a599");
      if (detailed) for (const y of [-0.88, -0.48, -0.08]) box(stone, side * (rail - 0.25), y, z, 0.9, 0.07, 1.2, "#8c8e83");
    }
  }
  return { wood, stone };
}
