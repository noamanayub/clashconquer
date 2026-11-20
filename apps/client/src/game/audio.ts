import { useEffect, useRef } from "react";
import type { PerformanceCue } from "@clash/shared";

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
    note.connect(envelope).connect(context.destination);
    note.start(start);
    note.stop(start + duration);
    note.onended = () => { note.disconnect(); envelope.disconnect(); };
  });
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
    return () => {
      source.stop();
      window.removeEventListener("pointerdown", resume);
      void context.close();
      audio.current = null;
    };
  }, [enabled]);
  useEffect(() => {
    const a = audio.current;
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
