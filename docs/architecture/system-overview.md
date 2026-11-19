# System overview

Status: foundation client/API/shared code and an isolated local database are implemented; see [Phase 1 report](../implementation/phase-01.md). Phase 2 implements single-process realtime multiplayer; see [Phase 2 report](../implementation/phase-02.md). Phase 3 implements authoritative resource gathering, 24-slot inventory, equipment loadouts and world vitals; see [Phase 3 report](../implementation/phase-03.md). Later gameplay and distributed deployment architecture below remains proposed. No production deployment exists. Read [gameplay decisions](../requirements/gameplay-decisions.md) first.

## Stack and boundaries

| Layer | Choice | Responsibility |
|---|---|---|
| Web/game client | React, TypeScript, Vite, Tailwind; Three.js + React Three Fiber | Accessible menus/HUD, rendering, input, prediction, interpolation |
| API and simulation | Node.js + TypeScript; Colyseus/WebSockets | Identity, room admission, authoritative physics, combat and lifecycle |
| Physics | Rapier | Shared collision definitions, server movement; simple deterministic-by-definition combat timing without relying on identical client physics |
| Durable store | PostgreSQL + Prisma | Accounts, inventory, progression, outcome ledger, saves |
| Coordination | Redis | Presence TTLs, short leases, matchmaking; never the sole item ledger |
| Content | Blender GLB/glTF; S3-compatible object storage/CDN | Versioned models, clips, icons and manifests |
| Hosting | Vercel static frontend; dedicated persistent Node game hosts | HTTPS frontend, WSS game connections; no serverless per-tick simulation |

Use one TypeScript workspace with `apps/client`, `apps/server`, and `packages/shared` when implementing. Keep HTTP API and game host in one deployable server initially, with internal modules rather than microservices. Shared contains validated contracts, item/move definitions and collision metadata; it must not contain database clients, signing secrets or server-only random seeds.

```mermaid
flowchart LR
  Client[React menus and R3F client] -->|HTTPS| API[Account and durable APIs]
  Client -->|WSS commands and snapshots| World[World or survival room]
  World --> Coordinator[Duel coordinator]
  Coordinator --> Arena[Isolated two-player arena]
  Arena -->|Outcome intent| Coordinator
  Coordinator --> DB[(PostgreSQL)]
  API --> DB
  World --> Redis[(Redis leases and presence)]
  Client --> CDN[Versioned assets CDN]
```

## Ownership

World/survival room owns participant lifecycle, world position and local loot. Arena owns combat only after committed transfer. Coordinator serializes location changes and finalization for the two players. A player has one active location revision; late messages from old rooms are rejected. An arena's result is an input to its parent room, not a client-controlled victory claim.

Run a parent room and its child arenas in the same process for MVP. Route all changes through the parent command queue; reserve both participants in one queue operation. A Redis lease alone is not a distributed transaction. Before splitting across processes, add durable compare-and-swap revisions, fencing tokens and inbox/outbox delivery (phase 7).

## Persistent versus live state

Do not write positions every frame. Keep physics and combat state in memory, checkpoint public position periodically, and transact valuable changes when accepted. Separate public character inventory from private match inventory. Results and rewards use stable IDs with database uniqueness to tolerate retry.

## End-to-end flows

Public: authenticated admission → explore/collect → accepted challenge → reserve/snapshot → ready arena → server fight → durable result → one reward grant → validated world return or safe respawn.

Private: create lobby → admit 2–10 participants → ready/countdown → isolated match loot → encounter → child arena → eliminate loser/update survivors → settle all outstanding results → declare winner once → history and cleanup.

Interfaces live in [API and event contracts](api-and-event-contracts.md). Persistence details live in [database design](database-and-persistence.md). Phase ordering lives in [roadmap](../phases/README.md).
