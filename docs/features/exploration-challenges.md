# Exploration challenges and discoveries

Status: proposed implementation specification. Delivery: [Phase 6](../phases/phase-06-expansion.md).

## Purpose and player flow

Give exploration a directed reward loop without adding an unrequested quest campaign or NPC combat system.

See challenge journal → visit landmark or gather target resource → receive server-confirmed completion → view XP/unlock reward.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Start with discover-three-landmarks and gather-ten-crystals public objectives. One completion per challenge/version/account, private matches use temporary objectives with no persistent power rewards. No daily calendar/reset system required initially. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Build compact journal/progress view, landmark discovery cue and reward-pending notice; progress comes from verified events rather than browser position claims.

## Backend authority

Evaluate server player position against landmark volumes and committed gathering events; deduplicate source events; atomically grant completion/progression. Ignore spectator/arena movement for world discovery.

## Persistence and interfaces

ChallengeDefinition content, PlayerChallenge progress and unique ChallengeCompletion/reward grant; match progress scoped to match and discarded on cleanup.

GET /me/challenges (owned progress); challenge/progression patches; no client completion submission. Event IDs link completion to RewardGrant uniqueness. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Landmark markers, journal icons and discovery sound; reuse expanded terrain and crystal node.

Depends on: [gathering-loot ](gathering-loot.md), [progression-skills ](progression-skills.md), [terrain-environment ](terrain-environment.md)

## Failure handling

Replayed gathering event does not advance progress twice; reward write failure stays pending; changed challenge definition uses new version, not silent reset.

## Acceptance criteria

- Teleport/fake completion command cannot complete challenge.
- Each challenge/version rewards once after reconnect/retry.
- Private objectives cannot increase persistent public power.
