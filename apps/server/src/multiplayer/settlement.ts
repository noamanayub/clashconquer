import { NPC_ROSTER, isCastleGuardian, worldClock, type NpcDefinition, type SettlementState } from "@clash/shared";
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

const professions: Partial<Record<NpcDefinition["job"], { activity: string; provisions: number; materials: number }>> = {
  farmer: { activity: "Tending crops", provisions: 4, materials: 0 },
  merchant: { activity: "Stocking the market", provisions: 2, materials: 1 },
  smith: { activity: "Working the forge", provisions: 0, materials: 3 },
  miner: { activity: "Gathering ore", provisions: 0, materials: 4 },
  stonebreaker: { activity: "Inspecting quarry stock", provisions: 0, materials: 4 },
  woodcutter: { activity: "Sorting timber", provisions: 0, materials: 3 },
  builder: { activity: "Checking building supplies", provisions: 0, materials: 1 },
  healer: { activity: "Preparing remedies", provisions: 1, materials: 0 },
  teacher: { activity: "Preparing lessons", provisions: 0, materials: 0 },
  warrior: { activity: "Patrolling the district", provisions: 0, materials: 0 },
  magician: { activity: "Checking the wards", provisions: 0, materials: 0 },
  criminal: { activity: "Repairing equipment", provisions: 0, materials: 0 },
  jail_guard: { activity: "On watch", provisions: 0, materials: 0 },
};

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
    const phase = minute / (guard ? 6 : 14) + def.x;
    const radius = guard ? 3.2 : 1.7;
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
    return { activity: profession.activity, goal: { x: home.x + Math.sin(phase) * radius, z: home.z + Math.cos(phase) * radius }, sleeping: false, healing: false, onDuty: true };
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
