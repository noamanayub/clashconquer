# NANQUIM fantasy fighting reference

Date: 2026-11-12, Asia/Karachi. Targets: [developer site](https://nanquim.gg/en/), [browser client](https://play.nanquim.gg/). Evidence: E04 in [ledger](evidence/README.md).

## Published findings

The developer presents distinct fighting styles, resource-fueled special attacks and technique cooldowns. These support readable ability costs and telegraphs as design concepts. They do not establish the game's internal networking or authority model. [Developer overview](https://nanquim.gg/en/).

## Observed boundary and fallback

The browser client rendered a sign-in screen with guest entry and region/ping information, plus a cookie notice. [Screenshot](evidence/nanquim-entry.png). No account was created and guest play was not entered; the continuation screen refers to terms. Combat and online connectivity remain unverified. Console errors/warnings were reported, but these did not prevent the entry screen and do not establish a gameplay failure.

Use the directly inspected [Dojo Duel arena](dojo-duel.md) as the available presentation fallback; keep NANQUIM's ability descriptions labelled published.

## Original implementation proposal

Build original Fire/Ice/Lightning/Wind/Earth abilities with two slots, server cooldowns/energy, content-defined status caps and readable warning silhouettes. Keep public unlocks separate from match-found private abilities. Numeric cooldowns and reduced-motion effects preserve readability. See [abilities](../features/elemental-abilities.md) and [progression](../features/progression-skills.md), phase 6.

## Unknowns

No direct combat observation, technique balance, server implementation, account behavior or load result was established. No reference art/style roster is imported into Clash & Conquer.
