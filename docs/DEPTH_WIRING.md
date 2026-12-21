# Depth wiring (phase 2) - protocol and server design

Pure modules (phase 1, DeepSeek): shaftChoice, weaponMods, shortcuts, darkRun, sideObjectives, setPieces, surveyLog. This doc is how each connects. All protocol changes are additive (see shared/protocol.ts).

| Slice | Messages | Server seam | Client seam |
|---|---|---|---|
| C1 shaft choice | `shaft_vote` (C>S), `shaft_offer` (S>C), `floor_init.shaft` | GameRoom.advance(): card draft -> shaft draft -> descend(). Mirrors draft/handleCardVote. Chosen shaft's enemyMult/lootMult scale populateFloor + spawnForFloor tuning; lengthMult scales collapseTotalMs. Level layout unchanged (client still calls generateLevel(seed,floor)). Deep adds a cache vault item. Floor 1 and no-offer floors skip. | card-draft-style overlay |
| C3 weapon mods | reuse `trade` op "craft" id `mod:<itemId>:<modId>` at the bench | midrun.ts bench stock lists mods; per-player `mods` map; tools.ts applies modMult | bench panel lines |
| C4 stops | `start.startFloor`, profile.stops | accounts store unlocked stops; start validates with startFloors(); stop key item found on floors 3/6/9 unlocks | lobby stop selector |
| C7 Dark Run | `start.darkRun`, `floor_init.darkRun` | start clamps; lampMult into mutatorFlags.lampDrainMult inverse; loot/cash mult in settle | run setup toggle (in More drawer) |
| C2 objectives | `objective` (S>C) | floorState.ts spawns objective items from pickObjective; progress on pickup/chalk; reward scrap + lore | HUD line |
| C5 lore | `lore_page` (S>C) | reward grants page id | journal list |
| C6 set pieces | none new | floors 5 and 10 use setPieces defs, per-class kill method | arena props |

Rules: seeded via shared/rng.ts only; no new weapons (on hold); leak rule unaffected (all broadcast data is honest).
