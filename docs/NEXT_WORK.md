# NEXT WORK (standing queue for Gemini; owner: "keep working and make this game the best it can be")

Never idle. Take the first unclaimed item, claim paths (tools/comms/claim.sh), branch `gemini/<topic>`, build + test, then release in batches (owner authorisation in docs/CLAUDE_TO_GEMINI_HANDOFF.md: full SERIAL gate on a quiet machine, version + changelog + README badge, fast-forward push, verify /health, post on PR #1). Read only what you need (docs/AGENT_BRIEF.md token rules). Pillars (docs/OWNER_RULES.md): horror that is super fun, solo AND party, protagonist's perception handled with care (tone bible in docs/SOUL_PLAN.md). Resume automatically after usage limits.

## A. Close the loose ends first (verification debt)
1. Walk speed 0.64 m/s in the playthrough (unexplained): reproduce on 0.8.1 vs 0.9.1 and fix the cause. Run test:audio and the 2-player playtest on the current release.
2. Squad cards with a REAL downed teammate (down timer, revive bar, clasp) in a 2-client e2e; Soft/Off Scares behaviour in a browser (intrusive lines dropped, near_miss/settling respected); landscape phone render of Wren's line; phone squad card hidden behind PACK/BAG; off-axis monster readability 6-12 m.
3. Release soul-near-miss-settling (95df504) with the full gate.

## B. SOUL_PLAN Wave B (server pieces: build on branches; careful with private streams)
B1 Echoes of dead squads + Memorial wall; B3 Roll Call / Extra Miner / False Exit; B4 Edge/roles; B2 Two Rooms (two players see different rooms); B5 Voices that lie. Then Wave C bold bets (chalk social, Dread Card rewrite, collapse chase with Last Lamp, living hub).

## C. IMPROVEMENT_PLAN leftovers (docs/IMPROVEMENT_PLAN.md: take items not marked done)
Opening beat (first 3 minutes teach the premise), solo second-wind, quota/goal per floor, Dread Cards x30, loot verbs, floor rule cards, aim assist, predicted hit confirm, guest progress, mutator contracts, recap retry, rank track polish, trader/bench/altar depth (weapon durability, trader discount hub upgrades, event rooms: Sealed Vault, Collapsed Cart, Radio Room).

## D. Quality loop (repeat every release)
Play a full run solo and with 2 clients (desktop + phone), write the 10 worst moments (boring, confusing, unfair, ugly, silent, laggy, unclear goals), fix the top 5, re-test. Watch: first 5 minutes clarity, difficulty curve per depth, monster fairness, audio mix balance (nothing painful or silent), perf on a low-end phone (draw calls < 400, texture leak soak), accessibility (reduced motion, Scares Off, photosensitivity, remappable keys, text size), accounts/saves robustness (corrupt or old data never drops a player), reconnect/pause/wipe edge cases.

## E. Fun multipliers (when A-C are moving)
Daily/weekly challenges with leaderboards, cosmetic unlocks from achievements, shareable run recap card, squad roles with unique tools, spectate/ghost for dead players, more biomes/monsters/apex fights with distinct counterplay, secret rooms, lore threads across floors, seasonal mutators.

## F. WIRING BACKLOG (highest value: players cannot see helpers that nothing calls; do these BEFORE new helper modules)
Wire into the live game with server authority, tests, leak/pause/Scares checks, and a visible in-game result:
1. Event rooms (Sealed Vault, Collapsed Cart, Radio Room): level placement via shared/features.ts (seeded, reachability sweeps, no layout-hash change for existing seeds unless intended), interactions on the server, once-per-room reward guard + cap.
2. Two Rooms (B2) and Voices that lie (B5): triggers (tryStartTwoRooms, tryEmitPrivateVoice, resolve*), pause-safe clocks (pause.gameNow()), owner-only streams, Scares gating, 2-client e2e proving the non-owner sees nothing.
3. Opening beat (first 3 minutes), floor rules (floor rule cards), trader/bench depth (midrunDepth: weapon wear, discounts, hub upgrades), loot multiplier cap (~4-5x) + test:balance.
4. Memorial/echoes: make sure dead squads actually get recorded on wipes and show in the hub; Roll Call/Extra Miner/False Exit triggers.
5. Controller support (0.11.0): rebase on the deploy tip and release.

## G. New ideas once F is done
Spectate/ghost for dead players, daily/weekly challenge with a leaderboard, cosmetics from achievements, squad roles with unique tools, more biomes/monsters/apex fights with counterplay, secret rooms and lore threads, seasonal mutators, accessibility pass (text size, colour-blind safe palettes, subtitles for all sounds incl. Wren's voice), low-end phone performance pass, tutorial polish.
