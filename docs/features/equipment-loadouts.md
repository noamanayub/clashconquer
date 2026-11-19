# Equipment and combat loadouts

Status: proposed implementation specification. Delivery: [Phase 3](../phases/phase-03-core-systems.md), [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 3 slice implemented and locally validated: [scope and evidence](../implementation/phase-03.md). Phase 4 immutable duel loadout snapshots, container locking and combat stat application implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Later delivery slices below remain planned.

## Purpose and player flow

Translate collected equipment into a bounded, validated duel build.

Open equipment → select owned gear → review stats → accept challenge → snapshot and lock.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

MVP sword and chest slot; later swords/axes/daggers/bows/staffs and all armor slots. Content-defined stat caps; no gear changes or world consumables after reservation. Private loadout uses match-only items (D04/D07). See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Equip/unequip controls, stat comparison, rig socket preview and locked-loadout badge during transfer/fight.

## Backend authority

Check owned item/category/slot/unlocks and inventory revision; derive stats from definitions; bind snapshot/hash to duel content version.

## Persistence and interfaces

EquipmentSlot and item instances durable; immutable duel loadout snapshot in DuelTransfer.

equipment.set; duel.prepare with own loadout version; public rendered equipment IDs. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Sword/chest meshes, hand/back sockets; later weapon family animation variants.

Depends on: [inventory-storage ](inventory-storage.md), [character-customization ](character-customization.md)

## Failure handling

Missing asset displays default mesh without changing stats; incompatible gear rejects; stale loadout cancels preparation before commitment.

## Acceptance criteria

- Unequip returns the same item instance without duplication.
- Forged damage/rarity never affects server stats.
- Changing backpack during RESERVED/ARENA is rejected.
