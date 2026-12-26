// The skin of a face, painted per person over one shared layout: blood, melanin, shadow in the creases, lips,
// brows, stubble, freckles, scars and the marks of age. The relief and the sheen are shared by age group.
import { type CanvasTexture, Color, Vector2 } from "three";
import { PI, TAU, bump, clamp, mix, ramp } from "./avatar-geo";
import { AZ, EYE, V0, V1, browMid, browThick, faceUV, frontTheta, lids, relief, slice, slicePoint } from "./avatar-head";
import { canvasTexture, hash, sharedTexture } from "./avatar-textures";
import { faceLook, random, type FaceLook } from "./face-looks";
import { beardAt, hairline } from "./head-hair";
import { noiseTexture } from "./wind";

type XY = [number, number];
type Ctx = CanvasRenderingContext2D;
const N = 256;

/** what lies under each texel of the layout, worked out once for everybody */
interface Ground { X: Float32Array; Y: Float32Array; deg: Float32Array; hollow: Float32Array; ridge: Float32Array; blood: Float32Array; beard: Float32Array; lip: Float32Array; under: Float32Array; socket: Float32Array; mottle: Float32Array; patch: Float32Array; gold: Float32Array; form: Float32Array }
let GROUND: Ground | null = null;
function ground(): Ground {
  if (GROUND) return GROUND;
  const make = () => new Float32Array(N * N), g: Ground = { X: make(), Y: make(), deg: make(), hollow: make(), ridge: make(), blood: make(), beard: make(), lip: make(), under: make(), socket: make(), mottle: make(), patch: make(), gold: make(), form: make() },
    height = make(), { data, width: W } = noiseTexture().image as { data: Uint8Array; width: number }, STEPS = 160,
    noise = (x: number, y: number) => {
      const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, at = (a: number, b: number) => data[((((b % W) + W) % W) * W + (((a % W) + W) % W)) * 4]! / 255;
      return mix(mix(at(x0, y0), at(x0 + 1, y0), fx), mix(at(x0, y0 + 1), at(x0 + 1, y0 + 1), fx), fy);
    };
  for (let j = 0; j < N; j++) {
    const Y = V0 + (1 - (j + 0.5) / N) * (V1 - V0), s = slice(Y);
    let k = -STEPS;
    const at = (n: number): [number, number, number] => {
      const theta = (n / STEPS) * 2.4, [x, z] = slicePoint(theta, s);
      return [Math.atan2(x, z), x, theta];
    };
    let last = at(k), next = at(k + 1);
    for (let i = 0; i < N; i++) {
      const phi = ((i + 0.5) / N - 0.5) * 2 * AZ;
      while (next[0] < phi && k < STEPS - 1) {
        k++;
        last = next;
        next = at(k + 1);
      }
      const t = clamp((phi - last[0]) / (next[0] - last[0] || 1)), X = mix(last[1], next[1], t), deg = (Math.abs(mix(last[2], next[2], t)) * 180) / PI, p = j * N + i,
        ax = Math.abs(X), front = ramp(75, 50, deg);
      g.X[p] = X;
      g.Y[p] = Y;
      g.deg[p] = deg;
      height[p] = relief(X, Y) * front;
      const coarse = noise(X * 260 + 40, Y * 260 + 90), fine = noise(X * 1500 + 7, Y * 1500 + 31);
      g.mottle[p] = (coarse - 0.5) * 0.7 + (fine - 0.5) * 0.6;
      g.patch[p] = noise(X * 110 + 170, Y * 110 + 20);
      g.blood[p] = front * (
        0.85 * bump(ax - 0.045, 0.02) * bump(Y - 0.088, 0.02) * (0.6 + 0.8 * coarse) + 0.95 * bump(ax, 0.015) * bump(Y - 0.0785, 0.012) + 0.4 * bump(ax, 0.02) * bump(Y - 0.016, 0.012) +
        0.4 * bump(ax - 0.031, 0.02) * bump(Y - 0.114, 0.01) + 0.3 * bump(ax, 0.02) * bump(Y - 0.06, 0.007)) + 0.5 * bump(deg - 88, 12) * bump(Y - 0.115, 0.03);
      g.beard[p] = beardAt(deg, Y);
      g.gold[p] = front * (bump(ax, 0.05) * bump(Y - 0.17, 0.028) + 0.5 * bump(ax - 0.05, 0.025) * bump(Y - 0.055, 0.02));
      // the shade that turns the big planes: temples, hollow of the cheek, under nose, lip and jaw
      g.form[p] = 0.9 * bump(deg - 60, 13) * bump(Y - 0.15, 0.021) + 0.75 * bump(deg - 47, 13) * bump(Y - 0.066, 0.016) + 0.45 * ramp(0.014, 0.003, Y) +
        front * (0.75 * bump(ax, 0.014) * bump(Y - 0.0335, 0.0035) + 0.8 * bump(ax, 0.013) * bump(Y - 0.0665, 0.0032) - 0.55 * bump(ax - 0.049, 0.014) * bump(Y - 0.101, 0.008) - 0.3 * bump(ax, 0.03) * bump(Y - 0.158, 0.012));
      g.under[p] = front * bump(ax - 0.0285, 0.0135) * bump(Y - 0.1085, 0.0052);
      g.socket[p] = front * (bump(ax - 0.0315, 0.0185) * bump(Y - 0.1285, 0.0075) * 0.9 + 0.36 * bump(ax - 0.0175, 0.008) * bump(Y - 0.121, 0.011));
      const u = ax / 0.0262, rise = Math.max(0, 1 - u * u), up = 0.0466 + 0.0066 * rise ** 0.75 + 0.0012 * bump(ax - 0.0052, 0.004) - 0.0013 * bump(ax, 0.0022), lo = 0.0466 - 0.0095 * Math.max(0, 1 - Math.abs(u) ** 2.3) ** 0.8;
      g.lip[p] = u < 1 ? ramp(up + 0.0007, up - 0.0009, Y) * ramp(lo - 0.0014, lo + 0.0014, Y) * ramp(1, 0.86, u) : 0;
    }
  }
  // creases lie lower than their surroundings, ridges higher
  const blur = height.slice(), row = new Float32Array(N);
  for (let pass = 0; pass < 2; pass++) for (const [step, line, half] of [[1, N, 3], [N, 1, 5]] as const)
    for (let j = 0; j < N; j++) {
      let sum = 0;
      const o = j * line, at = (i: number) => blur[o + clamp(i, 0, N - 1) * step]!;
      for (let i = -half; i <= half; i++) sum += at(i);
      for (let i = 0; i < N; i++) {
        row[i] = sum / (2 * half + 1);
        sum += at(i + half + 1) - at(i - half);
      }
      for (let i = 0; i < N; i++) blur[o + i * step] = row[i]!;
    }
  for (let p = 0; p < N * N; p++) {
    const d = blur[p]! - height[p]!;
    g.hollow[p] = clamp(d / 0.0032);
    g.ridge[p] = clamp(-d / 0.004);
  }
  return (GROUND = g);
}

/** places drawn in face metres on a canvas of any size */
function easel(g: Ctx, W: number, H: number) {
  const SY = H / (V1 - V0),
    px = (X: number, Y: number): XY => {
      const [u, v] = faceUV(frontTheta(X, Y), Y);
      return [u * W, (1 - v) * H];
    },
    /** line widths are given in millimetres */
    mm = SY / 1000,
    trace = (pts: XY[], close = false) => {
      g.beginPath();
      pts.forEach(([X, Y], i) => {
        const [x, y] = px(X, Y);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      if (close) g.closePath();
    },
    /** a crease: wide and faint, then narrow and dark, fading out at both ends */
    crease = (pts: XY[], rgb: string, a: number, width: number) => {
      const line = smooth(pts), n = line.length - 1;
      g.lineCap = "butt";
      for (const [w, k] of [[width * 2.6, 0.3], [width, 0.8]] as const) {
        g.lineWidth = w * mm;
        for (let i = 0; i < n; i++) {
          g.strokeStyle = `rgba(${rgb},${a * k * Math.sin((PI * (i + 0.7)) / (n + 0.4)) ** 0.7})`;
          trace([line[i]!, line[i + 1]!]);
          g.stroke();
        }
      }
      g.lineCap = "round";
    };
  return { px, mm, trace, crease };
}
function smooth(pts: XY[], per = 4) {
  const out: XY[] = [], at = (i: number) => pts[clamp(i, 0, pts.length - 1)]!;
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < per; k++) {
    const t = k / per, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2),
      f = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
    out.push([f(0), f(1)]);
  }
  return [...out, pts[pts.length - 1]!];
}

/** the lines a face wears in: [points, how early they come, width in mm]; the same for paint and relief */
function lines(r: () => number) {
  const list: [XY[], number, number][] = [], j = (k: number) => (r() - 0.5) * 2 * k;
  for (const [y, w] of [[0.1605, 0.03], [0.1715, 0.037], [0.182, 0.033]] as const) list.push([[-1, -0.5, 0, 0.5, 1].map((t): XY => [t * w + j(0.003), y + 0.0022 * (1 - t * t) - 0.0012 * bump(t, 0.3) + j(0.0008)]), 0.1, 0.9]);
  for (const s of [-1, 1]) {
    list.push([[[s * 0.0195, 0.0775], [s * 0.0255, 0.0675], [s * 0.0305, 0.0565], [s * 0.0325, 0.049]], -0.25, 1.4]); // nose to mouth
    list.push([[[s * 0.0285, 0.0445], [s * 0.031, 0.037], [s * 0.0305, 0.029]], 0.25, 1.2]); // mouth to chin
    list.push([[[s * 0.0185, 0.1135], [s * 0.026, 0.1085], [s * 0.035, 0.108], [s * 0.043, 0.112]], -0.1, 1.1]); // bag under the eye
    list.push([[[s * 0.021, 0.107], [s * 0.029, 0.1025], [s * 0.038, 0.101]], 0.3, 1]);
    for (const [a, len] of [[0.45, 0.013], [0.02, 0.016], [-0.42, 0.014]] as const) list.push([[0, 0.5, 1].map((t): XY => [s * (0.0485 + Math.cos(a) * len * t), 0.1205 + Math.sin(a) * len * t - 0.002 * t * t + a * 0.004]), 0.05, 0.6]); // crow's feet
    list.push([[[s * 0.0055, 0.134], [s * 0.0062, 0.14], [s * 0.0048, 0.147]], 0.12, 0.8]); // frown
  }
  return list;
}

const LINEAR = Float32Array.from({ length: 4097 }, (_, i) => {
  const v = i / 4096;
  return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
});
const srgb = (v: number) => LINEAR[Math.min(4096, Math.max(0, (v * 4096) | 0))]!;
const rgbOf = (c: Color) => [c.r, c.g, c.b].map((v) => Math.round(srgb(v))).join(",");

// Faces people no longer stand near give their video memory back; the canvas stays, so one seen again just uploads again.
const RECENT = new Set<CanvasTexture>(), KEEP = 48;

/** the colour of one face, 512 texels across (1024 for the player's own); without a look, a plain face in that skin */
export function faceTexture(skinHex: string, look: FaceLook = { ...faceLook("hero", { skinHex, hairHex: "#2a1d15" }), beard: "stubble", hair: "swept", scar: 0, freckles: 0, age: 30 }, size: 512 | 1024 = 512) {
  const t = sharedTexture(`face:${look.key}:${size}`, () => {
    const face = canvasTexture(size, size, (g) => {
      g.fillStyle = skinHex;
      g.fillRect(0, 0, size, size);
      later(paint(g, size, skinHex, look), () => { face.needsUpdate = true; });
    }, false);
    return face;
  });
  t.anisotropy = 8;
  RECENT.delete(t);
  RECENT.add(t);
  if (RECENT.size > KEEP) {
    const oldest = RECENT.values().next().value!;
    RECENT.delete(oldest);
    oldest.dispose();
  }
  return t;
}

// A whole face takes 50 to 300 ms to paint. It is done in slices between frames, so nobody walking into view
// stops the game; until then the face is plain skin.
const SLICE = 4, queue: { work: Generator<void>; done: () => void }[] = [];
function later(work: Generator<void>, done: () => void) {
  if (queue.push({ work, done }) === 1) requestAnimationFrame(paintOn);
}
function paintOn() {
  const until = performance.now() + SLICE;
  while (queue.length && performance.now() < until) if (queue[0]!.work.next().done) queue.shift()!.done();
  if (queue.length) requestAnimationFrame(paintOn);
}

function* paint(g: Ctx, S: number, skinHex: string, look: FaceLook): Generator<void> {
  const G = ground(), skin = new Color(skinHex), luma = 0.2126 * skin.r + 0.7152 * skin.g + 0.0722 * skin.b, fair = ramp(0.06, 0.42, luma), old = clamp((look.age - 28) / 40),
    man = look.female ? 0 : 1, hairColor = new Color(look.hairHex), browColor = new Color(look.browHex), r = random(look.seed),
    shade = look.beard === "none" ? 0.16 : look.beard === "stubble" ? 0.6 : look.beard === "moustache" ? 0.4 : 1.7, moustache = look.beard === "moustache", dye = look.beard === "short" || look.beard === "full" ? 0.75 : 0.3,
    { px, mm, trace, crease } = easel(g, S, S),
    // ---- broad colour, multiplied into the skin so it suits every complexion ----
    small = document.createElement("canvas");
  small.width = small.height = N;
  const sg = small.getContext("2d")!, img = sg.createImageData(N, N), ox = Math.floor(r() * 90);
  yield;
  for (let p = 0; p < N * N; p++) {
    if (p % (N * 16) === 0) yield;
    const Y = G.Y[p]!, q = (p + ox) % (N * N), mottle = G.mottle[q]!, patch = G.patch[q]!, hollow = G.hollow[p]!, form = G.form[p]!,
      blood = (G.blood[p]! * (0.45 + 0.75 * look.flush) + (patch - 0.45) * 0.22 + mottle * 0.12) * mix(0.5, 1, fair),
      under = G.under[p]! * (0.2 + 0.6 * old) + G.socket[p]! * 0.55, beard = man * G.beard[p]! * shade * (moustache && Math.abs(Y - 0.058) > 0.008 ? 0.4 : 1) * (0.8 + 0.5 * mottle), gold = G.gold[p]! * 0.5,
      edge = ramp(0.016, 0.001, Y) * 0.3, light = 0.94 + mottle * 0.075 + G.ridge[p]! * 0.05 - edge, spot = old * ramp(0.64, 0.72, patch) * 0.3;
    let R = skin.r * light * (1 + 0.05 * blood) * (1 - 0.26 * hollow) * (1 - 0.2 * under) * (1 + 0.03 * gold) * (1 - 0.16 * spot) * (1 - 0.17 * form),
      Gr = skin.g * light * (1 - 0.3 * blood) * (1 - 0.38 * hollow) * (1 - 0.3 * under) * (1 - 0.32 * spot) * (1 - 0.23 * form),
      B = skin.b * light * (1 - 0.32 * blood) * (1 - 0.42 * hollow) * (1 - 0.22 * under) * (1 - 0.13 * gold) * (1 - 0.42 * spot) * (1 - 0.26 * form);
    // hair under the skin greys it, and shows through where it is dense
    const grey = Math.min(0.85, beard * 0.42);
    R += (hairColor.r * dye + 0.55 * skin.g * (1 - dye) - R) * grey;
    Gr += (hairColor.g * dye + 0.52 * skin.g * (1 - dye) - Gr) * grey;
    B += (hairColor.b * dye + 0.5 * skin.g * (1 - dye) - B) * grey;
    const lip = G.lip[p]! * (0.6 + 0.4 * look.lips) * (1 - 0.3 * old);
    if (lip > 0) {
      const upper = Y > 0.0466 ? 0.84 : 1, red = mix(1.02, 0.92, fair) * upper;
      R += (skin.r * red * 0.95 - R) * lip;
      Gr += (skin.g * mix(0.66, 0.5, fair * look.lips) * upper - Gr) * lip;
      B += (skin.b * mix(0.7, 0.56, fair * look.lips) * upper - B) * lip;
    }
    // the scalp darkens before the hair begins
    const cover = look.hair === "bald" ? 0.22 : look.hair === "balding" ? 0.5 * ramp(54, 74, G.deg[p]!) : 0.8, scalp = cover * ramp(-0.003, 0.013, Y - hairline(G.deg[p]!, look.female) + mottle * 0.006);
    R += (hairColor.r * 0.45 - R) * scalp;
    Gr += (hairColor.g * 0.45 - Gr) * scalp;
    B += (hairColor.b * 0.45 - B) * scalp;
    img.data[p * 4] = srgb(R);
    img.data[p * 4 + 1] = srgb(Gr);
    img.data[p * 4 + 2] = srgb(B);
    img.data[p * 4 + 3] = 255;
  }
  sg.putImageData(img, 0, 0);
  g.imageSmoothingQuality = "high";
  g.drawImage(small, 0, 0, S, S);
  g.globalCompositeOperation = "multiply";
  g.drawImage(pores(), 0, 0, S, S);
  g.globalCompositeOperation = "source-over";
  yield;
  g.lineCap = g.lineJoin = "round";

  const deep = rgbOf(skin.clone().multiply(new Color(0.34, 0.2, 0.16))), dark = rgbOf(skin.clone().multiplyScalar(0.05)), hairRgb = rgbOf(hairColor), browRgb = rgbOf(browColor),
    both = (fn: (s: number) => void) => { fn(-1); fn(1); };

  // ---- the marks of age ----
  for (const [pts, early, width] of lines(r)) crease(pts, deep, clamp((old - early) * (look.female ? 0.38 : 0.5), 0, 0.42), width);

  yield;
  // ---- nose and mouth ----
  both((s) => {
    crease([[s * 0.0128, 0.0838], [s * 0.0176, 0.0806], [s * 0.0194, 0.0756], [s * 0.0172, 0.0706]], deep, 0.3, 1.1);
    const [x, y] = px(s * 0.0076, 0.0689);
    g.save();
    g.translate(x, y);
    g.rotate(s * 0.3);
    for (const [k, a] of [[1.5, 0.28], [1, 0.72]] as const) {
      g.fillStyle = `rgba(${dark},${a})`;
      g.beginPath();
      g.ellipse(0, 0, 2.7 * mm * k, 1.5 * mm * k, 0, 0, TAU);
      g.fill();
    }
    g.restore();
  });
  crease([[-0.0268, 0.0464], [-0.015, 0.0463], [-0.006, 0.0468], [0, 0.0461], [0.006, 0.0468], [0.015, 0.0463], [0.0268, 0.0464]], dark, 0.62, 0.75);
  crease([[-0.013, 0.0345], [0, 0.0338], [0.013, 0.0345]], deep, 0.34, 2.4);

  yield;
  // ---- freckles and moles ----
  if (look.freckles) for (let i = 0; i < 260; i++) {
    const X = (r() - 0.5) * 0.125, Y = 0.096 + (r() + r() - 1) * 0.035, [x, y] = px(X, Y);
    g.fillStyle = `rgba(${rgbOf(skin.clone().multiply(new Color(0.62, 0.42, 0.3)))},${look.freckles * (0.15 + 0.4 * r())})`;
    g.beginPath();
    g.ellipse(x, y, (0.3 + r() * 0.5) * mm * 0.7, (0.3 + r() * 0.5) * mm, 0, 0, TAU);
    g.fill();
  }
  for (let i = 0; i < 1 + r() * 3; i++) {
    const [x, y] = px((r() - 0.5) * 0.11, 0.02 + r() * 0.15);
    g.fillStyle = `rgba(${deep},0.6)`;
    g.beginPath();
    g.ellipse(x, y, 0.55 * mm, 0.75 * mm, 0, 0, TAU);
    g.fill();
  }

  yield;
  // ---- beard: single hairs in the skin, thick where one grows and barely there on a shaved man ----
  if (man) {
    const count = look.beard === "none" ? 900 : 3600;
    g.lineWidth = 0.24 * mm;
    for (const a of [0.2, 0.34]) {
      g.strokeStyle = `rgba(${look.beard === "none" ? deep : hairRgb},${look.beard === "none" ? a * 0.6 : a * 1.3})`;
      g.beginPath();
      for (let i = 0; i < count; i++) {
        const th = (r() * 2 - 1) * 1.62, Y = 0.002 + r() * 0.1;
        if (r() > beardAt((Math.abs(th) * 180) / PI, Y) || (moustache && Y < 0.052 && r() > 0.3)) continue;
        const [u, v] = faceUV(th, Y);
        g.moveTo(u * S, (1 - v) * S);
        g.lineTo(u * S + (r() - 0.5) * 0.7 * mm, (1 - v) * S + (0.5 + r() * 0.8) * mm);
      }
      g.stroke();
    }
  }

  yield;
  // ---- the first hairs of the head, thinning out over the forehead ----
  if (look.hair !== "bald") {
    g.lineWidth = 0.26 * mm;
    for (const a of [0.3, 0.55]) {
      g.strokeStyle = `rgba(${hairRgb},${a})`;
      g.beginPath();
      for (let i = 0; i < 700; i++) {
        const th = (r() * 2 - 1) * 1.45, deg = (Math.abs(th) * 180) / PI, Y = hairline(deg, look.female) - 0.0045 + r() ** 0.7 * 0.016;
        if (look.hair === "balding" && deg < 62) continue;
        const [u, v] = faceUV(th, Y), lean = Math.sign(th) * ramp(20, 60, deg) + (r() - 0.5) * 0.9;
        g.moveTo(u * S, (1 - v) * S);
        g.lineTo(u * S + lean * 3.4 * mm * 0.7, (1 - v) * S - (1.8 + r() * 3) * mm * (1 - 0.5 * ramp(40, 70, deg)));
      }
      g.stroke();
    }
  }

  yield;
  // ---- brows: a soft ground and then hair by hair ----
  both((s) => {
    const upper: XY[] = [], lower: XY[] = [];
    for (let i = 0; i <= 10; i++) {
      const q = i / 10, [bx, by] = browMid(q, look.brow), th = browThick(q, look.brow) * 0.42;
      upper.push([s * bx, by + th]);
      lower.unshift([s * bx, by - th]);
    }
    trace([...upper, ...lower], true);
    g.fillStyle = `rgba(${browRgb},0.3)`;
    g.strokeStyle = `rgba(${browRgb},0.12)`;
    g.lineWidth = 2 * mm;
    g.fill();
    g.stroke();
    g.lineWidth = 0.3 * mm;
    for (let i = 0; i < 230 * look.brow[0]; i++) {
      const q = r() ** 0.9, [bx, by] = browMid(q, look.brow), row = r() + r() - 1, Y = by + row * browThick(q, look.brow) * 0.62, a = mix(1.1, 0.05, q ** 0.6) - row * 0.5 + (r() - 0.5) * 0.4, len = 0.0052 * (1 - 0.3 * q),
        [x0, y0] = px(s * (bx - Math.cos(a) * len * 0.4), Y - Math.sin(a) * len * 0.4), [x1, y1] = px(s * (bx + Math.cos(a) * len * 0.6), Y + Math.sin(a) * len * 0.6);
      g.strokeStyle = `rgba(${browRgb},${0.25 + r() * 0.45})`;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
  });

  yield;
  // ---- scars: healed skin, paler and drawn tight, with a darker edge ----
  if (look.scar) {
    const s = look.seed & 1 ? 1 : -1, path: XY[] = look.scar === 1 ? [[s * 0.03, 0.149], [s * 0.033, 0.138], [s * 0.0345, 0.129]] : look.scar === 2 ? [[s * 0.026, 0.1], [s * 0.04, 0.085], [s * 0.05, 0.066]] : [[s * 0.012, 0.062], [s * 0.0145, 0.049], [s * 0.012, 0.03]];
    crease(path.map(([x, y]): XY => [x + 0.0009, y]), deep, 0.5, 1.6);
    crease(path, rgbOf(skin.clone().lerp(new Color(1, 0.72, 0.64), 0.35)), 0.9, 0.9);
  }

  yield;
  // ---- eyes: the fold of the lid, the lashes, the tear duct, then the opening itself ----
  const [open, cant] = look.eye, corner = (t: number) => cant * 0.0011 * t,
    up = (t: number) => lids(t).up * open + corner(t), lo = (t: number) => lids(t).lo * mix(1, open, 0.5) + corner(t);
  both((s) => {
    const run = (from: number, to: number, fn: (t: number) => number, n = 22) => Array.from({ length: n + 1 }, (_, i): XY => {
      const t = mix(from, to, i / n);
      return [s * (EYE.x + EYE.half * t), EYE.y + fn(t)];
    });
    crease(run(-0.95, 1.12, (t) => up(clamp(t, -1, 1)) + 0.0031 * (1 - 0.35 * t * t), 8), deep, 0.8, 1.1); // fold of the upper lid
    crease(run(-0.75, 0.9, (t) => lo(t) - 0.0034, 8), deep, 0.16 + 0.2 * old, 1.1);
    const stroke = (pts: XY[], rgb: string, a: number, w: number) => {
      g.strokeStyle = `rgba(${rgb},${a})`;
      g.lineWidth = w * mm;
      trace(pts);
      g.stroke();
    };
    stroke(run(-0.9, 1.05, (t) => up(Math.min(1, t)) + 0.0004), dark, look.female ? 0.85 : 0.72, look.female ? 1.3 : 1.05);
    stroke(run(0.1, 1.06, (t) => up(Math.min(1, t)) + 0.0006), dark, 0.5, 1.5);
    stroke(run(-0.1, 1, (t) => lo(t) - 0.0016), dark, look.female ? 0.34 : 0.22, 0.7);
    stroke(run(-0.88, 1, (t) => lo(t) - 0.0005), rgbOf(skin.clone().lerp(new Color(0.75, 0.42, 0.36), 0.4)), 0.85, 1.3); // the wet thickness of the lower lid
    const [x, y] = px(s * (EYE.x - EYE.half * 0.93), EYE.y - corner(1) - 0.0002);
    g.fillStyle = "rgba(168,82,74,0.9)";
    g.beginPath();
    g.ellipse(x, y, 1.6 * mm, 1.3 * mm, 0, 0, TAU);
    g.fill();
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "#000";
    trace([...run(-0.9, 1, up, 26), ...run(1, -0.9, lo, 26)], true);
    g.fill();
    g.globalCompositeOperation = "source-over";
  });
}
let PORES: HTMLCanvasElement | null = null;
/** fine grain every face shares, to be multiplied in */
function pores() {
  if (PORES) return PORES;
  const c = document.createElement("canvas"), S = 512;
  c.width = c.height = S;
  const g = c.getContext("2d")!, img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = 255 - 20 * hash(i * 1.7) ** 2 - 8 * hash(((i / 2) | 0) * 3.1 + ((i / S / 2) | 0) * 7.7);
    img.data.set([v, v * 0.985, v * 0.98, 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  return (PORES = c);
}

export interface FaceSurface { map: CanvasTexture; normalMap: CanvasTexture; normalScale: Vector2; roughnessMap: CanvasTexture; roughness: number }
/** everything the face material of one person needs. Relief and sheen come in three ages, shared by all. */
export function faceSurface(look: FaceLook, size: 512 | 1024 = 512): FaceSurface {
  const age = look.age < 36 ? 0 : look.age < 52 ? 1 : 2, S = 512, depth = [0.12, 0.5, 1][age]!;
  const normalMap = sharedTexture(`face-relief:${age}`, () => canvasTexture(S, S, (g) => {
      g.fillStyle = "#808080";
      g.fillRect(0, 0, S, S);
      const { px, mm, crease } = easel(g, S, S), r = random(5 + age);
      for (const [pts, , width] of lines(r)) crease(pts, "0,0,0", 0.5 * depth, width * 1.5);
      for (const s of [-1, 1]) {
        crease([-0.95, -0.5, 0, 0.5, 1.1].map((t): XY => [s * (EYE.x + EYE.half * t), EYE.y + lids(clamp(t, -1, 1)).up + 0.0031 * (1 - 0.35 * t * t)]), "0,0,0", 0.7, 1);
        crease([[s * 0.0128, 0.0838], [s * 0.0176, 0.0806], [s * 0.0194, 0.0756], [s * 0.0172, 0.0706]], "0,0,0", 0.55, 1.2);
      }
      g.lineWidth = 0.35 * mm;
      g.strokeStyle = "rgba(0,0,0,0.3)";
      g.beginPath();
      for (let i = 0; i < 46; i++) {
        const X = (r() - 0.5) * 0.045, up = r() > 0.4, [x, y] = px(X, up ? 0.0455 : 0.0475);
        g.moveTo(x, y);
        g.lineTo(x + X * 60 * mm * (up ? 1 : -1) * 0.4, y + (up ? 5 : -4) * mm * (0.6 + 0.4 * r()));
      }
      g.stroke();
      const img = g.getImageData(0, 0, S, S), h = new Float32Array(S * S);
      for (let i = 0; i < S * S; i++) h[i] = img.data[i * 4]! / 255 - 0.2 * hash(i * 1.7) ** 2 - 0.1 * hash(((i / 2) | 0) * 3.1 + ((i / S / 2) | 0) * 7.7);
      const at = (x: number, y: number) => h[clamp(y, 0, S - 1) * S + clamp(x, 0, S - 1)]!;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * 0.8, dy = (at(x, y + 1) - at(x, y - 1)) * 1.1, l = Math.hypot(dx, dy, 1);
        img.data.set([(-dx / l) * 127.5 + 127.5, (dy / l) * 127.5 + 127.5, (1 / l) * 127.5 + 127.5, 255], (y * S + x) * 4);
      }
      g.putImageData(img, 0, 0);
    }, false, false)),
    // the brow, nose and lips shine a little; cheeks and jaw are dry
    roughnessMap = sharedTexture("face-sheen", () => canvasTexture(N, N, (g) => {
      const G = ground(), img = g.createImageData(N, N);
      for (let p = 0; p < N * N; p++) {
        const X = Math.abs(G.X[p]!), Y = G.Y[p]!, oil = 0.8 * bump(X, 0.035) * bump(Y - 0.165, 0.02) + bump(X, 0.013) * bump(Y - 0.09, 0.02) + 0.45 * bump(X, 0.016) * bump(Y - 0.018, 0.01) + 1.2 * G.lip[p]! + 0.3 * bump(X - 0.047, 0.014) * bump(Y - 0.1, 0.01),
          v = 255 * clamp(0.9 - 0.24 * oil + G.mottle[p]! * 0.12);
        img.data.set([v, v, v, 255], p * 4);
      }
      g.putImageData(img, 0, 0);
    }, false, false));
  return { map: faceTexture(look.skinHex, look, size), normalMap, normalScale: new Vector2(0.8, 0.8), roughnessMap, roughness: 0.72 };
}
