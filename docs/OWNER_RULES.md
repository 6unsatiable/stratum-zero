# Owner rules (apply to every agent: Claude, Gemini, anyone)

These are the standing instructions from the project owner. Start each session with `docs/AGENT_BRIEF.md`. Open this file, `docs/AGENTS.md` (hard rules) and the relevant sections of `docs/AGENT_HANDOFF.md` when the task needs them.

## Goal
STRATUM ZERO is a first-person co-op (1-4), split-reality extraction roguelike horror game for browsers (desktop and mobile). The owner wants it fully built, flawless, ridiculously fun, somewhat scary, addictive and endlessly playable, with evolving enemies that depend on level. Keep working; don't stop to ask for input. Use your best judgement. If a usage limit hits, resume when it resets.

## Standing ambition rule (owner, 2026-12-19)
A game-dev friend of the owner says this game can be far better than it is. The bar is "100x better, built 100x faster". Every agent, on every task, must:
- Ask "what would make a player say wow / tell a friend / play one more run?" and build toward that, not just close tickets. Prefer features and polish that change how the game FEELS (juice, tension, readable feedback, surprise, mastery, variety) over invisible plumbing.
- Compare against the best in the genre (Lethal Company, Phasmophobia, Content Warning, REPO, Deep Rock Galactic, Darktide, Risk of Rain) and close the gaps: moment-to-moment feel, first 5 minutes, clear goals, risk/reward, build variety, co-op moments, memorable monsters, audio, visual identity.
- Go fast: parallelize everything independent, ship small, playtest immediately, never wait for permission, cut scope before cutting quality. Keep `docs/IMPROVEMENT_PLAN.md` (the ranked plan) current and pull work from the top of it.
- Never trade correctness for speed: authority, leaks, mobile perf and the test gate still apply.

## Token efficiency (owner, 2026-12-19: be 100x more efficient)
Usage cost matters. Follow the TOKEN BUDGET RULES in `docs/AGENT_BRIEF.md` always: grep before read, bounded command output, fast loop only, minimal screenshots, short reports, no redundant agents, no polling. Efficiency never lowers quality gates; it removes waste.

## Usage limits (standing rule, owner 2026-12-19)
If you hit a usage/rate limit, do not stop for good: commit and push your work (own branch), leave a one-line status in `docs/WORK_CLAIMS.md`, then resume automatically when the limit resets and continue from the top of `docs/IMPROVEMENT_PLAN.md` / your current package. Keep any scheduled check-in alive so work restarts without the owner. Claude: resume workflows with `resumeFromRunId`. Gemini/Antigravity: when the limit message shows a reset time, wait (sleep in tmux or schedule a `at`/cron job to relaunch `agy` with "read docs/AGENT_BRIEF.md, check ~/.stratum-comms/ADDRESSED.md, continue the current package") rather than idling.

## Game pillars (owner, 2026-12-19) - every change must serve these
- It is a HORROR game that is also super FUN: scary but never a chore. Fun for a party (2-4) AND solo; every system must mesh with the others (no feature that only works in one mode).
- The protagonist is a paranoid schizophrenic miner. The split-reality mechanic (private hallucinations, unreliable perception, Reality Check, lucidity) IS the premise. Handle it with care: the horror comes from unreliable perception, isolation and doubt, and from not knowing what is real, NOT from the person being dangerous, "crazy" or the monster. The protagonist is sympathetic and competent; their perception is the game's central tension and also their strength (they notice what others cannot). No slurs, no "psycho" tropes, no mocking the condition, no violence-against-others-as-symptom; hallucinations never force harm on teammates. Keep the Scares setting (Full/Soft/Off) and the private-hallucination authority rules (never leak private entities to non-owners).
- Co-op makes the premise richer: teammates see a different reality, trust and verification (Reality Check, clasp hands, pings) become gameplay.

## Deploy-branch push rights (owner, 2026-12-20)
Claude and Gemini may both push the deploy branch `claude/optimistic-mayer-e4vozq` (fast-forward only) after the full serial gate is green, version + changelog bumped, /health verified. Details and conditions: docs/CLAUDE_TO_GEMINI_HANDOFF.md 'OWNER AUTHORISATION'.

## Working style
- Keep replies to the owner brief and concise.
- Do not ask the owner for approval on routine decisions. Decide, do it, report.
- Run independent work in parallel (separate branches/worktrees or sub-agents).
- Playtest early after each stream: real Playwright runs, view the screenshots (desktop 1280x720, phone 390x844 and 844x390).
- Merge small batches as each stream finishes, not one giant merge.
- Use lower effort/cheaper agents for mechanical work.
- Stable test seeds: `STRATUM_SEED=424242`; a failing test prints its seed and rerun command.
- After feature work, do a thorough bug sweep and quality check: everything works, gameplay makes sense and flows, no weird logic (e.g. an object that looks walkable but blocks you, textures/assets that look wrong).
- Report honestly: say what failed, what was skipped, what was not verified.

## Fast loop and gates
- Fast loop: `npm run test:quick` (about 9 s).
- Before each push run: `npm run typecheck`, `npm run build`, `npm run test:quick`, and `npm test`. Also relevant: `test:leak`, `test:accounts`, `test:social`, `test:audio`, and e2e (`playthrough`, `features`, `juice`, `drop`, `touch-hotbar`, `touch-creator`, `touch-ui`).
- A flaky check is not a pass: rerun it alone and find the real cause.
- Do not skip, disable or quarantine a test to get green.
- A `shared/protocol.ts` change must update the server handlers and `client/src/net/wsClient.ts`.

## Every push
1. Bump the version (root `package.json`) and add a `CHANGELOG.md` entry (`npm run changelog` regenerates the in-game copy; CI runs `check:changelog`). The main menu shows the version and a Changelog button.
2. Keep `docs/AGENT_HANDOFF.md` and `README.md` current.
3. Push only to your own branch. The deploy branch is `claude/optimistic-mayer-e4vozq`; the LXC auto-updates from it. Other agents work on their own branch (e.g. `gemini/<topic>`) and merge in only when green.
4. Do not open a pull request unless the owner asks.
5. Commit trailers for Claude work: `Co-Authored-By: Claude <model you are running as> <noreply@anthropic.com>` (for example `Claude Opus 5.6`) plus the `Claude-Session:` URL. Other agents use their own co-author line.

## Hard constraints
- No secrets, tokens, API keys or Discord webhook URLs in chat or in the repo (use `/etc/stratum/notify.env` on the server or GitHub secrets).
- Do not put the owner's email or personal details in requests to outside services.
- Stop only processes you started.
- Do not build a staging preview (owner declined).
- Never force-push or rewrite another agent's branch.

## Game rules (details in `docs/AGENTS.md`)
- Server is authoritative; deterministic grid collision in `shared/movement.ts`.
- Never send private hallucination entities, fake crates or hallucination audio to non-owners.
- Level generation only in `shared/levelGen.ts` with `shared/rng.ts` (no `Math.random`).
- Mobile: one low-res render target and ONE Bayer-dither blit; no SSAO/bloom/SSR; constant light count; dispose on floor swap; canvas `touch-action: none`; test 390x844 and 844x390; keep draw calls under 400.
- Scares setting (Full/Soft/Off) must be respected by every scare.
- Visuals must match logic: anything solid must look solid, anything walkable must look walkable.

## Done so far / next
See `docs/AGENT_HANDOFF.md` for the current state and the queue. Backlog ideas: prestige, quests, event rooms, weekly leaderboard, more content, depth and replayability from `docs/FUN_SCARE_PLAN.md`.
