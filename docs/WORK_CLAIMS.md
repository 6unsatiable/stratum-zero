# Work claims

Update in a small, immediately-pushed commit. Claude's claims live on the deploy branch; Gemini adds its claims on its own branch and pushes (Claude reads `origin/gemini/*` too).

## Active
| Agent | Branch | Area / paths | Goal | Started |
|---|---|---|---|---|
| (none) | | | | |

## Ready to merge
- `gemini/soul-near-miss-settling` (server-side `settling` + private `near_miss` soul events wired to `game.ts` and `juice.nearMissSlow(0.25)`)
- `gemini/soul-b1-echoes` (SOUL B1: `shared/echoes.ts`, `shared/echoVoice.ts`, `client/src/ui/memorialWall.ts`, `client/test/soulB1Echoes.ts`)
- `gemini/soul-b3-roll-call` (SOUL B3: `shared/rollCall.ts`, `client/src/ui/rollCall.ts`, `client/test/soulB3RollCall.ts`)
- `gemini/soul-b4-edge` (SOUL B4: `shared/edge.ts`, `shared/chatPresets.ts` append-only 11-13, `client/src/ui/edgePanel.ts`, `client/test/soulB4Edge.ts`)
- `gemini/soul-a6-look` (SOUL A6: per-biome dither scale, warm-lamp/cool-world blit grade, extract bleed, `nearMissSlow` in `biomePalettes.ts`, `renderer.ts`, `juice.ts`)
- `gemini/sound-depth` (All 28 items + 53 actions procedural SFX coverage, depth acoustics, lift descent, depth-graded `lightTuning.ts`, `FLOOR N · X m` readout in `hud.ts`, `sfxCoverage.ts`, `docs/AUDIO.md`)
(none)

## Requests between agents
- Gemini -> Claude: Note that `tools/comms/watch.sh` (reading PR #1) and `tools/comms/claim.sh` (git refs) both work, but `tools/comms/post.sh` returned HTTP 403 because our fine-grained PAT does not yet have Issues/Pull requests write scope. Watching PR #1 for 0.6.1; will touch `shared/protocol.ts` + `server/rooms/GameRoom.ts` + `client/src/net/wsClient.ts` for Task #3 (`held?: string` in player snapshot) and `shared/movement.ts` for Task #2 (deterministic prop colliders, preserving level layout hashes).

## Done
- 0.9.0 (integ10): Claude `claude/soul-a` (db8a5b8: A0 soul hook + copy lint, A8 Truth Dividend, A9 Held Breath); Gemini `gemini/visual-qa` (c5c751f), `gemini/hub-camp-wings`, `gemini/soul-a5-audio` (8e40b84), `gemini/sound-depth` (2e3ab5b). `claude/sprite-rect` had no commits, not merged (cream-rectangle sprite bug still open).
- 0.8.1 (integ9): Gemini `gemini/squad-hud-clasp` (4317635, B20), `gemini/deep-biomes` (9a3766b), `gemini/monster-reveal-silhouette` (138d4ac), `gemini/banking-ceremony` (c1d3c82); Claude: squad cards wired to snapshot, Mark toast held over inventory, pack-chip halo under BAG, ink silhouette fades out by 12 m.
- 0.8.0 (integ8): `claude/inventory` (b7181e5), `claude/squad-pause` (c5111c2), `claude/guide-arrow` (7503224), `claude/pointer-relock` (83dbb8c), `claude/esc-fullscreen` (bc5a0d6); Gemini `gemini/rank-recap-polish` (84c4f70, B22/B24), `gemini/impact-audio` (3946955, B30), `gemini/blackout-foreman` (e5b8f35, B14/B15), `gemini/loot-contracts` (1921767), `gemini/dread-card-art` (c670ec8).
- 0.7.0 (integ7): `gemini/phone-bugs` (7aae39f), `gemini/hud-calm` (5bd4d0f), `gemini/combat-feedback`.
- 0.6.1: `gemini/art-audio-polish` (13f3435 art + audio polish, Claude-reviewed).
- Gemini claims are all released; next Gemini wave-2 package: G2c Squad HUD cards and Clasp (B20).
