# Elemental abilities and magical items

Status: proposed implementation specification. Delivery: [Phase 6](../phases/phase-06-expansion.md).

## Purpose and player flow

Add original fantasy choices with bounded power and clear counterplay.

Explore/unlock → equip Q/R ability → inspect cost/cooldown → cast valid move → receive server effect.

## Reference findings

NANQUIM developer describes resource-fueled specials. Elemental content and server implementation are original Clash & Conquer proposals. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Fire/Ice/Lightning/Wind/Earth; launch with one ability per element before expanding. Two active slots; public unlocks versus match-found private scrolls. No instant unavoidable KO or paid power. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Ability picker, cost/cooldown HUD, clear telegraphs, aim/target validation feedback and reduced-motion VFX variants.

## Backend authority

Validate ability ownership/mode/slot, energy, cooldown, move state and collision; compute effect/damage and apply tick-based status. Define duration/stack cap in content.

## Persistence and interfaces

AbilityDefinition, SkillUnlock and magical ItemDefinition; current cooldown/status live in room, no client clock authority.

arena.input abilityId (Q/R); world ability inputs only for explicitly supported non-PvP effects; authoritative status snapshots. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Five distinct silhouettes/telegraphs, icons, VFX and sounds; reuse base rig cast clips.

Depends on: [progression-skills ](progression-skills.md), [equipment-loadouts ](equipment-loadouts.md), [fighting-mechanics ](fighting-mechanics.md)

## Failure handling

Unknown/locked ability denied; cooldown persists through reconnect; missing VFX cannot hide the server warning marker.

## Acceptance criteria

- Cannot cast while stunned, without energy, or before cooldown.
- Private player cannot use public-only unlock.
- Stacked slow/stun has defined cap and cannot permanently lock opponent.
