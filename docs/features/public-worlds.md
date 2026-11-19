# Public worlds and safe respawn

Status: proposed implementation specification. Delivery: [Phase 2](../phases/phase-02-multiplayer.md), [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 2 slice implemented and locally validated: [scope and evidence](../implementation/phase-02.md). Phase 4 public world duel challenges, world absence during combat, winner return and loser safe full respawn implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Later delivery slices below remain planned.

## Purpose and player flow

Provide persistent exploration with repeatable duels rather than permanent elimination.

Select Public → admit to shard → explore/challenge → duel → safe return or respawn → continue.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Cap at 10 initially; public defeat retains items and XP (D02/D03). Remove interactive body during arena, validate respawn and return points (D11/D16). Expand saved world deltas in phase 6. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Display nearby players, shard/connection status, challenge prompt and server-selected respawn camera transition.

## Backend authority

Authorize admission, allocate shard by region/capacity, manage public participant lifecycle and safe spawning, route arena outcomes once.

## Persistence and interfaces

Profile/public inventory/world checkpoint durable; transforms and nearby entity view live in room.

POST /sessions/admit; world.input; duel commands; location.changed and public world snapshots. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Shared map, safe spawn markers, readable opponent names, respawn cue.

Depends on: [launch-auth-dashboard ](launch-auth-dashboard.md), [movement-camera ](movement-camera.md), [multiplayer-sync ](multiplayer-sync.md)

## Failure handling

Full shard offers another available shard; no valid spawn uses emergency platform; disconnected seat expires under D13.

## Acceptance criteria

- Two users share a world without sharing private inventory.
- Public duel loser respawns once with items retained.
- Arena users cannot be gathered from, damaged or challenged in world.
