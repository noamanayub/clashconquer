# Phase 06: Expansion

Status: **implemented and locally validated** (2026-11-21). See [Phase 6 report](../implementation/phase-06.md). MVP closed at phase 5; this phase does not imply later phases (7–8) are complete.

## Outcome and prerequisites

Add the requested fantasy, progression, social and environment depth on proven systems.

Prerequisites: Phase 5 MVP accepted; expansion features cannot weaken mode isolation or core combat gates.

## Ordered implementation tasks

1. Add levels/skill points/unlocks, five elemental ability definitions, two ability slots and per-mode ability ownership; cap status stacking and tune counterplay.
2. Add recipe crafting/equipment upgrades/personal storage, remaining weapon/armor families, four rarity tiers, magical artifacts/scrolls/stones and rare loot tables.
3. Expand map biomes/challenges/discoverable loot and public world deltas; add day/night and restrained environment effects without a building simulator.
4. Enable optional shrinking zone and safe-return navigation policy. Test arena immunity against a continuing zone and the private match deadline.
5. Add richer customization, chat/emotes with moderation, social blocking/reporting, regional normalized ranked matchmaking and separate mode statistics/achievements.
6. Run migration/compatibility tests and add content incrementally; retest two-mode flow whenever abilities or equipment stats change.

## Frontend and backend deliverables

| Owner | Required work |
|---|---|
| Frontend / game client | Skill/recipe/ability screens, richer inventory/appearance, zone HUD, chat/emotes, queue and rankings; reusable controls. |
| Backend / database | Progression/recipe/ability validation, status/cooldown system, world delta saves, zone lifecycle, moderation, ranked rating and achievement event consumers. |
| Integration contracts | craft.request (upgrade target optional), skill.unlock, ability input IDs, zone snapshots, chat/emote/report, matchmaking and leaderboard endpoints; version content/schema additively. |
| Art / content | Five original elemental sets, extra weapons/armor/icons, expanded map kit, challenges and achievement graphics with performance budgets. |

Feature specifications: [Character appearance and customization](../features/character-customization.md), [Terrain, biomes and environment](../features/terrain-environment.md), [Public worlds and safe respawn](../features/public-worlds.md), [Resource gathering and loot discovery](../features/gathering-loot.md), [Inventory, item rarity and storage](../features/inventory-storage.md), [Equipment and combat loadouts](../features/equipment-loadouts.md), [Health, stamina and energy](../features/vitals.md), [Crafting and equipment upgrades](../features/crafting-upgrades.md), [Exploration challenges and discoveries](../features/exploration-challenges.md), [XP, levels, skills and unlocks](../features/progression-skills.md), [Arena fighting and combos](../features/fighting-mechanics.md), [Combat camera, HUD, animation and effects](../features/combat-presentation.md), [Fight results, rewards, respawn and item loss](../features/results-rewards.md), [Survival matches, elimination and winner detection](../features/survival-lifecycle.md), [Optional shrinking safe zone](../features/shrinking-zone.md), [Elemental abilities and magical items](../features/elemental-abilities.md), [Friends, presence and invitations](../features/friends-invitations.md), [Text chat, emotes and basic moderation](../features/chat-emotes.md), [Matchmaking and regional admission](../features/matchmaking.md), [Statistics, leaderboards and achievements](../features/statistics-rankings.md).

Shared baseline: [API/events](../architecture/api-and-event-contracts.md), [database](../architecture/database-and-persistence.md), [gameplay decisions](../requirements/gameplay-decisions.md).

## Tests and scenarios

- [x] Unlock/craft/upgrade atomicity and no private-to-public power import.
- [x] Cooldown/energy/status caps and weapon hitbox balance under latency.
- [x] Zone shrink during arena, unsafe return and final radius behavior.
- [x] Chat XSS/rates/mute/spectator channels; ranked result replay/double-rating.
- [x] Environment persistence and content mismatch admission.

## Exit gate

Each added feature has its own acceptance evidence and does not regress MVP; mode-scoped rankings and persistent data migration reconcile cleanly. Content count and performance are measured, not presumed.

- [x] All phase-specific tests above have recorded results, environment and build/content version.
- [x] Client and server integration succeeds; mocked UI alone does not pass the phase.
- [x] Required assets, schema changes and failure/recovery behavior are included.
- [x] Update feature coverage status with evidence; preserve subsequent phases as planned.
