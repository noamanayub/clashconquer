# Fight results, rewards, respawn and item loss

Status: proposed implementation specification. Delivery: [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 5](../phases/phase-05-survival-mvp.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 4 public duel results, idempotent `+10 XP` reward grants (with 3/day repeat-pair cap), winner vital restoration, public loser safe full respawn and outbox reconciliation implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Phase 5 private survival elimination, terminal outcome batching and per-match container expiry implemented and locally validated: [scope and evidence](../implementation/phase-05.md). Phase 6 expanded rewards remain planned.

## Purpose and player flow

Apply a verified duel outcome exactly once and return players to the correct mode state.

Arena ends → persist outcome/reward intent → apply parent lifecycle → show result → return or eliminate.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Public winner gets XP under D03, loser retains possessions and respawns. Private loser eliminated, winner returns with match-only loot. Pre-duel world vitals restored for winner (D09). No item wagering or transfer of loser inventory. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Result panel shows reason, reward pending/committed, return countdown and mode-specific destination; prevent duplicate acknowledgement from re-triggering rewards.

## Backend authority

Finalize outcome/grant/history transaction, dispatch parent event once, validate return point, release reservation and reconcile stuck RESULT_PENDING.

## Persistence and interfaces

DuelOutcome, RewardGrant, transfer final state and participant history keyed by stable IDs.

arena.result {outcomeId, reason, winner, rewardStatus}; location.changed; authorized result/history reads. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Victory/defeat clips, result icons, public respawn cue.

Depends on: [duel-transfer ](duel-transfer.md), [fighting-mechanics ](fighting-mechanics.md), [inventory-storage ](inventory-storage.md)

## Failure handling

DB failure shows pending and blocks another duel until settled; client leave cannot erase result; aborted pre-start duel grants nothing.

## Acceptance criteria

- Lost response/retry yields one reward and one return.
- Public loss keeps gear; private loss never respawns active.
- Unsafe original position resolves to valid safe return.
- No-contest records no winner reward.
