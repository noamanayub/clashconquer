# Database and persistence

## Proposed records

Use PostgreSQL with Prisma and explicit migrations in implementation. The foundation (`User`, `Profile`, `AuthSession`), multiplayer (`WorldSave`, `RoomConfig`, `FriendRequest`, `Friendship`) and core-systems (`ItemDefinition`, `InventoryContainer`, `ItemStack`, `EquipmentSlot`, `InventoryOperation`, `ResourceNodeClaim`) migrations are applied locally; later tables remain proposed. Version-lock the ORM before writing code; use its supported transaction API. Transaction concept reference: [Prisma transactions](https://www.prisma.io/docs/orm/fundamentals/transactions).

| Record | Key fields / constraints | First phase |
|---|---|---|
| User, AuthSession | UUID userId, normalized unique email/username, passwordHash; refresh digest, expiry, revocation, generation | 1 |
| Profile, Appearance, Preferences | userId unique; display name, allowed cosmetic IDs, settings version/bindings | 1 |
| WorldSave | userId + worldId unique; safe position, vitals, inventoryRevision, last checkpoint | 2–3 |
| ItemDefinition, RecipeDefinition, AbilityDefinition, MoveDefinition | Stable ID + contentVersion, validated stats/limits, asset references; definitions are deployment content | 3, 4, 6 |
| InventoryContainer | owner, scope PUBLIC or MATCH, scopeId, revision; database check enforces matching mode ownership | 3 |
| ItemStack, EquipmentSlot | containerId + slot unique, positive bounded quantity, definitionId; equipped instance must belong to same container | 3 |
| InventoryOperation | userId + scopeId + requestId unique, resultingRevision, outcome; bounded retention after replay horizon | 3 |
| RoomConfig, Match, MatchParticipant | owner/settings; matchId status/revision; matchId + userId unique, alive/eliminated/spectator, reason/time | 2, 5 |
| DuelTransfer | duelId unique, parentId, player IDs, epoch, loadoutSnapshot/version/hash, return position/vitals, state, deadline | 4 |
| DuelOutcome, RewardGrant | outcomeId unique, duelId unique; grantKey unique per recipient/result/reward type | 4 |
| MatchResult, ParticipantResult | matchId unique final result; user placement/stat counters with source outcome IDs | 5 |
| FriendRequest, Friendship | canonical user pair unique; request state, timestamps | 2 |
| Progression, SkillUnlock, AchievementGrant | userId progression revision; userId + unlockId unique; grant keyed to verified event | 6 |
| ChallengeDefinition, PlayerChallenge, ChallengeCompletion | challengeId/version content; userId + challengeId + version unique completion, deduplicated source events | 6 |
| PublicWorldDelta | worldId + entityId unique; content version, resource respawnAt or persistent change | 6 |
| OutboxEvent, AppliedEvent | eventId unique, aggregate revision, destination/status; consumer ID + eventId unique | 4 local durable result worker; 7 distributed routing |
| Rating, Season, ModerationReport, Block | mode/season/user unique rating; bounded authorized report evidence; requester/target block unique | 6 |

## Transaction rules

Pickup: lock resource claim and inventory revision, check distance/alive/world ownership in the authoritative room, reserve node, transact stack allocation + operation ID, then broadcast removal. On DB rejection release reservation. Crash after commit is reconciled using operation ID and node claim record; do not respawn already-granted loot because the broadcast was lost.

Equip/craft/consume: authorize container scope; compare expectedRevision; validate quantities/slots and cooldown; transact removals/additions and new revision. Never accept stats, rarity or price supplied by client. Overflow does not silently destroy ingredients: reject the whole craft. Lock involved rows in stable order and retry serialization conflicts with bounded backoff.

Outcome: insert duel outcome, unique reward grants, history and outbox event in one transaction. Parent lifecycle application consumes the event once. Duplicate dispatch returns the prior outcome. Private inventory never transfers into public containers; database/service constraints enforce this even if a client sends another scopeId.

## Save and retention

Durable item changes commit immediately; public world position checkpoints at 10s intervals and explicit safe leave. Store server simulation state in memory between checkpoints; no 60 Hz SQL writes. Match loot is durable enough for transaction identity but expires with match cleanup; retain final match/duel history for player statistics. Presence/chat delivery is ephemeral; moderation reports store selected evidence with access limits, not an indefinite chat transcript by default. Room codes expire with the lobby/match.

## Migration and recovery

Foundation creates identity/profile tables, core-system phase adds item containers, arena phase adds transfer/outcome ledger, survival adds lifecycle and results. Add later modules through additive migrations. Validate migration on disposable database and restore a backup before release. Deploy backward-compatible content/schema first, then servers, then clients; reject mismatched content versions at join. On crash reconcile pending transfers/outcomes by IDs, reload public checkpoint, and mark unrecoverable private sessions aborted/no-contest. Do not promise mid-fight restoration without a future snapshot/replay design.

## Acceptance

Two concurrent pickups of one node yield one grant; stale equip fails without overwriting another action; craft failure preserves ingredients; private items cannot be equipped publicly; retrying a committed result cannot increase XP twice; backup restore includes grant uniqueness and pending outbox state.
