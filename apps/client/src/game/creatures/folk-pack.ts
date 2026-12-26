// A model as plain arrays, which is all that can cross from a worker to the page.
import { BufferAttribute, BufferGeometry } from "three";
import type { FolkKey } from "./folk-build";
import type { FolkModel } from "./folk-model";
import type { HidePixels } from "./hide";

interface PackedGeometry { attributes: [name: string, array: BufferAttribute["array"], size: number, normalized: boolean][]; index: BufferAttribute["array"] }
export type PackedSet = [slot: string, geometry: PackedGeometry][];
export interface PackedModel { near: PackedSet; far: PackedSet; joints: FolkModel["joints"]; build: FolkModel["build"] }
/** what the worker answers; the first answer brings the pixels of the hide along */
export interface Packet { key: FolkKey; model: PackedModel; hide?: HidePixels }

export const packSet = (set: Partial<Record<string, BufferGeometry>>): PackedSet => Object.entries(set).map(([slot, g]) => [slot, {
  attributes: Object.entries(g!.attributes).map(([name, a]) => [name, a.array, a.itemSize, a.normalized]), index: g!.index!.array,
}]);
export const packFolk = ({ near, far, joints, build }: FolkModel): PackedModel => ({ near: packSet(near), far: packSet(far), joints, build });

export function openSets(near: PackedSet, far: PackedSet) {
  // the far model is a shorter index over the same vertices: they go to the graphics card once
  const shared = new Map<BufferAttribute["array"], BufferAttribute>(),
    open = (set: PackedSet) => Object.fromEntries(set.map(([slot, { attributes, index }]) => {
      const g = new BufferGeometry();
      for (const [name, array, size, normalized] of attributes) {
        let a = shared.get(array);
        if (!a) shared.set(array, (a = new BufferAttribute(array, size, normalized)));
        g.setAttribute(name, a);
      }
      return [slot, g.setIndex(new BufferAttribute(index, 1))];
    })) as Record<string, BufferGeometry>;
  return { near: open(near), far: open(far) };
}
export const unpackFolk = ({ near, far, joints, build }: PackedModel) => ({ ...openSets(near, far), joints, build }) as FolkModel;
