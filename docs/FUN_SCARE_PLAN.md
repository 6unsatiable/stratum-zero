# Fun & Fear Implementation Plan (4 parallel workstreams)

# Merged implementation plan: 54 items into 4 disjoint workstreams

## 0. Ground rules (read first)

**File ownership is exclusive.** A workstream may only edit files in its own list. If it needs a change elsewhere, it calls an API the owner exposes or follows the handoff table in section 6. Where a file is "hot", the owner is named so nobody else edits it.

**shared/protocol.ts is owned by D.** D lands a "protocol batch" commit first, within the first ~20 minutes, and everyone rebases on it. Every field is additive and optional, so old clients keep working:
- `snapshot.self.noise` (0..1) and `snapshot.self.lamp` (0..1)
- `hudOverride.fakeTeammateState?: Record<id,'down'>`
- `snapshot.ghostFeatures?` (private per-viewer feature overrides)
- `floor_init.theme`, `floor_init.title` and `floor_init.contracts`
- `elevator_state`: `countdownMs`, `kind`, `recallCost`, `recallable`
- `ClientMsg elevator.choice` gains `'recall'`; `ClientMsg card_vote` is new; `ServerMsg cards_offer` is new
- `contract_progress` and `contract_done` messages
- `run_end.testimony` and `run_end.superlatives`
- Director events `lull` and `swell`
- New fx kinds: `blackout`, `heard`, `chalk_note`, `shock_tick`, `glimpse_fade`
- D also updates client/src/net/wsClient.ts for these.

**shared/constants.ts, shared/types.ts, shared/achievements.ts, shared/items.ts: constants.ts, types.ts and achievements.ts are D's; items.ts is A's.**
- **D:** constants.ts holds tuningFor, CARDS and THEMES.
- **A:** items.ts holds the noise values. A also puts all of its own tuning in a new file, **shared/horror.ts** (Foreman ramp, pacing numbers, flinch and windup tables), so it never edits constants.ts.

**client/src/game/game.ts is owned by C, via an fx registry.** C's first task is to refactor `onFx` and the per-frame hooks into `client/src/fx/registry.ts` (`registerFx(kind, handler)` and `registerFrame(fn)`). B and C then add handlers in their own new files (`fx/atmosphere.ts` is B's; `fx/feedback.ts` is C's). Nobody else touches game.ts.

**Cross-cutting invariants.**
- No `Math.random` in shared code.
- Private (per-viewer) state is never sent to other sockets. A extends `server/test/leak.ts` for every new private thing.
- Every new screen effect honours `prefs.reducedShake` and `reducedFlicker` (C owns prefs; B and A read them).

## 1. Dedup and cut decisions

**Merged duplicates:**
- Foreman predator and Foreman chase set piece become one stream split across A (AI) and B (visuals).
- The two hit-confirm items become one task in C, with the server flinch in A.
- The two viewmodel/hand-fix items become one task in B.
- The two dread-audio items become one task in B.
- The two noise/stamina/camera items merge into C's camera and noise HUD.
- Fear baseline, glimpse, near-miss and hallucination variety share one A task chain.
- The Borrowed Face and Beckoner items are one A task.
- Reality-check as a verb and jump-scare discipline share one C task.
- The interaction-clarity item and the HUD items merge in C.
- The fullscreen item (user request) and the phone-HUD item merge in C.

**Cut or deferred (impact 6 or lower, or disproportionate risk):**
- Hollow traitor mode, Daily Graveyard and Loadout Locker are cut.
- Title-screen gate, easter eggs and perf-perception UI are cut. Only a cheap shader prewarm is kept, in B.
- Hazards-as-weapons is deferred. Only the "forced cave-in behind the squad during the Foreman chase" part is kept, in A.
- Echo is a stretch task for A.
- The stamina-stumble rework is cut, because it would need changes to shared/movement.ts and prediction. Sprint FOV and bob stay, client-only, in C.
- Rooms-that-change is kept but is the last task in A, B and D.

**User asks honoured:**
- Fullscreen on play is C1.
- The hand-animation and odd-hold bug is B1.
- Ridiculously fun and scary is the whole plan.
- A playtest and an AGENTS handoff doc are in section 7.

## 2. Workstream A: server AI, horror director, pacing

**Owns:**
- server/systems/enemyAI.ts, director.ts, lucidity.ts, splitReality.ts, combat.ts, floorState.ts
- shared/items.ts, shared/horror.ts (new), server/systems/pacing.ts (new)
- server/test/* (leak.ts and AI tests)

**A1. Foreman as relentless predator** (impact 10)
- Files: enemyAI.ts (Foreman.update, spawnForeman), horror.ts.
- Speed ramps from 3.4 to 5.0 m/s over ~90s since collapse, with a burst to 6.2 when it has line of sight within 10m.
- Hard cap on speed relative to sprint plus stamina, and a squad-size scale.
- It heads to the loudest noise or last-seen position first. Only after ~12s of "sniffing" does it track by flood distance. Crouching and flares can briefly shake it.
- Right after `foreman_roar`, emit the new `blackout` fx (1.5s) so the player hears it before seeing it. The client side is B2 and C2.
- Flares and rivets stagger it for 1.2s.
- Chase staging: during collapse, force-arm cave-in tiles behind the squad on the route (closes the way back, never forward), in floorState.ts. Emit an `fx` for steam vents that B renders.
- Tests: speed never exceeds the cap, and the Foreman cannot reach a stationary crouched player before the sniff time.

**A2. Combat feel, server half** (impact 9–10)
- Files: combat.ts, enemyAI.ts (takeDamage, Walker), items.ts.
- Telegraphed windups: husk 650, grinner 750, mimic 450, hound 260 ms. A strike only lands if the target is still in reach and in a front cone. Damage is unchanged.
- Flinch: `Enemy.flinchMs` of 110–180 ms when damage is at least 20% of max HP. It cancels the wind-up. Add 600 ms flinch immunity.
- Noise rework: pickaxe 6 to 11, shovel 5 to 9, sprint 9 to 11, an 8m clang on enemy hit. Backstab on an unalerted enemy from behind does 2x damage and half noise.
- Publish noise via `combat.noteNoise(player, radius)`. It writes `p.noiseNow` (field in state.ts, owned by D). Emit fx `heard` only for shared Walkers that switch to investigate or hunt from the noise.
- Add an enemy `attack_tell` anim state so B and C can add cues.

**A3. Dread pacing director** (impact 9)
- Files: new pacing.ts, director.ts, lucidity.ts.
- Per-squad intensity 0..1 with BUILD, PEAK and RELAX states. RELAX lasts 60–90s and suppresses random private scares.
- Emit `lull` and `swell` events (music hints, B).
- False alarm: a shared audio cue (door slam or chain rattle) with no enemy. 40–90s later a real Husk or Hound spawns via `spawnFar` biased to that bearing.
- Shock budget: one major shock per 45s per player. Others downgrade to `shock_tick`. No shock within 3s of taking damage.
- Separation pressure: if the whole squad stays within 6m for 90s, trigger a blackout or lock a door behind them with a barricade.
- Also: a floor-1 tutorial beat at ~90s (lamp flicker plus distant shuffle, then a wandering husk 25m away) and a hound after the first loot pickup. Both are gated by a `newbie` flag that D passes from the join message.

**A4. Baseline fear and hallucination variety** (impact 10 / 9 / 8)
- Files: lucidity.ts, splitReality.ts, enemyAI.ts.
- **Clear-band micro-events.** Harmless, no lucidity cost, with a 25s dread budget between events. Rate scales with floor, from one per ~3 min on floor 1 to one per ~70s on floor 4.
  - A footstep that stops when the player stops.
  - A peripheral `glimpse` shadow that fades when looked at.
  - A lamp flicker plus a distant knock.
- **Glimpse mode.** Spawns at 60–75° from gaze and fades with the `glimpse_fade` fx (no dust_pop). Every 3rd glimpse repeats in the same spot with a real lunge, or steers a real wanderer that way.
- **Near-miss.** Shadow Person passBy routes within 1.2m of a lamp-off or crouched player, with a 2s sniff pause. The Grinner creeps closer only while the gaze angle is above 30°.
- **Borrowed Face (Beckoner).** Fractured band, 2+ players, wearing a living mate's config. It beckons, then walks away from the squad. It dissolves via reality check or when its owner stands near the real mate. It sends a phantom ping (private `flash` fx `ping:<mateId>`) and a fake "down" state via `hudOverride.fakeTeammateState`.
- **Crawling Hands.** A private ankle-grab for a slow of -30% for 2s.
- **Per-run signature hallucination** seeded from runSeed.
- Stage gating by lucidity and floor, as in the analyst sketch.
- Extend leak.ts so no beckoner id or ping reaches a non-owner socket.

**A5. Enemy pressure and mimic tells** (impact 8 / 8)
- Files: enemyAI.ts, director.ts.
- Husk: surge of +40% speed for 2s after 4s of hunting, with an audio-cue fx. Search state checks last-seen, then adjacent rooms.
- Hound: packs split into flank routes. Add a "hear but not see" growl state giving 3–5s of warning. The patrol follows the player's last 3 visited rooms after 60s of quiet.
- Mimic: tells (no idle sway, regular silent footsteps, a one-frame name-tag flicker), a fake ping, `Mimic.onClasped()` (break disguise, free strike, -5 lucidity), and no disguise on verified mates (D passes `verifiedUntil`).
- Tune with the TABLE multipliers and the headless bench.

**A6. Stretch, in this order**
1. Rooms that change: `alteredFeaturesFor(viewer)` in splitReality.ts producing `ghostFeatures`. D wires it into the snapshot, and B renders it.
2. Echo stalker for solo play.
3. Cave-ins that also damage hostiles.

## 3. Workstream B: client rendering, lighting, atmosphere, audio

**Owns:**
- client/src/engine/renderer.ts, engine/audio.ts, audio/* (music, sfx, enemies)
- client/src/world/* (characterMesh, entityVisuals, meshBuilder, textures, featureVisuals)
- client/src/game/featureLayer.ts, client/src/game/lore.ts, client/src/fx/atmosphere.ts (new), client/src/fx/quality.ts
- shared/features.ts, e2e/viewmodel.mjs (new)

**B1. Viewmodel hands and item grips** (user bug, impact 8–9)
- Files: characterMesh.ts (ViewModel), e2e/viewmodel.mjs.
- Parent the hands and sleeves to the animated item pivot, or drive them from a per-item grip table (`{rightPos, rightRot, leftPos|null, curl}`) applied in every anim state.
- Keep the `view3d.trigger/release` API unchanged so C needs no edits.
- Keyframes: windup 0.15s, strike 0.08s, recover 0.25s. Add fire recoil (6° up, 4cm back, decaying), idle sway and a sprint-lowered pose.
- Playwright check: equip each item, trigger each anim, assert the hand world-position delta is above epsilon, and screenshot mid-swing.

**B2. Darkness and lamp that bite** (impact 9)
- Files: renderer.ts.
- Lower ambient 35–45% on floor 3 and deeper, with a readability floor. A Cozy/Standard/Grim setting is read from prefs; C owns the toggle and exposes `prefs.darkness`.
- Lamp flicker and dim, `blackout` fx handler (lamp dies 2s then returns dimmer) in fx/atmosphere.ts, and a lamp-off hearing "sharpen" via `audio.setMuffle`.
- Reads `self.lamp` for dimming at 20% once D adds the drain. This is optional until the protocol batch lands.

**B3. Dread audio** (impact 8)
- Files: engine/audio.ts, audio/music.ts, audio/enemies.ts, audio/sfx.ts.
- Per-frame threat scalar from the nearest shared enemy distance and alert. It drives a sub-bass pulse and a dissonant drone, and lowpasses ambience.
- Foreman proximity: thud rate and chain volume scale with 1/dist, and below 8m the music drops to heartbeat and breath only.
- Silence before a spike: duck 0.9 for 4s when an enemy crosses alert 0.5, and also on the `lull` event.
- Wire the dead cues: `knock`, `chain` and `reverse_voice` (shared, when a mimic is disguised within 12m).
- Occlusion by a grid raycast, a gunshot tinnitus plus lowpass for 1.5s, and a heartbeat that rises only when the threat is real and the player is idle.
- Complete the sfx matrix with these new functions for C to call: equip, drop, gasp, land, unlock, toast tick, per-value pickup chime, clasp, last-round click.
- Public API: `audio.setThreat`, `audio.duck`, `sfx.*`.

**B4. Perceptual lies and creature visuals** (impact 7–8)
- Files: renderer.ts, entityVisuals.ts, characterMesh.ts, fx/atmosphere.ts.
- Fractured: audio pan drift of ±15° on distant sounds, and walls that breathe at 0.15.
- Psychosis: slow camera-roll hook (exposed as `renderer.lucidityRoll` that C reads), lamp cone narrowed from 0.62 to 0.45 with a cold tint, doubled viewmodel occasionally.
- Alpha-fade for glimpse, the Beckoner wave anim, the Crawling Hands billboard, and the mimic disguise flaws (no sway).

**B5. Environmental storytelling** (impact 8)
- Files: shared/features.ts (`remains` feature from the feature PRNG), featureLayer.ts, featureVisuals.ts, meshBuilder.ts (chalk pass), textures.ts, lore.ts.
- Slumped dead-miner prop reusing the dead-player pose, in dead ends and next to loose timber.
- Per-biome degrading scratch messages and tally marks.
- On E, a 2–3 line typewriter overlay through `hud.typewriter()` (C provides it). The text changes mid-read when lucidity is below 50 (client only).
- A floor-3 body wearing a squad member's cosmetic.

**B6. Chase set piece and theme visuals** (impact 8 / 7)
- Files: renderer.ts, meshBuilder.ts, fx/atmosphere.ts.
- Red strobing emergency lighting during collapse via `lampRed`, steam vents, dust burst plus shake when the Foreman passes a doorway, a green pulsing elevator beacon with a bell, and floor-theme fog and colour from `floor_init.theme`.
- Renderer shader prewarm during the loading cover.
- Last: render `ghostFeatures` overrides in featureLayer.ts and featureVisuals.ts, through the same item kinds so no new meshes are needed.

## 4. Workstream C: client UI, HUD, juice, onboarding

**Owns:**
- client/src/game/game.ts, shell.ts, tutorial.ts, hints.ts, prefs.ts, runTracker.ts, journal.ts, meta.ts
- client/src/engine/input.ts, engine/fullscreen.ts
- client/src/ui/* (hud, overlays, recap, settingsUi, title, lobby, modeSelect, creator, captions, ui.css)
- client/src/fx/registry.ts and fx/feedback.ts (new)
- client/index.html, manifest, e2e/* except viewmodel.mjs

**C1. Fullscreen on play** (user ask, impact 7)
- Files: fullscreen.ts, game.ts, input.ts, settingsUi.ts, ui.css, index.html, manifest.
- On `fullscreenchange` exit during a run, open pause with a single "Click to resume" that does `enterFullscreen()` and `requestPointerLock()` in one gesture.
- Call `exitFullscreen` on returning to the hub.
- Move the button to top-right at 44px.
- Add a Settings > Graphics "Fullscreen on play" toggle (`setAutoFullscreen`).
- iOS: an Add-to-Home-Screen hint, `apple-mobile-web-app-capable` and a `display:fullscreen` landscape manifest. Show a rotate veil for portrait in a run.
- Playwright: click Play and assert `document.fullscreenElement`.

**C2. fx registry and combat juice** (impact 10 / 9)
- Files: registry.ts, feedback.ts, game.ts, hud.ts.
- **Registry first.** Refactor `onFx` into the registry and push the lighting and handler stubs, so B can register handlers.
- **Hit-confirm juice.**
  - Remove the 170ms setTimeout hit sounds and play on the server `hit` fx only.
  - 60–90ms hitstop that scales render and animation dt only (never the network accumulator).
  - +2° FOV punch, 6–10 particles, a crosshair pulse, a red X on a kill, and floating damage numbers.
  - Gated on `reducedShake`.
- **Camera.** Trauma-based camera replacing the random shake, sprint FOV +4–6, step dip, directional flinch, strafe roll, and a heartbeat pulse at low HP. Add an effects-intensity slider.
- **Shocks.** Per-source variants (fake crate is a crumble and whisper with no white flash, Whisperer is a close breath, mimic unmask is a layered voice, and only the Foreman roar gets the full flash). Handle `shock_tick` and `blackout`.
- **Reality-check drama.** Lamp narrows, desaturate, glass-crack shatter and a "Not real." line. A failed check on a real monster gives a brief reveal.

**C3. HUD clarity and feedback** (impact 8 / 7 / 6)
- Files: hud.ts, ui.css.
- Centred interaction prompts with key icon and verb, and specific refusal toasts.
- Noise ear-ring meter from `self.noise`, a lamp battery pip from `self.lamp`, and a last-round pulse.
- Cash count-up tween, floating +$ popups, a coin-stream bank animation and a "BANKED $N" card.
- An unlock banner (`hud.banner`) through shell.ts `onNotice` routing, plus NEW dots on menu buttons.
- Legible floor card (gradient band, text-shadow, any key dismisses it). On the first run, stagger the HUD in and fade the headlamp on from black.
- `hud.typewriter()` for B5, a roster "DOWN" lie from `fakeTeammateState`, a card strip and a contract tracker.

**C4. Onboarding** (impact 9)
- Files: tutorial.ts, hints.ts, shell.ts.
- Cut the nine blocking cards to about four non-blocking event toasts: first pickup, first sighting, first low stamina, first lucidity below 60.
- Send the `newbie` flag in the join message (D adds the field). Veterans skip via `tutorialDone`.

**C5. Screens fed by D's data** (impact 8–10)
- Files: overlays.ts, recap.ts, lobby.ts, modeSelect.ts, title.ts, creator.ts, runTracker.ts.
- Card picker with a 20s timer and an elevator panel countdown ("who is in the lift" list) for the hoist and Last Call.
- A Recall button and a "recallable" death card.
- Recap shows the killer plus an archetype tip, the Testimony timeline, superlatives, active cards, contracts, and a "Copy squad story" button. Recall also gets a spectator "leave a note" preset menu.
- A tier selector, a "Today's Dread" banner and a leaderboard widget.
- creator.ts consumes D's `shared/traits.ts` for trait text and icons.

**C6. Accessibility and phone** (impact 5–6)
- Files: prefs.ts, settingsUi.ts, ui.css, input.ts, e2e/mobile-hud.mjs (new).
- A single `fx.flash(kind)` that maps to the ColorMode palette, with a non-colour channel (damage is an edge vignette, phantom is scanlines).
- Default `reducedFlicker` and `reducedShake` from `prefers-reduced-motion`, plus a UI scale slider and hold-versus-toggle options.
- Phone: 44px targets, safe-area insets, collapsed pack, and a Playwright overlap test at 390x844 and 844x390.

## 5. Workstream D: progression, modes, co-op systems, rooms and protocol

**Owns:**
- shared/protocol.ts, constants.ts, types.ts, achievements.ts, daily.ts, contracts.ts (new), traits.ts (new)
- server/rooms/* (GameRoom, state, validate)
- server/accounts/*, server/ops/*
- server/systems/loot.ts, runMeta.ts
- client/src/net/wsClient.ts

**D0. Protocol batch** (first, ~20 minutes). The fields listed in section 0, plus `Player.noiseNow`, `Player.verifiedUntil` and `Player.lamp` in state.ts. Add the `newbie` flag to the join message. Land it as one commit before anything else.

**D1. Dread Cards** (impact 10)
- Files: constants.ts (CARDS, `applyCards`, `tuningFor(floor, cards)`), GameRoom.ts (`handleElevator` opens the draft before `descend()`), state.ts, protocol, wsClient.
- Offers come from `mulberry32(floorSeed ^ CARD_SALT)`, so daily offers are identical for everyone. Majority vote of living players, host breaks ties, and a 20s timer auto-picks the first card.
- Record picks in `RunStats.cards`. Keep shared/meta.test.ts monotonicity and caps green.
- Cards touching AI counts (Borrowed Face +1 mimic, Quiet Mine hounds +1) feed `spawnPlan` through tuning fields only. A reads those fields; A does not edit constants.ts.

**D2. Costly Bank, Last Call, recall** (impact 9 / 8)
- Files: GameRoom.ts, loot.ts.
- Bank becomes a 10–14s hoist with noise `30 + 0.02*value` and hunters from the far end (call A's `director.hoistWave(value)`). Push and Extract start a 15s Last Call. Living players outside the lift are carried along but drop their unbanked pack as a crate. Banked value survives a wipe.
- Recall: cost is `max(150, 35%)` of the banked total, once per player per run. The dead player returns with 40 HP, 40 lucidity and an empty pack. The death crate's hint carries the killer and disguise.
- Mercy last-stand (once per 20s, when a hit from above 60% HP would down you), toggled off in hard mode.
- Wire A's hooks: collapse tick, damage, noise `noiseNow` decay and the `self.noise` snapshot, and lamp drain (7 min, flicker at 20%).

**D3. Contracts, Testimony and Handshake** (impact 8 / 9 / 9)
- Files: contracts.ts, runMeta.ts, GameRoom.ts (findInteract kind 'clasp'), achievements.ts.
- Two contracts per floor, seeded, with rewards as banked cash. Squad contracts pay out as a team.
- RunLog ring of at most 120 events, sent only at `run_end`, with highlight scoring and superlatives.
- Clasp interaction: a 1.2s channel, +6 lucidity on a real mate, a 60s verified ring, and a 40s per-pair cooldown. A mimic clasp calls A's `Mimic.onClasped`.
- Add stats counters for achievements.

**D4. Tiers, daily modifier, leaderboard** (impact 8)
- Files: constants.ts (`tuningFor(floor, tier)`), daily.ts, achievements.ts (`ProfileData.maxTier`), server/accounts, server/ops/http.ts (`GET /api/daily?id=`, top 25).
- Validate incoming results with sanitiser-style checks.

**D5. Floor themes and the floor-12 finale** (impact 7)
- Files: constants.ts (THEMES, `themeFor`), GameRoom.ts.
- Six or more themes, never repeating back to back. Floor 12 gets the Foreman 40s after arrival from behind and a 3-fuse lift. Call A's `spawnForeman`.
- Theme rules reach A's director only through tuning fields.

**D6. Resource scarcity and starting loot** (impact 6)
- Files: loot.ts, state.ts.
- Per-floor caps on found rounds and rivets, 1 med kit per floor spawn, a locked cache room, and a guaranteed pickaxe plus one flare near spawn on floor 1.

**D7. Traits (stretch)**
- Files: types.ts, achievements.ts, validate.ts, state.ts, shared/traits.ts.
- Anchor, Medic, Scout and Gambler, with unlock counters. C reads traits.ts in creator.ts.
- Wire A6's `alteredFeaturesFor` output into the snapshot as `ghostFeatures`.

## 6. Cross-workstream handoffs (the only allowed touchpoints)

- **D to all:** the protocol batch lands first.
- **A to D:** A exposes `director.hoistWave(value)`, `spawnForeman(opts)`, `combat.noteNoise(p, r)`, `Mimic.onClasped()`, `alteredFeaturesFor(viewer)`, and a `newbie` option on director reset. D calls them from GameRoom.ts. A never edits GameRoom.ts, state.ts or constants.ts.
- **D to A:** tuning fields feed `spawnPlan`, and `verifiedUntil` feeds the Mimic pick. A reads them only.
- **A to B and C:** fx kinds and anim names (`blackout`, `heard`, `glimpse_fade`, `shock_tick`, `attack_tell`, `ping:<id>`). Names are fixed in the protocol batch.
- **C to B:** C owns `prefs.darkness`, `hud.typewriter`, and the fx registry. B only registers handlers and never edits game.ts.
- **B to C:** B owns `audio.*` and `sfx.*`, and C only calls them. B1 keeps the `view3d.trigger/release` signature.
- **B and C:** shell.ts `onNotice` routing for the unlock banner stays in C. B does not touch the toast lines in featureLayer.ts.

## 7. Sequencing, checks, and doc/playtest tasks

1. D0 protocol batch lands. C2 registry lands. After that, all four workstreams run in parallel.
2. Gate before merge:
   - server tests and leak audit (A and D)
   - the shared meta tests (D)
   - Playwright e2e (B1, C1, C6)
   - the headless bench for A5 and D1 tuning
3. Handoff doc: whoever merges last writes `docs/AGENTS.md` (the cross-agent handoff for Gemini, Codex and others), covering architecture, the invariants above, ownership, and this plan.
4. Playtest: after the merges, run one agent playtest through floors 1–4 and the collapse chase on desktop and phone viewports, with screenshots.

