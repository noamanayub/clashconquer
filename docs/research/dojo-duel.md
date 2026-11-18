# Dojo Duel fighting reference

Date: 2026-11-12, Asia/Karachi. Target: [developer-hosted game page](https://hatdoc1030.itch.io/dojo-duel). Evidence: E03 in [ledger](evidence/README.md).

## Actions and observed findings

Opened the page, launched its embedded game, selected CPU mode and a fighter, then started a fight. Sent one punch-key input. Inspected [menu screenshot](evidence/dojo-menu.png) and [arena screenshot](evidence/dojo-arena.png). The arena visibly showed two fighters on a horizontal stage, opposing health bars, a central numeric timer, round indicators and special meters. The later capture showed a downed fighter. That capture alone does not verify the punch landed, combo timings, blocking rules or full match settlement.

## Published findings

The developer describes short punch/kick strings, blocking and launch attacks. Treat those as published mechanics beyond this brief runtime inspection. [Developer page](https://hatdoc1030.itch.io/dojo-duel).

## Original implementation proposal

Use two readable silhouettes, opposing numeric health bars and central timer. Begin with one shared rig and three-hit combo. Author startup/active/recovery data and simple hurtboxes on the server; client animation follows confirmed action phase. Use our own controls and art rather than importing the reference characters or balance.

[Arena fighting](../features/fighting-mechanics.md), [presentation](../features/combat-presentation.md) and [transfer](../features/duel-transfer.md) ship in phase 4. Phase 6 adds richer move variants and elemental effects. Our one-round MVP differs intentionally from a multi-round reference to bound survival-match duration.

## Unknowns

No online opponent session, source-code inspection, frame-data extraction, rollback behavior or proprietary backend authority was verified. Playwright observations are not REA Evidence records.
