// Pre-baked radial ground glow and contact-AO shadow decals to replace dynamic lights and distant shadows.
import {
  AdditiveBlending,
  CanvasTexture,
  MeshBasicMaterial,
  SRGBColorSpace,
} from "three";

const glowCache = new Map<string, MeshBasicMaterial>();
const shadowCache = new Map<number, MeshBasicMaterial>();
let glowTex: CanvasTexture | null = null;
let shadowTex: CanvasTexture | null = null;

function createRadialTexture(inner: string, mid: string, outer: string, srgb: boolean): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.45, mid);
  grad.addColorStop(1, outer);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(canvas);
  if (srgb) tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Cached additive warm light-bounce decal for hearths, campfires, lanterns, and shrines. */
export function bakedGlowMaterial(color: string, opacity = 0.42): MeshBasicMaterial {
  const key = `${color}:${opacity.toFixed(2)}`;
  const existing = glowCache.get(key);
  if (existing) return existing;
  if (!glowTex) {
    glowTex = createRadialTexture(
      "rgba(255,255,255,1)",
      "rgba(255,240,210,0.42)",
      "rgba(255,220,180,0)",
      true,
    );
  }
  const mat = new MeshBasicMaterial({
    color,
    map: glowTex ?? undefined,
    blending: AdditiveBlending,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  glowCache.set(key, mat);
  return mat;
}

/** Cached soft contact-AO shadow disc decal for grounding distant props and impostors. */
export function bakedShadowMaterial(opacity = 0.36): MeshBasicMaterial {
  const key = Math.round(opacity * 100);
  const existing = shadowCache.get(key);
  if (existing) return existing;
  if (!shadowTex) {
    shadowTex = createRadialTexture(
      "rgba(12,14,18,0.85)",
      "rgba(12,14,18,0.38)",
      "rgba(12,14,18,0)",
      false,
    );
  }
  const mat = new MeshBasicMaterial({
    map: shadowTex ?? undefined,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  shadowCache.set(key, mat);
  return mat;
}
