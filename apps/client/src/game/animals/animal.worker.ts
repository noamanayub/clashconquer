// Sculpting an animal takes long enough to freeze the game, so it is done beside it.
import { clumpPixels, furPixels } from "./fur-pixels";
import type { Answer } from "./models";
import { sculptAnimal } from "./sculpt-animal";
import type { Kind } from "./shapes";

let first = true;
self.onmessage = async ({ data: kind }: MessageEvent<Kind>) => {
  const fur = first ? furPixels() : undefined, clumps = first ? clumpPixels() : undefined;
  first = false;
  self.postMessage({ kind, mesh: await sculptAnimal(kind), fur, clumps } satisfies Answer);
};
// what is sent before the imports have finished loading is lost without a word, so the page waits for this
self.postMessage(null);
