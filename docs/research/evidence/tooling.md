# Tooling and inspection limits

Date: 2026-11-12, Asia/Karachi. This records command outcomes, not REA-generated evidence.

| Check/action | Result | Consequence |
|---|---|---|
| Discover connected REA tools | No REA tools exposed in session | Could not use browser-target REA operations |
| Read installed REA skill and recovery guide | Skill version 42 available | Followed evidence/unknowns distinction |
| `npx.cmd --yes rea-agents@6.5.0 doctor --client codex --json` restricted | `ENOTCACHED` | Package unavailable through restricted cache-only invocation |
| Same read-only diagnostic, authorized network-enabled run | `ERR_MODULE_NOT_FOUND`, unresolved `@modelcontextprotocol/core/dist/internal.mjs`; reported Node v22.23.4 | REA diagnostic did not complete; registration/provider readiness unknown |
| Read-only attached browser discovery | No available browser inventory/in-app browser | Used isolated CLI browser session |
| `npx.cmd --yes --package @playwright/cli playwright-cli --help` | Restricted attempt cache error, authorized invocation succeeded | CLI commands/browser navigation worked afterward |
| Voxiom navigation | `net::ERR_QUIC_PROTOCOL_ERROR` | No playable Voxiom evidence |
| Dojo launch/CPU selection/fight/punch-key/screenshot | Rendered arena and HUD inspected | Bounded runtime presentation evidence only |

No setup/configuration writes, new native RE engines, game package downloads, account creation or captured authentication state are part of this deliverable. CLI package acquisition was a research tool action, not a game dependency. Research browser screenshots are retained with hashes; transient CLI profiles/logs are not required to read the library.

Future REA repair should first establish compatible Node/package requirements and a working doctor. If configuration repair is actually needed, review exact dry-run paths/backups before changes. A working doctor would still not prove this agent session has connected tools. Actual REA observations must cite returned Evidence IDs and target identity.
