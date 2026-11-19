# Private rooms, invitations and lobby

Status: proposed implementation specification. Delivery: [Phase 2](../phases/phase-02-multiplayer.md), [Phase 5](../phases/phase-05-survival-mvp.md).

Phase 2 slice implemented and locally validated: [scope and evidence](../implementation/phase-02.md). Phase 5 match start countdown, frozen room rules and late-join spectator routing implemented and locally validated: [scope and evidence](../implementation/phase-05.md).

## Purpose and player flow

Let friends form an isolated survival session with explicit settings.

Create room → share code/link → authenticated join → ready → host starts countdown.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

2–10 active players initially; capacity/encounter policy/zone frozen on start. New late arrivals spectate (D19); lobby host role can transfer, simulation always server-owned. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Create/join forms, copyable invite, member/ready list, owner settings, start countdown, capacity and invalid-code messages.

## Backend authority

Generate expiring random codes, throttle guesses, enforce capacity/readiness/member role and atomically lock lobby on start.

## Persistence and interfaces

RoomConfig and match identifiers durable; lobby membership live with recoverable seat records.

POST /rooms and /rooms/join; lobby.ready/start/leave; lobby snapshots. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Lobby avatars, invite/copy icons, ready indicators and countdown sound.

Depends on: [launch-auth-dashboard ](launch-auth-dashboard.md), [multiplayer-sync ](multiplayer-sync.md)

## Failure handling

Simultaneous last-seat joins admit one; host leave elects earliest connected member; an empty lobby expires.

## Acceptance criteria

- Two codes never cross room state.
- Non-host cannot start or change rules.
- Late join cannot become an active contestant after countdown commits.
