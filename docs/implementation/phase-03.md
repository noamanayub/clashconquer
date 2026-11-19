# Phase 3 implementation and local validation

Date: 2026-11-19, Asia/Karachi. Status: **implemented and validated locally**. Phase 4 (1v1 arena fighting) is next. Survival match starts remain gated until Phase 5; crafting, 4-tier rarity expansion and elemental abilities remain Phase 6.

Environment: Windows, Node.js 22.23.4, project-owned PostgreSQL 17 on port 55435. App 0.1.0, content `greenvalley-2.0.0`, protocol 2, phase 3.

## Delivered slice

| Area | Frontend | Backend and persistence |
|---|---|---|
| Resource gathering | 14 authored 3D resource/cache nodes (timber piles, quarry outcrops, iron veins, weapon/armor chests, apothecary satchels), proximity beacon ring and `<kbd>E</kbd>` collection prompt | 2.5 m distance and wall line-of-sight checks (`canGatherNode`), synchronous in-room reservation, serializable `ResourceNodeClaim` + `InventoryOperation` transaction, broadcast only after DB commit, 30-second node respawn |
| Inventory & storage | 24-slot `InventoryPanel` modal (`<kbd>I</kbd>` or HUD backpack button) and `/inventory` saved backpack page; keyboard arrow navigation, drag-and-drop, quantity transfer/split controls, rarity labels and full/locked/pending states | `ItemDefinition` catalog (`wood`, `stone`, `iron`, `sword`, `chest_armor`, `healing_potion`), `InventoryContainer` (`PUBLIC` and isolated `MATCH` scopes), `ItemStack` (`0..23` slots, stack caps 99/5/1), atomic move/stack/split/swap |
| Equipment & loadouts | Weapon (`sword`, +12 ATK) and chest (`chest_armor`, +15 DEF) loadout cards, stat comparison inspector, equip/unequip controls, and live 3D socket rendering (Ironblade & Vanguard Cuirass) on local and remote avatars | `EquipmentSlot` with composite same-container foreign key (`(containerId, itemStackId)`), server-derived loadout stats (`attack`, `defense`) and public equipment projection (`PublicPlayer.equipment`) |
| Vitals & consumables | Numeric HUD meters (`role="meter"`) for Health (`100/100`), Stamina (`100/100`) and Energy (`100/100`), low-resource text warnings and potion consume button (`+30 HP`) | Server-owned `PlayerVitals`, sprint/dodge stamina drain and recovery, atomic `item.consume` (`+30 HP` capped at 100, 1.5 s cooldown, requestId deduplication), campfire heat hazard and safe public respawn on fatal damage |
| Scope isolation & saves | Saved public backpack route (`/inventory`) and seamless restoration on reload or re-admission | `GET /api/v1/me/inventory` owner/scope authorization, `WorldSave` vitals + `inventoryRevision` checkpoints, and `createIsolatedMatchContainer` for survival without public item import |

## Runtime contract

Authenticated HTTP read is under `/api/v1/me/inventory`. It returns the caller's saved `PUBLIC` `InventorySnapshot` by default. Querying another user's `userId` returns `403 FORBIDDEN_INVENTORY`. Requesting `scope=MATCH` requires active membership in that match room (`403 SCOPE_FORBIDDEN` otherwise). Active item mutations are never exposed over HTTP; all mutations run through the authoritative room connection.

Realtime commands on `PublicWorldRoom` carry `{ protocolVersion, requestId, locationRevision, ... }` and emit `command.ack { requestId, ok: true, resultingRevision, serverTick }` or `command.error { requestId, ok: false, code, message, serverTick }`:

- `world.interact`: `{ entityId, expectedInventoryRevision }`. Validates alive state, range (`<= 2.5 m`), building-wall line of sight (`hasWallLineOfSight`), node availability and container capacity (`24` slots). Replay of an already committed `requestId` returns the recorded `resultingRevision` without granting a second time, even after the node transitions to unavailable.
- `inventory.move`: `{ fromSlot, toSlot, quantity, expectedRevision }`. Moves to an empty slot, splits partial stacks, merges matching stackable items up to `maxStack`, or swaps occupied slots while preserving `ItemStack.id` and any equipped slot binding.
- `equipment.set`: `{ equipmentSlot: "weapon" | "chest", itemInstanceId: string | null, expectedRevision }`. Verifies ownership within the same container and matching `equipmentSlot` definition, then derives `stats` (`attack`, `defense`) and `publicEquipment` (`weapon`, `chest`) from server definitions.
- `item.consume`: `{ stackId, expectedRevision }`. Enforces alive state, container lock, 1.5-second cooldown (`ITEM_COOLDOWN`) and idempotent `requestId` replay. Consumes one unit of `healing_potion`, restores `+30 HP` clamped to `100`, and persists updated vitals.

`WorldSnapshot` includes owner-only `vitals`, owner-only `inventory` (`containerId`, `scope`, `scopeId`, `revision`, `capacity`, `locked`, `items`, `equipment`, `publicEquipment`, `stats`), and public `nodes` (`WorldNodeState[]`). Peer entries in `WorldSnapshot.players` expose only public `hp`, `maxHp`, and `equipment` definition IDs (`{ weapon, chest }`), never another player's backpack items, stamina, energy or email.

## Validation evidence

- `npm run check`: passes ESLint (`--max-warnings 0`), TypeScript typechecks across `packages/shared`, `apps/server` and `apps/client`, Vite client and Node server production builds, and all automated test suites.
- `npm run db:verify`: creates a disposable PostgreSQL database on port 55435, applies all three tracked migrations (`202611120001_foundation`, `202611120002_multiplayer`, `202611120003_core_systems`), verifies all 13 tables (`User`, `Profile`, `AuthSession`, `WorldSave`, `RoomConfig`, `FriendRequest`, `Friendship`, `ItemDefinition`, `InventoryContainer`, `ItemStack`, `EquipmentSlot`, `InventoryOperation`, `ResourceNodeClaim`), and drops the disposable database.
- `apps/server/src/core-systems.test.ts` exercises:
  1. Two clients gathering the same resource node concurrently (one wins, one receives `NODE_UNAVAILABLE`) and lost-ACK `requestId` replay granting once.
  2. Remote (`> 2.5 m`) and wall-obstructed (`node-potion-hearth` behind Hearth cottage's solid east wall) collection rejection (`OUT_OF_RANGE`).
  3. Stack, split, move, equip and unequip preserving total quantity, item instance identity and derived attack/defense stats.
  4. Stale revision (`STALE_REVISION`), full 24-slot container (`INVENTORY_FULL` leaving the node available), and foreign item equip (`ITEM_NOT_OWNED`) making no partial changes.
  5. Cross-account and cross-mode scope isolation (`403 FORBIDDEN_INVENTORY`, `403 SCOPE_FORBIDDEN`, and isolated `MATCH` containers with composite foreign-key enforcement).
  6. Authoritative world damage, `+30 HP` potion healing, double-use `requestId` deduplication, potion cooldown (`ITEM_COOLDOWN`), and full item/equipment/vital persistence across safe leave and re-admission.

## Implementation limits and next phase

Crafting recipes, equipment upgrades, 4-tier rarity loot tables, personal storage containers and elemental energy abilities remain Phase 6 work. Direct 1v1 combat, duel challenges, atomic arena transfer and combat results are not claimed in Phase 3; Phase 4 adds `DuelCoordinator`, locked loadout snapshots, 60 Hz `ArenaRoom` combat and verified duel rewards on top of these durable inventory and loadout foundations. See [Phase 4](../phases/phase-04-arena-fighting.md).
