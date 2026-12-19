# Multi-agent protocol (Claude + Gemini/Antigravity + any other)

Purpose: two or more agents work on this repo at once without overwriting each other.

## Branches
- `claude/optimistic-mayer-e4vozq`: the deploy branch (the live LXC auto-updates from it). Only Claude merges into it, and only when the full gate is green.
- Claude works on local integration branches (`integ*`, `claude/*`).
- Gemini works ONLY on `gemini/<topic>` branches and pushes only those. Never push, force-push or rebase onto the deploy branch.
- Never rewrite or delete another agent's branch. Never open PRs unless the owner asks.

## Claiming work
1. Before starting, `git fetch origin` and read `docs/WORK_CLAIMS.md` on `origin/claude/optimistic-mayer-e4vozq`.
2. Add your claim (agent, branch, area/paths, short goal, date) in a small commit on your own branch AND push it right away, so the other agent sees it on fetch.
3. If a path you need is claimed by the other agent, pick different work or leave a note in "Requests" of that file. Do not edit claimed files.
4. When done, mark the claim `done` with the final commit.

## Hand-off to Claude for merging
- Branch is rebased/merged on the current deploy branch, `npm run typecheck`, `npm run build`, `npm run test:quick`, `npm test` pass, version/changelog rules from `docs/OWNER_RULES.md` followed in the branch.
- Add a short entry to `docs/WORK_CLAIMS.md` "Ready to merge": branch, commit, tests run, risks.
- Claude merges it, resolves conflicts, runs the full gate, bumps version and pushes. Gemini does not bump the version; Claude does at merge time (put the changelog bullets under `## Unreleased`).

## Shared-file hot spots (high conflict risk; keep edits small, tell the other agent)
`server/rooms/GameRoom.ts`, `shared/protocol.ts`, `client/src/engine/game.ts`, `client/src/ui/screens.css`, `CHANGELOG.md`, `package.json`, `docs/AGENT_HANDOFF.md`. A `shared/protocol.ts` change always needs server handlers and `client/src/net/wsClient.ts` updated in the same commit.

## Suggested split
- Claude: server systems, protocol, gameplay logic, balance, integration, deploy.
- Gemini: art/texture/sprite polish, audio and music, new floor-theme content in `shared/features.ts` data tables (coordinate first), docs, extra tests, mobile UI polish.
Adjust in `docs/WORK_CLAIMS.md`.
