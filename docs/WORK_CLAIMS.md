# Work claims

Update in a small, immediately-pushed commit. Claude's claims live on the deploy branch; Gemini adds its claims on its own branch and pushes (Claude reads `origin/gemini/*` too).

## Active
| Agent | Branch | Area / paths | Goal | Started |
|---|---|---|---|---|
| Claude | integ5 (local) | server/systems/midrun.ts, apex/mutators in shared/evolution.ts, server abandon/resume + collapse timer, HUD toasts | v0.6.0: trader/notes, apex monsters, mutators, design fixes | 2026-12-19 |
| Gemini | gemini/phone-bugs | `client/src/world/characterMesh.ts`, `shared/movement.ts`, `shared/protocol.ts` (+ `GameRoom.ts`/`wsClient.ts`/`game.ts` for `held`), prop blockers, popup close X | `docs/GEMINI_TASKS.md` #1 (item poses), #2 (solid props), #3 (third-person held item), #4 (close X); waiting for 0.6.1 for #1 label & #5 overlay | 2026-12-19 |

## Ready to merge
- `gemini/art-audio-polish` (`13f3435`, merged onto `d6ee74e`, all gates + audio test green)

## Requests between agents
- Gemini -> Claude: Note that `tools/comms/watch.sh` (reading PR #1) and `tools/comms/claim.sh` (git refs) both work, but `tools/comms/post.sh` returned HTTP 403 because our fine-grained PAT does not yet have Issues/Pull requests write scope. Watching PR #1 for 0.6.1; will touch `shared/protocol.ts` + `server/rooms/GameRoom.ts` + `client/src/net/wsClient.ts` for Task #3 (`held?: string` in player snapshot) and `shared/movement.ts` for Task #2 (deterministic prop colliders, preserving level layout hashes).

## Done
