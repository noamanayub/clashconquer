# Phase 03: Core systems

Status: implemented and validated locally. See [implementation and evidence](../implementation/phase-03.md). MVP closes at phase 5; this phase does not imply later features are complete.

## Outcome and prerequisites

Explore, collect, store, equip and consume items without duplicate grants or cross-mode leakage.

Prerequisites: Phase 2 authority, identity, room membership and reconnect pass.

## Ordered implementation tasks

1. Define versioned item catalog and 24-slot public container; seed wood/stone/iron, sword, chest armor and potion. Add inventory/operation/claim migrations and uniqueness constraints.
2. Build reusable inventory slots, details/rarity indicators, quantity transfer and equipment comparison/preview. Support keyboard use as well as drag.
3. Implement atomic resource reservation/claim plus inventory grant. Apply distance/line-of-sight/capacity checks; only broadcast node consumption after successful commit.
4. Implement equip/unequip/stack/split/consume commands with expectedRevision and stable operation IDs. Derive stats from definitions.
5. Add authoritative world vitals, sprint/dodge costs, potion healing and periodic public checkpoint. Prepare isolated match container API for survival without enabling public import.
6. Run contention/retry/DB failure tests and verify save/reload from a fresh client.

## Frontend and backend deliverables

| Owner | Required work |
|---|---|
| Frontend / game client | Interaction highlights, inventory/equipment panels, health/stamina HUD and pending/full/stale states. |
| Backend / database | Item/instance/container ownership, node reservation, transactional mutations, vitals validation and durable save reconciliation. |
| Integration contracts | world.interact, inventory.move, equipment.set, item.consume and owner-only revisioned inventory/vitals snapshots. Do not duplicate mutation paths in HTTP. |
| Art / content | Resource nodes, sword/chest/potion meshes/icons and collection/healing feedback. |

Feature specifications: [Resource gathering and loot discovery](../features/gathering-loot.md), [Inventory, item rarity and storage](../features/inventory-storage.md), [Equipment and combat loadouts](../features/equipment-loadouts.md), [Health, stamina and energy](../features/vitals.md), [Persistent saves and reconnect recovery](../features/persistence-reconnect.md).

Shared baseline: [API/events](../architecture/api-and-event-contracts.md), [database](../architecture/database-and-persistence.md), [gameplay decisions](../requirements/gameplay-decisions.md).

## Tests and scenarios

- [x] Two clients collect one node; lost ACK replay grants once.
- [x] Stack/split/equip preserves quantity and ownership.
- [x] Failed/full/stale operation makes no partial changes.
- [x] Another account/private scope cannot access saved public gear.
- [x] Item and vital state survives refresh and safe leave.

## Exit gate

Inventory and gathering are playable and transaction tests pass. Crafting/full rarity catalog remain phase 6; no arena combat claim yet.

- [x] All phase-specific tests above have recorded results, environment and build/content version.
- [x] Client and server integration succeeds; mocked UI alone does not pass the phase.
- [x] Required assets, schema changes and failure/recovery behavior are included.
- [x] Update feature coverage status with evidence; preserve subsequent phases as planned.
