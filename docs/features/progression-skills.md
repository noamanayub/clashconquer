# XP, levels, skills and unlocks

Status: proposed implementation specification. Delivery: [Phase 4](../phases/phase-04-arena-fighting.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 4 winner XP ledger (`Progression`, `RewardGrant`, `+10 XP` per non-forfeit win up to 3/day per ordered pair) implemented and locally validated: [scope and evidence](../implementation/phase-04.md). Phase 6 skill tree unlocks remain planned.

## Purpose and player flow

Reward public exploration/combat while keeping private matches fair.

Verified activity → server XP grant → level threshold → choose eligible unlock → use in public world.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Phase 4 stores a simple winner XP counter. Phase 6 adds levels/unlocks: level = 1 + floor(totalXP/100), +1 skill point per gained level, initial skills cost 1. Repeat-pair cap D03; private mode yields no persistent power XP (D04). See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Dashboard XP bar, level feedback, prerequisite-aware skill tree and clear public/private availability.

## Backend authority

Grant XP from verified outcome/event only, deduplicate source IDs, enforce prerequisites/skill balance and per-mode permissions.

## Persistence and interfaces

Progression, SkillUnlock, grant ledger and content skill graph with version.

GET /me progression; skill.unlock {skillId, expectedProgressionRevision}; progression patches. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Skill icons, small unlock feedback and original ability descriptions.

Depends on: [launch-auth-dashboard ](launch-auth-dashboard.md), [results-rewards ](results-rewards.md)

## Failure handling

Duplicate reward event no-op; expired content ID rejected; private entrant receives normalized skills regardless of public level.

## Acceptance criteria

- One duel retry cannot award XP twice.
- Cannot unlock a skill without point/prerequisite.
- Levelled public account has no imported private-match stat advantage.
