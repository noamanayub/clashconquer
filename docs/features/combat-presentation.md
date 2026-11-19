# Combat camera, HUD, animation and effects

Status: proposed implementation specification. Delivery: [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 4 side-view arena camera, dual-fighter numeric HUD, combat rig poses and reduced-motion camera behavior implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Phase 6 elemental VFX sets remain planned.

## Purpose and player flow

Make fight state readable without allowing visuals to determine damage.

Committed arena entry → side camera/countdown → HP/timer/move feedback → KO/victory → result.

## Reference findings

NANQUIM publisher emphasizes readable fighting and specials; the project adopts readable telegraphs, not its art or claimed simulation internals. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Camera always frames both fighters and bounds; server timer/health drive HUD. Animation events cannot issue authoritative damage. Reduced motion removes shake/swoop/flash only. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Blend shared rig clips from action phase, align sockets, add numeric health/timer and energy/cooldown indicators; sync audio and confirmed hit effects.

## Backend authority

Publish public action phase, hit confirmation and remaining ticks without private inventory; no rendering responsibility on server.

## Persistence and interfaces

Asset/move manifest durable content; presentation preferences in account/local settings; no per-frame animation SQL.

ArenaState and confirmed-hit/result events; /me/preferences. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

One arena, rig clips, impact sounds, orange/red VFX; five elemental sets in 6.

Depends on: [fighting-mechanics ](fighting-mechanics.md), [settings-accessibility ](settings-accessibility.md)

## Failure handling

Missing optional VFX falls back to hit marker; animation delay cannot postpone KO; context loss exposes recovery UI.

## Acceptance criteria

- Both fighters and HP remain readable at 16:9 and narrower desktop layouts.
- Rendered attack phases align with debug server frames.
- Reduced-motion mode retains all meaningful combat feedback.
