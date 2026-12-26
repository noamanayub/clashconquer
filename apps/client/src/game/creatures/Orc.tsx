import { useFolkModel } from "./folk-models";
import type { Style } from "./folk-motion";
import { FolkFigure } from "./FolkFigure";
import { seedFromId, type CreatureProps } from "./kit";

const STYLE: Style = { crouch: 0.075, stance: 0.14, lean: 0.05, hurry: 0.1, nod: 0.03, left: [-0.02, 0.36, -0.5], right: [-0.22, 0.34, -0.85], swing: 0.34, attack: "chop", windup: 0.55 };
const TONES = ["#8f937c", "#978a6f", "#a08d72", "#80866f", "#8c8a80", "#93805f"];

export function OrcCreature(props: CreatureProps) {
  const { id } = props.npc, lord = id.includes("warlord"), nth = Math.abs(Number(/\d+$/.exec(id)?.[0] ?? seedFromId(id)) - 1);
  const model = useFolkModel(`orc-${lord ? 3 : nth % 3}`);
  return model && <FolkFigure {...props} model={model} style={STYLE} skin={lord ? "#7f8370" : TONES[nth % TONES.length]!} relief={0.85} />;
}

