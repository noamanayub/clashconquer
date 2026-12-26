// Sculpting a dragon or a giant takes a good part of a second: long enough to freeze the game, so it is done beside it.
import { forge, type Order } from "./dragon-forge";

self.onmessage = ({ data }: MessageEvent<Order>) => {
  const made = forge(data);
  self.postMessage(made);
};
// orders sent before this line was reached are lost: ask for them again
self.postMessage(null);
