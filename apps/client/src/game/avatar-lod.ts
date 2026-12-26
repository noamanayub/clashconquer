// Lighter meshes for characters: the same vertices with far fewer triangles, made once per shape.
import { BufferGeometry, type BufferAttribute } from "three";
// @ts-expect-error three ships this module without types
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";

await MeshoptSimplifier.ready;

const floats = (geo: BufferGeometry, name: string) => {
  const a = geo.getAttribute(name) as BufferAttribute | undefined;
  return a && a.array instanceof Float32Array && a.itemSize === 3 ? a.array : null;
};
const done = new Map<BufferGeometry, BufferGeometry>(), doneFar = new Map<BufferGeometry, BufferGeometry>();
/** takes a far mesh that was made elsewhere, so that it need not be made again */
export const keepFar = (geo: BufferGeometry, far: BufferGeometry) => { doneFar.set(geo, far); doneFar.set(far, far); };
/** `far` characters (villagers) may lose more shape than the player and other heroes */
export function simplified(geo: BufferGeometry, far: boolean) {
  const cache = far ? doneFar : done, known = cache.get(geo);
  if (known) return known;
  const position = floats(geo, "position"), normal = floats(geo, "normal"), color = floats(geo, "color");
  let out = geo;
  if (geo.index && position && normal && geo.index.count > 300) {
    const count = position.length / 3, detail = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) {
      detail[i * 6 + c] = normal[i * 3 + c]!;
      detail[i * 6 + 3 + c] = color ? color[i * 3 + c]! : 1;
    }
    const [index] = MeshoptSimplifier.simplifyWithAttributes(
      new Uint32Array(geo.index.array), position, 3, detail, 6, far ? [0.1, 0.1, 0.1, 0.1, 0.1, 0.1] : [0.3, 0.3, 0.3, 0.4, 0.4, 0.4], null,
      Math.floor((geo.index.count * (far ? 0.28 : 0.5)) / 3) * 3, far ? 0.03 : 0.012,
    );
    out = new BufferGeometry();
    for (const [name, attribute] of Object.entries(geo.attributes)) out.setAttribute(name, attribute);
    out.morphAttributes = geo.morphAttributes;
    out.morphTargetsRelative = geo.morphTargetsRelative;
    out.setIndex(Array.from(index));
  }
  cache.set(geo, out);
  cache.set(out, out);
  return out;
}
