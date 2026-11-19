# Survival matches, elimination and winner detection

Status: proposed implementation specification. Delivery: [Phase 5](../phases/phase-05-survival-mvp.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 5 private survival match lifecycle, isolated match containers, automatic/accepted encounters, terminal outcome batching, 15-minute deadline settlement and lobby reset implemented and locally validated: [scope and evidence](../implementation/phase-05.md). Phase 6 optional shrinking zone remains planned.

## Purpose and player flow

Run independent private survival matches to a bounded final result.

Ready lobby → countdown → fresh loadouts/spawn → explore/duel → eliminate → final survivor → results/reset.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

2–10 MVP, no persistent item import/export. Count reserved/arena participants as alive. Batch outcomes before declaring winner; zero alive is no-winner. Odd survivors, late join and deadline use D14/D17–D19. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Match countdown, survivor counter including duelists, elimination screen, spectator/leave options and final results.

## Backend authority

Parent room owns state machine LOBBY/COUNTDOWN/ACTIVE/SETTLING/FINISHED/ABORTED, contestant ledger and pending duel registry; resolve exactly once.

## Persistence and interfaces

Match, MatchParticipant and MatchResult durable; per-match containers expire on cleanup, history retained.

lobby.start; survival state; arena internal outcomes; match.result. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Spawn markers, alive/eliminated badges and winner ceremony; reused arena assets.

Depends on: [private-rooms-lobbies ](private-rooms-lobbies.md), [results-rewards ](results-rewards.md), [spectating ](spectating.md)

## Failure handling

Host departure does not stop server; simultaneous final forfeits can produce no winner; process crash aborts no-contest.

## Acceptance criteria

- 3 alive: two fighting and one world player is not yet a winner.
- Two simultaneous arena outcomes settle before final count.
- Disconnected/late users cannot regain an eliminated active role.
- Two rooms never share survivors, loot or results.
