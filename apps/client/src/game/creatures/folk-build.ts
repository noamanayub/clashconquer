// Every goblin and orc there is, by name.
import type { FolkModel } from "./folk-model";
import { goblinModel, type Kind } from "./goblin-model";
import { orcModel } from "./orc-model";

/** race or rank, and which of its looks */
export type FolkKey = `${Kind | "orc"}-${number}`;
export function buildFolk(key: FolkKey): FolkModel {
  const [kind, nth] = key.split("-") as [Kind | "orc", string];
  return kind === "orc" ? orcModel(+nth) : goblinModel(kind, +nth);
}
