// The hide of goblins and orcs, painted once as plain pixels so that a worker can do it.
import { fbm, hash } from "../avatar-textures";

export const N = 256;
/** cells like cracked leather: the distance between the two nearest of `n` x `n` scattered points */
function cracks(n: number, seed: number) {
  const px = new Float32Array(n * n), py = new Float32Array(n * n), out = new Float32Array(N * N), wrap = (v: number) => ((v % n) + n) % n;
  for (let i = 0; i < n * n; i++) { px[i] = hash(i * 1.7 + seed); py[i] = hash(i * 2.9 + seed * 3 + 11); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x / N) * n, v = (y / N) * n, cx = Math.floor(u), cy = Math.floor(v);
    let a = 9, b = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const k = wrap(cy + j) * n + wrap(cx + i), d = Math.hypot(cx + i + px[k]! - u, cy + j + py[k]! - v);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    out[y * N + x] = Math.min(1, (b - a) * 3.2);
  }
  return out;
}
/** thick hide: creases that part it into small lozenges, finer ones inside, pores and a few raised spots */
function hide() {
  const coarse = cracks(17, 3), fine = cracks(43, 8), spots = cracks(9, 21);
  const field = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, worn = fbm(x / 32, y / 32, 8, 5);
    field[i] = 0.2 * coarse[i]! * worn * 1.6 + 0.24 * fine[i]! + 0.36 * fbm(x / 4, y / 4, 64, 31) + 0.2 * Math.max(0, spots[i]! - 0.86) * 7 * worn;
  }
  return field;
}

export interface HidePixels { colour: Uint8Array; normal: Uint8Array; rough: Uint8Array }
export function paintHide(): HidePixels {
  const f = hide(), at = (x: number, y: number) => f[((y + N) % N) * N + ((x + N) % N)]!, out = { colour: new Uint8Array(N * N * 4), normal: new Uint8Array(N * N * 4), rough: new Uint8Array(N * N * 4) };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4, h = at(x, y), light = 182 + 72 * h, blood = 14 * (fbm(x / 20, y / 20, 13, 9) - 0.5),
      dx = (at(x + 1, y) - at(x - 1, y)) * 2.4, dy = (at(x, y + 1) - at(x, y - 1)) * 2.4, l = Math.hypot(dx, dy, 1), clip = (v: number) => Math.max(0, Math.min(255, v));
    out.colour.set([clip(light + blood), clip(light - blood * 0.6), clip(light * 0.94 - blood), 255], i);
    out.normal.set([(-dx / l) * 127.5 + 127.5, (-dy / l) * 127.5 + 127.5, 127.5 / l + 127.5, 255], i);
    // green is what three reads as roughness: creases are dull, the worn tops of the hide a little greasy
    out.rough.fill(255 - 78 * h, i, i + 4);
  }
  return out;
}
