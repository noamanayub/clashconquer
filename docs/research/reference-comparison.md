# Reference comparison and concept mapping

All technical implementation below is proposed Clash & Conquer design. Reports linked here contain dated evidence and limitations.

| Inspiration in requirements | Browser reference | Evidence available | Concept adopted | Frontend | Backend | Phase |
|---|---|---|---|---|---|---|
| Minecraft-style exploration/collection | [Voxiom](voxiom.md), replaced by [Tribals](tribals.md) published material | Voxiom load failed; Tribals publisher plus entry UI | Readable resource targets and inventory; authored low-poly terrain | Third-person camera, interaction prompt, slots | Authoritative collision, range/claim transaction | 1–3 |
| PUBG-style survival | [Suroi](suroi.md) | Menu observed; tutorial claims scoped separately | Elimination, alive count, optional zone, spectator flow | Survivor/zone HUD, result/spectator screens | Parent match ledger, damage clock, final settlement | 5–6 |
| Tekken-style fighting | [Dojo Duel](dojo-duel.md) | CPU arena/HUD directly observed; deeper moves published | Horizontal fight readability and short combo progression | Arena camera, input buffer, HP/timer | Move frames, hit/hurtboxes, result authority | 4 |
| Isekai-style power progression | [NANQUIM](nanquim.md), Dojo visual fallback | Entry observed; specials/cooldowns published | Clearly signalled ability cost and identity | Q/R slots, telegraphs, cooldowns, skill UI | Owned unlocks, energy, tick cooldowns/status caps | 6 |

## What the references cannot answer

The defining open-world→isolated-duel→world transition is our hybrid design, not a recovered feature from these games. Its correctness requires original coordination: reserve both players, freeze a validated loadout, commit two arena seats, persist one outcome, then return/respawn/eliminate through the parent world. See [backend](../architecture/backend-and-realtime.md).

Private-match power isolation, continuing zone clock during arena immunity, odd survivor handling, double disconnects and no-winner settlement are documented in the [decision register](../requirements/gameplay-decisions.md). Reference-game servers do not establish these rules for Clash & Conquer.

## Scope filter

Do not add base building, block destruction, hunger/thirst, guns, clans, paid cosmetics, campaign/AI enemies, copied fighters or licensed anime characters merely because a reference has them. Add only features traceable to supplied requirements or explicitly labelled gap-filling defaults. Browser-first implementation uses original assets and contracts.
