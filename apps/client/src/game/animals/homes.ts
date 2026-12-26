// Where the land animals of the world live: the middle and the half width and depth of each home range.
import type { Home } from "./roam";

// Clear of the river (z -36 to -22), the inner plaza, Frosthaven (-56, -404), Sunhaven (-56, 404), Timberhollow (-404, 14), Stonecrest (404, 14) and Blackglass Ward (112, 512, radius 76).
export const HOMES: readonly Home[] = [
  // Cats (6): Greenvalley village lanes (z in [4, 24], x in [-18, 18]) and outer Bazaar edge.
  { kind: "cat", nth: 0, cx: -11, cz: 10, rx: 3.2, rz: 2, scale: 1 },
  { kind: "cat", nth: 1, cx: 4, cz: 17, rx: 3.8, rz: 1.8, scale: 0.96 },
  { kind: "cat", nth: 2, cx: 13, cz: 8, rx: 2.8, rz: 2.4, scale: 1.04 },
  { kind: "cat", nth: 3, cx: -5, cz: 21, rx: 3.4, rz: 1.6, scale: 0.94 },
  { kind: "cat", nth: 0, cx: -138, cz: 28, rx: 3.5, rz: 4.5, scale: 1.02 },
  { kind: "cat", nth: 1, cx: -86, cz: 42, rx: 3.2, rz: 4.2, scale: 0.98 },
  // Dogs (6): Greenvalley village lanes, Hearthside perimeter, Farmlands edge.
  { kind: "dog", nth: 0, cx: -14, cz: 16, rx: 3.6, rz: 2.2, scale: 1 },
  { kind: "dog", nth: 1, cx: 10, cz: 19, rx: 3.8, rz: 2, scale: 1.05 },
  { kind: "dog", nth: 2, cx: -88, cz: 122, rx: 5.2, rz: 4, scale: 1.02 },
  { kind: "dog", nth: 0, cx: -138, cz: 162, rx: 5.5, rz: 4.2, scale: 0.96 },
  { kind: "dog", nth: 1, cx: 88, cz: 104, rx: 5.5, rz: 4.5, scale: 1 },
  { kind: "dog", nth: 2, cx: 138, cz: 74, rx: 4.8, rz: 4.8, scale: 0.98 },
  // Deer (8): Greenvalley outer meadows and Western Woodlands (x < -195). Half are stags with antlers.
  { kind: "stag", nth: 0, cx: -215, cz: 58, rx: 10, rz: 7, scale: 1.06 },
  { kind: "doe", nth: 0, cx: -228, cz: 72, rx: 9, rz: 8, scale: 0.95 },
  { kind: "stag", nth: 0, cx: -218, cz: -72, rx: 11, rz: 8, scale: 1.08 },
  { kind: "doe", nth: 0, cx: -236, cz: -84, rx: 9, rz: 7, scale: 0.94 },
  { kind: "stag", nth: 0, cx: -68, cz: -66, rx: 9, rz: 7, scale: 1.05 },
  { kind: "doe", nth: 0, cx: -54, cz: -74, rx: 8, rz: 6, scale: 0.96 },
  { kind: "stag", nth: 0, cx: 68, cz: -62, rx: 9, rz: 7, scale: 1.04 },
  { kind: "doe", nth: 0, cx: 62, cz: 46, rx: 8, rz: 6, scale: 0.95 },
  // Wolves (6): Western Woodlands (x < -215) and northern frost edge (z < -230).
  { kind: "wolf", nth: 0, cx: -248, cz: 112, rx: 12, rz: 9, scale: 1.02 },
  { kind: "wolf", nth: 1, cx: -268, cz: 98, rx: 11, rz: 8, scale: 0.96 },
  { kind: "wolf", nth: 2, cx: -255, cz: -120, rx: 12, rz: 9, scale: 1.05 },
  { kind: "wolf", nth: 0, cx: -282, cz: -135, rx: 11, rz: 8, scale: 0.98 },
  { kind: "wolf", nth: 1, cx: -88, cz: -255, rx: 13, rz: 8, scale: 1.04 },
  { kind: "wolf", nth: 2, cx: 76, cz: -252, rx: 12, rz: 8, scale: 1 },
  // Brown Bears (4): Western Woodlands x in [-360, -230] and Eastern Highlands x in [230, 360].
  { kind: "bear", nth: 0, cx: -292, cz: 148, rx: 10, rz: 8, scale: 1.05 },
  { kind: "bear", nth: 1, cx: -328, cz: -92, rx: 11, rz: 8, scale: 0.98 },
  { kind: "bear", nth: 0, cx: 286, cz: -145, rx: 10, rz: 8, scale: 1.08 },
  { kind: "bear", nth: 1, cx: 318, cz: 118, rx: 10, rz: 8, scale: 1 },
  // Lions (5): Southern Dunes (z in [250, 480]), clear of Sunhaven (-56, 404) & Blackglass Ward (112, 512, r=76).
  { kind: "lion", nth: 0, cx: -188, cz: 332, rx: 11, rz: 9, scale: 1.06 },
  { kind: "lioness", nth: 0, cx: -196, cz: 416, rx: 12, rz: 8, scale: 0.96 },
  { kind: "lion", nth: 0, cx: -128, cz: 462, rx: 11, rz: 7, scale: 1.08 },
  { kind: "lioness", nth: 0, cx: -18, cz: 306, rx: 11, rz: 8, scale: 0.95 },
  { kind: "lion", nth: 0, cx: 18, cz: 342, rx: 10, rz: 8, scale: 1.04 },
  // Polar Bears (4): Northern Snowfields (z in [-470, -250]), clear of Frosthaven (-56, -404).
  { kind: "polarBear", nth: 0, cx: -165, cz: -312, rx: 11, rz: 9, scale: 1.06 },
  { kind: "polarBear", nth: 0, cx: 138, cz: -318, rx: 12, rz: 8, scale: 1.02 },
  { kind: "polarBear", nth: 0, cx: -135, cz: -446, rx: 11, rz: 8, scale: 1.08 },
  { kind: "polarBear", nth: 0, cx: 112, cz: -442, rx: 12, rz: 8, scale: 1 },
  // Penguins (8): Two cozy waddling colonies near (-15, -310) and (85, -365).
  { kind: "penguin", nth: 0, cx: -17, cz: -308, rx: 2.2, rz: 1.8, scale: 1 },
  { kind: "penguin", nth: 0, cx: -12, cz: -312, rx: 2, rz: 2.2, scale: 0.94 },
  { kind: "penguin", nth: 0, cx: -14, cz: -305, rx: 1.9, rz: 1.9, scale: 1.04 },
  { kind: "penguin", nth: 0, cx: -20, cz: -314, rx: 2.4, rz: 1.7, scale: 0.92 },
  { kind: "penguin", nth: 0, cx: 83, cz: -363, rx: 2.3, rz: 1.8, scale: 1.02 },
  { kind: "penguin", nth: 0, cx: 88, cz: -367, rx: 2.1, rz: 2.1, scale: 0.95 },
  { kind: "penguin", nth: 0, cx: 86, cz: -360, rx: 1.8, rz: 2, scale: 1 },
  { kind: "penguin", nth: 0, cx: 80, cz: -369, rx: 2.4, rz: 1.9, scale: 0.93 },
  // Foxes (4): 2 red foxes in Western Woodlands/meadow fringes, 2 arctic white foxes in Snowfields.
  { kind: "fox", nth: 0, cx: -224, cz: 94, rx: 8, rz: 6, scale: 1 },
  { kind: "fox", nth: 0, cx: -208, cz: -66, rx: 7, rz: 6, scale: 0.96 },
  { kind: "fox", nth: 1, cx: -116, cz: -292, rx: 8, rz: 7, scale: 1 },
  { kind: "fox", nth: 1, cx: 48, cz: -282, rx: 8, rz: 6, scale: 0.97 },
  // Mountain Goats / Rams (4): Eastern Highlands (x in [240, 385]).
  { kind: "goat", nth: 0, cx: 258, cz: 92, rx: 8, rz: 7, scale: 1.02 },
  { kind: "goat", nth: 1, cx: 314, cz: 140, rx: 9, rz: 6, scale: 0.98 },
  { kind: "goat", nth: 0, cx: 280, cz: -108, rx: 8, rz: 7, scale: 1.05 },
  { kind: "goat", nth: 1, cx: 352, cz: -78, rx: 8, rz: 6, scale: 1 },
  // Camels (3): Southern Dunes near Sunhaven Oasis perimeter.
  { kind: "camel", nth: 0, cx: -90, cz: 392, rx: 6, rz: 5, scale: 1.04 },
  { kind: "bactrian", nth: 0, cx: -22, cz: 418, rx: 6, rz: 5, scale: 1 },
  { kind: "camel", nth: 0, cx: -80, cz: 430, rx: 5.5, rz: 5, scale: 0.97 },
  // Wild Rabbits (6): Golden Acre Farmlands and Greenvalley meadow edges.
  { kind: "rabbit", nth: 0, cx: 88, cz: 118, rx: 4.2, rz: 3.2, scale: 1 },
  { kind: "rabbit", nth: 1, cx: 136, cz: 98, rx: 3.8, rz: 3.6, scale: 0.95 },
  { kind: "rabbit", nth: 2, cx: 124, cz: 62, rx: 4, rz: 3, scale: 1.02 },
  { kind: "rabbit", nth: 0, cx: -48, cz: 42, rx: 4.5, rz: 3.5, scale: 0.96 },
  { kind: "rabbit", nth: 1, cx: 52, cz: 34, rx: 4.2, rz: 3.4, scale: 1 },
  { kind: "rabbit", nth: 2, cx: -58, cz: -68, rx: 4.4, rz: 3.2, scale: 0.98 },
];
