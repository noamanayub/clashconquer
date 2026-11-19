# Phase 05: Survival MVP

Status: **implemented and locally validated** (2026-11-19). See [Phase 5 report](../implementation/phase-05.md). MVP closes at phase 5; this phase does not imply later features are complete.

## Outcome and prerequisites

Complete the first 2–10-player MVP with private elimination and a verified match ending.

Prerequisites: Phase 4 transfer/combat/outcome invariants pass; phase-2 lobby ready/start foundation available.

## Ordered implementation tasks

1. Enable private lobby countdown/start with rules frozen at commit. Allocate fresh match containers and normalized character power; never import saved public gear.
2. Implement SurvivalRoom lifecycle and contestant ledger, automatic or accepted encounter settings and parent registry for concurrent child arenas.
3. Apply private losses/disconnect expiry as elimination; count participants in arena/reserved/settling states as alive until terminal outcome batch.
4. Build survivor count, elimination/leave screen, delayed role-filtered spectating and late-join spectator admission.
5. Resolve odd players, all-dead/no-winner and 15-minute deadline; persist match results once, expire match loot, reset lobby with fresh matchId.
6. Run full two-mode multi-client acceptance and crash/no-contest recovery. Zone remains disabled for initial MVP.

## Frontend and backend deliverables

| Owner | Required work |
|---|---|
| Frontend / game client | Private match start/countdown, alive count, eliminated/spectator flow, winner results and next-match lobby. |
| Backend / database | Match state machine, isolated inventories, terminal outcome batching, deadline/forfeit rules, delayed spectator projections and cleanup/history. |
| Integration contracts | Lobby config freezes encounter/zone/save rules; SurvivalState participants/pending arenas; spectate.select; match.result with winner or no-winner status. |
| Art / content | Reuse world/arena; add survivor/elimination/winner/spectator cues and validated private spawns. |

Feature specifications: [Private rooms, invitations and lobby](../features/private-rooms-lobbies.md), [Challenges and atomic arena transfer](../features/duel-transfer.md), [Fight results, rewards, respawn and item loss](../features/results-rewards.md), [Survival matches, elimination and winner detection](../features/survival-lifecycle.md), [Spectator mode and late joins](../features/spectating.md), [Statistics, leaderboards and achievements](../features/statistics-rankings.md), [Persistent saves and reconnect recovery](../features/persistence-reconnect.md).

Shared baseline: [API/events](../architecture/api-and-event-contracts.md), [database](../architecture/database-and-persistence.md), [gameplay decisions](../requirements/gameplay-decisions.md).

## Tests and scenarios

- [x] 2/3/5/10 active players and independent concurrent private rooms.
- [x] World-only visible survivor cannot win while others duel.
- [x] Simultaneous final outcomes, both forfeits and zero survivors.
- [x] Late join spectator versus valid seat reconnect; no active input from spectator.
- [x] Deadline settles committed arenas; reset erases old match loot.
- [x] Public persistent inventory unchanged by private play.

## Exit gate

All stated MVP features work across two browser clients and a 10-client test: public respawn, private elimination, inventory, shared traversal and 1v1 combat. No unfinished critical ownership or duplicate reward issue.

- [x] All phase-specific tests above have recorded results, environment and build/content version.
- [x] Client and server integration succeeds; mocked UI alone does not pass the phase.
- [x] Required assets, schema changes and failure/recovery behavior are included.
- [x] Update feature coverage status with evidence; preserve subsequent phases as planned.
