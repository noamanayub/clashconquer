// Fur: one tile of combed hair and one shader for every animal. A second pass draws the same skin a few more times, a little larger each time, so that hair stands off the outline.
import { Color, DataArrayTexture, DoubleSide, DataTexture, ImageLoader, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace, Vector2, Vector3, Vector4 } from "three";
import { TAU } from "../avatar-geo";
import { noiseTexture } from "../wind";
import { CLUMPS, FUR } from "./fur-pixels";
import { LIDS } from "./field";
import { SHAPES, type Kind } from "./shapes";

let fur: DataTexture | null = null, tufts: DataTexture | null = null;
export function setFur(pixels: Uint8Array<ArrayBuffer>, clumps: Uint8Array<ArrayBuffer>) {
  if (fur) return;
  tufts = new DataTexture(clumps, CLUMPS, CLUMPS, RGBAFormat);
  tufts.wrapS = tufts.wrapT = RepeatWrapping; tufts.magFilter = LinearFilter; tufts.minFilter = LinearMipmapLinearFilter; tufts.generateMipmaps = true; tufts.needsUpdate = true;
  fur = new DataTexture(pixels, FUR, FUR, RGBAFormat);
  fur.wrapS = fur.wrapT = RepeatWrapping;
  fur.magFilter = LinearFilter; fur.minFilter = LinearMipmapLinearFilter;
  fur.generateMipmaps = true; fur.anisotropy = 8;
  fur.needsUpdate = true;
}

/** Real fur, cut from photographs (textures/fur/CREDITS.md): one square under the other in one strip. `mean` is its colour, `wide` how many metres of animal one square shows. */
const PHOTOS = {
  wolf: { mean: "#50453f", wide: 0.4 }, dog: { mean: "#caa27c", wide: 0.21 }, cat: { mean: "#a5825d", wide: 0.09 }, deer: { mean: "#bc855f", wide: 0.5 }, bear: { mean: "#827168", wide: 0.6 }, polar: { mean: "#989690", wide: 0.25 }, lion: { mean: "#9d8975", wide: 0.22 },
  mane: { mean: "#c18e53", wide: 0.53 }, fox: { mean: "#936c5c", wide: 0.26 }, goat: { mean: "#cfdddc", wide: 0.5 }, camel: { mean: "#b2814c", wide: 0.6 }, rabbit: { mean: "#d1c7b1", wide: 0.16 }, penguin: { mean: "#394146", wide: 0.13 },
} as const;
type Photo = keyof typeof PHOTOS;
const blank = new DataArrayTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1), photos = { value: blank }, WHITE = new Color(1, 1, 1), means: { value: Color; photo: Photo }[] = [];
blank.needsUpdate = true;
let asked = false;
/** the coats are plain until the picture has come; `size` is one square's width on the graphics card */
function fetchPhotos(size: number) {
  if (asked || typeof document === "undefined") return;
  asked = true;
  new ImageLoader().load("/textures/fur/fur.webp", (image) => {
    const count = Object.keys(PHOTOS).length, canvas = document.createElement("canvas");
    canvas.width = size; canvas.height = size * count;
    const pen = canvas.getContext("2d", { willReadFrequently: true })!;
    pen.drawImage(image, 0, 0, size, size * count);
    const strip = new DataArrayTexture(new Uint8Array(pen.getImageData(0, 0, size, size * count).data.buffer), size, size, count);
    strip.colorSpace = SRGBColorSpace; strip.wrapS = strip.wrapT = RepeatWrapping; strip.magFilter = LinearFilter; strip.minFilter = LinearMipmapLinearFilter; strip.generateMipmaps = true; strip.anisotropy = 8; strip.needsUpdate = true;
    photos.value = strip;
    for (const m of means) m.value.set(PHOTOS[m.photo].mean);
  });
}

/** Hair is coloured by two pigments: how much there is of the black one and of the red one, and what share of the hairs has none. */
export type Hue = string | readonly [black: number, red: number, white: number];
const BLACK = [0.419, 0.697, 1.37] as const, RED = [0.1, 0.42, 1.9] as const;
export function hue(h: Hue) {
  if (typeof h === "string") return new Color(h);
  const [r, g, b] = [0, 1, 2].map((c) => (1 - h[2]) * Math.exp(-3 * Math.sqrt(h[0] * BLACK[c]! + h[1] * RED[c]!)) + h[2] * 0.86);
  return new Color(r, g, b);
}
export interface Coat {
  photo: Photo; /** for the dark parts, if they have hair of another kind */ other?: Photo; /** how strongly the photograph shows */ detail?: number;
  base: Hue; back: Hue; dark: Hue; pale: Hue; /** nose, pads and hooves */ bare: string; horn: string; iris: string; /** half width and half height of the pupil */ pupil: readonly [number, number];
  /** stripes, patches: how strong; and the colour they have */ marks?: readonly [stripes: number, patches: number]; mark?: Hue;
  /** how much single hairs differ from each other */ grizzle?: number; /** moves the border of the pale and of the dark parts: below 0 there is less of it */ more?: readonly [pale: number, dark: number]; /** a patch of the horn's colour on each cheek: place and size, the withers at 1 */ patch?: readonly [number, number, number, number]; /** how wide the border between two colours is */ soft?: number;
}
const round = [0.42, 0.42] as const, dog = { photo: "dog", dark: [2, 0.74, 0.014], pale: [0.02, 0.13, 0.243], bare: "#1c1717", horn: "#6b5d4d", iris: "#5a3517", pupil: round } as const;
const cat = { photo: "cat", soft: 0.2, bare: "#9a6058", horn: "#e6e2d8", pupil: [0.3, 0.66], dark: [4.93, 0, 0.012], pale: [0.03, 0, 0] } as const, wolf = { photo: "wolf", detail: 0.8, bare: "#161414", horn: "#4a4038", pupil: round, soft: 0.5, grizzle: 0.35 } as const, deer = { photo: "deer", detail: 0.75, bare: "#171313", iris: "#2a180d", pupil: [0.62, 0.36], soft: 0.5, grizzle: 0.2 } as const, rabbit = { photo: "rabbit", horn: "#444", pupil: [0.66, 0.66], soft: 0.45, detail: 1.5 } as const;
export const COATS: Record<Kind, readonly Coat[]> = {
  cat: [
    // ginger tabby, black, silver tabby, calico
    { ...cat, base: [0, 0.6, 0.047], back: [0, 0.95, 0.025], iris: "#7fa06a", marks: [0.6, 0], mark: [0, 1.84, 0.012], grizzle: 0.12 }, { ...cat, detail: 0.6, base: [0, 40, 0.012], back: [0, 40, 0.008], bare: "#3a2a2a", iris: "#a8b43a", grizzle: 0.2, more: [-0.12, 0] },
    { ...cat, detail: 0.8, base: [1.1, 0, 0.148], back: [2.27, 0, 0.079], iris: "#7f9a3e", marks: [0.95, 0], mark: [5.11, 0, 0.014], grizzle: 0.35, more: [-0.15, 0] }, { ...cat, base: [0.03, 0, 0], back: [0.03, 0, 0], iris: "#b98a2c", marks: [0, 1], mark: [0, 0.75, 0], dark: [6.94, 0, 0.013], grizzle: 0.1 },
  ],
  dog: [{ ...dog, base: [0, 0.55, 0.083], back: [0.04, 0.9, 0.039], dark: [0.28, 0.98, 0.03], grizzle: 0.12 }, { ...dog, photo: "wolf", detail: 0.8, base: [0.43, 0.74, 0.051], back: [6.36, 0, 0.025], dark: [6.71, 0, 0.02], pale: [0.08, 0.23, 0.144], grizzle: 0.25, more: [0.06, 0] }, { ...dog, base: [1.04, 1.63, 0.019], back: [1.7, 1.73, 0.011], dark: [2.71, 1.65, 0.007], pale: [0.5, 1.2, 0.038], bare: "#3a2218", iris: "#8a5a22", grizzle: 0.12, more: [-0.2, 0] }],
  doe: [{ ...deer, base: [0.31, 1.08, 0.068], back: [0.93, 1.19, 0.039], dark: [3.78, 0, 0.012], pale: [0.12, 0.24, 0.21], horn: "#9a8262" }],
  stag: [{ ...deer, base: [0.43, 1.46, 0.048], back: [1.18, 1.31, 0.028], dark: [4.15, 0, 0.01], pale: [0.23, 0.29, 0.142], horn: "#6f5a43" }],
  wolf: [{ ...wolf, base: [0.72, 0, 0.076], back: [3.26, 0, 0.05], dark: [6.97, 1.91, 0.017], pale: [0.09, 0.04, 0.029], iris: "#c08a2a" }, { ...wolf, base: [1.37, 0, 0.315], back: [3.6, 0, 0.135], dark: [0, 40, 0.048], pale: [0.09, 0, 0.462], iris: "#b7a04a" }, { ...wolf, base: [2.5, 0, 0.07], back: [7.45, 0, 0.025], dark: [0, 40, 0.01], pale: [0.83, 0, 0.131], iris: "#c9962e", more: [-0.08, 0.05] }],
  bear: [{ photo: "bear", base: [1.59, 0.67, 0.039], back: [0.92, 0.54, 0.079], dark: [3.73, 0, 0.015], pale: [0.57, 0.57, 0.088], bare: "#151111", horn: "#3a2f27", iris: "#2c1a0f", pupil: round, grizzle: 0.25, soft: 0.5 }, { photo: "bear", base: [2.65, 0, 0.013], back: [1.61, 0.64, 0.025], dark: [5.15, 0, 0.007], pale: [0.86, 0.75, 0.051], bare: "#131010", horn: "#3a2f27", iris: "#2c1a0f", pupil: round, grizzle: 0.25, soft: 0.5 }],
  polarBear: [{ photo: "polar", detail: 1.4, base: [0.09, 0.01, 0.226], back: [0.09, 0.01, 0.226], dark: [0.2, 0, 0.06], pale: [0.07, 0.01, 0.295], bare: "#171618", horn: "#2f2b28", iris: "#1f140d", pupil: round, grizzle: 0.1 }],
  lion: [{ photo: "lion", other: "mane", base: [0.09, 0.43, 0.079], back: [0.17, 0.58, 0.045], dark: [1.77, 1.18, 0.008], pale: [0.04, 0.11, 0.157], bare: "#4b302b", horn: "#e6e2d8", iris: "#8c5f1f", pupil: [0.34, 0.34], grizzle: 0.15, soft: 0.5 }],
  lioness: [{ photo: "lion", detail: 1.3, base: [0.11, 0.34, 0.101], back: [0.18, 0.4, 0.036], dark: [3.11, 2.71, 0.012], pale: [0.04, 0.06, 0.129], bare: "#4b302b", horn: "#e6e2d8", iris: "#8c5f1f", pupil: [0.34, 0.34], grizzle: 0.12, soft: 0.5 }],
  fox: [{ photo: "fox", soft: 0.26, base: [0, 1.15, 0.018], back: [0.6, 1.58, 0.044], dark: [6.7, 0.65, 0.011], pale: [0.06, 0.14, 0.562], bare: "#141111", horn: "#3a322c", iris: "#8a5716", pupil: [0.24, 0.58], grizzle: 0.2 }, { photo: "polar", soft: 0.3, base: [0.11, 0.01, 0.632], back: [0.22, 0, 0.599], dark: [0.48, 0, 0.549], pale: [0.05, 0.01, 0.714], bare: "#1b1919", horn: "#4a443f", iris: "#a8762a", pupil: [0.24, 0.58], grizzle: 0.1 }],
  goat: [{ photo: "goat", detail: 2, base: [0.1, 0.01, 0.211], back: [0.16, 0, 0.147], dark: [0.47, 0.73, 0.069], pale: [0.03, 0, 0.235], bare: "#27201d", horn: "#7b6048", iris: "#b9862f", pupil: [0.72, 0.24], grizzle: 0.15, more: [0, -0.1] }, { photo: "goat", detail: 2, base: [1.14, 0, 0.094], back: [1.95, 0, 0.052], dark: [5.11, 0, 0.014], pale: [0.27, 0, 0.173], bare: "#1c1715", horn: "#5d4f40", iris: "#b9862f", pupil: [0.72, 0.24], grizzle: 0.25 }],
  camel: [{ photo: "camel", base: [0.09, 0.7, 0.064], back: [0.17, 0.9, 0.045], dark: [1.14, 1.08, 0.018], pale: [0.05, 0.31, 0.133], bare: "#4a3a30", horn: "#6b5d4d", iris: "#33200f", pupil: [0.62, 0.38], grizzle: 0.12, soft: 0.5 }],
  bactrian: [{ photo: "camel", base: [0.41, 1.09, 0.034], back: [0.66, 1.37, 0.024], dark: [2.3, 0.44, 0.003], pale: [0.16, 0.5, 0.077], bare: "#3f3128", horn: "#6b5d4d", iris: "#33200f", pupil: [0.62, 0.38], grizzle: 0.2, soft: 0.5 }],
  rabbit: [{ ...rabbit, base: [0.59, 0.09, 0.059], back: [1.25, 0, 0.042], dark: [4.73, 0, 0.012], pale: [0.06, 0, 0], bare: "#6b4a42", iris: "#2a180d", grizzle: 0.45 }, { ...rabbit, base: [2.32, 0, 0.258], back: [3.63, 0, 0.154], dark: [6.47, 0, 0.034], pale: [0.28, 0, 0.592], bare: "#5b4542", iris: "#23160e", grizzle: 0.35 }, { ...rabbit, base: [0.1, 0.01, 0], back: [0.17, 0.01, 0], dark: [1.29, 0, 0.051], pale: [0.05, 0.01, 0.238], bare: "#8a5d55", iris: "#2a180d", grizzle: 0.2 }],
  penguin: [{ photo: "penguin", detail: 0.4, soft: 0.1, patch: [0.06, 0.875, -0.01, 0.042], base: "#3f474e", back: "#343b43", dark: [40, 40, 0.008], pale: [0.1, 0.01, 0.717], bare: "#17171a", horn: "#dc861d", iris: "#4a2c17", pupil: [0.45, 0.45], grizzle: 0.1 }],
};

const VARYINGS = "varying vec4 vFur;\nvarying vec4 vTone;\nvarying vec4 vCoat;\nvarying float vOpen, vAway, vSelf;\nvarying vec3 vRest, vLie;\n#ifdef SHELL\nvarying float vLayer;\n#endif\n";
/** how many times the skin is drawn again for loose hair; the same for all, so that nothing has to be compiled anew */
export const LAYERS = { low: 0, medium: 5, high: 7 } as const;
export const layerCount = { value: 7 };
/** stretches the distances below: 1 at high quality */
export const reach = { value: 1 };
export const hairs = new Set<{ instanceCount: number }>();
export function setLayers(n: number) { fetchPhotos(n === LAYERS.high ? 512 : 256); layerCount.value = n; reach.value = n === LAYERS.high ? 1 : 0.75; for (const g of hairs) g.instanceCount = n; }

/** metres: loose hair ends at the first, the simple skin has taken over at the second, and mixes in from `BLEND` before it */
export const HAIRY = 9, NEAR = 20, BLEND = 1.6;
export const bigness = (kind: Kind) => Math.max(0.55, Math.min(1.3, SHAPES[kind].size));

type Pass = "skin" | "far" | "shell" | "strand";
const coats = new Map<string, Record<Pass, MeshStandardMaterial>>();
/** skin, simple skin, loose hair and long strands of one look; everybody of that look shares them */
export function coatOf(kind: Kind, nth: number) {
  const list = COATS[kind], key = `${kind}-${nth % list.length}`, coat = list[nth % list.length]!;
  let made = coats.get(key);
  if (!made) coats.set(key, (made = { skin: material(kind, coat, "skin"), far: material(kind, coat, "far"), shell: material(kind, coat, "shell"), strand: material(kind, coat, "strand") }));
  return made;
}
function material(kind: Kind, coat: Coat, pass: Pass) {
  const m = new MeshStandardMaterial({ roughness: 0.82, normalMap: fur, normalScale: new Vector2(1, 1) }), c = (h: Hue) => ({ value: hue(h) }), { size, hair, tiles, trunk, fore, head } = SHAPES[kind], names = Object.keys(PHOTOS), first = PHOTOS[coat.photo], mean = (photo: Photo) => { const m = { value: (photos.value === blank ? WHITE : new Color(PHOTOS[photo].mean)).clone(), photo }; means.push(m); return m; }, girth = trunk[trunk.length >> 1]!;
  // from tiles round the body to metres of photograph; along the body the tiles are longer by 0.62
  const metres = (r: number, n: number) => (TAU * r * size) / n / first.wide;
  const own = { uBase: c(coat.base), uBack: c(coat.back), uDark: c(coat.dark), uPale: c(coat.pale), uBare: c(coat.bare), uHorn: c(coat.horn), uIris: c(coat.iris), uMark: c(coat.mark ?? coat.dark), uPupil: { value: new Vector2(...coat.pupil) }, uMarks: { value: new Vector3(...(coat.marks ?? [0, 0]), coat.grizzle ?? 0.3) }, uPhotos: photos, uMean: mean(coat.photo), uMean2: mean(coat.other ?? coat.photo), uPhoto: { value: new Vector3(names.indexOf(coat.photo), names.indexOf(coat.other ?? coat.photo), coat.detail ?? 1) }, uScale: { value: new Vector2(metres((girth[2] + girth[3]) / 2, tiles[0]), metres(fore.r[1], tiles[1])) }, uMore: { value: new Vector2(...(coat.more ?? [0, 0])) }, uPatch: { value: new Vector4(...(coat.patch ?? [0, 0, 0, 0])) }, uSlit: { value: new Vector4(...head.eye.slit, ...LIDS) }, uSoft: { value: coat.soft ?? 0.34 }, uLong: { value: hair * size }, uTall: { value: 1 / size }, uTiles: { value: tiles[0] }, uLayers: layerCount, uReach: reach, uFade: { value: new Vector4(NEAR * bigness(kind), HAIRY * bigness(kind), BLEND * bigness(kind), pass === "far" ? 1 : 0) }, uNoise: { value: noiseTexture() }, uTufts: { value: tufts } };
  if (pass === "shell" || pass === "strand") m.defines = { ...m.defines, SHELL: "" };
  if (pass === "shell") { m.polygonOffset = true; m.polygonOffsetFactor = -0.5; }
  if (pass === "strand") { m.defines = { ...m.defines, STRAND: "" }; m.side = DoubleSide; }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 aFur;\nattribute vec4 aTone;\nattribute vec4 aCoat;\nattribute vec4 aFlow;\nuniform float uLong, uLayers;\n${VARYINGS}`)
      .replace("#include <skinnormal_vertex>", `#include <skinnormal_vertex>
        // the way the hair lies; for an eye, the way it looks
        vLie = aFlow.xyz;
        #ifdef USE_SKINNING
          vLie = (skinMatrix * vec4(vLie, 0.0)).xyz;
        #endif
        vLie = normalMatrix * vLie;
        // no two animals are quite the same size: that gives each a coat a little darker or paler
        vSelf = sin(length(modelMatrix[0].xyz) * 97.0);
        vAway = length(modelViewMatrix[3].xyz);`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vFur = aFur; vTone = aTone; vCoat = aCoat; vOpen = aFlow.w; vRest = position;
        #ifdef STRAND
          vLayer = aCoat.w; vCoat.w = 0.0;
        #elif defined(SHELL)
          vLayer = (float(gl_InstanceID) + 1.0) / uLayers;
          // hair rises, then bends over the way it lies
          transformed += (normal * vLayer * 0.75 + aFlow.xyz * vLayer * vLayer * 1.1 + vec3(0.0, -0.35, 0.0) * vLayer * vLayer) * uLong * aCoat.x;
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${VARYINGS}uniform vec3 uBase, uBack, uDark, uPale, uBare, uHorn, uIris, uMark;\nuniform vec2 uPupil, uMore;\nuniform vec4 uPatch, uFade, uSlit;\nuniform vec3 uMarks, uMean, uMean2, uPhoto;\nuniform vec2 uScale;\nuniform sampler2DArray uPhotos;\nuniform float uTall, uTiles, uSoft, uLayers, uReach;\nuniform sampler2D uNoise, uTufts;`)
      .replace("#include <color_fragment>", `
        // the full and the simple skin change places dot by dot
        float dice = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), gone = smoothstep(uFade.x * uReach - uFade.z, uFade.x * uReach, vAway), bald = uLayers < 0.5 ? 1.0 : smoothstep(0.6, 1.0, vAway / (uFade.y * uReach));
        #ifndef SHELL
          if (uFade.w > 0.5 ? dice >= gone : dice < gone) discard;
        #endif
        bool onLeg = vCoat.y > 0.5;
        vec2 lane = onLeg ? vFur.zw : vFur.xy;
        vec4 across = vec4(dFdx(lane), dFdy(lane));
        // the tips of one tuft draw together; the longer the hair, the more
        vec4 tuft = textureGrad(uTufts, lane, across.xy, across.zw);
        float tufty = smoothstep(0.25, 0.8, vCoat.x);
        #ifdef SHELL
          vec2 lean = (0.5 - tuft.xy) * vec2(0.55, 0.2) * tufty * vLayer * vLayer;
        #else
          const vec2 lean = vec2(0.0);
        #endif
        vec4 hairA = textureGrad(normalMap, vFur.xy + lean, dFdx(vFur.xy), dFdy(vFur.xy)), hairB = textureGrad(normalMap, vFur.zw + lean, dFdx(vFur.zw), dFdy(vFur.zw)), hair = mix(hairA, hairB, vCoat.y);
        float isEye = step(0.5, vCoat.w), isHorn = smoothstep(0.42, 0.58, vCoat.z) * (1.0 - isEye), smoothSkin = clamp(max(vTone.w * 1.2, max(isHorn, isEye)), 0.0, 1.0), furry = 1.0 - smoothSkin;
        #ifdef SHELL
          // each strand ends at a height of its own, and each tuft too; far off they grow thin
          if (vCoat.x < 0.05 || hair.b * mix(1.0, 0.8 + 0.4 * tuft.b, tufty) < 0.3 + 0.62 * vLayer + 0.7 * bald || smoothSkin > 0.5) discard;
        #endif
        vec3 spot = vRest * uTall;
        vec4 cloud = texture2D(uNoise, spot.zy * 0.55 + spot.x * 0.35), fine = texture2D(uNoise, spot.zy * 2.3 + spot.x * 1.7);
        // a border between two colours runs between strands, never across them
        float ragged = (hair.a - 0.5) * 0.36 + (cloud.r - 0.5) * 0.3 + (fine.r - 0.5) * 0.14, body = 1.0 - vCoat.y;
        vec3 skin = mix(uBase, uBack, smoothstep(0.3, 0.7, vTone.y + ragged));
        float along = vFur.y / uTiles, down = abs(vFur.x / uTiles - 0.5) * 2.0;
        if (uMarks.x > 0.0) {
          // mackerel tabby: thin broken bars down the flanks, rings round legs and tail, lines over the brow
          float tail = smoothstep(-0.72, -0.78, spot.z), brow = smoothstep(0.62, 0.7, spot.z), way = mix(mix(spot.z * 58.0, vFur.y * 4.5, tail), abs(spot.x) * 120.0, brow);
          way = mix(way, spot.y * 62.0, step(0.5, vCoat.y)) + (cloud.g - 0.5) * 6.0 + (fine.g - 0.5) * 1.6;
          float stripe = smoothstep(0.25, 0.7, sin(way) + ragged * 1.1) * mix(smoothstep(0.92, 0.66, down + ragged * 0.4), 1.0, max(tail, vCoat.y)) * (0.45 + 0.55 * smoothstep(0.35, 0.6, fine.r + cloud.r * 0.4)), spine = smoothstep(0.1, 0.05, down + ragged * 0.1) * body * (1.0 - brow);
          skin = mix(skin, uMark, max(stripe, spine) * uMarks.x * mix(1.0, smoothstep(1.0, 1.08, spot.y), brow));
        }
        if (uMarks.y > 0.0) {
          float one = smoothstep(0.53, 0.56, cloud.g + (hair.a - 0.5) * 0.05), two = smoothstep(0.56, 0.59, texture2D(uNoise, spot.yz * 0.62 + vec2(0.37, 0.71) + spot.x * 0.4).r + (hair.a - 0.5) * 0.05);
          skin = mix(mix(skin, uMark, one * uMarks.y), uDark, two * uMarks.y);
        }
        // guard hairs: some black, some pale
        float odd = hair.a - 0.5;
        skin *= 1.0 + uMarks.z * (odd * 0.9 + (fine.g - 0.5) * 0.3);
        skin = mix(skin, uPale, uMarks.z * smoothstep(0.78, 0.95, hair.a) * 0.35);
        skin = mix(skin, uDark, smoothstep(0.5 - uSoft, 0.5 + uSoft, vTone.z + ragged * 0.8 + uMore.y) * step(0.02, vTone.z));
        skin = mix(skin, uPale * (0.93 + 0.14 * hair.a), smoothstep(0.5 - uSoft, 0.5 + uSoft, vTone.x + ragged * 0.8 + uMore.x) * step(0.02, vTone.x));
        if (uPatch.w > 0.0) { skin = mix(skin, uHorn * vec3(1.0, 1.15, 1.1), 0.9 * smoothstep(0.62, 0.79, spot.y) * smoothstep(0.0, 0.05, spot.z) * smoothstep(0.3, 0.7, vTone.x)); skin = mix(skin, uHorn, smoothstep(1.0, 0.82, length((vec3(abs(spot.x), spot.yz) - uPatch.xyz) * vec3(1.0, 0.55, 1.0)) / uPatch.w + ragged * 0.2)); }
        // bare skin shines through the thin hair inside an ear
        else skin = mix(skin, vec3(0.36, 0.17, 0.13) * (0.7 + 0.6 * hair.b), smoothstep(0.05, 0.3, vCoat.z) * (1.0 - isHorn) * 0.75);
        // the photograph over it: every strand as light or dark, as warm or cold as it is beside the others
        float second = step(0.5, vTone.z + ragged * 0.4);
        vec2 there = (lane + lean) * (onLeg ? uScale.y : uScale.x);
        across *= onLeg ? uScale.y : uScale.x;
        const vec2 LONG = vec2(1.0, 1.61);
        vec3 strand = textureGrad(uPhotos, vec3(there * LONG, mix(uPhoto.x, uPhoto.y, second)), across.xy * LONG, across.zw * LONG).rgb / mix(uMean, uMean2, second);
        skin *= mix(vec3(1.0), clamp(1.0 + (strand - 1.0) * uPhoto.z, 0.12, 2.6), furry);
        // deep between the strands it is dark, and folds and hollows see little sky
        #ifdef SHELL
          float shade = mix(0.62, 1.06, vLayer) * (0.8 + 0.3 * hair.b) * mix(1.0, 0.8 + 0.4 * tuft.b, tufty), pigment = 1.2 - 0.32 * vLayer;
        #else
          float shade = mix(0.68, 0.76, bald) + 0.4 * hair.b, pigment = mix(1.14, 1.0, bald);
          shade *= 1.0 - 0.3 * tufty * smoothstep(0.35, 0.6, tuft.a);
        #endif
        skin *= mix(1.0, shade, furry) * (0.9 + 0.2 * cloud.b);
        // more pigment at the root than at the tip, and more in one animal than in the next
        skin = mix(skin, pow(max(skin, vec3(1e-4)), vec3(pigment * (1.0 + 0.1 * vSelf))), furry);
        skin = mix(skin, uBare * (0.75 + 0.5 * fine.r), smoothstep(0.35, 0.65, vTone.w));
        skin = mix(skin, uHorn * (0.8 + 0.4 * fine.r), isHorn);
        // dark wet rims round the eyes
        skin = mix(skin, vec3(0.016, 0.011, 0.009), 0.72 * smoothstep(0.15, 0.36, vCoat.w));
        float gloss = 0.0;
        if (isEye > 0.5) {
          // The iris lies flat behind a clear dome. The ray of sight is bent where it enters, so the pupil seems to float and follows the viewer.
          vec3 dome = normalize(vNormal), ahead = normalize(vLie), sight = normalize(vViewPosition);
          float tall = dot(dome, ahead);
          vec3 sideways = dome - ahead * tall;
          float off = max(1e-3, length(sideways));
          vec3 one = sideways / off, two = cross(ahead, one) * sign(vRest.x), ray = refract(-sight, dome, 0.727), shift = ray * max(0.0, tall - 0.6) / max(0.25, -dot(ray, ahead));
          vec2 way = vFur.xy / max(1e-3, length(vFur.xy)), disc = (vFur.xy + way * dot(shift, one) + vec2(-way.y, way.x) * dot(shift, two)) / 0.92;
          float ring = length(disc), turn = atan(disc.y, disc.x), hole = length(disc / uPupil), fibre = 0.5 + 0.5 * sin(turn * 41.0 + sin(turn * 13.0) * 2.5 + ring * 5.0);
          skin = uIris * mix(0.75, 1.25, fibre * smoothstep(0.2, 0.6, ring)) * mix(1.12, 0.7, smoothstep(0.3, 0.85, ring));
          skin = mix(skin, uIris * vec3(1.25, 0.95, 0.7), 0.4 * smoothstep(1.7, 1.1, hole));
          // a dark ring where the iris ends, a little brownish white behind it
          skin *= mix(1.0, 0.12, smoothstep(0.76, 0.93, ring));
          skin = mix(skin, vec3(0.2, 0.13, 0.09), smoothstep(1.0, 1.08, ring) * 0.6);
          skin = mix(vec3(0.004), skin, smoothstep(0.92, 1.08, hole));
          // the upper lid throws its shade on it
          vec2 slit = vFur.xy / uSlit.xy;
          float lid = abs(slit.y) / max(0.02, (1.0 - slit.x * slit.x) * (slit.y > 0.0 ? uSlit.z : uSlit.w));
          skin *= mix(1.0, 0.3, smoothstep(0.35, 1.0, slit.y / max(0.02, (1.0 - slit.x * slit.x) * uSlit.z)));
          skin = mix(skin, vec3(0.01, 0.008, 0.007), max(smoothstep(0.9, 0.99, length(vFur.xy)), smoothstep(0.86, 0.97, lid)));
          gloss = 1.0;
        }
        diffuseColor.rgb = skin * (0.3 + 0.7 * vOpen);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.42, smoothstep(0.4, 0.8, vTone.w)); roughnessFactor = mix(roughnessFactor, 0.55, isHorn); roughnessFactor = mix(roughnessFactor, 0.07, gloss);")
      .replace("#include <normal_fragment_maps>", `
        vec2 lay = (hair.xy * 2.0 - 1.0) * furry * (0.35 + 0.65 * vCoat.x) * 1.15;
        normal = normalize(getTangentFrame(-vViewPosition, normal, vCoat.y > 0.5 ? vFur.zw : vFur.xy) * vec3(lay, 1.0));`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= 0.45 + 0.55 * vOpen;
        vec3 fallen = reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(0.002));
        #if NUM_DIR_LIGHTS > 0
          // Hair shines across its length, in two bands: one white from its surface, one coloured that has been inside.
          vec3 lie = normalize(vLie + normal * (hair.a - 0.5) * 0.5), halfway = normalize(directionalLights[0].direction + geometryViewDir);
          float shine = 1.0 - pow2(dot(lie, halfway)), inner = 1.0 - pow2(dot(normalize(lie - normal * 0.22), halfway));
          reflectedLight.directSpecular = mix(reflectedLight.directSpecular, fallen * (0.05 * pow(shine, 38.0) + 0.42 * diffuseColor.rgb * pow(inner, 9.0)) * hair.b, furry);
        #endif
        if (gloss > 0.5) {
          // one wet light, always high up
          vec3 lit = fallen + reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.002));
          reflectedLight.directSpecular = min(lit, vec3(1.2)) * smoothstep(0.981, 0.991, dot(normalize(vNormal), vec3(0.24, 0.36, 0.901)));
        }
        reflectedLight.directSpecular *= mix(vOpen, 1.0, smoothSkin); reflectedLight.indirectSpecular *= mix(0.3, 1.0, smoothSkin) * vOpen * (1.0 - 0.6 * gloss);
        // light that gets into the fur comes out again along the outline
        float edge = pow(1.0 - clamp(dot(normalize(vNormal), geometryViewDir), 0.0, 1.0), 3.0) * furry;
        reflectedLight.indirectDiffuse *= 1.0 + 0.9 * edge; reflectedLight.directDiffuse *= 1.0 + 0.35 * edge;`);
  };
  m.customProgramCacheKey = () => `animal-${pass === "far" ? "skin" : pass}-v4`;
  return m;
}
