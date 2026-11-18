# Voxiom browser reference

Date: 2026-11-12, Asia/Karachi. Target: [official entry](https://voxiom.io/). Evidence: E01 in [ledger](evidence/README.md).

## Actions and observations

Web retrieval returned a title but no readable lines. An isolated Playwright browser attempted navigation and returned `net::ERR_QUIC_PROTOCOL_ERROR`. Gameplay did not load in this attempt. No inventory, collection, crafting or network architecture was observed. The entry title presents building/crafting/shooting, which is insufficient to establish detailed mechanics.

## Replacement and implementation proposal

Use [Tribals published gathering/crafting material](tribals.md) for actionable inventory concepts, [Dojo Duel](dojo-duel.md) for verified fighting presentation and [Suroi](suroi.md) as an additional survival source. Keep the voxel-inspired aesthetic from the supplied requirements, without assuming editable blocks are required.

Proposed implementation: authored low-poly map, content-driven resource nodes, 24-slot owned inventory and authoritative grants. See [terrain](../features/terrain-environment.md), [gathering](../features/gathering-loot.md) and [inventory](../features/inventory-storage.md). Phase 1 establishes terrain; phase 3 adds collection/inventory; phase 6 expands content. No Voxiom source or assets are reused.

## Unknowns

No current playable session, server authority, packet format, item rules or performance measurements were established. Do not claim Voxiom was reverse engineered or unavailable worldwide.
