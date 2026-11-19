# API and event contracts

Phase 2 and Phase 3 wire implementations and deviations from later-phase envelopes are recorded in the [Phase 2 runtime contract](../implementation/phase-02.md) and [Phase 3 runtime contract](../implementation/phase-03.md).

These are proposed application interfaces, not reference-game network discoveries. Implement schemas and exported TypeScript types in shared contracts. HTTP handles identity and durable reads; authoritative realtime room commands handle active gameplay mutations. Never let both pathways independently mutate active inventory.

## Common rules

HTTP base `/api/v1`. Auth uses secure cookies, exact allowed origins and CSRF protection for state-changing requests. Return `{ data, requestId }` on success, `{ error: { code, message, retryable }, requestId }` on failure. Use 401 unauthenticated, 403 unauthorized, 404 missing, 409 stale/conflicting state, 422 invalid content, 429 rate limited and 503 unavailable. Do not return stack traces or private identifiers.

Realtime command envelope: `{ protocolVersion, requestId, locationRevision, payload }`. Gameplay input also has monotonic `inputSeq`; gameplay actions are never trusted solely because a requestId is new. ACK `{ requestId, ok, code?, resultingRevision?, serverTick }`. Snapshots include `serverTick`, `locationRevision`, `lastProcessedInputSeq`, public state and owner-only inventory revision. Client clock is cosmetic. User identity comes from connection authentication.

| HTTP endpoint | Input / response | Phase |
|---|---|---|
| POST `/auth/register`, `/auth/login` | Email/password (username at register); session cookie, public user | 1 |
| POST `/auth/refresh`, `/auth/logout` | Cookie + CSRF; rotated/revoked session | 1 |
| GET `/me`; PATCH `/me/appearance`, `/me/preferences` | Owned profile; expectedRevision and allowed cosmetic/settings IDs | 1 |
| GET `/content/manifest` | Immutable content version, asset hashes/URLs and supported protocol | 1 |
| GET `/rooms`; POST `/rooms` | Authorized room summaries; create with mode/capacity/encounter/zone policy, return roomId and invite code | 2 |
| POST `/rooms/join` | Invitation code; role/admission reservation, never client-selected active state | 2 |
| POST `/sessions/admit` | Mode/roomId and current contentVersion; short-lived one-use room ticket, WSS endpoint | 2 |
| GET `/sessions/current` | Current server location, resumable role, deadline; no foreign session access | 2 |
| GET `/me/inventory` | Lobby/public saved view only; active mutations use realtime; private match view requires membership | 3 |
| GET `/friends`; POST `/friends/requests`; POST `/friends/requests/:id/respond`; DELETE `/friends/:userId` | Exact username for request, request ID and accept/decline; authorization and canonical pair constraints | 2 |
| GET `/matches/:id/results`; GET `/me/history` | Owned or public-safe result projection | 5 |
| GET `/leaderboards` | Season/cursor, bounded public ranking projection | 6 |
| POST `/matchmaking/tickets`; DELETE `/matchmaking/tickets/:id` | Mode/region; queue ticket and expiry; owned cancellation | 6 |
| GET `/me/challenges` | Owned public objective progress and completion version; no client-completion mutation | 6 |
| POST `/moderation/reports` | targetUserId, messageId if relevant, bounded reason; authorized room evidence, requestId dedup | 6 |

Join and room tickets bind userId, roomId, role, locationRevision, contentVersion, nonce and expiry (30s). Consume once server-side. Transport sensitive tokens outside URLs/logs and rotate on reconnect. Public room listings exclude private codes. Invite codes identify a room but do not replace authenticated admission and capacity checks.

## Realtime commands

| Command | Required payload | Server checks / emitted result | Phase |
|---|---|---|---|
| `lobby.ready`, `lobby.start`, `lobby.leave` | ready boolean or empty | Membership/host; ready/countdown/member patches | 2, 5 |
| `world.input` | inputSeq, normalized axes, look yaw, sprint/jump/dodge flags | Speed/collision/stamina/state; authoritative movement snapshot | 2 |
| `world.interact` | entityId, expectedInventoryRevision | Range, availability, slot capacity; loot/state patch and ACK | 3 |
| `inventory.move` | fromSlot, toSlot, quantity, expectedRevision | Ownership/stack constraints; versioned inventory patch. In 6, optional owned fromContainerId/toContainerId plus expectedContainerRevisions permit storage transfers within the same mode scope only. | 3, 6 |
| `equipment.set` | itemInstanceId or null, equipmentSlot, expectedRevision | Category/ownership/not reserved; effective loadout patch | 3 |
| `item.consume` | stackId, expectedRevision | Alive/world scope/cooldown; quantity and vitals patch | 3 |
| `duel.challenge` | targetUserId | Distance/state/rate; `duel.offered {challengeId, expiresAt}` (15s) | 4 |
| `duel.respond` | challengeId, accept | Recipient, expiry, both eligible; prepare or decline | 4 |
| `arena.ready` | duelId, contentVersion, locationRevision | Reserved seat and matching loaded manifest; committed `location.changed` | 4 |
| `arena.input` | inputSeq, horizontalAxis, jump, punch, kick, block, dodge, abilityId? | Move state, timing/cost/hit validation; arena snapshot | 4, 6 |
| `craft.request` | recipeId, count, expectedRevision, targetItemInstanceId? | Recipe/unlock/materials/output slots; upgrade recipe requires owned target instance and count=1; atomic inventory patch | 6 |
| `skill.unlock` | skillId, expectedProgressionRevision | XP/prerequisites; unlock/progression patch | 6 |
| `chat.send`, `emote.play` | bounded text/channel or allowed emoteId | Membership/mute/rate; sanitized scoped event | 6 |
| `spectate.select` | participantId | Eliminated/late role and authorized view; target snapshot | 5 |
| `tdm.input`, `tdm.ready` | inputSeq and normalized combat actions; ready flag | Team/mode/alive/range; TDM state | 8 |

## Server events and private data

`duel.prepare` contains duelId, arena reservation metadata, readiness deadline and loadout version, never another player's private backpack. `location.changed` carries mode, roomId, locationRevision and authoritative spawn. `arena.result` carries outcomeId, reason, winner, public combat summary and reward status (`pending` or `committed`). `match.result` carries matchId and final/no-winner status. Zone snapshots contain center, current/next radius and server start/end ticks. `session.revoked` disables input immediately.

Spectators get only delayed participant transforms, public HP and results; filter entities server-side. Friends receive opt-in coarse presence, not private room codes. Inventory snapshots are owner-only. State filtering is a privacy/security requirement, not just a client hiding control.

## Idempotency and compatibility

Persist request IDs for durable item operations; return their recorded result on retry. Non-durable input sequences are deduplicated per connection generation. All internal outcome events use outcomeId/eventId plus aggregate revision and an applied-event record. Clients cannot send these internal events. Reject unsupported protocol/content versions before admitting a seat; offer reload. Contract tests must reject unknown enum IDs, non-finite axes, oversized payloads, other-player scope IDs and stale location epochs.
