# Phase 08: Future team deathmatch

Status: **implemented and locally validated** (2026-11-21) — see [Phase 8 report](../implementation/phase-08.md). Future optional mode; outside MVP.

## Outcome and prerequisites

Deliver a separate fast team combat mode using shared infrastructure.

Prerequisites: Phase 7 release accepted; explicitly schedule future mode after core product delivery.

## Ordered implementation tasks

1. Create TDM rules/content using D26; build a compact dedicated map, safe team spawns and normalized match loadouts.
2. Implement TDMRoom with two teams, ready/start, direct multi-target combat, no friendly damage, 3s respawn and 2s spawn protection.
3. Build team-selection, team HUD/score/timer, ally labels, respawn and final scoreboard using existing UI/animation primitives.
4. Implement 20-elimination or 5-minute terminal result, draw handling, separate TDM statistics and match-only inventory cleanup.
5. Test join/reconnect/leave, spawn safety and simultaneous scoring; retain independent public/survival room behavior.

## Frontend and backend deliverables

| Owner | Required work |
|---|---|
| Frontend / game client | Team selection and direct-combat scene/HUD; no duel transition in this mode. |
| Backend / database | TDM lifecycle, team authority, multi-target hit validation, scoring, respawns and mode-tagged results. |
| Integration contracts | tdm.ready/input and TDMState; reuse admission/result envelopes with mode=tdm; explicit direct-combat rules rather than overloading ArenaRoom. |
| Art / content | Dedicated small map and team markers with reused rigs, moves and licensed effects. |

Feature specifications: [Future team deathmatch](../features/team-deathmatch.md).

Shared baseline: [API/events](../architecture/api-and-event-contracts.md), [database](../architecture/database-and-persistence.md), [gameplay decisions](../requirements/gameplay-decisions.md).

## Tests and scenarios

- [x] 2v2 through 5v5; no friendly damage or arena teleport.
- [x] One death yields one score; protected spawns and delayed respawn.
- [x] Score limit/time expiry simultaneous; tie draws once.
- [x] Reconnect retains team; public/private inventories stay isolated.

## Exit gate

TDM independently passes acceptance, capacity and mode-isolation checks; future scope status becomes implemented only after actual delivery.

- [x] All phase-specific tests above have recorded results, environment and build/content version.
- [x] Client and server integration succeeds; mocked UI alone does not pass the phase.
- [x] Required assets, schema changes and failure/recovery behavior are included.
- [x] Update feature coverage status with evidence; preserve subsequent phases as planned.
