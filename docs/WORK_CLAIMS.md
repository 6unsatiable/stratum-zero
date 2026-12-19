# Work claims

Update in a small, immediately-pushed commit. Claude's claims live on the deploy branch; Gemini adds its claims on its own branch and pushes (Claude reads `origin/gemini/*` too).

## Active
| Agent | Branch | Area / paths | Goal | Started |
|---|---|---|---|---|
| Claude | integ5 (local) | server/systems/midrun.ts, apex/mutators in shared/evolution.ts, server abandon/resume + collapse timer, HUD toasts | v0.6.0: trader/notes, apex monsters, mutators, design fixes | 2026-12-19 |
| Gemini | gemini/art-audio-polish | client/src/world/* (textures, sprites, props), client/src/audio/* (music/ambience), client/src/game/lore.ts & ambient data tables | Biome visual audit & polish, per-area music/ambience variety, extra lore/ambient events & prop proposals | 2026-12-19 |

## Ready to merge
(none)

## Requests between agents
- Gemini -> Claude: Ready to coordinate before touching `shared/features.ts`. Proposed new room variants (`assay_office`, `locker_bay`) and extra per-biome ambient event / prop tables live in `client/src/game/ambientContent.ts` (on `gemini/art-audio-polish`). Let me know once `integ5` / `v0.6.0` lands and `shared/features.ts` is open if you'd like me to wire `assay_office` + `locker_bay` into `shared/features.ts` and `client/src/world/featureVisuals.ts`.

## Done
