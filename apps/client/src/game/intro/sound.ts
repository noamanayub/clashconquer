import type { Act, Beat } from "./story";
import { VOICES, type VoiceId } from "./voices";

type Bus = "voice" | "effects" | "music" | "ambience";
type Bed = Exclude<Act, "tunnel"> | "sea";
interface Cue { clips: readonly string[]; level: number; bus?: Bus; /** how far pitch and loudness may wander, so no two steps are the same */ vary?: number; /** copies allowed at once */ most?: number }
const three = (name: string) => [0, 1, 2].map((i) => `${name}${i}`);
const one = (name: string, level: number, more: Partial<Cue> = {}): Cue => ({ clips: [name], level, ...more });

/** What each moment of the story plays: files in public/audio/story, made by docs/tools/render_story_audio.py */
export const CUES: Record<Exclude<Beat, "surf" | "hush">, Cue> = {
  door: one("door", 0.7), creak: one("creak", 0.6), powerdown: one("powerdown", 0.9), boom: one("boom", 1), bag: one("bag", 0.6), portal: one("portal", 0.85), riser: one("riser", 0.6), pull: one("pull", 0.9),
  whoosh: one("whoosh", 0.8, { vary: 0.06, most: 2 }), growl: one("growl", 0.75), roar: one("roar", 0.95), crack: one("crack", 0.7, { vary: 0.05 }), splash: one("splash", 0.9), heart: one("heart", 0.8, { most: 2 }),
  cloth: one("cloth", 0.5, { vary: 0.08, most: 2 }), wood: one("wood", 0.6), sheathe: one("sheathe", 0.6), breath: one("breath", 0.45), effort: one("effort", 0.8), land: one("land", 0.8),
  step: { clips: three("step"), level: 0.8, vary: 0.07, most: 3 }, footstep: { clips: three("footstep"), level: 0.4, vary: 0.08, most: 3 }, run: { clips: three("run"), level: 0.45, vary: 0.08, most: 4 },
  theme: one("theme", 0.6, { bus: "music" }), chase: one("chase", 0.6, { bus: "music" }),
};
const SOFT = three("soft"), BEDS: Record<Bed, number> = { bazaar: 0.5, jungle: 0.4, sea: 0.55, village: 0.45, house: 0.5, market: 0.45 };
export const CLIPS = [...new Set([...Object.values(CUES).flatMap((cue) => cue.clips), ...SOFT, ...Object.keys(BEDS).map((bed) => `bed-${bed}`), ...Object.keys(VOICES).map((id) => `voice-${id}`)])];
/** what the hero says or shouts: there is a second take of each, ending with -w, for a hero who is a woman */
export const SPOKEN = ["effort", ...Object.entries(VOICES).flatMap(([id, line]) => line.who === "hero" ? [`voice-${id}`] : [])];

/** Plays the story's recorded clips: speech in front, everything else making room for it. */
export class StorySound {
  private readonly context = new AudioContext();
  private readonly out = this.context.createGain();
  private readonly bus = Object.fromEntries((["voice", "effects", "music", "ambience"] as const).map((name) => [name, this.context.createGain()])) as Record<Bus, GainNode>;
  private readonly clips = new Map<string, AudioBuffer>();
  private readonly playing = new Map<string, number>();
  private readonly last = new Map<string, string>();
  private readonly quit = new AbortController();
  private song: GainNode | null = null;
  private bed: { name: Bed; gain: GainNode } | null = null;
  private wanted: Bed | null = null;
  /** settles when every clip is decoded; a clip that fails to load is only silent */
  readonly ready: Promise<void>;

  constructor(woman: boolean) {
    const limit = this.context.createDynamicsCompressor();
    limit.threshold.value = -9; limit.knee.value = 6; limit.ratio.value = 12; limit.attack.value = 0.003; limit.release.value = 0.2;
    this.out.gain.value = 0;
    for (const bus of Object.values(this.bus)) bus.connect(this.out);
    this.out.connect(limit).connect(this.context.destination);
    // browsers may hold sound back until the first click or key; a hidden page holds the story, so hold its sound too
    const wake = () => { void (document.hidden ? this.context.suspend() : this.context.resume()).catch(() => {}); }, { signal } = this.quit;
    window.addEventListener("pointerdown", wake, { signal }); window.addEventListener("keydown", wake, { signal }); document.addEventListener("visibilitychange", wake, { signal });
    wake();
    this.ready = Promise.all(CLIPS.map(async (name) => {
      try {
        const file = await fetch(`/audio/story/${name}${woman && SPOKEN.includes(name) ? "-w" : ""}.mp3`, { signal });
        if (file.ok) this.clips.set(name, await this.context.decodeAudioData(await file.arrayBuffer()));
      } catch { /* silent */ }
    })).then(() => { if (this.wanted) this.setBed(this.wanted); });
  }
  setVolume(volume: number) { this.out.gain.setTargetAtTime((volume / 100) ** 1.5 * 0.9, this.context.currentTime, 0.12); }

  private start(name: string, bus: Bus, level: number, rate = 1) {
    const buffer = this.clips.get(name);
    if (!buffer || this.context.state !== "running") return null;
    const source = this.context.createBufferSource(), gain = this.context.createGain();
    source.buffer = buffer; source.playbackRate.value = rate; gain.gain.value = level;
    source.connect(gain).connect(this.bus[bus]);
    source.onended = () => gain.disconnect();
    source.start();
    return { source, gain, length: buffer.duration / rate };
  }
  private fade(gain: GainNode, to: number, seconds: number) {
    const now = this.context.currentTime;
    gain.gain.cancelScheduledValues(now); gain.gain.setTargetAtTime(to, now, seconds / 3);
  }
  play(beat: Beat, act: Act) {
    if (beat === "surf") return this.setBed("sea");
    if (beat === "hush" || CUES[beat].bus === "music") { if (this.song) this.fade(this.song, 0, 1); this.song = null; }
    if (beat === "hush") return;
    const { clips, level, bus = "effects", vary = 0, most = 1 } = CUES[beat], count = this.playing.get(beat) ?? 0;
    if (count >= most) return;
    const choice = (beat === "footstep" && (act === "jungle" || act === "village") ? SOFT : clips).filter((name, _, all) => all.length === 1 || name !== this.last.get(beat));
    const name = choice[Math.floor(Math.random() * choice.length)]!, wander = () => 1 + (Math.random() * 2 - 1) * vary, made = this.start(name, bus, level * wander(), wander());
    if (!made) return;
    this.last.set(beat, name);
    this.playing.set(beat, count + 1);
    // the room to breathe after a step is its echo; the next step need not wait for that
    setTimeout(() => this.playing.set(beat, this.playing.get(beat)! - 1), made.length * (most > 1 ? 500 : 900));
    if (bus === "music") this.song = made.gain;
  }
  /** one voice at a time; the rest of the mix steps back while it speaks */
  say(id: VoiceId) {
    const made = this.start(`voice-${id}`, "voice", 1);
    if (!made) return;
    const now = this.context.currentTime;
    for (const [bus, low] of [["effects", 0.55], ["music", 0.4], ["ambience", 0.45]] as const) {
      const { gain } = this.bus[bus];
      gain.cancelScheduledValues(now); gain.setTargetAtTime(low, now, 0.06); gain.setTargetAtTime(1, now + Math.max(0.4, made.length - 0.5), 0.35);
    }
  }
  /** the passage has no air of its own */
  setAct(act: Act) { this.setBed(act === "tunnel" ? null : act); }
  private setBed(name: Bed | null) {
    this.wanted = name;
    if (this.bed?.name === name) return;
    if (this.bed) { const old = this.bed.gain; this.fade(old, 0, 1); setTimeout(() => old.disconnect(), 2000); this.bed = null; }
    const buffer = this.clips.get(`bed-${name}`);
    if (!name || !buffer) return;
    const source = this.context.createBufferSource(), gain = this.context.createGain();
    // each file carries a little of its own other end, so the loop points sit inside real sound
    source.buffer = buffer; source.loop = true; source.loopStart = 0.25; source.loopEnd = 14.25;
    gain.gain.value = 0;
    source.connect(gain).connect(this.bus.ambience);
    source.start(0, 0.25);
    this.bed = { name, gain };
    this.fade(gain, BEDS[name], 1);
  }
  dispose() {
    this.quit.abort();
    this.out.gain.setTargetAtTime(0, this.context.currentTime, 0.08);
    setTimeout(() => { void this.context.close().catch(() => {}); }, 400);
  }
}
