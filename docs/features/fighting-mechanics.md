# Arena fighting and combos

Status: proposed implementation specification. Delivery: [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 4 starter 60 Hz 2D-plane arena combat (`punch`, `kick`, `block`, `dodge`, `jump` and `punch→punch→kick` combo) implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Phase 6 elemental energy moves remain planned.

## Purpose and player flow

Deliver skill-based side-view combat using authoritative move timing.

Ready/countdown → approach/block/dodge → attacks/combos → server hits → KO/timeout → outcome.

## Reference findings

Dojo Duel publisher describes short combos and blocking; research report separates this from any directly observed CPU session. Our frame data and authority are original. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

MVP punch, kick, block, dodge, jump and punch→punch→kick combo. One round and tie handling D07/D08. Combat plane and starter frame data D21 and balance section. Launch/juggle/low variants expand only after core latency validation. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Arena action map, local animation anticipation, input buffer and authoritative correction; display move help and confirmation feedback.

## Backend authority

60 Hz integer frame moves, hit/hurtboxes, guard/facing/stun/cost checks, per-move target dedup and simultaneous hit batch; compute results without client hit claims.

## Persistence and interfaces

MoveDefinition content version; live arena state; immutable final outcome summary.

arena.input; ArenaState tick, moveInstance/phase, HP/stamina/energy/timer; internal outcome event. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Punch/kick/block/dodge/jump/hit/KO clips, original move data and debug hitbox overlay.

Depends on: [duel-transfer ](duel-transfer.md), [vitals ](vitals.md)

## Failure handling

Invalid combo inputs resolve to legal moves/no-op; lagged inputs have bounded acceptance; tied simultaneous hits follow server rule.

## Acceptance criteria

- Each attack damages a target at most once per move instance.
- Block facing, dodge invulnerability, recovery and stamina costs match frame data.
- Repeat with 50/100/150ms RTT and record combat-feel limitations.
- Third client cannot damage or control either fighter.
