import { canvasTexture, hash } from "./avatar-textures";
import type { Cell } from "./furniture-kit";

// One painted sheet for the small things around a house: book spines, covers, page edges, written parchment,
// woven carpet and a plain patch for glaze and wax. One texture and one material for all of them.
const N = 1024;
// half a pixel of margin keeps neighbours out of the mip levels
const cell = (x: number, y: number, w: number, h: number): Cell => [(x + 2) / N, 1 - (y + h - 2) / N, (w - 4) / N, (h - 4) / N];
export const SPINES = 32;
export const spineCell = (i: number) => cell((i % 16) * 64, i < 16 ? 0 : 304, 64, 304);
export const COVERS = [0, 1, 2, 3].map((i) => cell(i * 128, 608, 128, 160));
export const PAGES = cell(0, 768, 256, 64), PARCHMENT = cell(0, 832, 192, 192), CHART = cell(192, 832, 192, 192), PLAIN = cell(400, 784, 32, 32);
export const CARPET = cell(512, 608, 512, 256), CARPET_END = cell(512, 864, 512, 160);

const HIDES = ["#4b2c1c", "#5c211b", "#2b3a2b", "#6f4c2d", "#2d2621", "#8b7550", "#b9a47c", "#47291f", "#2c3442", "#5f3a22", "#74331f", "#3b2b1f", "#38452f", "#a08658", "#50261f", "#3c3632"];
/** pressed straw, tiling: stalks lie every way but mostly along the bale */
export const strawTexture = () => canvasTexture(512, 512, (g) => {
  g.fillStyle = "#54452a"; g.fillRect(0, 0, 512, 512);
  const tones = ["#8a7142", "#a58a52", "#bfa468", "#d3bb80", "#75613a", "#cdb06c"];
  for (let i = 0; i < 2600; i++) {
    const x = hash(i * 3.1) * 512, y = hash(i * 5.7 + 9) * 512, a = (hash(i * 1.9 + 4) - 0.5) * (i % 4 ? 0.9 : 3), l = 26 + hash(i * 2.3) * 74, dx = Math.cos(a) * l, dy = Math.sin(a) * l;
    for (const [w, c, off] of [[5, "rgba(30,22,10,0.5)", 1.6], [3.2, tones[i % 6]!, 0]] as const) {
      g.strokeStyle = c; g.lineWidth = w;
      for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) if (x + ox + dx > -9 && x + ox < 521 + Math.abs(dx) && y + oy > -90 && y + oy < 602) { g.beginPath(); g.moveTo(x + ox, y + oy + off); g.lineTo(x + ox + dx, y + oy + dy + off); g.stroke(); }
    }
  }
});
export const bookAtlas = () => canvasTexture(N, N, (g) => {
  let n = 1;
  const r = () => hash(n++ * 1.37);
  const speck = (x: number, y: number, w: number, h: number, count: number, light: number) => {
    for (let i = 0; i < count; i++) { g.fillStyle = r() < light ? `rgba(230,205,165,${0.05 + r() * 0.1})` : `rgba(0,0,0,${0.05 + r() * 0.13})`; g.fillRect(x + r() * w, y + r() * h, 1 + r() * 2.5, 1 + r() * 2.5); }
  };
  g.fillStyle = "#2a2019"; g.fillRect(0, 0, N, N);
  for (let i = 0; i < SPINES; i++) {
    const x = (i % 16) * 64, y = i < 16 ? 0 : 304, hide = HIDES[i % 16]!, pale = "#8b7550#b9a47c#a08658".includes(hide);
    g.fillStyle = hide; g.fillRect(x, y, 64, 304);
    speck(x, y, 60, 300, 420, 0.4);
    const bands = 3 + (i % 3), gilt = `rgba(${pale ? "92,58,30" : "205,166,92"},`;
    if (i % 4 !== 1) { const top = 304 / (bands + 1) + 8; g.fillStyle = pale ? "#5c2a1e" : i % 3 ? "#1d1713" : "#66231a"; g.fillRect(x + 7, y + top, 50, 304 / (bands + 1) - 18);
      g.fillStyle = `${pale ? "rgba(214,176,104," : gilt}0.8)`; for (let k = 0; k < 3; k++) { let px = x + 12 + r() * 5; while (px < x + 50) { const pw = 2 + r() * 6; g.fillRect(px, y + top + 9 + k * 11, pw, 5); px += pw + 2; } } }
    for (let b = 1; b <= bands; b++) {
      const by = y + (304 / (bands + 1)) * b - 4;
      g.fillStyle = "rgba(255,226,180,0.2)"; g.fillRect(x, by - 4, 64, 3); g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(x, by + 5, 64, 4);
      if (i % 5 !== 2) { g.fillStyle = `${gilt}0.75)`; for (const dy of [-10, 13]) for (let px = 5; px < 58; px += 5) if (r() > 0.22) g.fillRect(x + px, by + dy, 5, 2); }
    }
    // rubbed pale at head and tail, shade where the spine turns away
    for (const [edge, h] of [[y, 14], [y + 290, 14]] as const) for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(190,155,110,${r() * 0.28})`; g.fillRect(x + r() * 62, edge + r() * h, 2 + r() * 5, 1 + r() * 3); }
    const round = g.createLinearGradient(x, 0, x + 64, 0); round.addColorStop(0, "rgba(0,0,0,0.62)"); round.addColorStop(0.25, "rgba(0,0,0,0.08)"); round.addColorStop(0.45, "rgba(255,235,205,0.1)"); round.addColorStop(0.75, "rgba(0,0,0,0.1)"); round.addColorStop(1, "rgba(0,0,0,0.66)");
    g.fillStyle = round; g.fillRect(x, y, 64, 304);
  }
  ["#4a2b1c", "#55211b", "#2c3829", "#7a5c39"].forEach((c, i) => { g.fillStyle = c; g.fillRect(i * 128, 608, 128, 160); speck(i * 128, 608, 126, 158, 900, 0.45); g.strokeStyle = "rgba(200,160,90,0.4)"; g.lineWidth = 2; g.strokeRect(i * 128 + 12, 620, 104, 136); });
  g.fillStyle = "#c9b68f"; g.fillRect(0, 768, 256, 64);
  for (let y = 768; y < 832; y += 2) { g.fillStyle = `rgba(82,58,30,${0.12 + r() * 0.35})`; g.fillRect(0, y, 256, 1); }
  speck(0, 768, 256, 64, 200, 0.2);
  for (const px of [0, 192]) {
    g.fillStyle = "#d3bf96"; g.fillRect(px, 832, 192, 192);
    const glow = g.createRadialGradient(px + 96, 928, 40, px + 96, 928, 130); glow.addColorStop(0, "rgba(120,80,35,0)"); glow.addColorStop(1, "rgba(105,66,26,0.5)");
    g.fillStyle = glow; g.fillRect(px, 832, 192, 192); speck(px, 832, 190, 190, 260, 0.3);
  }
  for (let y = 852; y < 1006; y += 9) { let x = 18 + (y === 852 ? 24 : 0); const end = 174 - (r() < 0.2 ? r() * 90 : r() * 8); while (x < end) { const w = 4 + r() * 13; g.fillStyle = `rgba(44,28,16,${0.55 + r() * 0.3})`; g.fillRect(x, y + r(), w, 2.4); x += w + 4; } }
  g.fillStyle = "#7a2418"; g.fillRect(18, 850, 18, 20);
  g.strokeStyle = "rgba(60,36,18,0.75)"; g.lineWidth = 2; // a sea chart: coast, rivers, a wind rose
  for (let k = 0; k < 5; k++) { g.beginPath(); let x = 210 + k * 30, y = 846; g.moveTo(x, y); for (let q = 0; q < 16; q++) { x += (r() - 0.48) * 26; y += 10; g.lineTo(Math.min(372, Math.max(204, x)), y); } g.stroke(); }
  g.beginPath(); for (let k = 0; k < 8; k++) { g.moveTo(338, 978); g.lineTo(338 + Math.cos(k * 0.785) * 26, 978 + Math.sin(k * 0.785) * 26); } g.stroke();
  g.fillStyle = "#ffffff"; g.fillRect(392, 776, 48, 48);
  // carpet in greys: the prop's dye colours it. The first cell repeats along the length, the second closes an end with fringe
  g.fillStyle = "#c0bbb0"; g.fillRect(512, 608, 512, 416);
  const motif = (x: number, y: number, s: number, c: string) => { g.fillStyle = c; g.beginPath(); for (let k = 0; k < 16; k++) { const a = (k / 16) * 6.283, d = s * (k % 2 ? 0.74 : 1); g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } g.fill(); };
  for (const [y0, y1] of [[608, 864], [864, 1024]] as const) {
    for (const [x, w, c] of [[512, 12, "#6b665d"], [530, 5, "#fff8e4"], [541, 34, "#837d72"], [581, 5, "#fff8e4"], [1012, 12, "#6b665d"], [1001, 5, "#fff8e4"], [961, 34, "#837d72"], [950, 5, "#fff8e4"]] as const) { g.fillStyle = c; g.fillRect(x, y0, w, y1 - y0); }
    for (let y = y0 + 16; y < y1; y += 32) for (const x of [558, 978]) { motif(x, y, 12, "#efe6cf"); motif(x, y, 6, "#5d574e"); }
  }
  for (const y of [672, 800]) for (const x of [640, 768, 896]) { motif(x, y, 44, "#a09a8d"); motif(x, y, 30, "#f0e8d2"); motif(x, y, 19, "#7b756a"); motif(x, y, 8, "#fff6de"); }
  for (const x of [704, 832]) for (const y of [608, 736, 864]) motif(x, y, 20, "#948e81");
  for (const [y, h, c] of [[900, 6, "#fff8e4"], [912, 34, "#837d72"], [952, 6, "#fff8e4"], [964, 14, "#6b665d"]] as const) { g.fillStyle = c; g.fillRect(512, y, 512, h); }
  for (let x = 530; x < 1010; x += 32) { motif(x, 929, 12, "#efe6cf"); motif(x, 929, 6, "#5d574e"); }
  g.fillStyle = "#4a443a"; g.fillRect(512, 978, 512, 46);
  for (let x = 512; x < 1024; x += 5) { g.strokeStyle = `rgba(${225 + r() * 30},${215 + r() * 25},${180 + r() * 30},1)`; g.lineWidth = 3; g.beginPath(); g.moveTo(x, 976); g.quadraticCurveTo(x + r() * 6 - 3, 1000, x + r() * 10 - 5, 1012 + r() * 10); g.stroke(); }
  for (let y = 608; y < 978; y += 3) { g.fillStyle = `rgba(0,0,0,${0.06 + r() * 0.1})`; g.fillRect(512, y, 512, 1); }
  for (let k = 0; k < 70; k++) { const x = 560 + r() * 400, y = 640 + r() * 300, s = 10 + r() * 34, w = g.createRadialGradient(x, y, 0, x, y, s), dark = r() < 0.5; w.addColorStop(0, dark ? "rgba(40,30,20,0.16)" : "rgba(235,225,205,0.2)"); w.addColorStop(1, "rgba(120,110,100,0)"); g.fillStyle = w; g.fillRect(x - s, y - s, s * 2, s * 2); }
});
