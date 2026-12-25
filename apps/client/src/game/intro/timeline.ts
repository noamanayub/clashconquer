/** Keyframes and easing for the opening story. Pure data in, plain numbers out. */
export const EASE = {
  linear: (t: number) => t,
  /** leaves gently, arrives gently: camera moves */
  inOut: (t: number) => t * t * t * (t * (t * 6 - 15) + 10),
  /** arrives: things that land, open or appear */
  out: (t: number) => 1 - (1 - t) ** 3,
  /** leaves: things that fall, charge or are pulled away */
  in: (t: number) => t * t * t,
  /** overshoots a little, then settles */
  back: (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  hold: (t: number) => (t < 1 ? 0 : 1),
} as const;
export type Ease = keyof typeof EASE;
/** [seconds, value, easing on the way to this key (inOut when left out)] */
export type Key<T extends number | readonly number[]> = readonly [at: number, value: T, ease?: Ease];
export type Track<T extends number | readonly number[]> = readonly Key<T>[];

/** The span around `t`: indices of both keys and the eased share of the way between them. */
function span(track: readonly Key<never>[], t: number) {
  let b = track.findIndex((key) => key[0] > t);
  if (b < 0) b = track.length - 1;
  const a = Math.max(0, b - 1), from = track[a]![0], to = track[b]![0];
  const k = to > from ? Math.max(0, Math.min(1, (t - from) / (to - from))) : 1;
  return [a, b, EASE[track[b]![2] ?? "inOut"](k)] as const;
}
export function valueAt(track: Track<number>, t: number) {
  const [a, b, k] = span(track as readonly Key<never>[], t);
  return track[a]![1] + (track[b]![1] - track[a]![1]) * k;
}
export function vectorAt(track: Track<readonly number[]>, t: number, out: number[]) {
  const [a, b, k] = span(track as readonly Key<never>[], t), from = track[a]![1], to = track[b]![1];
  for (let i = 0; i < from.length; i++) out[i] = from[i]! + (to[i]! - from[i]!) * k;
  return out;
}

/** Which shot is on screen at `time`, and how far into it. */
export function shotAt(shots: readonly { length: number }[], time: number) {
  let start = 0;
  for (let index = 0; index < shots.length; index++) {
    const { length } = shots[index]!;
    if (time < start + length || index === shots.length - 1) return { index, start, t: Math.min(length, Math.max(0, time - start)) };
    start += length;
  }
  return { index: 0, start: 0, t: 0 };
}
