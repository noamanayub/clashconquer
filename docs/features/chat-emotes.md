# Text chat, emotes and basic moderation

Status: proposed implementation specification. Delivery: [Phase 6](../phases/phase-06-expansion.md).

## Purpose and player flow

Support lightweight social interaction with usable safety controls.

Open chat → enter text → server filter/rate check → scoped delivery; select known emote.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Room-only messages max 240 characters, 5 messages per 10s; allowed emote IDs, 2s cooldown. No global/private messaging in first release. Spectator messages remain spectator-only. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Semantic chat log/input, mute/block/report, emote picker; input focus disables gameplay; never render user HTML.

## Backend authority

Enforce membership/channel/role/mute/rate/length, escape content and restrict emotes; scoped delivery and report authorization.

## Persistence and interfaces

Mute/block/report records durable with bounded evidence; chat delivery and short display buffer ephemeral.

chat.send, emote.play; filtered chat/emote events; moderation report HTTP endpoint added in phase 6 contracts. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Original small emote set and restrained reactions; no unlicensed stickers.

Depends on: [friends-invitations ](friends-invitations.md), [multiplayer-sync ](multiplayer-sync.md)

## Failure handling

Spam rejected without disconnecting normal play; removed members stop receiving; blocked users cannot create direct interaction notifications.

## Acceptance criteria

- HTML/script text appears as inert text.
- Chatting does not move/attack character.
- Spectator channel never leaks to active players.
