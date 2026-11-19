# Spectator mode and late joins

Status: proposed implementation specification. Delivery: [Phase 5](../phases/phase-05-survival-mvp.md).

Phase 5 eliminated and late-join spectator mode, 3-second delayed role-filtered world/arena projections and read-only command enforcement implemented and locally validated: [scope and evidence](../implementation/phase-05.md).

## Purpose and player flow

Allow eliminated players to keep watching without influencing the match.

Eliminated/late join → spectator role → select eligible contestant → follow world or authorized arena → results/leave.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Spectator is not alive, cannot act/gather/chat to active players; receive 3s delayed public projections. Maximum 10 spectator connections initially. Follow view reveals only what selected participant is authorized to see. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Target selector, next/previous keyboard actions, delayed-view label, leave-to-lobby control and target-eliminated fallback.

## Backend authority

Authorize spectator role and parent membership; serve bounded delayed filtered buffer including child arena public state; reject all gameplay commands.

## Persistence and interfaces

Role in MatchParticipant; delayed buffer in memory only; no copied private backpacks.

spectate.select; authorized delayed world/arena projections and match.result. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Spectator overlay and camera modes reuse gameplay assets.

Depends on: [multiplayer-sync ](multiplayer-sync.md), [private-rooms-lobbies ](private-rooms-lobbies.md)

## Failure handling

Target leaves/loses switches to next eligible target; no targets shows match settlement; capacity full returns clear error.

## Acceptance criteria

- Spectator attack/pickup/ready commands denied.
- Private inventory/hidden entities absent from transmitted projection.
- Arena-to-world target transition works with delay and revision changes.
