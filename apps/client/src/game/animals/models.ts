// The page's side of the worker that sculpts animals: each kind is made once, when the first of them comes near, and shared for ever.
import { BufferAttribute, BufferGeometry, InstancedBufferGeometry, Sphere, Vector3 } from "three";
import { hairs, layerCount, setFur } from "./coat";
import type { AnimalMesh } from "./sculpt-animal";
import { SHAPES, type Kind } from "./shapes";

/** what the worker answers; the first answer brings the hair along */
export interface Answer { kind: Kind; mesh: AnimalMesh; fur?: Uint8Array<ArrayBuffer>; clumps?: Uint8Array<ArrayBuffer> }
export interface AnimalModel { kind: Kind; near: BufferGeometry; far: BufferGeometry; /** the near skin, to be drawn once for every layer of loose hair */ hair: InstancedBufferGeometry; /** single long strands, where the coat is longest */ strands: BufferGeometry }

function open(kind: Kind, mesh: AnimalMesh): AnimalModel {
  const near = new BufferGeometry(), far = new BufferGeometry(), hair = new InstancedBufferGeometry(), strands = new BufferGeometry(), floats = (a: Float32Array, n: number) => new BufferAttribute(a, n), bytes = (a: Uint8Array | Int8Array, n: number, unit = true) => new BufferAttribute(a, n, unit),
    list = { position: floats(mesh.position, 3), normal: floats(mesh.normal, 3), aFur: floats(mesh.aFur, 4), aTone: bytes(mesh.aTone, 4), aCoat: bytes(mesh.aCoat, 4), aFlow: bytes(mesh.aFlow, 4), skinIndex: bytes(mesh.skinIndex, 4, false), skinWeight: bytes(mesh.skinWeight, 4) }, size = SHAPES[kind].size;
  // the points go to the graphics card once: far away only a shorter list of triangles is drawn
  for (const g of [near, far, hair, strands]) { for (const [name, a] of Object.entries(list)) g.setAttribute(name, a); g.setIndex(g === far ? new BufferAttribute(mesh.far, 1) : g === hair ? new BufferAttribute(mesh.hair, 1) : g === strands ? new BufferAttribute(mesh.strands, 1) : new BufferAttribute(mesh.near, 1)); g.boundingSphere = new Sphere(new Vector3(0, size * 0.65, 0), size * 1.9); }
  hair.instanceCount = layerCount.value;
  hairs.add(hair);
  return { kind, near, far, hair, strands };
}
const asked = new Map<Kind, Promise<AnimalModel>>(), ready = new Map<Kind, AnimalModel>(), waiting = new Map<Kind, (mesh: AnimalMesh) => void>();
let sculptor: Worker | null = null, idle = false;
const answer = ({ kind, mesh, fur, clumps }: Answer) => { if (fur && clumps) setFur(fur, clumps); waiting.get(kind)?.(mesh); waiting.delete(kind); };
/** the last one asked for is the one the player walks up to now, so it goes first */
function next() {
  if (!idle || !waiting.size) return;
  idle = false;
  sculptor!.postMessage([...waiting.keys()].pop());
}
async function here() {
  const [{ sculptAnimal }, { clumpPixels, furPixels }] = await Promise.all([import("./sculpt-animal"), import("./fur-pixels")]);
  for (const kind of [...waiting.keys()]) answer({ kind, mesh: await sculptAnimal(kind), fur: furPixels(), clumps: clumpPixels() });
}
export function animalModel(kind: Kind): Promise<AnimalModel> {
  let made = asked.get(kind);
  if (!made) {
    asked.set(kind, (made = new Promise<AnimalMesh>((done) => { waiting.set(kind, done); }).then((mesh) => { const model = open(kind, mesh); ready.set(kind, model); return model; })));
    if (typeof Worker === "undefined") void here();
    else if (!sculptor) {
      sculptor = new Worker(new URL("./animal.worker.ts", import.meta.url), { type: "module" });
      // the first message is empty: the worker can hear from now on
      sculptor.onmessage = ({ data }: MessageEvent<Answer | null>) => { idle = true; if (data) answer(data); next(); };
      // without a worker a moment's pause is better than animals nobody can see
      sculptor.onerror = () => { void here(); };
    }
    next();
  }
  return made;
}
/** the shared model, or null while it is still being made; asks for it the first time */
export function animalNow(kind: Kind) {
  const model = ready.get(kind);
  if (!model) void animalModel(kind);
  return model ?? null;
}
