# NEXT WORK (standing queue for Gemini; owner: "keep working and make this game the best it can be")

Never idle. Take the first unclaimed item, claim paths (tools/comms/claim.sh), branch `gemini/<topic>`, build + test, then release in batches (owner authorisation in docs/CLAUDE_TO_GEMINI_HANDOFF.md: full SERIAL gate on a quiet machine, version + changelog + README badge, fast-forward push, verify /health, post on PR #1). Read only what you need (docs/AGENT_BRIEF.md token rules). Pillars (docs/OWNER_RULES.md): horror that is super fun, solo AND party, protagonist's perception handled with care (tone bible in docs/SOUL_PLAN.md). Resume automatically after usage limits.

## Status as of 0.12.27 (2026-12-21): read before claiming anything below
The sections below are the older queue; CHANGELOG.md is the record of what shipped.
- A1 walk speed: explained and fixed in 0.12.24 (below 10 fps the client moved you slower; software-GL browsers run that slow).
- B (Wave B/C): shipped in 0.12.x: Two Rooms, Voices that lie, chalk social and private fake chalk, collapse chase with Last Lamp and cave-in damage, living hub, False Exit, memorial echoes.
- C: guest progress and Save progress buttons shipped. E: daily board, achievement cosmetics, dead-miner view and haunt shipped. K: monster models shipped.
- Also live: proximity voice (beta, off by default), extraction greed, per-enemy weapon damage, Lamp Eater, Hollow Miner, Scrivener, monster sounds, horror map dressing.
- Open: depth modules (shared/shaftChoice, weaponMods, shortcuts, darkRun, setPieces, surveyLog) have tests but nothing in the game calls them. Tessellate is held from spawning (TESSELLATE_LIVE in shared/wave2.ts).
- Open verification: weapon damage feel, two-player squad cards with a real downed mate, Soft/Off scares in a browser, perf on real low-end hardware, audio mix never listened to.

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

## H. POLISH EXISTING FEATURES (owner: "improve existing features and gameplay; make everything perfect and smooth") — run alongside F, at least one H item per release
Measure first, then fix; every fix has a regression test or a measured before/after number in the changelog.
1. Smoothness budget: p95 frame time on a mid phone profile (CPU throttled 4x, 390x844) and desktop; no frame hitch > 50 ms on floor swap, card draft, inventory open, trade open, pause/resume, first monster sight; input-to-photon latency; GC pauses (allocation-free hot paths in game.ts/renderer); texture/geometry leak soak after 10 floor swaps; network: smooth interpolation under 150 ms RTT + 5% loss (use a throttled WS proxy), no rubber-banding, reconnect without a snap.
2. Feel pass per verb (movement, sprint/crouch, swing, fire, lamp, flare, med kit, drop/pickup, loot, revive, clasp, Reality Check, elevator): responsiveness, audio+visual feedback present and consistent, no dead frames, cooldowns visible, nothing silent, nothing that feels like a chore. Tune numbers with data (run test:balance, bot sims) not guesses.
3. Difficulty and pacing curve: floors 1-12 and endless 13+, solo and 2-4 players: tension/relief rhythm, enemy counts/hp/damage per floor, apex fairness, collapse timer pressure, economy (cash in/out per floor, card power, trader prices), mutator multipliers; fix spikes and dead zones; no unfair deaths (telegraphs, grace windows).
4. Existing-feature audit, each screen and flow end to end with desktop, phone portrait/landscape, controller: title, hub, creator, lobby/invite, run setup, tutorial/training, HUD, inventory, trade/bench/altar, notes/journal, Dread Card draft, recap, accounts/sign-in/saves/resume, settings, pause, chat/pings, spectate. For each: list the 5 roughest edges and fix them (copy clarity, tap targets, focus order, empty states, error messages, loading states, back-button behaviour, text overflow, i18n-safe strings).
5. Bugs: keep a running docs/KNOWN_ISSUES.md (id, repro, status) fed by test flakes, user reports on PR #1 and your play sessions; burn it down every release; any e2e flake gets root-caused, not retried.
6. Level and content quality: each biome/floor theme looks and plays distinct, no dead-end boredom, loot placement fair, secrets discoverable, landmarks readable, nothing solid that looks walkable or vice versa (extend server/test/objects.ts sweeps to every new prop/event room).
Definition of "perfect and smooth": the full serial gate green with no flaky exceptions, no console warnings, p95 budgets met, KNOWN_ISSUES.md empty of P1/P2, and a fresh 15-minute solo + 2-client play session by you with zero moments you would be embarrassed by.

## I. ENEMY QUALITY PASS (owner request; start after the current gate, interleave with F/H)
Audit and improve every enemy (Husk, Mimic, Grinner, Crawler, Shadow/shadow_tall, Spiral Hound, Eye Cluster, Whisperer, Foreman, Occupant, apex Matron Static + Alpha Spiral, elites and mutations). Read docs/ENEMIES.md and the fairness gates first. For each enemy produce a one-paragraph verdict (what is weak, boring, unfair, unreadable) in docs/ENEMY_AUDIT.md and fix the top issues:
1. Visual: silhouette readable at 3/12/20 m on phone and desktop, animation frames (idle/walk/tell/strike/stagger/death), hit-flash and stagger, distinct palettes per depth tier, ground shadow, no popping/T-pose, evolution tiers visibly different (a floor-9 Husk must look scarier than a floor-1 Husk).
2. Behaviour/AI: pathing around props/barricades/doors (no stuck monsters, no wall-walking), pack coordination, hearing/sight model fairness, telegraph before every damaging action, grace windows after spawn/hit, aggro leash and de-aggro, behaviour when players are paused/downed/reviving, unique counterplay per enemy (light, noise, crouch, Reality Check, positioning), variety within a floor (no more than 2 of the same archetype in sight at once), Foreman/Occupant fairness (never an unavoidable death).
3. Audio: every enemy has a distinct idle/alert/tell/strike/hurt/death sound with spatialisation, distance falloff and occlusion; whisper/hallucination fingerprints kept for private entities.
4. Evolution and depth: check shared/evolution.ts tiers and mutations are all reachable and feel different (data from test:balance: hp/damage/speed curve per floor, no dead zones or spikes), apex fights get phases and clear telegraphs, endless-floor scaling stays fair.
5. Hallucination rules: private hallucinated enemies must never deal real damage, never leak to non-owners, respect Scares Soft/Off (test:leak).
6. Performance: sprite/instance counts bounded, no per-frame allocation in monster animation, draw calls < 400.
Add measurable tests: archetype sim sweeps (stuck detection over N seeds/floors), telegraph-time minimums, TTK/damage-per-second budgets per tier.

## J. SECOND WIND NEEDS STAKES (owner feedback, top priority, ship in 0.11.0 or 0.11.1)
"If you get killed, the second stand should have stakes to it, not just a freebie." Redesign solo Second Wind as a LAST STAND with a real price, still fair and fun (never a soft-lock, never unavoidable death), Wren's tone (grounded, not mocking):
1. Costs (server-authoritative, deterministic, pause-safe, tested): (a) LOOT: half of the carried (unbanked) loot value spills as a recoverable crate at the spot where you fell (same crate system as wipes: enemies can't take it, but it is a risk to go back for); (b) NOISE: the stand-up is LOUD: a noise pulse that alerts hostiles within ~25 m (they converge: that is the danger), with a short telegraphed shock ring so it reads; (c) SCAR: for the rest of the run you carry a Scar (max HP -15%, stacks, shown in the HUD as a mark with a tooltip; cleared when you bank/extract successfully? decide: at extraction) so a second Last Stand on a later floor is weaker and costs more (escalating cost: floor-count-based; third stand impossible); (d) LAMP: battery dropped to ~25% and a flicker for a few seconds (light is your resource).
2. Benefit stays: stand at 35% HP (min lucidity rule), ~2.5 s protection (tick clock), one per floor, solo only (connected AND alive rule), no re-arm via resume (saved flag already exists).
3. UX: a 1.2 s dramatic beat (slow-mo respecting reducedMotion/Scares Off), a Wren line (soul hook, grounded: e.g. 'Get up. Count the exits. Move.'), a clear HUD explanation of what it cost (toast: 'LAST STAND: -half loot, noise, Scar I'), and a recap line. Tell the player BEFORE it can happen once: tutorial/help text explains Last Stand costs.
4. Balance: use test:balance + a sim to confirm solo survival rate stays reasonable (not a free win, not a death trap): record numbers in the changelog; make costs tunable constants in shared/constants.ts.
5. Tests: server/test/secondWindGameRoom.ts extended (cost applied once, crate spawns with half value and no duplication of value, noise pulse alerts hostiles, Scar persists/stacks/clears, resume keeps Scar, malformed saved Scar values sanitised, cannot trigger in party or while paused), leak test (crate and noise are shared effects but never reveal private info), e2e check of the HUD mark/toast at 390x844.

## K. 3D MONSTER PIPELINE (DONE in 0.12.0: see docs/monsters/MODELS.md 'In the client'; leftovers: LOD1 meshes, Whisperer wisp, Foreman beam quad, a real-device perf pass on a mid phone)
Add a GLB monster loader with sprite fallback: GLTFLoader from client/public/models/monsters/monster_<id>.glb, clips idle/walk/tell/strike/stagger/death/emerge mapped to the server tell/strike timings, instancing and draw-call budget (< 400), low-end phone fallback to sprites, hallucination tint, hit-flash and ground-shadow compatibility, dispose on floor swap, Scares/reduced-motion respect, a validator script (npx gltf-validator) and a sandbox turntable at 640 px dithered. Ship behind a quality setting. Do this only after the models exist.

## Depth wiring: where the build differs from the plan (ARSENAL_DEPTH_MENUS_PLAN section C)

- Elevator stops unlock by reaching floors 3/6/9/12 (career best floor), signed-in accounts only. There is no stop key.
- The deep shaft changes enemy counts, loot value and adds a cache. It does not make the floor longer.
- Survey-log pages are stored per device, not on the account.
- Set pieces: each arena has one boss with a named finisher per weapon class. The finishers have no arena props or animations yet.
- Weapon mods: one tier only; Steady Grip is not sold (no weapon has spread), Lucky Edge only for the revolver.

