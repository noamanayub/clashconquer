# Terrain, biomes and environment

Status: Phase 1 slice implemented and locally validated; later slices remain planned. See [evidence and limits](../implementation/phase-01.md). Delivery: [Phase 1](../phases/phase-01-foundation.md), [Phase 6](../phases/phase-06-expansion.md).

## Purpose and player flow

Create a compact exploration space that can expand without requiring voxel editing.

Load one authored map → explore resource landmarks → later discover caves, rivers, villages and biomes.

## Reference findings

Voxiom access was attempted; use its research report only within its evidence limits. Tribals publisher describes exploration; adopting authored terrain is our proposal. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Authored low-poly terrain for MVP (D01). Phase 6 adds day/night and visual weather; environmental effects must not hide essential cues. Building and destructible voxel terrain excluded. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Load map chunks/props with stable IDs, LOD/instancing and fallback materials; add world-clock lighting and bounded effects in phase 6.

## Backend authority

Load matching collision/spawn/resource metadata; validate walkable safe points. Own world time and resource seeds; send only relevant entities.

## Persistence and interfaces

Map/content version in manifest; live environment clock in memory; persistent world deltas in phase 6.

content manifest; WorldState worldTime/mapVersion/entity projections. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Ground, trees, mountains, cave/village props, water material, lighting presets and low-poly colliders.

Depends on: Foundation contracts/content definitions; no prior feature dependency.

## Failure handling

Missing critical collision blocks room admission; decorative asset failures use fallback; underwater/out-of-bounds positions recover to valid safe sample.

## Acceptance criteria

- Client visuals and server collision agree at map edges and cave entries.
- All spawns are walkable and not inside props.
- Day/night changes preserve player/loot readability.
