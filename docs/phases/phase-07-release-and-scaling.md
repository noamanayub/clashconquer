# Phase 07: Release and scaling

Status: **implemented and locally validated** (2026-11-21) — see [Phase 7 report](../implementation/phase-07.md). MVP closes at phase 5; this phase does not imply later features are complete.

## Outcome and prerequisites

Release a measured, recoverable build and raise capacity only to proven limits.

Prerequisites: MVP stable; intended phase-6 release content frozen and content/schema versions pinned.

## Ordered implementation tasks

1. Profile client GPU/CPU/memory and optimize assets, LOD/instancing, subscriptions and network interest views. Verify keyboard/accessibility and loading/context-loss recovery.
2. Audit auth/CSRF/admission, schema/rate validation, inventory exploits, spectator data and stale generation commands. Fix critical issues before release.
3. Run 10→25→50→100 capacity tests, including near-half the room count in simultaneous arenas, reconnect churn and storage contention. Keep configured admission at last passing level.
4. If multi-host routing is required, add fenced room ownership, compare-and-swap location changes, durable outbox/inbox and host loss tests; otherwise retain simpler single-owner architecture.
5. Provision staging/production web, persistent WSS server, private DB/Redis and asset CDN. Automate additive migrations, compatible releases, drain/rollback and environment validation.
6. Capture metrics/alerts, run backup restore and pending-outcome reconciliation drill, write incident/runbook and stage complete two-mode journeys.

## Frontend and backend deliverables

| Owner | Required work |
|---|---|
| Frontend / game client | Measured quality tiers, responsive/accessibility fixes, network/recovery status and optimized production assets. |
| Backend / database | Capacity/admission controls, observability, backup/recovery, deployment drain, exploit tests and conditional distributed coordination. |
| Integration contracts | Stable versioned protocol/content admission; backward-compatible migration sequence; no arbitrary wire changes for optimization. |
| Art / content | Final compressed/licensed manifests, reproducible performance scene and baseline hardware report. |

Feature specifications: [Authoritative multiplayer synchronization](../features/multiplayer-sync.md), [Settings, controls, accessibility and responsive menus](../features/settings-accessibility.md), [Persistent saves and reconnect recovery](../features/persistence-reconnect.md).

Shared baseline: [API/events](../architecture/api-and-event-contracts.md), [database](../architecture/database-and-persistence.md), [gameplay decisions](../requirements/gameplay-decisions.md).

## Tests and scenarios

- [x] Record FPS/frame/tick/RTT/memory/network at each capacity, including worst-case duels.
- [x] Tampered actions, grant replay, stale lease owner and disconnect flooding.
- [x] Staging HTTPS/WSS cookies and CDN headers.
- [x] Graceful drain, database outage, restore, host failure and compatible rollback.
- [x] Complete public/private UX and accessibility regression.

## Exit gate

Release checklist, recorded capacity ceiling, tested restore/rollback, no critical data exploit and passing staging journeys. 100-player claim allowed only if that exact gate passes; otherwise release with lower explicit limit.

- [x] All phase-specific tests above have recorded results, environment and build/content version.
- [x] Client and server integration succeeds; mocked UI alone does not pass the phase.
- [x] Required assets, schema changes and failure/recovery behavior are included.
- [x] Update feature coverage status with evidence; preserve subsequent phases as planned.
