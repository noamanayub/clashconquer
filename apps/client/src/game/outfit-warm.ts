import { keepFar } from "./avatar-lod";
import { openSets } from "./creatures/folk-pack";
import { hasOutfit, keepOutfit, type Cut } from "./outfit-cuts";
import type { OutfitPacket } from "./outfit.worker";

export function takeOutfit({ name, near, far }: OutfitPacket) {
  // somebody needed it sooner and it was cut on the spot
  if (hasOutfit(name)) return;
  const sets = openSets(near, far);
  for (const [slot, g] of Object.entries(sets.near)) keepFar(g, sets.far[slot]!);
  keepOutfit(name, sets.near as Cut);
}

let started = false;
/** Has every outfit cut in a worker. Without a worker, or before it is done, an outfit is cut when first worn. */
export function warmOutfits() {
  if (started) return;
  started = true;
  new Worker(new URL("./outfit.worker.ts", import.meta.url), { type: "module" }).onmessage = ({ data }: MessageEvent<OutfitPacket>) => takeOutfit(data);
}
