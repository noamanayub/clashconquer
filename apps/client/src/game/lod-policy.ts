export type RenderQuality = "low" | "medium" | "high";
const DETAIL_RANGE = { low: 18, medium: 26, high: 34 };
const DISTANT_RANGE = { low: 200, medium: 270, high: 330 };

export const WORLD_FOG = { low: [75, 220], medium: [100, 295], high: [125, 355] } as const;

export function lodRanges(near: number, far: number, radius: number, quality: RenderQuality) {
  const detail = Math.min(near, DETAIL_RANGE[quality]) + radius;
  return { detail, distant: Math.max(detail + 8, Math.min(far, DISTANT_RANGE[quality]) + radius) };
}

export function lodRepresentation(visible: boolean, detailed: boolean, ready: boolean, proxy: boolean) {
  if (!visible) return "none";
  if (detailed && ready) return "model";
  if (proxy) return "proxy";
  return ready ? "model" : "none";
}
