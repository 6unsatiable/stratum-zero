# SOUL PLAN: giving STRATUM ZERO a heart (not committed; working doc)

Owner brief: stay horror, honour that the miner is a paranoid schizophrenic, make it feel good, super fun, scary, great for a party and for solo, everything meshing, "100x better".
Binding: `docs/OWNER_RULES.md` (Game pillars, Hard constraints, gates), `docs/ENEMIES.md` (fairness gates), `docs/AGENT_BRIEF.md` (token budget).

## 1. Diagnosis, pillars, tone bible

### Diagnosis
The systems are deep (lucidity bands, SplitReality private entities, Reality Check, clasp, dens/Occupant, Foreman, pacing director, 45 notes, procedural score) but they are all *mechanics speaking in a vacuum*. Three holes make it feel soulless. (1) **No voice**: the premise lives only in meters; nothing in the game speaks as the miner or as the world (hints.ts is one-shot tooltips, recap subs are three fixed strings, QUICK_CHAT is 11 static lines, the hub is a menu). (2) **No continuity**: nothing persists between runs (no dead squads, no memorial, no reason to say "that is where Dana died Friday"), and floors have no unforgettable place. (3) **Systems do not feed each other**: a lie costs nothing, a verified truth pays nothing, so the party never gets a shared story to retell. Fix: make *perception itself the loop* (be lied to, verify, pay in time, get rewarded for being right), give it one warm competent voice, and give every run a memory.

### Identity pillars (every feature must serve at least two)
1. **Doubt is the monster, not the miner.** Horror = not knowing what is real. Never "the protagonist is dangerous".
2. **Noticing is a strength.** The miner sees what others miss. Edge as well as burden.
3. **Trust is gameplay.** Reality Check, clasp, pings, roll call: verifying a friend is the best verb in the game.
4. **The mine remembers.** Dead squads, chalk, memos, echoes: persistence and place.
5. **Dread, then relief, then dread.** Gallows humour and held breaths make the next scare land.
6. **Party and solo from one rule set.** Solo gets the voice and the memory; party gets the contradictions.

### Tone bible (protagonist: WREN; squad members keep their own names)
1. Wren is the most observant person in the shaft. Voice: short, dry, procedural, fond of small facts. Fear is stated plainly, then managed ("Okay. Breathe. Count the exits.").
2. Doubt is about the WORLD, never self-hatred: "I think that door moved. Doors do not move. I will check anyway."
3. Banned in all player-facing text (enforced by a lint test, see A0): crazy, mad (as insult), psycho, insane, lunatic, nuts, schizo, deranged, "in your head", "not real" aimed at the person, any slur.
4. Never a voice that urges harm to self or others. Intrusive lines only imply ("Dana is behind you."), never command harm, never mock.
5. Two typefaces of thought: Wren's own lines are FIRST person, warm italic, bottom-left. Intrusive noticing lines are SECOND person, cold, thin, slightly detuned. Players learn to tell them apart; that skill is the game.
6. Coping rituals are real-feeling grounding (five things I can see, count the lamp ticks, name the squad aloud, touch the wall). They are mechanics-adjacent comfort, never played as a joke.
7. Hallucinations lie about the world, never force harm on a teammate (HUD health lies cost a wasted walk, never a harmful act).
8. Gallows humour comes from the foreman/dispatcher/crew-chalk voice, not from laughing at Wren's perception.
9. Truth pays: a verified real thing and a dissolved fake both reward the check. Being wrong is a cost of time, never shame.
10. Max 12 words on screen in play, 1 line, ~2.5 s, only in quiet moments (reuse the ENEMIES.md "never while" gates: hp<40%, downed, lucidity<20 for intrusive lines, damage within 8 s, Foreman/collapse<25%, within 20 s of a roar/ambush/blackout, hunting enemy within 20 m).
11. Scares setting: Full = everything. Soft = Wren and soothing lines only, intrusive lines dropped. Off = no intrusive or lying lines at all (Wren and radio flavour remain). Per player, client-side for text, server-side for lies.
12. Authority: anything only the owner may perceive (private voice, false radio, false chalk) travels only in the owner's private stream (`splitReality.entitiesFor` / private fx) and never reaches non-owners. Client-derived barks use only the local player's own state, so they are private by construction.
13. In the Settings > Scares copy and the first-run note, say plainly: "Wren hears and sees things others cannot. It is also why Wren notices what others miss."
14. Warmth rule for the look: the lamp is the only warm source; everything else cools toward teal and violet. Warmth = safety.

## 2. Top 24 ideas, ranked (impact / effort, deduped)

Lane key: G = Gemini (data, UI, audio, art, client visuals), C = Claude (server, protocol, sim, net). Rank = impact desc, then effort asc. Wave: A cheap and huge, B set pieces and co-op split-reality, C bold bets.

| # | id | idea | I | E | lane | wave |
|---|----|------|---|---|------|------|
| 1 | S01 | Wren inner voice (three registers) | 10 | 5 | G+C(hook) | A |
| 2 | S02 | Truth Dividend: every verification pays | 9 | 4 | C | A |
| 3 | S03 | Two Rooms reality-split set piece | 10 | 7 | C+G | B |
| 4 | S04 | Memorial Wall + persistent Echoes of dead squads | 9 | 5 | C+G | B |
| 5 | S05 | Dispatch radio (calm voice, curdles on deep floors) | 9 | 6 | G+C(event) | A (honest) / B (lies) |
| 6 | S06 | Roll Call + Extra Miner + False Exit | 9 | 6 | C+G | B |
| 7 | S07 | The Tell: learnable real-vs-imagined fingerprint (+ gentle perception distortion) | 9 | 5 | G | A |
| 8 | S08 | Edge (Notice sense) + Spotter/Witness roles + "Say what you see" | 9 | 6 | C+G | B |
| 9 | S09 | Wall text: posters, memos, graffiti, private apophenia notes | 8 | 3 | G | A |
| 10 | S10 | Recap epitaphs + Wren's Ground Truth notebook | 8 | 3 | G | A |
| 11 | S11 | Held Breath: authored relief beats, pacing v2 | 8 | 5 | C | A |
| 12 | S12 | Mine-as-organism: distant events, the Settling | 8 | 4 | G | A |
| 13 | S13 | Floor landmarks + scene vignettes (one unforgettable thing per theme) | 8 | 5 | G+C(placement) | B |
| 14 | S14 | Voices that lie: private false radio/voice, delay echo, radio filter | 9 | 7 | C+G | B |
| 15 | S15 | Squad banter by trait + check-in presets | 8 | 6 | G+C(trait events) | B |
| 16 | S16 | Pickup/extract juice, near-miss slow moment | 7 | 4 | G | A |
| 17 | S17 | Biome dither identity + warm-lamp/cold-world grading | 8 | 5 | G | A |
| 18 | S18 | Audio identity: hummed motif, breath, footstep gear layer | 8 | 4 | G | A |
| 19 | S19 | Microcopy pass + co-op pause "someone stopped for you" + shift log | 7 | 3 | G+C(pausedBy) | A |
| 20 | S20 | Loading/brief tips that teach and set mood | 6 | 2 | G | A |
| 21 | S21 | Wall-chalk social layer (Safe/Danger/Verified/Question) | 8 | 6 | C+G | C |
| 22 | S22 | Dread Card + mutator rewrite as story hooks | 8 | 5 | G+C | C |
| 23 | S23 | Collapse chase + Last Lamp lights-out | 8 | 6 | C+G | C |
| 24 | S24 | Living hub (Cinder Hour lamps), secrets and run-spanning easter eggs, hold-breath verb | 7 | 5 | G+C | C |

### Idea cards (what / paths / dependencies)
- **S01 Wren voice.** Subtitle line system in three registers by lucidity band: CLEAR >70 (rituals, competence), SHAKY 40-70 (double-checking as method), FRAYED <40 (cold second-person intrusive noticing, followed 50% of the time by a warm first-person grounding line 6 s later). Seeded, cooldown 40-70 s, no repeats per run, ~25 lines per register plus event barks (pickup, kill, near-miss, lift, low lamp). Paths: `shared/barks.ts` (data), `client/src/game/innerVoice.ts`, subtitle el in `client/src/ui/hud.ts`, `shared/soulEvents.ts` (event types). Deps: A0 hook.
- **S02 Truth Dividend.** Reality Check that dissolves a fake: "Grounded" (2 s faster stamina/lamp regen) + Wren line. Check that confirms a real threat/ping: mark it for the squad 8 s ("Verified"). Clasp stays strongest verb; verified teammate pip gets a handprint glow. 40 s per-pair cooldown stays. New superlative "The Anchor". Paths: `server/systems/splitReality.ts`, `server/rooms/GameRoom.ts`, `shared/protocol.ts` (fx `grounded`/`verified`), `server/systems/runMeta.ts`. Deps: none.
- **S03 Two Rooms.** Floor 4+ scripted event: two players see the same cell as different rooms (collapsed tunnel vs open hall) via private fake geometry, visual-only first. Resolve by talking, Reality Check (reveals truth ~3 s) or clasp (both see true layout). A false door only bumps, never harms. Paths: `server/systems/splitReality.ts`, `server/systems/director.ts`, `shared/protocol.ts`, `client/src/world/featureVisuals.ts`, `server/test/leak.ts`. Deps: A0, S02 helps. Solo variant: contradicts Wren's own earlier notebook line.
- **S04 Memorial + Echoes.** Hub wall of brass plates from career history; on later descents the floor you died on holds a posed corpse with lit lamp, a recoverable Last Pack, a wall note in their name, chalk silhouettes pointing at what killed them (honest tells). Cap 1-2 per run. Paths: `shared/echoes.ts` (data), `server/accounts/roomHooks.ts`, `server/systems/floorState.ts`, `client/src/game/hubScene.ts`, `client/src/ui/hubPanels.ts`, `client/src/world/featureVisuals.ts`. Deps: accounts career store, S09 note style.
- **S05 Dispatch.** Calm corporate radio voice in bracketed subtitle with procedural crackle bed. Honest events first (hub, floor start, collapse 25/50/75, Foreman roar, extract, wipe-near). Deep floors 9+ it miscounts the squad; the private-to-one-player variant belongs to S14. Paths: `shared/dispatchLines.ts`, `client/src/audio/sfx.ts` (crackle), `client/src/ui/hud.ts`, `server/systems/director.ts` (one `radio` event id, broadcast). Deps: A0.
- **S06 Roll Call / Extra Miner / False Exit.** Pre-lift 6 s roll call showing pips; "Count: four. You came down with three." A Borrowed Face mimic can make the count wrong; 5 s grace to find the extra via clasp/check. False Exit: green-lit dead-end lift real to one player, rubble to others; calling it out earns a cache. Extra Miner strikes only an isolated player after a 5 s tell. Paths: `server/rooms/GameRoom.ts` (leave_pending), `server/systems/enemyAI.ts`, `server/systems/director.ts`, `shared/protocol.ts`, `client/src/ui/hud.ts`. Deps: mimic AI, S02.
- **S07 The Tell.** Every hallucination sound gets a consistent artifact (dry, 40 ms pre-echo, pan that barely moves with head turns) and a silent visual tell (no lamp shadow, 1 px dither shimmer). Reality Check "tunes" the world sharper with a fork tone. Codex entry "The mine lies, but not well" after N checks. Peripheral-only distortion, slow, honouring reducedShake/reducedFlicker. Paths: `client/src/engine/audio.ts` (playHallucination), `client/src/audio/dsp.ts`, `client/src/world/entityVisuals.ts`, `client/src/fx/atmosphere.ts`, `client/src/ui/journalUi.ts`. Deps: none (client-only).
- **S08 Edge.** Fractured band grants real enemies a faint outline/audio halo 2-3 s early, while the same band adds false cues. Elevator panel shows "You see: steady / edge" per player; "Say what you see" quick-chat sends last 3 sightings as a typed ping. Paths: `server/systems/lucidity.ts` (owner-only early-detect), `server/systems/splitReality.ts`, `shared/protocol.ts` (self.edge), `shared/chatPresets.ts` (append-only), `client/src/ui/chatWheel.ts`, `client/src/ui/hud.ts`. Deps: A0, S07.
- **S09 Wall text.** Grow notes from ~45 to ~120; add client-drawn poster/memo/graffiti decals (cosmetic, deterministic from floor seed, identical for all players); 4-6 "private apophenia" notes (LEAVE vs LEARN) delivered via the existing fake-crate private path in Wave B. Paths: `shared/notes.ts`, `shared/memos.ts`, `client/src/world/meshBuilder.ts`, `client/src/world/textures.ts`, `client/src/ui/journalUi.ts`. Deps: none for decals.
- **S10 Epitaphs + notebook.** ~60 recap lines keyed to cause (killId, lucidity zero, fall, Foreman, collapse timer, abandoned teammate, extract solo/squad), plus a "what you noticed" stat that frames perception as strength; notebook that retroactively credits hallucinations that turned out TRUE. Paths: `shared/epitaphs.ts`, `client/src/ui/recap.ts`, `client/src/game/runTracker.ts`, `client/src/game/journal.ts`. Deps: none.
- **S11 Held Breath.** After every peak guarantee 20-30 s: steady lights, lamp-hum, loot on the path, Wren exhales; Director swells again on a visible tell. Limits: no more than 90 s without a decision, 120 s without a sound cue. Paths: `server/systems/pacing.ts`, `server/systems/director.ts`, `shared/horror.ts`, `shared/pacingCurve.ts`, `client/src/audio/music.ts` (lull layer). Deps: none.
- **S12 Mine-as-organism.** Shared-reality distant events per biome (lift clank, pit pony, timber shift, 3-1-3 tapping, a muffled shout) and one "Settling" per floor (6 s groan, lamps sag, silence after). Paths: `client/src/engine/audio.ts`, `client/src/audio/music.ts`, `client/src/audio/sfx.ts`. Deps: client-only, deterministic from floor seed so a party hears the same moment.
- **S13 Landmarks + vignettes.** Drowned: half-submerged cage lift with knocking from below. Rust Gallery: helmets on pegs, one warm. Bone Cellar: ossuary arch with last squad's names. Crimson Vein: ore pulsing with lucidity. Hall of Static: CRTs showing this room 4 s ahead. Plus 12 small vignettes (five bowls, one steaming; calendar with Tuesday circled 31 times; locker marked DO NOT OPEN, I AM IN HERE; off-hook payphone saying your name). Paths: `shared/features.ts`, `shared/vignettes.ts`, `shared/props.ts`, `client/src/world/featureVisuals.ts`, `client/src/audio/music.ts`.
- **S14 Voices that lie.** Server-driven owner-only voice line that is a plausible lie ("Dobbs? Over here." from a direction where nobody is; false Dispatch "Elevator is ready"), always resolvable by check/ping/chat, resolution pays lucidity + "Caught it" pip. Radio filter chain on quick-chat audio; delay echo of last teammate preset (owner-only, sad not menacing). Paths: `server/systems/splitReality.ts` (PrivateVoice kind), `server/systems/lucidity.ts`, `server/systems/director.ts`, `shared/protocol.ts`, `shared/dispatchLines.ts`, `client/src/engine/audio.ts`, `server/test/leak.ts`. Deps: S05, S07.
- **S15 Banter.** Trait-by-event ambient lines above heads when 2+ teammates within 8 m and quiet (90 s cooldown); solo gets a remembered crew voice (Marl, Pask, Vane) in the same slots. Paths: `shared/banter.ts`, `client/src/game/chat.ts`, `client/src/game/traitProgress.ts`, `shared/chatPresets.ts` (append "Everyone say your name", "Count heads", "I am steady, ask me"). Deps: A0 events.
- **S16 Juice.** Value-scaled pickup chime + 60 ms lamp brighten; extract ritual with warm colour bleed and typewriter tally; 250 ms near-miss slow with inhale then heartbeat catch-up. Paths: `client/src/fx/juice.ts`, `client/src/fx/feedback.ts`, `client/src/audio/sfx.ts`, `client/src/ui/recap.ts`. Deps: none.
- **S17 Look.** Biome dither kernel and pixel scale per theme; lamp warm / world cool grade; dust in beam; title logo as dither-melting strata. Paths: `client/src/fx/biomePalettes.ts`, `client/src/engine/renderer.ts`, `client/src/fx/atmosphere.ts`, `client/src/fx/quality.ts`, `client/src/ui/title.ts`. Deps: mobile perf gate (`test:e2e:perf`).
- **S18 Audio identity.** Wren's hummed 4-note motif (menu, hub, lift, extraction), in tune at high lucidity, a half-step off when low (second voice a third above is owner-only and asks questions, never commands); breath tied to stamina/lucidity; per-biome gear layer (lamp chain tick, pick-handle knock). Co-op clasp briefly harmonises both hums. Paths: `client/src/audio/music.ts`, `client/src/audio/sfx.ts`, `client/src/audio/jolt.ts`. Deps: none.
- **S19 Microcopy + pause + shift log.** Warm UI strings ("Go down", "Connection lost. They are still down there. Retry?"), co-op pause caption naming who paused (RoomPause already freezes the room; add `pausedBy` to the broadcast), first-run-of-day shift log from runTracker ("Last shift: Floor 7. Lost Dobbs. Kept the lamp."). Paths: `shared/microcopy.ts`, `client/src/ui/{screens,overlays,netUi,settingsUi,hubPanels}.ts`, `server/systems/roomPause.ts`, `shared/protocol.ts`. Deps: verify pause-for-everyone is truly room-wide first (see A4).
- **S20 Tips.** ~70 in-character tips, weighted by unseen hint ids, solo and party sets. Paths: `shared/tips.ts`, `client/src/ui/screens.ts`, `client/src/ui/hubPanels.ts`, `client/src/game/hints.ts`.
- **S21 Chalk social.** Real squad chalk marks (Safe/Danger/Verified/Question) visible to all; private fake chalk mimics them; Reality Check works on chalk; best chalk wall screenshot on recap. Paths: `server/systems/splitReality.ts`, `shared/protocol.ts` (chalk_note exists), `client/src/world`, `client/src/ui/recap.ts`.
- **S22 Cards as story hooks.** Rewrite CARDS/mutators in Wren's voice with trust-tied effects ("Two of Dobbs", "Wren's List"); vote screen shows who wants it. Paths: `shared/constants.ts`, `shared/mutators.ts`, `client/src/ui/cards.ts`, `server/rooms/GameRoom.ts`.
- **S23 Collapse chase + Last Lamp.** Below 20% collapse lamps pop in sequence behind the squad, pre-armed cave-ins on the escape route; one-off all-lamps-out navigated by voice, pings, chalk glow, private false light for fractured players that Reality Check dissolves. Paths: `server/systems/director.ts`, `floorState.ts`, `midrun.ts`, `client/src/fx/atmosphere.ts`.
- **S24 Living hub + secrets.** Lamp board of fallen/living, radio that replays recovered logs, notebook desk, pre-descent squad-count ritual mirroring Roll Call; secrets (step-count stair 214 down/217 up, matching chalk glyph keys, relic "The Forty-First Lamp", achievements Count Twice / Trust Fall / It Was Real); hold-breath stealth verb. Paths: `client/src/game/hubScene.ts`, `client/src/ui/hubPanels.ts`, `shared/achievements.ts`, `shared/notes.ts`.

## 3. Waves

- **Wave A (ship in days; feel change is immediate):** A0 hook, then in parallel A1 Wren voice (S01), A2 Wall text (S09), A3 Epitaphs and notebook (S10), A4 Microcopy, pause, tips (S19, S20), A5 Audio identity + Tell + organism (S18, S07, S12), A6 Look and juice (S17, S16), A7 Dispatch honest (S05), A8 Truth Dividend (S02, Claude), A9 Held Breath (S11, Claude).
- **Wave B (set pieces, co-op split reality):** B1 Echoes + Memorial (S04), B2 Two Rooms (S03), B3 Roll Call / Extra Miner / False Exit (S06), B4 Edge + roles (S08), B5 Voices that lie + Dispatch lies (S14), B6 Landmarks + vignettes (S13), B7 Banter (S15).
- **Wave C (bold bets):** S21 chalk social, S22 cards, S23 collapse chase + Last Lamp, S24 living hub + secrets. Only start after Wave A/B playtests show the voice and verification loop landing.

Global rules for every package: grep before read; fast loop `npm run test:quick`; before push `typecheck`, `build`, `test:quick`, `npm test`, plus `test:leak` for anything touching private streams and `test:e2e:perf` for visuals/audio; version bump + CHANGELOG + `npm run changelog`; own branch (`gemini/<topic>`, Claude on its own); never touch the other lane's files; no secrets.

## 4. Execution packages (Wave A and B)

### Ownership map (file-disjoint)
| Owner | Owns (exclusive) |
|---|---|
| **Claude** | `server/**`, `shared/protocol.ts`, `shared/horror.ts`, `shared/pacingCurve.ts`, `shared/chatPresets.ts` (append-only), `shared/soulEvents.ts`, `client/src/net/wsClient.ts`, `client/src/game/game.ts`, `client/src/game/shell.ts`, `client/src/game/runTracker.ts`, `client/src/game/traitProgress.ts` |
| **Gemini** | `shared/{barks,memos,notes,epitaphs,tips,microcopy,dispatchLines,vignettes,banter,echoes}.ts` and their `*.test.ts`, `client/src/audio/**`, `client/src/engine/audio.ts`, `client/src/fx/**`, `client/src/world/**`, `client/src/ui/**`, `client/src/game/{innerVoice,journal,hubScene,hints,chat,lore}.ts` |
| **Contract** | Claude defines types in `shared/soulEvents.ts` first (A0). Gemini consumes them. If Gemini needs a new event or field it appends a request line to `docs/COMMS.md`; it never edits Claude files. If Claude needs a UI element it asks the same way. |

### A0 (Claude, first, about 1 hour): the soul hook [DONE 0.9.0]
Create `shared/soulEvents.ts`: `type SoulEvent` union and `SoulCtx` (lucidity 0-100, band, scare level, quiet boolean, floor, theme, soloOrParty, nearbyTeammates). Events: `floor_start`, `pickup{rarity}`, `kill`, `near_miss`, `check_clear`, `check_real`, `check_dissolved`, `clasp`, `lift_open`, `lift_close`, `lamp_low`, `collapse{pct}`, `foreman_roar`, `blackout`, `settling`, `paused{by}`, `resumed`, `run_end{cause}`, `teammate_down`, `radio{id}`. In `client/src/game/game.ts` add one `soul.emit(ev)` call at each existing site (no new behaviour) and a pure `quiet(ctx)` that implements the ENEMIES.md "never while" gates from local snapshot state. Server: `director.ts` emits a broadcast `radio` fx with a line id (honest events only); `roomPause.ts` includes `pausedBy` in the pause broadcast.
Acceptance: typecheck passes; a unit test for `quiet()` covers each gate; `test:leak` unchanged and green; no new network traffic except `radio` and `pausedBy`; protocol change mirrored in `client/src/net/wsClient.ts`.
Also (Gemini, same hour, own file): `shared/soulCopy.test.ts` lint, runs in `npm run test -w shared`. Checks over every exported copy table: unique ids; word count <= 12 for barks/radio, <= 30 for notes/memos; banned-word regex from the tone bible (case-insensitive, word boundary); each Wren register has >= 20 lines; every intrusive line is tagged `reg:"intrusive"` and second person; no line contains "you are (crazy|mad|sick)".

### A1 Wren voice (Gemini; Claude supplies A0 only)
- **Create** `shared/barks.ts`, `client/src/game/innerVoice.ts` (subscribes to soul events, picks by band using a seeded RNG from floor seed + player id, enforces cooldown 40-70 s, no repeat per run, queue max 1, drop if not `quiet`), CSS in `client/src/ui/ui.css` (italic bottom-left for Wren, thin cold for intrusive, `aria-live=polite`, honours reducedMotion). Soft pen-scratch sfx in `client/src/audio/sfx.ts`.
- **Behaviour:** Scares Off drops `intrusive` and `lie` lines; Soft keeps `wren` and `soothe` only; Full keeps all. Intrusive line triggers a 6 s delayed grounding line 50% of the time (`after:"ground"`).
- **Sample copy** (`shared/barks.ts`, shape `{ id, reg: "clear"|"shaky"|"frayed"|"event", voice: "wren"|"intrusive"|"ground", ev?: SoulEvent["t"], text }`):
  - clear: "Lamp. Pick. Water. Exits. Squad. Good." / "Three bolts in this prop. Count them again later." / "Quiet down here is not empty. Quiet is data." / "Somebody's boots on the left. Mine are on the right. Fine." / "Okay. Breathe. Count the exits."
  - shaky: "That was not there before. Or I did not look. Look again." / "Ask Dobbs if he sees it. Asking is the job." / "I think that door moved. Doors do not move. I will check anyway." / "My eyes catch everything. Pick one thing. Pick the floor."
  - frayed (intrusive): "The wall is listening. You have always noticed that." / "Count them. There are more now." / "Dana is behind you."
  - ground: "Five things I can see. Lamp. Pick. Chalk. Boots. Dobbs." / "Not real. I checked. I am allowed to check."
  - events: pickup "Heavier than it looks. Good." / lift_open "Count heads. Then count again." / lamp_low "Lamp low. Breathe." / check_dissolved "Not real. Thank you for checking." / check_real "That one stays. Real is allowed to be scary." / near_miss "Still here. Still counting." / teammate_down "Dobbs. Hold on. I am coming."
- **Acceptance:** lint test green; unit test of `innerVoice.pick()` proves cooldown, no repeat, gate respect, Off/Soft filtering; Playwright screenshot shows one line at 390x844 and 1280x720 not overlapping hotbar or hint bar; line never appears during a chase (scripted test with enemy within 20 m); owner-only (no network messages added).

### A2 Wall text (Gemini)
- **Create** `shared/memos.ts` (`{id, kind: "poster"|"memo"|"graffiti"|"tally"|"own_hand", biome?: Theme, minFloor?, text}`); append ~75 notes to `shared/notes.ts` keeping `need`/`minFloor` rules and `pickNotes` signature. **Create** client-only decal draw in `client/src/world/meshBuilder.ts` + canvas textures in `client/src/world/textures.ts`: 1-3 decals per room chosen deterministically from floor seed; never on walkable tiles or hazard faces; identical for every player (cosmetic, no gameplay, no authority change).
- **Sample copy:** poster "WHO IS YOUR BUDDY TODAY? (If you cannot say, go back up.)" / "IF IT FOLLOWS YOU, IT IS NOT YOUR FRIEND. IF IT FOLLOWS EVERYONE, RUN." / "RESILIENCE IS A CHOICE. SO IS THE EXIT." / memo "Re: Room 4B. Please stop referring to it as 4B. Thank you, Management." / flooded "The water is not deeper. You are shorter." / own_hand (neat block caps) "DAY 3. LOGGED 14 ODD THINGS. 11 TURNED OUT TO BE ODD." / "LAMP OIL: 3. PICKS: 1. DOBBS: PRESENT. GOOD." / deep floors thin: "STILL COUNTING." / "FOUR." / "FIVE?"
- **Acceptance:** lint green; `shared/levelGen.test.ts` and `test:quick` unaffected; a screenshot per theme shows readable decals without z-fighting; `test:e2e:perf` frame time within 5% of baseline on the phone profile; note count in journal UI renders without overflow.

### A3 Epitaphs and notebook (Gemini)
- **Create** `shared/epitaphs.ts` (`{id, cause: "foreman"|"gas"|"fall"|"collapse"|"hounds"|"lucidity"|"abandoned"|"squad_wipe"|"extract_solo"|"extract_squad"|"generic", mode?: "solo"|"squad", text}`) with ~60 lines; replace the fixed `rsub` in `client/src/ui/recap.ts` with a seeded picker by `killId`/cause/mode; add "You spotted 7 of 9 fakes. Eyes like that are rare." from `runTracker` counters Claude exposes in A8 (`fakesSpotted`, `fakesTotal`); `client/src/game/journal.ts` gets a "Ground Truth" tab with lines credited retroactively ("I wrote that the hum was wrong. It was.").
- **Sample copy:** foreman "Garrick signs your card. He always signs it." / gas "The canary had more sense and less company." / lucidity "Dispatch: loss of orientation. The mine took your map; it did not take your name." / squad_wipe "Four of you went in. The mine counts four." / extract_solo "One lamp up, one lamp down. You did the arithmetic." / abandoned "Marl would have said: you went back, so he did too."
- **Acceptance:** lint green; unit test covers each cause returns a non-empty line and never the same line twice in a row; recap screenshot desktop + phone; no line implies contempt for the player.

### A4 Microcopy, pause, tips (Gemini + Claude `pausedBy` already in A0)
- **Create** `shared/microcopy.ts` (keyed strings), `shared/tips.ts` (~70 tips tagged `solo|party|any`, `teaches?: hintId`). Wire into `client/src/ui/{screens,overlays,netUi,settingsUi,hubPanels}.ts`. Pause overlay shows "Marta stopped. Breathe. The mine waits." plus per-player Ready. Loading/lift screen shows one tip, weighted away from `prefs.hintSeen` ids.
- **Claude verifies (first):** pause-for-everyone is truly room-wide in `RoomPause` (owner request); add an e2e step to `e2e/pause.mjs` with two clients proving both freeze and the caption names the pauser.
- **Sample copy:** "Go down" / "Go back up" / "Connection lost. They are still down there. Retry?" / "The mine waits. You do not have to." / "Someone stopped for you." / tips: "Put your back to a wall to hear more of the room." / "Your lamp is a decision." / "Two lamps beat a Grinner." / "Asking for a Reality Check costs nothing." / "Count heads when the lift opens, and again when it closes." / "Your friend sees what you cannot. Believe them first, argue second."
- **Acceptance:** lint green; `npm run test:e2e:pause` green with two clients; every changed string visible in a screenshot at both phone orientations without truncation.

### A5 Audio identity, Tell, organism (Gemini) [DONE 0.9.0: motif, fingerprint, fork, groan, gear tick wired]
- Edit only `client/src/audio/*`, `client/src/engine/audio.ts`, `client/src/world/entityVisuals.ts`.
- **S18:** hummed 4-note motif generator (breathy sine + noise) played in menu, hub, lift, extraction; detune by lucidity band; breath loop tied to stamina; per-biome gear tick at low volume. **S07:** `playHallucination` adds the fingerprint (dry, 40 ms pre-echo, pan locked within a few degrees) and entity visuals omit lamp shadow for private entities; Reality Check plays a tuning-fork tone (owner local). **S12:** seeded shared world events and the Settling (6 s groan, lamps sag via atmosphere light scale).
- **Acceptance:** `npm run test:audio` and `music.test.ts` green; fingerprint documented in `docs/AUDIO.md` (two lines); no new audio file assets (procedural only); hallucination audio still never sent over the wire (`test:leak`); a party-seed test shows both clients schedule the identical organism event times; reducedFlicker/reducedShake respected.

### A6 Look and juice (Gemini)
- Edit only `client/src/fx/**`, `client/src/engine/renderer.ts`, `client/src/ui/title.ts`. Per-biome dither kernel and scale, warm-lamp/cool-world grade, extract colour bleed, value-scaled pickup chime, near-miss slow (250 ms to 0.4, skip if reducedMotion).
- **Acceptance:** `test:e2e:perf` and `test:e2e:juice` green; screenshots per theme (6) desktop + phone; no full-screen flash; Photosensitivity setting still disables flashes; quality tier "low" keeps cost flat.

### A7 Dispatch, honest (Gemini data/audio/UI; Claude emits events in A0)
- **Create** `shared/dispatchLines.ts` (`{id, ev, floorMin?, text}`), crackle bed in `client/src/audio/sfx.ts`, bracketed subtitle in the same line slot as Wren (Dispatch never overlaps Wren: Dispatch wins, Wren waits).
- **Sample copy:** hub "Dispatch to crew. Lamp oil is a privilege. Return with it." / floor_start "Floor 4. Seepage active. Try not to be seepage." / collapse_50 "Structural advisory: the mine is, ah, reconsidering." / foreman_roar "Garrick has left the building. Please do not follow." / extract "Lift four, loaded. Count them." Deep floors reserved for B5.
- **Acceptance:** lint green; every `ev` id in the data has a server or client emit site (a test greps the ids against `soulEvents.ts`); never plays in the ENEMIES.md blocked windows.

### A8 Truth Dividend (Claude) [DONE 0.9.0]
- `server/systems/splitReality.ts` realityCheck outcomes: `dissolved` grants Grounded (+regen 2 s) fx `grounded`; `real` marks the threat 8 s for the squad fx `verified`; clasp pip handprint flag in snapshot; 40 s pair cooldown unchanged; `server/systems/runMeta.ts` adds superlative "The Anchor" and counters `fakesSpotted/fakesTotal`, exposed to `runTracker`.
- **Acceptance:** new server tests for each outcome, cooldown, and that `grounded`/`verified` fx never mention private entity ids to non-owners; `test:leak` green; `test:balance` shows no meaningful lucidity or time-to-extract shift (> 5%) from baseline; wsClient updated.

### A9 Held Breath (Claude) [DONE 0.9.0]
- `server/systems/pacing.ts` + `director.ts`: after a peak, force a 20-30 s lull (`lull` event exists), place a small loot cache on the path, emit `held_breath` soul event so audio and Wren react, block new swells until the visible tell (lamp tick, draught). Co-op: one squad-wide lull timer; solo identical.
- **Acceptance:** pacing unit test asserts max 90 s without a decision and 120 s without a cue over 20 seeded 10-minute sims; Occupant/ambush gates unchanged; `test:balance` unaffected; bot test green.

### B1 Echoes of dead squads + Memorial (Claude server, Gemini visuals)
- **Claude:** `shared/echoes.ts` types only (data tables go to Gemini's `shared/echoVoice.ts`); in `server/accounts/roomHooks.ts` persist last N deaths (floor, killer archetype, names, timestamp, top item) in the account store; `server/systems/floorState.ts` places at most 1-2 `echo` features on the matching floor depth, never in hazard zones, never within 14 m of spawn; Last Pack is a recoverable crate with real loot value capped to avoid exploits; echo is real shared reality (not private). Deaths older than 14 days expire.
- **Gemini:** corpse pose and lit-lamp mesh in `client/src/world/featureVisuals.ts`, chalk silhouettes, memorial wall of brass plates in `client/src/game/hubScene.ts` + `client/src/ui/hubPanels.ts`, text in `shared/echoVoice.ts`.
- **Sample copy:** plate "DANA K. FLOOR 6. HOUNDS. SHE WAS THE ONE WHO COUNTED." / echo note "Left the lamp lit. Take the pack. Mind the east door." / silhouette arrow + "WHAT GOT ME".
- **Acceptance:** accounts test covers persistence and expiry; leak test covers that echo data contains no other player's private info (names only for same party history); economy test (`test:balance`) caps Last Pack value; screenshot of hub wall and floor echo.

### B2 Two Rooms (Claude server; Gemini fake-geometry visuals)
- **Claude:** `director.ts` schedules the event on floors >= 4 only when 2+ players present, both lucidity >= 30, none in a blocked window, once per run; `splitReality.ts` sends per-viewer fake geometry (collapsed tunnel for A, open hall for B) strictly in each viewer's private stream; collision stays truth; walking into a false door just bumps; Reality Check resolves for the checker in ~3 s; clasp resolves both. Scares Off players are excluded from the event.
- **Gemini:** rubble/hall facades in `client/src/world/featureVisuals.ts` using the existing fake-crate private render path, dissolve shader/fade, Wren lines in `shared/barks.ts` ("There is no door. Is there a door?"), banter lines for both players.
- **Acceptance:** `server/test/leak.ts` extended: geometry fx for A never appears in B's stream; no gameplay-affecting divergence (movement test proves same collision); solo variant triggers a Wren line instead; both resolve paths tested; event cannot fire within 20 s of roar/ambush/blackout.

### B3 Roll Call, Extra Miner, False Exit (Claude server, Gemini UI/audio)
- **Claude:** at `leave_pending`, run 6 s Roll Call; Borrowed Face card or mimic may add a phantom pip (server-side truth; pip is real shared info shown to all, resolution via clasp/check marks the extra); 5 s grace; Extra Miner strikes only an isolated player after a 5 s tell and can be killed or avoided; False Exit private lift feature (owner-only) bumps only; superlatives "Saw It First", "Trusted The Wrong One".
- **Gemini:** roll-call overlay in `client/src/ui/hud.ts`, lift hum warm/wrong audio, testimony line copy in `shared/epitaphs.ts`.
- **Sample copy:** "Count: four. You came down with three." / "The lift hums warm. Everyone is here." / "Sam checked the same wall nine times."
- **Acceptance:** server test: an Extra Miner never attacks a player with a teammate within 10 m, never lowers HP below a safe floor per the Occupant contract, never when any player in range is under the ENEMIES.md gates; bot test green; e2e with 3 clients covers roll call.

### B4 Edge and roles (Claude + Gemini)
- **Claude:** fractured band gives owner-only early-detect markers (real entities 2-3 s earlier, server computes, owner-only fx); extra false cues bounded to cost-of-time; `self.edge` in snapshot; append quick-chat presets (append-only): "I see one", "Are you seeing this?", "I am steady, ask me"; typed ping "Say what you see".
- **Gemini:** halo audio and outline shader, elevator panel "You see: steady / edge", HUD copy.
- **Acceptance:** leak test; time-to-extract not reduced > 5% in `test:balance`; chat preset list only appended; screenshots for panel.

### B5 Voices that lie (Claude + Gemini)
- **Claude:** `PrivateVoice` kind in `splitReality.ts`, gated by lucidity band 40-70, Scares Full only (Soft: soothing-only variants, Off: none), cooldown 150 s per player, never in blocked windows; always resolvable; resolution pays +lucidity and "Caught it" pip; never forces movement or harm. Deep-floor Dispatch miscount (floor 9+) as broadcast event: honest broadcast with wrong count only when truth is checkable.
- **Gemini:** lines in `shared/dispatchLines.ts` (`lie:true` flag) and `shared/barks.ts`, positional fake voice using existing `reverse_voice` cue, radio filter on quick-chat audio.
- **Sample copy:** "Elevator is ready. Floor five. Go." (false) / "Dobbs? Over here." (from empty direction) / "Four of you. Copy, four." (three alive) / true chirp: two-tone for real teammate transmissions.
- **Acceptance:** leak test; lint requires each `lie` line to carry a `resolveHint`; no line contains commands to harm; Off player receives zero lie fx in a scripted run.

### B6 Landmarks and vignettes (Gemini, Claude placement)
- **Gemini:** `shared/vignettes.ts`, new feature visuals and audio beds per theme (listed in S13). **Claude:** placement in `server/systems/floorState.ts` (one landmark per theme per floor, reachable, not blocking paths, deterministic from seed), interact text hooks.
- **Acceptance:** `shared/features.test.ts` and `levelGen.test.ts` green; every landmark reachable (path test); walkability matches visuals (the owner's walk-through-objects rule: solid-looking objects block, non-solid are visually flat); screenshots per theme.

### B7 Banter (Gemini, Claude trait events)
- **Create** `shared/banter.ts` trait x event tables (~80 lines); Claude exposes `trait` and `nearbyTeammates` in `SoulCtx`. Proximity 8 m, 90 s cooldown, only when quiet; solo mode substitutes remembered crew voices.
- **Sample copy:** hoarder "Mine. Ours. Mine." / supporter "You alright? Point at it." / after clean check "Told you. Boring is good." / low squad lucidity "Everyone say your name. Go."
- **Acceptance:** lint green; unit test: banter never fires solo with names of absent teammates; never during blocked windows.

## 5. Solo vs party matrix

| Feature | Solo | Party (2-4) | Notes |
|---|---|---|---|
| S01 Wren voice | Full voice, grounding rituals | Same plus ritual cues to verify "Dobbs" | Client-derived, private by construction |
| S02 Truth Dividend | Check pays Grounded, notebook credit | Plus squad-wide Verified mark and Anchor superlative | Same server rule |
| S03 Two Rooms | Contradicts Wren's earlier notebook line | Two players disagree about a room | Visual only, collision is truth |
| S04 Echoes | Meet your own past self | "That is where Dana died Friday" | Account-based, works both |
| S05 Dispatch | Lone calm voice | Same plus owner-only variants in B5 | Broadcast honest lines only |
| S06 Roll Call | Count yourself, mimic still possible | Core comedy and tension | Solo: false exit and Extra Miner still apply |
| S07 Tell | Learn by checking | Ask "did you hear that knock?" | Client-only |
| S08 Edge | Wren is witness and spotter | Roles split, "say what you see" | Solo drops chat preset |
| S09-S10 Text, epitaphs | Full | Full plus squad testimony | Data only |
| S11 Held Breath | Lull then swell | Lull syncs, people talk | Same timer, squad-wide |
| S12 Organism | Full | Same events for all (shared reality) | Seeded |
| S13 Landmarks | Full | Full | Placement deterministic |
| S14 Voices that lie | Resolved by check or notebook | "I heard X, did you?" | Needs 2+ for ping resolution but solo has check |
| S15 Banter | Crew memory voices | Trait banter | Different tables, same slot |
| S16-S18 Juice, look, audio | Full | Clasp harmony in co-op | Mobile perf gated |
| S19-S20 Microcopy, tips | Solo set | Party set | Tip pool tagged |

## 6. Order of play (suggested)
Hour 0: A0 (Claude) + lint test (Gemini). Day 1: A1, A2, A3 (Gemini) alongside A8, A9 (Claude). Day 2: A4-A7, playtest with two clients, adjust cooldowns. Then Wave B in the order B2, B1, B3, B5, B4, B6, B7, each preceded by a Playwright playtest of the previous wave.
Success check after Wave A: a new player in 3 minutes hears Wren speak, reads one funny-grim memo, gets one verified-truth reward, and a party hears the same distant event at the same moment.
