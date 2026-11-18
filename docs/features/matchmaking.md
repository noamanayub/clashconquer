# Matchmaking and regional admission

Status: proposed implementation specification. Delivery: [Phase 2](../phases/phase-02-multiplayer.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 2 slice implemented and locally validated: [scope and evidence](../implementation/phase-02.md). Later delivery slices below remain planned.

## Purpose and player flow

Connect players to suitable available sessions without hiding waits or region impact.

Choose mode/region → join available public shard or queue → reserve seat → accept admission → cancel/timeout if unavailable.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Phase 2 uses capacity/region based public join. Phase 6 adds optional normalized ranked arena quick match separate from progression-equipped public duels; never queue a player already reserved/fighting. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Region/ping indicator, queue wait/cancel, found-match state and full-room recovery; do not silently switch to high-latency region.

## Backend authority

Reserve one active ticket per user/mode, choose capacity/region then rating band, expire tickets and atomically consume seats. No promise of low wait under low population.

## Persistence and interfaces

Redis queue TTL and presence; persistent ranked rating in phase 6; ticket outcomes keyed for retry.

POST /sessions/admit in 2; matchmaking ticket endpoints in 6; admission/expiry events. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Queue/region icons and brief found-match cue.

Depends on: [multiplayer-sync ](multiplayer-sync.md), [private-rooms-lobbies ](private-rooms-lobbies.md)

## Failure handling

Cancel versus assignment race consumes at most one seat; no server capacity returns retry; stale user ticket expires.

## Acceptance criteria

- Cannot queue while in arena or active private match.
- Cancel and disconnect release unused reservation.
- Region choice is honored or explicit failure shown.
