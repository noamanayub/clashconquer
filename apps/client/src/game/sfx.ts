// Centralized Web Audio SFX engine backed by curated samples in /public/sfx/.
// Architecture: sample pools -> per-voice pitch/gain variation -> sfx/ui buses -> master limiter.
import { ITEM_DEFINITIONS, isShield, type ItemId } from "@clash/shared";

export type SfxBus = "sfx" | "ui";

export type SfxEvent =
  | "sword_swing"
  | "heavy_swing"
  | "dagger_swing"
  | "punch"
  | "shield_raise"
  | "shield_clash"
  | "shield_bash"
  | "melee_hit"
  | "heavy_hit"
  | "hurt"
  | "spell_cast"
  | "magic_shot"
  | "lightning"
  | "lightning_strike"
  | "lightning_zap"
  | "fire_burst"
  | "fire_burn"
  | "fire_crackle"
  | "poison_tick"
  | "dragonfire"
  | "warrior_hurt"
  | "warrior_death"
  | "civilian_scream"
  | "civilian_death"
  | "monster_hurt"
  | "monster_roar"
  | "monster_down"
  | "ko_defeat"
  | "victory"
  | "footstep"
  | "footstep_grass"
  | "footstep_stone"
  | "footstep_snow"
  | "footstep_wood"
  | "footstep_dirt"
  | "water_step"
  | "water_splash"
  | "jump"
  | "dodge"
  | "door_open"
  | "dungeon_gate"
  | "monster_valley_horn"
  | "chest_open"
  | "item_get"
  | "gold_drop"
  | "legendary_drop"
  | "shop_buy"
  | "equip"
  | "ui_error"
  | "complete"
  | "low_health";

interface SfxDef {
  files: readonly string[];
  bus: SfxBus;
  gain: number;
  rate: number;
  pitchJitter?: number;
  gainJitter?: number;
  cooldownMs?: number;
  filter?: { type: BiquadFilterType; freq: number; q?: number };
  maxDuration?: number;
}

const SFX_DEFS: Record<SfxEvent, SfxDef> = {
  sword_swing: {
    files: ["whoosh.wav", "attack_slash.wav"],
    bus: "sfx",
    gain: 0.42,
    rate: 1.04,
    pitchJitter: 0.08,
    gainJitter: 0.14,
    cooldownMs: 90,
    maxDuration: 0.65,
  },
  heavy_swing: {
    files: ["whoosh.wav", "attack_slash.wav"],
    bus: "sfx",
    gain: 0.52,
    rate: 0.74,
    pitchJitter: 0.06,
    gainJitter: 0.12,
    cooldownMs: 140,
    filter: { type: "lowpass", freq: 2400 },
    maxDuration: 0.85,
  },
  dagger_swing: {
    files: ["whoosh.wav", "attack_slash.wav"],
    bus: "sfx",
    gain: 0.34,
    rate: 1.32,
    pitchJitter: 0.09,
    gainJitter: 0.12,
    cooldownMs: 70,
    filter: { type: "highpass", freq: 450 },
    maxDuration: 0.45,
  },
  punch: {
    files: ["whoosh.wav"],
    bus: "sfx",
    gain: 0.34,
    rate: 1.18,
    pitchJitter: 0.1,
    gainJitter: 0.15,
    cooldownMs: 80,
    maxDuration: 0.32,
  },
  shield_raise: {
    files: ["shield_protect.wav"],
    bus: "sfx",
    gain: 0.28,
    rate: 1.08,
    pitchJitter: 0.05,
    cooldownMs: 180,
    maxDuration: 0.6,
  },
  shield_clash: {
    files: ["metal_hit_01.ogg", "metal_hit_02.ogg", "hammer_clash.wav"],
    bus: "sfx",
    gain: 0.72,
    rate: 1.04,
    pitchJitter: 0.08,
    gainJitter: 0.1,
    cooldownMs: 140,
    filter: { type: "highpass", freq: 340 },
    maxDuration: 0.7,
  },
  shield_bash: {
    files: ["blunt_hit.wav", "blunt_hit2.wav"],
    bus: "sfx",
    gain: 0.48,
    rate: 0.92,
    pitchJitter: 0.08,
    cooldownMs: 140,
    maxDuration: 0.45,
  },
  melee_hit: {
    files: ["melee_hit.wav", "blunt_hit.wav", "blunt_hit2.wav"],
    bus: "sfx",
    gain: 0.5,
    rate: 1.0,
    pitchJitter: 0.1,
    gainJitter: 0.15,
    cooldownMs: 80,
    maxDuration: 0.55,
  },
  heavy_hit: {
    files: ["shield_break.wav", "blunt_hit.wav"],
    bus: "sfx",
    gain: 0.58,
    rate: 0.85,
    pitchJitter: 0.07,
    cooldownMs: 150,
    maxDuration: 0.8,
  },
  hurt: {
    files: ["hurt.wav"],
    bus: "sfx",
    gain: 0.42,
    rate: 1.0,
    pitchJitter: 0.1,
    cooldownMs: 280,
    maxDuration: 0.7,
  },
  spell_cast: {
    files: ["spell_cast.wav"],
    bus: "sfx",
    gain: 0.42,
    rate: 1.0,
    pitchJitter: 0.07,
    cooldownMs: 180,
    maxDuration: 1.2,
  },
  magic_shot: {
    files: ["magic_shot.wav"],
    bus: "sfx",
    gain: 0.4,
    rate: 1.04,
    pitchJitter: 0.09,
    cooldownMs: 100,
    maxDuration: 0.75,
  },
  lightning: {
    files: ["lightning.wav"],
    bus: "sfx",
    gain: 0.42,
    rate: 1.02,
    pitchJitter: 0.08,
    cooldownMs: 180,
    maxDuration: 0.9,
  },
  dragonfire: {
    files: ["heal_rumble.wav", "spell_cast.wav"],
    bus: "sfx",
    gain: 0.55,
    rate: 0.72,
    pitchJitter: 0.06,
    cooldownMs: 320,
    filter: { type: "lowpass", freq: 1800 },
    maxDuration: 1.4,
  },
  monster_down: {
    files: ["monster_down.mp3"],
    bus: "sfx",
    gain: 0.54,
    rate: 1.0,
    pitchJitter: 0.06,
    cooldownMs: 260,
    maxDuration: 1.8,
  },
  ko_defeat: {
    files: ["ko_defeat.mp3"],
    bus: "ui",
    gain: 0.52,
    rate: 1.0,
    cooldownMs: 800,
    maxDuration: 2.6,
  },
  victory: {
    files: ["crowd_cheer.wav", "complete.wav"],
    bus: "ui",
    gain: 0.5,
    rate: 1.0,
    cooldownMs: 800,
    maxDuration: 3.0,
  },
  footstep: {
    files: [
      "footstep_grass_000.ogg",
      "footstep_grass_001.ogg",
      "footstep_grass_002.ogg",
      "footstep_grass_003.ogg",
      "footstep_grass_004.ogg",
    ],
    bus: "sfx",
    gain: 0.44,
    rate: 1.0,
    pitchJitter: 0.06,
    gainJitter: 0.12,
    cooldownMs: 140,
  },
  footstep_grass: {
    files: [
      "footstep_grass_000.ogg",
      "footstep_grass_001.ogg",
      "footstep_grass_002.ogg",
      "footstep_grass_003.ogg",
      "footstep_grass_004.ogg",
    ],
    bus: "sfx",
    gain: 0.44,
    rate: 1.0,
    pitchJitter: 0.06,
    gainJitter: 0.12,
    cooldownMs: 140,
  },
  footstep_stone: {
    files: [
      "footstep_concrete_000.ogg",
      "footstep_concrete_001.ogg",
      "footstep_concrete_002.ogg",
      "footstep_concrete_003.ogg",
      "footstep_concrete_004.ogg",
    ],
    bus: "sfx",
    gain: 0.42,
    rate: 1.0,
    pitchJitter: 0.06,
    gainJitter: 0.12,
    cooldownMs: 140,
  },
  footstep_snow: {
    files: [
      "footstep_snow_000.ogg",
      "footstep_snow_001.ogg",
      "footstep_snow_002.ogg",
      "footstep_snow_003.ogg",
      "footstep_snow_004.ogg",
    ],
    bus: "sfx",
    gain: 0.48,
    rate: 1.0,
    pitchJitter: 0.06,
    gainJitter: 0.12,
    cooldownMs: 140,
  },
  footstep_wood: {
    files: [
      "footstep_wood_000.ogg",
      "footstep_wood_001.ogg",
      "footstep_wood_002.ogg",
      "footstep_wood_003.ogg",
      "footstep_wood_004.ogg",
    ],
    bus: "sfx",
    gain: 0.46,
    rate: 1.0,
    pitchJitter: 0.06,
    gainJitter: 0.12,
    cooldownMs: 140,
  },
  footstep_dirt: {
    files: [
      "footstep_dirt_000.ogg",
      "footstep_dirt_001.ogg",
      "footstep_dirt_002.ogg",
      "footstep_dirt_003.ogg",
      "footstep_dirt_004.ogg",
    ],
    bus: "sfx",
    gain: 0.45,
    rate: 1.0,
    pitchJitter: 0.06,
    gainJitter: 0.12,
    cooldownMs: 140,
  },
  water_step: {
    files: ["splash_small.wav"],
    bus: "sfx",
    gain: 0.28,
    rate: 1.08,
    pitchJitter: 0.1,
    gainJitter: 0.15,
    cooldownMs: 180,
    maxDuration: 0.55,
  },
  water_splash: {
    files: ["splash_big.wav"],
    bus: "sfx",
    gain: 0.44,
    rate: 0.98,
    pitchJitter: 0.08,
    cooldownMs: 260,
    maxDuration: 1.1,
  },
  jump: {
    files: ["whoosh.wav"],
    bus: "sfx",
    gain: 0.2,
    rate: 1.24,
    pitchJitter: 0.08,
    cooldownMs: 180,
    maxDuration: 0.3,
  },
  dodge: {
    files: ["whoosh.wav"],
    bus: "sfx",
    gain: 0.34,
    rate: 0.88,
    pitchJitter: 0.07,
    cooldownMs: 220,
    maxDuration: 0.45,
  },
  door_open: {
    files: ["door_open.mp3"],
    bus: "sfx",
    gain: 0.42,
    rate: 1.02,
    pitchJitter: 0.04,
    cooldownMs: 250,
    maxDuration: 1.8,
  },
  dungeon_gate: {
    files: ["gong.mp3", "heal_rumble.wav"],
    bus: "ui",
    gain: 0.56,
    rate: 0.98,
    cooldownMs: 700,
    maxDuration: 2.8,
  },
  monster_valley_horn: {
    files: ["horn_war.mp3"],
    bus: "ui",
    gain: 0.46,
    rate: 1.0,
    cooldownMs: 2000,
    maxDuration: 4.5,
  },
  chest_open: {
    files: ["chest_open.mp3"],
    bus: "ui",
    gain: 0.46,
    rate: 1.0,
    cooldownMs: 400,
    maxDuration: 2.2,
  },
  item_get: {
    files: ["item_get.mp3", "coin.wav"],
    bus: "ui",
    gain: 0.4,
    rate: 1.0,
    pitchJitter: 0.04,
    cooldownMs: 120,
    maxDuration: 1.6,
  },
  gold_drop: {
    files: ["gold_drop.mp3", "coins_clinking.wav"],
    bus: "ui",
    gain: 0.44,
    rate: 1.0,
    pitchJitter: 0.05,
    cooldownMs: 140,
    maxDuration: 1.4,
  },
  legendary_drop: {
    files: ["legendary_drop.mp3"],
    bus: "ui",
    gain: 0.55,
    rate: 1.0,
    cooldownMs: 900,
    maxDuration: 3.4,
  },
  shop_buy: {
    files: ["shop_buy.wav", "coins_clinking.wav"],
    bus: "ui",
    gain: 0.36,
    rate: 1.0,
    pitchJitter: 0.04,
    cooldownMs: 140,
    maxDuration: 1.2,
  },
  equip: {
    files: ["shield_protect.wav", "coin.wav"],
    bus: "ui",
    gain: 0.28,
    rate: 1.15,
    pitchJitter: 0.06,
    cooldownMs: 120,
    maxDuration: 0.5,
  },
  ui_error: {
    files: ["click_error.wav"],
    bus: "ui",
    gain: 0.34,
    rate: 1.0,
    cooldownMs: 220,
    maxDuration: 0.6,
  },
  complete: {
    files: ["complete.wav", "chime.wav"],
    bus: "ui",
    gain: 0.4,
    rate: 1.0,
    cooldownMs: 350,
    maxDuration: 2.0,
  },
  low_health: {
    files: ["low_health.mp3"],
    bus: "ui",
    gain: 0.32,
    rate: 1.0,
    cooldownMs: 6000,
    maxDuration: 2.0,
  },
  fire_burst: {
    files: ["fire_burst_01.ogg", "fire_burst_02.ogg", "fire_burst_03.ogg", "fire_burst_04.ogg"],
    bus: "sfx",
    gain: 0.56,
    rate: 1.0,
    pitchJitter: 0.09,
    gainJitter: 0.12,
    cooldownMs: 140,
    maxDuration: 1.35,
  },
  fire_burn: {
    files: ["fire_burn_01.ogg", "fire_burn_02.ogg", "fire_burn_03.ogg"],
    bus: "sfx",
    gain: 0.52,
    rate: 1.04,
    pitchJitter: 0.1,
    gainJitter: 0.12,
    cooldownMs: 260,
    maxDuration: 1.15,
  },
  fire_crackle: {
    files: ["fire_burn_03.ogg", "fire_burn_02.ogg"],
    bus: "sfx",
    gain: 0.24,
    rate: 0.9,
    pitchJitter: 0.14,
    gainJitter: 0.18,
    cooldownMs: 900,
    filter: { type: "bandpass", freq: 1450, q: 0.8 },
    maxDuration: 1.2,
  },
  lightning_strike: {
    files: ["thunder_01.ogg", "lightning.wav"],
    bus: "sfx",
    gain: 0.68,
    rate: 0.98,
    pitchJitter: 0.08,
    gainJitter: 0.1,
    cooldownMs: 200,
    maxDuration: 1.8,
  },
  lightning_zap: {
    files: ["lightning.wav", "thunder_01.ogg"],
    bus: "sfx",
    gain: 0.5,
    rate: 1.18,
    pitchJitter: 0.12,
    gainJitter: 0.12,
    cooldownMs: 180,
    maxDuration: 0.85,
  },
  poison_tick: {
    files: ["poison_01.ogg", "poison_02.ogg"],
    bus: "sfx",
    gain: 0.36,
    rate: 1.06,
    pitchJitter: 0.12,
    gainJitter: 0.14,
    cooldownMs: 260,
    maxDuration: 0.9,
  },
  warrior_hurt: {
    files: [
      "warrior_hurt_01.wav",
      "warrior_hurt_02.wav",
      "warrior_hurt_03.wav",
      "warrior_hurt_04.wav",
      "hurt.wav",
    ],
    bus: "sfx",
    gain: 0.56,
    rate: 1.0,
    pitchJitter: 0.05,
    gainJitter: 0.1,
    cooldownMs: 220,
    maxDuration: 0.9,
  },
  warrior_death: {
    files: ["warrior_death_01.mp3", "warrior_death_02.mp3", "warrior_death_03.mp3"],
    bus: "sfx",
    gain: 0.66,
    rate: 1.0,
    pitchJitter: 0.04,
    gainJitter: 0.08,
    cooldownMs: 320,
    maxDuration: 1.8,
  },
  civilian_scream: {
    files: ["civilian_scream_01.ogg", "civilian_scream_02.ogg", "civilian_scream_03.mp3"],
    bus: "sfx",
    gain: 0.72,
    rate: 1.02,
    pitchJitter: 0.09,
    gainJitter: 0.1,
    cooldownMs: 280,
    maxDuration: 1.75,
  },
  civilian_death: {
    files: ["civilian_death_01.mp3", "civilian_scream_03.mp3"],
    bus: "sfx",
    gain: 0.78,
    rate: 1.0,
    pitchJitter: 0.07,
    gainJitter: 0.08,
    cooldownMs: 350,
    maxDuration: 2.2,
  },
  monster_hurt: {
    files: ["monster_hurt_01.ogg", "monster_hurt_02.ogg"],
    bus: "sfx",
    gain: 0.54,
    rate: 0.95,
    pitchJitter: 0.1,
    gainJitter: 0.1,
    cooldownMs: 220,
    maxDuration: 1.0,
  },
  monster_roar: {
    files: ["monster_roar_01.ogg", "monster_roar_02.ogg"],
    bus: "sfx",
    gain: 0.62,
    rate: 0.9,
    pitchJitter: 0.08,
    gainJitter: 0.1,
    cooldownMs: 550,
    maxDuration: 1.8,
  },
};

const CORE_PRELOAD = [
  "whoosh.wav",
  "attack_slash.wav",
  "hammer_clash.wav",
  "shield_protect.wav",
  "melee_hit.wav",
  "blunt_hit.wav",
  "blunt_hit2.wav",
  "footstep_grass_000.ogg",
  "footstep_grass_001.ogg",
  "footstep_grass_002.ogg",
  "footstep_grass_003.ogg",
  "footstep_grass_004.ogg",
  "footstep_concrete_000.ogg",
  "footstep_concrete_001.ogg",
  "footstep_concrete_002.ogg",
  "footstep_concrete_003.ogg",
  "footstep_concrete_004.ogg",
  "footstep_wood_000.ogg",
  "footstep_wood_001.ogg",
  "footstep_wood_002.ogg",
  "fire_burst_01.ogg",
  "fire_burst_02.ogg",
  "fire_burn_01.ogg",
  "fire_burn_03.ogg",
  "thunder_01.ogg",
  "lightning.wav",
  "poison_01.ogg",
  "warrior_hurt_01.wav",
  "warrior_hurt_02.wav",
  "warrior_death_01.mp3",
  "civilian_scream_01.ogg",
  "civilian_scream_03.mp3",
  "civilian_death_01.mp3",
  "monster_hurt_01.ogg",
  "monster_roar_01.ogg",
  "metal_hit_01.ogg",
  "metal_hit_02.ogg",
  "hurt.wav",
  "magic_shot.wav",
  "spell_cast.wav",
  "door_open.mp3",
  "gold_drop.mp3",
  "item_get.mp3",
  "chest_open.mp3",
  "monster_down.mp3",
  "gong.mp3",
  "splash_small.wav",
  "splash_big.wav",
];

interface EngineState {
  context: AudioContext;
  master: GainNode;
  limiter: DynamicsCompressorNode;
  sfxBus: GainNode;
  uiBus: GainNode;
  buffers: Map<string, AudioBuffer>;
  inflight: Map<string, Promise<AudioBuffer | null>>;
}

const MAX_POLYPHONY = 20;
const SPATIAL_MAX_DIST = 34;

let engine: EngineState | null = null;
let currentVolume = 60;
let activeVoices = 0;
const lastPlayedAt = new Map<SfxEvent, number>();
const lastPickIndex = new Map<SfxEvent, number>();

function sliderToGain(volume: number): number {
  const clamped = Math.max(0, Math.min(100, volume)) / 100;
  return clamped * clamped;
}

function applyBusGains(state: EngineState, volume: number) {
  const now = state.context.currentTime;
  const g = sliderToGain(volume);
  state.sfxBus.gain.setTargetAtTime(g, now, 0.03);
  state.uiBus.gain.setTargetAtTime(g * 0.85, now, 0.03);
}

/** Binds the SFX bus graph to the active AudioContext from audio.ts. */
export function bindAudioEngine(context: AudioContext | null, volume: number) {
  currentVolume = volume;
  if (!context) {
    engine = null;
    activeVoices = 0;
    return;
  }
  if (engine && engine.context === context) {
    applyBusGains(engine, volume);
    return;
  }
  const master = context.createGain();
  master.gain.value = 1;
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -4;
  limiter.knee.value = 10;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;

  const sfxBus = context.createGain();
  const uiBus = context.createGain();
  sfxBus.connect(master);
  uiBus.connect(master);
  master.connect(limiter).connect(context.destination);

  engine = {
    context,
    master,
    limiter,
    sfxBus,
    uiBus,
    buffers: new Map(),
    inflight: new Map(),
  };
  activeVoices = 0;
  applyBusGains(engine, volume);
  preloadCoreSfx();
}

export function setAudioVolume(volume: number) {
  currentVolume = volume;
  if (engine) applyBusGains(engine, volume);
}

export function getMasterBus(): AudioNode | null {
  return engine ? engine.master : null;
}

function loadBuffer(state: EngineState, file: string): Promise<AudioBuffer | null> {
  const cached = state.buffers.get(file);
  if (cached) return Promise.resolve(cached);
  const existing = state.inflight.get(file);
  if (existing) return existing;
  const promise = fetch(`/sfx/${file}`)
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then((raw) => {
      if (state.context.state === "closed") return null;
      return state.context.decodeAudioData(raw.slice(0));
    })
    .then((buffer) => {
      if (buffer) state.buffers.set(file, buffer);
      state.inflight.delete(file);
      return buffer;
    })
    .catch(() => {
      state.inflight.delete(file);
      return null;
    });
  state.inflight.set(file, promise);
  return promise;
}

export function preloadCoreSfx() {
  if (!engine) return;
  const state = engine;
  for (const file of CORE_PRELOAD) {
    void loadBuffer(state, file);
  }
}

function pickFile(event: SfxEvent, files: readonly string[]): string {
  if (files.length <= 1) return files[0]!;
  const prev = lastPickIndex.get(event) ?? -1;
  let next = Math.floor(Math.random() * files.length);
  if (next === prev) next = (next + 1) % files.length;
  lastPickIndex.set(event, next);
  return files[next]!;
}

/** Synthesizes a short dual-mode steel-on-shield metallic ring layered over impact samples. */
function synthShieldClang(state: EngineState, dest: AudioNode, gainScale: number) {
  const now = state.context.currentTime;
  const freqs = [1850, 3120];
  for (let i = 0; i < freqs.length; i++) {
    const osc = state.context.createOscillator();
    const env = state.context.createGain();
    osc.type = i === 0 ? "triangle" : "sine";
    const f = freqs[i]! * (0.94 + Math.random() * 0.12);
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.88, now + 0.28);
    const peak = Math.max(0.0001, (i === 0 ? 0.2 : 0.12) * gainScale);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(env).connect(dest);
    osc.start(now);
    osc.stop(now + 0.3);
    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
    };
  }
}

/** Cached reusable procedural noise buffers keyed per AudioContext (zero per-event allocations). */
const noiseBuffers = new WeakMap<BaseAudioContext, { white: AudioBuffer; fire: AudioBuffer; spark: AudioBuffer }>();
function getNoiseSet(context: BaseAudioContext) {
  let set = noiseBuffers.get(context);
  if (set) return set;
  const rate = context.sampleRate;
  const whiteLen = Math.floor(rate * 0.5);
  const white = context.createBuffer(1, whiteLen, rate);
  const wData = white.getChannelData(0);
  for (let i = 0; i < whiteLen; i++) wData[i] = Math.random() * 2 - 1;

  const fireLen = Math.floor(rate * 0.45);
  const fire = context.createBuffer(1, fireLen, rate);
  const fData = fire.getChannelData(0);
  for (let i = 0; i < fireLen; i++) {
    const t = i / fireLen;
    const crackle = Math.random() > 0.992 ? (Math.random() * 2 - 1) * 2.2 : 0;
    fData[i] = ((Math.random() * 2 - 1) * 0.45 + crackle) * Math.min(1, t / 0.06) * (1 - t) ** 1.3;
  }

  const sparkLen = Math.floor(rate * 0.28);
  const spark = context.createBuffer(1, sparkLen, rate);
  const sData = spark.getChannelData(0);
  for (let i = 0; i < sparkLen; i++) {
    const t = i / sparkLen;
    const spike = Math.random() > 0.96 ? (Math.random() * 2 - 1) * 2.8 : (Math.random() * 2 - 1) * 0.25;
    sData[i] = spike * (1 - t) ** 1.6;
  }
  set = { white, fire, spark };
  noiseBuffers.set(context, set);
  return set;
}
/** Shared white noise buffer for Web Audio synthesis across sfx.ts and audio.ts. */
export function getSharedNoiseBuffer(context: BaseAudioContext): AudioBuffer {
  return getNoiseSet(context).white;
}

/** Adds subtle high-passed air shimmer to blade swings for crisp steel feel. */
function synthBladeShimmer(state: EngineState, dest: AudioNode, pitch: number, gainScale: number) {
  const now = state.context.currentTime;
  const src = state.context.createBufferSource();
  src.buffer = getNoiseSet(state.context).white;
  const hp = state.context.createBiquadFilter();
  hp.type = "bandpass";
  hp.Q.value = 1.6;
  hp.frequency.setValueAtTime(2100 * pitch, now);
  hp.frequency.exponentialRampToValueAtTime(720 * pitch, now + 0.17);
  const env = state.context.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(Math.max(0.0001, 0.09 * gainScale), now + 0.045);
  env.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
  src.connect(hp).connect(env).connect(dest);
  src.start(now, Math.random() * 0.2, 0.19);
  src.onended = () => {
    src.disconnect();
    hp.disconnect();
    env.disconnect();
  };
}

/** Adds subtle warm sizzling crackle layered beneath fire pain and burst sounds. */
function synthFireSizzle(state: EngineState, dest: AudioNode, gainScale: number) {
  const now = state.context.currentTime;
  const src = state.context.createBufferSource();
  src.buffer = getNoiseSet(state.context).fire;
  const bp = state.context.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 1.1;
  bp.frequency.setValueAtTime(2600, now);
  bp.frequency.exponentialRampToValueAtTime(1100, now + 0.4);
  const env = state.context.createGain();
  env.gain.value = 0.22 * gainScale;
  src.connect(bp).connect(env).connect(dest);
  src.start(now);
  src.onended = () => {
    src.disconnect();
    bp.disconnect();
    env.disconnect();
  };
}

/** Adds crisp electric spark crackle burst for lightning strikes and shocks. */
function synthElectricCrackle(state: EngineState, dest: AudioNode, gainScale: number) {
  const now = state.context.currentTime;
  const src = state.context.createBufferSource();
  src.buffer = getNoiseSet(state.context).spark;
  const hp = state.context.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 1750;
  const env = state.context.createGain();
  env.gain.value = 0.26 * gainScale;
  src.connect(hp).connect(env).connect(dest);
  src.start(now);
  src.onended = () => {
    src.disconnect();
    hp.disconnect();
    env.disconnect();
  };
}

/** Instant zero-latency procedural Web Audio fallback when sample files are still loading or missing. */
function synthFallback(state: EngineState, event: SfxEvent, dest: AudioNode, volScale: number) {
  const now = state.context.currentTime;
  if (event === "ui_error" || event === "equip" || event === "shop_buy" || event === "gold_drop") {
    const osc = state.context.createOscillator();
    const env = state.context.createGain();
    osc.type = event === "ui_error" ? "sawtooth" : "triangle";
    const startFreq = event === "ui_error" ? 210 : event === "gold_drop" ? 1320 : event === "shop_buy" ? 660 : 440;
    const endFreq = event === "ui_error" ? 120 : startFreq * 1.25;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.11);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(Math.max(0.0001, 0.16 * volScale), now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    osc.connect(env).connect(dest);
    osc.start(now);
    osc.stop(now + 0.13);
    osc.onended = () => { osc.disconnect(); env.disconnect(); };
    return true;
  }
  if (event === "punch" || event === "jump" || event === "dodge" || event === "door_open" || event.startsWith("footstep")) {
    const src = state.context.createBufferSource();
    src.buffer = getNoiseSet(state.context).white;
    const filter = state.context.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = event === "door_open" ? 1.8 : 1.0;
    const baseFreq = event.startsWith("footstep") ? 360 : event === "door_open" ? 240 : 620;
    filter.frequency.setValueAtTime(baseFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(90, baseFreq * 0.45), now + 0.09);
    const env = state.context.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(Math.max(0.0001, 0.14 * volScale), now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
    src.connect(filter).connect(env).connect(dest);
    src.start(now, Math.random() * 0.2, 0.11);
    src.onended = () => { src.disconnect(); filter.disconnect(); env.disconnect(); };
    return true;
  }
  return false;
}

export interface PlaySfxOptions {
  volume?: number;
  rate?: number;
  pan?: number;
}

/** Plays a sound effect through the configured SFX/UI bus with variation and cooldown guards. */
export function playSfx(event: SfxEvent, opts: PlaySfxOptions = {}) {
  if (!engine || currentVolume <= 0 || activeVoices >= MAX_POLYPHONY) return;
  const state = engine;
  if (state.context.state === "closed") return;
  if (state.context.state === "suspended") {
    void state.context.resume().catch(() => {});
  }
  const def = SFX_DEFS[event];
  const nowMs = performance.now();
  if (def.cooldownMs && nowMs - (lastPlayedAt.get(event) ?? -1e9) < def.cooldownMs) return;
  lastPlayedAt.set(event, nowMs);

  const volScale = Math.max(0, Math.min(2.5, opts.volume ?? 1));
  if (volScale <= 0.01) return;

  const file = pickFile(event, def.files);
  const bus = def.bus === "ui" ? state.uiBus : state.sfxBus;

  const dispatch = (buffer: AudioBuffer | null) => {
    if (!engine || engine !== state || state.context.state === "closed" || activeVoices >= MAX_POLYPHONY) return;
    const now = state.context.currentTime;
    const gainJitter = def.gainJitter ? 1 + (Math.random() * 2 - 1) * def.gainJitter : 1;
    const pitchJitter = def.pitchJitter ? 1 + (Math.random() * 2 - 1) * def.pitchJitter : 1;
    const finalGain = def.gain * volScale * gainJitter;
    const finalRate = Math.max(0.4, Math.min(2.5, (opts.rate ?? def.rate) * pitchJitter));

    let outNode: AudioNode = bus;
    let panner: StereoPannerNode | null = null;
    if (opts.pan !== undefined && typeof state.context.createStereoPanner === "function") {
      panner = state.context.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
      panner.connect(bus);
      outNode = panner;
    }

    if (event === "shield_clash") {
      synthShieldClang(state, outNode, volScale);
      const secondary = state.buffers.get("shield_protect.wav");
      if (secondary) {
        const s2 = state.context.createBufferSource();
        const g2 = state.context.createGain();
        s2.buffer = secondary;
        s2.playbackRate.value = 1.22;
        g2.gain.value = 0.24 * volScale;
        s2.connect(g2).connect(outNode);
        s2.start(now, 0, 0.28);
        s2.onended = () => {
          s2.disconnect();
          g2.disconnect();
        };
      }
    } else if (event === "sword_swing" || event === "dagger_swing" || event === "heavy_swing") {
      synthBladeShimmer(state, outNode, finalRate, volScale);
    } else if (event === "fire_burn" || event === "fire_burst") {
      synthFireSizzle(state, outNode, volScale);
    } else if (event === "lightning_strike" || event === "lightning_zap") {
      synthElectricCrackle(state, outNode, volScale);
    }

    if (!buffer) {
      synthFallback(state, event, outNode, volScale);
      if (panner) setTimeout(() => panner?.disconnect(), 350);
      return;
    }

    const src = state.context.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = finalRate;

    const vGain = state.context.createGain();
    vGain.gain.value = finalGain;

    let tail: AudioNode = src;
    let filterNode: BiquadFilterNode | null = null;
    if (def.filter) {
      filterNode = state.context.createBiquadFilter();
      filterNode.type = def.filter.type;
      filterNode.frequency.value = def.filter.freq;
      if (def.filter.q !== undefined) filterNode.Q.value = def.filter.q;
      tail.connect(filterNode);
      tail = filterNode;
    }
    tail.connect(vGain).connect(outNode);
    activeVoices++;
    const duration = def.maxDuration ? Math.min(buffer.duration / finalRate, def.maxDuration) : buffer.duration / finalRate;
    src.start(now);
    if (def.maxDuration && buffer.duration / finalRate > def.maxDuration) {
      vGain.gain.setValueAtTime(finalGain, Math.max(now, now + duration - 0.06));
      vGain.gain.linearRampToValueAtTime(0.0001, now + duration);
      src.stop(now + duration + 0.01);
    }
    src.onended = () => {
      activeVoices = Math.max(0, activeVoices - 1);
      src.disconnect();
      filterNode?.disconnect();
      vGain.disconnect();
      panner?.disconnect();
    };
  };

  const cached = state.buffers.get(file);
  if (cached) {
    dispatch(cached);
  } else {
    void loadBuffer(state, file).then((buf) => {
      if (buf || event === "shield_clash" || synthFallback(state, event, bus, volScale)) {
        if (buf || event === "shield_clash") dispatch(buf);
      }
    });
  }
}

/** Distance-attenuated 3D spatial sound with horizontal stereo panning. */
export function playSpatialSfx(
  event: SfxEvent,
  source: { x: number; z: number },
  listener: { x: number; z: number },
  cameraRight?: { x: number; z: number },
  volumeScale = 1,
) {
  const dx = source.x - listener.x;
  const dz = source.z - listener.z;
  const dist = Math.hypot(dx, dz);
  if (dist >= SPATIAL_MAX_DIST) return;
  const atten = Math.max(0, 1 - dist / SPATIAL_MAX_DIST) ** 1.6;
  const pan =
    cameraRight && dist > 0.2
      ? Math.max(-0.85, Math.min(0.85, (dx * cameraRight.x + dz * cameraRight.z) / dist))
      : 0;
  playSfx(event, { volume: atten * volumeScale, pan });
}

/** Picks an appropriate weapon swing sound based on the equipped item ID. */
export function playWeaponSwing(itemId: ItemId | null | undefined) {
  if (!itemId) {
    playSfx("punch");
    return;
  }
  if (isShield(itemId)) {
    playSfx("punch");
    return;
  }
  const lower = itemId.toLowerCase();
  if (lower.includes("knife") || lower.includes("dagger") || lower.includes("shiv")) {
    playSfx("dagger_swing");
  } else if (
    lower.includes("maul") ||
    lower.includes("hammer") ||
    lower.includes("axe") ||
    lower.includes("glaive") ||
    lower.includes("cleaver") ||
    lower.includes("club")
  ) {
    playSfx("heavy_swing");
  } else if (lower.includes("bow")) {
    playSfx("dagger_swing", { rate: 1.4, volume: 0.9 });
  } else if (lower.includes("staff") || lower.includes("wand")) {
    playSfx("magic_shot");
  } else if (ITEM_DEFINITIONS[itemId]?.category === "weapon") {
    playSfx("sword_swing");
  } else {
    playSfx("punch");
  }
  const element = ITEM_DEFINITIONS[itemId]?.element;
  if (element === "fire") playSfx("fire_burst", { volume: 0.45, rate: 1.15 });
  else if (element === "lightning") playSfx("lightning_zap", { volume: 0.42 });
  else if (element === "poison") playSfx("poison_tick", { volume: 0.35 });
}

export type PainRole = "player" | "warrior" | "civilian" | "monster";

export interface PainSfxOptions {
  element?: "fire" | "lightning" | "poison" | null;
  dead?: boolean;
  female?: boolean;
  source?: { x: number; z: number };
  listener?: { x: number; z: number };
  camRight?: { x: number; z: number };
}

/** Role- and element-aware pain and death vocalizations (warriors grunt, civilians scream loudly). */
export function playPainSfx(role: PainRole, opts: PainSfxOptions = {}) {
  const { element = null, dead = false, female = false, source, listener, camRight } = opts;
  const trigger = (event: SfxEvent, volume = 1, rate?: number) => {
    if (role !== "player" && source && listener) {
      const dx = source.x - listener.x;
      const dz = source.z - listener.z;
      const dist = Math.hypot(dx, dz);
      if (dist >= SPATIAL_MAX_DIST) return;
      const atten = Math.max(0, 1 - dist / SPATIAL_MAX_DIST) ** 1.6;
      const pan =
        camRight && dist > 0.2
          ? Math.max(-0.85, Math.min(0.85, (dx * camRight.x + dz * camRight.z) / dist))
          : 0;
      playSfx(event, { volume: atten * volume, pan, rate });
    } else {
      playSfx(event, { volume, rate });
    }
  };

  if (role === "civilian") {
    const rate = female ? 1.13 : 0.97;
    trigger(dead ? "civilian_death" : "civilian_scream", dead ? 1.15 : 1.05, rate);
  } else if (role === "warrior" || role === "player") {
    const rate = female ? 1.12 : 1.0;
    trigger(dead ? "warrior_death" : "warrior_hurt", dead ? 1.05 : 0.95, rate);
  } else {
    trigger(dead ? "monster_down" : "monster_hurt", dead ? 1.05 : 0.95);
  }

  if (element === "fire") {
    trigger(dead ? "fire_burst" : "fire_burn", dead ? 1.0 : 0.85);
  } else if (element === "lightning") {
    trigger(dead ? "lightning_strike" : "lightning_zap", dead ? 1.0 : 0.88);
  } else if (element === "poison") {
    trigger("poison_tick", dead ? 0.85 : 0.72);
  }
}
