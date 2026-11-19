# Inventory, item rarity and storage

Status: proposed implementation specification. Delivery: [Phase 3](../phases/phase-03-core-systems.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 3 slice implemented and locally validated: [scope and evidence](../implementation/phase-03.md). Later delivery slices below remain planned.

## Purpose and player flow

Present one authoritative item container with predictable ownership and capacity.

Collect → inspect slot/rarity → move/stack → consume/equip; later use personal storage.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

24 slots with per-item stack caps (D05); show Common/Rare/Epic/Legendary labels as content arrives in 6. Match and public containers never mix. Personal storage arrives in 6, no player trading in MVP. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Reusable keyboard/drag ItemSlot grid, details tooltip, rarity text/icons and explicit pending/rejected operation states; no optimistic item duplication.

## Backend authority

Authorize owner/scope and expectedRevision; validate swaps/splits/stacks/caps; serialize mutations while transfer is unlocked.

## Persistence and interfaces

InventoryContainer, ItemStack and operation ledger; storage as another owned container. Equipment refers to owned instances.

GET /me/inventory; inventory.move; inventory patches with resultingRevision. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Consistent item icons, empty slot treatment, quantity and rarity badges.

Depends on: [launch-auth-dashboard ](launch-auth-dashboard.md)

## Failure handling

Stale revision reloads snapshot; full container rejects whole operation; transfer lock blocks mutations with clear reason.

## Acceptance criteria

- Move/split/stack preserve total quantity.
- Another user or mode cannot read/write container.
- Refresh/retry does not duplicate an accepted operation.
