// Cutting one outfit takes long enough to be felt as a jolt, so all of them are cut beside the game.
import { simplified } from "./avatar-lod";
import { packSet, type PackedSet } from "./creatures/folk-pack";
import { CUT_NAMES, outfitBody, type CutName } from "./outfit-cuts";

export interface OutfitPacket { name: CutName; near: PackedSet; far: PackedSet }
export function packOutfit(name: CutName): OutfitPacket {
  const cut = outfitBody(name);
  return { name, near: packSet(cut), far: packSet(Object.fromEntries(Object.entries(cut).map(([slot, g]) => [slot, simplified(g, true)]))) };
}
// tests import the function above outside a worker
if (typeof self !== "undefined" && typeof document === "undefined") {
  for (const name of CUT_NAMES) self.postMessage(packOutfit(name));
  self.close();
}
