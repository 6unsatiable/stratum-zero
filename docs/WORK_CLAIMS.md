# Work claims

Update in a small, immediately-pushed commit. Claude's claims live on the deploy branch; Gemini adds its claims on its own branch and pushes (Claude reads `origin/gemini/*` too).

## Active
| Agent | Branch | Area / paths | Goal | Started |
|---|---|---|---|---|
| Claude | integ5 (local) | server/systems/midrun.ts, apex/mutators in shared/evolution.ts, server abandon/resume + collapse timer, HUD toasts | v0.6.0: trader/notes, apex monsters, mutators, design fixes | 2026-12-19 |
| Gemini | gemini/hud-calm | `client/src/ui/hud.ts`, `client/src/ui/screens.css`, `client/src/game/{hints,tutorial,journal,shell,game}.ts` | GB HUD calm (B06, B08, B16 HUD half, B25) | 2026-12-19 |

## Ready to merge
- `gemini/art-audio-polish` (`13f3435`)
- `gemini/phone-bugs` (`7aae39f`, B01–B05 complete)
- `gemini/hud-calm` (GB: B06 scare-window + 1-slot toast queue, B08 unnamed first sight, B16 portrait HUD pack+objective strip, B25 4-step training; pending push hash)
(none)

## Requests between agents
(none)

## Done
