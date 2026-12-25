/** Every spoken line, and how long it takes to say. The clip is public/audio/story/voice-<id>.mp3 (docs/tools/render_story_audio.py); the shot says when it starts and shows it as a caption. */
export type Speaker = "narrator" | "hero" | "deo" | "window";
export const VOICES = {
  lahore: { who: "narrator", seconds: 4.6, caption: "Lahore, Pakistan. An ordinary evening." },
  street: { who: "narrator", seconds: 6.2, caption: "Milk. Bread. One message from home: “Come back soon.”" },
  blackout: { who: "hero", seconds: 2.4, caption: "“The power’s gone… again?”" },
  redsky: { who: "hero", seconds: 1.9, caption: "“What’s happening to the sky?”" },
  window: { who: "narrator", seconds: 2.8, caption: "A window opened, where the stars should be." },
  found: { who: "window", seconds: 3.1, caption: "“Player one. Found.”" },
  taken: { who: "hero", seconds: 2.3, caption: "“No… no! Let me go!”" },
  wake: { who: "hero", seconds: 3.0, caption: "“Where… where am I?”" },
  eyes: { who: "hero", seconds: 0.9, caption: "“Who’s there?”" },
  roar: { who: "deo", seconds: 6.0, caption: "“Aadam bu! Aadam bu! I smell a human!”" },
  chase: { who: "hero", seconds: 2.6, caption: "“Don’t look back. Don’t look back!”" },
  cliff: { who: "hero", seconds: 1.4, caption: "“No way out!”" },
  plan: { who: "hero", seconds: 4.0, caption: "“Too heavy. It won’t be able to stop.”" },
  charge: { who: "hero", seconds: 1.4, caption: "“Come on, then!”" },
  quiet: { who: "narrator", seconds: 2.2, caption: "He let the cliff do the fighting." },
  arrival: { who: "narrator", seconds: 3.8, caption: "Beyond the trees: smoke, fires, people." },
  gate: { who: "hero", seconds: 2.4, caption: "“People… real people.”" },
  door: { who: "hero", seconds: 2.6, caption: "“Hello? Is anyone home?”" },
  pick: { who: "narrator", seconds: 4.4, caption: "Clothes, folded and waiting. Just his size." },
  change: { who: "narrator", seconds: 3.2, caption: "Behind the screen, he left the last of Lahore." },
  sword: { who: "narrator", seconds: 2.9, caption: "And a sword that had waited even longer." },
  ready: { who: "hero", seconds: 2.5, caption: "“All right. Let’s go.”" },
  title: { who: "narrator", seconds: 1.8, caption: "Your story starts here." },
} as const satisfies Record<string, { who: Speaker; seconds: number; caption: string }>;
export type VoiceId = keyof typeof VOICES;
