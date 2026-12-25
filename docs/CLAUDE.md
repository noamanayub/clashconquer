# Clash & Conquer

Multiplayer browser RPG. `apps/client` (React Three Fiber, three.js), `apps/server` (Node, Colyseus, Prisma), `packages/shared` (rules both sides use).

## How to handle every request: divide the work

Ten project agents live in `.claude/agents`. For any request that changes the game, the lead (main session) does this without being asked:

1. Split the request into parts and give each part to the agent that owns those files. Use only the agents the request needs. A one-file fix needs no agents: just do it.
2. Start agents whose files do not overlap at the same time. No two running agents may edit the same file. If one needs the other's result, run them one after the other.
3. Give each agent: the goal, the files, how the result should look or behave, and what others are changing.
4. The lead joins the parts, edits shared files such as `Game.tsx`, and settles anything agents reported for each other.
5. `qa-playtester` runs last. Fix what it finds before reporting to the user.

| Agent | Does |
|---|---|
| story-director | opening story, cutscenes, shots, captions, story sound |
| world-artist | terrain, buildings, trees, water, ocean, layout |
| lighting-vfx | materials, shaders, light, sky, bloom, grading, particles |
| character-animator | avatars, clothes, cloth motion, walking, combat poses |
| gameplay-engineer | movement, combat rules, items, crafting, farming |
| npc-ai-engineer | NPC decisions, schedules, pathfinding, monsters |
| multiplayer-server | rooms, sync, database, login, API |
| ui-hud-designer | HUD, menus, inventory, maps, pages, accessibility |
| performance-engineer | frame rate, loading, memory, file size |
| qa-playtester | checks, screenshots, bug reports |

## Commands

The folder name contains `&`, which breaks `npx`. Call the tools through node:

- Types: `node node_modules/typescript/bin/tsc --noEmit -p apps/client` (and `-p apps/server`)
- Lint: `npm run lint`
- Unit tests: `node --import tsx --test <files>`; everything, with a database: `npm test`
- Build: `npm run build`
- Pictures without login: run Vite in `apps/client`, open `/_shot.html` (`?scene=intro&t=60&hold` for the story at 60 seconds)

## Rules

- The server decides; the client predicts. Rules live in `packages/shared`.
- Keep the number of lights constant while playing: changing it recompiles every shader and stutters.
- Files that differ only in upper and lower case (`Ocean.tsx`, `ocean.ts`) clash on Windows.
- Another session may be editing the same folder. Check what changed before you overwrite a file, and never undo work you did not make.
- Commit, push, migrate or delete only when the user asks.
