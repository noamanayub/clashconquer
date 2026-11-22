# Development phases

Build vertical slices: each phase includes client, authoritative backend, persistence/content and integration tests. A UI-only phase is not complete. Phase 1 is implemented and locally validated; see [report](../implementation/phase-01.md). Phase 2 is implemented and locally validated; see [report](../implementation/phase-02.md). Phase 3 is implemented and locally validated; see [report](../implementation/phase-03.md). Phase 4 is implemented and locally validated; see [report](../implementation/phase-04.md). Phase 5 (closing the 2–10-player MVP) is implemented and locally validated; see [report](../implementation/phase-05.md). Phase 6 (Expansion) is implemented and locally validated; see [report](../implementation/phase-06.md). Phase 7 (Release and scaling) is implemented and locally validated; see [report](../implementation/phase-07.md). Phase 8 (Future team deathmatch) is implemented and locally validated; see [report](../implementation/phase-08.md).

The initial playable MVP closes at phase 5 with 2–10 simultaneous players, one map/arena, gathering/inventory, public respawn and private elimination. Phase 6 expands content; phase 7 proves release quality and capacity; phase 8 is a future mode. Security and profiling begin in phase 1.

| Phase | Completion outcome | Dependencies |
|---|---|---|
| [01: Foundation](phase-01-foundation.md) | One authenticated user can enter a local 3D map, move, return to dashboard and retain profile/settings. | Foundation |
| [02: Multiplayer](phase-02-multiplayer.md) | 2–10 authenticated users share a server-authoritative world and create/join isolated private lobbies. | Prior phase exit plus listed prerequisites |
| [03: Core systems](phase-03-core-systems.md) | Explore, collect, store, equip and consume items without duplicate grants or cross-mode leakage. | Prior phase exit plus listed prerequisites |
| [04: Arena fighting](phase-04-arena-fighting.md) | Two players challenge, transfer, fight and return safely with one verified result. | Prior phase exit plus listed prerequisites |
| [05: Survival MVP](phase-05-survival-mvp.md) | Complete the first 2–10-player MVP with private elimination and a verified match ending. | Prior phase exit plus listed prerequisites |
| [06: Expansion](phase-06-expansion.md) | Add the requested fantasy, progression, social and environment depth on proven systems. | Prior phase exit plus listed prerequisites |
| [07: Release and scaling](phase-07-release-and-scaling.md) | Release a measured, recoverable build and raise capacity only to proven limits. | Prior phase exit plus listed prerequisites |
| [08: Future team deathmatch](phase-08-future-team-deathmatch.md) | Deliver a separate fast team combat mode using shared infrastructure. | Prior phase exit plus listed prerequisites |

## Scheduling and progress

Do not assign calendar dates without team availability, asset readiness and measured velocity. Within each phase, implement contracts/data first, server checks next, client interactions/assets next, then integrate and test the full slice. Blocking issues stop the dependent phase, not unrelated documentation. No phases are marked complete until their exit gates pass.

100 players is a long-term target, not MVP scope or a documented achievement. Record the last passing public/private capacity separately, with simultaneous-arena load. Do not infer capacity from a single empty-world benchmark.
