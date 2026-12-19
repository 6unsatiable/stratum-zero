# Changelog

All notable changes to STRATUM ZERO. Newest first. Format: [Keep a Changelog](https://keepachangelog.com/).
Every push that touches game code bumps `version` in the root `package.json` and adds an entry here
(enforced by `scripts/check-changelog.mjs` in CI). `client/src/changelog.ts` is generated from this file
by `scripts/gen-changelog.mjs`; do not edit it by hand.

## Unreleased

### Visuals
- Fixed `seepage` overhead pipes and `sub_basalt` wall conduits sticking horizontally across corridors on W/E walls (cylinder Euler rotation bug).
- Fixed `scribble_core` graphite wall hatch and floor strokes rendering in random pastel RGB colors instead of monochrome charcoal/graphite.
- Fixed static decor crates sampling misaligned world-space UVs; crates now use per-face local UVs with enriched wooden slats, diagonal braces, and iron corner plates.
- Fixed the floating-head neck gap on avatars (and gas-mask hood skirt) between torso and head without shifting creator thumbnail framing.
- Framed `sub_basalt` breaker cabinets with oxidized steel bezels and proper vertical toggle levers so they stand out cleanly from concrete walls, and framed the spawn lift console screen.
- Lowered flat sprite emissive lift so ink-black creatures keep deep dark silhouettes while pale chalk rims, eyes, smiles, and searchlights still pop clearly; enriched `eye_cluster` contrast and `occupant` mask shading.
- Refined procedural wall, floor, and mirror textures (`coal`, `timber`, `concrete`, `rust`, `copper`, `floor_dirt`, `floor_mud`, `mirror`) to reduce repeating seams and headlamp glare.

### Audio
- Expanded per-area music and ambience variety in `client/src/audio/music.ts`: added `harm` (reed swell) and `wire` (plucked cable) timbres, varied melodic fragment contours (`walk`, `lament`, `sigh`, `echo`), and varied swell voicings.
- Added distinct per-biome ambient textures (`draft` in `timber_shafts`, `plop` in `seepage`, `ventsigh` in `sub_basalt`, `ghostpair` in `scribble_core`) and per-theme textures (`submerge`, `chainsway`, `boneflute`, `veinsigh`, `numtone`, `shiftbell`), plus `hub` hearth warmth, `deep` abyss bells, varied elevator arpeggio voicings, and extra boss rhythm cells.

### Content
- Added 8 new recoverable Mine Logs (`log_13`–`log_20`) and 6 new loading tips in `client/src/game/lore.ts`.
- Added typed per-biome/theme ambient event, batched prop, and candidate room-variant data tables in `client/src/game/ambientContent.ts` (with unit tests in `client/src/game/journal.test.ts` and a `shared/features.ts` coordination note in `docs/WORK_CLAIMS.md`).

## [0.5.0] - 2026-12-19

### Security
- WebSocket per-IP connection cap and kick bans used the client-supplied first `X-Forwarded-For` entry (spoofable); the WS handler now shares the HTTP API resolver and nginx `/ws` overwrites `X-Real-IP` / `X-Forwarded-For`.
- One live seat per account across all rooms: two rooms can no longer resume the same run save and both pay it out.
- `join` characters now pass the same trait and cosmetic unlock gates as `set_character`.
- Per-player cooldowns on ping, set_character, journal_sync, buy_upgrade, ready, card_vote, kick, start and other low-frequency messages (broadcast / persist amplifiers).
- Per-username login throttle on top of the per-IP limit; account store keeps a rotating `accounts.json.bak`, recovers from a torn main file, and a shutdown flush can no longer be overwritten by an older in-flight write.
- A player spamming drops only recycles their own dropped items, never a teammate's.
- `restore.sh` keeps `deployed-version` / `deploy-status.json` so `/health` stays correct after a restore.

### Fixed
- Breakable barricades are now an unmistakable solid boarded-up timber block (four planked faces with crossing braces) instead of a see-through plank cross that looked walkable.
- Standing next to a barricade, rubble pile or cracked wall now shows "Break (pickaxe)" (or "needs a pickaxe"), without a misleading [E] key badge.
- Barricades no longer wall off a room holding a key, breaker fuse or the breaker panel.
- Tools can no longer spawn buried inside a barricade, locked-door or cracked-wall cell; ore veins no longer sit on a cracked-wall cell.
- Held scrap copper rendered as a black blob in first person (missing baked vertex colours on the overlay geometry); mine log, ore chunk and gem geode are brighter and readable in hand.
- Avatar and Mimic headlamp beam no longer shows as a flat grey disc at range in the dither pass (beam now fades to nothing at its open end).
- Hanging mine lamps get a dark shade and a warmer bulb so they no longer read as a floating tan card.
- Squad at the exit: the use key no longer gets eaten by "Clasp hands" when a teammate stands next to you in the lift or elevator room.
- Dread tier is now stamped on the run stats at the real run start (it recorded the previous run's tier, so Dread achievements and the Dread unlock gate lagged one run behind).
- Resume Run keeps the Dread Cards, Dread tier and mutators the run had (they were silently dropped).
- Hub: Solo Descent now has the run setup (mode, Dread, mutators); before, only a room host could pick Endless or mutators. The mutator picker no longer snaps shut when the lobby refreshes.
- Freight Elevator on floor 12 shows "The bottom" instead of an enabled PUSH that did nothing.
- Wording: floor card and surge event no longer say "elevator" on lift floors; hub blurb says nine minutes; Abandon confirm explains saved runs; breaker step added to Training; touch hints no longer mention mouse buttons or B/N/X.
- Touch: every tappable control (menu, hub tabs, creator, shop, settings segments, chat wheel, pack chip, dialogs) is now at least 44 px on phones.
- Mobile hub: the fullscreen button no longer sits on the logo, and is hidden during a run where it covered the vitals and floor card.
- Mobile creator: the stage tool column no longer runs over the panel tabs and Save button on small phones.
- Lobby: the Start button stays pinned on screen instead of hiding below the fold; switching hub tabs resets the panel scroll.
- Mark / journal toasts no longer float over the pause menu or dialogs.
- Landscape HUD: the connection bars no longer overlap the squad button; the reconnect card no longer doubles a banner over the HUD.
- Elevator lullaby is bass-led on every seed (added a quiet sub-root under the pad); `music_elevator` no longer flirts with the audio test's bass floor.
- Server no longer logs `write EPIPE` noise when the parent process (test harness, pipe) exits first during shutdown.

### Added
- `npm run test:e2e:touch-ui`: touch UI e2e (tap-target size, overlaps, scroll reset, sticky Start, toasts over pause, rotation, reconnect card).
- `server/test/objects.ts`: seed sweep (floors 1-16) checking blockers vs required objects, pickups and hazards.
- `npm run test:flow -w server`: a gameplay-flow test (squad draft/downed/host-leave/reconnect/second run, endless past floor 12; `solo` plays floors 1-12).
- `npm run test:e2e:perf`: 24-floor-swap soak asserting renderer memory, scene children, DOM listeners and JS heap stay flat (desktop and `--mobile`).
- `node scripts/audio-test.mjs --only <name>` renders just the matching music jobs.

### Docs
- README controls table lists Z / Shift+Z drop and the touch drop button; script list and handoff commands updated.

## [0.4.0] - 2026-12-19

### Added
- Version number and short commit on the title screen, plus a Changelog panel on the main menu.
- Enemy evolution, mutations, elites and apex variants; 12 run mutators and daily/weekly orders.
- Career rank, XP and unlocks with a hub rank chip, mutator picker and recap XP bar.
- The Occupant: seeded armed dens, a fair gated jolt state machine and its own bestiary/journal card.
- Pose layer for monsters, den props and death ghosts; viewmodel render pass with opaque hands and items.
- Area-dependent adaptive music (safe, boss, dark and deep scenes).
- Item dropping (Z key, mobile drop button) with server-authoritative drop.
- Deploy hardening: repo-managed nginx config, post-deploy smoke test, public deploy status in `/health`.
- `GET /api/today` and Occupant/mutation QA test hooks.

### Changed
- Incremental, faster deploys (30 s poll, gentle restarts, CI-built client reused).
- Mobile HUD declutter: one-line objective, tap-to-expand pack chip.
- Mark and journal toasts wait behind the floor card and hide over the run recap.
- `/health` reports the version from the root `package.json`.

### Fixed
- Pickaxe hold no longer covers the crosshair; monsters read better at 15-20 tiles.
- Updater recovers from killed or failed deploys.
- Flaky e2e and unit tests hardened with fixed seeds.

## [0.3.0] - 2026-12-18

### Added
- Horror AI: Foreman predator, legible Whisperer, combat noise, backstab, dread pacing director with shock budget.
- Floor objectives: every exit is gated behind breaker fuses, with an objective tracker and rim arrow.
- Dread Card drafts, tiers, themes, contracts and Testimony.
- Darkness, lamp, blackout and red strobe renderer effects; dread audio layer and new sound effects.
- Character creator revamp with a wardrobe catalog, modular avatar parts and locker UI.
- Procedural adaptive music rework (breathing, non-repeating themes, title and hub music).
- Fullscreen on play; first-person hands animate with weapons and per-item grips.
- Hit-confirm juice, trauma camera and an effects-intensity slider.

### Changed
- Monster sprites gain pale rim light, self-illumination and fog-exempt distance dithering.
- Item spawn density reduced; viewmodel moved further from the camera.

### Fixed
- Ore placed in doorways by the level generator.
- Clipped CHAT button label on mobile.

## [0.2.0] - 2026-12-18

### Added
- Persistent accounts, server-owned profiles and resumable run saves.
- Co-op social layer: public rooms, ready and kick, chat, ops metrics and admin API.
- Procedural music, gritty sound effects and a master/music/sfx mixer.
- Menus, tutorial, settings, journal, hazards and delta item sync (stage 4).
- Quality presets, adaptive render scale, beam-lit dust motes.
- Pull-based auto-deploy for the LXC, Docker files and CI.
- Playwright e2e suite and README art.

### Changed
- Playtest fixes and audit hardening.

## [0.1.0] - 2026-12-18

### Added
- Monorepo skeleton with shared schemas, seeded deterministic level generation and shared movement sim.
- Authoritative 20 Hz server with split-reality systems and all enemy archetypes.
- Vite and Three.js client with a low-res dithered renderer, input and audio engines.
