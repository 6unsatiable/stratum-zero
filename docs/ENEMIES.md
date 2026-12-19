# Enemies: evolution, mutations, the Occupant, and how the UI shows them

Design reference for the evolving monsters and the one fair jump scare. Behaviour is server-side (`server/systems/enemyAI.ts`, `evolution.ts`, `occupant.ts`); this page is the contract the UI, journal and tests read. Display copy for mutations lives in `client/src/game/journal.ts` (`MUTATION_INFO`, mirrors the wire ids below; swap to `shared/evolution` `MUTATIONS` when exported).

## Evolution tiers

| Tier | Floors | Flavour line (HUD notice on change) |
| :-- | :-- | :-- |
| 0 | 1-3 | none (clean base forms) |
| 1 | 4-5 | "The dark is learning." |
| 2 | 6-8 | "They remember where you hide." |
| 3 | 9-12 | "Nothing here is new to them." |
| 4 | 13+ / endless | "Endless." |

`floor_init.evo = { tier, rank }` is flavour only: it never carries spawn information. `Hud.evolution(tier)` shows the line once per tier change.

## Mutations (wire id = bitmask bit in snapshot `mu`, order is append-only)

| idx | id | archetype | min floor | Effect | Tell |
| :-- | :-- | :-- | :-- | :-- | :-- |
| 1 | slag | husk | 4 | hp x1.35, speed x0.9, dmg x1.1, flinch immune 1 s | ember seam, furnace crackle |
| 2 | howler | husk, hound | 5 | 1.2 s howl wind-up, wakes up to 4 nearest shared Walkers, once per 60 s per squad | head thrown back, shriek |
| 3 | lampwise | husk, grinner | 6 | stops recoiling after 2 lamp scares, flanks the lit zone | glints stay on in light |
| 4 | flanker | hound | 4 | second hound routes around the first | pack splits |
| 5 | sniffer | hound | 5 | checks your most-used hiding cells, growl tell shortens to 2-3 s (never under 2 s) | nose-down, snuffle |
| 6 | ashen | hound | 8 | hp x0.8, speed x1.12, always a 2 s growl | dark sprite, ash trail |
| 7 | patient | mimic | 4 | stalks, strikes only when the target is isolated | silent, no sway |
| 8 | ceilingborn | mimic | 6 | crawls the ceiling, drops 350 ms before striking | skitter overhead |
| 9 | hollow | grinner | 4 | frozen while watched, x1.35 speed unwatched | frozen mid-step |
| 10 | gaunt | shadow | 5 | fast, thin, hunts only lamp-lit or standing players | tall thin silhouette |
| 11 | fluent | mimic | 7 | fake squad ping sent to its target only | covered by the leak test |

MVP implements 1, 2, 4, 5, 7, 9 and elites; the rest are reserved so the wire never changes. `el` marks elite (1) or apex (2); the HUD shows it as a chalk underline under the reticle target name and health bar, no extra overlay. Journal "Variants" rows show a chalk tag per mutation you have seen or killed (`?` while unknown) with its tip, apex kills and the floor first met (`BestiaryEntry.muts/apex`, `journal.seen[].floor`).

Tuning caps (single place: `shared/evolution.ts`): total hp x2.2 (apex x4.0), non-hound speed <= `SPRINT_SPEED - 0.3`, elite hp x1.6 / dmg x1.2 / radius x1.15, apex hp x3-4 / dmg x1.3 / radius x1.4. Every lethality mutation has a tell of at least 1.2 s. At most one of {mini-boss, apex} per floor. Daily and weekly runs ignore squad style and career rank so every squad sees the same monsters.

## The Occupant (fairness contract)

A shared-reality figure folded into a den (locker, ceiling vent). It is real (Reality Check says real, hits count) but **cannot reduce HP**: it drains lucidity (8, soft 4), slows 35% for 0.9 s, then retreats. Every rule below is a server test:

1. A 3-6 s audible tell (scratching, lamp tick) always comes first; `den_tell` goes only to players within 24 m.
2. Never while any player in range has hp < 40%, is down, has lucidity < 20, took damage within 8 s, or while the Foreman or collapse < 25% is active, or within 20 s of a roar, ambush or blackout.
3. Never with a hunting or investigating enemy within 20 m, within 14 m of a Lamplighter trader or bench, while a trade panel is open, or on floor 12 or any floor with an apex.
4. At most one armed den per floor (two at endless 10+), run cap 4, squad cooldown 150 s, per-player 300 s, never the same variant twice in a row.
5. Every den pays out: a loot item inside, with 25% chance of a med kit; a dud (12% of tells) still drops a small cache.
6. Scares setting per player: Full, Soft (gentler drain and slow, no entity lunge closer than 2 m, client skips flash and FOV punch) and Off (the den never arms and is a plain supply cache). Any Off player within 25 m disables that den for the squad.
7. No leak: the entity is withheld from every snapshot until `den_open`; armed status is unobservable because dens are decoys everywhere. `jolt` fx go only to players within 3.2 m.

Settings > Access > Scares writes `prefs.scare`, sends `{ t: "prefs", scare }` on change and carries `join.scare`. The first-launch photosensitivity button "Reduce flashing and shake" also selects Soft unless the player already chose a level.

## UI hooks (for wiring)

- `Hud.setTarget({ name, frac, elite })` per frame (null clears), `Hud.evolution(tier)` on `floor_init`.
- `journal.onServerMsg({ t: "bestiary", id, how, mut })` records mutations; `journal.mutationsSeen(id)`.
- `prefs.onScare(cb)` fires on a player-chosen or onboarding scare change; forward to `ws.setScare`.
