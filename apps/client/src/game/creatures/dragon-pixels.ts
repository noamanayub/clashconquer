// The scales of a dragon as pixels, painted without a page so that the worker can do it.
export const N = 512;
/** Packs a height field: slope in red and green, the height in blue, `extra` in alpha. */
export function pack(h: Float32Array, extra: Float32Array, n: number, strength: number) {
  const out = new Uint8Array(n * n * 4), m = n - 1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, dx = (h[y * n + ((x - 1) & m)]! - h[y * n + ((x + 1) & m)]!) * strength, dy = (h[((y - 1) & m) * n + x]! - h[((y + 1) & m) * n + x]!) * strength, l = 127.5 / Math.sqrt(dx * dx + dy * dy + 1), k = i * 4;
    out[k] = 127.5 + dx * l; out[k + 1] = 127.5 + dy * l; out[k + 2] = Math.min(255, h[i]! * 255); out[k + 3] = extra[i]! * 255;
  }
  return out;
}
export const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/**
 * Scales as they lie on a reptile. Across: 0 is the ridge of the back, 1 the middle of the belly. Upward runs toward the head, so
 * every scale tucks under the one before it. Large and keeled on the back, small on the flanks, broad plates below.
 */
export function scaleField() {
  const h = new Float32Array(N * N), id = new Float32Array(N * N);
  let u = 0, col = 0;
  while (u < 0.8) {
    const size = u < 0.14 ? 0.082 - u * 0.12 : u < 0.6 ? 0.056 - 0.036 * Math.sin(((u - 0.14) / 0.46) * Math.PI) : 0.05, rows = Math.round(1 / (size * 0.95)), step = 1 / rows;
    for (let r = 0; r < rows; r++) {
      const seed = hash(col, r), cu = u + size * 0.4 + (hash(col + 40, r) - 0.5) * size * 0.3, cv = (r + (col & 1) * 0.5 + (hash(col, r + 90) - 0.5) * 0.3) * step, rx = size * (0.66 + 0.14 * seed), ry = step * (0.92 + 0.16 * seed), keel = u < 0.2 ? 0.2 : 0.05;
      for (let y = Math.floor((cv - ry) * N); y <= (cv + ry * 0.8) * N; y++) for (let x = Math.max(0, Math.floor((cu - rx) * N)); x <= Math.min(N - 1, (cu + rx) * N); x++) {
        const a = Math.abs(x / N - cu) / rx, b = (cv - y / N) / ry, q = a * a + (b > 0 ? b * b : b * b * 1.6);
        if (q >= 1) continue;
        // highest near its free edge, then a sharp drop onto the next one
        const v = 0.2 + 0.34 * (b * 0.5 + 0.5) + 0.34 * Math.sqrt(1 - q) + keel * Math.max(0, 1 - a * 5) * (1 - q) + 0.08 * seed, i = (y & (N - 1)) * N + x;
        if (v > h[i]!) { h[i] = v; id[i] = seed; }
      }
    }
    u += size * 0.86; col++;
  }
  const plates = 14;
  for (let y = 0; y < N; y++) {
    const p = (y / N) * plates, f = p - Math.floor(p), seed = hash(Math.floor(p), 7), v = 0.3 + 0.42 * (1 - f) * Math.min(1, f * 9) + 0.05 * seed;
    for (let x = Math.floor(0.8 * N); x < N; x++) {
      const w = v + 0.08 * Math.min(1, (x / N - 0.8) * 30), i = y * N + x;
      if (x > 0.815 * N || w > h[i]!) { h[i] = w; id[i] = seed; }
    }
  }
  return { h, id };
}
/** the texture above as pixels: slow to paint, so the worker does it and hands them to `setScales` */
export const scalePixels = () => { const { h, id } = scaleField(); return pack(h, id, N, 5); };
