# OPS — running STRATUM ZERO in production

Code: `server/ops/*` (logging, metrics, watchdog, admin, shutdown), `server/social/*` (rooms/chat), `deploy/*`, `tools/loadtest.mjs`. Setup of the LXC itself: `docs/DEPLOY_LXC.md`.

## Environment variables
| Var | Default | Purpose |
|---|---|---|
| `PORT` | 8080 | HTTP + WS port |
| `DATA_DIR` | `/var/lib/stratum` | persistent data (accounts/saves from other modules), backups source, `deployed-version` |
| `LOG_LEVEL` | info | `debug\|info\|warn\|error` |
| `ADMIN_TOKEN` | unset | enables `/admin/*` (404 when unset). Keep in `/etc/default/stratum` (mode 600) |
| `METRICS_TOKEN` | unset | if set, `/metrics` requires `Authorization: Bearer <token>` |
| `TICK_STALL_MS` / `TICK_SLOW_MS` | 2000 / 40 | watchdog thresholds |
| `REQUIRE_READY` | 0 | `1`: host cannot start until all connected players are ready |
| `GIT_COMMIT`, `VERSION_FILE` | – | override the commit shown by `/health` |

## Endpoints
- `GET /health` → `{"status":"ok","version","commit","branch","deployedAt","uptimeS","rooms","deploy":{commit,time,ok,checks,lastError}|null}` (503 + `shutting_down` during shutdown). Used by auto-update for rollback.
- `GET /metrics` (Prometheus text): `stratum_rooms`, `_rooms_in_run`, `_players`, `_ws_clients`, `_tick_ms_avg`, `_tick_ms_max` (60 s window), `_event_loop_lag_ms`, `_snapshot_bytes_per_second`, `_out_bytes_per_second`, `_memory_rss_bytes`, `_uptime_seconds`, plus error counters (`_unhandled_rejections_total`, `_tick_stalls_total`, `_rooms_crashed_total`, …). Not proxied by nginx; scrape on `127.0.0.1:8080`.
- `GET /api/rooms` (public, cached 1 s): open public lobbies `{rooms:[{code,players,max,host}]}`.
- Admin (`Authorization: Bearer $ADMIN_TOKEN`, localhost only):
  ```bash
  curl -H "Authorization: Bearer $ADMIN_TOKEN" localhost:8080/admin/rooms
  curl -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"room":"ABCDE","player":"Bob"}' localhost:8080/admin/kick
  curl -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"text":"Restart in 5 min"}' localhost:8080/admin/notice   # optional "room"
  ```

## Versioning and changelog
Standing rule: every push bumps the root `package.json` `version` and adds a matching `## [x.y.z]` entry at the top of `CHANGELOG.md`. `/health` reports `version` (root `package.json`) plus the deployed `commit`; the client shows `vX.Y.Z (shortcommit)` on the title screen (injected by vite `define`, `dev` when no git). `scripts/gen-changelog.mjs` regenerates `client/src/changelog.ts` (client `prebuild`); CI runs `scripts/check-changelog.mjs` (and a staleness check) and fails game-code pushes without a bump. Locally: `npm run check:changelog`.

## Deploy status, smoke test, notifications
- `deploy/auto-update.sh` order (full mode; see "Fast deploys" below for the shortcuts): reset, `npm ci`, typecheck, build, install `deploy/nginx/stratum.conf` (to `$NGINX_SITE`, default: auto-detected existing site, else `/etc/nginx/sites-available/stratum`; previous file backed up), `nginx -t`, reload, restart service, wait for `/health`, run `deploy/smoke-test.sh` against `127.0.0.1:8080` and nginx on `127.0.0.1:80`. Any failure restores the previous nginx config and rolls the code back.
- `deploy/smoke-test.sh [BASE...]` (default `http://127.0.0.1`): `/health` status+commit, `/api/rooms` is JSON (not the SPA fallback), key-only account `smoke_<random>` register + key-login + `/api/me` + logout, `/ws` handshake with app-level keepalive. Prints `SMOKE FAIL: <reason>` and exits 1 on failure. Registration is rate limited (5/h per IP) so only the first base registers; a 429 skips the account round trip. The server deletes `smoke_*` accounts older than 10 min (sweep every 5 min). Run by hand: `bash /opt/stratum-zero/app/deploy/smoke-test.sh http://127.0.0.1:8080 http://127.0.0.1`.
- `/var/lib/stratum/deploy-status.json` `{commit,time,ok,checks,lastError}` is written after every deploy attempt (success or rollback) and exposed read-only as `deploy` in `GET /health` (whitelisted fields, URLs scrubbed, no secrets). Override path with `DEPLOY_STATUS_FILE`.
- Discord (optional): create `/etc/stratum/notify.env` (mode 600, root) containing `DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/...`. The updater posts a one-line result via curl. The URL lives only on the LXC, never in the repo or status file. Unset or missing file = no notification.
- Updater changes only take effect on the run after they are installed (the running script is the old copy). After first adopting this version run `FORCE=1 stratum-update` once to apply the nginx config and smoke test to the current commit.

## Fast deploys (standing, always-apply speedups)
- **Poll every 30 s.** `stratum-update.timer` runs `OnUnitActiveSec=30s` (`AccuracySec=5s`). A tick with nothing new costs one `git ls-remote` (no fetch, no node, no backup). After a successful deploy the updater rewrites the installed timer from 1 min to 30 s by itself (`selfupdate`), so no manual step is needed; `install-autoupdate.sh` does it for fresh installs.
- **Deploy mode from `git diff --name-only <deployed> <target>`** (logged as `deploy mode: ...`):
  | changed paths | action |
  |---|---|
  | only `docs/`, `*.md`, `e2e/`, `.github/`, `scripts/`, `tools/`, backup/install scripts | **none**: reset + record status/version only. No install, build or restart. |
  | `client/` only (plus the above) | **client**: typecheck + client build (or prebuilt dist), **no server restart** |
  | `deploy/nginx/` | adds the nginx install/reload step |
  | `package-lock.json` | `npm ci` (otherwise `npm ci` is skipped) and full restart |
  | anything else (`server/`, `shared/`, root config, ...) | **full**: build + restart. `shared/` is deliberately not "client-only" because the server imports it. |
  `FORCE=1`, an unknown diff and every rollback take the full path (npm ci, full build, restart, no waiting). `/health` `commit` follows `deployed-version` without a restart (server re-reads it when its mtime changes), so the smoke test still verifies the new commit after a no-restart deploy.
- **Prebuilt client (optional).** `.github/workflows/build.yml` builds `client/dist` on every push to `claude/optimistic-mayer-e4vozq` and publishes release `client-<sha>` with `client-dist.tar.gz` + `client-dist.sha256` (newest 20 kept). The updater downloads it, verifies sha256, rejects unsafe archives (absolute/`..`/links) and requires `BUILD_COMMIT == target commit`, then swaps it into `client/dist`. Any failure (no CI, 404, mismatch) falls back to a local build. If the target commit contains `build.yml` the updater waits up to `PREBUILT_WAIT` (default 90 s, polling every 10 s) for CI to publish; otherwise it tries once. Env: `PREBUILT=0` disables, `PREBUILT_URL_BASE` overrides `https://github.com/<owner>/<repo>/releases/download`. Private repo: put a read-only token in `/etc/stratum/github-token` (mode 600, root); it is passed to curl via stdin config, never on a command line. Public repos need nothing.
- **Gentle restarts.** Before restarting the game server (full mode only) the updater polls `/health` `rooms`. If rooms > 0 it writes a one-line message to `$DATA_DIR/update-pending`; the server (`server/ops/updateNotice.ts`) repeats it every 45 s to every room via the existing `notice` message ("Server update ready - it restarts when games end ..."), so no protocol change and no admin token needed. It waits up to `RESTART_MAX_WAIT` seconds (default 600; `0` = never wait; `ROOM_POLL_S` poll interval, default 10), then posts a final "restarting in a few seconds" notice and restarts anyway (graceful shutdown flushes saves, clients reconnect, run checkpoints allow Resume). `FORCE=1` and rollbacks skip the wait. The lock is held while waiting, so later timer ticks exit immediately. Set the env in the systemd unit (`systemctl edit stratum-update`), e.g. `Environment=RESTART_MAX_WAIT=1200`.

## Reliability behaviour
- **Crash safety:** each room tick and each message handler is wrapped in try/catch; `unhandledRejection`/`uncaughtException` are logged (and counted), not fatal. If >20 stray errors occur in 60 s the process exits so systemd restarts it.
- **Watchdog (1 Hz):** warns on slow rooms (EMA tick > 40 ms), logs `room tick stalled` if a room's loop hasn't run for 2 s, and **quarantines** a room whose ticks fail 40 times in a row (players get a notice, socket closed 1011, room removed) so it cannot affect others.
- **Graceful shutdown (SIGTERM/SIGINT):** stop accepting, notice to all rooms, run registered flush hooks (`registerShutdownFlush(name, fn)` in `server/ops/lifecycle.ts` — accounts/saves modules should register here), close sockets with 1012 (clients auto-reconnect), exit 0. Hard exit after 8 s.

## Backups & restore
- Install: `bash deploy/install-backup.sh` (timer at ~03:17 daily). Archives: `/var/backups/stratum/stratum-nightly-*.tar.gz`, pruned after 14 days (`KEEP_DAYS`). SQLite files (`*.sqlite|*.db`) are snapshotted with `sqlite3 .backup` when `sqlite3` is installed. Auto-update also takes a `pre-update` backup.
- Run now: `sudo stratum-backup manual`; list: `ls -lh /var/backups/stratum`.
- **Restore:** `sudo stratum-restore /var/backups/stratum/<archive>.tar.gz` — stops the service, moves the current data to `/var/lib/stratum.before-restore.<ts>` (never deleted automatically), extracts, fixes ownership, restarts, checks `/health`. Manual equivalent: `systemctl stop stratum; mv /var/lib/stratum{,.old}; mkdir /var/lib/stratum; tar -C /var/lib/stratum -xzf <archive>; chown -R stratum: /var/lib/stratum; systemctl start stratum`.
- Off-box copy is advisable: `rsync -a /var/backups/stratum/ nas:/backups/stratum/` from cron, or a Proxmox snapshot/PBS job for the LXC.

## Load testing
```bash
node tools/loadtest.mjs --spawn --bots 160 --secs 20            # local server on a random port
node tools/loadtest.mjs --url ws://192.168.1.79:8080/ws --bots 40 # against a running server (needs /metrics reachable)
```
Bots (4/room) walk and swing at 20 Hz; the tool prints snapshots/s and KB/s per bot, mean/worst tick time (budget 50 ms) and event-loop lag; exit code 2 if over budget.
Reference (dev container, 1 vCPU share): 160 bots / 40 rooms → worst tick 3 ms, mean 0.1 ms, lag ≤1 ms, ~42 KB/s per client down, 92 MB RSS. Bots die in about 15 s (no AI), so rooms drop to the ended phase; use short `--secs` for steady-state numbers.

## Findings outside the ops/social code (for the owners)
- Snapshot payload is ~2.3 KB × 20 Hz ≈ 42 KB/s per client (JSON, 4 decimals on positions, every entity every tick). Delta/quantised snapshots would cut egress 3-5×; this is the dominant cost at scale, not CPU.
- `GameRoom.join` is not wrapped by its own try/catch inside the room; `server/index.ts` now guards it.

## Troubleshooting
- Players report disconnect storms: `journalctl -u stratum -o cat | jq 'select(.level!="info")'`; check `stratum_event_loop_lag_ms` and `stratum_tick_ms_max`.
- `/health` 503 → shutting down; loops of `FAILED, rolling back` in `journalctl -u stratum-update` → bad commit is remembered in `/var/lib/stratum-bad-commit`.

### Updater safety notes
- `/var/lib/stratum-deploy-incomplete` exists while a deploy or rollback is running. If it is still there at the start of a run (updater killed, or rollback failed) the next run does a full redeploy (npm ci, build, restart) instead of trusting `git diff`.
- Put `[urgent]` in a commit subject to skip the wait for rooms to empty (security fixes). Otherwise a restart waits up to `RESTART_MAX_WAIT` (600 s).
- A stale `update-pending` file (older than 30 min) is ignored by the server and removed at the start of each updater run.
- Prebuilt client: the checksum and `BUILD_COMMIT` marker come from the same GitHub release, so they guard against corruption and wrong builds, not against someone who can publish releases. For a private repo the plain release URL does not accept a token, so the updater falls back to a local build.
