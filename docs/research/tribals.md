# Tribals survival and crafting reference

Date: 2026-11-12, Asia/Karachi. Targets: [publisher page](https://onrush.itch.io/tribalsio-multiplayer-survival-game), [official client](https://tribals.io/), [crafting guide](https://wiki.tribals.io/tribals.io-wiki/crafting). Evidence: E02 in [ledger](evidence/README.md).

## Published findings

The publisher describes exploration, gathering, crafting and persistent online survival. Its guide describes recipe discovery and a crafting queue. These establish player-facing concepts, not the server's transaction or persistence implementation. [Publisher](https://onrush.itch.io/tribalsio-multiplayer-survival-game), [guide](https://wiki.tribals.io/tribals.io-wiki/crafting).

## Observed boundary

Browser navigation reached the titled client. Initial accessibility output was empty. A later screenshot showed a branded start screen beneath a privacy overlay. Rejected optional cookies, saved that selection, then activated play. A normal click timed out on an animated button; a targeted force click reached an asset-loading screen waiting for the game connection. No gathering, inventory action or completed match was verified. Screenshots: [entry](evidence/tribals-entry.png), [loading](evidence/tribals-loading.png). Displayed version: 1.1.53, not a verified artifact identity.

## Original implementation proposal

Adopt a clear interaction prompt, a shared item grid and recipes that expose missing materials. Begin with instant crafting rather than copying the reference queue. Server validates range/capacity, claims resource once and commits inventory revision before confirming UI. Public saves and match-only inventory are separate.

Deliver [gathering](../features/gathering-loot.md)/[inventory](../features/inventory-storage.md) in phase 3, [crafting/upgrades](../features/crafting-upgrades.md) in 6. Hunger, thirst, base building, clans, firearms and trading are excluded because the supplied requirements do not request them.

## Unknowns

No REA inspection, private server code, database design, synchronization protocol, load test or transaction guarantee was recovered. The access limitation applies to this inspection only.
