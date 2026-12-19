# Changelog

All notable changes to STRATUM ZERO. Newest first. Format: [Keep a Changelog](https://keepachangelog.com/).
Every push that touches game code bumps `version` in the root `package.json` and adds an entry here
(enforced by `scripts/check-changelog.mjs` in CI). `client/src/changelog.ts` is generated from this file
by `scripts/gen-changelog.mjs`; do not edit it by hand.

## [Unreleased]

### Security
- WebSocket per-IP connection cap and kick bans used the client-supplied first `X-Forwarded-For` entry (spoofable); the WS handler now shares the HTTP API resolver and nginx `/ws` overwrites `X-Real-IP` / `X-Forwarded-For`.
- One live seat per account across all rooms: two rooms can no longer resume the same run save and both pay it out.
- `join` characters now pass the same trait and cosmetic unlock gates as `set_character`.
- Per-player cooldowns on ping, set_character, journal_sync, buy_upgrade, ready, card_vote, kick, start and other low-frequency messages (broadcast / persist amplifiers).
- Per-username login throttle on top of the per-IP limit; account store keeps a rotating `accounts.json.bak`, recovers from a torn main file, and a shutdown flush can no longer be overwritten by an older in-flight write.
- A player spamming drops only recycles their own dropped items, never a teammate's.
- `restore.sh` keeps `deployed-version` / `deploy-status.json` so `/health` stays correct after a restore.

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
