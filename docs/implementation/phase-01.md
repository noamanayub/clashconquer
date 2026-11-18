# Phase 1 implementation and local validation

Date: 2026-11-12, Asia/Karachi. Status: **implemented and validated locally**. Later phases remain planned. Production deployment, HTTPS staging, multiplayer and release capacity are not established by these checks.

Validation environment: Windows, Node.js 22.23.4, existing PostgreSQL 17 binaries, isolated CLI-controlled Chromium. App version 0.1.0; content version `greenvalley-1.0.0`. No target-hardware FPS benchmark was performed.

## Delivered

| Area | Implementation |
|---|---|
| Workspace | React/TypeScript/Vite client, Fastify/TypeScript API, shared schemas and content, pinned npm lockfile, lint/type/build/test commands |
| Visual direction | Supplied sunset-valley artwork/logo in the launch/account/dashboard screens; dark panels and orange actions; original low-poly village, bridge, river, trees, castle and crystal landmark |
| Character | Original Wayfarer GLB, hierarchical rigid-mesh rig, Idle/Walk/Run/Jump/Dodge clips, three cape/hair/skin palettes and live preview |
| Accounts | Real PostgreSQL/Prisma profiles, salted scrypt passwords, short-lived signed JWT cookies, hashed rotating refresh credentials, session revocation, origin/CSRF validation and rate limits |
| Saved data | Account identity, appearance and settings, with optimistic revision checks. No world-position persistence claim in phase 1 |
| Movement | Rapier character controller, normalized camera-relative running, Ctrl walk, sprint stamina, jump, dodge, boundaries, house/tree/rock/bridge collision, mouse capture and obstruction-aware camera |
| Settings | Graphics tiers, ambient volume, mouse sensitivity, reduced motion, conflict-checked rebinding, keyboard dialog operation and input suppression |
| Loading/recovery | Session and manifest states, GLB/WASM loading overlay, content-version mismatch rejection, retries, renderer error boundary and graphics-context-loss recovery |

The API content manifest declares phase-1 capabilities only, plus map/spawn/collider data and the generated model's SHA-256. Every active map collider is sourced from shared content. No fake remote players, inventory, currency, combat or quest completion are presented as implemented gameplay.

## Screenshots of the implementation

- [Launch menu](screenshots/launch.png).
- [Character customization](screenshots/character.png).
- [Playable Greenvalley](screenshots/greenvalley.png).
- [Mobile launch layout](screenshots/mobile-launch.png).
- [In-world settings](screenshots/world-settings.png).
- [WebGL-unavailable recovery](screenshots/webgl-fallback.png).

These are captures of the local implementation. The painted reference landscape appears in menus; gameplay uses original simplified 3D geometry and does not reproduce the reference's full anime character/terrain detail.

## Validation performed

- `npm run check`: lint, shared/server/client TypeScript, client/server production builds and **8 passing automated tests**.
- Database-backed tests exercise registration, password hashing, profile access, rejected CSRF/origin, allowed cosmetics, stale revisions, refresh rotation/replay rejection, logout/revocation, login persistence and production cookie flags.
- Shared/content tests exercise diagonal speed, strafe orientation, walk speed, binding conflicts, rejected cosmetic IDs, valid spawn and the GLB hash/five animation clips.
- `npm run db:verify`: applied the tracked migration to a new disposable database in the project-owned local cluster, checked all three foundation tables, then removed that verification database.
- `npm audit`: no known vulnerabilities reported at validation time, including development dependencies. The router was updated and a focused `minimatch` override resolves the lint tool's advisory.
- Compiled-server health is checked separately from TypeScript compilation; Prisma's generator explicitly emits `.js` ESM import extensions for Node.

## Browser observations

| Scenario | Actual result |
|---|---|
| Register through the launch CTA | Created a synthetic local QA account and reached dashboard |
| Save appearance and reload | Selected azure cape remained selected and appeared in gameplay |
| Settings persistence | Ambient volume and reduced-motion settings survived reload |
| Forward traversal | Position changed from `(0, 12)` to `(0, 5)` using actual keyboard input |
| Jump | Collider center rose from about 0.93 m to 1.93 m in the sampled frames |
| Sprint | Stamina decreased from 100 to 83 during the test |
| Modal input suppression | Z position remained unchanged while holding forward with settings open, after allowing the last HUD update to settle |
| Left strafe and house collision | Left input moved X to about -12.10; forward traversal stopped at the house boundary near Z=4.83 |
| Mouse look | Clicking the real canvas successfully obtained pointer lock |
| Keyboard settings | Enter activated rebinding/save; a duplicate W binding was rejected; a valid B jump binding saved |
| WebGL unavailable | A temporary tab with WebGL contexts disabled displayed the recovery heading and retry button |
| Responsive menus | Launch/dashboard/settings had no horizontal overflow at 390, 768 and 1440px: 9 checked cases |
| Graphics recovery | Context loss during repeated development hot reloads displayed recovery UI; a full reload restored the world. Only one recovery/settings dialog is shown at a time |

The screenshots were inspected visually. Local browser observations are not a hardware benchmark or production load test. Third-party Three.js/Rapier dependencies emit deprecation warnings in development; no application exception occurred in the final world-entry checks.

## Operating the foundation

Run `npm run setup`, then `npm run dev` from the repository root. Browse `http://localhost:5173`. API: `127.0.0.1:3101`; owned local PostgreSQL: `127.0.0.1:55435`. Existing system PostgreSQL and the unrelated service on port 3001 are unchanged. Local secrets and database files are ignored; no credentials belong in documentation.

See the root README for full setup, supported controls, production commands and database stop instructions. No public site was published and no Git commit or push was made.

The synthetic browser QA account was removed after validation. Preview processes were stopped for handoff; run `npm run dev` to reopen the local game. Existing database data and supplied references were preserved.

## Remaining boundaries and next phase

The playable character is an original rigid hierarchical low-poly rig, not a detailed skinned anime production character. The small map is authored geometry, not a streaming terrain system. Combat, gathering, inventory, public shards/private lobbies, saved world positions and multiplayer reconnection remain unimplemented. Mobile menus work; keyboard/mouse gameplay is desktop first.

Three.js/character rendering and Rapier are lazy-loaded when entering the 3D preview/world. The production HTML does not preload physics. The world bundle still triggers Vite's size warning because it includes physics WASM; compression/worker/asset budgets and hardware performance belong to the later optimization gates, rather than a false 60 FPS claim.

HTTPS deployment behavior is configured and cookie flags are tested, but a real TLS staging journey remains unverified. Phase 2 begins with authenticated room admission, authoritative server movement, nearby-player synchronization, private lobbies and bounded reconnection using the existing shared control/collider contracts.
