# Security, performance and deployment

## Security from phase 1

Authenticate every HTTP mutation and room admission. Secure HttpOnly session cookies, exact CORS origin allowlists, CSRF defenses, hashed passwords and server-revocable refresh sessions are foundation work. WSS admission tickets are short-lived, single-use and role-bound. Rate-limit registration/login, room-code guesses, social/chat actions and gameplay messages. Do not include credentials in logs, URLs, screenshots or committed examples.

Every input is schema checked and state checked. Server derives player identity, quantities, stats, movement, collision, damage and results. Inventory transactions enforce scope/revision. Protect duel challenge acceptance with single parent ownership; stale room epochs cannot grant actions. Escape chat as text; allow only known emote/cosmetic IDs. Provide mute/block/report controls with social expansion. Spectator filters prevent private loot or hidden world-state leakage.

## Proposed performance gates

Define and record a baseline desktop (CPU, GPU, RAM, OS, browser/build), then run reproducible captures. Initial target: 1080p medium quality median ≥60 FPS, p95 frame time ≤25ms in a 10-player scene; local region RTT ≤100ms for combat playtest cohort. World server p95 simulation step <25ms at 30 Hz, arena p95 <12ms at 60 Hz. Do not market these as achieved until measured.

Phase 7 tests capacities 10 → 25 → 50 → 100 with 0%, 50%, and near-100% players in simultaneous duels. Use worst-case room state, gather contention, chat and reconnect churn. Admission limit stays at last passing level; no automatic jump to 100. Measure CPU, resident memory, event-loop delay, bytes/client/s, correction rate, pending outcomes and SQL latency. Region-specific fighting feel is a separate gate from average throughput.

Use R3F instancing/LOD/texture compression and server interest filtering. SQL is for transactional durable changes, never each physics tick. Start with a single room owner; add dedicated hosts and lease fencing only when measured demand requires it. Do not add unrelated infrastructure to a small MVP.

## Hosting and configuration

Serve the static Vite build and proxy the Node.js HTTP and WebSocket ports from the same HTTPS origin. On Hostinger, use VPS hosting for the realtime process. Hostinger Web and Cloud hosting do not accept inbound WebSockets. Keep PostgreSQL on a private network with managed backups and store secrets outside source. Use a CDN for hashed frontend assets. [Hostinger Node.js limits](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/)

On a VPS, bind the game process to loopback with `HOST=127.0.0.1`, set `APP_ORIGIN` to the exact HTTPS origin, and run the production build with `NODE_ENV=production`. In the TLS reverse proxy, forward `/api/` to `127.0.0.1:3101` without rewriting the path. Set `TRUST_LOOPBACK_PROXY=1` and have the reverse proxy overwrite `X-Forwarded-For` with the connecting client IP (`$remote_addr` in Nginx). This keeps HTTP rate limits per client. Forward `/realtime/` to `127.0.0.1:3102/` with the prefix removed, HTTP/1.1, the WebSocket upgrade headers, and the browser's `Origin`. Serve `apps/client/dist` with an SPA fallback for other paths.

### Concurrent realm capacity

Public worlds fill one shard before opening another. `PUBLIC_SHARD_CAPACITY` controls how many players share a simulation. `REALM_MAX_SESSIONS` caps active sockets and held seats per Node process and refuses new admissions at the limit. Set both from staging measurements with CPU, memory and network headroom. Existing players retain their reconnect seats at the process limit.

For 10,000 concurrent users across separate realms, run independent realm deployments with their own origins and databases. Keep HTTP admission and WebSocket connections on the same realm. Multiply the safe measured capacity per realm by the number of realms, including spare capacity for reconnects and restarts. Shared accounts, cross-realm invitations, and routing within a single logical realm would require shared admission and session ownership because the current implementation keeps those records in its realm process.

Run the local allocation and idle WebSocket benchmark with `SCALE_CONNECTED_USERS=100 node --env-file=.env --import tsx --test apps/server/src/scale-1000.test.ts`. The test distinguishes 1,060 reserved seats from actually connected sockets and records tick time, event-loop delay, memory and frame counts. Before sizing production, repeat at the planned limit with a separate load generator, TLS, movement, crafting, combat, and reconnect bursts on the target VPS hardware.

## Deployment and recovery

Apply tested additive migrations, publish versioned assets, deploy compatible servers, then frontend. Drain hosts: stop new admissions, finish bounded arenas, checkpoint public worlds and settle results before shutdown. Active private matches exceeding drain deadline abort as no-contest with clear client status. Keep previous server/client/content versions for rollback; do not roll back across a destructive schema change.

Structured logs use requestId, roomId, matchId, duelId, outcomeId and locationRevision without sensitive payloads. Alert on pending outcomes >30s, repeated transfer rollbacks, tick budget breaches and error spikes. Run a backup restore and outcome reconciliation drill before release. Phase-7 exit requires passing capacity evidence, an incident runbook and no known item duplication paths.

## Validation boundaries

This library defines tests and targets. Phase 1 now has local build/runtime/security/migration evidence in [the implementation report](../implementation/phase-01.md). No deployed match, 100-player capacity, hardware FPS target or anti-cheat effectiveness is established. See [documentation validation](../validation-report.md) for checks actually performed.
