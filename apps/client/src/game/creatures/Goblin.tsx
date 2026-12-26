import { useFolkModel } from "./folk-models";
import type { Style } from "./folk-motion";
import { FolkFigure } from "./FolkFigure";
import type { Kind } from "./goblin-model";
import { seedFromId, type CreatureProps } from "./kit";

const RAIDER: Style = { crouch: 0.05, stance: 0.13, lean: 0.12, hurry: 0.16, nod: 0.02, left: [-0.12, 0.3, -0.62], right: [-0.18, 0.26, -0.95], swing: 0.5, attack: "slash", windup: 0.28 };
const STYLES: Record<Kind, Style> = {
  raider: RAIDER,
  shaman: { ...RAIDER, crouch: 0.045, stance: 0.09, lean: 0.06, hurry: 0.08, left: [-0.35, 0.22, -1.15], right: [-0.5, 0.3, -0.82], swing: 0.22, attack: "cast", windup: 0.55 },
  chief: { ...RAIDER, crouch: 0.035, stance: 0.17, lean: 0.05, hurry: 0.12, left: [-0.05, 0.42, -0.5], right: [-0.15, 0.4, -0.85], swing: 0.36 },
};
const TONES: Record<Kind, string[]> = { raider: ["#929b64", "#a3996a", "#7f8c5a", "#a89a62", "#8a9874", "#8f8655"], shaman: ["#b3b394", "#a8a69a"], chief: ["#879255"] };

export function GoblinCreature(props: CreatureProps) {
  const { id, job } = props.npc, nth = Number(/\d+$/.exec(id)?.[0] ?? seedFromId(id)) - 1, kind: Kind = job === "magician" ? "shaman" : id.includes("chief") ? "chief" : "raider";
  const model = useFolkModel(`${kind}-${kind === "raider" ? Math.abs(nth) % 3 : kind === "shaman" ? Math.abs(nth) % 2 : 0}`), tones = TONES[kind];
  return model && <FolkFigure {...props} model={model} style={STYLES[kind]} skin={tones[Math.abs(nth) % tones.length]!} relief={0.75} glow={kind === "shaman" ? "#7fe04e" : undefined} />;
}
