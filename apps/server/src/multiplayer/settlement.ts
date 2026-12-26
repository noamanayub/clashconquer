import { NPC_ROSTER, WORLD_SHOP_BY_ID, hashId, isCastleGuardian, worldClock, type NpcDefinition, type SettlementState } from "@clash/shared";
import { z } from "zod";
import { economySaveSchema } from "./settlement-economy.js";

const count = z.number().finite().nonnegative();
const residentRecord = z.object({ practice: count, hour: count });
const saveSchema = z.object({
  version: z.literal(1), epoch: count, day: count, stage: count, provisions: count, materials: count,
  residents: z.record(z.string(), residentRecord),
  economy: economySaveSchema.optional(),
  arena: z.object({ bouts: count, incumbent: z.string().optional(), challenger: z.string().optional(), cursor: z.number().int().nonnegative().optional(), fighters: z.record(z.string(), z.object({
    bouts: count, wins: count, streak: count, upsets: count, pressure: count, honor: z.string().max(40),
  })) }),
});

export type SettlementSave = z.infer<typeof saveSchema>;
export function readSettlementSave(value: unknown) {
  const parsed = saveSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

type Work = {
  activity: string;
  goal: { x: number; z: number };
  sleeping: boolean;
  healing: boolean;
  onDuty?: boolean;
};

const professions: Partial<Record<NpcDefinition["job"], { activities: readonly string[]; provisions: number; materials: number }>> = {
  farmer: { activities: ["Tending crops", "Raking the beds", "Mending a basket"], provisions: 4, materials: 0 },
  merchant: { activities: ["Counting stock", "Checking the ledger", "Tying up parcels"], provisions: 2, materials: 1 },
  smith: { activities: ["Working the forge", "Sharpening a blade", "Hammering a horseshoe"], provisions: 0, materials: 3 },
  miner: { activities: ["Sorting ore", "Sharpening a pick", "Resting the back"], provisions: 0, materials: 4 },
  stonebreaker: { activities: ["Chipping a block", "Stacking stone", "Inspecting quarry stock"], provisions: 0, materials: 4 },
  woodcutter: { activities: ["Stacking timber", "Sharpening an axe", "Sorting timber"], provisions: 0, materials: 3 },
  builder: { activities: ["Hammering pegs", "Studying the plans", "Checking building supplies"], provisions: 0, materials: 1 },
  healer: { activities: ["Preparing remedies", "Gathering herbs", "Grinding roots"], provisions: 1, materials: 0 },
  hunter: { activities: ["Fletching arrows", "Stringing the bow", "Scraping a hide"], provisions: 2, materials: 1 },
  fool: { activities: ["Juggling", "Singing a silly song", "Dancing a jig", "Taking a deep bow"], provisions: 0, materials: 0 },
  teacher: { activities: ["Teaching letters", "Reading aloud", "Preparing lessons"], provisions: 0, materials: 0 },
  warrior: { activities: ["Patrolling the district", "On watch"], provisions: 0, materials: 0 },
  magician: { activities: ["Checking the wards", "Reading the runes"], provisions: 0, materials: 0 },
  criminal: { activities: ["Repairing equipment"], provisions: 0, materials: 0 },
  jail_guard: { activities: ["On watch"], provisions: 0, materials: 0 },
};

const counterWork = ["Serving at the stall", "Arranging the wares", "Counting the takings"];
const tailorWork = ["Sewing a hem", "Measuring cloth", "Folding shirts"];
/** where the fool puts on his show */
const STAGES = [{ x: 9, z: 8 }, { x: -112, z: 22 }, { x: 0, z: 70 }] as const;
const scheduleOffset = new Map(NPC_ROSTER.map((def, index) => [def.id, (index * 29) % 100 - 50]));

export class Settlement {
  private epoch = 0;
  private day = 1;
  private stage = 0;
  private provisions = 32;
  private materials = 0;
  private records: SettlementSave["residents"] = {};
  private dirty = true;

  status(now: number): SettlementState {
    const clock = worldClock(this.epoch || now, now);
    return { ...clock, stage: this.stage, provisions: this.provisions, materials: this.materials };
  }

  tick(now: number) {
    if (!this.epoch) this.epoch = now;
    const { day } = this.status(now);
    if (day <= this.day) return;
    this.provisions = Math.max(0, this.provisions - (day - this.day) * (22 + this.stage * 5));
    this.day = day;
    this.dirty = true;
  }

  level(id: string) { return 1 + Math.floor((this.records[id]?.practice ?? 0) / 8); }

  decide(def: NpcDefinition, pos: { x: number; z: number }, health: number, maxHp: number, now: number): Work | null {
    if (isCastleGuardian(def.id) || def.zone === "jail") return null;
    const profession = professions[def.job];
    if (!profession) return null;
    const { day, minute } = worldClock(this.epoch, now);
    const hour = (day - 1) * 24 + Math.floor(minute / 60);
    const localTime = (minute + (scheduleOffset.get(def.id) ?? 0) + 1440) % 1440;
    const home = { x: def.x, z: def.z };
    const record = this.records[def.id] ??= { practice: 0, hour: 0 };
    const guard = def.job === "warrior" || def.job === "magician";
    // The watch staggers its shifts so every night still has a patrol.
    const nightWatch = guard && (scheduleOffset.get(def.id) ?? 0) > 0;
    const resting = nightWatch ? localTime >= 9 * 60 && localTime < 16 * 60 : localTime < 6 * 60 || localTime >= 22 * 60;
    const injured = health < maxHp && (health <= maxHp * 0.72 || localTime < 7 * 60 || resting);
    if (resting || injured) {
      const homeReached = Math.hypot(pos.x - home.x, pos.z - home.z) < 0.6;
      return {
        activity: !homeReached ? "Returning to rest" : resting ? "Taking a break" : "Treating wounds",
        goal: home, sleeping: resting && homeReached, healing: homeReached,
      };
    }
    if (!nightWatch && !guard && (localTime >= 19 * 60 || localTime < 7 * 60)) {
      return { activity: "Taking a break", goal: home, sleeping: false, healing: false };
    }
    // A person works at one spot for a while, then moves on; the odd lengths keep the town out of step.
    const seed = hashId(def.id), turn = Math.floor((minute + seed % 97) / (guard ? 11 : 16 + seed % 9));
    const angle = turn * 2.39996 + seed % 7, radius = guard ? 4 + (turn * 37 + seed) % 8 : 0.7 + ((turn * 13 + seed) % 10) / 8;
    const stage = def.job === "fool" ? STAGES[Math.floor(turn / 5) % STAGES.length] : undefined;
    const tasks = WORLD_SHOP_BY_ID.has(def.id) && def.job === "merchant" ? def.id.includes("tailor") ? tailorWork : counterWork : profession.activities;
    if (record.hour < hour && Math.hypot(pos.x - home.x, pos.z - home.z) < 7) {
      record.hour = hour;
      record.practice++;
      const bonus = 1 + Math.min(2, Math.floor(this.level(def.id) / 3));
      this.provisions += profession.provisions * bonus;
      this.materials += profession.materials * bonus;
      const projectCost = 100 + this.stage * 65;
      if (this.stage < 3 && this.provisions >= 65 && this.materials >= projectCost) {
        this.provisions -= 25;
        this.materials -= projectCost;
        this.stage++;
      }
      this.dirty = true;
    }
    return { activity: tasks[(turn + seed) % tasks.length]!, goal: stage ?? { x: home.x + Math.sin(angle) * radius, z: home.z + Math.cos(angle) * radius }, sleeping: false, healing: false, onDuty: true };
  }

  load(save: SettlementSave) {
    this.epoch = save.epoch;
    this.day = save.day;
    this.stage = save.stage;
    this.provisions = save.provisions;
    this.materials = save.materials;
    this.records = save.residents;
    this.dirty = false;
  }

  save(arena: SettlementSave["arena"], economy?: SettlementSave["economy"]): SettlementSave {
    return { version: 1, epoch: this.epoch, day: this.day, stage: this.stage, provisions: this.provisions, materials: this.materials, residents: this.records, arena, ...(economy ? { economy } : {}) };
  }

  takeChanged() { const changed = this.dirty; this.dirty = false; return changed; }
}
