# DEV LXC SETUP: for the Proxmox agent

Goal: create a second container, `stratum-dev`, where the owner runs the Antigravity (Gemini) CLI to work on this repo alongside the Claude agent. It must never touch the live game container (CT 131 `stratum`, 192.168.1.79), its data, nginx, Zoraxy rule or auto-update timer.

Rules for you: ask the owner nothing routine; report results at the end; never print or store secrets in this repo or chat; stop only processes you started.

## 1. Container
- New unprivileged LXC, Debian 12 or Ubuntu 24.04, hostname `stratum-dev`, next free CT ID (NOT 131).
- 4 cores, 6 GB RAM, 1 GB swap, 40 GB disk (Playwright/Chromium and node_modules are large). Nesting on, features `nesting=1`. DHCP reservation on the router for its IP.
- Start at boot. Add a snapshot `fresh-install` once step 5 passes.

## 2. Packages (as root)
```bash
apt-get update && apt-get install -y git curl ca-certificates build-essential ffmpeg tmux jq unzip
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs   # Node 22, npm 10
useradd -m -s /bin/bash dev && loginctl enable-linger dev
```
Chromium for tests: as `dev`, after cloning, `npx playwright install --with-deps chromium` (the repo's e2e needs it).

## 3. Repo (as `dev`)
```bash
git clone https://github.com/6unsatiable/stratum-zero ~/stratum-zero && cd ~/stratum-zero
git fetch origin && git checkout -b gemini/main-workspace origin/claude/optimistic-mayer-e4vozq
npm ci && npm run typecheck && npm run test:quick
```
Git identity: `git config user.name "Gemini (dev LXC)"` and `git config user.email "gemini-dev@users.noreply.github.com"` (no personal email).

GitHub access: the OWNER creates a fine-grained token limited to repo `6unsatiable/stratum-zero` with Contents read/write and Metadata read. Put it in `/home/dev/.git-credentials` (mode 600) via `git config --global credential.helper store`, or `~/.config/gh/` if using `gh`. Never write it anywhere in the repo, never echo it. No admin, no workflow, no secrets scopes.

## 4. Isolation from live (important)
- Do NOT run `deploy/install-autoupdate.sh`, `install-backup.sh`, or anything from `docs/DEPLOY_LXC.md` here.
- Do NOT add a Zoraxy/Cloudflare route to this container. LAN only.
- Dev server env (`~/.stratum-dev.env`): `PORT=8090`, `DATA_DIR=/home/dev/stratum-data` (own accounts, never copy live data), `STRATUM_SEED=424242` for tests. Run with `npm run dev` (client Vite on its default port; open `http://<dev-ip>:5173` from a phone for mobile tests). Allow the ports 5173 and 8090 on the LAN only.
- Never set `DISCORD_WEBHOOK_URL` or the live `ADMIN_TOKEN` here.

## 5. Antigravity CLI
- Install Antigravity CLI as the owner directs (their account/auth; do not store the credentials in the repo). Run it inside `tmux` as `dev` from `~/stratum-zero`.
- The repo already has `GEMINI.md` and `docs/AGENTS.md`. First prompt to give it: "Read docs/OWNER_RULES.md, docs/AGENTS.md, docs/AGENT_HANDOFF.md, docs/WORK_CLAIMS.md, then follow docs/MULTI_AGENT.md."
- Verify: `npm run test:quick` passes, `npm run dev` serves, `curl localhost:8090/health` returns ok, and Chromium launches headless (`npx playwright --version`).

## 6. Report back
Container ID and IP, disk/RAM, that steps 1 to 5 passed (with outputs), confirmation that nothing on CT 131 changed, and where the owner should paste the GitHub token.
