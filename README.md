# Clash & Conquer

<p align="center">
  <img src="apps/client/public/art/logo.webp" alt="Clash & Conquer Logo" width="260" />
</p>

An open-source multiplayer 3D fantasy RPG and combat world built with React Three Fiber, Three.js, Rapier physics, Fastify, Colyseus, and PostgreSQL/Prisma. Explore Greenvalley, Blackglass Ward, and Greykeep Prison with authoritative server movement, resource gathering, 24-slot persistent inventory, 8x8 crafting, 1v1 Champions' Arena duels, private survival matches, Team Deathmatch, and adaptive NPCs powered by a Self-Organizing Map (SOM) and neural policy brain.

## Game Gallery

![Greenvalley World Montage](docs/screenshots/world-montage.jpg)

| The Cliff | The Deo |
|---|---|
| ![The Cliff Scene](docs/screenshots/cliff-scene.jpg) | ![The Deo Giant Scene](docs/screenshots/deo-giant.jpg) |

| First-Person Combat & HUD | Inventory & Loadout |
|---|---|
| ![First-Person Combat and HUD](docs/screenshots/first-person-hud.jpg) | ![Inventory and Equipment UI](docs/screenshots/inventory-ui.jpg) |

| First-Person Sword & Shield | Elemental Shields & Swords |
|---|---|
| ![First-Person Sword and Shield](docs/screenshots/first-person-weapons.jpg) | ![Elemental Shields and Swords](docs/screenshots/elemental-weapons.jpg) |

## Prerequisites

- **Node.js** `22.18.0` or newer
- **PostgreSQL** binaries (PostgreSQL 17 recommended; the setup scripts manage a dedicated local cluster under `.local/postgres` on port `55435` without touching any existing system PostgreSQL service)
- **Git**

## Download and Run Locally

1. **Clone the repository from GitHub:**

   ```powershell
   git clone https://github.com/noamanayub/clashconquer.git
   cd clashconquer
   ```

2. **Install dependencies and run first-time setup:**

   ```powershell
   npm install
   npm run setup
   ```

   `setup` creates local secrets in `.env`, prepares assets, and generates the Prisma client. If PostgreSQL is installed in a custom location, set `PG_BIN` in `.env` to its `bin` directory, or set `DATABASE_URL` to your own PostgreSQL instance and run `npm run db:migrate`.

3. **Start the database, backend server, and frontend client:**

   ```powershell
   npm run dev
   ```

4. **Open the game:**
   - Visit **http://localhost:5173** in your browser.
   - Create an account, customize your character, and select **Enter the world**.
   - The Fastify API runs on `127.0.0.1:3101` and Colyseus realtime rooms run on `127.0.0.1:3102` via the `/realtime` proxy. Keep using `localhost` consistently so CSRF origin checks pass.

> Keep `.env` and `.local/` private and out of Git commits. Do not delete `.local/` when troubleshooting, as it stores your local PostgreSQL account data.

## Controls

| Control | Action |
|---|---|
| `WASD` | Run / move |
| Hold `Ctrl` | Walk |
| Hold `Shift` | Sprint (uses stamina) |
| `Space` | Jump |
| `Left Alt` | Dodge (uses stamina) |
| `V` | Toggle first-person / third-person camera |
| `E` | Gather nearby resource/cache node, open/close doors, trade, or sit |
| `F` | Hold near a player/NPC to break peace or challenge to a 1v1 Arena Duel |
| `G` | Hold near a player to form a mutual friendship |
| `I` | Open / close 24-slot backpack, equipment loadout, and 8x8 crafting |
| `M` | Open / close world map |
| `Q` | Use equipped offhand instrument / ability |
| `LMB` / `RMB` | Right-hand attack / left-hand block or offhand action |
| `Esc` | Pause / resume the game (locks other inputs while paused) |

## Checks and Verification

```powershell
# Run ESLint across apps and packages (zero warnings allowed)
npm run lint

# Run TypeScript checks across shared, server, and client
npm run typecheck

# Build production client and server bundles
npm run build

# Run full check suite (lint, typecheck, build, and 140+ tests)
npm run check

# Verify fresh Prisma database migrations
npm run db:verify

# Audit dependencies for vulnerabilities
npm audit
```

Useful database scripts:
- `npm run db:start` starts the local cluster on port `55435`.
- `npm run db:stop` stops only the local cluster.
- `npm run db:migrate` deploys pending Prisma migrations.

## Project Structure

- `apps/client`: React + Vite + Three.js / React Three Fiber frontend (`src/game/` contains 3D world, combat, HUD, inventory, and controls).
- `apps/server`: Fastify API, authentication/CSRF/JWT cookies, Colyseus rooms, Rapier server physics, and NPC SOM/neural AI (`src/multiplayer/`).
- `packages/shared`: Shared Zod schemas, item definitions, crafting recipes, world layout, buildings, combat math, and motion step logic.
- `prisma`: PostgreSQL schema and tracked migrations.
- `docs`: Feature specifications, architecture notes, and phase implementation reports.

## Contributing and Open Source

Contributions are welcome! Please read these documents before opening a Pull Request:

- [Contributing Guide](CONTRIBUTING.md) (setup, branch workflow, and one-feature-per-PR rule)
- [Project Rules (Do Not Do)](docs/DONT_DO.md)
- [Security Policy](SECURITY.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [License (MIT)](LICENSE)

## Production Deployment Notes

`npm run build` outputs `apps/client/dist` and `apps/server/dist`. Start the compiled server with `npm run start:server`, serve `apps/client/dist` behind your reverse proxy, and proxy `/api` to `3101` and `/realtime` (with WebSocket upgrade) to `3102`. Configure `NODE_ENV=production`, a real HTTPS `APP_ORIGIN`, a private PostgreSQL `DATABASE_URL`, and a strong production JWT secret.
