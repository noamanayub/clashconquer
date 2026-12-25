// CPU side of the shared noise texture (see noiseTexture in wind.ts); free of three.js so it can be tested.
export const NOISE_SIZE = 256;
const wrap = (v: number, p: number) => ((v % p) + p) % p;
const hash = (x: number, y: number, seed: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function value(x: number, y: number, per: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy,
    sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10),
    x0 = wrap(ix, per), x1 = wrap(ix + 1, per), y0 = wrap(iy, per), y1 = wrap(iy + 1, per),
    top = hash(x0, y0, seed) * (1 - sx) + hash(x1, y0, seed) * sx,
    bottom = hash(x0, y1, seed) * (1 - sx) + hash(x1, y1, seed) * sx;
  return top * (1 - sy) + bottom * sy;
}
/** 1 at the middle of a cell, falling to 0 between cells: the round heads of cumulus */
function billow(x: number, y: number, per: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let best = 4;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = wrap(ix + i, per), cy = wrap(iy + j, per),
        dx = ix + i + hash(cx, cy, seed) - x, dy = iy + j + hash(cx, cy, seed + 1) - y;
      best = Math.min(best, dx * dx + dy * dy);
    }
  return Math.max(0, 1 - Math.sqrt(best));
}
/** RGBA bytes, seamless on both axes. R: fbm, G: billows, BA: slope of R (128 = level) */
export function bakeNoise() {
  const n = NOISE_SIZE, height = new Float32Array(n * n), out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / n, v = y / n;
      let h = 0, amplitude = 0.5;
      for (let o = 0, per = 6; o < 5; o++, per *= 2, amplitude *= 0.5) h += amplitude * value(u * per, v * per, per, o + 1);
      height[y * n + x] = h / 0.97;
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / n, v = y / n, k = (y * n + x) * 4,
        dx = height[y * n + wrap(x + 1, n)] - height[y * n + wrap(x - 1, n)],
        dy = height[wrap(y + 1, n) * n + x] - height[wrap(y - 1, n) * n + x],
        puffs = 0.6 * billow(u * 8, v * 8, 8, 21) + 0.28 * billow(u * 16, v * 16, 16, 31) + 0.12 * billow(u * 32, v * 32, 32, 41);
      out[k] = Math.round(height[y * n + x] * 255);
      out[k + 1] = Math.round(Math.min(1, puffs * 1.35) * 255);
      out[k + 2] = Math.max(0, Math.min(255, Math.round(128 + dx * 900)));
      out[k + 3] = Math.max(0, Math.min(255, Math.round(128 + dy * 900)));
    }
  return out;
}
