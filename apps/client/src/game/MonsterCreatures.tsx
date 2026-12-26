import type { NpcState } from "@clash/shared";
import { DeoCreature } from "./creatures/Deo";
import { DragonCreature } from "./creatures/Dragon";
import { ElfCreature } from "./creatures/Elf";
import { GoblinCreature } from "./creatures/Goblin";
import { OrcCreature } from "./creatures/Orc";

// ============================================================================
// Public Dispatcher Component
// ============================================================================

export function MonsterCreature({
  npc,
  moving,
  attacking,
  hit,
  dead,
  reduced,
}: {
  npc: NpcState;
  moving: boolean;
  attacking: boolean;
  hit: boolean;
  dead: boolean;
  reduced: boolean;
}) {
  switch (npc.race) {
    case "deo":
      return (
        <DeoCreature
          npc={npc}
          moving={moving}
          attacking={attacking}
          hit={hit}
          dead={dead}
          reduced={reduced}
        />
      );
    case "dragon":
      return (
        <DragonCreature
          npc={npc}
          moving={moving}
          attacking={attacking}
          hit={hit}
          dead={dead}
          reduced={reduced}
        />
      );
    case "elf":
      return (
        <ElfCreature
          npc={npc}
          moving={moving}
          attacking={attacking}
          hit={hit}
          dead={dead}
          reduced={reduced}
        />
      );
    case "goblin":
      return (
        <GoblinCreature
          npc={npc}
          moving={moving}
          attacking={attacking}
          hit={hit}
          dead={dead}
          reduced={reduced}
        />
      );
    case "orc":
      return (
        <OrcCreature
          npc={npc}
          moving={moving}
          attacking={attacking}
          hit={hit}
          dead={dead}
          reduced={reduced}
        />
      );
    default:
      return null;
  }
}
