import { useEffect, useState } from "react";
import type { FolkKey } from "./folk-build";
import type { FolkModel } from "./folk-model";
import { unpackFolk, type Packet } from "./folk-pack";
import { setHide } from "./skin";

/** once one of them is wanted the rest are not far: the worker makes them while it has nothing else to do */
const ALL: FolkKey[] = ["orc-0", "raider-0", "orc-3", "chief-0", "shaman-0", "orc-1", "raider-1", "orc-2", "raider-2", "shaman-1"];

const made = new Map<FolkKey, Promise<FolkModel>>(), ready = new Map<FolkKey, FolkModel>(), waiting = new Map<FolkKey, (model: FolkModel) => void>();
let sculptor: Worker | null = null, idle = false;
/** the last one asked for is the one the player faces now, so it goes first; with nobody waiting, the rest are made ahead */
function next() {
  if (!waiting.size) { const more = ALL.find((key) => !made.has(key)); if (more) void folk(more); return; }
  if (!idle) return;
  idle = false;
  sculptor!.postMessage([...waiting.keys()].pop());
}
function start() {
  sculptor = new Worker(new URL("./folk.worker.ts", import.meta.url), { type: "module" });
  // the first message is empty: the worker can hear from now on
  sculptor.onmessage = ({ data }: MessageEvent<Packet | null>) => {
    idle = true;
    if (data?.hide) setHide(data.hide);
    if (data) { waiting.get(data.key)?.(unpackFolk(data.model)); waiting.delete(data.key); }
    next();
  };
  // without a worker a second's pause is better than a foe nobody can see
  sculptor.onerror = () => { for (const [key, done] of waiting) void import("./folk-build").then(({ buildFolk }) => done(buildFolk(key))); waiting.clear(); idle = true; };
}
function folk(key: FolkKey) {
  let promise = made.get(key);
  if (!promise) made.set(key, (promise = new Promise<FolkModel>((done) => { waiting.set(key, done); if (!sculptor) start(); next(); }).then((model) => { ready.set(key, model); return model; })));
  return promise;
}

/** starts the sculpting; the worker goes on to the rest by itself */
export const warmFolk = () => { void folk(ALL[0]!); };

/** the shared model of one look, or null until it has been sculpted */
export function useFolkModel(key: FolkKey) {
  const [, seen] = useState<FolkModel | null>(null);
  useEffect(() => {
    let here = true;
    if (!ready.has(key)) void folk(key).then((model) => { if (here) seen(model); });
    return () => { here = false; };
  }, [key]);
  return ready.get(key) ?? null;
}
