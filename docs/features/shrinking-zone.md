# Optional shrinking safe zone

Status: proposed implementation specification. Delivery: [Phase 6](../phases/phase-06-expansion.md).

## Purpose and player flow

Encourage private encounters without allowing arena immunity to stall a match.

Owner enables zone → countdown → wait/shrink stages → outside damage → validated returns → final resolution.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Off for initial MVP. D15 defines stages/damage; arena entrants cannot be hit by outside zone, world clock continues. D16 returns winner into current safe area; match deadline remains active. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Minimap/ground boundary, next-circle marker, stage timer and numeric outside-damage warning; no color-only warning.

## Backend authority

Compute center/radius/damage from server ticks, apply only eligible world damage, validate shrinking destinations against navigation and resolve terminal damage in parent batch.

## Persistence and interfaces

Frozen zone settings in RoomConfig/Match; current stage live; terminal damage reason in participant record.

SurvivalState zone center/radii/start/end ticks; world vitals and location snapshots. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Boundary shader/mesh, minimap overlay, subtle alert sound and central emergency platform.

Depends on: [survival-lifecycle ](survival-lifecycle.md), [terrain-environment ](terrain-environment.md)

## Failure handling

No safe nav sample uses current central fallback; arena ending after deadline follows settlement policy; eliminated players never return.

## Acceptance criteria

- Zone continues while several arenas run without damaging arena fighters.
- Return point remains valid after shrink.
- At zero radius match still reaches a terminal result.
- Zone-disabled rooms behave as MVP.
