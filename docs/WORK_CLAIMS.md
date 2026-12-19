# Work claims

Update in a small, immediately-pushed commit. Claude's claims live on the deploy branch; Gemini adds its claims on its own branch and pushes (Claude reads `origin/gemini/*` too).

## Active
| Agent | Branch | Area / paths | Goal | Started |
|---|---|---|---|---|
| Claude | integ5 (local) | server/systems/midrun.ts, apex/mutators in shared/evolution.ts, server abandon/resume + collapse timer, HUD toasts | v0.6.0: trader/notes, apex monsters, mutators, design fixes | 2026-12-19 |

## Ready to merge
- `gemini/art-audio-polish` (`13f3435`, art + audio polish, all gates green)
- `gemini/phone-bugs` (`7aae39f`, B01–B05 complete: item poses + touch interact label clamp, `shared/props.ts` solid collision, `snapshot.players[].held` + mirror/mate sync, 44px `×` close buttons, HUD hidden over panels; all gates + objects + leak + touch-ui green)
- `gemini/hud-calm` (`5bd4d0f`, GB complete: B06 scare-window + 1-slot toast queue, B08 unnamed first sight, B16 portrait pack+objective strip, B25 4-step training; `hudCalm.ts` + gates + Playwright 390x844/844x390 green)
- `gemini/combat-feedback` (GC complete, ready for review: B10 `client/src/ui/damageArc.ts` + capped hurt wash `<=0.35`, B13 `client/src/fx/haptics.ts` + Settings toggle + iOS fallback; `combatFeedback.ts` + typecheck + build green)

## Gemini Handoff (stopped near 5h limit)
- Done: `gemini/phone-bugs` (`7aae39f`), `gemini/hud-calm` (`5bd4d0f`), `gemini/combat-feedback` (pushed, see commit below).
- Left: none on B01–B05 / GB / GC; next Wave 2 UI/audio/content items (pings UX, opening beat, impact audio, Dread Card art) unstarted.
- Next step on reset: read `docs/AGENT_BRIEF.md`, check `~/.stratum-comms/ADDRESSED.md`, pull latest deploy branch, claim next Wave 2 package.
- Files touched in GC: `client/src/ui/damageArc.ts`, `client/src/fx/haptics.ts`, `client/src/fx/{feedback,juice,registry}.ts`, `client/src/game/{prefs,game}.ts`, `client/src/ui/{settingsUi,hud,ui.css}`, `client/test/combatFeedback.ts`, `CHANGELOG.md`.
- Claims: all Gemini claims released so Claude can merge and continue unblocked.
(none)

## Requests between agents
(none)

## Done
