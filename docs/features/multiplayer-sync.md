# Authoritative multiplayer synchronization

Status: proposed implementation specification. Delivery: [Phase 2](../phases/phase-02-multiplayer.md), [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 7](../phases/phase-07-release-and-scaling.md).

Phase 2 slice implemented and locally validated: [scope and evidence](../implementation/phase-02.md). Phase 4 authoritative 60 Hz arena state synchronization and location-epoch transitions implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Later delivery slices below remain planned.

## Purpose and player flow

Keep client views responsive while the server owns gameplay truth.

Admit authenticated connection → receive snapshot → send inputs → reconcile own player and interpolate peers.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

One active connection generation per user; world 30 Hz and arena 60 Hz are proposed starting values (D20). Send filtered public state plus owner-only data. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Create one room adapter, connection banner, clock offset estimate, input history and remote interpolation; cleanup subscriptions on transfer.

## Backend authority

Validate admission tickets, schema/rates/input sequences, step simulation and publish snapshots; interest filtering and cross-host fencing in phase 7.

## Persistence and interfaces

Room state in memory, Redis TTL presence and leases; no SQL per tick. Applied durable events remain in PostgreSQL.

Common envelopes in architecture contracts; world.input/arena.input and versioned snapshots. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Debug network overlay for development only; no new art required.

Depends on: [launch-auth-dashboard ](launch-auth-dashboard.md)

## Failure handling

Stale/out-of-order commands ignored; protocol mismatch requests reload; congestion reduces cosmetic updates before authoritative correctness.

## Acceptance criteria

- Two clients under packet delay converge to server transforms.
- Forged player ID, speed and old-location inputs cannot change state.
- 10 clients and several arenas remain within recorded tick budget before expansion.
