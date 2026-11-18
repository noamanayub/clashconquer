# Phase 01: Foundation

Status: implemented and locally validated. [Evidence, screenshots and limitations](../implementation/phase-01.md). HTTPS staging remains unverified. MVP closes at phase 5; this phase does not imply later features are complete.

## Outcome and prerequisites

One authenticated user can enter a local 3D map, move, return to dashboard and retain profile/settings.

Prerequisites: No existing source. Supplied requirements and these docs are the starting point.

## Ordered implementation tasks

1. Create TypeScript workspace for client/server/shared, pin compatible versions of the requested stack and document local environment placeholders. Add lint/type/build commands, config validation and a disposable PostgreSQL database.
2. Implement shared design tokens/primitives and the launch, login/register, dashboard, mode selection, basic character and settings routes. Preserve the game palette and responsive menus.
3. Implement account/profile/session/preferences APIs with migrations, password hashing, secure cookies, CSRF, validation and revocation. Make authentication usable locally and under staging HTTPS.
4. Create versioned content manifest, one original rig, authored low-poly terrain and matching collision/spawn metadata. Initialize Rapier asynchronously and show loading/errors.
5. Implement local third-person walking/running/sprinting/jumping/dodging and camera collision. Keep controller input/output contracts ready for server authority in phase 2.
6. Validate input contexts, settings focus, reduced motion and WebGL failure; publish setup/run instructions.

## Frontend and backend deliverables

| Owner | Required work |
|---|---|
| Frontend / game client | Launch/auth/dashboard and basic appearance UI, shared controls, terrain scene, local player/camera and settings. No fake multiplayer opponents. |
| Backend / database | Identity/profile/preferences migrations and APIs; session security, manifest service and environment validation. No live room simulation required yet. |
| Integration contracts | Auth/profile/content endpoints; shared action map, content IDs and map collision version. Agree one rig/scale/axis and reserved location states before network work. |
| Art / content | One map, rig and locomotion clips; game wordmark/icons; original/licensed asset manifest. |

Feature specifications: [Launch, authentication and dashboard](../features/launch-auth-dashboard.md), [Character appearance and customization](../features/character-customization.md), [Third-person movement and camera](../features/movement-camera.md), [Terrain, biomes and environment](../features/terrain-environment.md), [Settings, controls, accessibility and responsive menus](../features/settings-accessibility.md), [Persistent saves and reconnect recovery](../features/persistence-reconnect.md).

Shared baseline: [API/events](../architecture/api-and-event-contracts.md), [database](../architecture/database-and-persistence.md), [gameplay decisions](../requirements/gameplay-decisions.md).

## Tests and scenarios

- [x] Auth session lifecycle and ownership; invalid and duplicate inputs.
- [x] Local movement/collision/camera/blur behavior.
- [x] Keyboard-only menus, reduced motion and 390/768/1440px layouts.
- [x] Fresh-database migration, client/server builds and missing WebGL/WASM recovery.

## Exit gate

Login, dashboard, settings and local traversal work from clean setup; profile survives reload; no multiplayer/production claim. Security controls ship now rather than waiting for phase 7.

- [x] All phase-specific tests above have recorded results, environment and build/content version.
- [x] Client and server integration succeeds; mocked UI alone does not pass the phase.
- [x] Required assets, schema changes and failure/recovery behavior are included.
- [x] Update feature coverage status with evidence; preserve subsequent phases as planned.
