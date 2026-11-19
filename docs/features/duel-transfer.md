# Challenges and atomic arena transfer

Status: proposed implementation specification. Delivery: [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 5](../phases/phase-05-survival-mvp.md).

Phase 4 public 1v1 challenge, atomic reservation, locked loadout snapshot and 10s readiness handshake implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Phase 5 private automatic encounters (`3.0 m` / `1.0 s` proximity and final-two pairing) implemented and locally validated: [scope and evidence](../implementation/phase-05.md).

## Purpose and player flow

Move exactly two eligible players safely from a live world to one isolated fight.

Challenge/encounter → validate/reserve both → snapshot loadouts → prepare assets/seats → ready → commit arena.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Public acceptance required; private auto rule follows D06. Challenge expires in 15s, prepare in 10s. At most one reservation per player; no world body during committed arena. Both original states tracked (D10/D11). See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Challenge dialog with expiry/accept/decline, preload progress, locked inventory state, interruptible camera transition and clear rollback reason.

## Backend authority

Use parent serialized queue for two-player reservation, durable transfer intent, bounded tickets, two-ready commit and revision-aware rollback. Parent owns survivors throughout.

## Persistence and interfaces

DuelTransfer with parent, player IDs, revisions, loadout versions/hashes, return positions/vitals and deadline.

duel.challenge/respond; duel.offered/prepare; arena.ready; location.changed. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

One arena manifest, transition fade/swoop with reduced-motion option and UI sound.

Depends on: [multiplayer-sync ](multiplayer-sync.md), [equipment-loadouts ](equipment-loadouts.md), [public-worlds ](public-worlds.md)

## Failure handling

A/B versus A/C race admits one pair; seat/asset failure restores both; stale late readiness cannot enter a cancelled arena.

## Acceptance criteria

- Exactly two active players per arena.
- Inventory mutations and second challenges fail during reservation.
- One failed client readiness causes no reward/elimination or stuck lock.
- Several disjoint pairs can transfer concurrently.
