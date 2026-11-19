# Phase 04: Arena fighting

Status: **implemented and locally validated** (2026-11-19). See [Phase 4 report](../implementation/phase-04.md). MVP closes at phase 5; this phase does not imply later features are complete.

## Outcome and prerequisites

Two players challenge, transfer, fight and return safely with one verified result.

Prerequisites: Phase 3 durable inventory and validated loadouts pass; one rig and arena manifest available.

## Ordered implementation tasks

1. Implement parent DuelCoordinator, reservation/location state machine, durable transfer/outcome intent, immutable loadout snapshots and 10s two-client readiness handshake.
2. Build challenge/accept/decline, preload/loading/error and reduced-motion transition UI. Reserve two authenticated arena seats; block all world actions once committed.
3. Implement ArenaRoom 60 Hz combat with punch/kick/block/dodge/jump, combo buffering, server hit/hurtboxes, guard break and simultaneous hit batching from D07/D08/frame seeds.
4. Implement side camera, numeric HP/timer/stamina/energy HUD, shared rig attacks/reactions and confirmed sound/VFX. Document latency feel before adding complex combos.
5. Finalize results/reward grants exactly once; show pending/committed states; restore winner pre-duel vitals and safe return, public loser full safe respawn with no item loss.
6. Add pre-start abort, 10s arena reconnect/forfeit and reconciliation worker. Test several disjoint arenas and all transfer failure boundaries.

## Frontend and backend deliverables

| Owner | Required work |
|---|---|
| Frontend / game client | Challenge dialog, locked-loadout view, arena scene/controls, combat HUD and results/return flow. |
| Backend / database | Two-player ownership transfer, authoritative move simulation, tie/forfeit resolution, durable grants/history and safe return. |
| Integration contracts | duel.challenge/respond; duel.offered/prepare; arena.ready/input; location.changed/arena.result. outcomeId is internal authority, never a client win submission. |
| Art / content | One bounded arena and full starter combat/reaction/KO/victory clips; original punch/kick data and impact audio. |

Feature specifications: [Third-person movement and camera](../features/movement-camera.md), [Public worlds and safe respawn](../features/public-worlds.md), [Authoritative multiplayer synchronization](../features/multiplayer-sync.md), [Equipment and combat loadouts](../features/equipment-loadouts.md), [Health, stamina and energy](../features/vitals.md), [XP, levels, skills and unlocks](../features/progression-skills.md), [Challenges and atomic arena transfer](../features/duel-transfer.md), [Arena fighting and combos](../features/fighting-mechanics.md), [Combat camera, HUD, animation and effects](../features/combat-presentation.md), [Fight results, rewards, respawn and item loss](../features/results-rewards.md), [Settings, controls, accessibility and responsive menus](../features/settings-accessibility.md), [Persistent saves and reconnect recovery](../features/persistence-reconnect.md).

Shared baseline: [API/events](../architecture/api-and-event-contracts.md), [database](../architecture/database-and-persistence.md), [gameplay decisions](../requirements/gameplay-decisions.md).

## Tests and scenarios

- [x] A→B versus C→A race; one seat load failure and late readiness.
- [x] No outside interference or inventory mutation while reserved/fighting.
- [x] Attack frames/block/dodge/combos and repeated active-frame hit dedup.
- [x] Timeout/sudden death/simultaneous KO and one/both disconnects.
- [x] Lost result response/DB outage grants once; multiple arenas return correctly.
- [x] 50/100/150ms RTT cohort records responsiveness and correction limits.

## Exit gate

Complete public explore→collect→challenge→fight→result→return/respawn flow passes. Unsettled results block another duel until reconciled; no unsupported rollback-netcode claim.

- [x] All phase-specific tests above have recorded results, environment and build/content version.
- [x] Client and server integration succeeds; mocked UI alone does not pass the phase.
- [x] Required assets, schema changes and failure/recovery behavior are included.
- [x] Update feature coverage status with evidence; preserve subsequent phases as planned.
