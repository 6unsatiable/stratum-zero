# AGENT BRIEF (read this ONLY at session start; ~1 page; everything else on demand)

Game: STRATUM ZERO, co-op (1-4) split-reality extraction horror roguelike, browser desktop+phone. TS monorepo `shared` `server` `client`. Full rules: `docs/OWNER_RULES.md` (open only if unsure). Ranked work: `docs/IMPROVEMENT_PLAN.md` (top of list first). Comms: `docs/COMMS.md`.

## Hard rules
Server authoritative. Never leak private hallucination entities/audio to non-owners. Level gen only in `shared/levelGen.ts` with `shared/rng.ts` (no Math.random). Mobile: one low-res target + one dither blit, no SSAO/bloom/SSR, draw calls <400, dispose on floor swap. `shared/protocol.ts` change => server handlers + `client/src/net/wsClient.ts` same commit. No secrets/personal info anywhere. Never push the deploy branch (Gemini); work on your own branch; no PRs; claim paths before editing (`tools/comms/claim.sh`).
Push checklist: `npm run typecheck && npm run build && npm run test:quick`; changelog bullets under `## Unreleased`; Claude bumps version at merge.

## TOKEN BUDGET RULES (owner: be 100x more efficient)
1. Don't read large files or docs whole. `grep -n` / `rg` first, then read the lines you need (offset+limit). Never `cat` logs, CHANGELOG, README, HANDOFF or lockfiles. Use `docs/AGENT_HANDOFF.md` headings only (`grep -n '^#'`).
2. Command output: always bound it (`| tail -20`, `| head -40`, `--silent`, `2>&1 | tail`). Redirect long test/build output to a file and read only failures.
3. Fast loop only: `npm run test:quick` (9 s). Run full e2e/gates ONCE per push, never per edit, never twice for the same code. Run only the test that covers your change while iterating.
4. Screenshots cost a lot: take the minimum (1 per question), crop/scale to what is needed, view each only once, never re-view an unchanged scene. No screenshot galleries; compare numerically (pixel/element checks) where possible.
5. No recaps, no restating the task, no narrating each tool call. Keep plans and the final report short (about 5 lines: branch, commit, tests, risks), in full sentences. Never leave out a failure, skipped check or risk to stay short.
6. Batch independent tool calls in one message. Do not poll or sleep; use the comms watcher/webhook. Do not spawn sub-agents for lookups you can do in 2-3 calls; no redundant reviewers.
7. Edit with targeted replacements, not full-file rewrites. Don't re-read a file after editing it.
8. Reuse: before writing code, grep for an existing helper. Copy patterns from neighbouring files instead of studying the whole subsystem.
9. Mechanical work (renames, docs, test scaffolds, changelog) goes to the cheapest/lowest-effort model; save top effort for design and hard bugs.
10. Stop when the acceptance check passes. No extra polish passes unless the plan asks.

## Usage limits
If a usage/rate limit hits: push your branch, note status in `docs/WORK_CLAIMS.md`, and RESUME when it resets (schedule the relaunch; never wait for the owner). Continue the current package, then the next in `docs/IMPROVEMENT_PLAN.md`.
