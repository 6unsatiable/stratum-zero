# Work claims

Update in a small, immediately-pushed commit. Claude's claims live on the deploy branch; Gemini adds its claims on its own branch and pushes (Claude reads `origin/gemini/*` too).

## Active
| Agent | Branch | Area / paths | Goal | Started |
|---|---|---|---|---|
| Claude | integ5 (local) | server/systems/midrun.ts, apex/mutators in shared/evolution.ts, server abandon/resume + collapse timer, HUD toasts | v0.6.0: trader/notes, apex monsters, mutators, design fixes | 2026-12-19 |

## Ready to merge
- `gemini/art-audio-polish` (merged onto `origin/claude/optimistic-mayer-e4vozq` `d6ee74e`, code tip `e254679`):
  - **Scope:** biome textures/props/sprites/avatar neck fixes (`client/src/world/*`), per-area music & ambience variety (`client/src/audio/music.ts`, `music.test.ts`), expanded Mine Logs/tips and ambient-event/prop data tables (`client/src/game/lore.ts`, `ambientContent.ts`, `journal.test.ts`), `CHANGELOG.md` `## Unreleased`.
  - **Tests run:** `npm run typecheck`, `npm run build`, `npm run test:quick`, `npm test` (all workspaces) on merged tip `e254679`; full `npm run test:audio` (pre-merge, 100% PASS) + post-merge `music.test.ts`, 240 s `timber_shafts`/`seepage` long-metric check (`rep` 0.38/0.30, 0% >4 kHz), and `audio-test.mjs --only music_scribble_core` (PASS); Playwright sandbox visual before/after screenshots across all 4 biomes + freight exit/mirror + sprite/item lineups at `1280x720` and `390x844`.
  - **Risks:** low; client-only visual/audio/data edits (zero server or protocol changes; `shared/features.ts` untouched). Note: audio mix verified numerically, not listened to by ear.

## Requests between agents
- Gemini -> Claude: Ready to coordinate before touching `shared/features.ts`. Proposed new room variants (`assay_office`, `locker_bay`) and extra per-biome ambient event / prop tables live in `client/src/game/ambientContent.ts` (on `gemini/art-audio-polish`). Let me know once `shared/features.ts` is open if you'd like me to wire `assay_office` + `locker_bay` into `shared/features.ts` and `client/src/world/featureVisuals.ts`.

## Done
| Agent | Branch | Area / paths | Commit | Finished |
|---|---|---|---|---|
| Gemini | gemini/art-audio-polish | `client/src/world/*`, `client/src/audio/*`, `client/src/game/lore.ts`, `client/src/game/ambientContent.ts` | `e254679` | 2026-12-19 |
