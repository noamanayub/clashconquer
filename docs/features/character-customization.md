# Character appearance and customization

Status: Phase 1 slice implemented and locally validated; later slices remain planned. See [evidence and limits](../implementation/phase-01.md). Delivery: [Phase 1](../phases/phase-01-foundation.md), [Phase 6](../phases/phase-06-expansion.md).

## Purpose and player flow

Give players an original visible identity while preserving compatible combat geometry.

Open character screen → preview allowed appearance → save → see the same appearance in world/arena.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Phase 1 uses one rig and a small palette; phase 6 adds unlockable cosmetics. Appearance never changes hitboxes or power (D21). See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Reuse a lightweight preview scene; expose labelled selections and pending save state; show default model while cosmetics load.

## Backend authority

Validate cosmetic IDs, ownership/unlocks and appearance revision; project only approved appearance to room state.

## Persistence and interfaces

Appearance keyed to user; allowed cosmetic catalog in versioned content manifest.

PATCH /me/appearance with expectedRevision; appearance fields in participant snapshot. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

One shared rig, color/material variants, later hair/clothing meshes with compatible sockets.

Depends on: [launch-auth-dashboard ](launch-auth-dashboard.md)

## Failure handling

Invalid/stale cosmetic selection is rejected; missing cosmetic falls back to default without blocking play.

## Acceptance criteria

- Appearance survives reload and room transition.
- Unearned cosmetic denied; cosmetics cannot change reach or collision.
- Preview resources are disposed when screen closes.
