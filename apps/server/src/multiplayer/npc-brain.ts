import type { NpcJob, Personality } from "@clash/shared";

export type BrainIntent = "work" | "socialize" | "patrol" | "assist" | "flee" | "train" | "wander" | "outlaw";

export interface DetectedEntity {
  id: string;
  name: string;
  x: number;
  z: number;
  dist: number;
  hostile: boolean;
  injured: boolean;
  isPlayer: boolean;
}

export interface NpcPerception {
  nearestPlayer: DetectedEntity | null;
  nearestNpc: DetectedEntity | null;
  nearestThreat: DetectedEntity | null;
  nearestAllyInNeed: DetectedEntity | null;
  nearbyNpcCount: number;
  nearbyPlayerCount: number;
}

export interface BrainInputs {
  hp01: number;
  threat01: number;
  social01: number;
  duty01: number;
  ambition01: number;
  aggression01: number;
}

export interface SomNeuron {
  id: string;
  weights: readonly [number, number, number, number, number, number];
}

// 3x3 Self-Organizing Map (SOM) prototypes in 6D feature space: [hp, threat, social, duty, ambition, aggression]
const BASE_SOM_NEURONS: readonly SomNeuron[] = [
  { id: "calm_duty", weights: [0.95, 0.05, 0.25, 0.90, 0.40, 0.25] },
  { id: "social_cluster", weights: [0.90, 0.05, 0.88, 0.45, 0.45, 0.20] },
  { id: "curious_watch", weights: [0.90, 0.22, 0.72, 0.55, 0.55, 0.35] },
  { id: "alert_patrol", weights: [0.85, 0.48, 0.35, 0.80, 0.50, 0.55] },
  { id: "support_ally", weights: [0.82, 0.65, 0.65, 0.75, 0.55, 0.65] },
  { id: "combat_surge", weights: [0.80, 0.85, 0.30, 0.60, 0.75, 0.90] },
  { id: "evasive_flight", weights: [0.35, 0.92, 0.15, 0.20, 0.25, 0.15] },
  { id: "arena_ambition", weights: [0.92, 0.10, 0.30, 0.35, 0.92, 0.72] },
  { id: "rest_recovery", weights: [0.32, 0.15, 0.20, 0.70, 0.25, 0.20] },
];

// Compact 6->6->6 feed-forward neural policy weights (input -> hidden tanh -> intent logits)
// Inputs: [hp01, threat01, social01, duty01, ambition01, aggression01]
const W_IH: readonly (readonly number[])[] = [
  [0.8, -1.6, 0.2, 0.6, 0.1, -0.5],   // h0: safety / vigor
  [-0.9, 1.8, -0.2, -0.5, -0.2, -0.8], // h1: fear / flight drive
  [0.3, -0.7, 1.6, -0.3, 0.2, -0.3],  // h2: social curiosity
  [0.4, 1.1, 0.4, 0.9, 0.2, 1.3],     // h3: protector / assist drive
  [0.5, 0.6, 0.3, 1.2, 0.3, 0.4],     // h4: patrol / vigilance
  [0.7, -0.8, 0.1, -0.4, 1.5, 0.9],   // h5: ambition / training
];

// Output intents order: ["work", "socialize", "patrol", "assist", "flee", "train"]
const POLICY_INTENTS = ["work", "socialize", "patrol", "assist", "flee", "train"] as const;
const W_HO: readonly (readonly number[])[] = [
  [1.1, -1.2, -0.3, 0.1, 0.7, -0.3],  // work
  [0.3, -0.9, 1.5, 0.1, 0.1, -0.2],   // socialize
  [0.2, 0.3, 0.3, 0.8, 1.3, 0.1],     // patrol
  [0.3, 0.2, 0.2, 1.6, 0.6, 0.3],     // assist
  [-1.1, 1.9, -0.4, -0.6, -0.3, -0.8], // flee
  [0.5, -0.9, -0.1, 0.2, -0.2, 1.5],  // train
];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function emptyPerception(): NpcPerception {
  return {
    nearestPlayer: null,
    nearestNpc: null,
    nearestThreat: null,
    nearestAllyInNeed: null,
    nearbyNpcCount: 0,
    nearbyPlayerCount: 0,
  };
}

export function buildBrainInputs(
  hpFraction: number,
  personality: Personality,
  job: NpcJob,
  perception: NpcPerception,
  onDuty: boolean,
): BrainInputs {
  const threatDist = perception.nearestThreat?.dist ?? 99;
  const threatProx = perception.nearestThreat ? clamp01(1 - threatDist / 16) : 0;
  const nearestSocialDist = Math.min(
    perception.nearestNpc?.dist ?? 99,
    perception.nearestPlayer?.dist ?? 99,
  );
  const socialProx = nearestSocialDist < 14 ? clamp01(1 - nearestSocialDist / 14) : 0;
  const crowdBoost = clamp01((perception.nearbyNpcCount + perception.nearbyPlayerCount) / 4);
  const isGuard = job === "warrior" || job === "magician" || job === "jail_guard";
  return {
    hp01: clamp01(hpFraction),
    threat01: clamp01(threatProx * (perception.nearestAllyInNeed ? 1.15 : 1)),
    social01: clamp01(socialProx * 0.65 + crowdBoost * 0.35),
    duty01: clamp01((onDuty ? 0.78 : 0.35) + (isGuard ? 0.15 : 0)),
    ambition01: clamp01(personality.ambition),
    aggression01: clamp01(personality.aggression),
  };
}

/** Per-NPC adaptive Self-Organizing Map (SOM) + Feed-Forward Neural Policy Scorer. */
export class NpcNeuralSom {
  private readonly somWeights: [number, number, number, number, number, number][];
  lastSomState = "calm_duty";

  constructor() {
    this.somWeights = BASE_SOM_NEURONS.map((n) => [...n.weights]);
  }

  /** Finds Best-Matching Unit (BMU) in the 3x3 SOM for the current 6D perception state. */
  classifySom(inputs: BrainInputs): string {
    const x: [number, number, number, number, number, number] = [
      inputs.hp01,
      inputs.threat01,
      inputs.social01,
      inputs.duty01,
      inputs.ambition01,
      inputs.aggression01,
    ];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let k = 0; k < this.somWeights.length; k++) {
      const w = this.somWeights[k]!;
      let d = 0;
      for (let j = 0; j < 6; j++) {
        const diff = x[j]! - w[j]!;
        d += diff * diff;
      }
      if (d < bestDist) {
        bestDist = d;
        bestIdx = k;
      }
    }
    this.lastSomState = BASE_SOM_NEURONS[bestIdx]!.id;
    return this.lastSomState;
  }

  /** Hebbian/Kohonen adaptation: nudges the winning BMU toward observed experience. */
  learn(inputs: BrainInputs, rate = 0.04) {
    const state = this.classifySom(inputs);
    const idx = BASE_SOM_NEURONS.findIndex((n) => n.id === state);
    if (idx < 0) return;
    const w = this.somWeights[idx]!;
    const x = [inputs.hp01, inputs.threat01, inputs.social01, inputs.duty01, inputs.ambition01, inputs.aggression01];
    for (let j = 0; j < 6; j++) {
      w[j] = clamp01(w[j]! + rate * (x[j]! - w[j]!));
    }
  }

  /** Evaluates the neural policy + SOM state + current-intent inertia to select an autonomous action. */
  decide(
    inputs: BrainInputs,
    currentIntent: BrainIntent,
    options: { guard: boolean; combatant: boolean; canTrain: boolean; hasTargetEntity: boolean; hasThreat: boolean; hasAllyInNeed: boolean },
  ): { intent: BrainIntent; somState: string; scores: Record<string, number> } {
    const somState = this.classifySom(inputs);
    const x = [inputs.hp01, inputs.threat01, inputs.social01, inputs.duty01, inputs.ambition01, inputs.aggression01];

    // Hidden layer (tanh activation)
    const hidden = W_IH.map((row) => {
      let sum = 0;
      for (let j = 0; j < 6; j++) sum += row[j]! * x[j]!;
      return Math.tanh(sum);
    });

    // Output logits + SOM state priors + hysteresis
    const scores: Record<string, number> = {};
    let bestIntent: BrainIntent = "work";
    let bestScore = -Infinity;

    for (let o = 0; o < POLICY_INTENTS.length; o++) {
      const intent = POLICY_INTENTS[o]!;
      const row = W_HO[o]!;
      let logit = 0;
      for (let h = 0; h < 6; h++) logit += row[h]! * hidden[h]!;

      // Domain & perception masks so invalid actions never win
      if (intent === "socialize" && !options.hasTargetEntity) logit = -99;
      if (intent === "assist" && !options.hasAllyInNeed && !(options.guard && options.hasThreat)) logit = -99;
      if (intent === "flee" && (!options.hasThreat || (options.guard && inputs.hp01 > 0.35))) logit = -99;
      if (intent === "train" && !options.canTrain) logit = -99;

      // SOM cognitive-state priors
      if (somState === "social_cluster" && intent === "socialize") logit += 0.55;
      if (somState === "curious_watch" && (intent === "patrol" || intent === "socialize")) logit += 0.45;
      if (somState === "support_ally" && intent === "assist") logit += 0.75;
      if (somState === "combat_surge" && (intent === "assist" || intent === "patrol")) logit += 0.65;
      if (somState === "evasive_flight" && intent === "flee") logit += 0.95;
      if (somState === "calm_duty" && intent === "work") logit += 0.50;
      if (somState === "arena_ambition" && intent === "train") logit += 0.60;

      // Guard / combatant bias
      if (options.guard && intent === "patrol") logit += 0.45;
      if (options.guard && options.hasThreat && intent === "assist") logit += 0.65;
      if (!options.guard && !options.combatant && options.hasThreat) {
        if (intent === "flee") logit += 2.2;
        if (intent === "patrol") logit = -99;
      }

      // Hysteresis: small inertia bonus prevents rapid flip-flopping
      if (intent === currentIntent) logit += 0.28;

      scores[intent] = Math.round(logit * 1000) / 1000;
      if (logit > bestScore) {
        bestScore = logit;
        bestIntent = intent;
      }
    }

    return { intent: bestIntent, somState, scores };
  }
}
