# Crafting and equipment upgrades

Status: proposed implementation specification. Delivery: [Phase 6](../phases/phase-06-expansion.md).

## Purpose and player flow

Convert gathered materials into useful gear without expanding to base building.

Open recipes → inspect requirements → select count → craft/upgrade → receive atomic result.

## Reference findings

Tribals crafting material supports the discoverability concept; instant crafting and transactional upgrades are original project proposals. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Simple instant crafting first; no timed queue requirement. Recipes use stable IDs and progression gates. Upgrade retains instance identity and consumes defined materials; reject insufficient output capacity. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Filter recipe list by known/unlocked, show missing materials and stat preview, confirm craft and display result.

## Backend authority

Validate recipe/version/unlocks/count/materials; atomically remove inputs, add output/update instance and revision; bound request quantities.

## Persistence and interfaces

RecipeDefinition, instance upgrade tier and InventoryOperation; no world buildings.

craft.request; use dedicated upgrade recipeId targeting owned itemInstanceId with same revision rules. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Recipe icons, upgrade tier marker, brief non-flashing completion effect.

Depends on: [inventory-storage ](inventory-storage.md), [equipment-loadouts ](equipment-loadouts.md), [progression-skills ](progression-skills.md)

## Failure handling

Output full or transaction conflict leaves all ingredients intact; unknown recipe denied; retry returns prior result.

## Acceptance criteria

- Craft consumes exact ingredients and cannot yield negative stacks.
- Upgrade preserves item ownership and cannot exceed tier cap.
- Concurrent craft/equip cannot duplicate an instance.
