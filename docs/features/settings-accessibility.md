# Settings, controls, accessibility and responsive menus

Status: Phase 1 slice implemented and locally validated; later slices remain planned. See [evidence and limits](../implementation/phase-01.md). Delivery: [Phase 1](../phases/phase-01-foundation.md), [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 7](../phases/phase-07-release-and-scaling.md).

Phase 4 arena reduced-motion camera and accessible numeric combat meters implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Later delivery slices below remain planned.

## Purpose and player flow

Keep menus operable and combat feedback legible across supported desktop setups.

Open settings → adjust bindings/audio/quality/reduced motion → preview → save → return with focus restored.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Desktop keyboard/mouse gameplay MVP; responsive menus at mobile/tablet sizes. Separate world/arena bindings. Esc does not pause multiplayer. Reduced motion and numeric/categorical status alternatives required. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Build settings dialog, binding conflict detection, accessible form labels/focus, audio sliders, quality presets and touch-friendly menu controls.

## Backend authority

Validate bounded preference payload and version; no backend control of device rendering. Enforce account ownership for saved settings.

## Persistence and interfaces

Preferences record plus non-sensitive local fallback; no secrets or authoritative gameplay values in localStorage.

PATCH /me/preferences; client-only audio/render controls with validated saved projection. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Consistent focus style/icons, readable font and game palette; no new motion dependency without need.

Depends on: Foundation contracts/content definitions; no prior feature dependency.

## Failure handling

Corrupt saved settings reset to safe defaults; unsupported graphics preset degrades with notice; remapping cannot strand Escape/back navigation.

## Acceptance criteria

- Keyboard-only menu journey and focus return pass.
- No horizontal overflow at 390/768/1440px; contrast verified.
- Reduced motion disables shake/flash; chat and settings suppress held combat inputs.
