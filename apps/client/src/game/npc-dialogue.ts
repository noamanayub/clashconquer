import { isCastleGuardian, type NpcJob, type NpcState } from "@clash/shared";

export type NpcDialogueMood = "chat" | "warn" | "combat";

export interface NpcDialogueLine {
  text: string;
  mood: NpcDialogueMood;
}

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function pick(pool: readonly string[], seed: number): string {
  return pool[seed % pool.length] ?? pool[0]!;
}

const COMBAT_SKELETON: readonly string[] = [
  "Turn back! This vault claims all intruders!",
  "My blade still answers the dead king's call!",
  "No living soul crosses these stones!",
];

const LOW_HP_SKELETON: readonly string[] = [
  "My bones crack, yet my oath holds!",
  "You break armor, not my endless watch!",
];

const COMBAT_DEO: readonly string[] = [
  "Burn before my wrath, tiny mortal!",
  "You dare step into my valley of ash?",
  "The mountain itself strikes you down!",
];

const LOW_HP_DEO: readonly string[] = [
  "Still I burn! Come closer and face my fire!",
  "You cracked the stone, not the flame inside!",
];

const COMBAT_DRAGON: readonly string[] = [
  "Kneel beneath my wings, little intruder!",
  "My embers will sweep you from this ridge!",
  "You came far just to meet dragonfire!",
];

const LOW_HP_DRAGON: readonly string[] = [
  "My scales bleed, yet my fury rises!",
  "One last breath is all I need to end you!",
];

const COMBAT_ORC: readonly string[] = [
  "Step up! Show me what steel you carry!",
  "Our camp stands! Bring your best swing!",
  "Strength decides who walks away today!",
];

const LOW_HP_ORC: readonly string[] = [
  "Ha! Good hit! Now take mine!",
  "Not down yet! Keep fighting me!",
];

const COMBAT_GOBLIN: readonly string[] = [
  "Get out! This shiny loot is ours!",
  "Watch your shins, big walker!",
  "Hehe, try catching me first!",
];

const LOW_HP_GOBLIN: readonly string[] = [
  "Ow! Stop swinging so hard!",
  "Hey! That actually hurt! Back off!",
];

const COMBAT_ELF: readonly string[] = [
  "Lower your weapon or face the glade's arrows!",
  "You broke the peace of these woods!",
  "We defend our canopy without hesitation!",
];

const LOW_HP_ELF: readonly string[] = [
  "My bow shakes, yet I will not yield the grove!",
  "Retreat while mercy still remains!",
];

const COMBAT_GUARD: readonly string[] = [
  "Stand down now by order of the watch!",
  "Drop your weapon before this gets worse!",
  "I will keep this street safe! En garde!",
];

const LOW_HP_GUARD: readonly string[] = [
  "Watchmen, to me! I am wounded!",
  "I am bleeding, yet I will hold the line!",
];

const COMBAT_OUTLAW: readonly string[] = [
  "Wrong alley, stranger! Empty your pockets!",
  "You picked the wrong day to test me!",
  "Let us see who leaves this yard standing!",
];

const LOW_HP_OUTLAW: readonly string[] = [
  "Tch! You hit harder than you look!",
  "Back off, before I pull a dirty trick!",
];

const COMBAT_VILLAGER: readonly string[] = [
  "Stop! You leave me no choice but to fight!",
  "Back off! Leave our village alone!",
  "Somebody call the watch! Stand back!",
];

const LOW_HP_VILLAGER: readonly string[] = [
  "Please stop! I am barely standing!",
  "Help! Someone pull them off me!",
];

const FLEE_LINES: readonly string[] = [
  "Stay back! Someone call the watch!",
  "Leave me alone, I do not want to fight!",
  "Run! Get out of here while you can!",
];

const SLEEP_LINES: readonly string[] = [
  "Five more minutes... I worked all day.",
  "Mm... wake me when the sun climbs higher.",
  "Too tired to talk right now, traveler.",
];

const SIT_LINES: readonly string[] = [
  "Pull up a chair and rest your feet a while.",
  "Long day on the road, is it not?",
  "Nothing beats sitting down after hard work.",
];

const IDLE_SKELETON: readonly string[] = [
  "Step closer to the vault and meet my steel.",
  "I keep silent watch for the dead crown.",
  "Move along, mortal. Nothing here is yours.",
];

const IDLE_DEO: readonly string[] = [
  "Tread carefully in my molten valley, mortal.",
  "You smell of the surface gate. Turn back.",
  "I have waited ages beneath these trees.",
];

const IDLE_DRAGON: readonly string[] = [
  "Your scent reached my perch long ago.",
  "Speak softly if you value your shadow.",
  "This sky belongs to my wings, traveler.",
];

const IDLE_ELF: readonly string[] = [
  "Walk gently beneath our boughs, outsider.",
  "The forest listens to every step you take.",
  "Keep your blade sheathed inside the glade.",
];

const IDLE_GOBLIN: readonly string[] = [
  "Hey, got any shiny coins to trade?",
  "Do not step on our traps, tall one!",
  "Keep your hands off our salvage piles!",
];

const IDLE_ORC: readonly string[] = [
  "Only the strong walk freely in this camp.",
  "State your business here, traveler.",
  "Respect our fires and we stay even.",
];

const FRIEND_LINES: readonly string[] = [
  "Good to see you again, my friend!",
  "Always glad when you stop by to talk.",
  "Hey friend! Need a hand with anything?",
];

const JOB_LINES: Record<NpcJob, readonly string[]> = {
  farmer: [
    "Good soil today! Care to help with the crops?",
    "Harvest keeps us all fed around here.",
    "Mind the sprouts while you walk through!",
  ],
  smith: [
    "Steel stays hot if you swing it right.",
    "Need your blade mended or a fresh edge?",
    "Watch the sparks near the anvil!",
  ],
  teacher: [
    "Knowledge sharpens a mind better than iron.",
    "Ask freely if you want to learn the runes.",
    "Have you studied the valley maps yet?",
  ],
  warrior: [
    "Keep the peace and we stay on good terms.",
    "The roads stay safe while we keep watch.",
    "Seen any trouble near the outer walls?",
  ],
  magician: [
    "The arcane wards hum steady tonight.",
    "Stay clear of the ley rings unless trained.",
    "Magic obeys discipline, never haste.",
  ],
  merchant: [
    "Fine goods here! Step up and have a look.",
    "Got coins to spend or wares to sell?",
    "Best prices you will find on this road!",
  ],
  miner: [
    "Deep rock pays well to steady hands.",
    "Mind your head near the mine timbers.",
    "Found good ore veins down in the shaft.",
  ],
  healer: [
    "Rest a moment if you are feeling battered.",
    "My herbs can patch up most battlefield cuts.",
    "Do not wander hurt past the village gate.",
  ],
  criminal: [
    "Keep your voice low around the watch.",
    "Looking for something quiet to trade?",
    "Stay sharp or these walls swallow you whole.",
  ],
  jail_guard: [
    "Keep moving. No loitering near the cells.",
    "Follow the rules and stay out of irons.",
    "My eyes stay on every corridor here.",
  ],
  woodcutter: [
    "Timber is ready for anyone building today.",
    "Stand clear when the axe swings down!",
    "Good oak takes patience to haul cleanly.",
  ],
  stonebreaker: [
    "Fresh stone for the village walls today.",
    "Watch for flying chips by the quarry!",
    "Heavy lifting keeps a body strong.",
  ],
  builder: [
    "Give me sturdy beams and I raise a roof.",
    "Every beam here needs to sit dead level.",
    "Mind the planks while we finish this frame.",
  ],
  hunter: [
    "Tracks were fresh along the treeline.",
    "Keep upwind if you stalk wild deer.",
    "Good hides fetch fair coin at market.",
  ],
  fool: [
    "Care to watch me juggle three apples?",
    "A grin costs nothing! Spare a cheer?",
    "Careful, I am sharper than my funny hat!",
  ],
};

const SNOW_LINES: readonly string[] = [
  "Cold wind out today! Keep your coat tight.",
  "Warm up by the brazier before moving on.",
];

const DESERT_LINES: readonly string[] = [
  "The sun bites hard. Drink plenty of water!",
  "Sand gets into everything out in this heat.",
];

const COMBAT_ACTIVITY_RE = /fight|attack|strike|purs|chase|hunt|spar/i;
const FLEE_ACTIVITY_RE = /flee|run|panic|escape/i;
const SLEEP_ACTIVITY_RE = /sleep|nap|bed|rest/i;
const SIT_ACTIVITY_RE = /sit|bench|chair|table|drink|tavern/i;

function formatItemName(raw: string): string {
  return raw.replace(/_/g, " ");
}

export function getNpcDialogueLine(
  npc: NpcState,
  opts: { isFightingNow: boolean; inFight: boolean },
): NpcDialogueLine {
  const seed = hashId(npc.id);
  const activity = npc.activity ?? "";
  const isFighting =
    opts.isFightingNow ||
    opts.inFight ||
    Boolean(npc.attack) ||
    npc.arenaActivity === "fighting" ||
    COMBAT_ACTIVITY_RE.test(activity);
  const hpRatio = npc.health / Math.max(1, npc.hp);
  const isLowHp = hpRatio < 0.35;
  const isSkeleton = isCastleGuardian(npc.id);

  // 1. Live server speech always takes priority
  const liveSaying = npc.saying?.trim();
  if (liveSaying) {
    return {
      text: liveSaying,
      mood: isFighting ? "combat" : "chat",
    };
  }

  // 2. Active combat / attacking
  if (isFighting) {
    if (isSkeleton) {
      return {
        text: pick(isLowHp ? LOW_HP_SKELETON : COMBAT_SKELETON, seed),
        mood: "combat",
      };
    }
    if (npc.race === "deo") {
      return {
        text: pick(isLowHp ? LOW_HP_DEO : COMBAT_DEO, seed),
        mood: "combat",
      };
    }
    if (npc.race === "dragon") {
      return {
        text: pick(isLowHp ? LOW_HP_DRAGON : COMBAT_DRAGON, seed),
        mood: "combat",
      };
    }
    if (npc.race === "orc") {
      return {
        text: pick(isLowHp ? LOW_HP_ORC : COMBAT_ORC, seed),
        mood: "combat",
      };
    }
    if (npc.race === "goblin") {
      return {
        text: pick(isLowHp ? LOW_HP_GOBLIN : COMBAT_GOBLIN, seed),
        mood: "combat",
      };
    }
    if (npc.race === "elf") {
      return {
        text: pick(isLowHp ? LOW_HP_ELF : COMBAT_ELF, seed),
        mood: "combat",
      };
    }
    if (npc.job === "warrior" || npc.job === "magician" || npc.job === "jail_guard") {
      return {
        text: pick(isLowHp ? LOW_HP_GUARD : COMBAT_GUARD, seed),
        mood: "combat",
      };
    }
    if (npc.job === "criminal" || npc.criminal) {
      return {
        text: pick(isLowHp ? LOW_HP_OUTLAW : COMBAT_OUTLAW, seed),
        mood: "combat",
      };
    }
    return {
      text: pick(isLowHp ? LOW_HP_VILLAGER : COMBAT_VILLAGER, seed),
      mood: "combat",
    };
  }

  // 3. Fleeing
  if (FLEE_ACTIVITY_RE.test(activity)) {
    return { text: pick(FLEE_LINES, seed), mood: "warn" };
  }

  // 4. Resting / sitting
  if (npc.pose === "sleeping" || SLEEP_ACTIVITY_RE.test(activity)) {
    return { text: pick(SLEEP_LINES, seed), mood: "chat" };
  }
  if (npc.pose === "sitting" || SIT_ACTIVITY_RE.test(activity)) {
    return { text: pick(SIT_LINES, seed), mood: "chat" };
  }

  // 5. Monster Valley races & skeletons (non-combat)
  if (isSkeleton) {
    return { text: pick(IDLE_SKELETON, seed), mood: "warn" };
  }
  if (npc.race === "deo") {
    return { text: pick(IDLE_DEO, seed), mood: "warn" };
  }
  if (npc.race === "dragon") {
    return { text: pick(IDLE_DRAGON, seed), mood: "warn" };
  }
  if (npc.race === "elf") {
    return { text: pick(IDLE_ELF, seed), mood: "chat" };
  }
  if (npc.race === "goblin") {
    return { text: pick(IDLE_GOBLIN, seed), mood: "warn" };
  }
  if (npc.race === "orc") {
    return { text: pick(IDLE_ORC, seed), mood: "warn" };
  }

  // 6. Friends
  if (npc.friend) {
    return { text: pick(FRIEND_LINES, seed), mood: "chat" };
  }

  // 7. Carrying goods
  if (npc.carrying) {
    return {
      text: `Hauling ${formatItemName(npc.carrying)} to market. Mind your step!`,
      mood: "chat",
    };
  }

  // 8. Climate flavor for snow/desert residents, or role-based greeting
  if (npc.climate === "snow" && seed % 2 === 0) {
    return { text: pick(SNOW_LINES, seed), mood: "chat" };
  }
  if (npc.climate === "desert" && seed % 2 === 0) {
    return { text: pick(DESERT_LINES, seed), mood: "chat" };
  }

  const jobPool = JOB_LINES[npc.job] ?? JOB_LINES.farmer;
  return {
    text: pick(jobPool, seed),
    mood: npc.job === "jail_guard" || npc.job === "criminal" ? "warn" : "chat",
  };
}
