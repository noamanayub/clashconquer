// A tile of combed hair, painted without a page so that the worker can do it. Hair runs along v: roots at small v, tips at large v.
export const FUR = 256;
/** red and green: slope. blue: height, highest at the tips. alpha: a number of its own for every strand */
export function furPixels() {
  const n = FUR, m = n - 1, h = new Float32Array(n * n), own = new Float32Array(n * n), out = new Uint8Array(n * n * 4);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let s = 0; s < 3400; s++) {
    let x = rnd() * n;
    const y = rnd() * n, long = 34 + rnd() * 46, wide = 1.5 + rnd() * 1.7, id = rnd(), top = 0.62 + 0.38 * rnd(), lean = (rnd() - 0.5) * 0.16, wave = rnd() * 6;
    for (let k = 0; k < long; k++) {
      const t = k / long, r = wide * (1 - t ** 2.2) + 0.35, high = top * (0.18 + 0.82 * t ** 0.8);
      x += lean + Math.sin(k * 0.09 + wave) * 0.07;
      for (let d = -Math.ceil(r); d <= r; d++) {
        const q = 1 - (d / (r + 0.4)) ** 2, i = ((Math.floor(y) + k) & m) * n + ((Math.round(x) + d + n * 2) & m), v = high * (0.72 + 0.28 * q);
        if (q > 0 && v > h[i]!) { h[i] = v; own[i] = id; }
      }
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, dx = (h[y * n + ((x - 1) & m)]! - h[y * n + ((x + 1) & m)]!) * 2.6, dy = (h[((y - 1) & m) * n + x]! - h[((y + 1) & m) * n + x]!) * 1.3, l = 127.5 / Math.sqrt(dx * dx + dy * dy + 1);
    out.set([127.5 + dx * l, 127.5 + dy * l, Math.min(255, h[i]! * 255), own[i]! * 255], i * 4);
  }
  return out;
}

export const CLUMPS = 128;
const ACROSS = 7, ALONG = 3;
/** The tuft a hair belongs to: how far its middle lies from here, in tiles of hair; a number of its own; and how near the gap to the next one is. Shells and strands both ask this. */
export function clumpAt(u: number, v: number) {
  const x = u * ACROSS, y = v * ALONG, i = Math.floor(x), j = Math.floor(y), out = { u: 0, v: 0, id: 0, rim: 0 };
  let first = 9, second = 9;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const p = (i + a + ACROSS * 64) % ACROSS, q = (j + b + ALONG * 64) % ALONG, r = (k: number) => { const s = Math.sin(p * 127.1 + q * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); }, dx = i + a + 0.15 + 0.7 * r(1) - x, dy = j + b + 0.15 + 0.7 * r(2) - y, d = Math.hypot(dx, dy);
    if (d < first) { second = first; first = d; out.u = dx / ACROSS; out.v = dy / ALONG; out.id = r(3); } else if (d < second) second = d;
  }
  out.rim = Math.max(0, 1 - (second - first) * 1.6);
  return out;
}
/** the same as a tile: red and green the way to the middle, blue the number, alpha the gap */
export function clumpPixels() {
  const n = CLUMPS, out = new Uint8Array(n * n * 4), byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const c = clumpAt((x + 0.5) / n, (y + 0.5) / n); out.set([byte(0.5 + c.u), byte(0.5 + c.v), byte(c.id), byte(c.rim)], (y * n + x) * 4); }
  return out;
}
