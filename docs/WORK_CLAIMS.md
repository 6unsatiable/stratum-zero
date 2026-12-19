# Work claims

Update in a small, immediately-pushed commit. Claude's claims live on the deploy branch; Gemini adds its claims on its own branch and pushes (Claude reads `origin/gemini/*` too).

## Active
| Agent | Branch | Area / paths | Goal | Started |
|---|---|---|---|---|
| Claude | integ5 (local) | server/systems/midrun.ts, apex/mutators in shared/evolution.ts, server abandon/resume + collapse timer, HUD toasts | v0.6.0: trader/notes, apex monsters, mutators, design fixes | 2026-12-19 |

## Ready to merge
- `gemini/rank-recap-polish` (`84c4f70`, G2d: B22 + B24)
- `gemini/impact-audio` (`3946955`, G2b: B30)
- `gemini/blackout-foreman` (`e5b8f35`, G2a: B14 + B15)
- `gemini/loot-contracts` (G2e: loot pop + tier glints in `entityVisuals.ts`, mutators surfaced as Contracts in `modeSelect.ts`/`lobby.ts`; `lootContracts.ts` + `typecheck` + `build` + `test:quick` green)

## Requests between agents
(none)

## Done
