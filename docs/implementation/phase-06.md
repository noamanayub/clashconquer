# Phase 6 implementation and local validation

Date: 2026-11-21, Asia/Karachi. Status: **implemented and validated locally**. Building on the Phase 1–5 MVP, Phase 6 delivers the full expansion slice: prerequisite-aware skill tree unlocks, five elemental arena abilities (`fire_burst`, `ice_lance`, `lightning_surge`, `wind_gale`, `earth_shatter`) with Q/R slots and capped status stacking, `craft.request` recipe & upgrade contract plus personal storage (`PUBLIC` scope `"storage"`), optional server-timed shrinking safe zone with arena immunity and safe-return clamping, exploration challenges & persistent `PublicWorldDelta` records, room/spectator chat & emotes with XSS sanitization, rate limiting, blocking and moderation reports, and regional normalized ranked matchmaking with seasonal Elo (`K = 24`) leaderboards and automatic achievements.

Environment: Windows, Node.js 22.23.4, project-owned PostgreSQL 17 on port 55435. App 0.1.0, content `greenvalley-2.0.0`, protocol 2, phase 6.

## Delivered slice

| Area | Frontend | Backend and persistence |
|---|---|---|
| Skill tree & 5 elemental abilities | Q/R elemental ability buttons with energy cost, live cooldown countdown, and active status badges (`BURN ×N`, `SLOW ×N`) in `<ArenaView>`; progression level/XP/skill points display | `AbilityDefinition` and `SkillUnlock` tables; 10-node prerequisite skill tree unlocking 5 elemental specials (`fire_burst`, `ice_lance`, `lightning_surge`, `wind_gale`, `earth_shatter`); `skill.unlock` and `ability.equip` commands; strict mode isolation (`MODE_FORBIDDEN` in private lobbies; private matches only allow match-found elemental stones); capped slow/burn stacks (`maxStacks = 2`) and post-stun immunity window preventing permanent stun-lock |
| Crafting, upgrades & personal storage | 8×8 crafting grid, item combining/upgrading with stat previews, and saved backpack/storage views | `RecipeDefinition` catalog table; `craft.request` supporting both multi-count recipe crafting (rejecting overflow without losing ingredients) and `targetItemInstanceId` equipment upgrades (`count = 1`); `inventory.move` container transfers between `"public"` backpack and `"storage"` personal storage while rejecting cross-mode `MATCH` transfers (`CROSS_MODE_TRANSFER_DENIED`) |
| Optional shrinking safe zone | Lobby host toggle (`Shrinking safe zone`), live stage/radius/countdown indicator in the survival HUD, and numeric outside-damage alert (`WARNING: OUTSIDE SAFE ZONE · -5 HP/S`) | Server-timed 7-stage shrinking perimeter (`SURVIVAL_ZONE_STAGES` per D15) applying `5 HP/s` to eligible world contestants while exempting isolated arena fighters; terminal `zone_damage` elimination in serialized parent batches; D16 safe-return navigation clamping returning duel winners inside the active safe zone |
| Exploration challenges & world deltas | Exploration challenge journal on `/rankings` showing verified progress (`Cartographer of Greenvalley`, `Crystal Harvester`, `Proven Duelist`) and `+100 XP` completion rewards | `ChallengeDefinition`, `PlayerChallenge`, `ChallengeCompletion`, and `PublicWorldDelta` tables; server-authoritative landmark volume checks (`EXPLORATION_LANDMARKS`) and deduplicated gathering/duel event consumers; `GET /api/v1/me/challenges` |
| Chat, emotes, moderation & ranked leaderboards | `/rankings` page with Normalized Ranked Arena queue (`Find Ranked Match` / `Cancel queue`) and mode-filtered Season 1 leaderboards (`Ranked Elo`, `Public XP`, `Survival Wins`) | `chat.send` (240-char cap, `5 msgs / 10s` rate limit, inert plain-text XSS sanitization, spectator-only channel isolation) and `emote.play` (2s cooldown); `Block` and `ModerationReport` (`POST /api/v1/moderation/reports` with `requestId` dedup and bounded room chat evidence); `POST /api/v1/matchmaking/tickets` and `DELETE /api/v1/matchmaking/tickets/:id` pairing into gear-normalized (`ATK 10 / DEF 0`) ranked duels; `Season`, `Rating` (starting `1000`, `K = 24` Elo, idempotent by `outcomeId`), `AchievementGrant`, and `GET /api/v1/leaderboards` |

## Runtime contract

Authenticated HTTP endpoints added in Phase 6:

- `GET /api/v1/leaderboards?mode=ranked|public|survival&season=season-1&cursor=0&limit=20`: returns mode-isolated seasonal rankings with deterministic tie-breaking.
- `GET /api/v1/me/challenges`: returns owned `PlayerChallengeView[]` progress and completion status.
- `POST /api/v1/matchmaking/tickets`, `GET /api/v1/matchmaking/tickets/current`, `DELETE /api/v1/matchmaking/tickets/:id`: manages regional normalized ranked arena queue tickets; rejects active arena or private match participants (`409 PLAYER_BUSY`) and mismatched content versions (`409 CONTENT_MISMATCH`).
- `POST /api/v1/moderation/reports`: records bounded room chat evidence deduplicated by `(reporterId, requestId)`.
- `POST /api/v1/social/blocks` and `DELETE /api/v1/social/blocks/:userId`: blocks/unblocks a target user across chat, friend requests, and direct duel challenges.

Realtime commands added/extended in Phase 6:

- `skill.unlock`: `{ protocolVersion, requestId, locationRevision, skillId, expectedProgressionRevision }`. Public world only (`MODE_FORBIDDEN` in private lobbies).
- `ability.equip`: `{ protocolVersion, requestId, locationRevision, slot: "Q" | "R", abilityId, expectedProgressionRevision }`.
- `craft.request`: `{ protocolVersion, requestId, locationRevision, recipeId, count, expectedRevision, targetItemInstanceId? }`.
- `inventory.move`: supports optional `fromContainerId`, `toContainerId`, `expectedToRevision` for `PUBLIC` backpack ↔ personal storage transfers.
- `arena.input`: supports optional `abilityId` (`fire_burst`, `ice_lance`, `lightning_surge`, `wind_gale`, `earth_shatter`).
- `chat.send` and `emote.play`: scoped room/spectator chat and emotes.

## Validation evidence

- `npm run check`: passes ESLint (`--max-warnings 0`), TypeScript typechecks across `packages/shared`, `apps/server` and `apps/client`, Vite client and Node server production builds, and all 106 automated tests (including `apps/server/src/phase-06-expansion.test.ts`).
- `npm run db:verify`: creates a disposable PostgreSQL database on port 55435, applies all tracked migrations through `202611210006_phase6_expansion`, verifies all 36 tables (including `RecipeDefinition`, `AbilityDefinition`, `SkillUnlock`, `AchievementGrant`, `ChallengeDefinition`, `PlayerChallenge`, `ChallengeCompletion`, `PublicWorldDelta`, `Season`, `Rating`, `ModerationReport`, `Block`), and drops the disposable database.
- `python docs/tools/validate_docs.py`: passes with 0 errors across all markdown files, feature specs, phase docs, and requirement coverage rows.

## Implementation limits and next phase

Phase 6 is complete and locally validated. Phase 7 (capacity load testing from 10→25→50→100, GPU/CPU profiling, backup restore drill, and staging/production deployment hardening) is next. See [Phase 7](../phases/phase-07-release-and-scaling.md).
