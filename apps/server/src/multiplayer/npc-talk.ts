import { VILLAGE_FOOL_ID, hashId, seededRandom, type NpcDefinition, type NpcJob, type Personality } from "@clash/shared";

export const TEASE_AGAIN_MS = 6 * 60_000;
export const GREET_AGAIN_MS = 5 * 60_000;
const LINE_MS = 3400, PLAYER_QUIET_MS = 15_000;

/** Who jokes about clothes: a gentle soul finds something nice to say, a bold one teases, the rest keep quiet. */
export function humour({ aggression, ambition, bravery }: Personality): "kind" | "joker" | "quiet" {
  return aggression < 0.35 ? "kind" : ambition + bravery > 0.9 ? "joker" : "quiet";
}
const TITLES = new Set(["Old", "Elder", "Sister", "Brother", "Mother", "Father", "Captain", "Warden", "Guard", "Professor", "Sentinel", "Marshal", "Master", "Mistress", "Sir", "Dame"]);
export function firstName(name: string) {
  const words = name.split(" ");
  return TITLES.has(words[0]!) && words.length > 1 ? `${words[0]} ${words[1]}` : words[0]!;
}

// The jokes are about the clothes and nothing else.
const TEASE_SKIRT = [
  "Is it washday, or did your aunt lend you that skirt?",
  "Mind the puddles, friend. Hems drink water.",
  "Ha! My sister has that very dress. She wears it to church.",
  "Lost a bet, did we? Pay up with pride!",
];
const TEASE_BRACES = [
  "Did your brother lend you those? He'll want them back by market day.",
  "Ha! Those braces could hold up the bridge.",
  "Off to plough the north field, are we?",
  "My uncle has been hunting high and low for that shirt!",
];
const COMPLIMENTS = [
  "Suits you better than it suits me.",
  "That is a good colour on you.",
  "Fine stitching, that. Wear it well.",
  "Wear what you like, I say. It looks grand.",
];
const TEASE_FOOL = [
  "Tam! Is it washday, or did your aunt lend you that skirt?",
  "Tam, your hem is showing. All of it.",
  "Ha! Careful on the stairs in that, Tam.",
  "Is that my wife's Sunday dress, Tam?",
];
const PRAISE_FOOL = ["You brighten the whole street, Tam.", "Lovely frock today, Tam.", "Give us a twirl, Tam!"];
const FOOL_ANSWERS = [
  "She did, and she wants it back by Sunday!",
  "Jealous? I can ask if they have your size!",
  "It twirls! Do your breeches twirl? They do not!",
  "One copper a laugh, two for a dance!",
  "Thank you, thank you, I am here all week!",
];
const LAUGHS = ["Ha ha! Good one.", "Hee hee!", "Oh, leave off, I am laughing too hard."];

const TRADE: Partial<Record<NpcJob, { ask: string; answers: readonly string[]; to: readonly string[] }>> = {
  hunter: { ask: "Any luck with the hunt?", answers: ["The deer heard me coming. Again.", "A good one. Meat for Clara, hide for Mira.", "Patience and a dry bowstring, that's all it is."], to: ["Clara sells what I bring in. Try the Hearth Oven.", "Walk softly out west. The deer are grazing."] },
  farmer: { ask: "How do the fields look?", answers: ["Thirsty. I could use a day of rain.", "Coming up nicely, if the crows let them.", "My back says plenty, my barn says not yet."], to: ["Mind the seedlings, would you?", "Try the corn. Picked this morning."] },
  merchant: { ask: "How is trade?", answers: ["Steady. They always look twice and buy once.", "Better than last week, thank the road.", "Ask me when I have counted the takings."], to: ["Have a look. Looking is free.", "Fair prices here, ask anyone."] },
  smith: { ask: "Is that hammer of yours ever quiet?", answers: ["Only when the iron runs out.", "Hot work, but the blades sell.", "It stops when I do."], to: ["Dull edge? Bring it by the forge."] },
  miner: { ask: "How deep are you now?", answers: ["Deep enough to miss my supper.", "Good seam today. Heavy, too."], to: ["Watch your step near the shaft."] },
  stonebreaker: { ask: "Still breaking rocks?", answers: ["The rocks are winning.", "Slate splits clean if you ask it nicely."], to: ["Mind the chips, they fly."] },
  woodcutter: { ask: "How goes the chopping?", answers: ["One tree less, a hundred to go.", "The yard sells it faster than I fell it."], to: ["If you hear a crack, step back."] },
  builder: { ask: "Will it ever be finished?", answers: ["When the timber comes, and not before.", "Straight walls take time, friend."], to: ["Need a wall? I know a fellow. Me."] },
  healer: { ask: "Many sick folk today?", answers: ["Two coughs and one heartbreak.", "Fewer, now they boil their water."], to: ["You look pale. Drink something warm."] },
  teacher: { ask: "Are the little ones learning?", answers: ["They can count to ten. Mostly in order.", "Reading today, mischief tomorrow."], to: ["Never too late to learn your letters."] },
  warrior: { ask: "Quiet watch?", answers: ["Quiet is how I like it.", "One lost goat. Case closed."], to: ["Keep the peace, traveller."] },
  magician: { ask: "Are the wards holding?", answers: ["Humming like bees.", "They hold. My patience is another matter."], to: ["The wards hold. Sleep easy."] },
};
const OPINIONS: Record<ReturnType<typeof humour>, readonly string[]> = {
  kind: ["I do like this town.", "Come by for supper some day.", "The evenings are lovely just now."],
  joker: ["I would tell you a joke, but the last one is still walking.", "If work were bread I'd be round as a barrel.", "My boots have seen more road than the caravan."],
  quiet: ["Long day.", "Well. Back to it soon.", "The road was dusty."],
};
const AGREE: Record<ReturnType<typeof humour>, readonly string[]> = {
  kind: ["That is good to know, thank you.", "Well, isn't that something."],
  joker: ["Ha! I'll believe it when I trip over it.", "Tell that to my purse."],
  quiet: ["So I heard.", "Hm. Good to know."],
};

export interface Talker { def: NpcDefinition; personality: Personality }
export interface Passerby {
  id: string; name: string; friends?: ReadonlySet<string>; stars: number; level: number; weapon?: string;
  /** wears the other sex's cut, and whether that cut is a skirt */
  tease?: "skirt" | "braces";
}
const partOfDay = (minute: number) => minute < 5 * 60 || minute >= 18 * 60 ? "Evening" : minute < 12 * 60 ? "Morning" : "Good day";

/** Short exchanges between townsfolk and greetings for players. Everything here is rate-limited. */
export class TownTalk {
  private readonly random = seededRandom(0x7a1c_0de5);
  private readonly focusOf = new Map<string, { id: string; until: number; chat: boolean }>();
  private readonly quietUntil = new Map<string, number>();
  private readonly met = new Map<string, number>();
  private queue: { who: string; text: string; at: number }[] = [];
  private sweepAt = 0;
  constructor(private readonly say: (id: string, text: string, now: number, ms: number) => void) {}

  private pick<T>(list: readonly T[]) { return list[Math.floor(this.random() * list.length)]!; }
  tick(now: number) {
    if (this.queue.length) {
      for (const { who, text, at } of this.queue) if (now >= at) this.say(who, text, now, LINE_MS - 200);
      this.queue = this.queue.filter(({ at }) => now < at);
    }
    if (now < this.sweepAt) return;
    this.sweepAt = now + 60_000;
    for (const map of [this.met, this.quietUntil]) for (const [key, until] of map) if (until <= now) map.delete(key);
    for (const [key, { until }] of this.focusOf) if (until <= now) this.focusOf.delete(key);
  }
  /** whom this person is turned to right now */
  focus(id: string, now: number) { const focus = this.focusOf.get(id); return focus && focus.until > now ? focus : undefined; }
  /** something more pressing came up */
  end(id: string) {
    const focus = this.focusOf.get(id);
    if (!focus) return;
    this.focusOf.delete(id);
    if (!focus.chat) return;
    this.focusOf.delete(focus.id);
    this.queue = this.queue.filter(({ who }) => who !== id && who !== focus.id);
  }

  free(id: string, now: number) { return !this.focus(id, now) && now >= (this.quietUntil.get(id) ?? 0); }
  /** two people meet: a greeting, a bit of news or shop talk, an answer */
  meet(a: Talker, b: Talker, minute: number, news: readonly string[], now: number) {
    if (!this.free(a.def.id, now) || !this.free(b.def.id, now)) return false;
    const lines = a.def.id === VILLAGE_FOOL_ID ? this.withFool(b, a) : b.def.id === VILLAGE_FOOL_ID ? this.withFool(a, b) : this.smallTalk(a, b, minute, news);
    lines.forEach(([who, text], i) => this.queue.push({ who: who.def.id, text, at: now + 700 + i * LINE_MS }));
    const until = now + 700 + lines.length * LINE_MS;
    for (const [one, other] of [[a, b], [b, a]] as const) {
      this.focusOf.set(one.def.id, { id: other.def.id, until, chat: true });
      this.quietUntil.set(one.def.id, until + (one.def.id === VILLAGE_FOOL_ID ? 20_000 : 60_000) + this.random() * 90_000);
    }
    return true;
  }
  private smallTalk(a: Talker, b: Talker, minute: number, news: readonly string[]): [Talker, string][] {
    const hello = `${partOfDay(minute)}, ${firstName(b.def.name)}.`, trade = TRADE[b.def.job], roll = this.random();
    if (news.length && roll < 0.45) return [[a, `${hello} ${this.pick(news)}`], [b, this.pick(AGREE[humour(b.personality)])]];
    if (trade && roll < 0.8) return [[a, `${hello} ${trade.ask}`], [b, this.pick(trade.answers)], [a, this.pick(AGREE[humour(a.personality)])]];
    return [[a, hello], [b, `${partOfDay(minute)}, ${firstName(a.def.name)}. ${this.pick(OPINIONS[humour(b.personality)])}`]];
  }
  private withFool(other: Talker, fool: Talker): [Talker, string][] {
    const mood = humour(other.personality);
    if (mood === "quiet") return [[other, this.pick(LAUGHS)], [fool, this.pick(FOOL_ANSWERS)]];
    return [[other, this.pick(mood === "joker" ? TEASE_FOOL : PRAISE_FOOL)], [fool, this.pick(FOOL_ANSWERS)], ...(mood === "joker" ? [[other, this.pick(LAUGHS)] as [Talker, string]] : [])];
  }

  /** The nearest willing person says something to a passing player; `near` is sorted by distance. */
  greet(near: readonly Talker[], player: Passerby, minute: number, now: number) {
    if (now < (this.met.get(player.id) ?? 0)) return false;
    const speaker = near.find(({ def }) => !this.focus(def.id, now) && now >= (this.met.get(`${def.id}|${player.id}`) ?? 0));
    if (!speaker) return false;
    const { id } = speaker.def, mood = humour(speaker.personality), teasing = !!player.tease && player.stars === 0 && mood !== "quiet";
    // a shy person lets most strangers pass
    const silent = !teasing && !player.friends?.has(id) && mood === "quiet" && hashId(id + player.id) % 2 === 0;
    this.met.set(`${id}|${player.id}`, now + (teasing ? TEASE_AGAIN_MS : GREET_AGAIN_MS));
    if (silent) return false;
    this.met.set(player.id, now + PLAYER_QUIET_MS);
    this.say(id, this.greeting(speaker, player, mood, minute), now, 4500);
    this.focusOf.set(id, { id: player.id, until: now + 2600, chat: false });
    if (teasing && mood === "joker") {
      const friend = near.find((other) => other !== speaker && humour(other.personality) !== "quiet" && this.free(other.def.id, now));
      if (friend) this.queue.push({ who: friend.def.id, text: this.pick(LAUGHS), at: now + 1800 });
    }
    return true;
  }
  private greeting({ def }: Talker, player: Passerby, mood: ReturnType<typeof humour>, minute: number) {
    if (def.id === VILLAGE_FOOL_ID) return player.tease ? "At last, somebody with taste! Shall we dance?" : "A smile, friend? They are free today!";
    if (player.stars > 0) return player.stars > 2 ? "I want no trouble with you." : "The watch is asking about you.";
    if (player.tease && mood === "joker") return this.pick(player.tease === "skirt" ? TEASE_SKIRT : TEASE_BRACES);
    if (player.tease && mood === "kind") return this.pick(COMPLIMENTS);
    if (player.friends?.has(def.id)) return this.pick([`Good to see you, ${player.name}!`, `${player.name}! Come and sit a while.`, `There you are, ${player.name}.`]);
    const roll = this.random();
    if (player.weapon && roll < 0.25) return `That is a fine ${player.weapon.toLowerCase()}. Keep it pointed away.`;
    if (player.level >= 10 && roll < 0.45) return "I have heard about you. Good things, mostly.";
    const trade = TRADE[def.job];
    return trade && roll < 0.8 ? this.pick(trade.to) : `${partOfDay(minute)}, traveller.`;
  }
}
