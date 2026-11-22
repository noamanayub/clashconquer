# Phase 08: Future Team Deathmatch — Implementation Report

Status: **implemented and locally validated** (2026-11-21)

## Summary

Phase 08 delivers the standalone **Team Deathmatch (`TDMRoom`)** mode specified in D26 and [`docs/features/team-deathmatch.md`](file:///d:/Clash%20&%20Conquer/docs/features/team-deathmatch.md) without altering public open-world or private survival 1v1 duel rules.

## Delivered Changes

1. **Shared Contracts & D26 Constants ([`packages/shared/src/multiplayer.ts`](file:///d:/Clash%20&%20Conquer/packages/shared/src/multiplayer.ts), [`packages/shared/src/expansion.ts`](file:///d:/Clash%20&%20Conquer/packages/shared/src/expansion.ts))**
   - Added D26 constants: `TDM_ROUND_DURATION_MS` (5 minutes), `TDM_SCORE_LIMIT` (20 eliminations), `TDM_RESPAWN_MS` (3 seconds), `TDM_SPAWN_PROTECTION_MS` (2 seconds), `TDM_MIN_TEAM_SIZE` (2), `TDM_MAX_TEAM_SIZE` (5), `TDM_MELEE_RANGE` (2.6m), `TDM_MAP_HALF` (24m), and `TDM_TEAM_SPAWNS` (dedicated West Alpha and East Bravo spawn points).
   - Added schemas `tdmReadySchema` (`tdm.ready`), `tdmTeamSchema` (`tdm.team`), `tdmInputSchema` (`tdm.input`), and state interfaces `TDMState` and `TDMParticipantSummary`.
   - Extended `admitSchema`, `roomConfigSchema`, `MatchResultEvent`, `LobbySnapshot`, `WorldSnapshot`, and `leaderboardQuerySchema` with `"tdm"` mode and `"draw"` outcome support.

2. **Authoritative `TDMRoom` Server Runtime ([`apps/server/src/multiplayer/tdm.ts`](file:///d:/Clash%20&%20Conquer/apps/server/src/multiplayer/tdm.ts), [`apps/server/src/multiplayer/service.ts`](file:///d:/Clash%20&%20Conquer/apps/server/src/multiplayer/service.ts), [`apps/server/src/multiplayer/routes.ts`](file:///d:/Clash%20&%20Conquer/apps/server/src/multiplayer/routes.ts))**
   - Registered `"tdm_room"` (`TDMRoom`) in `MultiplayerService`.
   - Enforces balanced 2v2 through 5v5 team admission before match start (`TEAMS_NOT_READY`, `TEAM_FULL`) and retains a player's assigned team across disconnects/reconnects.
   - Allocates fresh isolated `MATCH` inventory containers with normalized baseline stats (`ATK 10 / DEF 0`, 100 HP / 100 Stamina / 100 Energy) and cleans up all `MATCH` containers upon settlement so public and private survival inventories remain strictly isolated.
   - Implements direct multi-target world melee combat (`tdm.input`) with zero friendly damage, no 1v1 arena teleports (`duel.challenge` rejected with `MODE_FORBIDDEN`), 2-second spawn protection, 1 score per elimination, 3-second delayed respawn at the safest team spawn point, and disconnect respawn hold (disconnected players do not respawn endlessly while disconnected).
   - Settles terminal conditions (20-elimination score limit, 5-minute time limit, or simultaneous score/time expiry) atomically once, supporting tied-score draws (`status: "draw"`) and recording separate TDM statistics (`tdmPlayed`, `tdmWins`, `tdmDraws`, `tdmKills`, `tdmRating`) in `/api/v1/me/history` and `/api/v1/leaderboards?mode=tdm`.

3. **Frontend Client Team Selection, HUD, Respawn Overlay, and Scoreboard ([`apps/client/src/pages/Multiplayer.tsx`](file:///d:/Clash%20&%20Conquer/apps/client/src/pages/Multiplayer.tsx), [`apps/client/src/game/Game.tsx`](file:///d:/Clash%20&%20Conquer/apps/client/src/game/Game.tsx), [`apps/client/src/network/connection.ts`](file:///d:/Clash%20&%20Conquer/apps/client/src/network/connection.ts))**
   - Added TDM room creation mode selector and lobby Team Alpha / Team Bravo selection controls.
   - Added live TDM HUD (Alpha vs Bravo score to 20, round timer, team badge, spawn protection indicator, 3s respawn countdown, and direct combat controls) plus the final TDM victory/draw scoreboard modal.

4. **Automated Verification ([`apps/server/src/phase-08-team-deathmatch.test.ts`](file:///d:/Clash%20&%20Conquer/apps/server/src/phase-08-team-deathmatch.test.ts))**
   - Validates 2v2..5v5 team balancing, direct multi-target combat, zero friendly damage, no duel teleport, 1 score per death, 3s delayed respawn, 2s spawn protection, safest spawn selection, disconnect hold & reconnect team retention, 20-score limit victory, simultaneous time-expiry tie draw, separate TDM statistics, and match-only container cleanup.
