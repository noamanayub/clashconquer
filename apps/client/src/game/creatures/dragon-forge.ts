// Everything heavy about the great beasts, as plain arrays. Runs in the worker, or on the page where there is none.
import { sculptDeo, type DeoKind } from "./deo-model";
import { sculptDragon, type Crown } from "./dragon-model";
import { scalePixels } from "./dragon-pixels";

export type Order = Crown | DeoKind;
export function forge(order: Order) {
  if (order === "lord" || order === "ember" || order === "cinder") return { order, giant: sculptDeo(order) };
  const dragon = sculptDragon(order);
  return { order, dragon: { ...dragon, scales: dragon.body && scalePixels() } };
}
export type Forged = ReturnType<typeof forge>;
