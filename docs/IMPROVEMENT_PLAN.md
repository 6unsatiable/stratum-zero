# STRATUM ZERO - Improvement Plan (v0.6.0 -> "100x")

Status: Soul Wave A0, A5, A8, A9 done in 0.9.0 (see docs/SOUL_PLAN.md); wave 1 (B01-B11, B13, B16, B17, B21, B23, B25) merged in 0.7.0; 0.8.1 adds B20 squad cards + deep biomes + monster reveal silhouette + banking ceremony (Gemini); wave 2 Gemini (B14, B15, B22, B24, B30 + loot glints/Contracts framing + Dread Card art) and the Claude inventory / room pause / guide arrow / pointer-relock / Esc-fullscreen packages merged in 0.8.0; remaining rows open. Source: 7 critic reviews plus the owner's 5 field reports.
Paths come from the critics' reading of the code. Verify with grep before editing; do not trust them blindly.

## 1. Verdict (blunt)

1. The systems are deep. The first 5 minutes and the moment-to-moment feel are not. Players feel menus, text boxes and a flat red wash, not fear.
2. Scares are spoiled by UI. Toasts, tips, names and health bars stack over the monster at the exact moment dread should land.
3. Light is not scarce, so darkness is not scary. Walls blow out to a grey slab, floors 4-9 are mud, and monsters are crisp billboards at 6 m.
4. Hits do not feel like hits. There is no direction on damage, no enemy flash or stagger, one sound for every hit, one vibrate call in the whole client.
5. The owner's own bugs show the polish gap: wrong held-item pose, mates' items invisible, walk-through props, text with no close button, a button over the trade window.
6. There is no external goal. Nothing makes a greedy decision hurt (quota/contract), and all loot is a flat number.
7. Floors are the same lesson with bigger numbers. Biomes are colour changes, not rule changes.
8. Perk slots and cards are empty or are just difficulty dials, so "one more run" has no build to chase.
9. Nothing is shareable. No voice, no clip, no run card. A browser co-op horror game lives on the screams and the clips.
10. The friend probably means this: the bones are good but the game does not feel alive. He means juice, readable threat, and dread that comes from light and sound rather than text. Wave 1 targets that first, then depth, then the bold bets.

Standing efficiency rule for all agents: read only the files you own, grep before reading, one build and one targeted test per package, no exploratory screenshots at load > 10. Do not re-read docs you were given.

## 2. Ranked backlog (top 30)

Score = impact / effort, tie-break on player wow. B01-B05 are owner-reported and are mandatory, so they sit on top regardless of score.
Lane: C = claude, G = gemini. HOT = touches shared/protocol.ts, server/rooms/GameRoom.ts or client/src/game/game.ts, so Claude-only.

| id | title | why | I | E | score | lane | paths | deps |
|---|---|---|---|---|---|---|---|---|
| B01 | Held-item pose and pickup-button text overflow (owner 1) **[DONE 0.7.0, merged to integ7]** | Player holds some items wrongly; pickup text runs off the button. First thing every player sees. | 9 | 2 | 4.5 | G | client/src/world/characterMesh.ts, client/src/ui/ui.css | none |
| B02 | Props are walk-through (owner 2) **[DONE 0.7.0, merged to integ7]** | Solid props must block movement, in shared code so prediction matches the server. | 9 | 3 | 3.0 | C | shared/movement.ts, shared/features.ts, client/src/engine/prediction.ts | none |
| B03 | Mates and reflections show held item (owner 3) **[DONE 0.7.0, merged to integ7]** | Needs a field on the replicated player state, then rendering on remote avatars. | 8 | 3 | 2.7 | C (state) + G (render) | HOT: shared/protocol.ts, server/rooms/state.ts, client/src/game/game.ts; G: characterMesh.ts | B01 for the render |
| B04 | X (close) button on all text boxes (owner 4) **[DONE 0.7.0, merged to integ7]** | Boxes with no dismiss are a trap, worst on phone. | 8 | 2 | 4.0 | G | client/src/ui/ui.css, hud.ts / overlays.ts / helpUi.ts | none |
| B05 | Button overlay on top of the trade window (owner 5) **[DONE 0.7.0, merged to integ7]** | z-index/layout bug blocks the trade UI. | 8 | 2 | 4.0 | G | client/src/ui/tradePanel.ts, client/src/ui/ui.css | none |
| B06 | Scare-window UI suppression **[DONE 0.7.0, merged to integ7]** | Hide toasts, tips and extra HUD when a hostile is near or just seen; queue them for later. | 9 | 2 | 4.5 | G | client/src/ui/hud.ts, client/src/game/hints.ts, client/src/ui/screens.css | none |
| B07 | Newbie grace on floor 1 **[DONE 0.7.0, merged to integ7]** | An idle new player died in 49 s on floor 1. Hold hostile spawns until the player has moved and looted. | 8 | 2 | 4.0 | C | server/systems/director.ts, server/systems/pacing.ts, shared/horror.ts | none |
| B08 | Unnamed first sight ("something", no bar) **[DONE 0.7.0, merged to integ7]** | Name, bar and lore tip kill the unknown. Reveal on first hit, bestiary after the run. | 7 | 2 | 3.5 | G | client/src/ui/hud.ts, client/src/game/journal.ts | B06 (same file, same package) |
| B09 | Ground shadow blobs for monsters and players **[DONE 0.7.0, merged to integ7]** | Billboards float. A dithered blob shadow anchors them. | 7 | 2 | 3.5 | G | client/src/world/entityVisuals.ts, characterMesh.ts | none |
| B10 | Directional damage arcs and capped hurt wash **[DONE 0.7.0, merged to integ7]** | Flat red wash tells nothing. Arc toward the attacker, wash capped near 35%. | 9 | 3 | 3.0 | G | client/src/fx/feedback.ts, new client/src/ui/damageArc.ts, ui.css | none |
| B11 | Light is the resource (cone, range, darker ambient) **[DONE 0.7.0, merged to integ7]** | Scarce light is the genre. Narrow the cone with battery, darker per-theme ambient. | 9 | 3 | 3.0 | G | client/src/engine/renderer.ts, client/src/fx/atmosphere.ts | none; tuning numbers go in new client/src/fx/lightTuning.ts |
| B12 | Floor Rule cards (seeded rule per floor) | Data-only rules (Flooded, Dead Air, Sleepers...) multiply floors x rules x mutators. | 9 | 3 | 3.0 | C | shared/constants.ts, shared/mutators.ts, GameRoom.ts (banner hook) | after B03 on GameRoom.ts |
| B13 | Haptics map and Settings toggle **[DONE 0.7.0, merged to integ7]** | One vibrate call in the whole client. Cheapest "feels real" win on Android. | 6 | 2 | 3.0 | G | new client/src/fx/haptics.ts, fx/juice.ts, game/prefs.ts, ui/settingsUi.ts | none |
| B14 | Real blackout (hear-only set-piece) **[DONE 0.8.0, merged to integ8]** | Blackout today is a dim screen plus a caption. Make it dark, audio-only, with a moved prop. | 8 | 3 | 2.7 | G | fx/atmosphere.ts, engine/audio.ts, audio/sfx.ts | after B11 (atmosphere.ts) |
| B15 | Foreman telegraph (you hear him coming) **[DONE 0.8.0, merged to integ8]** | Dust, lamp buzz, tremor scaled by distance, then 3 s silence before the burst. | 8 | 3 | 2.7 | G | fx/atmosphere.ts, audio/music.ts, audio/enemies.ts | after B14 |
| B16 | Phone HUD diet and viewmodel framing **[DONE 0.7.0, merged to integ7]** | Toasts stack on a tiny screen; the pickaxe is cropped off the right edge. | 8 | 3 | 2.7 | G | hud.ts, screens.css, characterMesh.ts (VM_SCALE, VM_PUSH_Z) | B01, B06 |
| B17 | Per-biome colour ramp (LUT in the dither blit) **[DONE 0.7.0, merged to integ7]** | Floors 1/4/9 all read as grey. A per-biome palette gives each identity. | 8 | 3 | 2.7 | G | client/src/engine/renderer.ts (blit), new client/src/fx/biomePalettes.ts | none |
| B18 | Typed context pings | One yellow diamond for everything. Enemy/loot/door/going-here/need-lamp. | 8 | 3 | 2.7 | C | HOT: protocol.ts, GameRoom.ts, validate.ts, game.ts | B03 |
| B19 | 60-second scripted opening beat | Nothing scares or rewards in the first minute. Flicker, chain, glint, one glimpse. | 8 | 3 | 2.7 | C | server/systems/director.ts, pacing.ts, fx/atmosphere.ts hook | B07, B14 |
| B20 | Squad HUD cards and Clasp prompt **[DONE 0.8.1, merged to integ9; cards fed live from snapshot in game.ts]** | Mate hp, down timer, held item, revive progress; surface Clasp. | 8 | 3 | 2.7 | G | hud.ts, ui.css, recap.ts | B03 |
| B21 | Fix the blown-out lamp wall (falloff, AO, albedo) **[DONE 0.7.0, merged to integ7]** | The lit wall is a flat grey slab. Give it form. | 8 | 3 | 2.7 | G | renderer.ts (Headlamp), world/textures.ts, world/meshBuilder.ts | B11 |
| B22 | Rank-track screen plus hub name-tag overlap fix **[DONE 0.8.0, merged to integ8]** | 60 ranks of unlocks are invisible; the tag overlaps the CHARACTER tab at 390px. | 5 | 2 | 2.5 | G | ui/hubPanels.ts, hubPanels.css, hubScene.ts | none |
| B23 | Enemy hit-flash and stagger lean **[DONE 0.7.0, merged to integ7]** | Enemies show no hit reaction. A 90 ms white flash plus lean sells every swing. | 7 | 3 | 2.3 | G | world/entityVisuals.ts, world/monsterAnim.ts | B09 |
| B24 | Recap that says DESCEND AGAIN **[DONE 0.8.0, merged to integ8]** | A 49 s death shows 13 stat tiles. Show killer, loss, one tip, one big retry. | 7 | 3 | 2.3 | G | ui/recap.ts, screens.css, game/runTracker.ts | none |
| B25 | Training cut to 4 do-steps plus contextual hints **[DONE 0.7.0, merged to integ7]** | 5 of 10 steps just explain; the card fights the capture prompt. | 7 | 3 | 2.3 | G | game/tutorial.ts, game/hints.ts, ui/helpUi.ts | B06 |
| B26 | Solo second-wind | Solo down = wipe. One earned second chance per run. | 7 | 3 | 2.3 | C | HOT: GameRoom.ts (wipe check), pacing.ts, shared/horror.ts | B07 |
| B27 | Dread Cards 9 -> 30 with tags and set bonuses | Cards are tuning dials. Tags and stacking give builds. | 7 | 3 | 2.3 | C | shared/constants.ts (CARDS), ui/cards.ts | none |
| B28 | Company Quota / contract per descent | Gives Bank-vs-Push a number to argue about. | 9 | 4 | 2.25 | C | HOT: shared/constants.ts, GameRoom.ts, protocol.ts, ui/objective.ts | B12 |
| B29 | Loot with verbs (weight, fragile, loud, cursed) | Flat values mean you take the biggest number. | 9 | 4 | 2.25 | C | shared/items.ts, server/systems/loot.ts, shared/movement.ts | B02 |
| B30 | Layered impact audio per weapon and material **[DONE 0.8.0, merged to integ8]** | One sine thump for every hit. 3-4 layers, per-archetype tables, +/-8% pitch. | 8 | 4 | 2.0 | G | audio/sfx.ts, engine/audio.ts, audio/enemies.ts | after B15 on audio.ts |

Just outside the top 30 (candidates for the next pass): touch aim assist (8/4, C), client-predicted hit confirm (9/5, C), guest progress in localStorage (8/4, C), monster reveal-by-light (8/4, G), loot pop and tier glints (6/3, G), mutators surfaced as Contracts (7/3, G), banking ceremony (7/4, G), auto-clip reel (9/6, G).

## 3. Waves and packages

Ownership rule: one owner per file. Anything touching `shared/protocol.ts`, `server/rooms/GameRoom.ts` or `client/src/game/game.ts` is Claude-only and serialised in one queue (CB, then CD). Gemini never edits these; it reads the new fields.
Shared-file protocol for Gemini: new CSS goes in the package's own file, tuning numbers go in a new module, not in `shared/constants.ts`.

### Wave 1 - quick wins that change the feel tonight (ten packages, all file-disjoint except the serialised Claude queue)

Claude:
- CA Prop collision (B02): shared/movement.ts, shared/features.ts, client/src/engine/prediction.ts
- CB Held-item sync (B03, state half) [HOT]: shared/protocol.ts, server/rooms/state.ts, GameRoom.ts, client/src/game/game.ts
- CC Newbie grace (B07): server/systems/director.ts, pacing.ts, shared/horror.ts
- CD Floor Rule cards (B12) [HOT, runs after CB]: shared/constants.ts, shared/mutators.ts, GameRoom.ts

Gemini:
- GA Owner UI bugs (B01 text half, B04, B05): ui/ui.css, ui/tradePanel.ts, ui/overlays.ts, ui/helpUi.ts
- GB HUD calm (B06, B08, B16 HUD half, B25): ui/hud.ts, ui/screens.css, ui/rankToast.ts, game/tutorial.ts, game/hints.ts, game/journal.ts
- GC Combat feedback (B10, B13): fx/feedback.ts, fx/juice.ts, new ui/damageArc.ts, new fx/haptics.ts, game/prefs.ts, ui/settingsUi.ts
- GD Entity visuals (B09, B23): world/entityVisuals.ts, world/monsterAnim.ts
- GE Held items and viewmodel (B01 pose, B03 render half, B16 viewmodel): world/characterMesh.ts, viewmodel code. Uses a field name agreed with CB: `held: ItemId | null` on the player snapshot. GE can stub it until CB lands.
- GF Look pass (B11, B17, B21): engine/renderer.ts, world/textures.ts, world/meshBuilder.ts, new fx/lightTuning.ts, new fx/biomePalettes.ts

Note: GA and GB both live in client/src/ui/. GA owns ui.css; GB owns screens.css and hud.ts. Neither edits the other's files.

### Wave 2 - depth multipliers

Claude: C2a Typed pings (B18) and Opening beat (B19) [HOT]; C2b Solo second-wind (B26) and Quota (B28) [HOT, serialised]; C2c Dread Cards x30 (B27); C2d Loot verbs (B29); C2e touch aim assist and tap buffering.
Gemini: G2a Blackout and Foreman telegraph (B14, B15) on atmosphere.ts and audio; G2b Impact audio (B30) on audio files, after G2a; G2c Squad HUD cards and Clasp (B20) on hud.ts and recap.ts; G2d Rank track and Recap retry (B22, B24) on hubPanels and recap; G2e loot pop glints and mutators-as-Contracts on the modeSelect/lobby UI.

### Wave 3 - bold bets

Claude: Relics (fill empty perk slots), proximity voice with split-reality interference, Echo squadmates for solo, Floor Wings, geometry hallucinations, grab/drag/throw physics, event rooms pack, movement feel pass.
Gemini: auto-clip "worst moment" reel, hub that grows (Depot/Infirmary/Radio), diegetic visor HUD, monster reveal-by-light and silhouette pass, deep biomes 7-12 palettes and music.

## 4. Wave 1 package specs

**CA - Prop collision (B02).** Props placed by features (crates, barrels, carts, pillars) must block player movement in the shared movement step so client prediction and server agree. Find how props are stored (grep features.ts and the grid collision in shared/movement.ts), and add a per-prop solid footprint (circle or cell, by prop kind, with a small allowlist of non-solid decor such as chalk, rubble and cables). Slide tangentially along the prop, do not hard-stop. Do not touch protocol. Acceptance: a unit test in shared proves a player moving into each solid prop kind is stopped and slides along it, with no stuck state and no walk-through at sprint speed; a client-vs-server prediction test shows no reconcile snaps at a prop; existing movement tests and the leak test still pass; doors and loot pickups remain reachable (a loot item beside a prop is still pickable).

**CB - Held-item sync (B03 state half) [HOT].** Add `held: ItemId | null` (the currently selected hotbar item) to the replicated player state in shared/protocol.ts and server/rooms/state.ts. Set it from the existing hotbar-select message, and clear it on down and death. Expose it on the remote-player objects built in client/src/game/game.ts, including whatever source feeds the "reflection" and mate avatars. Do not edit characterMesh.ts; GE renders it. Post the final field name to the shared work claims (docs/WORK_CLAIMS.md) first so GE can code against it. Acceptance: a headless bot test connects two clients, one selects item X, and the other's snapshot shows held === X, then null after the item is dropped or the player is downed; payload grows by at most 1 byte per player (item id as a small int); the leak test and protocol tests still pass; this is the only package editing protocol.ts and GameRoom.ts at that time.

**CC - Newbie grace (B07).** On floor 1 of a run in which the profile has fewer than N completed runs (use the existing run counter or a guest flag, N = 3), the director must not spawn or activate hostile awareness until the player has travelled at least 15 m or picked up one item or 90 s have passed. In addition, damage from the first hostile contact in that window is scaled to 40% and the first Husk starts dormant until the player is within 10 m. No client change. Acceptance: a headless idle bot spawned on floor 1 for a fresh profile is still alive and unhurt at 120 s; a moving bot sees normal spawns after the trigger; veteran profiles and floors 2 and up are unchanged (balance test baseline unchanged); add a server test for each branch.

**CD - Floor Rule cards (B12) [HOT, after CB lands].** Add a seeded Floor Rule to each floor from a data table of about 14 rules (Flooded: noise x0.35, hounds swim; Dead Air; Sleepers: a share of husks dormant; Rich Vein: loot +25%; Hot Seam: stamina drain; and so on), folded through the existing cards/mutators multiplier path, never new code branches where avoidable. The rule is deterministic from the run seed and floor number, is listed in the floor banner and objective card, and is stable for all squad members. Acceptance: same seed gives the same rules on every client and the server (test); rule multipliers are visible in tuning output; all 12 floors plus endless produce a rule with no crash; balance.ts shows no floor out of its previous time and damage bounds by more than 20%; the banner text appears once, is dismissible and is short enough to fit at 390px.

**GA - Owner UI bugs (B01 text, B04, B05).** (1) The pickup button label runs off the button: fix with max-width, `text-overflow: ellipsis`, a smaller font step on narrow screens, and wrapping for long item names. (2) Add a visible X close button (min 44px tap target) to every text box, tip, toast and note panel that currently has no dismiss, remembered per tip id where there is a "seen" store; Esc and tap-outside also close. (3) Fix the button overlay on the trade window (tradePanel.ts): find the overlapping HUD or touch control and fix the z-index, and hide the touch action cluster while the trade panel is open. Acceptance: at 1280x720, 390x844 and 844x390, a screenshot of each of the three cases shows no overflow, an X on each box, and no control over the trade panel; the X really dismisses (an e2e or playwright assertion); no change to game logic; the existing ui e2e still passes.

**GB - HUD calm (B06, B08, B16 HUD half, B25).** Add one toast slot with a queue in hud.ts. While a hostile is within about 12 m or was seen in the last 6 s, suppress tips, bestiary toasts and mark cards, and queue them for after the encounter (cap the queue and drop stale ones). First sight of any archetype shows "something" with no name or health bar until the first hit; the name, tip and bestiary entry reveal on the recap or after the encounter. On portrait phones, fold the pack box and the objective strip into one pill. Cut training to the 4 do-steps (move, lamp, loot, swing); fire the other 6 as one-line contextual hints at first relevance. Acceptance: with a husk placed at 6 m on a 390x844 capture, the top third shows no toast, tip or name; after the husk is gone the queued toasts appear one at a time; the training state machine reaches "done" with 4 steps (unit test); the hint ids persist as seen; no edits outside owned files; 844x390 still lays out.

**GC - Combat feedback (B10, B13).** Add directional damage arcs: a red edge arc whose angle is derived from the attacker's world position relative to the camera yaw (server fx already carries positions; fall back to no arc if absent). Cap the full-screen hurt wash at about 35% opacity and add a short desaturate. Add a small haptics module with patterns for hit, hurt, pickup, last round and low-hp heartbeat, keyed off the existing fx events, with a Settings toggle (default on), no-op where `navigator.vibrate` is missing, and a stronger visual pulse as the iOS fallback. Honour reduced-flicker and reduced-shake prefs. Acceptance: an e2e or unit test dispatches fx from 4 directions and the arc rotates correctly; wash opacity never exceeds 0.35 in a test of the hurt path; toggling the setting stops vibrate calls (mocked); the frame time stays within 5% in the existing perf check.

**GD - Entity visuals (B09, B23).** Add a dithered blob shadow under every monster and remote player (a single extra instanced or flat quad, no extra draw call per entity if it can be avoided; size scales with archetype). Add a 90 ms white-flash uniform on the ink billboard triggered by the existing hit fx, and a brief knock-back lean in monsterAnim.ts. Do not change the hit timing or fx protocol. Acceptance: screenshot at a husk and a hound shows a grounded shadow; a unit test of the flash timer shows 90 ms on and an auto-reset; no flash on a miss; draw-call count at a floor with 10 monsters grows by at most 1; the shadow respects the dither style.

**GE - Held items and viewmodel (B01 pose, B03 render half, B16 viewmodel).** Audit every holdable item against its viewmodel keyframes and fix the items held wrongly (offset, rotation, scale, so the handle is in the hand). On portrait phones, add a viewmodel offset and scale so the pickaxe is fully visible (VM_SCALE, VM_PUSH_Z, anchor); test at 390x844 and 844x390. Render `held` on remote avatars and on the reflection or mate meshes using the same item meshes (stub the field as null until CB lands; do not edit game.ts or protocol). Acceptance: a screenshot grid of every holdable item at 1280x720 and 390x844 shows each item correctly in hand, with no cropping; a second client or bot selecting an item makes it appear in the first client's view of that avatar; no change to the swing keyframe timing.

**GF - Look pass (B11, B17, B21).** Light: narrow the cone and range with battery level and add a hard 3-4 m falloff under 30% battery; lower the per-theme ambient base (about 5-6 now); tune values in a new fx/lightTuning.ts and expose a single `getLightTuning(theme, battery)`. Palette: add a 4-5 colour ramp per theme applied in the blit shader (LUT or uniforms), with a debug toggle to compare. Lamp wall: add a distance falloff curve, darker albedo and edge or AO darkening so lit walls show form, not a slab. Acceptance: screenshot comparison of floors 1, 4 and 9 at 1280x720 shows three distinct palettes and a lit wall with visible falloff; battery under 30% gives a visibly short cone (measure range in a unit test); no new real lights (the one-light rule holds); render-scale auto-tuning still reaches its target on the perf e2e; reduced-flicker is honoured.

## 5. Notes and open risks

- Load on the dev box was 15-30 during review. Do all screenshot checks in a short, single-agent window and do not run two swiftshader stacks at once.
- Paths in this doc are the critics' best reading. If a path is missing, grep and update the claim in docs/WORK_CLAIMS.md before editing.
- Nothing here is committed. Commit per package after its acceptance checks pass.
