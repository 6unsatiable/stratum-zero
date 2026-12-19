# Changelog

All notable changes to STRATUM ZERO. Newest first. Format: [Keep a Changelog](https://keepachangelog.com/).
Every push that touches game code bumps `version` in the root `package.json` and adds an entry here
(enforced by `scripts/check-changelog.mjs` in CI). `client/src/changelog.ts` is generated from this file
by `scripts/gen-changelog.mjs`; do not edit it by hand.

## Unreleased

### Fixed
- Squad at the exit: the use key no longer gets eaten by "Clasp hands" when a teammate stands next to you in the lift or elevator room.
- Dread tier is now stamped on the run stats at the real run start (it recorded the previous run's tier, so Dread achievements and the Dread unlock gate lagged one run behind).
- Resume Run keeps the Dread Cards, Dread tier and mutators the run had (they were silently dropped).
- Hub: Solo Descent now has the run setup (mode, Dread, mutators); before, only a room host could pick Endless or mutators. The mutator picker no longer snaps shut when the lobby refreshes.
- Freight Elevator on floor 12 shows "The bottom" instead of an enabled PUSH that did nothing.
- Wording: floor card and surge event no longer say "elevator" on lift floors; hub blurb says nine minutes; Abandon confirm explains saved runs; breaker step added to Training; touch hints no longer mention mouse buttons or B/N/X.

### Added
- `npm run test:flow -w server`: a gameplay-flow test (squad draft/downed/host-leave/reconnect/second run, endless past floor 12; `solo` plays floors 1-12).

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
