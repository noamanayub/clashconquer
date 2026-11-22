# Future team deathmatch

Status: **implemented and locally validated** (2026-11-21). Delivery: [Phase 8](../phases/phase-08-future-team-deathmatch.md) ([implementation report](../implementation/phase-08.md)).

## Purpose and player flow

Add a fast team mode after core release without changing survival duel rules.

Join TDM lobby → balance two teams → countdown → direct combat → team score/respawn → time/score result.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

D26: two teams of 2–5, 5-minute round, score limit 20, respawn 3s, no friendly damage, tie draw. Separate world combat room; no 1v1 teleport and no public item imports. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Team selection, ally/enemy labels, team HUD, respawn countdown and round scoreboard; reuse shared movement/animation/HUD primitives.

## Backend authority

Separate TDMRoom lifecycle, normalized loadouts, validated multi-target hit processing, team membership/scoring, respawn immunity 2s and terminal settlement.

## Persistence and interfaces

Mode-tagged Match/ParticipantResult; match-only containers and team IDs. No power rewards in public inventory.

tdm.ready/input; TDMState teams/score/timer/respawnAt; match.result. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Small dedicated map, original team markers and spawn points; reused rig/move assets.

Depends on: [fighting-mechanics ](fighting-mechanics.md), [statistics-rankings ](statistics-rankings.md), [persistence-reconnect ](persistence-reconnect.md)

## Failure handling

Team member leaving does not respawn endlessly; balanced admission before start, reconnect retains team; simultaneous score/time end settles once.

## Acceptance criteria

- No friendly damage or duel teleport in TDM.
- Each elimination adds exactly one score; respawn waits 3s.
- 20 score or 5-minute limit ends once; tied score is a draw.
