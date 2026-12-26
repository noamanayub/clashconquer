import { GAME_ANIMALS, HUNTING_GROUNDS, type GameAnimalView } from "@clash/shared";

type Point = { x: number; z: number };
type Ground = keyof typeof HUNTING_GROUNDS;
type Animal = Omit<(typeof GAME_ANIMALS)[number], "ground"> & Point & {
  ground: Ground; facing: number; state: GameAnimalView["state"] | "gone"; goal: Point; until: number;
  hunter: string | null; claimedUntil: number; hit: boolean; arrow: GameAnimalView["arrow"];
};
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const CLAIM_MS = 5000, CARCASS_MS = 60_000, RETURN_MS = 120_000, SHY = 4.5;
const WALK = { deer: 0.8, rabbit: 0.55 }, BOLT = { deer: 7.5, rabbit: 5.5 };

/** The wild game: it grazes, bolts from a missed arrow, and new animals wander in after a kill. */
export class HuntingGrounds {
  private readonly animals: Animal[];
  constructor(private readonly random: () => number = Math.random) {
    this.animals = GAME_ANIMALS.map((animal) => ({
      ...animal, ...this.spot(animal.ground, 0.9), facing: random() * 6, state: "grazing", goal: { x: 0, z: 0 }, until: 0,
      hunter: null, claimedUntil: 0, hit: false, arrow: undefined,
    }));
  }

  private spot(ground: Ground, share: number): Point {
    const { x, z, radius } = HUNTING_GROUNDS[ground], angle = this.random() * Math.PI * 2, out = Math.sqrt(this.random()) * radius * share;
    return { x: x + Math.sin(angle) * out, z: z + Math.cos(angle) * out };
  }
  private bolt(animal: Animal, from: Point) {
    const { x, z, radius } = HUNTING_GROUNDS[animal.ground];
    let goal = { x: animal.x, z: animal.z };
    // the best of a few tries keeps a cornered animal from running into the edge of its ground
    for (let i = 0; i < 5; i++) {
      const next = this.spot(animal.ground, 1);
      if (distance(next, from) > distance(goal, from)) goal = next;
    }
    const out = Math.max(1, distance(goal, { x, z }) / radius);
    animal.goal = { x: x + (goal.x - x) / out, z: z + (goal.z - z) / out };
    animal.state = "bolting";
  }

  tick(now: number, dt: number, walkers: readonly Point[] = []) {
    for (const animal of this.animals) {
      if (animal.hunter && now >= animal.claimedUntil) animal.hunter = null;
      if (animal.arrow && now >= animal.arrow.impactAt) {
        const from = animal.arrow;
        animal.arrow = undefined;
        if (animal.hit) { animal.state = "down"; animal.until = now + CARCASS_MS; } else this.bolt(animal, from);
      }
      if (animal.state === "down") {
        if (now >= animal.until && !animal.hunter) this.take(animal.id, now);
      } else if (animal.state === "gone") {
        if (now < animal.until) continue;
        const { x, z, radius } = HUNTING_GROUNDS[animal.ground], angle = this.random() * Math.PI * 2;
        animal.x = x + Math.sin(angle) * radius; animal.z = z + Math.cos(angle) * radius;
        animal.goal = this.spot(animal.ground, 0.8); animal.state = "walking";
      } else if (animal.state === "grazing") {
        const close = walkers.find((walker) => distance(walker, animal) < SHY);
        if (close && !animal.arrow) this.bolt(animal, close);
        else if (now >= animal.until && !animal.arrow) { animal.goal = this.spot(animal.ground, 0.9); animal.state = "walking"; }
      } else {
        const left = distance(animal, animal.goal), step = (animal.state === "bolting" ? BOLT : WALK)[animal.species] * dt;
        if (left > 0.05) animal.facing = Math.atan2(animal.goal.x - animal.x, animal.goal.z - animal.z);
        if (left <= step) { animal.state = "grazing"; animal.until = now + 7000 + this.random() * 14_000; }
        animal.x += Math.sin(animal.facing) * Math.min(step, left);
        animal.z += Math.cos(animal.facing) * Math.min(step, left);
      }
    }
  }

  /** this hunter's animal, or the nearest free one; the claim lapses when the hunter stops asking */
  claim(hunter: string, ground: Ground, from: Point, now: number) {
    let best = this.animals.find((animal) => animal.hunter === hunter && animal.state !== "gone");
    if (!best) for (const animal of this.animals) {
      if (animal.ground !== ground || animal.hunter || animal.state === "gone" || animal.state === "down") continue;
      if (!best || distance(from, animal) < distance(from, best)) best = animal;
    }
    if (best) { best.hunter = hunter; best.claimedUntil = now + CLAIM_MS; }
    return best;
  }
  /** an animal that has not noticed the hunter stands while he aims */
  still(id: string, now: number) {
    const animal = this.find(id);
    if (animal.state === "walking") animal.state = "grazing";
    if (animal.state === "grazing") animal.until = Math.max(animal.until, now + 1000);
  }
  loose(id: string, from: Point, now: number, level: number) {
    const animal = this.find(id);
    if (animal.arrow || animal.state === "bolting" || animal.state === "down" || animal.state === "gone") return;
    animal.hit = this.random() < Math.min(0.9, 0.65 + level * 0.03);
    animal.arrow = { x: from.x, z: from.z, startedAt: now, impactAt: now + 120 + distance(from, animal) * 32 };
  }
  /** carried off; another wanders in later */
  take(id: string, now: number) {
    const animal = this.find(id);
    if (animal.state !== "down") return false;
    animal.state = "gone"; animal.hunter = null; animal.until = now + RETURN_MS + this.random() * 30_000;
    return true;
  }
  private find(id: string) { return this.animals.find((animal) => animal.id === id)!; }

  view(point: Point): GameAnimalView[] {
    const round = (value: number) => Math.round(value * 100) / 100;
    return this.animals.flatMap(({ id, x, z, facing, state, arrow }) =>
      state === "gone" || distance(point, { x, z }) > 75 ? [] : [{ id, x: round(x), z: round(z), facing: round(facing), state, arrow }]);
  }
}
