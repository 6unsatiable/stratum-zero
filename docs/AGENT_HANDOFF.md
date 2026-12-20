# AGENT HANDOFF — everything known about STRATUM ZERO

For any coding agent (Claude, Gemini, Codex, Kilo, OpenHands, humans) picking this repo up. Read in this order: this file → `docs/AGENTS.md` (non-negotiable rules) → `docs/HANDOFF.md` (original design) → `README.md` → topic docs (`ACCOUNTS.md`, `AUDIO.md`, `FLOOR_CONTENT.md`, `OPS.md`, `UI.md`, `DEPLOY_LXC.md`).

## 1. What this is
First-person co-op (1–4) split-reality extraction horror roguelike for browsers (desktop + mobile). TypeScript monorepo (npm workspaces `shared`, `server`, `client`). Server is authoritative (Node 22 + `ws`, 20 Hz). Client is Vite + Three.js with a low-res dithered PS1 look. Deployed on a Proxmox LXC at https://stratum.noahs.world behind Zoraxy + Cloudflare.

## 2. Hard rules (from `docs/AGENTS.md`, restated)
1. **Never leak private hallucinations.** `private` entities, fake crates, hallucination audio, `hudOverride`, reality results go ONLY to the owning socket. All per-viewer output flows through `server/systems/splitReality.ts` (`entitiesFor`, `itemsFor`, `audio`) and `room.fx`/`room.notice` to the owner. Entity ids are opaque random ids. `server/test/leak.ts` audits raw frames; keep it passing.
2. **Determinism:** floor generation lives only in `shared/levelGen.ts` (+ `shared/features.ts`) using `shared/rng.ts` (mulberry32). No `Math.random()` in map generation or prop placement. Server gameplay randomness and client cosmetics may use it.
3. **Mobile perf:** one low-res render target + ONE fullscreen Bayer-dither blit pass. No SSAO/bloom/SSR. Dispose geometries/materials/textures on floor swap. Canvas `touch-action: none`. Test UI at 390×844 and 844×390.
4. **Before finishing any ticket:** `npm run typecheck` and `npm run build` (root runs all workspaces). Any `shared/protocol.ts` change must update `server/rooms/validate.ts`, the `GameRoom` handlers, and `client/src/net/wsClient.ts` together.
5. Server authority: Lucidity, damage, loot, banking, cash, upgrades, achievements are server-side. Client prediction only for movement (shared `stepPlayer`).

## 2b. Standing speedups (approved by the owner: ALWAYS apply, no need to ask again)
- **Fast checks:** `npm run test:quick` (~10 s: typecheck, shared tests, accounts, bot, run concurrently) while iterating; `npm run test:unit` (all shared+server unit tests in parallel, ~30 s) before committing; full `typecheck`/`build`/`test:leak` before finishing. CI (`.github/workflows/ci.yml`) runs typecheck, build, test:quick, test:unit, test:leak with the npm cache.
- **Worktrees:** use `scripts/worktree.sh <dir> [branch] [base]` (clones `node_modules` copy-on-write when the lockfile matches, else `npm ci --prefer-offline`; never copy Playwright browsers, share `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`).
- **E2E:** `npm run test:e2e:parallel` (balanced `SHARD=i/n` slices of `e2e/playthrough.mjs` plus `e2e/features.mjs`, one shared client build, separate servers/ports; `SHARDS=n`). Single shard: `SHARD=2/3 node e2e/playthrough.mjs`. Run a single scenario by name for quick UI checks. Heavy swiftshader timing checks flake when oversubscribed: rerun the failing scenario alone before assuming a bug.
- **Deploys are incremental:** docs-only pushes do not rebuild or restart; client-only pushes do not restart the server; `npm ci` only on `package-lock.json` changes; restarts wait (up to 10 min) for rooms to empty and show players a notice; CI-built client is used when available; 30 s poll. Keep changes to `deploy/auto-update.sh` compatible with this (see `docs/OPS.md` "Fast deploys"). Prefer splitting docs/test commits from runtime commits so deploys stay cheap, and avoid touching `shared/` for client-only work.
- The e2e/worktree helpers and updater changes are the owner's standing preference; extend them rather than bypassing them.

## 3. Repo map
```
shared/        protocol.ts (WS contract) · constants.ts (tuningFor difficulty table, tick, biomes) · items.ts (ITEMS, UPGRADES)
               levelGen.ts + features.ts (deterministic floors, hazards, doors, ore) · movement.ts (stepPlayer, collision, LOS, shared by client+server)
               achievements.ts (RunStats, ProfileData, applyRunResult, bestiary) · itemSync.ts (delta item mirror) · chatPresets.ts · daily.ts · rng.ts · types.ts
server/        index.ts (HTTP /health /metrics /api/*, WS upgrade, origin check, rate limits)
  rooms/       GameRoom.ts (tick loop, lobby/run phases, snapshots) · validate.ts (parseClientMsg) · state.ts · testHooks.ts (STRATUM_TEST=1 only)
  systems/     enemyAI.ts (8 archetypes + Foreman) · lucidity.ts · splitReality.ts · perception.ts · combat.ts · loot.ts · pathing.ts
               director.ts (scripted events) · floorState.ts (hazards/doors/ore runtime) · tools.ts · runMeta.ts
  accounts/    JSON-file store (scrypt passwords, account keys, sessions), HTTP API, run-save/resume, server-owned profile
  social/ ops/ public rooms, ready/kick, chat (presets+text), metrics, logging, graceful shutdown, admin
  test/        bot.ts world.ts social.ts accounts.ts leak.ts netbench.ts
client/src/
  engine/      renderer.ts (low-res RT + blit + lamp) · input.ts (desktop+touch) · audio.ts · prediction.ts · interpolation.ts · fullscreen.ts
  world/       meshBuilder.ts (floors) · characterMesh.ts (avatars + FPS ViewModel) · entityVisuals.ts (ink billboards) · textures.ts · featureVisuals.ts
  game/        game.ts (central game loop & wiring) · shell.ts · tutorial.ts · journal.ts · meta.ts · prefs.ts · featureLayer.ts · gamepad.ts · lore.ts …
  ui/          title, auth, lobby, creator, hud, settingsUi, recap, journalUi, chatWheel, captions, social, screens.css, ui.css …
  audio/       procedural music (adaptive), sfx, enemy voices, dsp
  fx/          beamDust.ts, quality.ts (adaptive render scale / presets)
e2e/           playthrough.mjs (+lib.mjs) full Playwright loop · features.mjs
deploy/        auto-update.sh (pull-based deploy) · backup.sh/restore.sh/install-*.sh · systemd units
tools/art/     scripts that regenerated docs/art (README art)
docs/art/      banner, enemy sprites/cards, screenshots
```

## 4. Commands
| Command | What |
|---|---|
| `npm install` / `npm ci` | install all workspaces |
| `npm run dev` | server (tsx watch, :8080) + Vite client (proxies `/ws`, `/api`) |
| `npm run typecheck` / `npm run build` | all workspaces (client build → `client/dist`) |
| `npm test` | shared (levelGen/features/meta) + server (bot, world, social, accounts) |
| `npm run test:leak` | split-reality leak audit (~40 s) |
| `npm run test:accounts` / `test:social` / `test:audio` | focused suites |
| `npm run test:quick` / `test:unit` | ~10 s typecheck+fast tests / all unit tests in parallel |
| `npm run test:e2e` | full Playwright playthrough (~8 min, heavy) · `test:e2e:features` · `test:e2e:parallel` (sharded, concurrent; `SHARD=i/n` works on both runners) |
| `npm run test:e2e:perf` | floor-swap soak: renderer geometries/textures/programs, scene children, DOM listeners and JS heap must not grow over 24 swaps (`--swaps N`, `--mobile`) |
| `npm run test:balance` | squad balance sim (floors 6-8, squads 1-4, scripted bots on the real server/AI; ~2 min; bands in `server/test/balance.ts`) |
| `npm run test:e2e:day2` | squad leave warning, phone toast queue, Scares, journal and mutator picker with screenshots in `e2e/out/day2/` (run one: `node e2e/day2.mjs leave`) |
| `npm run bench -w server` | snapshot bandwidth bench |
| `STRATUM_TEST=1` | enables `/__test/*` HTTP hooks (state, lucidity, spawn, teleport, collapse, give, …) used by tests; never set in prod |
Env: `PORT`, `ALLOWED_ORIGIN` (comma list), `TRUST_PROXY`, `MAX_CONN_PER_IP`, `DATA_DIR` (accounts/saves; prod `/var/lib/stratum`), `ADMIN_TOKEN`, `STRATUM_FULL_ITEMS=1` (disable delta sync).
Playwright + Chromium are preinstalled in the Claude cloud sandbox; use swiftshader GL. E2E timing checks flake under CPU load — rerun a scenario alone before assuming a bug (`node e2e/playthrough.mjs soak`).

## 5. Architecture essentials
- **Coordinates:** world x = cellX·4, z = cellY·4, y up; yaw 0 faces −Z; forward = (−sin, −cos). Grid collision (not Rapier) in `shared/movement.ts` — deliberate deviation from the original handoff for determinism and size.
- **Protocol:** JSON over `/ws`. Client sends `input` (seq, dt≤0.1), `action`, `hotbar`, `elevator`, `start`, `chat`, `buy_upgrade`, etc.; server sends tailored `snapshot` each tick with delta items (`itemsD`; full list on floor_init/reconnect/every 100 ticks), `fx`, `hallucination_audio`, `reality_result`, `elevator_state`, `run_end` (+stats/achievements), `profile`, `chat`.
- **Run loop:** hub → start (modes `normal` | `endless` | `daily`) → floors; odd floors = lift, even floors = Freight Elevator (Bank/Push/Extract, multiplier `pushMultiplier`). Collapse timer (paused during the card draft; kept across Abandon/Resume) → Foreman (unkillable, windup before hit). PUSH / EXTRACT / the lift with teammates alive need a confirming second press (`leave_pending`, 6 s window). Wipe keeps banked cash only. Normal/daily end at floor 12.
- **Lucidity bands** drive private entity caps, fake footsteps/crates, HUD lies, distortion. Reality Check: second player within 4 s resolves: ≥50 lucidity dissolves, <50 spreads.
- **Accounts:** username+password or generated account key; session tokens (hashed, 30 d); server-owned cash/upgrades/character/career/journal; run checkpoints enable "Resume run". Guests play unsaved. See `docs/ACCOUNTS.md`.
- **Rendering:** constant light count (headlamp spot + few points) to avoid shader recompiles; quality tiers + adaptive resolution (`fx/quality.ts`).

## 6. Deployment (production)
- Host: Proxmox LXC CT 131 `stratum` (192.168.1.79, DHCP — reserve it). Debian 12, Node 22, nginx serving `client/dist` on :80 and proxying `/ws`, `/api`, `/health` to the Node server on :8080 (systemd `stratum.service`, `DATA_DIR=/var/lib/stratum`). Zoraxy has ONE rule `stratum.noahs.world` → `:80` (no virtual directories), Cloudflare in front.
- **Auto-deploy is pull-based:** `stratum-update.timer` (every 30 s; a no-change tick is one `git ls-remote`) runs `/usr/local/bin/stratum-update` (copy of `deploy/auto-update.sh`): fetch tracked branch → pick deploy mode from the changed paths (docs-only / client-only / full; `npm ci` only if the lockfile changed) → typecheck → build (or CI prebuilt client) → wait for rooms to empty → restart → health check → smoke → rollback (always full) + bad-commit marker on failure. **Pushing to the tracked branch (currently `claude/optimistic-mayer-e4vozq`; switch `BRANCH` in the unit/script to `main` after merge) deploys within minutes.** Agents cannot reach the LAN; they deploy by pushing.
- Git in `/opt/stratum-zero/app` must run as the `stratum` user (`runuser -u stratum -- git …`); root-owned files in `.git` break the updater (the script now self-heals ownership).
- Backups: `deploy/install-backup.sh` (nightly 03:17 UTC, 14-day retention) + `stratum-restore`. Details: `docs/DEPLOY_LXC.md`, `docs/OPS.md`.
- Docker alternative: `docker-compose.yml`, `server/Dockerfile`, `client/Dockerfile` (never validated with a daemon).

## 7. Process history / conventions
- Work was built in stages by parallel agents: shared contract → server core + client engine → split reality + client game → QA/audit → content/UX → feature branches (`audio-music`, `visual-polish`, `ops-social`, `accounts-saves`, `readme-art`) merged into the working branch. Commit footers used: `Co-Authored-By: …` and a session link.
- Default working branch: `claude/optimistic-mayer-e4vozq` (remote `origin/main` exists but is not what production tracks yet). Do not push other branches without permission; do not open PRs unless asked.
- 0.9.0 (integ10): merged `claude/soul-a` (A0 hook, A8, A9) + Gemini visual-qa / hub-camp-wings / soul-a5-audio / sound-depth. Client wiring in `Game` (`client/src/game/game.ts`): soul sink -> `shell.voice` (`client/src/ui/innerVoice.ts`, bottom-left, CSS-hidden under `scare-window`/`panel-open`/`inv-open`/`room-paused`); `soulAudio` maps soul events to tuningFork / settlingGroan / humMotif / gearTick; `audioSpace` (setRoomSpace per cell change, 7x7 open-cell count) and `wallsTo` (cached grid walk -> `audio.occluder`, per-sound lowpass from `wallOcclusionCutoff`); `setDepth` on floor start/hub; `playLiftDescent` on floor change inside a run. Not emitted by the server yet: `near_miss`, `settling` (no hook point; add server event + protocol + client in one commit). `setWallOcclusion` (global muffle) is unused: it fights `setMuffle`; occlusion is per-sound.
- 0.12.0: 3D monster pipeline (NEXT_WORK K). 11 GLBs in `client/public/models/monsters/` draw for the nearest 6 monsters (<= 25 m) via `client/src/world/monsterModels.ts` + `monsterModelPlan.ts` + `EntityRenderer.updateModel`; sprites remain the fallback (low tier, Scares Off, Occupant on Soft, `3D monsters` toggle, load failure). Checks: `npm run check:monsters`, `monsterModelPlan.test.ts`. Details: `docs/monsters/MODELS.md` 'In the client'.
- 0.8.1 (integ9): merged Gemini squad-hud-clasp / deep-biomes / monster-reveal-silhouette / banking-ceremony. Squad cards are fed in `Game.updateHud` (`client/src/game/game.ts`): held = `snapshot.players[].held`; down timer + revive bar are client estimates (45 s bleed-out, 6 s hand revive; constants mirror the server); CLASP = prompt "Clasp hands with <mate>". Ink silhouette (`entityVisuals.ts litK`) only darkens monsters < 12 m. `body.inv-open` hides/holds Mark toasts. Probe: `node e2e/cosmetics.mjs` (BAG elementFromPoint, toast hold, monsters 3/12/16/20 m, draw calls).
- 0.8.0 (integ8): inventory screen + stackable pack (`shared/inventory.ts`, `server/systems/inventory.ts`, `client/src/ui/inventoryPanel.ts`, `inv_move`/`inv_split`/`inv_sort`, `ItemView.n`), co-op room pause (`pause`/`paused`, server freezes the sim, `inv_*`/drops ignored while frozen), guide arrow (`shared/pathfind.ts`, hold T), central pointer lock (`client/src/engine/pointerLock.ts`; `Game.wantsLock()` is the single list of "a panel owns the mouse", incl. the inventory), Esc/fullscreen (`engine/fullscreen.ts` keyboard lock; with it a short Esc arrives as a key and `Game.onKey` opens the pause menu), plus Gemini wave 2 (B14/B15/B22/B24/B30, loot glints/Contracts, Dread Card art). Keys: I inventory, T guide (hold), P/Esc pause, M mute, Z drop, E/I/Esc/X close panels. New e2e: `inventory`, `pause`, `pointerlock`, `esc-fullscreen`, `hud-overlap`.
- Prefer new files over editing hot shared files (`game.ts`, `GameRoom.ts`, `protocol.ts`) when several agents work concurrently; re-read before editing.

## 8. Known issues / open items (as of this handoff)
- **0.7.0 (branch `integ7`)**: wave 1 of `docs/IMPROVEMENT_PLAN.md` merged: phone UI bugs, prop collision (`shared/props.ts`), held-item sync, HUD calm (scare-window queue, `warn` toasts bypass it), combat feedback (damage arcs, haptics), newbie grace on floor 1 (`director.ts`), ground blob shadows + hit flash/lean, look pass (headlamp as resource, biome palettes). Not pushed. `e2e/perf` fails identically on the previous base in some sandboxes (floor-swap timeout), so floor-swap leaks and draw calls need a check on real hardware.
- **Merged fun/fear workstreams (A-D)** on branch `integ`; see `docs/FUN_SCARE_PLAN.md`. Hookups: atmosphere (B) is registered on C's fx registry via `installAtmosphere()` (`client/src/fx/atmosphere.ts`; `lull`/`swell` director events are forwarded into the registry as synthetic fx); `renderer.lucidityRoll` is added to camera roll in `Game.updateCamera`; enemy spawns/loot/floor state read `room.tuning` (cards + tier), not `tuningFor(room.floor)`; the objective tracker reads D's `floor_state` (`breaker` = floor needs it, `powered` = restored, `fuses` = held, `fusesInserted` = seated).
- Not yet playtested end to end in a browser after the merge (no e2e run): run `npm run test:e2e` and `npm run test:e2e:features`, then the section-7 playtest of the plan. `prefs.darkness` (renderer.darkness 0/1/2) has no settings UI yet; renderer default is Standard. Some server code still uses `tuningFor(floor)` without cards (`floorState.populate`, `loot.populateFloor` default), only the room-driven paths pass `room.tuning`.
- Floor-swap **texture count did not plateau** in e2e `soak` (pre-existing); a fix was in progress — verify `soak` passes.
- (Merged into integ: hardening branch, ws-e-creator, ws-f-music. Title music hook = `ShellHost.onTitle`; run-end sting fires after `enterHubView`.)
- Flaky: `test:leak` (reality_result timeouts), `world.ts` (door/ore) — were under investigation; if they still flake, treat as real races.
- FPS viewmodel hands/grips fix and fullscreen-on-play are in the base. `EntityRenderer.ownedTextures()` was missing in the base branch (typecheck failed) and was added during the merge.
- Squad balance on floors 6–8 is checked only by the bot sim (`test:balance`, relative numbers, not a human playtest; the sim measures until the Foreman starts); audio mix was verified only numerically (never listened to); Dockerfiles unvalidated; iPhone Safari has no Fullscreen API (PWA/Add-to-Home-Screen only).
- Solo: going down counts as wipe (harsh by design; revisit).
- Trait unlocks are not enforced server-side.
- A fun/fear improvement backlog was being generated (4 lenses: fear, combat feel, co-op/progression, juice); check recent commits / `docs/` for the resulting plan.

- **0.6.1 (integ6):** merges Gemini's art polish (`gemini/art-audio-polish`, reviewed: pipe/conduit rotation, monochrome scribble hatch, crate UVs, neck gap, bezels, creature glow; Claude kept concrete/coal brightness and far-creature emissive) and the 0.6.0 loose-ends fixes (notes never in hazard zones, phone panel/toast layout, midrun e2e). Known: soak "textures plateau" was flaky in one worktree; Foreman "hits spaced >= 1.2s" failed on base on a loaded machine.
- **0.6.0 (integ5):** merges day2-trader (P17 trader, workbench, idol altar, wall notes: `server/systems/midrun.ts`, `shared/midrun.ts`, `shared/notes.ts`, `server/test/trade.ts`), day2-apex (apex monsters, mutations 3/6/8/10/11, Occupant variants, `midrunCells` passed to every `computeDens`), day2-fixes (resume keeps collapse timer, squad leave warning, toast queue, `server/test/balance.ts`) plus review fixes (idol is not currency, revive outranks stall prompt). New e2e: `e2e/midrun.mjs`, `e2e/apex.mjs`, `e2e/day2.mjs`. Deferred: weapon durability, Sealed Vault / Collapsed Cart / Radio Room, timed craft, recipe discovery, hub trader discounts. `test:balance` and the midrun/apex/day2 e2e were not part of the merge gate unless noted in the release report.

## 9. How to verify a change
0. While iterating: `npm run test:quick`.
1. `npm run typecheck && npm run build && npm run test:unit && npm run test:leak` (`npm test` is the serial equivalent).
2. UI/visual: run `npx tsx server/index.ts` + `npx vite` in `client/`, drive with Playwright (see `e2e/lib.mjs`: `openGame`, `registerAccount`, `passAuthGate`), screenshot at 1280×720, 390×844, 844×390 and LOOK at them.
3. Gameplay/netcode: `STRATUM_TEST=1` hooks + `server/test/bot.ts` patterns; verify no private ids appear in B's frames.
4. Push to the tracked branch → watch `https://stratum.noahs.world/health` for the new `commit` once the updater writes `deployed-version`.

## Standing process rules (user-approved, always apply)
1. Run independent work in parallel (sub-sessions on their own branches, Workflow agents).
2. Playtest early: a short real playtest after each stream, not only at the end.
3. Merge small batches as each stream finishes, not all at once.
4. Keep a fast loop: `npm run test:quick` (typecheck + unit tests); full e2e once before each push.
6. Use lower effort / cheaper agents for mechanical work (docs, art, repetitive edits).
Also approved: post-deploy smoke tests, repo-managed nginx config, public deploy status (`/health`), optional Discord deploy webhook (URL only in `/etc/stratum/notify.env`).
7. **Every push bumps the version and adds a changelog entry.** Bump `version` in the root `package.json` (semver: minor for features, patch for fixes) and add a `## [x.y.z] - date` entry to `CHANGELOG.md` (Keep a Changelog; newest first). `client/src/changelog.ts` is generated (`npm run changelog`, also the client `prebuild`); never hand-edit it. CI (`scripts/check-changelog.mjs`) fails a push that touches game code (`client/src`, `server`, `shared`) without both. The title screen shows the version and a Changelog panel.
