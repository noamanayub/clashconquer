# Phase 02: Multiplayer

Status: implemented and validated locally. See [implementation and evidence](../implementation/phase-02.md). MVP closes at phase 5; this phase does not imply later features are complete.

## Outcome and prerequisites

2–10 authenticated users share a server-authoritative world and create/join isolated private lobbies.

Prerequisites: Phase 1 exit passes; matching map collision/content versions available to server.

## Ordered implementation tasks

1. Implement authenticated one-use room tickets, LobbyRoom and PublicWorldRoom with capacity and location generations. Add current-session lookup and single-active-session enforcement.
2. Move controller simulation authority to server; client sends sequenced actions, predicts itself and reconciles. Interpolate peers and filter owner-only data.
3. Build room creation/join/invite/ready/member UI and freeze-on-start configuration model. Phase 2 lobby start remains gated until survival implementation in 5; display honest availability.
4. Add basic friend request/list/accept and TTL coarse presence. Private invitation copies code/link without broadcasting it in presence.
5. Implement 30s world seat grace, token rotation, reconnect banner and full resync on reload. Save initial public safe location checkpoint.
6. Measure two-client and ten-client movement, disconnect and room isolation. Keep limits at ten until later capacity tests.

## Frontend and backend deliverables

| Owner | Required work |
|---|---|
| Frontend / game client | Remote avatars, room/lobby forms, ready list, invitations, friend list, region/connection status and reconciliation adapter. |
| Backend / database | Colyseus lifecycle/auth, authoritative physics, admission/capacity, lobby ownership, presence/friendship records and reconnect seat policy. |
| Integration contracts | POST /rooms, /rooms/join, /sessions/admit; GET /sessions/current; lobby commands, world.input and snapshots with inputSeq/locationRevision. Spectator fields can remain inactive until 5. |
| Art / content | Reuse phase-1 rig/map; nameplates, ready markers and connection state icons. |

Feature specifications: [Third-person movement and camera](../features/movement-camera.md), [Public worlds and safe respawn](../features/public-worlds.md), [Private rooms, invitations and lobby](../features/private-rooms-lobbies.md), [Authoritative multiplayer synchronization](../features/multiplayer-sync.md), [Friends, presence and invitations](../features/friends-invitations.md), [Matchmaking and regional admission](../features/matchmaking.md), [Persistent saves and reconnect recovery](../features/persistence-reconnect.md).

Shared baseline: [API/events](../architecture/api-and-event-contracts.md), [database](../architecture/database-and-persistence.md), [gameplay decisions](../requirements/gameplay-decisions.md).

## Tests and scenarios

- [x] Two rooms never share state or code access.
- [x] Two last-seat joins admit one; old session generation stops acting.
- [x] Speed/teleport/other-user payloads rejected; prediction and authoritative position converge with 150 ms message delay in each direction; wider adverse WAN conditions remain a release test.
- [x] Reconnect within/after grace and owner departure election.
- [x] 10-player baseline recorded, not extrapolated to 100.

## Exit gate

Multiple clients see authoritative traversal, can form private lobbies and recover bounded disconnects. Lobby start clearly unavailable until phase 5; no pretend survival match.

- [x] All phase-specific tests above have recorded results, environment and build/content version.
- [x] Client and server integration succeeds; mocked UI alone does not pass the phase.
- [x] Required assets, schema changes and failure/recovery behavior are included.
- [x] Update feature coverage status with evidence; preserve subsequent phases as planned.
