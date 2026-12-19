# Floor content, pacing and meta data layer

Reference for the systems added on top of the core game: network deltas, deterministic floor features, hazards, scripted events,
difficulty curve, new items/upgrades and the meta data layer the accounts store persists.

## Item delta sync (`shared/itemSync.ts`)

`snapshot.items` used to be the full item list every tick. The server now keeps one `ItemDeltaEncoder` per viewer
(`Player.itemEnc`) and sends:

* `itemsFull: true` + the whole list: first snapshot after `floor_init`/reconnect, every `ITEM_FULL_EVERY` (100) ticks, and after any dropped snapshot.
* otherwise `items: []` + `itemsD: { add?, upd?, del? }`.

`WsClient` rebuilds the full list with `ItemMirror`, so game code still reads `snapshot.items`. Deltas are computed from the viewer's
*own* filtered list, so a delta can only name ids that viewer was already sent: split reality is unchanged (`server/test/leak.ts` audits this).
`STRATUM_FULL_ITEMS=1` restores the old behaviour; `npm run bench -w server` compares them (about 70 KB/s -> 9 KB/s per client on floor 5).

## Deterministic floor features (`shared/features.ts`)

`generateLevel` attaches `level.features` using its own PRNG stream (base layouts are untouched; secret rooms are the only added cells).
Client and server derive identical content from `(runSeed, floor)`:

| Feature | Rule |
| :-- | :-- |
| Room variants | collapsed hall, machine shop, pump room, chalk shrine (slow lucidity drain, idols), flooded sump |
| Ore veins | wall faces; pickaxe/sledge hits (`ORE_HP`); drops bonus loot by tier; Ore Scanner upgrade flags veins through rock |
| Locked doors + keys | floor 2+; door seals a loot room's entrances; key is always reachable without passing a door; squad shares keys |
| Breaker puzzle | even floors 4+: 2 fuses (3 on 8+) + panel; last fuse sits in the locked room when there is one; restoring power triggers the surge set piece |
| Secret rooms | floor 2+; crack cell is a floor cell blocked until broken; sealed room behind it holds treasure |
| Cave-in tiles | arm when a player comes near, 2.6s dust/tremor telegraph, 34 damage in 2.4m, then rubble blocks the tile (pickaxe/sledge/blast clears) |
| Toxic gas | 3.1m pockets: 3 hp/s + 3 lucidity/s; Gas Mask (passive in hotbar, count = filter seconds) blocks it |
| Flooded cells | 0.62x speed (applied inside `stepPlayer`, so client prediction matches), footstep noise x0.35 |
| Loose timber | snaps once (20m noise) unless crouch-walking |
| Long hall ambush | straight corridor 6+ cells, floor 3+: both ends spawn hunters when the middle is crossed |

Runtime state lives in `server/systems/floorState.ts`; scripted events in `server/systems/director.ts`
(blackout, whisper storm, power-flicker surge, ambush, mini-boss announcement).

## Difficulty (`shared/constants.ts`)

`tuningFor(floor)` is a hand-authored table for floors 1-12 (enemy counts, hp/dmg/loot multipliers, collapse minutes, hazard counts, ore, event chances,
mini-boss cadence: Husk on 3/9, Grinner on 6/12) and a capped extrapolation beyond (Endless). Campaign (`normal`, `daily`) bottoms out at floor 12
(`isFinalFloor`: extract only); `endless` has no bottom. `shared/meta.test.ts` guards monotonicity and caps.

## Items and upgrades

New items: sledgehammer, blast charge (cone), noise-maker, chalk ward, smoke flare, spare battery, gas mask, keys, fuse; loot: ore chunk, gem geode, chalk idol.
New upgrades: lucidity resilience, lung capacity, carry harness, field medicine, starting kit, ore scanner, ping range (all applied in `server/rooms/state.ts` helpers).
Loot values bake the floor multiplier into `InventorySlot.value`.

## Meta data layer (`shared/achievements.ts`), persisted by the accounts store

* `RunStats` is collected per player and sent in `run_end.stats` (`run_end.achievements` lists every unlock of the run, including cumulative ones, `run_end.bestiary` the creatures involved).
* `applyRunResult(profile, stats) -> { profile, newAchievements, newBestiary }` is pure. **The server calls it for every signed-in player at the end of each run** (`AccountService.settle`, via `settleRun` in `server/accounts/roomHooks.ts`),
  stores the new `ProfileData` in the account (`AccountMeta.profile`, `data/accounts.json`) and sends it to the client in the `profile` message (`career`). Guests get a throwaway profile and no career.
  Cash is credited by the same call from `run_end.earned`. Accounts saved before careers existed are upgraded to an empty career on load.
* The client's cosmetic collection state (mine logs, `c_*` achievements and their counters, per-creature encounter counts) is a separate `JournalData` blob the client sends with `journal_sync`;
  the server only shape-validates and stores it (`sanitizeJournal`). The achievements / bestiary / journal screens read the server career when signed in and localStorage for guests.
* Mid-run: `achievement` and `bestiary` ServerMsgs fire for run-scope achievements and first sightings/kills (deduplicated per run; the profile dedups across runs).
* `unlockedTraits(profile)` / `traitUnlocked` implement trait unlock progression; the client evaluates them against the server career when signed in (`game/traitProgress.ts`).
* Mid-run achievement toasts skip anything the account already owns (`RunMeta.checkAchievements`).
* A saved run (`RunSave`) remembers its mode and daily id, so Resume continues a Daily/Endless run in the same mode.
* Daily runs: host sends `start { mode: "daily" }`; seed is `dailySeed(dailyId())` (UTC date). `endless` and `normal` use random seeds.

## Evolving monsters, dens and the Scares setting

Spawns now roll mutations by evolution tier (see `docs/ENEMIES.md` for the table, caps and the Occupant fairness contract). What this layer adds to the data and UI:

| Piece | Where | Notes |
| :-- | :-- | :-- |
| Snapshot `mu` / `el` / `tl` | `shared/protocol.ts` | mutation bitmask, elite (1) / apex (2), tell ms (50 ms steps); omitted when 0 |
| `floor_init.evo` | server -> client | `{ tier, rank }`, flavour line on tier change only |
| `bestiary.mut` | server -> client | mutation idx newly seen or killed; the journal stores it per archetype (`muts`, `apex`) |
| Dens | `shared/dens.ts` (deterministic from the floor seed) | visible decoys on every floor, so an armed den cannot be told apart |
| Scares | `prefs.scare` -> `{ t: "prefs" }` and `join.scare` | 0 Full, 1 Soft, 2 Off; applied per player on the server |
| Journal | Variants row per creature, plus the Occupant card | locked variants show `?`; no spawn info leaks before you have met it |
| Help | Rules tab | drop key, elite mark, dens and Scares explained |
