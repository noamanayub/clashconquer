export type RenderQuality = "low" | "medium" | "high";
const DETAIL_RANGE = { low: 24, medium: 38, high: 55 };
const DISTANT_RANGE = { low: 260, medium: 360, high: 470 };

export const WORLD_FOG = { low: [95, 280], medium: [135, 390], high: [175, 500] } as const;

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

/** Share of the full resolution to draw at next, given the recent average frame time. */
export function nextRenderScale(scale: number, frameMs: number) {
  // shortcut: assumes the GPU is the bottleneck, time the GPU itself if CPU-bound machines look soft
  const next = frameMs > 34 ? scale - 0.1 : frameMs < 21 ? scale + 0.1 : scale;
  return Math.round(Math.min(1, Math.max(0.7, next)) * 10) / 10;
}
