# Friends, presence and invitations

Status: proposed implementation specification. Delivery: [Phase 2](../phases/phase-02-multiplayer.md), [Phase 6](../phases/phase-06-expansion.md).

Phase 2 slice implemented and locally validated: [scope and evidence](../implementation/phase-02.md). Later delivery slices below remain planned.

## Purpose and player flow

Help known players meet without exposing private room details.

Find username → request → accept → see coarse online status → share/join authorized invite.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Mutual friendship required; phase 2 request/list/presence/code-link share, phase 6 blocking/reporting and richer invitations. Private code must not appear in public presence. See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Search/request/list/accept/decline/remove flows, copy invite button and accessible status text; phase 6 block/report controls.

## Backend authority

Authorize friendship transitions, prevent duplicate canonical pairs/self-request, TTL presence and throttle lookup/invite spam.

## Persistence and interfaces

FriendRequest/Friendship durable; Redis presence TTL; room invite code lifecycle in room config.

Friends HTTP endpoints; coarse presence events; /rooms/join handles invite admission. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Presence icons and avatar thumbnails from existing character assets.

Depends on: [launch-auth-dashboard ](launch-auth-dashboard.md), [private-rooms-lobbies ](private-rooms-lobbies.md)

## Failure handling

Offline friend shown accurately after TTL; expired invite fails cleanly; removal stops presence subscriptions.

## Acceptance criteria

- Only recipient can accept request.
- Duplicate crossed requests resolve one friendship.
- Friendship does not bypass room capacity or late-join role.
