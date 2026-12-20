# Standing rules for AI-assisted game projects (reusable template)

Copy this file into any game repo as `docs/OWNER_RULES.md` and fill the `<...>` blanks. It is game-agnostic.

## 1. Project brief (fill in)
- Game: `<name, one-line pitch, platforms, player count>`.
- Pillars (every change must serve them): `<e.g. scary AND fun, great solo and in a party, readable, fair>`.
- Sensitive themes (if any): `<how to portray them with care: what is allowed, what is banned, tone bible, banned words>`. Depict conditions and communities with respect; horror/drama must not come from stigma.
- Definition of done: builds, tests pass, playtested on desktop and phone, version + changelog bumped, docs current.

## 2. How agents work
- Keep replies to the owner brief. Decide, do, report; ask only for decisions that are truly the owner's.
- Report honestly: what failed, what was skipped, what was not verified. Never call a flaky or skipped test a pass.
- Parallelise independent work (separate branches/worktrees), but cap heavy jobs (browser tests) at 2-3 at once: overloaded machines cause false failures.
- Playtest early and after every stream (real browser, desktop + phone sizes); look at the screenshots.
- Ship small and merge often; one release = one coherent batch with a full gate.
- Use the cheapest model/effort for mechanical work; save top effort for design and hard bugs.

## 3. Token / usage efficiency
Grep before reading; read only the lines you need; never dump whole logs, lockfiles or changelogs; bound command output (`| tail -20`); iterate with the fast test loop and run the full gate once per release; minimal screenshots (one montage per area, view once); 5-line reports; batch independent tool calls; no polling or sleep loops (use watchers/webhooks); no redundant reviewer agents.

## 4. Usage limits (standing)
If a usage or rate limit hits: commit and push your branch, leave a 5-line status (done, left, exact next step, files) in the shared claims/status file, then resume automatically when the limit resets (scheduled relaunch/cron/resume token). Never wait for the owner.

## 5. Multi-agent protocol
- Own branch per agent (`<agent>/<topic>`); one deploy branch that only the release flow pushes (fast-forward, never force). No PRs unless the owner asks.
- Claim files/paths before editing hot spots (atomic git-ref claims or a claims file); release claims when merged.
- Message channel: a never-merged comms PR or file; mention the other agent only when action is needed. Free background watchers (plain bash/curl), not model polling.
- Division of labour: server/protocol/gameplay vs art/audio/UI/content; shared files (`protocol`, room/game core, global CSS, changelog, package.json) are hot spots: small diffs, tell the other agent.
- Permissions are explicit: an agent may push the deploy branch only if the owner said so in writing; record the authorisation in the rules file.

## 6. Quality gates
- Fast loop (seconds): typecheck + unit/quick tests. Full gate before each release, SERIAL, on a quiet machine: typecheck, build, unit/integration tests, leak/security tests, accounts/saves tests, audio render sanity (no NaN/clipping/silence), then every browser e2e one at a time (desktop + phone touch with REAL touch events), then a short real playtest.
- A failure: rerun it alone once; if it persists find the root cause (compare to the previous release); fix it. No skipping, disabling or quarantining tests to get green.
- Every bug fix gets a regression test. Every protocol/message change updates server handlers, validation and the client in the same commit.
- Deterministic test seeds; failure output prints the seed and the rerun command.

## 7. Release checklist
1. Merge ready branches one at a time into an integration branch (typecheck + build + quick tests after each); never commit conflict markers.
2. Bump the version, add a changelog section (credit authors), regenerate any in-game changelog, update README badge and handoff docs.
3. Full gate + playtest. Fast-forward push the deploy branch. Verify the live health endpoint shows the new version/commit.
4. If live breaks: push a revert commit on top; never rewrite history.
5. Post status on the comms channel.

## 8. Multiplayer / online defaults
Server authoritative; validate every client message (ranges, rates, types); never send hidden or private state to players who must not see it; reconnect/resume must survive malformed saved data (repair or set aside bad records, never drop everyone); test with real WebSocket clients, 2-4 players, solo and party; pausing, disconnects and wipes must not be exploitable.

## 9. Mobile / performance defaults
Test portrait and landscape phone sizes and a desktop size; touch targets >= 44 px; canvas `touch-action: none`; fixed light count, no heavy post-processing on mobile, one low-res target; draw-call and memory budgets with a soak test; dispose geometry/textures on level swap; respect accessibility settings (reduced motion, scare/intensity setting, photosensitivity warning, remappable keys).

## 10. Security and privacy
No secrets, tokens, keys, webhook URLs or personal data (names, emails) in the repo, chat, logs or requests to outside services; use env files and secret stores; least-privilege tokens; stop only processes you started; destructive or outward-facing actions need explicit owner approval.

## 11. Docs to keep current
`README` (short, with screenshots, controls, mechanics, tips; mirrors the default branch), `AGENT_BRIEF` (one-page rules and token budget), `OWNER_RULES` (this file filled in), `HANDOFF` (state, queue, known issues, how to release), `CHANGELOG`, `WORK_CLAIMS`/comms.

## 12. Handoff template (paste into a new session or hand to another agent)
```
State: <live version, deploy branch, what is in flight, where branches/worktrees are>
Ready to merge: <branch @ commit, tests run, risks>
Queue (ordered): <top 5 tasks with spec location>
Known issues / unverified: <list>
How to run/test/release: <commands, gate order, quiet-machine rule>
Permissions: <who may push what, owner authorisations with date>
Rules to re-read: OWNER_RULES, AGENT_BRIEF, MULTI_AGENT/COMMS
```
