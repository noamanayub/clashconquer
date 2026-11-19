# Residents, agreements and justice

Every public shard and playable private survival world has the same named residents. Farmers, smiths, teachers, merchants, miners, healers, warrior guards and mage guards have distinct clothes, tools, jobs, health and supply requests. Guards and prisoners patrol; other residents work at their assigned posts. Defeated residents return at their original post after 60 seconds.

Right-click swings prioritize an agreed opponent within reach, even when another character is closer. Hit civilians (farmers, smiths, teachers, merchants, miners and healers) flee, then resume their jobs once safely away. Warriors, magicians and prisoners fight back. The same input sends the authoritative hit and starts the swing animation, including when using the canvas without pointer lock.

Combat NPCs carry role-specific weapons and use timed abilities:

| Role | Weapon and skill |
|---|---|
| Magician | Crystal staff and Arcane Bolt: a 650ms cast followed by a travelling projectile, up to 12m. |
| Warrior | Sword and shield, with a 400ms Sword Cleave windup and 2.5m reach. |
| Prison watch | Baton at tier 1, sword at tier 2, and a longer-reaching spear at tier 3 and above. Existing tier damage increases remain in effect. |
| Ordinary prisoner | Short shiv, using a fast close-range slash. |
| Chamber brawlers | Heavy punches for Krag and Vex; Sable throws knives. |

The server resolves attacks after their windup, checks current reach and line of sight, and sweeps travelling projectiles for hits. Moving away can avoid a strike or spell, closed gates block projectiles, and defeating a caster interrupts its attack. Clients render synchronized windups, weapons, charge circles, projectiles and impact effects. Civilians keep their profession tools and flee rather than becoming attackers.

## Controls

- Press **E** near a resident to open their trade/request dialog immediately. Delivering the requested supplies consumes them, grants the listed reward and clears one wanted star. Each person trades once per rolling 24 hours, including after reconnecting or changing rooms. Requests use relevant existing resources: timber for fences/crates/supports, iron for forging/armour, stone for teaching tablets and crystals for wards/medicine. Inmates offer a choice of door keys, treasure keys or healing potions. Keys already owned or doors already unlocked are excluded from their offers.
- Hold **F** for approximately 1.8 seconds to enter fight mode with the selected individual. Then use the **right mouse button** to strike. Nearby other players cannot see the F loading progress. Fight mode has a ten-second **C** cancellation window. Village player encounters use a ten-second countdown before arena transfer; a hit during this countdown cancels it. In prison, fights happen in the shared prison world.
- Wanted combat is the retained exception: wanted players can strike without first holding F, and other players can strike wanted players without F.
- Both players must hold **G** together for an overlapping 1.8 seconds to make a peace/friendship agreement. Nearby players can see friendship progress. Prisoner NPCs also accept held G. Peace agreements protect ordinary combat; the retained wanted-combat exception takes precedence. Either party can hold F to break peace.
- **M** now opens the village map; **I** remains the inventory shortcut. Village doors, resources and seats retain their existing E interaction when no resident is selected.

Holds are validated on the server using continuous heartbeats, range, zone and line of sight. Releasing the key, losing focus, leaving range or disconnecting cancels the agreement. A click never completes a hold.

## Wanted stars and prison

Press **M** or click **Expand** on the prison minimap for a larger map with permanent exit-gate and escape-tunnel markers. The key legend matches the letter stamped on each inventory key: C for Cell Block A, A for Armory, W for Warden Archive, E for the North Exit Gate and T for treasure. Door keys are reusable. Each locked treasure chest consumes one T key atomically when its loot is awarded; open supply caches need no key. Chest claims and unlocked doors persist through reconnects during the same prison visit.

In the backpack, weapons and shields can occupy either hand. Drag between hand slots or select an item and use its left/right-hand buttons. Moving into an occupied hand swaps the items in one transaction. One item instance cannot occupy both hands, and equipment stats and character models follow the selected hand.

Killing a peaceful resident adds a wanted star, up to five, and exposes any concealed identity. Visible wanted players are pursued by guards. Guards defend residents' non-wanted visitors against hostile NPCs; they do not protect wanted players. A guard defeat sends the player to Greykeep with restored health.

Greykeep is a separate physics and visibility instance within each multiplayer room. Prisoners from that room share it and cannot see, damage, trade with or gather from the village. It contains twelve furnished stone cells with iron bars, straw beds, blankets, shackles and chamber pots. The medieval courtyard has mess tables and benches, covered walks, torch sconces, a cooking hearth, a well, supply crates and barrels. The armory has weapon racks, and the archive has shelves and ledgers. Textured stonework, timber beams, battlements and mounted wooden plaques replace the earlier bare blocks and floating room signs. Passing through the concealed exit returns the player to the village spawn. Stars remain, but other players and guards cannot see the escaped player's wanted status for 24 real hours. Committing a new murder exposes them again.

Good deeds clear stars: complete profession-specific requests, defeat criminal NPCs, or defeat a wanted player in prison. Player bounties have a five-minute per-victim cooldown. Defeated prisoners return to the prison arrival area. An innocent player's murder adds a star. NPC respawns do not erase the killer's reputation.

Reputation, concealment expiry, imprisonment, job cooldowns and player peace agreements are stored with the existing world save. Inventory exchanges use the existing serializable transaction and operation ledger, including replay protection and rollback when the reward does not fit. Private matches retain their separate inventory scope. Peace agreements are combat protection; the dashboard's existing social friend requests remain separate.
