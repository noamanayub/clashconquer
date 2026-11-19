# Statistics, leaderboards and achievements

Status: proposed implementation specification. Delivery: [Phase 5](../phases/phase-05-survival-mvp.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 5 verified match results (`MatchResult`, `ParticipantResult`, `GET /api/v1/matches/:id/results` and `GET /api/v1/me/history`) implemented and locally validated: [scope and evidence](../implementation/phase-05.md). Phase 6 seasonal Elo leaderboards and achievement grants remain planned.

## Purpose and player flow

Show trustworthy performance history without rewarding unverified client claims.

Finish match → persist verified history → update aggregate → browse own results/ranking → claim automatic achievement.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Phase 5 basic per-match results/history. Phase 6 season rankings from normalized ranked fights, XP stats for public play, private wins tracked separately. Start ranked rating at 1000, K=24 Elo; draws half-score. No public gear duel affects ranked rating. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

History/results tables, bounded leaderboard pagination, mode/season filter, profile statistics and achievement notifications.

## Backend authority

Aggregate from unique committed outcomes, keep mode scopes separate, apply Elo transaction with row locks, deduplicate achievement grants and rebuild rankings from ledger.

## Persistence and interfaces

MatchResult/ParticipantResult, season Rating and AchievementGrant; Redis leaderboard cache rebuildable from PostgreSQL.

GET /me/history, /matches/:id/results and /leaderboards; server-owned stat updates only. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Rank/achievement icons, clear empty and loading states.

Depends on: [results-rewards ](results-rewards.md), [survival-lifecycle ](survival-lifecycle.md)

## Failure handling

Cache outage falls back to bounded durable read; duplicate results no-op; no-contest excludes rating/XP.

## Acceptance criteria

- Replaying outcome does not increment counters twice.
- Leaderboard mode/season filters cannot mix private and ranked outcomes.
- Pagination produces stable rank ordering with deterministic ties.
