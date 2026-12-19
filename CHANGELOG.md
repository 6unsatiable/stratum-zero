# Changelog

All notable changes to STRATUM ZERO. Newest first. Format: [Keep a Changelog](https://keepachangelog.com/).
Every push that touches game code bumps `version` in the root `package.json` and adds an entry here
(enforced by `scripts/check-changelog.mjs` in CI). `client/src/changelog.ts` is generated from this file
by `scripts/gen-changelog.mjs`; do not edit it by hand.

## Unreleased

### Fixed
- Breakable barricades are now an unmistakable solid boarded-up timber block (four planked faces with crossing braces) instead of a see-through plank cross that looked walkable.
- Standing next to a barricade, rubble pile or cracked wall now shows "Break (pickaxe)" (or "needs a pickaxe"), without a misleading [E] key badge.
- Barricades no longer wall off a room holding a key, breaker fuse or the breaker panel.
- Tools can no longer spawn buried inside a barricade, locked-door or cracked-wall cell; ore veins no longer sit on a cracked-wall cell.

### Added
- `server/test/objects.ts`: seed sweep (floors 1-16) checking blockers vs required objects, pickups and hazards.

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
