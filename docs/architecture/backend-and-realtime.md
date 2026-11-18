# Backend and realtime simulation

## Rooms and services

| Module | Owns | Must not own |
|---|---|---|
| Account API | Cookies, sessions, profile authorization | Client-trusted player identity |
| LobbyRoom | Membership, host, readiness, countdown | Client-controlled match start |
| PublicWorldRoom | World entities, authoritative movement, resources | Unvalidated equipment edits |
| SurvivalRoom | Match state, survivors, zone, parent duel registry | An independent survivor count in each arena |
| ArenaRoom | Exactly two active fighters, combat clock and hit resolution | Public inventory writes or parent winner declaration |
| DuelCoordinator | Reservation, location revisions, result reconciliation | Unbounded cross-room retries without durable keys |
| Inventory/Progression services | Validated durable transactions | Frame-loop database traffic |

Colyseus supplies room lifecycle/state transport; application code supplies authority, interest filtering and game rules. Verify installed version before using lifecycle hooks. Primary references: [rooms](https://docs.colyseus.io/room), [state](https://docs.colyseus.io/state), [reconnection](https://docs.colyseus.io/room/reconnection).

## Loops and networking

Initial world step 30 Hz, arena step 60 Hz; publish 15–20 snapshots/s and measure. Commands carry sequence and location revision. Server validates message shape, rate, movement magnitude and permitted state; it derives userId from authenticated connection. Ack the last processed input sequence. Client replays unacknowledged local inputs after correction; remote avatars render buffered interpolation. Drop stale/duplicate inputs, cap lead/lag windows, and expose correction metrics. Do not accept client positions, hits or timestamps as authoritative.

Arena moves use integer simulation frames. Evaluate both fighters' active hitboxes against server hurtboxes from the same pre-resolution tick, then apply the batch so message order does not choose simultaneous-hit outcomes. Tag each move instance and struck target to prevent repeated damage from overlapping active frames. Freeze movement/hitboxes when stunned; clamp facing/plane and arena bounds. Initial implementation has local input anticipation with authoritative correction, not a claim of production rollback netcode. Phase 4 must validate latency feel before expanding move complexity.

## Transfer state machine

`WORLD → RESERVED → TRANSFERRING → ARENA → RESULT_PENDING → RETURNING → WORLD/ELIMINATED`

1. Parent queue validates two eligible players, distance, mode/consent and inventory revisions; atomically reserves both. Record duelId, original positions/vitals, locationRevision and loadout hashes.
2. Lock inventory/equipment; persist transfer intent. Allocate child arena and bounded one-use join reservations. Send prepare event; preload clients and collect readiness for 10s.
3. Commit only with two ready authenticated seats. Parent removes interactive bodies. Child owns combat at next epoch; consume join reservations.
4. On prepare failure, cancel intent, release both locks and restore eligible world bodies. Never restore a player already eliminated by the parent during a deadline boundary; compare location revision.
5. Child emits a stable outcomeId once. Persist outcome intent and reward/history writes with uniqueness. Parent applies it once, updates survivor state, computes a safe destination, then confirms return.
6. Reconciliation worker resumes pending committed outcomes after API/storage interruption. A client cannot retry a win into a second reward.

## Parent/child concurrency

MVP parent and children run in one process. One parent queue serializes reservations and applies a tick's completed outcomes before checking winner. Alive means WORLD, RESERVED, TRANSFERRING, ARENA, RESULT_PENDING or RETURNING until a terminal elimination record says otherwise. Never declare victory from the number of visible world avatars. Reject a third challenge against a reserved player. Allocate multiple child rooms bounded by host capacity.

## Recovery and isolation

Single active session per account, enforced by session generation; a replacement connection revokes the old one. Reconnect uses rotated short-lived credentials and server-owned location. Never replay destructive buffered commands after a new location epoch. Public seat grace 30s; active duel 10s; private world 30s. Explicit leave is terminal. Spectators receive authorized delayed public state, never private inventories or unrendered nearby entities. Unexpected process death aborts live private matches; durable public changes and outcomes are reconciled, not guessed.

## Test focus

Use simulated clocks and multiple clients: A challenges B while C challenges A; one arena seat fails; one client sends old inputs after return; two arenas finish together; write succeeds but response is lost; process dies after result persistence; Redis lease expires while an old host still sends commands. The final case is a phase-7 cross-process fencing gate.
