# Suroi alternate survival reference

Date: 2026-11-12, Asia/Karachi. Targets: [official browser client](https://suroi.io/), [official tutorial](https://suroi.io/rules/), [project repository](https://github.com/HasangerGames/suroi). Evidence: E05 in [ledger](evidence/README.md).

## Published findings

The official tutorial describes last-survivor victory, loot collection, configurable controls and a damaging gas zone that reduces safe space. The repository identifies the game as an open-source browser battle royale. These support survival-flow concepts; no source files were analyzed in this task. [Tutorial](https://suroi.io/rules/), [repository](https://github.com/HasangerGames/suroi).

## Observed boundary

Loaded a rendered menu with nickname, region, mode/team controls, loadout and settings. [Screenshot](evidence/suroi-menu.png). Entered generic nickname `ClashResearch` and attempted a duos match; the client displayed a join error. [Launch result](evidence/suroi-join-error.png). Menu access does not verify live survival or zone shrink. This failure is limited to the attempted session/region.

## Original implementation proposal

Adopt explicit alive count, optional zone timer/map boundary and elimination→spectator→results flow. Keep our 3D third-person world and isolated melee duels; do not adopt the reference's shooter loadout or direct world PvP. Parent room, not the arena, owns survivor count. Returning duel winner must spawn inside the current safe zone.

Deliver [survival](../features/survival-lifecycle.md)/[spectating](../features/spectating.md) in phase 5 and optional [zone](../features/shrinking-zone.md) in 6. No reference code/assets are copied or installed.

## Unknowns

No code-level analysis, network protocol, per-server capacity or zone-versus-duel interaction was established; the last interaction is specific to our proposed hybrid design.
