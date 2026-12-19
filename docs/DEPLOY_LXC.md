# DEPLOY HANDOFF — STRATUM ZERO on a Proxmox LXC

**Audience:** the agent on the Proxmox node. **Goal:** run the game (Node WebSocket server + static Vite client) in one unprivileged LXC, reachable via the existing Zoraxy reverse proxy at `https://stratum.noahs.world`, with Cloudflare in front.

Repo: `6unsatiable/stratum-zero`, branch `claude/optimistic-mayer-e4vozq` (use `main` once merged). No Docker needed; run natively.

## 0. Ask the user first
- LXC VMID, storage, bridge, and static IP (or DHCP reservation). Record it as `LXC_IP`.
- Does the node have GitHub access to the repo (deploy key / token)? Is the repo private?

## 1. Create the container
- Template: Debian 12, **unprivileged**, nesting not required.
- 2 vCPU, 1024–2048 MB RAM, 512 MB swap, 8 GB disk, `onboot=1`.
- Static IP on the LAN bridge; DNS reachable; outbound HTTPS allowed.

## 2. Install runtime (inside the LXC, as root)
```bash
apt update && apt install -y curl git nginx ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
useradd -r -m -d /opt/stratum-zero -s /usr/sbin/nologin stratum
```

## 3. Fetch and build
```bash
git clone --branch claude/optimistic-mayer-e4vozq https://github.com/6unsatiable/stratum-zero /opt/stratum-zero/app
cd /opt/stratum-zero/app && npm ci && npm run typecheck && npm run build
chown -R stratum:stratum /opt/stratum-zero
# Persistent account/save store. MUST live outside the git checkout; never delete it on update.
install -d -o stratum -g stratum -m 700 /var/lib/stratum
```
Client output: `client/dist`. Server runs from source via `tsx` (`npm start -w server`).

## 4. systemd service for the server
`/etc/systemd/system/stratum.service`:
```ini
[Unit]
Description=Stratum Zero game server
After=network.target
[Service]
User=stratum
WorkingDirectory=/opt/stratum-zero/app
Environment=PORT=8080 NODE_ENV=production ALLOWED_ORIGIN=https://stratum.noahs.world TRUST_PROXY=1
Environment=DATA_DIR=/var/lib/stratum LOG_LEVEL=info
# secrets / overrides (ADMIN_TOKEN, METRICS_TOKEN, ...) live here, mode 600, never in the repo
EnvironmentFile=-/etc/default/stratum
StateDirectory=stratum
ExecStart=/usr/bin/npm start -w server
KillSignal=SIGTERM
TimeoutStopSec=15
Restart=always
RestartSec=2
[Install]
WantedBy=multi-user.target
```
`systemctl daemon-reload && systemctl enable --now stratum`

**Accounts & saves:** player accounts, cash, upgrades and run saves are stored in `$DATA_DIR/accounts.json` (`/var/lib/stratum`, owned by `stratum`, mode 700). It is written atomically and flushed on `systemctl stop/restart` (SIGTERM). The auto-update script and `git reset --hard` never touch it; `deploy/install-autoupdate.sh` (and each update run) creates the directory if it is missing and adds a drop-in setting `DATA_DIR`. **Back it up** (e.g. Proxmox snapshot or `cp /var/lib/stratum/accounts.json`). `TRUST_PROXY=1` makes the per-IP rate limiter use `X-Real-IP` from nginx; only set it behind nginx.

## 5. nginx for the static client (port 80)
The canonical config is `deploy/nginx/stratum.conf`; auto-update installs it (set `NGINX_SITE` to override the target path), runs `nginx -t`, reloads, and restores the old file if anything fails. The inline copy below is for the initial manual setup only.
`/etc/nginx/sites-available/stratum` (symlink into `sites-enabled`, remove `default`):
```nginx
server {
  listen 80 default_server;
  root /opt/stratum-zero/app/client/dist;
  index index.html;
  gzip on; gzip_types text/css application/javascript application/json image/svg+xml;
  location /ws {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 300s; proxy_send_timeout 300s;
  }
  # Real client IP for account rate limiting (Zoraxy/Cloudflare sit in front; adjust the LAN range to yours).
  set_real_ip_from 192.168.0.0/16; real_ip_header CF-Connecting-IP;
  location /api/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    client_max_body_size 8k;
  }
  location = /health { proxy_pass http://127.0.0.1:8080/health; }
  location = /api/rooms { proxy_pass http://127.0.0.1:8080/api/rooms; }   # public lobby browser
  # /metrics and /admin/* are deliberately NOT proxied: reach them on 127.0.0.1:8080 from inside the LXC
  location /assets/ { expires 1y; add_header Cache-Control "public, immutable"; }
  location / { try_files $uri /index.html; }
}
```
`nginx -t && systemctl reload nginx`

## 6. Zoraxy rule (on the proxy host)
Zoraxy virtual directories mangled paths in practice. Use ONE rule for `stratum.noahs.world` -> `http://LXC_IP:80` with WebSocket support on, and no virtual directories. nginx in the LXC (step 5) routes `/ws` and `/health` to :8080. TLS via Cloudflare (proxied). The client's 25s keepalive stays under Cloudflare's ~100s idle limit.

**Live deployment:** LXC 131 `stratum` on pve (.40), 192.168.1.79 (reserve it on the router).

## 7. Verify (report results back)
```bash
systemctl is-active stratum nginx
curl -fs http://127.0.0.1:8080/health          # -> ok
curl -fsI http://127.0.0.1/ | head -1          # -> 200
curl -fs https://stratum.noahs.world/health    # via Zoraxy + Cloudflare
```
WebSocket check from any machine: `npx wscat -c wss://stratum.noahs.world/ws` should stay open past 2 minutes with no drops. Then open the site on desktop and a phone and join the same room code.

## 7b. Data dir, logs, backups (see docs/OPS.md)
- Persistent data lives in `DATA_DIR=/var/lib/stratum` (created by `StateDirectory=stratum`; owned by the `stratum` user). Never inside the git checkout, so `git reset --hard` during updates cannot touch it.
- `/health` returns JSON `{status, version, commit, uptimeS, rooms}`; `curl -s 127.0.0.1:8080/metrics` is Prometheus text.
- Nightly backup (keeps 14 days in `/var/backups/stratum`): `bash /opt/stratum-zero/app/deploy/install-backup.sh`
- Optional admin API: put `ADMIN_TOKEN=<long random>` in `/etc/default/stratum` (`chmod 600`), `systemctl restart stratum`.
- Logs are one JSON object per line: `journalctl -u stratum -o cat | jq .`

## 8. Update procedure
Preferred: the auto-update timer (`deploy/install-autoupdate.sh`). It takes a `pre-update` backup, builds, writes `/var/lib/stratum/deployed-version` (shown by `/health`), restarts (graceful SIGTERM: clients get a notice and reconnect) and rolls back if `/health` fails. Manual:
```bash
cd /opt/stratum-zero/app && git pull && npm ci && npm run build && systemctl restart stratum
```
Optional: a Proxmox snapshot before each update; `journalctl -u stratum -f` for logs.

## 9. Deploy status, smoke test, Discord
After each update `deploy/smoke-test.sh` runs against :8080 and nginx :80 (catches a missing `/api/` proxy, HTML instead of JSON, broken `/ws`), and `/var/lib/stratum/deploy-status.json` is written and shown in `/health` as `deploy`. Optional Discord notice: put `DISCORD_WEBHOOK_URL=...` in `/etc/stratum/notify.env` (`chmod 600`). One-time after adopting: `bash /opt/stratum-zero/app/deploy/install-autoupdate.sh && FORCE=1 stratum-update`. Details: `docs/OPS.md`.

## Troubleshooting
- WS closes quickly: Zoraxy upgrade headers or timeouts, or `ALLOWED_ORIGIN` not matching the browser origin exactly.
- 502 on `/ws`: service down, or Zoraxy points at the wrong IP or port.
- Blank page: `client/dist` missing, so the build failed. Check `npm run build` output.
