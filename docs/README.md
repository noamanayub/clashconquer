# Clash & Conquer documentation

Browser-first 3D multiplayer exploration and isolated 1v1 fighting, with public respawn and private survival elimination.

**Status:** implementation specifications and research, 2026-11-12 (Asia/Karachi). Phase 1 is implemented and locally validated; see [implementation report](implementation/phase-01.md). Phase 2 multiplayer is also implemented and locally validated; see [Phase 2 report](implementation/phase-02.md). Phases 3-8 remain planned. No public deployment exists. Proposed defaults supplement the original requirements and are labelled as design choices. Reference findings are bounded by their evidence; no proprietary backend was recovered.

## Start here

1. [Original requirements](requirements/original-requirements.md): preserved user source.
2. [Gameplay decisions](requirements/gameplay-decisions.md): mode/save/combat/zone/disconnect defaults.
3. [Research and evidence](research/README.md): what was actually inspected and what remains unknown.
4. [System architecture](architecture/system-overview.md): client/server/database ownership and complete game flows.
5. [Feature index](features/README.md): each feature's client/backend/data/assets/contracts/tests.
6. [Development phases](phases/README.md): ordered frontend/backend vertical slices and exit gates.
7. [Coverage matrix](requirements/feature-coverage-matrix.md): each supplied requirement linked to work.
8. [Validation report](validation-report.md): documentation checks actually performed and runtime limits.

## Architecture guides

- [Frontend](architecture/frontend.md) and [backend/realtime](architecture/backend-and-realtime.md).
- [Database/persistence](architecture/database-and-persistence.md) and [API/events](architecture/api-and-event-contracts.md).
- [Assets/animation](architecture/assets-and-animation.md) and [security/performance/deployment](architecture/security-performance-and-deployment.md).

## Delivery boundary

Phase 5 closes the 2–10-player MVP. Phase 6 adds fantasy/progression/content/social depth; phase 7 verifies release and scales only to measured capacity; phase 8 adds future TDM. Security, accessibility and data correctness start in phase 1. No dates or effort estimates are invented without a team/asset plan.

Retain React/TypeScript/Vite, R3F/Three.js, Tailwind, Node/Colyseus, Rapier, PostgreSQL/Prisma, Redis and S3-compatible storage as proposed. Use the supplied orange/red/black game identity. Do not copy reference assets or import unrelated reference mechanics.

## Maintaining the library

Change a gameplay rule in the decision register first, then update its feature, contracts, phase tests and coverage rows. Keep statuses planned until actual implementation evidence exists. Run `py docs/tools/validate_docs.py` to check internal links, coverage, feature sections, phase assignments and source integrity. The validator does not contact external websites or test a game.
