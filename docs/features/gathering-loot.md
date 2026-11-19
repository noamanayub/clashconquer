# Resource gathering and loot discovery

Status: proposed implementation specification. Delivery: [Phase 3](../phases/phase-03-core-systems.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 3 slice implemented and locally validated: [scope and evidence](../implementation/phase-03.md). Later delivery slices below remain planned.

## Purpose and player flow

Make exploration yield meaningful items without duplicate grants.

Approach resource/chest → show prompt → interact → reserve node → server grant → update inventory.

## Reference findings

Tribals publisher documents resource gathering; exact claim/transaction behavior here is a proposed implementation, not observed backend behavior. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

MVP wood/stone/iron, potion and basic equipment; interact within 2.5 m and line of sight. One grant per node claim; fixed 30s node respawn in phase 3; rare tables expand in 6. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Highlight eligible target, show E prompt/contents summary, pending collection state and inventory-full notice.

## Backend authority

Check scope, distance, line of sight, node revision, inventory capacity; reserve and transact operation/node claim; broadcast only after commit.

## Persistence and interfaces

Item definitions and InventoryOperation/claim ledger durable; room node availability live; persistent respawn deltas in phase 6.

world.interact {entityId, expectedInventoryRevision}; ACK and filtered node/inventory patches. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Three resource nodes, pickup/chest props, item icons and collection sound.

Depends on: [terrain-environment ](terrain-environment.md), [inventory-storage ](inventory-storage.md)

## Failure handling

Inventory full leaves node available; duplicate/retried action returns same grant; failed DB write releases node.

## Acceptance criteria

- Two players collecting one node yield one grant.
- Remote/wall-obstructed collection fails.
- Crash after commit cannot respawn already-granted loot immediately.
