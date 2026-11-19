# Phase 5 implementation and local validation

Date: 2026-11-19, Asia/Karachi. Status: **implemented and validated locally**. The initial playable 2–10-player MVP is complete across Phases 1–5. Phase 6 (optional shrinking zone, 4-tier rarity expansion, crafting, skill tree unlocks and elemental specials) is next.

Environment: Windows, Node.js 22.23.4, project-owned PostgreSQL 17 on port 55435. App 0.1.0, content `greenvalley-2.0.0`, protocol 2, phase 5.

## Delivered slice

| Area | Frontend | Backend and persistence |
|---|---|---|
| Private lobby start & frozen rules | Enabled `"Start survival match"` button in `/rooms/:roomId` when at least 2 connected members are ready; countdown status banner and seamless transition into `<ConnectedGame>` on the existing room connection | `lobby.start` and `lobby.reset` handlers on `LobbyRoom`; rules frozen (`RULES_FROZEN` on `lobby.configure` after countdown commit); `Match` and `MatchParticipant` persistence; fresh isolated `MATCH` inventory containers (`createIsolatedMatchContainer`) with baseline `ATK 10 / DEF 0` and zero imported public gear (D04) |
| Survival lifecycle & encounters | Top survival HUD (`SURVIVAL · N ALIVE · M ACTIVE ARENAS`), encounter policy indicator (`AUTO ENCOUNTERS (3M)` vs `ACCEPTED CHALLENGES`), and 3-second final-duel warning banner | `SurvivalMatchController` state machine (`LOBBY → COUNTDOWN → ACTIVE → SETTLING → FINISHED → LOBBY`), 10-point 9.5 m ring spawn distribution, automatic 3.0 m / 1.0 s proximity encounter pairing in stable lexical server order (D06), and automatic final-two pairing after 3 s warning (D17) |
| Elimination & terminal outcome batching | Elimination status badge, survivor standings, and winner / no-winner ceremony modal (`MatchResultEvent`) with host `"Return Company to Lobby (Next Match)"` reset control |Contestants in `RESERVED`, `TRANSFERRING`, `ARENA`, or `RESULT_PENDING` count as alive (D11, D14); terminal duel outcomes and world disconnect expiries (`30 s` world disconnect timer per D13) resolve in one serialized parent batch before winner evaluation; double-forfeit in final arena produces `status: "no_winner"` (`all_eliminated`) |
| 3s-delayed role-filtered spectating & late joins | Spectator HUD banner (`SPECTATING (3S DELAY)`), clickable alive-contestant target switcher (`spectate.select`), and read-only delayed world or side-view `<ArenaView>` follow camera | Late arrivals after countdown commit admitted as `SPECTATOR`s (up to `MAX_SPECTATORS = 10` per D02/D19) without incrementing `aliveCount`; all active gameplay commands from eliminated/late-join spectators rejected with `SPECTATOR_READ_ONLY`; rolling 3-second delayed public history buffer stripping private backpack items, stamina and energy |
| 15-minute deadline, loot expiry & match history | Standings table (`#1..#N`, role, duel wins, damage dealt) in match results modal | 15-minute deadline transitions to `SETTLING` (blocking new challenges, aborting uncommitted transfers, waiting for committed arenas, then ranking survivors by HP → duel wins → damage dealt → precommitted seed tie-break per D18); durable `MatchResult` and `ParticipantResult` persistence; automatic deletion of per-match `InventoryContainer` rows on match completion/reset; `GET /api/v1/matches/:id/results` and `GET /api/v1/me/history` |

## Runtime contract

Authenticated HTTP endpoints added in Phase 5:

- `GET /api/v1/matches/:id/results`: returns the durable `MatchResult` and ordered `ParticipantResult[]` standings (`placement`, `role`, `duelWins`, `damageDealt`, `eliminationReason`, `sourceOutcomeIds`, `seedCommitment`, `seedReveal`).
- `GET /api/v1/me/history`: returns `{ summary: { survivalPlayed, survivalWins, duelWins, totalDamageDealt }, matches, duels }` aggregated strictly from committed database outcomes.

Realtime commands on `LobbyRoom` (`private_lobby`):

- `lobby.start`: `{ requestId, locationRevision }`. Host-only (`HOST_ONLY`). Requires `status === "LOBBY"`, `>= 2` connected members, and all connected members marked `ready` (`PLAYERS_NOT_READY`). Freezes `config`, creates `Match` (`status: "COUNTDOWN"`) and `MatchParticipant` (`role: "ALIVE"`) records, and transitions to `"ACTIVE"` when countdown completes.
- `spectate.select`: `{ protocolVersion, requestId, locationRevision, participantId }`. Allowed only for `"ELIMINATED"` or `"SPECTATOR"` roles (`NOT_SPECTATOR`) targeting an `"ALIVE"` participant (`TARGET_UNAVAILABLE`). Updates `spectatingTargetId` for the caller's 3-second delayed projection.
- `lobby.reset`: `{ requestId, locationRevision }`. Host-only (`HOST_ONLY`) when `status === "FINISHED" | "ABORTED"`. Deletes any remaining per-match containers, resets all connected members to `ready: false` in `"LOBBY"`, rotates `locationRevision`, and emits `location.changed { mode: "lobby" }`.

## Validation evidence

- `npm run check`: passes ESLint (`--max-warnings 0`), TypeScript typechecks across `packages/shared`, `apps/server` and `apps/client`, Vite client and Node server production builds, and all 57 automated test suites.
- `npm run db:verify`: creates a disposable PostgreSQL database on port 55435, applies all five tracked migrations (`202611120001_foundation` through `202611120005_survival_mvp`), verifies all 24 tables (including `Match`, `MatchParticipant`, `MatchResult`, `ParticipantResult`), and drops the disposable database.
- `apps/server/src/survival-mvp.test.ts` exercises:
  1. Concurrent independent private survival rooms (`Room 1` with 3 active contestants + automatic encounters; `Room 2` with 2 active contestants + accepted encounters), non-host start rejection (`HOST_ONLY`), and frozen rule enforcement (`RULES_FROZEN`).
  2. World-only visible survivor (`C`) waiting while `A` and `B` fight in a child arena (`aliveCount === 3`, `activeArenaCount === 1`, no premature win), followed by `B`'s elimination (`role: "ELIMINATED"`, `placement: 3`) and `A`'s return with pre-duel vitals restored.
  3. Late-join spectator admission (`F` joins after countdown commit as `role: "SPECTATOR"` without increasing `aliveCount`), read-only command enforcement (`SPECTATOR_READ_ONLY` on `world.interact` and `inventory.move`), and `spectate.select` delivering a 3-second delayed arena projection without private backpack data.
  4. Automatic final-duel pairing of the last 2 survivors (`A` and `C`) after the final-duel warning, concluding with `status: "winner"`, `reason: "last_survivor"`, `winnerId: A.id`.
  5. Both final contestants disconnecting and expiring in `Room 2`'s arena, resolving in a single terminal batch to zero survivors and `status: "no_winner"`, `reason: "all_eliminated"`, `winnerId: null`.
  6. `lobby.reset` issuing a fresh `matchId`, match resource gathering into isolated `MATCH` containers, 15-minute deadline settlement (`enterDeadlineSettlement()`) ranking remaining survivors (`reason: "deadline_settlement"`), automatic expiry/deletion of all `MATCH` inventory containers, preservation of `A`'s saved `PUBLIC` sword and stats (`ATK 22`), and verified `GET /api/v1/matches/:id/results` and `GET /api/v1/me/history` responses.

## Implementation limits and next phase

The 2–10-player playable MVP is complete at Phase 5. Optional shrinking safe zone (`zoneEnabled` remains `false` in MVP), crafting recipes, 4-tier equipment rarity, skill tree unlocks, elemental energy specials, seasonal Elo leaderboards, matchmaking queues and text chat/emotes remain Phase 6 work. See [Phase 6](../phases/phase-06-expansion.md).
