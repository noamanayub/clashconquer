# Security, performance and deployment

## Security from phase 1

Authenticate every HTTP mutation and room admission. Secure HttpOnly session cookies, exact CORS origin allowlists, CSRF defenses, hashed passwords and server-revocable refresh sessions are foundation work. WSS admission tickets are short-lived, single-use and role-bound. Rate-limit registration/login, room-code guesses, social/chat actions and gameplay messages. Do not include credentials in logs, URLs, screenshots or committed examples.

Every input is schema checked and state checked. Server derives player identity, quantities, stats, movement, collision, damage and results. Inventory transactions enforce scope/revision. Protect duel challenge acceptance with single parent ownership; stale room epochs cannot grant actions. Escape chat as text; allow only known emote/cosmetic IDs. Provide mute/block/report controls with social expansion. Spectator filters prevent private loot or hidden world-state leakage.

## Proposed performance gates

Define and record a baseline desktop (CPU, GPU, RAM, OS, browser/build), then run reproducible captures. Initial target: 1080p medium quality median ≥60 FPS, p95 frame time ≤25ms in a 10-player scene; local region RTT ≤100ms for combat playtest cohort. World server p95 simulation step <25ms at 30 Hz, arena p95 <12ms at 60 Hz. Do not market these as achieved until measured.

Phase 7 tests capacities 10 → 25 → 50 → 100 with 0%, 50%, and near-100% players in simultaneous duels. Use worst-case room state, gather contention, chat and reconnect churn. Admission limit stays at last passing level; no automatic jump to 100. Measure CPU, resident memory, event-loop delay, bytes/client/s, correction rate, pending outcomes and SQL latency. Region-specific fighting feel is a separate gate from average throughput.

Use R3F instancing/LOD/texture compression and server interest filtering. SQL is for transactional durable changes, never each physics tick. Start with a single room owner; add dedicated hosts and lease fencing only when measured demand requires it. Do not add unrelated infrastructure to a small MVP.

## Hosting and configuration

Frontend build on Vercel; HTTP/WSS Node host on a persistent dedicated service behind TLS proxy with WebSocket support. PostgreSQL managed backup and Redis private networking. S3-compatible assets behind CDN with immutable hashes and correct CORS. Config includes allowed origins, database/Redis endpoints, cookie domain, signing secrets, region, room/arena capacity, content/protocol versions and environment-specific URLs. Secrets are managed outside source. No production secrets in browser bundle.

Local implementation should offer client/server/PostgreSQL/Redis startup instructions with `.env.example` placeholders and deterministic seed content. CI gates shared contracts, unit/integration tests and builds. Staging runs multi-client join→collect→fight→result and private elimination flows with real WSS/cookies. Frontend preview success alone is not release proof.

## Deployment and recovery

Apply tested additive migrations, publish versioned assets, deploy compatible servers, then frontend. Drain hosts: stop new admissions, finish bounded arenas, checkpoint public worlds and settle results before shutdown. Active private matches exceeding drain deadline abort as no-contest with clear client status. Keep previous server/client/content versions for rollback; do not roll back across a destructive schema change.

Structured logs use requestId, roomId, matchId, duelId, outcomeId and locationRevision without sensitive payloads. Alert on pending outcomes >30s, repeated transfer rollbacks, tick budget breaches and error spikes. Run a backup restore and outcome reconciliation drill before release. Phase-7 exit requires passing capacity evidence, an incident runbook and no known item duplication paths.

## Validation boundaries

This library defines tests and targets. Phase 1 now has local build/runtime/security/migration evidence in [the implementation report](../implementation/phase-01.md). No deployed match, 100-player capacity, hardware FPS target or anti-cheat effectiveness is established. See [documentation validation](../validation-report.md) for checks actually performed.
