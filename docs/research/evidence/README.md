# Evidence ledger

Inspection date: 2026-11-12, Asia/Karachi (UTC+05:00). Screenshot filenames in the manifest retain UTC capture time; the local calendar day is the same. All IDs below are local research ledger IDs, **not REA Evidence IDs**. Screenshots are bounded visual captures; no credentials, browser storage or traffic dumps are retained.

| ID | Target / actions | Observation | Evidence type / confidence | Coverage / unknowns |
|---|---|---|---|---|
| E01 | https://voxiom.io/; web open and browser navigate | No readable web body; browser QUIC protocol error | Tool outcome, high for attempt | No game observation; global availability unknown |
| E02 | https://tribals.io/; navigate, reject optional cookies, save, play; publisher/wiki read | Entry/privacy overlay, then asset loader waiting for game connection | Visual entry/loading + publisher; gameplay unverified | No collection action or live match verified; ordinary click timed out on animation, targeted force click activated play |
| E03 | https://hatdoc1030.itch.io/dojo-duel; launch, CPU, fighter, fight, punch input, screenshot | Horizontal arena, two fighters, HP/timer/special HUD; downed fighter in later frame | Direct runtime visual, high for presentation | Combo/hit timing, online mode and backend unknown |
| E04 | https://play.nanquim.gg/; navigate and screenshot; developer overview read | Sign-in/guest screen, region/ping and privacy UI rendered | Visual entry + publisher | No combat/terms continuation or account action |
| E05 | https://suroi.io/; navigate, generic nickname, duos launch, screenshot; official tutorial read | Menu rendered; attempted match showed join error | Direct UI plus published survival rules | No live elimination or zone observed; regional/attempt-specific failure |
| T01 | Read-only REA doctor | Module resolution error before diagnostic completed | Tool outcome | Registration/providers unknown, no analysis produced |

## Retained captures

- [Dojo menu](dojo-menu.png) and [arena](dojo-arena.png).
- [Tribals entry](tribals-entry.png) and [loading](tribals-loading.png).
- [NANQUIM entry](nanquim-entry.png).
- [Suroi menu](suroi-menu.png) and [join error](suroi-join-error.png).

Exact SHA-256 identities and UTC capture labels: [manifest](manifest.json). A screenshot proves visible state at capture time only. Current web content may differ on a later visit. Published claims remain linked at the report paragraphs they support; no full copied third-party page text is stored.

## Investigation checklist

| Question | Status | Basis |
|---|---|---|
| Which browser concepts map to requested features? | Answered with bounded sources | Reference reports and comparison |
| Is side-view fighting presentation accessible? | Answered | E03 CPU arena |
| Were survival/collection mechanics directly played? | Unresolved | E02 entry only; E05 join failure |
| Were fantasy ability mechanics directly tested? | Unresolved | E04 entry only; published descriptions available |
| Were any original Minecraft/PUBG/Tekken artifacts inspected? | No, outside clarified browser scope | No artifacts supplied |
| Was REA analysis performed? | Blocked by tooling | T01 and absent connected tools |
| Were proprietary backend internals established? | No | Client pages cannot establish them |
| Can original frontend/backend work be specified? | Answered as proposals | Architecture, features and phases |

Remaining runtime gaps do not get relabelled complete. The deliverable is usable original implementation documentation with a bounded investigation, not complete reverse engineering of every reference game.
