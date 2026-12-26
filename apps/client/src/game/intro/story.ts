import type { AnimationName } from "../Avatar";
import type { PoseName } from "./actors";
import type { DeoMood } from "./deo";
import type { Track } from "./timeline";
import { VOICES, type VoiceId } from "./voices";

// The opening story, as data. Each shot names the composition rule it is built on, so it can be re-cut without
// touching the director (Intro.tsx). Positions are metres in the act's own space, times are seconds into the shot.
export type Composition =
  | "scale contrast" | "rule of thirds" | "leading diagonal" | "double frame" | "repetition" | "silhouette" | "leading gaze" | "shallow focus";
export type Act = "bazaar" | "tunnel" | "jungle" | "house" | "market" | "village";
export const ACTS: Record<Act, readonly [number, number, number]> = { bazaar: [0, 0, 2000], tunnel: [0, 0, 5000], jungle: [0, 0, 3000], village: [0, 0, 0], house: [0, 0, 4000], market: [0, 0, 6000] };

type Vec = readonly [number, number, number];
export interface Mood {
  top: string; horizon: string; glow: string; /** where the main light comes from */ sun: Vec; light: string; power: number;
  skyFill: string; groundFill: string; fill: number; ambient: number; fog: string; near: number; far: number;
  stars: number; storm: number; daylight: number; exposure: number;
  bloom: number; contrast: number; saturation: number; vignette: number; shadows: Vec; lights: Vec;
}
const dusk: Mood = {
  top: "#31406f", horizon: "#f09a5c", glow: "#ffb66b", sun: [-0.35, 0.3, -0.88], light: "#ffb27a", power: 1.5, skyFill: "#8e96c4", groundFill: "#5b4636", fill: 0.7, ambient: 0.4,
  fog: "#b98572", near: 26, far: 150, stars: 0.1, storm: 0, daylight: 0.5, exposure: 1.1, bloom: 1.1, contrast: 0.1, saturation: 1.12, vignette: 0.34, shadows: [-0.012, 0.0, 0.022], lights: [0.03, 0.01, -0.02],
};
/** low-key: one hard source, everything else allowed to fall into black */
const night: Mood = {
  top: "#040a16", horizon: "#16303f", glow: "#9fc3e8", sun: [0.8, 0.42, -0.42], light: "#a9c8f2", power: 2.9, skyFill: "#4a6f9c", groundFill: "#1f3026", fill: 1.9, ambient: 0.7,
  fog: "#0b1a22", near: 9, far: 66, stars: 0.9, storm: 0, daylight: 0.06, exposure: 1.4, bloom: 1.05, contrast: 0.2, saturation: 0.92, vignette: 0.5, shadows: [-0.016, 0.002, 0.03], lights: [0.0, 0.008, 0.01],
};
export const MOODS = {
  dusk,
  blackout: { ...dusk, top: "#1d2340", horizon: "#a8553f", light: "#e58a5e", power: 0.85, fill: 0.34, ambient: 0.2, fog: "#6d4a48", contrast: 0.2, vignette: 0.45 },
  red: {
    ...dusk, top: "#2a0206", horizon: "#c71f10", glow: "#ff3d1c", light: "#ff4a2c", power: 1.6, skyFill: "#8c1c1c", groundFill: "#1c0808", fill: 0.6, ambient: 0.22, fog: "#701410", near: 20, far: 130,
    stars: 0, storm: 1, daylight: 0.2, exposure: 1.1, bloom: 1.5, contrast: 0.3, saturation: 1.15, vignette: 0.52, shadows: [0.012, -0.006, -0.002], lights: [0.03, -0.004, -0.02],
  },
  night,
  /** the passage: lit by what rushes past */
  between: { ...night, horizon: "#0a2a3c", sun: [0.4, 0.5, -0.76], light: "#9fe9ff", power: 2.2, skyFill: "#4fb4d8", groundFill: "#7a2a1c", fill: 1.5, ambient: 0.5, fog: "#02060c", near: 60, far: 300, stars: 0, bloom: 1.35, contrast: 0.16, saturation: 1.1 },
  sea: { ...night, horizon: "#27485c", fog: "#1a3242", near: 40, far: 300, power: 3.2, fill: 1.5, ambient: 0.55 },
  dawnsea: { ...night, top: "#25406b", horizon: "#f2a36a", glow: "#ffc58a", sun: [0.9, 0.2, -0.3], light: "#ffbf8c", power: 2, skyFill: "#8492b8", groundFill: "#2b2a24", fill: 0.55, ambient: 0.3, fog: "#a98374", near: 50, far: 320, stars: 0.15, daylight: 0.4, contrast: 0.16, saturation: 1.05 },
  dawn: { ...dusk, top: "#4c7fb8", horizon: "#ffd2a0", glow: "#ffe0b0", sun: [-0.6, 0.34, 0.5], light: "#ffd2a0", power: 2.8, skyFill: "#bcd2ee", groundFill: "#5c6742", fill: 0.62, ambient: 0.5, fog: "#dcc6ae", near: 60, far: 330, stars: 0, daylight: 0.8, bloom: 1.1, contrast: 0.06, saturation: 1.1, vignette: 0.32 },
  /** morning falls through half a roof; the corners stay dark */
  indoors: { ...dusk, top: "#5f8fc4", horizon: "#ffe0b4", glow: "#fff0d0", sun: [-0.42, 0.82, 0.36], light: "#ffdca8", power: 5, skyFill: "#a8b4c8", groundFill: "#6b4a30", fill: 0.6, ambient: 0.2, fog: "#dcc6ae", near: 30, far: 220, stars: 0, daylight: 0.7, exposure: 1.2, bloom: 1.15, contrast: 0.14, saturation: 0.96, vignette: 0.42 },
  day: { ...dusk, top: "#2c63b4", horizon: "#a9cdea", glow: "#fff2dc", sun: [-0.55, 0.62, 0.45], light: "#fff2dc", power: 3.4, skyFill: "#cce2ff", groundFill: "#5c6742", fill: 0.56, ambient: 0.6, fog: "#b8cfe4", near: 135, far: 390, stars: 0, daylight: 1, exposure: 1.15, bloom: 1, contrast: 0, saturation: 1.07, vignette: 0.28, shadows: [-0.008, 0.002, 0.014], lights: [0.016, 0.005, -0.014] },
  /** the market: the sun over its western roofs, on cloth and faces alike */
  forenoon: { ...dusk, top: "#2c63b4", horizon: "#a9cdea", glow: "#fff2dc", sun: [-0.62, 0.85, -0.25], light: "#ffe9c8", power: 3.6, skyFill: "#cce2ff", groundFill: "#5c6742", fill: 0.85, ambient: 0.6, fog: "#c4d0d8", near: 40, far: 260, stars: 0, daylight: 1, exposure: 1.15, bloom: 1, contrast: 0, saturation: 1.07, vignette: 0.28, shadows: [-0.008, 0.002, 0.014], lights: [0.016, 0.005, -0.014] },
} satisfies Record<string, Mood>;
export type MoodName = keyof typeof MOODS;

/** a whole-body pose, held between `from` and `to` (seconds into the shot); `t` turns it */
export interface Pose { name: PoseName; t: Track<number>; from?: number; to?: number; /** which way a sidejump goes, seen from the hero */ side?: 1 | -1 }
export interface Shot {
  id: string; act: Act; /** the air of the place, where it is not the act's own */ bed?: Act; length: number; composition: readonly Composition[];
  eye: Track<Vec>; aim: Track<Vec>; fov: number;
  /** eye and aim are measured from the hero, who the camera travels with */
  follow?: boolean;
  /** put whatever the camera aims at on a third line: -1 left, 1 right */
  third?: number;
  /** the moment whose framing stands for the whole shot when motion is reduced (the end if left out) */
  still?: number;
  focus?: "hero" | "deo" | "aim"; aperture?: number; shake?: Track<number>;
  mood: MoodName; to?: MoodName; turn?: readonly [start: number, end: number];
  /** a spoken line and when it starts; it is also the caption, and may run on over the next cut */
  voice?: readonly [VoiceId, number]; title?: boolean;
  hero: { path: Track<readonly [number, number]>; anim: readonly (readonly [number, AnimationName])[]; face?: Track<number>; gaze?: Track<readonly [yaw: number, pitch: number]>; lift?: Track<number>; poses?: readonly Pose[]; dressed?: number };
  deo?: { path: Track<readonly [number, number]>; mood: readonly (readonly [number, DeoMood])[]; face?: number; y?: Track<number>; lit?: Track<number> };
  /** the house: how far the door stands open (all the way if left out); between which moments the folded clothes are in the hero's hands, and the sword is */
  door?: Track<number>; bundle?: readonly [from: number, to: number]; sword?: readonly [from: number, to: number];
  power?: Track<number>; window?: Track<number>; /** how far the window has given way to the whirlpool */ pull?: Track<number>; /** metres past the window that the hero stays in sight */ beyond?: Track<number>; /** the threads that catch the hero */ threads?: Track<number>; tunnel?: { speed: Track<number>; arrive: Track<number> }; veil?: { color: string; opacity: Track<number> };
  /** effects that run for the whole shot, and one-off moments */
  air?: readonly ("dust" | "embers" | "pull" | "fireflies" | "spray")[];
  beats?: readonly (readonly [number, Beat])[];
}
export type Beat = "door" | "powerdown" | "boom" | "bag" | "portal" | "riser" | "whoosh" | "growl" | "roar" | "step" | "crack" | "splash" | "theme" | "heart" | "creak" | "cloth"
  | "footstep" | "run" | "breath" | "effort" | "land" | "wood" | "sheathe" | "pull" | "chase" | /** the sea takes over from the jungle */ "surf" | /** music fades out */ "hush";

const E = Math.PI / 2, W = -Math.PI / 2, N = Math.PI; // facings: +x, -x, -z

export const SHOTS: readonly Shot[] = [
  // ---------------- Lahore ----------------
  { id: "lahore", act: "bazaar", length: 5.2, composition: ["repetition", "leading diagonal"], mood: "dusk", fov: 40,
    eye: [[0, [2.5, 7.2, 34]], [5.2, [1.5, 3.1, 24]]], aim: [[0, [-0.4, 5.2, 0]], [5.2, [-1.4, 2.6, 0]]], aperture: 0,
    voice: ["lahore", 1], beats: [[0.2, "theme"]], air: ["dust"],
    veil: { color: "#000", opacity: [[0, 1], [1.2, 0, "out"]] }, hero: { path: [[0, [-7.4, 6]]], anim: [[0, "Idle"]], face: [[0, E]] } },
  { id: "store", act: "bazaar", length: 3, composition: ["double frame", "silhouette"], mood: "dusk", fov: 40,
    eye: [[0, [-9.25, 1.5, 6.25]], [3, [-8.7, 1.5, 6.15]]], aim: [[0, [-3, 1.42, 6]]], focus: "hero", aperture: 0.014,
    hero: { path: [[0, [-7.5, 5.7]], [3, [-1.1, 6.1], "linear"]], anim: [[0, "Walk"]] }, voice: ["street", 1.3], beats: [[0.3, "door"]] },
  { id: "street", act: "bazaar", length: 4.4, composition: ["rule of thirds", "shallow focus"], mood: "dusk", fov: 27, follow: true, third: -1,
    eye: [[0, [1.25, 1.55, -4.6]], [4.4, [0.7, 1.5, -3.9]]], aim: [[0, [0, 1.42, 0]]], focus: "hero", aperture: 0.03,
    hero: { path: [[0, [-0.9, 7.4]], [4.4, [-0.7, -2.4], "linear"]], anim: [[0, "Walk"]] }, air: ["dust"] },
  { id: "blackout", act: "bazaar", length: 4, composition: ["repetition", "rule of thirds"], mood: "dusk", to: "blackout", turn: [0.4, 2.8], fov: 38,
    eye: [[0, [1.35, 1.75, 1.4]], [4, [1.1, 1.6, -0.4]]], aim: [[0, [0.5, 2.5, -20]]], aperture: 0.004, focus: "hero", power: [[0.4, 1], [2.9, 0, "linear"]],
    hero: { path: [[0, [-0.7, -2.4]], [1, [-0.7, -4.6], "linear"]], anim: [[0, "Walk"], [1, "Idle"]], gaze: [[1, [0, 0]], [1.6, [0.35, 0.12]], [2.6, [-0.3, 0.15]]] }, voice: ["blackout", 1.3], beats: [[0.4, "powerdown"], [3.2, "heart"]] },
  { id: "redsky", act: "bazaar", length: 4.4, composition: ["leading gaze", "scale contrast"], mood: "blackout", to: "red", turn: [0.4, 2.8], fov: 40, third: 1,
    eye: [[0, [0.35, 0.55, -7.4]], [4.4, [0.25, 0.7, -6.9]]], aim: [[0, [-0.7, 1.75, -4.6]], [4.4, [-0.7, 2, -4.6]]], focus: "hero", aperture: 0.007, power: [[0, 0]], shake: [[1, 0], [1.5, 0.05, "out"], [3, 0.015]],
    hero: { path: [[0, [-0.7, -4.6]]], anim: [[0, "Idle"]], face: [[0, N]], gaze: [[0.5, [0, 0.1]], [1.4, [0, 0.62]]] }, voice: ["redsky", 1.9], beats: [[0.9, "boom"], [3.1, "bag"], [3.8, "heart"]], air: ["embers"] },
  { id: "window", act: "bazaar", length: 4.8, composition: ["scale contrast", "silhouette", "rule of thirds"], mood: "red", fov: 42,
    eye: [[0, [0.75, 0.5, 2.4]], [4.8, [0.45, 0.75, 0.2]]], aim: [[0, [1.4, 5, -30]], [4.8, [1.1, 6.6, -30]]], power: [[0, 0]], window: [[0.6, 0], [1.6, 1, "back"]], shake: [[0.6, 0], [0.9, 0.05, "out"], [3, 0.008]],
    hero: { path: [[0, [-0.7, -4.6]]], anim: [[0, "Idle"]], face: [[0, N]], gaze: [[0, [0, 0.5]]] }, voice: ["window", 1.7], beats: [[0.6, "portal"], [3.6, "heart"], [4.3, "heart"]], air: ["embers"] },
  { id: "found", act: "bazaar", length: 4.4, composition: ["shallow focus", "leading gaze"], mood: "red", fov: 24, third: 1,
    eye: [[0, [1.0, 1.42, -7.5]], [4.4, [0.75, 1.5, -7.0]]], aim: [[0, [-0.7, 1.62, -4.6]]], focus: "hero", aperture: 0.03, power: [[0, 0]], window: [[0, 1]], threads: [[2.9, 0], [4.4, 0.6]], shake: [[2.8, 0], [4.4, 0.03]],
    hero: { path: [[0, [-0.7, -4.6]]], anim: [[0, "Idle"]], face: [[0, N]], gaze: [[0, [0, 0.45]], [2.9, [0, 0.35]], [3.4, [0, -0.35]], [4.1, [0, 0.45]]] }, voice: ["found", 0.2], beats: [[0.4, "heart"], [1.2, "heart"], [2, "riser"], [3.2, "breath"]], air: ["embers"] },
  { id: "taken", act: "bazaar", length: 3.4, still: 0, composition: ["leading diagonal", "scale contrast"], mood: "red", fov: 46,
    eye: [[0, [0.95, 0.8, 0.6]], [1.3, [0.9, 1.1, -0.6]], [3.4, [0.3, 5, -15], "in"]], aim: [[0, [-0.4, 2.4, -12]], [1.6, [-0.5, 4.6, -20]], [3.4, [-0.6, 8.4, -36]]], power: [[0, 0]], window: [[0, 1]], pull: [[0, 0.02], [0.8, 0.3], [1.5, 0.8], [2.1, 1]], threads: [[0, 0.6], [0.6, 1], [3.4, 1]], shake: [[0, 0.02], [3, 0.05]],
    hero: { path: [[0.8, [-0.7, -4.6]], [3.4, [-0.7, -29], "in"]], lift: [[0.6, 0], [1.4, 0.7], [3.4, 7.6, "in"]], anim: [[0, "Idle"]], face: [[0, N]], poses: [{ name: "flight", t: [[0.1, 0], [3.4, 3, "linear"]] }] }, voice: ["taken", 0.4], beats: [[0, "pull"], [3, "whoosh"]], air: ["pull", "embers"] },
  { id: "dive", act: "bazaar", length: 1.5, still: 0, composition: ["leading diagonal", "silhouette"], mood: "red", fov: 66,
    eye: [[0, [-0.3, 9.5, -31]], [1.5, [-0.6, 9.5, -46], "in"]], aim: [[0, [-0.7, 9.2, -47]], [1.5, [-0.7, 9.2, -64], "in"]], power: [[0, 0]], window: [[0, 1]], pull: [[0, 1]], beyond: [[0, 40]], threads: [[0, 1], [0.8, 0]], shake: [[0, 0.03], [1.5, 0.07]],
    hero: { path: [[0, [-0.7, -35]], [1.5, [-0.7, -56], "in"]], lift: [[0, 8.2]], anim: [[0, "Idle"]], face: [[0, N]], poses: [{ name: "flight", t: [[0, 2.2], [1.5, 3.7, "linear"]] }] }, beats: [[0.9, "whoosh"]] },
  { id: "tunnel", act: "tunnel", length: 3, composition: ["leading diagonal", "repetition"], mood: "between", fov: 60,
    eye: [[0, [0.9, 0.7, 4.2]], [1.5, [-0.5, 0.9, 3.4]], [3, [0.1, 0.4, 4.6]]], aim: [[0, [0, 0, -8]]], shake: [[0, 0.02], [3, 0.06]],
    tunnel: { speed: [[0, 0.2], [1.5, 1]], arrive: [[1.9, 0], [3, 1, "in"]] }, focus: "hero", aperture: 0,
    hero: { path: [[0, [0, 0]]], lift: [[0, -1]], anim: [[0, "Idle"]], face: [[0, N]], poses: [{ name: "flight", t: [[0, 1.2], [3, 4, "linear"]] }] }, beats: [[0.2, "effort"], [1.2, "whoosh"], [2, "whoosh"]],
    veil: { color: "#dffaff", opacity: [[2.8, 0], [3, 1, "in"]] } },
  // ---------------- the jungle ----------------
  { id: "wake", act: "jungle", length: 6, still: 3, composition: ["shallow focus", "rule of thirds"], mood: "night", fov: 36, third: -0.6,
    eye: [[0, [-42.4, 0.42, 3.1]], [6, [-41.7, 1.15, 3.4]]], aim: [[0, [-44.4, 0.35, 0]], [1.8, [-44.4, 0.4, 0]], [4.2, [-44, 1.3, 0]]], focus: "hero", aperture: 0.02,
    veil: { color: "#dffaff", opacity: [[0, 1], [1.3, 0, "out"]] }, hero: { path: [[0, [-44, 0]]], anim: [[0, "Idle"]], face: [[0, 0.95]], poses: [{ name: "getup", t: [[1.2, 0], [4.3, 1, "linear"]], to: 4.3 }], gaze: [[4.3, [0, 0]], [4.9, [0.7, 0.1]], [5.8, [-0.6, 0.1]]] },
    voice: ["wake", 2.4], beats: [[0.1, "land"], [1.1, "breath"], [1.9, "cloth"], [3.3, "effort"]], air: ["fireflies"] },
  { id: "eyes", act: "jungle", length: 3.4, composition: ["leading gaze", "rule of thirds"], mood: "night", fov: 34,
    eye: [[0, [-40.4, 1.75, 1.2]], [3.4, [-41, 1.7, 1.0]]], aim: [[0, [-60, 3.2, -4.8]]], focus: "deo", aperture: 0.012,
    hero: { path: [[0, [-44, 0.5]]], anim: [[0, "Idle"]], face: [[0, W]], gaze: [[0.5, [0.3, 0]], [1.3, [0, 0.12]]] }, deo: { path: [[0, [-58, -2.6]]], face: E, mood: [[0, "still"]], lit: [[1.1, 0], [1.5, 1, "out"]] }, voice: ["eyes", 0.2], beats: [[1.1, "growl"], [2.1, "heart"], [2.8, "heart"]], air: ["fireflies"] },
  { id: "roar", act: "jungle", length: 5.6, composition: ["silhouette", "scale contrast"], mood: "night", fov: 56, third: 0.7,
    eye: [[0, [-48.4, 0.55, 1.6]], [4.8, [-48.9, 0.75, 1.3]]], aim: [[0, [-56, 2.5, -1]], [2.5, [-54.6, 2.7, -0.8]]], focus: "deo", aperture: 0.008, shake: [[0.6, 0], [0.9, 0.05, "out"], [5.6, 0.03]],
    hero: { path: [[0, [-44, 0.5]]], anim: [[0, "Idle"]], face: [[0, W]] }, deo: { path: [[0, [-58, -2]], [1.1, [-54.6, -0.8], "linear"]], face: E + 0.1, mood: [[0, "prowl"], [0.5, "roar"]] }, voice: ["roar", 0.8] },
  { id: "run", act: "jungle", length: 3.4, composition: ["repetition", "rule of thirds"], mood: "night", fov: 68, follow: true, third: 0.6,
    eye: [[0, [2.4, 1.2, 2.5]], [3.4, [1.7, 1, 2.5]]], aim: [[0, [0, 1.7, 0]]], shake: [[0, 0.02]], focus: "hero", aperture: 0.004,
    hero: { path: [[0, [-40, 0]], [3.4, [-10.4, 0], "linear"]], anim: [[0, "Run"]] }, deo: { path: [[0, [-50, -0.4]], [3.4, [-17, -0.3], "linear"]], mood: [[0, "charge"]] }, beats: [[0, "chase"], [1.1, "roar"], [2.6, "breath"]] },
  { id: "chase", act: "jungle", length: 3.4, composition: ["scale contrast", "leading diagonal"], mood: "night", fov: 32, follow: true, third: -0.7,
    eye: [[0, [6.4, 0.75, 1.5]], [3.4, [5.2, 0.85, 1.1]]], aim: [[0, [0, 1.75, 0]]], shake: [[0, 0.03]], focus: "hero", aperture: 0.006,
    hero: { path: [[0, [-8, 0]], [3.4, [21.6, 0], "linear"]], anim: [[0, "Run"]], gaze: [[0.7, [0, 0]], [1, [0.9, 0]], [1.7, [0.9, 0]], [2, [0, 0]]] }, deo: { path: [[0, [-15, 0.2]], [3.4, [16.2, -0.4], "linear"]], mood: [[0, "charge"]] }, voice: ["chase", 0.2], beats: [[2.2, "growl"]] },
  { id: "cliff", act: "jungle", length: 4.2, composition: ["leading diagonal", "scale contrast"], mood: "sea", fov: 46,
    eye: [[0, [36, 1.7, -5.5]], [1.4, [37.5, 2.6, -8]], [4.2, [47, 8.5, -21]]], aim: [[0, [25, 1.4, 0]], [1.7, [38, 1, 0]], [4.2, [42.5, -4.5, 2]]], air: ["spray"],
    hero: { path: [[0, [23, 0]], [1.5, [36, 0], "linear"], [2, [39.4, 0], "out"]], anim: [[0, "Run"], [1.9, "Idle"]], gaze: [[2, [0, 0]], [2.4, [0, -0.5]]] }, voice: ["cliff", 2.1], beats: [[0.5, "surf"], [1.8, "crack"]] },
  { id: "plan", act: "jungle", length: 5, composition: ["leading gaze", "shallow focus", "rule of thirds"], mood: "sea", fov: 27, third: 1,
    eye: [[0, [35.6, 1.42, -1.7]], [5, [36.1, 1.45, -1.35]]], aim: [[0, [39.4, 1.42, 0]]], focus: "hero", aperture: 0.028, air: ["spray"],
    hero: { path: [[0, [39.4, 0]]], anim: [[0, "Idle"]], face: [[0, E], [0.7, W + 2 * Math.PI]], gaze: [[0.8, [0, 0]], [1.3, [0.2, -0.45]], [2.3, [0.2, -0.45]], [2.8, [0, 0.12]]] }, voice: ["plan", 0.4], beats: [[0, "breath"], [1.4, "crack"], [3.4, "step"], [4, "step"], [4.5, "step"]] },
  { id: "charge", act: "jungle", length: 2.8, composition: ["leading diagonal", "scale contrast", "silhouette"], mood: "sea", to: "night", turn: [0, 0.1], fov: 40,
    eye: [[0, [43.6, 1.35, 2.5]], [2.8, [43, 1.3, 2.1]]], aim: [[0, [20, 2.1, -2.6]]], shake: [[0, 0], [2.8, 0.1, "in"]], focus: "deo", aperture: 0.006,
    hero: { path: [[0, [39.4, 0]]], anim: [[0, "Idle"]], face: [[0, W]] }, deo: { path: [[0, [7.5, -1]], [2.8, [34, -0.4], "linear"]], mood: [[0, "charge"]] }, voice: ["charge", 0.1], beats: [[0, "chase"], [1.7, "roar"]] },
  { id: "dodge", act: "jungle", length: 2.3, composition: ["leading diagonal", "silhouette"], mood: "sea", fov: 40,
    eye: [[0, [43.4, 2.5, 8]], [2.3, [42.4, 2.5, 8.8]]], aim: [[0, [37.6, 1.3, 0.6]], [0.9, [38.8, 1.1, 1.2]], [2.3, [41.2, 0.8, 1]]], shake: [[0, 0.04], [0.8, 0.08], [2.3, 0.02]],
    hero: { path: [[0.22, [39.4, 0]], [0.78, [38.9, 3.2], "linear"]], anim: [[0, "Idle"]], face: [[0, W], [0.8, W], [1.5, W + 1.2]], poses: [{ name: "sidejump", t: [[0.05, 0], [1.05, 1, "linear"]], side: 1 }] },
    deo: { path: [[0, [31, -0.7]], [0.8, [38.6, -0.7], "linear"], [1.7, [46.4, -0.2], "linear"], [2.3, [49, 0], "linear"]], y: [[1.45, 0], [2.3, -3.4, "in"]], mood: [[0, "charge"], [1.3, "fall"]] }, beats: [[0.1, "effort"], [0.25, "whoosh"], [0.72, "land"], [1.2, "crack"], [1.5, "roar"]] },
  { id: "fall", act: "jungle", length: 3.6, composition: ["silhouette", "scale contrast"], mood: "sea", fov: 52,
    eye: [[0, [67, -11.8, -15]], [3.6, [67.6, -11.4, -16]]], aim: [[0, [48, -3, 0]], [1.7, [57, -13, 0], "in"], [3.6, [55, -11, 0]]], shake: [[1.6, 0], [1.75, 0.12, "out"], [3.4, 0]], air: ["spray"],
    hero: { path: [[0, [39.8, 1.6]]], anim: [[0, "Idle"]], face: [[0, E]] }, deo: { path: [[0, [49, 0]], [1.7, [58, 0], "linear"]], y: [[0, -3.4], [1.7, -21, "in"]], mood: [[0, "fall"]] }, beats: [[0.2, "hush"], [1.65, "splash"]] },
  { id: "quiet", act: "jungle", length: 4.6, composition: ["silhouette", "rule of thirds"], mood: "sea", to: "dawnsea", turn: [0.4, 4], fov: 34, third: -1,
    eye: [[0, [33.6, 0.95, 1.1]], [4.6, [34.4, 1.15, 0.9]]], aim: [[0, [40, 1.5, 0]]], air: ["spray"], hero: { path: [[0, [40, 0]]], anim: [[0, "Idle"]], face: [[0, E]], gaze: [[0.8, [0, -0.35]], [2.6, [0, 0.12]]] }, voice: ["quiet", 1.5], beats: [[0.1, "breath"], [1.2, "theme"]], veil: { color: "#000", opacity: [[4.1, 0], [4.6, 1]] } },
  // ---------------- a hill, and a broken house ----------------
  { id: "ridge", act: "house", bed: "village", length: 3.6, composition: ["silhouette", "scale contrast"], mood: "dawn", fov: 36,
    eye: [[0, [4.4, 1.5, 10]], [3.6, [4, 1.6, 10.3]]], aim: [[0, [-0.6, 4.7, 18]], [3.6, [-0.4, 4.6, 18]]], veil: { color: "#000", opacity: [[0, 1], [0.7, 0, "out"]] },
    hero: { path: [[0, [0.8, 21.5]], [3.6, [0.6, 18.9], "linear"]], anim: [[0, "Walk"]] }, voice: ["morning", 0.5] },
  { id: "slip", act: "house", bed: "village", length: 2.6, still: 1.6, composition: ["leading diagonal", "scale contrast"], mood: "dawn", fov: 46,
    eye: [[0, [-6.3, 2.3, 12.4]], [2.6, [-5.4, 1.3, 10.8]]], aim: [[0, [0.7, 4.7, 18.4]], [0.6, [0.7, 4.3, 18]], [2.4, [0.5, 0.7, 11.2]]], shake: [[0.3, 0], [0.6, 0.03], [2.3, 0.05], [2.8, 0]],
    hero: { path: [[0, [0.6, 18.9]], [0.35, [0.6, 18.5], "linear"], [2.4, [0.6, 11.2]]], anim: [[0, "Walk"], [0.3, "Idle"]], face: [[0, N]], poses: [{ name: "slide", t: [[0.25, 0], [2.4, 1, "linear"]], from: 0.25 }] }, beats: [[0.2, "crack"], [0.4, "effort"], [2.3, "land"]] },
  { id: "ruin", act: "house", bed: "village", length: 4.7, composition: ["leading gaze", "rule of thirds"], mood: "dawn", fov: 42,
    eye: [[0, [-3.2, 2.5, 15]], [5.2, [-3, 2.8, 14.6]]], aim: [[0, [0.3, 0.1, 9.4]], [1.6, [0.3, 0.3, 9]], [4.2, [0.5, 1.2, 4.6]]], focus: "hero", aperture: 0.004,
    hero: { path: [[0, [0.6, 11.2]]], anim: [[0, "Idle"]], face: [[0, N]], poses: [{ name: "getup", t: [[0.7, 0], [3.5, 1, "linear"]], to: 3.5 }], gaze: [[3.5, [0, 0]], [4.2, [0, 0.08]]] }, voice: ["ruin", 2.3], beats: [[0.3, "breath"], [1.2, "cloth"], [2.3, "effort"]] },
  { id: "door", act: "house", bed: "village", length: 3.4, composition: ["scale contrast", "leading diagonal"], mood: "dawn", fov: 38,
    eye: [[0, [-7.2, 1.2, 9.6]], [3.6, [-6.4, 1.35, 8.9]]], aim: [[0, [-0.8, 1.9, 2.4]]], focus: "hero", aperture: 0.003, door: [[0, 0.12]],
    hero: { path: [[0, [-0.2, 8.4]], [3.3, [-1.2, 4], "linear"]], anim: [[0, "Walk"], [3.3, "Idle"]], gaze: [[0.4, [0, 0.1]], [1.2, [0.4, 0.15]], [2.3, [0, 0]]] }, voice: ["door", 0.9] },
  { id: "inside", act: "house", length: 2.8, composition: ["double frame", "silhouette"], mood: "indoors", fov: 42,
    eye: [[0, [1.15, 1.4, -2.3]], [3, [0.75, 1.42, -2]]], aim: [[0, [-1.1, 1.2, 2.8]]], focus: "hero", aperture: 0.006, door: [[0.1, 0.12], [0.9, 1]], bundle: [99, 99],
    hero: { path: [[0.6, [-1.2, 4.3]], [2.2, [-1, 1.1], "linear"]], anim: [[0, "Idle"], [0.6, "Walk"], [2.2, "Idle"]], face: [[0, N]], gaze: [[1.8, [0, 0]], [2.4, [0.6, 0.2]]] }, beats: [[0.1, "creak"]], air: ["dust"] },
  { id: "pick", act: "house", length: 4.8, composition: ["shallow focus", "leading gaze", "rule of thirds"], mood: "indoors", fov: 38, third: 0.5,
    eye: [[0, [2.75, 1.42, -2.35]], [4.8, [2.45, 1.45, -2.2]]], aim: [[0, [1.6, 1.24, -0.75]], [1.7, [1.6, 1.2, -0.7]], [3.6, [1.6, 1.26, -0.5]]], focus: "hero", aperture: 0.014, bundle: [2.25, 99],
    hero: { path: [[0, [0.3, 1]], [1, [1.6, -0.14], "linear"]], anim: [[0, "Walk"], [1, "Idle"]], face: [[0.6, 2.28], [1.1, N]], gaze: [[0.6, [0, 0]], [1.1, [0, -0.2]], [1.5, [0, 0]]],
      poses: [{ name: "gather", t: [[1.1, 0], [3.6, 1, "linear"]], from: 1.1 }] }, voice: ["pick", 0.3], beats: [[2.2, "cloth"], [3.1, "cloth"]], air: ["dust"] },
  { id: "change", act: "house", length: 5.4, composition: ["repetition", "double frame"], mood: "indoors", fov: 42,
    eye: [[0, [2.2, 1.45, 2.3]], [5.4, [1.5, 1.4, 2]]], aim: [[0, [-0.9, 1.1, -1]]], focus: "hero", aperture: 0.004, bundle: [0, 3.3],
    hero: { path: [[0, [0.9, 0]], [0.65, [-0.1, -0.8], "linear"], [1.15, [-0.45, -1.75], "linear"], [1.85, [-1.95, -1.8], "linear"], [4, [-1.95, -1.8]], [4.7, [-0.45, -1.75], "linear"], [5.4, [0, -0.4], "linear"]], anim: [[0, "Walk"], [1.85, "Idle"], [4, "Walk"]],
      poses: [{ name: "carry", t: [[0, 0]], to: 2 }], gaze: [[1.9, [0, 0]], [2.2, [0, -0.35]], [3.6, [0, -0.35]], [4, [0, 0]]], dressed: 3.3 }, voice: ["change", 1.4], beats: [[2, "cloth"], [2.7, "cloth"], [3.3, "cloth"]], air: ["dust"] },
  { id: "sword", act: "house", length: 5, composition: ["leading gaze", "rule of thirds"], mood: "indoors", fov: 40, third: 0.3,
    eye: [[0, [2.3, 1.4, -2.3]], [5, [2, 1.42, -2.42]]], aim: [[0, [0.45, 1.15, -2.05]], [2.2, [0.45, 1.2, -2.05]], [3, [0.5, 1.28, -2]]], focus: "hero", aperture: 0.008, sword: [1.86, 99],
    hero: { path: [[0, [0.4, -0.5]], [0.7, [0.582, -1.885], "linear"]], anim: [[0, "Walk"], [0.7, "Idle"]], face: [[0, N], [2.1, N], [2.9, N - 0.5]], gaze: [[0.4, [0, 0]], [0.8, [0, -0.2]], [1.2, [0, 0]]], dressed: 0,
      poses: [{ name: "take", t: [[1, 0], [4.9, 1, "linear"]], from: 0.9 }] }, voice: ["sword", 0.4], beats: [[1.8, "wood"]], air: ["dust"] },
  { id: "sheathe", act: "house", length: 2.6, composition: ["leading diagonal", "rule of thirds"], mood: "indoors", fov: 34,
    eye: [[0, [-0.25, 1.8, 0.1]], [2.6, [-0.05, 1.7, 0.2]]], aim: [[0, [0.6, 1.4, -1.9]]], focus: "hero", aperture: 0.01, sword: [0, 1.75],
    hero: { path: [[0, [0.582, -1.885]]], anim: [[0, "Idle"]], face: [[0, N - 0.2]], dressed: 0, poses: [{ name: "sheathe", t: [[0.1, 0], [2.1, 1, "linear"]], to: 2.1 }] }, beats: [[0.8, "sheathe"]], air: ["dust"] },
  { id: "hero", act: "house", length: 3.1, composition: ["shallow focus", "rule of thirds"], mood: "indoors", fov: 27, third: -0.9,
    eye: [[0, [1.5, 1.05, 2.3]], [3.2, [1.35, 1.5, 2.1]]], aim: [[0, [0, 1.1, -0.5]], [2.4, [0, 1.45, -0.5]]], focus: "hero", aperture: 0.02,
    hero: { path: [[0, [0, -0.5]]], anim: [[0, "Idle"]], face: [[0, 0.5]], gaze: [[0, [0, -0.4]], [0.5, [0, -0.35]], [1, [0, 0.05]]], dressed: 0 }, voice: ["ready", 0.6], air: ["dust"] },
  // ---------------- out of the house and along the path to the town ----------------
  { id: "leave", act: "house", bed: "village", length: 4.2, composition: ["double frame", "leading diagonal"], mood: "dawn", fov: 38,
    eye: [[0, [-4.4, 1.3, 7.6]], [4.2, [-3.2, 1.5, 9]]], aim: [[0, [-1.1, 1.3, 3]], [1.2, [-1.1, 1.3, 3.4]], [4.2, [2, 1.25, 5.8]]], focus: "hero", aperture: 0.003,
    hero: { path: [[0, [-1.2, 0.9]], [2.2, [-1.1, 4], "linear"], [3, [-0.4, 5], "linear"], [4.2, [1.2, 5.9], "linear"]], anim: [[0, "Walk"]], gaze: [[1.4, [0, 0]], [2.2, [0.5, 0.1]], [3.6, [0, 0]]], dressed: 0 } },
  { id: "path", act: "house", bed: "village", length: 4.6, composition: ["leading diagonal", "scale contrast", "rule of thirds"], mood: "forenoon", fov: 40, follow: true,
    eye: [[0, [-4.4, 1.9, 1.6]], [4.6, [-5, 2.2, 1.3]]], aim: [[0, [10, 1.5, 0]], [4.6, [12, 1.7, 0]]], focus: "hero", aperture: 0.001,
    hero: { path: [[0, [6, 6.79]], [2.3, [9.2, 7.2], "linear"], [4.6, [12.4, 7.52], "linear"]], anim: [[0, "Walk"]], gaze: [[1, [0, 0]], [2, [0, 0.12]]], dressed: 0 }, voice: ["market", 0.8] },
  { id: "meadow", act: "house", bed: "village", length: 3.4, composition: ["shallow focus", "rule of thirds"], mood: "forenoon", fov: 30, follow: true, third: 0.8,
    eye: [[0, [5.6, 1.35, 1.9]], [3.4, [5, 1.5, 1.6]]], aim: [[0, [0, 1.25, 0]]], focus: "hero", aperture: 0.01,
    hero: { path: [[0, [16.5, 7.7]], [3.4, [21.2, 7.55], "linear"]], anim: [[0, "Walk"]], gaze: [[0.6, [0, 0]], [1.4, [-0.4, 0.05]], [2.6, [0, 0.05]]], dressed: 0 } },
  // ---------------- a market, like the one at home ----------------
  { id: "gate", act: "market", length: 4.2, composition: ["double frame", "scale contrast"], mood: "forenoon", fov: 36, third: -0.5,
    eye: [[0, [0.1, 1.45, 15.6]], [4.2, [-0.1, 1.5, 15]]], aim: [[0, [-1.4, 1.5, 24]]], focus: "hero", aperture: 0.004,
    hero: { path: [[0, [-1.6, 27]], [4.2, [-0.9, 21], "linear"]], anim: [[0, "Walk"]], gaze: [[1, [0, 0]], [1.8, [0.4, 0.05]], [3, [-0.4, 0.05]]], dressed: 0 } },
  { id: "market", act: "market", length: 3.9, composition: ["repetition", "leading diagonal"], mood: "forenoon", fov: 40,
    eye: [[0, [1.5, 3.3, 17.4]], [4.2, [1.1, 2.4, 14.6]]], aim: [[0, [-0.2, 1.7, -4]]], focus: "hero", aperture: 0.002,
    hero: { path: [[0, [-0.5, 12]], [4.2, [-0.3, 6.2], "linear"]], anim: [[0, "Walk"]], gaze: [[1, [0, 0]], [2, [0.5, 0.05]], [3.4, [-0.4, 0.05]]], dressed: 0 }, voice: ["gate", 0.8] },
  { id: "stalls", act: "market", length: 3, composition: ["shallow focus", "rule of thirds"], mood: "forenoon", fov: 28, follow: true, third: -1,
    eye: [[0, [1.3, 1.55, -4.6]], [3.8, [0.8, 1.5, -3.9]]], aim: [[0, [0, 1.4, 0]]], focus: "hero", aperture: 0.024,
    hero: { path: [[0, [0.2, 4.4]], [3.8, [0, -0.8], "linear"]], anim: [[0, "Walk"]], gaze: [[0.4, [0, 0]], [1, [0.6, 0]], [2, [0.6, 0]], [2.8, [-0.4, 0]]], dressed: 0 } },
  { id: "tailor", act: "market", length: 2.4, composition: ["double frame", "silhouette"], mood: "forenoon", fov: 40,
    eye: [[0, [-5.5, 1.6, -5.3]], [3.2, [-5.3, 1.55, -4.7]]], aim: [[0, [1, 1.35, -4.6]]], focus: "hero", aperture: 0.008,
    hero: { path: [[0, [-0.5, -2.2]], [3.2, [-0.6, -6.6], "linear"]], anim: [[0, "Walk"]], gaze: [[0.3, [0, 0]], [0.9, [0.8, 0]], [2.2, [0.8, 0]], [2.8, [0, 0]]], dressed: 0 } },
  { id: "through", act: "market", length: 3.4, composition: ["repetition", "leading gaze"], mood: "forenoon", fov: 34, third: 0.6,
    eye: [[0, [0.9, 1.45, -20.6]], [3.4, [0.7, 1.55, -21]]], aim: [[0, [-0.3, 1.5, -10]]], focus: "hero", aperture: 0.006,
    hero: { path: [[0, [-0.5, -10.4]], [3.4, [-0.3, -15.2], "linear"]], anim: [[0, "Walk"]], gaze: [[0.8, [0, 0]], [1.6, [0, 0.15]]], dressed: 0 } },
  // ---------------- up the road to the castle, where the game begins ----------------
  { id: "road", act: "village", length: 4, composition: ["leading diagonal", "scale contrast"], mood: "day", fov: 44, follow: true, third: 0.5,
    eye: [[0, [1.6, 1.1, 4.4]], [4, [1.3, 1.6, 4.8]]], aim: [[0, [-0.3, 2.3, -12]]], focus: "hero", aperture: 0.002,
    hero: { path: [[0, [0.3, 40]], [4, [0.2, 34.4], "linear"]], anim: [[0, "Walk"]], gaze: [[1, [0, 0]], [2, [0, 0.2]]], dressed: 0 } },
  // ends on the game's own opening camera, so the story hands over without a cut
  { id: "stand", act: "village", length: 7.6, composition: ["leading diagonal", "scale contrast"], mood: "day", fov: 52,
    eye: [[0, [3.6, 1.35, 14.4]], [1.2, [3.7, 1.45, 15.2]], [4.6, [0.756, 2.41, 17.36]]], aim: [[0, [0, 1.5, 18]], [2.4, [0.1, 1.5, 13.4]], [4.6, [0.756, 1.62, 12]]],
    hero: { path: [[0, [0, 17.9]], [4.2, [0, 12], "linear"]], anim: [[0, "Walk"], [4.2, "Idle"]], face: [[0, N]], dressed: 0 }, title: true, voice: ["title", 4.2], beats: [[2.6, "theme"]], veil: { color: "#0a0e0b", opacity: [[6.6, 0], [7.6, 1]] } },
];
export const STORY_LENGTH = SHOTS.reduce((sum, shot) => sum + shot.length, 0);
/** every spoken line on the story's own clock */
export const LINES = SHOTS.flatMap(({ voice }, i) => {
  if (!voice) return [];
  const from = SHOTS.slice(0, i).reduce((sum, shot) => sum + shot.length, 0) + voice[1], { seconds, caption } = VOICES[voice[0]];
  return [{ id: voice[0], from, to: from + seconds, caption }];
});
