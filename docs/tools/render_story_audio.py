"""Renders every sound of the opening story to apps/client/public/audio/story.
   python render_story_audio.py <folder with the spoken lines as wav> <output folder> [voices|giant|people|big|music|beds ...]
Needs numpy, scipy and ffmpeg. Spoken lines come from Windows' built-in voices (speak_story_lines.ps1); everything else is made here."""
import subprocess, sys, zlib
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, sosfiltfilt, fftconvolve, resample_poly

SR = 44100
VOICE, OUT = Path(sys.argv[1]), Path(sys.argv[2])
ONLY = set(sys.argv[3:])
rng = np.random.default_rng(7)
db = lambda x: 10 ** (x / 20)
T = lambda s: np.arange(int(s * SR)) / SR
noise = lambda s: rng.standard_normal(int(s * SR))

def band(x, lo=None, hi=None, order=2):
    if lo and hi: sos = butter(order, [lo, hi], "bandpass", fs=SR, output="sos")
    elif lo: sos = butter(order, lo, "highpass", fs=SR, output="sos")
    else: sos = butter(order, hi, "lowpass", fs=SR, output="sos")
    return sosfilt(sos, x, axis=0)
def env(s, points):
    """straight lines through (second, level) points, softened so nothing clicks"""
    t = T(s); e = np.interp(t, *zip(*points)); k = int(0.004 * SR)
    return np.convolve(np.pad(e, k, "edge"), np.hanning(2 * k + 1) / np.hanning(2 * k + 1).sum(), "valid")[: len(t)]
def decay(s, tau, attack=0.002): t = T(s); return np.minimum(1, t / attack) * np.exp(-t / tau)
def place(length, *parts):
    out = np.zeros(int(length * SR))
    for at, x in parts:
        i = int(at * SR); n = min(len(x), len(out) - i)
        if n > 0: out[i : i + n] += x[:n]
    return out
def modes(s, partials, strike=0.001):
    """a struck object: decaying partials (frequency, level, seconds)"""
    t = T(s); return sum(a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6)) * np.exp(-t / d) for f, a, d in partials) * np.minimum(1, t / strike)
def grains(s, rate, lo, hi, tau=0.004, shape=None):
    """many tiny knocks: gravel, leaves, plastic, droplets"""
    out = np.zeros(int(s * SR)); n = rng.poisson(rate * s)
    for at in rng.uniform(0, s, n):
        d = tau * rng.uniform(0.5, 2); g = band(noise(d * 6), lo * rng.uniform(0.8, 1.2), hi * rng.uniform(0.8, 1.2)) * decay(d * 6, d, 0.0005)
        i = int(at * SR); m = min(len(g), len(out) - i); out[i : i + m] += g[:m] * rng.lognormal(0, 0.6)
    return out if shape is None else out * shape
def sweep(s, f, wobble=0.0):
    f = np.interp(T(s), *zip(*f)); drift = np.interp(T(s), np.linspace(0, s, max(3, int(s * 9))), rng.standard_normal(max(3, int(s * 9))))
    return 2 * np.pi * np.cumsum(f * (1 + wobble * drift)) / SR
def moving(x, centre, width=0.5, steps=48):
    """noise pushed through a band whose centre moves: wind and whooshes without a stepping filter"""
    n = len(x); out = np.zeros(n); hop = n // steps + 1; win = np.hanning(hop * 2)
    c = np.interp(np.arange(steps + 1) * hop / SR, *zip(*centre))
    for i in range(steps + 1):
        a, b = (i - 1) * hop, (i + 1) * hop; pre = max(0, a - 2000); seg = x[pre : min(n, b)]
        if len(seg) < 10: continue
        y = band(seg, max(20, c[i] * (1 - width)), min(20000, c[i] * (1 + width))); s0 = max(a, 0)
        out[s0 : min(n, b)] += y[s0 - pre :] * win[s0 - a : s0 - a + len(y) - (s0 - pre)]
    return out
IR = {}
def room(kind):
    """impulse responses: seconds of tail, brightness, early echoes"""
    if kind not in IR:
        tail, bright, early = {"street": (1.1, 3600, [(0.021, 0.5), (0.034, 0.4), (0.061, 0.3), (0.088, 0.2)]), "forest": (1.5, 2400, [(0.045, 0.25), (0.083, 0.2), (0.13, 0.15)]), "cliff": (2.6, 2600, [(0.19, 0.35), (0.41, 0.2)]),
            "house": (0.42, 4200, [(0.007, 0.5), (0.012, 0.45), (0.019, 0.35), (0.027, 0.25)]), "hall": (3.4, 3200, [(0.04, 0.3), (0.07, 0.3)])}[kind]
        t = T(tail * 1.3); two = []
        for _ in range(2):
            wet = band(noise(tail * 1.3), 120, bright) * np.exp(-6.9 * t / tail) + 0.5 * band(noise(tail * 1.3), 120, bright / 3) * np.exp(-4.6 * t / tail)
            wet *= np.minimum(1, t / 0.03); wet /= np.sqrt((wet ** 2).sum())
            for at, a in early: wet[int(at * SR * rng.uniform(0.95, 1.05))] += a * 0.6
            two.append(wet)
        IR[kind] = np.stack(two, 1)
    return IR[kind]
def wet(x, kind, amount, tail=1.0):
    """dry signal in the middle, stereo reverb around it"""
    ir = room(kind); x2 = x if x.ndim == 2 else np.stack([x, x], 1); pad = np.zeros((int(len(ir) * tail), 2)); dry = np.concatenate([x2, pad])
    rev = np.stack([fftconvolve(x2[:, c], ir[:, c])[: len(dry)] for c in range(2)], 1); rev = np.pad(rev, ((0, len(dry) - len(rev)), (0, 0)))
    return dry * (1 - amount * 0.4) + rev * amount
drive = lambda x, k: np.tanh(x * k) / np.tanh(k)
unit = lambda x: x / (np.abs(x).max() + 1e-9)
def trim(x, floor=-58):
    loud = np.abs(x) if x.ndim == 1 else np.abs(x).max(1); keep = np.nonzero(loud > loud.max() * db(floor))[0]; return x[max(0, keep[0] - 200) : keep[-1] + 1]
MADE = {}
def save(name, x, peak=-3.0, rate=96, loop=0.0):
    x = x - x.mean(0); x = sosfiltfilt(butter(2, 25, "highpass", fs=SR, output="sos"), x, axis=0) if not loop else x
    if not loop:
        x = trim(x); k = int(0.005 * SR); out = min(len(x) // 3, int(0.12 * SR)); ramp = np.ones(len(x)); ramp[:k] = np.linspace(0, 1, k); ramp[-out:] *= np.cos(np.linspace(0, np.pi / 2, out)) ** 2
        x = x * (ramp if x.ndim == 1 else ramp[:, None])
    x = unit(x) * db(peak); wav = OUT / f"{name}.wav"
    wavfile.write(wav, SR, (x * 32767).astype(np.int16))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", f"{rate}k", str(OUT / f"{name}.mp3")], check=True); wav.unlink(); MADE[name] = len(x) / SR

# ------------------------------------------------ voices ------------------------------------------------
def read(name):
    sr, x = wavfile.read(VOICE / f"{name}.wav"); x = trim(resample_poly(x.astype(float) / 32768, SR, sr), -45)
    # the voices end at 8 kHz: a little noise that follows the consonants gives the missing air back
    s = np.sqrt(np.convolve(band(x, 4500, 7600) ** 2, np.ones(400) / 400, "same")); return x + band(noise(len(x) / SR + 0.01)[: len(x)], 7500, 14000) * s * 0.8
def pitch(x, ratio):
    """changes pitch, keeps length"""
    a = OUT / "_a.wav"; b = OUT / "_b.wav"; wavfile.write(a, SR, (unit(x) * 30000).astype(np.int16))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(a), "-af", f"rubberband=pitch={ratio}:formant=shifted:transients=smooth", str(b)], check=True)
    _, y = wavfile.read(b); a.unlink(); b.unlink(); return y.astype(float) / 32768
def level(x, k=3.0):
    """gentle compression, so quiet words are not lost under the street"""
    e = np.sqrt(np.convolve(x ** 2, np.ones(1800) / 1800, "same")) + 1e-4; g = np.minimum(k, (0.16 / e) ** 0.45); return x * np.convolve(g, np.ones(900) / 900, "same")
def breath(s=0.5, out=False):
    f = [(0, 900), (s * 0.5, 1900), (s, 1500)] if not out else [(0, 1700), (s, 700)]
    return moving(noise(s), f, 0.6, 20) * env(s, [(0, 0), (s * (0.6 if not out else 0.15), 1), (s, 0)])
def voices():
    rooms = {"lahore": None, "street": None, "window": None, "quiet": None, "morning": None, "pick": None, "change": None, "sword": None, "market": None, "title": None,
             "blackout": "street", "redsky": "street", "taken": "street", "wake": "forest", "eyes": "forest", "chase": "forest", "gate": "street", "cliff": "cliff", "plan": "cliff", "charge": "cliff", "ruin": "forest", "door": "forest", "ready": "house"}
    # a hero who is a woman speaks with her own voice: the same lines again, in files ending with -w
    for file, name, where in [(n, n, w) for n, w in rooms.items()] + [(f"{n}-w", n, w) for n, w in rooms.items() if w]:
        x = band(level(read(file)), 75)
        if where is None:   # narrator: close, warm
            x = x + 0.35 * band(x, 110, 260) + 0.12 * band(x, 2500, 6000); save(f"voice-{file}", wet(unit(x), "house", 0.1, 0.8), -2.5, 80); continue
        if name in ("taken", "charge", "cliff", "chase"): x = drive(unit(x), 2.2); x = band(x, 160)
        if name in ("cliff", "plan", "wake", "chase"): x = np.concatenate([breath(0.42) * 0.16 * np.abs(x).max(), x, breath(0.5, True) * 0.12 * np.abs(x).max()])
        save(f"voice-{file}", wet(unit(x), where, {"street": 0.2, "forest": 0.24, "cliff": 0.2, "house": 0.24}[where]), -2.5, 80)
    x = unit(level(read("found"))); t = np.arange(len(x)) / SR   # the machine: a ring-modulated double over the plain voice
    x = band(0.7 * x + 0.5 * x * np.sin(2 * np.pi * 72 * t) + 0.4 * np.roll(pitch(x, 0.75), int(0.012 * SR))[: len(x)], 220, 6500); save("voice-found", wet(x, "hall", 0.34), -2.5, 80)
    x = unit(level(read("roar"))); low, lower = pitch(x, 0.6), pitch(x, 0.42); n = min(len(low), len(lower)); e = np.convolve(np.abs(low[:n]), np.ones(1500) / 1500, "same")
    beast = low[:n] + 0.55 * lower[:n] + 0.25 * np.roll(low[:n], 900) + 0.5 * band(low[:n], 1200, 4500); beast = drive(unit(beast), 2) + unit(growl(n / SR + 0.01, 48)[:n]) * e / e.max() * 0.28
    save("voice-roar", wet(unit(beast + 0.5 * band(beast, 50, 180)), "forest", 0.24), -2, 96)

# ------------------------------------------------ the giant ------------------------------------------------
def growl(s, f0):
    """vocal folds too big to close evenly: pulses of uneven length and strength through a huge throat"""
    out = np.zeros(int(s * SR)); at = 0.0
    while at < s - 0.05:
        f = f0 * np.interp(at, [0, s * 0.3, s], [0.8, 1.15, 0.7]) * rng.uniform(0.86, 1.14); p = noise(0.05) * decay(0.05, 0.007, 0.001) * 0.5; k = T(0.05); p += np.sin(2 * np.pi * 95 * k) * np.exp(-k / 0.012)
        i = int(at * SR); m = min(len(p), len(out) - i); out[i : i + m] += p[:m] * rng.uniform(0.5, 1.2) * (0.6 if rng.random() < 0.35 else 1); at += 1 / f
    return band(out, 60, 380) * 1.2 + band(out, 420, 760) * 0.8 + band(out, 1000, 1500) * 0.35 + band(out, 2200, 3200) * 0.12
def roar(s, f0, open_at=0.35):
    layers = 0
    for k, (r, a) in enumerate([(1, 1), (0.71, 0.9), (1.37, 0.5)]):
        ph = sweep(s, [(0, f0 * r * 0.7), (s * 0.25, f0 * r * 1.5), (s * 0.6, f0 * r * 1.25), (s, f0 * r * 0.6)], 0.05); saw = sum(np.sin(ph * h + k) / h ** 0.8 for h in range(1, 26)); layers = layers + a * saw * (1 + 0.45 * band(noise(s), None, 38) * 8)
    air = noise(s); src = layers * 0.16 + air * 0.55
    dark = band(src, 90, 420) * 1.3 + band(src, 480, 800) * 0.5; bright = band(src, 260, 760) + band(src, 900, 1500) * 0.9 + band(src, 2200, 3600) * 0.4
    m = env(s, [(0, 0), (s * open_at, 1), (s * 0.65, 0.85), (s, 0)]); return drive(unit(dark * (1 - m * 0.6) + bright * m), 2.4) * env(s, [(0, 0), (0.1, 0.6), (s * open_at, 1), (s * 0.62, 0.85), (s, 0)])
def thump(s, hi, lo, tau, k=2.0): return drive(np.sin(sweep(s, [(0, hi), (0.05, (hi + lo) / 2), (0.18, lo), (s, lo * 0.9)])) * decay(s, tau, 0.003), k)
def giant():
    save("growl", wet(unit(growl(2.0, 34)) * env(2.0, [(0, 0), (0.3, 1), (1.3, 0.9), (2, 0)]) + 0.25 * roar(2.0, 52), "forest", 0.3), -4)
    r = roar(2.7, 82); save("roar", wet(r + 0.6 * place(2.7, (0.05, roar(2.5, 55, 0.4))) + 0.4 * unit(growl(2.7, 42)) * env(2.7, [(0, 0), (0.4, 1), (2, 0.9), (2.7, 0)]), "cliff", 0.36), -1.5, 112)
    for i in range(3):
        x = place(1.0, (0, thump(0.8, 105, 34 + i * 2, 0.17, 3)), (0.004, band(noise(0.3), 60, 420) * decay(0.3, 0.05) * 1.5), (0.02, grains(0.5, 130, 900, 3800, 0.004, env(0.5, [(0, 1), (0.5, 0)])) * 0.13)); save(f"step{i}", wet(x, "forest", 0.22, 0.6), -2)

# ------------------------------------------------ people and things ------------------------------------------------
def footstep(hard, weight=1.0):
    """heel, then the roll onto the toe"""
    heel = band(noise(0.12), 140, 900) * decay(0.12, 0.011) * 1.2 + thump(0.12, 120, 62, 0.022, 1.2) * 0.55 * weight; toe = band(noise(0.09), 500, 2600) * decay(0.09, 0.013, 0.006) * 0.35
    click = modes(0.06, [(rng.uniform(900, 1300), 0.25, 0.006), (rng.uniform(1900, 2600), 0.12, 0.004)]) if hard else 0 * T(0.06)
    crush = grains(0.2, 420, 900, 5200, 0.0025, env(0.2, [(0, 0.5), (0.05, 1), (0.2, 0)])) * (0.05 if hard else 0.3)
    return place(0.34, (0, heel), (0.001, click), (rng.uniform(0.055, 0.08), toe), (0.008, crush))
def rub(s, points, lo=900, hi=5200):
    """cloth on cloth: filtered noise with an uneven hand"""
    w = np.interp(T(s), np.linspace(0, s, int(s * 34)), rng.uniform(0.35, 1, int(s * 34))); return band(noise(s), lo, hi) * w * env(s, points)
def people():
    for i in range(3):
        save(f"footstep{i}", wet(footstep(True), "street", 0.13, 0.4), -6, 64); save(f"soft{i}", wet(footstep(False), "forest", 0.08, 0.3), -7, 64); save(f"run{i}", wet(footstep(False, 1.8), "forest", 0.12, 0.3), -5, 64)
    save("breath", wet(np.concatenate([breath(0.34), 0 * T(0.05), breath(0.4, True) * 0.9, 0 * T(0.09), breath(0.32), 0 * T(0.04), breath(0.42, True) * 0.9]), "forest", 0.08, 0.3), -9, 64)
    for who in ("effort", "effort-w"): x = read(who); save(who, wet(unit(drive(unit(x), 2) + 0.2 * breath(len(x) / SR, True)[: len(x)]), "cliff", 0.18), -5, 64)
    save("cloth", wet(place(1.0, (0, rub(0.42, [(0, 0), (0.08, 1), (0.2, 0.4), (0.42, 0)])), (0.38, rub(0.5, [(0, 0), (0.05, 0.8), (0.5, 0)], 600, 3600)), (0.4, band(noise(0.12), 100, 420) * decay(0.12, 0.02) * 1.6)), "house", 0.14), -9, 64)
    save("bag", wet(place(0.8, (0, thump(0.2, 130, 70, 0.03, 1.4)), (0, band(noise(0.1), 200, 1400) * decay(0.1, 0.015)), (0.01, grains(0.6, 260, 2600, 9000, 0.0015, env(0.6, [(0, 1), (0.12, 0.5), (0.6, 0)])) * 0.35)), "street", 0.2), -6)
    save("land", wet(place(0.9, (0, thump(0.4, 110, 48, 0.06, 2)), (0, band(noise(0.2), 120, 800) * decay(0.2, 0.03) * 1.2), (0.06, grains(0.7, 380, 700, 4200, 0.003, env(0.7, [(0, 0.4), (0.12, 1), (0.7, 0)])) * 0.4)), "cliff", 0.2, 0.6), -4)
    bell = lambda f: modes(1.6, [(f, 1, 0.55), (f * 2.01, 0.5, 0.35), (f * 2.76, 0.4, 0.25), (f * 5.4, 0.18, 0.1), (f * 8.9, 0.08, 0.04)], 0.0006)
    save("door", wet(place(2.0, (0, bell(1850)), (0.13, bell(2140) * 0.7), (0.31, bell(1850) * 0.4)), "street", 0.25), -11, 80)
    # hinge: wood that sticks, slips and sticks again, then the latch
    out = np.zeros(int(1.5 * SR)); at = 0.05
    while at < 1.3: p = modes(0.05, [(430, 1, 0.008), (710, 0.7, 0.006), (1180, 0.5, 0.005), (2050, 0.25, 0.003)]) * rng.uniform(0.4, 1); i = int(at * SR); out[i : i + len(p)] += p[: len(out) - i]; at += 1 / np.interp(at, [0, 0.5, 0.9, 1.3], [38, 95, 70, 24]) * rng.uniform(0.75, 1.3)
    save("creak", wet(place(1.9, (0, out * env(1.5, [(0, 0.2), (0.4, 1), (1, 0.8), (1.5, 0)]) * 0.5), (0, modes(0.2, [(320, 1, 0.02), (900, 0.6, 0.01), (2600, 0.4, 0.006)])), (1.42, thump(0.3, 140, 80, 0.04, 1.4) * 0.8)), "house", 0.3), -8)
    scrape = lambda s, a, b: moving(noise(s), [(0, a), (s, b)], 0.35, 24)
    # a wooden sword: lifted off its forks, and slid home into leather
    peg = lambda a: modes(0.25, [(300 * a, 1, 0.024), (690 * a, 0.7, 0.014), (1420 * a, 0.35, 0.007)])
    save("wood", wet(place(1.1, (0, peg(1) * 0.7), (0.06, scrape(0.34, 1100, 2100) * grains(0.34, 300, 500, 3000, 0.003) * 1.4), (0.06, scrape(0.34, 900, 1900) * env(0.34, [(0, 0), (0.08, 0.6), (0.28, 0.8), (0.34, 0)]) * 0.35), (0.4, peg(1.25))), "house", 0.24), -8)
    save("sheathe", wet(place(1.4, (0, peg(1.4) * 0.3), (0.05, scrape(0.6, 2600, 1100) * env(0.6, [(0, 0), (0.12, 0.5), (0.52, 1), (0.6, 0)]) * 0.6), (0.64, peg(0.8) * 1.1), (0.64, thump(0.2, 130, 80, 0.03, 1.3) * 0.6)), "house", 0.2), -8)
    beat = lambda a, f: thump(0.4, f, f * 0.62, 0.07, 1.5) * a
    save("heart", band(place(0.9, (0, beat(1, 74)), (0.24, beat(0.75, 64))), None, 420), -4)

# ------------------------------------------------ sky, window, sea ------------------------------------------------
def big():
    clunk = lambda: place(0.8, (0, thump(0.3, 170, 72, 0.04, 2)), (0, modes(0.5, [(410, 0.5, 0.05), (1130, 0.4, 0.03), (2700, 0.2, 0.012)])), (0.004, band(noise(0.05), 2000, 8000) * decay(0.05, 0.006) * 0.4))
    hum = sum(np.sin(sweep(3.4, [(0, 100 * h), (1.6, 92 * h), (3.4, 30 * h)])) * a for h, a in [(1, 1), (2, 0.6), (3, 0.3), (4, 0.18), (6, 0.08)]) * env(3.4, [(0, 0), (0.15, 0.6), (1.6, 0.5), (3.4, 0)])
    save("powerdown", wet(place(4.2, (0, band(hum, None, 900) * 0.5), (0.25, clunk() * 0.6), (1.15, clunk() * 0.75), (2.05, clunk() * 0.9), (2.9, clunk())), "street", 0.36), -5)
    save("boom", wet(place(4.5, (0, thump(3.4, 72, 27, 0.9, 2.4)), (0, band(noise(3.0), 30, 210) * env(3.0, [(0, 0), (0.05, 1), (0.9, 0.5), (3, 0)]) * 1.8), (0.02, band(noise(0.8), 300, 1400) * decay(0.8, 0.12) * 0.4)), "hall", 0.4), -1.5, 112)
    def choir(s, root, spread=0.004):
        out = 0
        for r, a in [(0.5, 0.9), (1, 1), (1.5, 0.55), (2, 0.5), (3, 0.22), (4, 0.16)]:
            for _ in range(4): out = out + a * np.sin(sweep(s, [(0, root * r * rng.uniform(1 - spread, 1 + spread)), (s, root * r * rng.uniform(1 - spread, 1 + spread))], 0.0015) + rng.uniform(0, 6))
        return out / 8
    glassy = lambda s: band(sum(np.sin(sweep(s, [(0, f), (s, f * 1.01)], 0.002) + i) * env(s, [(0, 0), (s * rng.uniform(0.3, 0.7), 1), (s, 0)]) for i, f in enumerate([880, 1174, 1318, 1760, 2349, 2637])), 500)
    save("portal", wet(place(5.0, (0, choir(4.6, 73.4) * env(4.6, [(0, 0), (0.9, 1), (2.6, 0.7), (4.6, 0)])), (0, moving(noise(1.4), [(0, 180), (1.1, 1900), (1.4, 900)], 0.5) * env(1.4, [(0, 0), (1.05, 1), (1.4, 0)]) * 0.9), (1.0, thump(1.8, 88, 36, 0.5, 2.2) * 0.9), (0.9, glassy(3.6) * 0.07)), "hall", 0.42), -2.5, 112)
    s = 4.4; rise = sum(np.sin(sweep(s, [(0, f), (s, f * 2.6)], 0.002)) for f in [55, 82.4, 110, 165]) * 0.2 * env(s, [(0, 0), (s - 0.1, 1), (s, 0)])
    save("riser", wet(rise + moving(noise(s), [(0, 220), (s * 0.6, 900), (s, 5200)], 0.45) * env(s, [(0, 0), (s * 0.6, 0.35), (s - 0.08, 1.2), (s, 0)]), "hall", 0.3, 0.5), -5)
    whirl = 1 + 0.35 * np.sin(sweep(5.0, [(0, 1.1), (5, 3.0)]))
    save("pull", wet(moving(noise(5.0), [(0, 260), (1.5, 700), (2.4, 480), (4, 1500), (5, 2400)], 0.55, 90) * env(5.0, [(0, 0), (0.8, 0.6), (4.2, 1), (5, 0)]) * whirl + band(noise(5.0), 35, 140) * env(5.0, [(0, 0), (1, 1), (4.4, 1.2), (5, 0)]) * 1.6 + choir(5.0, 55) * 0.35 * env(5.0, [(0, 0), (2, 0.6), (4.6, 1), (5, 0)]), "hall", 0.28, 0.6), -4, 112)
    save("whoosh", wet(moving(noise(0.9), [(0, 300), (0.35, 1700), (0.9, 260)], 0.6, 30) * env(0.9, [(0, 0), (0.33, 1), (0.9, 0)]) + 0.5 * moving(noise(0.9), [(0, 120), (0.4, 420), (0.9, 90)], 0.6, 30) * env(0.9, [(0, 0), (0.4, 1), (0.9, 0)]), "cliff", 0.16, 0.5), -5)
    knock = lambda a: modes(0.3, [(rng.uniform(180, 320), 1, 0.03), (rng.uniform(500, 900), 0.8, 0.018), (rng.uniform(1300, 2400), 0.5, 0.008)], 0.0005) * a
    save("crack", wet(place(2.2, (0, knock(1.2)), (0.05, knock(0.8)), (0.13, knock(1)), (0.3, knock(0.5)), (0.42, knock(0.4)), (0, thump(0.9, 90, 38, 0.16, 2) * 0.8), (0.08, grains(1.8, 90, 300, 2600, 0.008, env(1.8, [(0, 1), (0.5, 0.6), (1.8, 0)])) * 0.5)), "cliff", 0.24, 0.6), -3)
    drops = grains(3.2, 330, 900, 5600, 0.004, env(3.2, [(0, 0), (0.5, 0.5), (1.1, 1), (3.2, 0)])) * 0.3; gulp = np.zeros(int(2.4 * SR))
    for at in rng.uniform(0.15, 1.9, 34): f = rng.uniform(90, 420); d = rng.uniform(0.05, 0.14); b = np.sin(sweep(d, [(0, f), (d, f * 1.9)])) * np.sin(np.linspace(0, np.pi, int(d * SR))) ** 2 * rng.uniform(0.2, 0.7); i = int(at * SR); gulp[i : i + len(b)] += b[: len(gulp) - i]
    save("splash", wet(place(4.2, (0, thump(0.9, 120, 32, 0.2, 2.6) * 1.1), (0, band(noise(2.6), 250, 7000, 1) * env(2.6, [(0, 0), (0.02, 1), (0.25, 0.55), (1, 0.22), (2.6, 0)]) * 1.1), (0.1, gulp * 0.6), (0.2, drops), (0.7, moving(noise(3.0), [(0, 900), (1.2, 600), (3, 400)], 0.7) * env(3.0, [(0, 0), (0.8, 0.45), (3, 0)]))), "cliff", 0.3), -1.5, 112)

# ------------------------------------------------ music: a plucked rubab over a tanpura ------------------------------------------------
def pluck(f, s=2.6, bright=0.5):
    """a string: noise caught in a loop that dulls as it rings, then through a skin-topped wooden body"""
    n = int(SR / f); buf = band(np.concatenate([noise(0.05), np.zeros(10)]), None, 2500 + 5000 * bright)[:n].copy() if n <= int(0.05 * SR) else band(noise(n / SR + 0.01), None, 3000)[:n].copy()
    out = np.empty(int(s * SR)); frac = SR / f - n; prev = 0.0; keep = 0.5 ** (1 / (f * 0.55)); i = 0
    while i < len(out):
        m = min(n, len(out) - i); out[i : i + m] = buf[:m]; roll = np.roll(buf, 1); roll[0] = prev; prev = buf[-1]; w = 0.5 * (1 + frac) if frac < 1 else 0.5; buf = keep * ((1 - w * 0.5) * buf + w * 0.5 * roll); i += m
    out = out - out.mean(); return (out + 0.7 * band(out, 180, 420) + 0.35 * band(out, 700, 1300)) * env(s, [(0, 1), (s * 0.7, 0.7), (s, 0)])
def music():
    root = 146.83; line = [(0, 1, 1), (0.45, 9 / 8, 0.7), (0.9, 4 / 3, 0.9), (1.35, 3 / 2, 1), (2.1, 5 / 3, 0.8), (2.4, 3 / 2, 0.7), (2.9, 2, 1), (3.9, 16 / 9, 0.8), (4.3, 3 / 2, 0.8), (4.75, 4 / 3, 0.9), (5.4, 5 / 4, 0.6), (5.7, 9 / 8, 0.8), (6.5, 1, 1)]
    tune = place(10.5, *[(at + rng.uniform(0, 0.012), unit(pluck(root * r, 3.2)) * a) for at, r, a in line], *[(at + 0.09, unit(pluck(root * r * 1.0015, 2.4, 0.3)) * a * 0.25) for at, r, a in line])
    drone = place(10.5, *[(k * 0.62 + (k // 4) * 0.35, unit(pluck(root * r / 2, 4.5, 0.25)) * 0.34) for k, r in enumerate([1.5, 2, 2, 1] * 4) if k * 0.62 < 8]); save("theme", wet(tune * 0.8 + drone, "hall", 0.3), -7, 112)
    # the chase: a dhol, felt more than heard
    dha = lambda a: place(0.6, (0, thump(0.5, 118, 56, 0.11, 2) * a), (0, modes(0.12, [(420, 0.4, 0.02), (890, 0.25, 0.012)]) * a)); na = lambda a: place(0.3, (0, modes(0.2, [(560, 1, 0.022), (1180, 0.7, 0.014), (2300, 0.35, 0.007)]) * a * 0.55), (0, band(noise(0.05), 1500, 6000) * decay(0.05, 0.006) * a * 0.3))
    step = 60 / 152 / 2; hits = []
    for bar in range(8):
        for k, (d, n) in enumerate([(1, 0), (0, 0.4), (0.5, 0.6), (0, 0.5), (0.9, 0), (0, 0.6), (0.6, 0.3), (0, 0.7)]):
            at = (bar * 8 + k) * step; g = 0.55 + 0.45 * min(1, bar / 5)
            if d: hits.append((at, dha(d * g * rng.uniform(0.9, 1))))
            if n: hits.append((at + rng.uniform(0, 0.006), na(n * g * rng.uniform(0.8, 1))))
    total = 64 * step; t = total + 1.5; low = sum(np.sin(sweep(t, [(0, f), (t, f * 1.06)], 0.002)) * a for f, a in [(55, 1), (82.6, 0.5), (110.3, 0.35), (58.3, 0.4)]) * 0.16 * env(t, [(0, 0), (2, 0.6), (total, 1), (t, 0)])
    save("chase", wet(place(t, *hits, (total, dha(1.3))) * 0.8 + low, "hall", 0.2), -6, 112)

# ------------------------------------------------ the air of each place (seamless loops) ------------------------------------------------
LOOP = 14.0; EDGE = 0.25
def ring_buffer(parts):
    """adds sounds around a circle, so a tail that passes the end carries on at the start"""
    out = np.zeros((int(LOOP * SR), 2))
    for at, x, pan in parts:
        x2 = x if x.ndim == 2 else np.stack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)], 1); idx = (int(at * SR) + np.arange(len(x2))) % len(out); np.add.at(out, idx, x2)
    return out
def steady(lo, hi, slow=0.35, depth=0.5):
    """endless filtered noise: made in the frequency domain, so it repeats exactly"""
    n = int(LOOP * SR); f = np.fft.rfftfreq(n, 1 / SR); two = []
    for _ in range(2):
        shape = 1 / (1 + (lo / np.maximum(f, 1)) ** 4) / (1 + (f / hi) ** 4) / np.sqrt(np.maximum(f, 20)); x = np.fft.irfft(shape * np.exp(2j * np.pi * rng.random(len(f))), n)
        sway = 1 + depth * sum(np.sin(2 * np.pi * round(slow * LOOP * m) / LOOP * np.arange(n) / SR + rng.uniform(0, 6)) for m in (1, 1.7, 0.6)) / 3; two.append(x / x.std() * sway)
    return np.stack(two, 1)
def bed(name, x, peak):
    k = int(EDGE * SR); save(name, np.concatenate([x[-k:], x, x[:k]]), peak, 80, loop=LOOP)
def beds():
    talk = []
    for i in range(26):
        x = read(f"crowd{i % 4 + 1}"); a = int(rng.uniform(0, len(x) * 0.5)); x = x[a : a + int(3.4 * SR)]; x = x * np.interp(np.arange(len(x)), [0, 5000, len(x) - 9000, len(x)], [0, 1, 1, 0])
        x = band(resample_poly(x, *[(100, 92), (100, 108), (100, 98), (100, 113)][i % 4]), 180, 1500); talk.append((rng.uniform(0, LOOP), x * rng.uniform(0.3, 0.8), rng.uniform(-0.9, 0.9)))
    horn = lambda f: band(sum(np.sin(2 * np.pi * f * h * T(0.4)) / h for h in range(1, 7)), 250, 1400) * env(0.4, [(0, 0), (0.03, 1), (0.32, 0.9), (0.4, 0)])
    clink = lambda: modes(0.5, [(rng.uniform(2300, 3300), 1, 0.07), (rng.uniform(4200, 6000), 0.5, 0.04)])
    street = ring_buffer(talk + [(2.6, horn(410) * 0.12, -0.7), (3.05, horn(410) * 0.1, -0.7), (9.4, horn(350) * 0.09, 0.8), *[(rng.uniform(0, LOOP), clink() * rng.uniform(0.02, 0.06), rng.uniform(-0.6, 0.6)) for _ in range(8)]])
    street = street / street.std(); far = np.stack([np.real(np.fft.ifft(np.fft.fft(street[:, c]) * np.fft.fft(room("street")[:, c], len(street)))) for c in (0, 1)], 1); bed("bed-bazaar", 0.55 * street + 0.8 * far / far.std() + 0.5 * steady(60, 500), -9)
    def cricket(f, rate):
        out = np.zeros(int(1.1 * SR))
        for k in range(rng.integers(3, 6)): c = np.sin(2 * np.pi * f * T(0.03)) * np.hanning(int(0.03 * SR)); i = int((k * rate) * SR); out[i : i + len(c)] += c[: len(out) - i]
        return out
    night = []
    for _ in range(9):
        f, pan, every, off, lvl = rng.uniform(3100, 4300), rng.uniform(-0.9, 0.9), LOOP / rng.integers(11, 19), rng.uniform(0, 1), rng.uniform(0.03, 0.12)
        night += [(off + k * every + rng.uniform(-0.03, 0.03), cricket(f, 0.045) * lvl, pan) for k in range(round(LOOP / every))]
    owl = lambda: np.concatenate([np.sin(sweep(d, [(0, 330), (d * 0.4, 365), (d, 340)])) * np.sin(np.linspace(0, np.pi, int(d * SR))) for d in (0.35, 0.02, 0.16, 0.02, 0.6)])
    insects = ring_buffer(night + [(4.3, wet(owl() * 0.16, "forest", 0.6), 0), (10.8, wet(owl() * 0.09, "forest", 0.8), 0)]); bed("bed-jungle", insects * 6 + 0.8 * steady(150, 900, 0.14, 0.6) + 0.7 * steady(50, 260, 0.1, 0.5), -11)
    surf = [(k * LOOP / 3 + 0.3 * k, moving(noise(5.2), [(0, 260), (1.7, 1100), (5.2, 420)], 0.75, 60) * env(5.2, [(0, 0), (1.6, 1), (2.4, 0.6), (5.2, 0)]) * a, p) for k, a, p in [(0, 1, -0.4), (1, 0.8, 0.5), (2, 0.95, 0)]]; s = ring_buffer(surf); bed("bed-sea", s / s.std() + 0.7 * steady(45, 320, 0.1, 0.5) + 0.25 * steady(400, 1400, 0.21, 0.7), -8)
    def bird(kind):
        song = []
        for _ in range(rng.integers(3, 7)):
            f = rng.uniform(2600, 4600) * (0.75 if kind else 1); d = rng.uniform(0.05, 0.16); song += [np.sin(sweep(d, [(0, f), (d * 0.5, f * rng.uniform(1.05, 1.35)), (d, f * rng.uniform(0.8, 1.05))])) * np.sin(np.linspace(0, np.pi, int(d * SR))) ** 1.5, 0 * T(rng.uniform(0.03, 0.12))]
        return np.concatenate(song)
    birds = ring_buffer([(rng.uniform(0, LOOP), wet(bird(i % 3 == 0) * rng.uniform(0.02, 0.1), "forest", 0.5), 0) for i in range(24)]); bed("bed-village", birds * 5 + 0.55 * steady(120, 900, 0.14, 0.7), -11)
    # the broken house: the same birds, heard through the hole in its roof
    bed("bed-house", 0.6 * steady(60, 300, 0.1, 0.3) + 0.35 * birds / birds.std(), -16)
    # the market: the same talk as the bazaar at home, and a smith somewhere behind it, but nothing with an engine
    smith = lambda: modes(0.7, [(1480, 1, 0.12), (2950, 0.6, 0.08), (4710, 0.35, 0.05)])
    fair = ring_buffer(talk + [(b + k * 0.62, smith() * rng.uniform(0.05, 0.08), 0.7) for b in (1.5, 8.2) for k in range(4)] + [(rng.uniform(0, LOOP), clink() * rng.uniform(0.01, 0.03), rng.uniform(-0.6, 0.6)) for _ in range(5)])
    bed("bed-market", 0.6 * fair / fair.std() + 0.18 * birds / birds.std() + 0.45 * steady(80, 600), -10)

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for part in (voices, giant, people, big, music, beds):
        if ONLY and part.__name__ not in ONLY: continue
        rng = np.random.default_rng(zlib.crc32(part.__name__.encode())); part()
    for name, s in sorted(MADE.items()): print(f"{name:18} {s:6.2f} s")
