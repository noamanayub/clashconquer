# Phase 2 implementation and local validation

Date: 2026-11-12, Asia/Karachi. Status: **implemented and validated locally**, capped at ten players per world/lobby. Phase 3 is next. Survival starts remain unavailable until Phase 5. This is a local development result, not deployment or release-capacity certification.

Environment: Windows, Node.js 22.23.4, PostgreSQL 17 on the project-owned port 55435, Chromium controlled through Playwright. App 0.1.0, content `greenvalley-1.0.0`, protocol 2. Installed Colyseus core 0.18.28, SDK 0.18.10 and Rapier 0.19.2. Existing artwork, map, rig and animations are reused.

## Delivered slice

| Area | Frontend | Backend and persistence |
|---|---|---|
| Public worlds | Nearby avatars, interpolated movement, nameplates, population and measured ping | Ten-seat public shards; shared static map collision; 30 Hz authoritative physics and 20 snapshots/s |
| Local movement | Fixed-step prediction, authoritative correction and replay of unacknowledged inputs | Strict sequenced input schema; speed, stamina, jump and dodge derived by server; no client position or elapsed-time authority |
| Admission | Active-session resume/leave controls and actionable errors | Authenticated, CSRF-protected reservations; account-bound, native-seat-bound one-use tickets; one active membership per account |
| Private lobbies | Create/join forms, copy invitation link, member/ready list, host settings | Random eight-character codes, hashed durable code reference, 2–10 seat limits, reserved-seat accounting, host handover and revision-controlled configuration |
| Friends | Exact-username requests, incoming accept/decline, outgoing requests, friend removal and coarse presence | Canonical unique pairs, serializable request acceptance, recipient authorization, durable friendships; 45-second presence TTL and 15-second menu polling |
| Recovery | Reconnect banner, bounded retries, full snapshot restore on reload | 30-second held seat; rotated native reconnect token and location revision; disconnected bodies stop receiving movement inputs |
| Public saves | Restore previous public position on subsequent admission | Ten-second and leave checkpoints, content/bounds/obstacle checks and generation-fenced writes |
| Presentation | Responsive lobby/friends pages, original orange actions and fantasy typography | No fabricated matchmaking regions, combat results, survivor counts or rankings |

## Screenshots

- [Public world with multiple real clients](screenshots/phase-02-public-world.png).
- [Private lobby and host settings](screenshots/phase-02-private-lobby.png).
- [Friends after request acceptance](screenshots/phase-02-friends.png).
- [Room menus at 390 px](screenshots/phase-02-mobile-rooms.png).

## Runtime contract

Authenticated REST is under `/api/v1`. `POST /sessions/admit` accepts public mode and the matching content version; private admission uses `POST /rooms` or `POST /rooms/join` with an invitation code. A room ID alone does not authorize joining. The reservation response contains the native seat reservation, room ID, mode and location revision. `GET /sessions/current` is owner-only; `POST /sessions/leave` explicitly releases membership.

Realtime uses `/realtime` through the same-origin proxy to port 3102. Rewrite away the `/realtime` prefix for both HTTP and socket upgrades. Native Colyseus creation/join matchmaking methods are disabled. Its bearer-token reconnect endpoint is retained because the SDK requires it; the room rechecks the bound account session before restoring membership. WebSocket upgrades enforce the configured origin and a 4096-byte maximum message payload.

`world.input` contains `{protocolVersion, locationRevision, inputSeq, input:{forward,right,yaw,sprint,jump,dodge,walk}}`. Extra position, elapsed-time or user identity fields fail validation. The server queue holds at most eight inputs; accepted lead is bounded to 64 sequences; the client applies backpressure at 16 unacknowledged commands; each tick consumes at most one input. Missing input is neutral. No network input buffering survives a reconnect. Owner snapshots contain the full movement state and last acknowledged sequence; peer projections contain only public identity, appearance, position, animation and connection state. Distance filtering occurs on the server at 60 world units.

Lobby commands are `lobby.ready`, `lobby.configure` and gated `lobby.start`. Ready/configure carry a UUID request ID and the current location revision. Configure also requires the current configuration revision and host identity. Config changes clear readiness. Start returns `MODE_UNAVAILABLE`; it never simulates a match. Invitation links prefill a code and require an explicit join.

## Validation evidence

`npm test` passes 11 tests, including the existing account/session/content tests, movement-contract tests and real SDK/WebSocket integration. Integration exercises ten clients in one authoritative world, peer position agreement, private-data filtering, strict invalid-input rejection, stale location revisions, single active membership, token rotation, within-grace restore, after-grace expiry, public checkpoints, last-seat concurrency, private admission authorization, ready state, host-only settings, host handover, disabled survival starts and friend-request ownership. Additional checks cover consumed ticket reuse, distant-player filtering, stale checkpoint generations and two simultaneous isolated private lobbies.

Two independent browser contexts registered real synthetic accounts, saw each other's avatar/nameplate, moved through the server simulation, and recovered the authoritative position after reload. An additional browser check interrupted the socket with the recoverable Colyseus close code, verified that automatic recovery rotated the saved token, then reloaded successfully with that token. They created/joined a lobby, changed readiness, synchronized a host name change, transferred host on departure, and sent/accepted a friend request. Room and friends menus were checked at widths 390, 768 and 1440 without horizontal overflow. Screenshots above were opened and visually inspected. Synthetic accounts are removed after QA.

Local server-only samples, measured during the socket integration test:

| Connected clients | Tick samples | p95 simulation tick |
|---|---|---|
| 2 | 18 | 1.35 ms |
| 10 | 56 | 2.52 ms |

These are short Windows localhost measurements of the simulation loop, excluding network transit, rendering and database checkpoint cost. They do not establish browser FPS, WAN quality, soak stability, production throughput or 100-player capacity. The shipped cap stays at ten. A browser test forwarded real socket traffic with 150 ms delay in each direction, verified continued authoritative movement and convergence within 0.4 world units after release, and checked that the pending input queue stayed at or below 16. This uses Playwright [WebSocket routing](https://playwright.dev/docs/api/class-websocketroute) against the real realm, not mocked game snapshots. Extensive jitter/loss, WAN and soak testing remains part of release validation.

Type checking, lint, production builds, fresh-database migration verification and dependency audit passed (zero reported vulnerabilities). The compiled server started its API/realtime services and returned HTTP 200 from health on isolated smoke-test ports. The fresh migration check verifies all seven application tables. Vite still reports large lazy-loaded game/graphics chunks. Three/Rapier dependencies emit deprecation warnings; these checks do not establish a release-ready bundle size or performance target.

## Implementation limits and next phase

The current realm is one process with in-memory room allocation, active leases and presence. Room configurations and friendships persist, but active room codes expire on a process restart. Public positions survive through PostgreSQL checkpoints. Redis/distributed ownership, inter-region matchmaking, shared-process failover and production observability belong to later phases. Deploy one realm process until those controls exist.

Private rooms are gathering lobbies, not private survival maps. Combat, resource gathering, item transactions, survival elimination, zone damage and rankings are not included. Player capsules collide with static world geometry, not one another. Phase 3 adds validated gathering/loot, inventory/storage, equipment/loadouts and server-owned vital-item transactions on top of these membership and save foundations. See [Phase 3](../phases/phase-03-core-systems.md).
