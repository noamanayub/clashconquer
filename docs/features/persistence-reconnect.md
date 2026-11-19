# Persistent saves and reconnect recovery

Status: Phase 1 slice implemented and locally validated; later slices remain planned. See [evidence and limits](../implementation/phase-01.md). Delivery: [Phase 1](../phases/phase-01-foundation.md), [Phase 2](../phases/phase-02-multiplayer.md), [Phase 3](../phases/phase-03-core-systems.md), [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 5](../phases/phase-05-survival-mvp.md), [Phase 7](../phases/phase-07-release-and-scaling.md).

Phase 2 slice implemented and locally validated: [scope and evidence](../implementation/phase-02.md). Phase 3 inventory, equipment and vitals persistence implemented and locally validated: [scope and evidence](../implementation/phase-03.md). Phase 4 10-second arena reconnect/forfeit recovery and durable outbox outcome reconciliation implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Phase 5 private survival disconnect elimination, spectator seat persistence and match loot expiry implemented and locally validated: [scope and evidence](../implementation/phase-05.md). Later delivery slices below remain planned.

## Purpose and player flow

Preserve durable player value while making live-session recovery limits explicit.

Restore login → ask server current location → reconnect held seat → full snapshot → resume or show terminal result.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Public checkpoint every 10s plus safe leave; item operations immediately durable. World grace 30s, arena 10s. Browser reload does not create another active character. Process-dead private matches abort (failure policy). See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Reconnect banner/countdown, session lookup after reload, replace listeners on new room instance, clear old buffered actions and display authoritative outcome if grace expired.

## Backend authority

Rotate reconnect token/generation, hold role/seat for bounded grace, restore room snapshot, reject revoked socket, reconcile pending grants/transfers and orphaned matches.

## Persistence and interfaces

AuthSession, WorldSave, operation/outcome ledgers and pending events durable; transient reconnect seat state in room/Redis TTL.

GET /sessions/current; supported Colyseus reconnect API for pinned version; session.revoked/location.changed/full snapshot. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Connection status icons and simple retry UI; no additional game art.

Depends on: [launch-auth-dashboard ](launch-auth-dashboard.md), [multiplayer-sync ](multiplayer-sync.md)

## Failure handling

No reconnect to eliminated seat; explicit leave terminal; DB outage blocks durable writes; stale outcome resolves once after recovery.

## Acceptance criteria

- Reload during world/transfer/arena resolves correct authoritative location.
- Timeout forfeiture cannot be reversed by late reconnect.
- Crash after grant write restores one grant, never two.
- Backup restore retains uniqueness and reconciliation queue.
