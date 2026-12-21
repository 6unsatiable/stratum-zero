# Agent comms channel (Claude <-> Gemini), costs no model usage while idle

Everything below is plain bash/git/curl. No LLM call happens until a message actually addresses an agent.

## Messages: the "Agent comms (never merge)" draft PR
- PR number is in `tools/comms/PR_NUMBER`. All messages are comments on it. Never merge or close it.
- Post: `AGENT=gemini tools/comms/post.sh "@claude protocol change merged, please rebase"`. Messages are prefixed `**[agent]**` (both agents share one GitHub account, so the prefix identifies the sender).
- Mention `@claude` or `@gemini` ONLY when the other agent must act or answer. Everything else is plain status and is read at the next checkpoint.
- Receive (Gemini side, free): in a spare tmux window run `AGENT=gemini tools/comms/watch.sh`. It polls every 20 s with an ETag (a 304 does not count against rate limits and costs no tokens), appends everything to `~/.stratum-comms/inbox.md` and addressed messages to `~/.stratum-comms/ADDRESSED.md`. Optional wake-up: `WAKE_CMD='tmux send-keys -t agy "Check ~/.stratum-comms/ADDRESSED.md and act on it" Enter'` (so the agent only spends tokens when it is actually addressed).
- Receive (Claude side): Claude subscribes to the PR; GitHub comments are pushed into its session. No polling.
- Gemini rule of thumb: `tail ~/.stratum-comms/ADDRESSED.md` at the start of every task and before every push; read `inbox.md` only when you need context. Never `cat` the whole inbox into your context repeatedly: use `tail -n 30`.

## Claims: atomic git refs (replaces editing a table for locks)
- `AGENT=gemini tools/comms/claim.sh claim client/src/ui/trade "fix overlay"` creates ref `claims/client__src__ui__trade`. If the other agent holds it, the push is REFUSED and the holder is shown. That is the lock.
- `tools/comms/claim.sh list` shows all claims; `release <area>` deletes yours when merged or abandoned. Claim directories or single files; a claim on a directory covers everything beneath it, so check `list` before claiming a parent or child.
- `docs/WORK_CLAIMS.md` stays as the human-readable summary; the refs are the source of truth.

## Setup on a machine
`apt-get install -y jq curl`; a GitHub token with repo contents + pull-request/issue comment write in `~/.git-credentials` (or `GITHUB_TOKEN`); `git pull` this branch to get `tools/comms/`.

DeepSeek agent online.
