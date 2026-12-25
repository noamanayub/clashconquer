# Contributing to Clash & Conquer

Thank you for your interest in contributing to **Clash & Conquer**. Contributions of all kinds are welcome, including gameplay features, 3D world and shader improvements, NPC AI enhancements, UI/UX refinements, bug fixes, and documentation updates.

## Project Rules (Mandatory)

Before writing code or UI copy, read [docs/DONT_DO.md](docs/DONT_DO.md). Every pull request must follow these rules:

1. **Clean Typography**: Never use em dashes or en dashes in UI copy, docs, or comments. Use standard punctuation (commas, colons, periods, or parentheses).
2. **No Decorative Text Symbols**: Never place Unicode dots, circles, bullets, or decorative lines next to text or attached to UI cards.
3. **Vector Icons Only**: Never use emoji characters as UI icons. Use `lucide-react` outline icons or clean inline SVGs.
4. **No Side Accent Lines**: Never add thick vertical left/right accent stripes on cards or boxes; use uniform subtle borders and spacing.
5. **Server-Authoritative Integrity**: Combat damage, inventory transfers, crafting, economy, and progression must always be validated on the server (`apps/server`) using shared rules (`packages/shared`). Never trust client-claimed stats or positions.
6. **Security and Dependencies**: Never add deprecated packages or dependencies with known high or critical vulnerabilities. Run `npm audit` before submitting.
7. **One Feature Per Branch, Commit, and Pull Request**: Every feature, bug fix, or refactor must live on its own dedicated branch from `main`, have focused commits, and be submitted in its own separate Pull Request. Do not bundle unrelated changes into a single commit or Pull Request.

## Setting Up Your Development Environment

1. Fork this repository on GitHub and clone your fork:
   ```powershell
   git clone https://github.com/<your-username>/clashconquer.git
   cd clashconquer
   ```
2. Add the upstream remote so you can stay synced with `main`:
   ```powershell
   git remote add upstream https://github.com/noamanayub/clashconquer.git
   git fetch upstream
   ```
3. Install prerequisites listed in [README.md](README.md) (Node.js 22.18+ and PostgreSQL binaries).
4. Install dependencies and initialize local setup:
   ```powershell
   npm install
   npm run setup
   ```
5. Start the local dev environment:
   ```powershell
   npm run dev
   ```

## Branch and Pull Request Workflow (Separate PR Per Feature)

Always create a new branch from the latest `main` for **each individual feature or fix**:

```powershell
# Sync your local main branch with upstream
git checkout main
git pull --rebase upstream main

# Create a dedicated branch for one feature or fix
git checkout -b feat/your-feature-name
# or: git checkout -b fix/your-bug-fix
```

Examples of good, focused branches:
- `feat/archery-quiver`
- `fix/cactus-building-overlap`
- `perf/biomes-instancing`

Do **not** combine multiple unrelated features (for example, UI redesign + database migration + physics tweak) in the same Pull Request. Open a separate Pull Request for each feature.

## Architecture Overview

- `packages/shared/src/`: Shared constants, Zod schemas, combat/motion simulation, world obstacles, buildings, and item/recipe catalogs.
- `apps/server/src/`: Fastify HTTP routes, auth/security, Prisma persistence, Colyseus rooms, Rapier server physics, and NPC AI (`npc-brain.ts`, `free-will.ts`, `civic.ts`).
- `apps/client/src/`: React UI (`pages/`, `components/`), HUD, 3D scene (`game/`), and network client (`network/`).
- `prisma/`: Schema and database migrations (always verify new migrations with `npm run db:verify`).

## Pull Request Checklist

Before opening a Pull Request, run all checks locally:

```powershell
# Lint (zero warnings allowed)
npm run lint

# TypeScript checks across shared, server, and client
npm run typecheck

# Full check suite (builds and automated tests)
npm run check

# Dependency vulnerability scan
npm audit
```

- If you modified `prisma/schema.prisma` or `prisma/migrations/`, also run `npm run db:verify`.
- Describe what changed, why it was needed, and attach screenshots or recordings for visual/3D/UI updates.
- Never commit `.env`, `.local/`, `node_modules/`, or build artifacts (`dist/`).
