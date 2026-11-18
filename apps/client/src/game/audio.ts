import { useEffect, useRef } from "react";
export function useAmbience(volume: number, enabled: boolean) {
  const audio = useRef<{
    context: AudioContext;
    gain: GainNode;
    source: AudioBufferSourceNode;
  } | null>(null);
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
    audio.current = { context, gain, source };
    return () => {
      source.stop();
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
}
