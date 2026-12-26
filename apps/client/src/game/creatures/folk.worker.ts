// Sculpting one figure takes about a second: long enough to freeze the game, so it is done beside it.
import { buildFolk, type FolkKey } from "./folk-build";
import { packFolk, type Packet } from "./folk-pack";
import { paintHide } from "./hide";

let hide = true;
self.onmessage = ({ data: key }: MessageEvent<FolkKey>) => {
  self.postMessage({ key, model: packFolk(buildFolk(key)), hide: hide ? paintHide() : undefined } satisfies Packet);
  hide = false;
};
// what is sent before the imports have finished loading is lost without a word, so the page waits for this
self.postMessage(null);
