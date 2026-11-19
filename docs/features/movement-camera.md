# Third-person movement and camera

Status: Phase 1 slice implemented and locally validated; later slices remain planned. See [evidence and limits](../implementation/phase-01.md). Delivery: [Phase 1](../phases/phase-01-foundation.md), [Phase 2](../phases/phase-02-multiplayer.md), [Phase 4](../phases/phase-04-arena-fighting.md).

Phase 2 slice implemented and locally validated: [scope and evidence](../implementation/phase-02.md). Phase 4 arena side-view combat camera and 2D-plane movement implemented and locally validated: [scope and evidence](../implementation/phase-04.md).

## Purpose and player flow

Deliver readable traversal and responsive controls in a bounded authoritative world.

Spawn → walk/run/sprint/jump/dodge → interact; on arena entry change input/camera context.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Phase 1 local controller proves feel; phase 2 server becomes authority. Normalize diagonal movement, apply stamina constraints, collide with terrain and prevent camera clipping (D20/D21/D25). See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Implement centralized action map, pointer-lock consent on click, third-person orbit/collision, animation blend and local prediction/reconciliation in phase 2.

## Backend authority

Simulate Rapier character collision on fixed world step; clamp input and speed; acknowledge input sequence; reject old location revisions.

## Persistence and interfaces

Current transforms/vitals in room memory; public safe position checkpoints later through persistence feature.

world.input; serverTick, transform and lastProcessedInputSeq snapshots; location.changed. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Locomotion clips, capsule collider, authored collision mesh and camera obstruction masks.

Depends on: [terrain-environment ](terrain-environment.md), [settings-accessibility ](settings-accessibility.md)

## Failure handling

Blur clears held keys; loading/invalid spawn uses fallback; packet loss corrects position without accepting teleports.

## Acceptance criteria

- Diagonal speed equals axial speed; collision, slopes and jumping stay bounded.
- Two clients see consistent positions after correction.
- Esc releases pointer lock and does not pause simulation.
