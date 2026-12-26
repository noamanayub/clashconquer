import { useEffect, useRef } from "react";
import { DRINK_TIME_MS, type PerformanceCue } from "@clash/shared";
import { CORK_POP, MOUTHFULS, type UsingKind } from "./using";
import { bindAudioEngine, getMasterBus, getSharedNoiseBuffer, setAudioVolume } from "./sfx";

function playInstrument(context: AudioContext, itemId: PerformanceCue["itemId"], volume: number) {
  const drum = itemId === "ironbeat_drum", flute = itemId === "wayfarer_flute";
  const notes = drum ? [111, 90, 76] : flute ? [392, 493.88, 587.33] : [261.63, 329.63, 392, 523.25];
  notes.forEach((frequency, index) => {
    const start = context.currentTime + index * (flute ? 0.15 : 0.12);
    const duration = flute ? 0.22 : drum ? 0.18 : 0.34;
    const note = context.createOscillator(), envelope = context.createGain();
    note.type = drum || flute ? "sine" : "triangle";
    note.frequency.setValueAtTime(frequency, start);
    if (drum) note.frequency.exponentialRampToValueAtTime(frequency * 0.52, start + duration);
    envelope.gain.setValueAtTime(0.001, start);
    envelope.gain.linearRampToValueAtTime(Math.max(0.001, volume * (drum ? 0.28 : 0.14)), start + (flute ? 0.045 : 0.012));
    envelope.gain.exponentialRampToValueAtTime(0.001, start + duration);
    note.connect(envelope).connect(getMasterBus() ?? context.destination);
    note.start(start);
    note.stop(start + duration);
    note.onended = () => { note.disconnect(); envelope.disconnect(); };
  });
}

/** a burst of filtered noise reusing the shared AudioBuffer pool: breath, cloth, crust and glass */
function hiss(context: BaseAudioContext, out: AudioNode, at: number, length: number, from: number, to: number, q: number, level: number, attack = 0.2) {
  const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
  source.buffer = getSharedNoiseBuffer(context);
  source.loop = length > source.buffer.duration;
  filter.type = "bandpass";
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  const peak = Math.max(0.0001, level);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(peak, at + Math.max(0.005, length * attack));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  source.connect(filter).connect(gain).connect(out);
  source.start(at, Math.random() * 0.2, length + 0.01);
  source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
}
/** a short ringing tone that slides in pitch: a bubble when it rises, a knock when it falls */
function blip(context: BaseAudioContext, out: AudioNode, at: number, length: number, from: number, to: number, level: number) {
  const tone = context.createOscillator(), gain = context.createGain();
  tone.frequency.setValueAtTime(from, at);
  tone.frequency.exponentialRampToValueAtTime(to, at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + Math.min(0.012, length * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  tone.connect(gain).connect(out);
  tone.start(at);
  tone.stop(at + length);
}
/** everything one drink or meal sounds like, laid out along the timeline in using.ts */
export function scoreUsing(context: BaseAudioContext, out: AudioNode, kind: UsingKind, start = context.currentTime) {
  const at = (u: number) => start + (u * DRINK_TIME_MS) / 1000, vary = () => 0.92 + Math.random() * 0.16;
  if (kind === "drink") {
    // the cork squeaks round, pops, and the neck of the bottle rings
    for (const u of [0.155, 0.185, 0.215]) hiss(context, out, at(u), 0.06, 1500 * vary(), 2300 * vary(), 14, 0.5);
    hiss(context, out, at(CORK_POP), 0.03, 2600, 900, 0.8, 0.55, 0.02);
    blip(context, out, at(CORK_POP), 0.11, 950, 430, 0.5);
  }
  for (const u of MOUTHFULS[kind]) {
    if (kind === "eat") {
      // crust cracks in a few uneven snaps, then chewing
      for (let i = 0; i < 7; i++) hiss(context, out, at(u) - 0.05 + i * 0.016 + Math.random() * 0.012, 0.025, 3400 * vary(), 1500 * vary(), 1.2, 0.65 * Math.random() + 0.25, 0.03);
      for (const chew of [0.16, 0.3]) hiss(context, out, at(u) + chew, 0.09, 1100 * vary(), 600, 1.5, 0.3, 0.3);
      continue;
    }
    if (kind === "sup") hiss(context, out, at(u) - 0.2, 0.2, 900, 2600 * vary(), 2.5, 0.5, 0.7);
    // liquid lets air back into the bottle: a run of rising bubbles, then the throat closes
    else for (let i = 0; i < 3; i++) blip(context, out, at(u) - 0.1 + i * 0.045 * vary(), 0.06, (240 + i * 55) * vary(), (430 + i * 90) * vary(), 0.34 - i * 0.07);
    blip(context, out, at(u) + 0.045, 0.1, 210 * vary(), 95, 0.75);
    hiss(context, out, at(u) + 0.04, 0.07, 700, 300, 1.4, 0.5);
  }
  // a satisfied breath
  if (kind !== "eat") hiss(context, out, at(0.86), 0.34, 1500, 750, 1.1, 0.34, 0.25);
}

let speaker: { context: AudioContext; volume: number } | null = null;
/** plays the sound of drinking or eating, unless the player muted the game; returns how to stop it */
export function playUsing(kind: UsingKind) {
  if (!speaker || speaker.volume <= 0) return undefined;
  const { context, volume } = speaker, out = context.createGain();
  void context.resume().catch(() => {});
  out.gain.value = (volume / 100) ** 2 * 0.9;
  out.connect(getMasterBus() ?? context.destination);
  scoreUsing(context, out, kind);
  return () => { if (context.state !== "closed") out.gain.setTargetAtTime(0, context.currentTime, 0.02); };
}

function createCheer(context: AudioContext) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(2, Math.floor(rate * 1.9), rate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let voice = 0; voice < 13; voice++) {
      const offset = Math.floor(rate * (0.03 + Math.random() * 0.55));
      const pitch = 130 + voice * 12 + Math.random() * 25;
      const duration = 0.42 + Math.random() * 0.75;
      const pan = (voice + channel) % 2 ? 0.7 : 1;
      let phase = 0;
      for (let i = 0; i < rate * duration; i++) {
        const t = i / rate;
        const envelope = Math.min(1, 20 * t) * (1 - t / duration) ** 1.5;
        phase += 2 * Math.PI * pitch * (1 + 0.12 * Math.sin(t * 7) - 0.18 * t) / rate;
        const vowel = 0.51 * Math.sin(phase * 3) + 0.32 * Math.sin(phase * 5) + 0.13 * Math.sin(phase * 9);
        samples[offset + i] += envelope * pan * (vowel + (Math.random() - 0.5) * 0.6) * 0.055;
      }
    }
  }
  return buffer;
}

export function useAmbience(volume: number, enabled: boolean, cheerAt = 0, cheerProximity = 0, performances?: readonly PerformanceCue[], listener?: { x: number; z: number }, serverTime?: number) {
  const audio = useRef<{
    context: AudioContext;
    gain: GainNode;
    source: AudioBufferSourceNode;
    cheer?: AudioBuffer;
  } | null>(null);
  const lastCheer = useRef(0);
  const heardPerformances = useRef(new Map<string, number>());
  useEffect(() => {
    if (!enabled) return;
    const context = new AudioContext();
    const rate = context.sampleRate,
      buffer = context.createBuffer(1, rate * 10, rate),
      data = buffer.getChannelData(0),
      fade = rate * 2;
    // soft brown noise, faded at both ends so the loop point never clicks
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = (last + (Math.random() * 2 - 1) * 0.02) / 1.02;
      const edge = Math.min(i, data.length - 1 - i);
      data[i] = last * 3 * (edge < fade ? Math.sin((edge / fade) * Math.PI * 0.5) : 1);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 220;
    filter.Q.value = 0.3;
    // slow swell makes it breathe like a gentle breeze
    const swell = context.createGain();
    swell.gain.value = 0.75;
    const lfo = context.createOscillator();
    lfo.frequency.value = 0.12;
    const depth = context.createGain();
    depth.gain.value = 0.25;
    lfo.connect(depth).connect(swell.gain);
    lfo.start();
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(swell).connect(gain).connect(context.destination);
    source.start();
    void context.resume().catch(() => {});
    const resume = () => { if (context.state === "suspended") void context.resume().catch(() => {}); };
    window.addEventListener("pointerdown", resume);
    audio.current = { context, gain, source };
    speaker = { context, volume: 0 };
    bindAudioEngine(context, volume);
    return () => {
      source.stop();
      window.removeEventListener("pointerdown", resume);
      bindAudioEngine(null, 0);
      void context.close();
      audio.current = null;
      speaker = null;
    };
  }, [enabled]);
  useEffect(() => {
    const a = audio.current;
    if (speaker) speaker.volume = volume;
    setAudioVolume(volume);
    if (a)
      a.gain.gain.setTargetAtTime(
        (volume / 100) * 0.04,
        a.context.currentTime,
        0.2,
      );
  }, [volume, enabled]);
  useEffect(() => {
    const a = audio.current;
    if (!a || a.context.state !== "running" || !cheerAt || cheerAt === lastCheer.current || cheerProximity <= 0 || volume <= 0) return;
    lastCheer.current = cheerAt;
    if (Date.now() - cheerAt >= 1800) return;
    const source = a.context.createBufferSource(), gain = a.context.createGain();
    source.buffer = a.cheer ??= createCheer(a.context);
    source.playbackRate.value = 0.93 + Math.random() * 0.14;
    gain.gain.value = (volume / 100) ** 2 * cheerProximity * 0.65;
    source.connect(gain).connect(a.context.destination);
    source.start();
  }, [cheerAt, cheerProximity, volume, enabled]);
  useEffect(() => {
    const context = audio.current?.context;
    if (!context || context.state !== "running" || volume <= 0 || !performances?.length || !listener || serverTime === undefined) return;
    const heard = heardPerformances.current;
    const now = performance.now();
    for (const [key, at] of heard) if (now - at > 5000) heard.delete(key);
    for (const cue of performances) {
      const key = `${cue.sourceId}:${cue.at}`;
      if (heard.has(key) || serverTime - cue.at > 800) continue;
      heard.set(key, now);
      const proximity = Math.max(0, 1 - Math.hypot(cue.x - listener.x, cue.z - listener.z) / 18);
      if (proximity > 0) playInstrument(context, cue.itemId, (volume / 100) ** 2 * proximity);
    }
  }, [volume, enabled, performances, listener, serverTime]);
}
