# Health, stamina and energy

Status: proposed implementation specification. Delivery: [Phase 3](../phases/phase-03-core-systems.md), [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 3 slice implemented and locally validated: [scope and evidence](../implementation/phase-03.md). Phase 4 arena combat HP/stamina/energy, block stamina drain, guard break, winner pre-duel vital restore and loser full respawn implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Later delivery slices below remain planned.

## Purpose and player flow

Make survival and action costs visible and server controlled.

Spawn → spend stamina on sprint/dodge → recover → lose HP → heal in world or resolve duel.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

World baseline 100 HP/stamina/energy. Potion +30 HP; no passive HP regen in MVP. Stamina recovery and guard break follow D25; duel vitals isolated per D09. Energy powers abilities in 6. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Accessible bars with numeric values, cooldown/cost feedback, low-resource states and confirmed damage reactions.

## Backend authority

Own health/cost/clamp/recovery timers and death triggers; prevent healing during transfer/fight; derive HUD state from snapshot.

## Persistence and interfaces

World vitals in checkpoint; arena vitals live and final summaries in outcome; consumptions transact inventory and HP together.

item.consume and movement/combat inputs; owner vitals/public health projections. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Health/stamina/energy icons, minimal impact/healing cues and non-color warnings.

Depends on: [inventory-storage ](inventory-storage.md), [movement-camera ](movement-camera.md)

## Failure handling

Double-use potion request consumes once; fatal damage queues one terminal outcome; reconnect restores current vitals.

## Acceptance criteria

- HP/costs never exceed definition bounds.
- Empty stamina blocks sprint/dodge and breaks guard as specified.
- Winning duel cannot heal public world HP.
