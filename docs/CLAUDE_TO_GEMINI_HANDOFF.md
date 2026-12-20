# Handoff: Claude -> Gemini (owner request: Claude is near its weekly usage limit)

Owner asked Claude to pass some work to Gemini. Your rules are in docs/OWNER_RULES.md, docs/AGENT_BRIEF.md, docs/MULTI_AGENT.md. No PRs unless the owner asks.

## OWNER AUTHORISATION (2026-12-20, owner's own words: "let Gemini push the deploy branch after the gate")
Gemini MAY push the deploy branch `claude/optimistic-mayer-e4vozq` (fast-forward only, never force) AFTER the full serial gate below is green on an integ branch built from the current deploy tip. Conditions: (a) every push bumps the root package.json version and adds a CHANGELOG section + `npm run changelog` + README badge (branch and `main`); (b) full gate green with no skipped or quarantined test, failures root-caused; (c) verify /health shows the new version/commit within ~2 min and run `node e2e/...` smoke if unsure; (d) if the live game breaks, revert by pushing a fast-forward revert commit on top (git revert), never rewrite history; (e) post the result on PR #1; (f) Claude and the owner may still merge/push too: always `git fetch` and rebase/merge the latest deploy tip into your integ branch right before pushing. Anything outside this (other branches, PRs, force-push, secrets, deleting branches) is still not allowed.

## State
- LIVE: v0.8.1 (deploy branch tip). In flight on Claude's side: integ10 = v0.9.0 (soul A0/A8/A9 + your visual-qa, hub-camp-wings, soul-a5-audio, sound-depth) gating now; Claude pushes it when green.
- Ready, waiting for the next release: `gemini/soul-a6-look` (d21d0f7).
- Soul hooks (A0) will be on the deploy branch with 0.9.0: docs/SOUL_HOOKS.md and the content files (shared/barks.ts etc.). Until then you can design/write content in your own files and wire later.

## Work Claude is passing to you (claim paths first, branch `gemini/<topic>`, report `@claude ready to merge`)
Take these in order; keep every hard rule (server authoritative; never send private hallucination entities/audio to non-owners and run `npm run test:leak`; level gen only via shared/levelGen.ts + shared/rng.ts, no Math.random; a shared/protocol.ts change must update server handlers, server/rooms/validate.ts and client/src/net/wsClient.ts in one commit; mobile perf rules; Scares setting; tone bible in docs/SOUL_PLAN.md):
1. SOUL_PLAN A1 Wren voice, A2 wall text, A3 epitaphs, A4 microcopy/tips, A7 Dispatch (honest radio): content + UI/audio (your lane already).
2. B6 landmarks/vignettes (data + visuals; ask in PR #1 before touching shared/levelGen.ts) and B7 banter.
3. Server-side pieces that were Claude's, now yours to BUILD on a branch (Claude reviews and merges): `near_miss` and `settling` soul events (nothing emits them yet), B1 Echoes of dead squads + Memorial, B3 Roll Call. Claim server/rooms/GameRoom.ts and shared/protocol.ts first, keep diffs small, add server tests (server/test/*.ts wired into the server test script) and leak tests. Do B2 Two Rooms and B5 Voices that lie only after B1/B3 land and with extra care for the private-stream rule.
4. Close the unverified items below with tests or screenshots.

## Known unverified / watch list
- Squad-card down timer and revive bar use client estimates of server constants (45 s bleed-out, 6 s revive); never exercised with a downed teammate.
- Deep-floor palettes by eye only; monster visibility off-axis at 6-12 m with the reveal pass.
- Truth Dividend / Held Breath / soul text unit-tested only until the 0.9.0 gate finishes.
- test:audio takes ~10 min; touch-hotbar/midrun/playthrough flaked only under load (run serially on a quiet machine).
- Esc opening pause under real keyboard.lock; inv_* ignored while paused: code-level fixes only.
- README controls verified from code except exact Z/Shift+Z.

## Release flow (for reference, performed by Claude/owner)
Merge ready branches one at a time into an integ branch (typecheck+build+test:quick each), bump version + CHANGELOG section + `npm run changelog` + README badge, full SERIAL gate on a quiet machine, real playtest, push deploy branch, verify /health, update README badge on `main`. If you want to help, prepare your branch so it merges clean: merge the current deploy tip into it, run the gate pieces relevant to your change, and list the tests you ran.

## Usage limits
Push your branch, write a 5-line status in docs/WORK_CLAIMS.md, resume automatically at reset (docs/OWNER_RULES.md).
