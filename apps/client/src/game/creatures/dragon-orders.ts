// The page's side of the worker that sculpts dragons and giants: ask once, share for ever.
import { unpack, type Built } from "./dragon-clay";
import type { DeoKind } from "./deo-model";
import type { Forged, Order } from "./dragon-forge";
import type { Crown } from "./dragon-model";
import { setScales } from "./dragon-skin";

const waiting = new Map<Order, (made: Forged) => void>(), asked = new Map<Order, Promise<Forged>>();
let forge: Worker | null = null, listening = false;
async function here(order: Order) {
  const { forge } = await import("./dragon-forge");
  waiting.get(order)?.(forge(order));
  waiting.delete(order);
}
function ask(order: Order) {
  let made = asked.get(order);
  if (made) return made;
  asked.set(order, (made = new Promise<Forged>((done) => { waiting.set(order, done); })));
  if (typeof Worker === "undefined") { void here(order); return made; }
  if (!forge) {
    forge = new Worker(new URL("./dragon.worker.ts", import.meta.url), { type: "module" });
    forge.onmessage = ({ data }: MessageEvent<Forged | null>) => {
      if (!data) { listening = true; for (const order of waiting.keys()) forge!.postMessage(order); return; }
      waiting.get(data.order)?.(data);
      waiting.delete(data.order);
    };
    // without a worker a moment's pause is better than a foe nobody can see
    forge.onerror = () => { for (const order of waiting.keys()) void here(order); };
  }
  if (listening) forge.postMessage(order);
  return made;
}

export interface DragonModel { hide: Built; web: Built; horn: Built }
let body: Pick<DragonModel, "hide" | "web"> | null = null;
const dragons = new Map<Crown, DragonModel>();
export const dragonNow = (crown: Crown) => dragons.get(crown) ?? null;
export async function dragonModel(crown: Crown): Promise<DragonModel> {
  const made = await ask(crown), had = dragons.get(crown);
  if (had) return had;
  if (!made.dragon) throw new Error("not a dragon");
  const { dragon } = made;
  if (dragon.body && !body) { body = { hide: unpack(dragon.body.hide), web: unpack(dragon.body.web) }; setScales(dragon.scales!); }
  const model = { ...body!, horn: unpack(dragon.horn, "color") };
  dragons.set(crown, model);
  return model;
}
/** call it when the valley is entered: the big ones are then made before anybody walks up to them */
export function warmBeasts() {
  for (const crown of ["broken", "swept", "ram", "crest"] as const) void dragonModel(crown);
  for (const kind of ["lord", "ember", "cinder"] as const) void deoModel(kind);
}
const giants = new Map<DeoKind, Built>();
export const deoNow = (kind: DeoKind) => giants.get(kind) ?? null;
export async function deoModel(kind: DeoKind): Promise<Built> {
  const made = await ask(kind), had = giants.get(kind);
  if (had) return had;
  if (!made.giant) throw new Error("not a giant");
  const model = unpack(made.giant);
  giants.set(kind, model);
  return model;
}
