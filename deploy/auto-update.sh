#!/usr/bin/env bash
# Pull-based auto deploy. Runs as root from a systemd timer inside the LXC.
# Fetches the tracked branch; if it moved: build, install nginx config (nginx -t + reload), restart,
# health-check, run deploy/smoke-test.sh, roll back on failure. Writes $DATA_DIR/deploy-status.json (served in /health
# as "deploy") and optionally notifies Discord (DISCORD_WEBHOOK_URL in /etc/stratum/notify.env).
# FORCE=1 re-deploys even if HEAD already equals the branch tip (use once after the updater itself changed).
set -euo pipefail
APP=${APP:-/opt/stratum-zero/app}
BRANCH=${BRANCH:-claude/optimistic-mayer-e4vozq}
USER_=${APP_USER:-stratum}
DATA_DIR=${DATA_DIR:-/var/lib/stratum}
mkdir -p "$DATA_DIR"; chown "$USER_:$USER_" "$DATA_DIR" 2>/dev/null || true
PORT_=${PORT:-8080}
NOTIFY_ENV=${NOTIFY_ENV:-/etc/stratum/notify.env}
STATUS_FILE=${STATUS_FILE:-$DATA_DIR/deploy-status.json}
LAST_ERROR=""; CHECKS_JSON="{}"
run() { runuser -u "$USER_" -- "$@"; }
cd "$APP"
# Root-run git (manual fixes) can leave root-owned files in .git; heal that so the stratum user can always fetch.
chown -R "$USER_:$USER_" "$APP/.git" 2>/dev/null || true
install -d -o "$USER_" -g "$USER_" -m 700 "$DATA_DIR"
exec 9>/run/stratum-update.lock; flock -n 9 || exit 0

run git fetch -q origin "$BRANCH"
OLD=$(run git rev-parse HEAD); NEW=$(run git rev-parse "origin/$BRANCH")
[ "$OLD" = "$NEW" ] && [ "${FORCE:-0}" != 1 ] && exit 0
BAD=/var/lib/stratum-bad-commit   # stays outside DATA_DIR so restores/backups never carry it
[ -f "$BAD" ] && [ "$(cat "$BAD")" = "$NEW" ] && [ "${FORCE:-0}" != 1 ] && exit 0
echo "[$(date -Is)] updating $OLD -> $NEW"
# safety net: snapshot player data before replacing code (best effort; /usr/local/bin/stratum-backup from install-backup.sh)
command -v stratum-backup >/dev/null && DATA_DIR="$DATA_DIR" stratum-backup pre-update || true

write_version() {
  printf '{"commit":"%s","branch":"%s","deployedAt":"%s"}\n' "$1" "$BRANCH" "$(date -Is)" > "$DATA_DIR/deployed-version.tmp"
  mv "$DATA_DIR/deployed-version.tmp" "$DATA_DIR/deployed-version"; chown "$USER_:$USER_" "$DATA_DIR/deployed-version" 2>/dev/null || true
}

# ---- nginx site: canonical config lives in deploy/nginx/stratum.conf ----
detect_nginx_site() {
  [ -n "${NGINX_SITE:-}" ] && { echo "$NGINX_SITE"; return; }
  local f
  for f in /etc/nginx/sites-available/stratum /etc/nginx/sites-available/stratum.conf /etc/nginx/conf.d/stratum.conf /etc/nginx/sites-available/default; do
    # an existing file that already proxies to the game server is the one the LXC uses
    [ -f "$f" ] && grep -q '127.0.0.1:8080\|/ws' "$f" 2>/dev/null && { echo "$f"; return; }
  done
  echo /etc/nginx/sites-available/stratum
}
NGINX_BAK=""; NGINX_TARGET=""; NGINX_HAD=0; NGINX_LINK=""; NGINX_LINK_HAD=0; NGINX_DEFAULT_WAS=""
nginx_install() {
  [ -f "$APP/deploy/nginx/stratum.conf" ] || { echo "no nginx config in repo, skipping"; return 0; }
  command -v nginx >/dev/null || { echo "nginx not installed, skipping nginx step"; return 0; }
  NGINX_TARGET=$(detect_nginx_site)
  NGINX_BAK=$(mktemp); NGINX_HAD=0
  [ -f "$NGINX_TARGET" ] && { cp -p "$NGINX_TARGET" "$NGINX_BAK"; NGINX_HAD=1; }
  mkdir -p "$(dirname "$NGINX_TARGET")"
  sed "s#/opt/stratum-zero/app#$APP#g; s#127\\.0\\.0\\.1:8080#127.0.0.1:$PORT_#g" "$APP/deploy/nginx/stratum.conf" > "$NGINX_TARGET.new" && mv "$NGINX_TARGET.new" "$NGINX_TARGET"
  case "$NGINX_TARGET" in /etc/nginx/sites-available/*)
    NGINX_LINK="/etc/nginx/sites-enabled/$(basename "$NGINX_TARGET")"
    [ -e "$NGINX_LINK" ] || [ -L "$NGINX_LINK" ] && NGINX_LINK_HAD=1
    ln -sfn "$NGINX_TARGET" "$NGINX_LINK"
    # the stock default site also claims default_server on :80 (remember it so a rollback can put it back)
    if [ "$(basename "$NGINX_TARGET")" != default ] && [ -L /etc/nginx/sites-enabled/default ]; then
      NGINX_DEFAULT_WAS=$(readlink /etc/nginx/sites-enabled/default); rm -f /etc/nginx/sites-enabled/default
    fi ;;
  esac
  # details go to the journal only; LAST_ERROR is public via /health, so keep paths/config text out of it
  if ! nginx -t 2>/tmp/stratum-nginx-t.log; then cat /tmp/stratum-nginx-t.log >&2; LAST_ERROR="nginx -t failed"; return 1; fi
  systemctl reload nginx || { LAST_ERROR="nginx reload failed"; return 1; }
}
nginx_restore() {
  [ -n "$NGINX_TARGET" ] || return 0
  if [ "$NGINX_HAD" = 1 ]; then cp -p "$NGINX_BAK" "$NGINX_TARGET"; else rm -f "$NGINX_TARGET"; fi
  # undo symlink changes so a dangling link never makes nginx -t fail
  [ -n "$NGINX_LINK" ] && [ "$NGINX_LINK_HAD" = 0 ] && rm -f "$NGINX_LINK"
  [ -n "$NGINX_DEFAULT_WAS" ] && ln -sfn "$NGINX_DEFAULT_WAS" /etc/nginx/sites-enabled/default
  nginx -t 2>/dev/null && systemctl reload nginx || echo "nginx restore: config still invalid" >&2
  rm -f "$NGINX_BAK"
}

# ---- smoke test (game server directly, and via nginx on :80 when present) ----
smoke() {
  local bases="http://127.0.0.1:$PORT_" out rc=0
  command -v nginx >/dev/null && systemctl is-active -q nginx && bases="$bases http://127.0.0.1"
  [ -x "$APP/deploy/smoke-test.sh" ] || { echo "no smoke-test.sh, skipping"; return 0; }
  for attempt in 1 2 3; do
    rc=0; out=$(EXPECT_COMMIT="$1" bash "$APP/deploy/smoke-test.sh" $bases 2>&1) || rc=$?
    [ $rc = 0 ] && break; sleep 3
  done
  echo "$out" >&2
  CHECKS_JSON=$(printf '%s\n' "$out" | sed -n 's/^SMOKE_RESULT //p' | tail -1 | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.stringify(JSON.parse(s).checks||{}))}catch{process.stdout.write("{}")}})')
  [ -n "$CHECKS_JSON" ] || CHECKS_JSON="{}"
  [ $rc = 0 ] || { LAST_ERROR=$(printf '%s\n' "$out" | sed -n 's/^SMOKE FAIL: //p' | head -1 | cut -c1-200); [ -n "$LAST_ERROR" ] || LAST_ERROR="smoke test failed"; return 1; }
}

# ---- status file + optional Discord notification (no secrets are ever written to the status file) ----
write_status() { # ok(true|false) commit
  mkdir -p "$DATA_DIR"
  OK=$1 COMMIT=$2 CHECKS=$CHECKS_JSON ERR=$LAST_ERROR node -e '
const e=process.env;let checks={};try{checks=JSON.parse(e.CHECKS)}catch{}
process.stdout.write(JSON.stringify({commit:e.COMMIT,time:new Date().toISOString(),ok:e.OK==="true",checks,lastError:e.ERR||null})+"\n")' > "$STATUS_FILE.tmp" \
    && chmod 644 "$STATUS_FILE.tmp" && chown "$USER_:$USER_" "$STATUS_FILE.tmp" 2>/dev/null; mv "$STATUS_FILE.tmp" "$STATUS_FILE" || true
}
notify() { # message
  [ -f "$NOTIFY_ENV" ] || return 0
  ( set +x; # shellcheck disable=SC1090
    . "$NOTIFY_ENV"; [ -n "${DISCORD_WEBHOOK_URL:-}" ] || exit 0
    payload=$(MSG=$1 node -e 'process.stdout.write(JSON.stringify({content:process.env.MSG.slice(0,1800)}))')
    # URL goes via curl config on stdin so it never shows up in `ps`
    printf 'url = "%s"\n' "$DISCORD_WEBHOOK_URL" | curl -fsS -m 10 -K - -H 'content-type: application/json' -d "$payload" >/dev/null 2>&1 || echo "discord notify failed" >&2 ) || true
}

deploy() {
  # NB: deploy runs inside `if`, where set -e is off, so every step must return explicitly.
  run git reset -q --hard "$1" || { LAST_ERROR="git reset failed"; return 1; }
  run npm ci --no-audit --no-fund || { LAST_ERROR="npm ci failed"; return 1; }
  run npm run typecheck || { LAST_ERROR="typecheck failed"; return 1; }
  run npm run build || { LAST_ERROR="build failed"; return 1; }
  nginx_install || return 1
  write_version "$1"
  systemctl restart stratum   # SIGTERM -> graceful shutdown flushes saves and tells clients
  local up=0
  for _ in $(seq 1 20); do
    curl -fs "http://127.0.0.1:$PORT_/health" >/dev/null && { up=1; break; }; sleep 1
  done
  [ $up = 1 ] || { LAST_ERROR="/health did not come up within 20s"; return 1; }
  smoke "$1"
}
selfupdate() {  # keep the installed copies of the deploy scripts in sync with the repo
  [ -f "$APP/deploy/auto-update.sh" ] && install -m 755 "$APP/deploy/auto-update.sh" /usr/local/bin/stratum-update.new && mv /usr/local/bin/stratum-update.new /usr/local/bin/stratum-update
  command -v stratum-backup >/dev/null || { [ -f "$APP/deploy/install-backup.sh" ] && APP="$APP" bash "$APP/deploy/install-backup.sh" || true; }
}
if deploy "$NEW"; then
  echo "deployed $NEW"; selfupdate
  write_status true "$NEW"
  notify "Stratum Zero deploy OK: ${NEW:0:8}"
else
  echo "FAILED ($LAST_ERROR), rolling back to $OLD" >&2
  FAIL_ERROR=$LAST_ERROR; FAIL_CHECKS=$CHECKS_JSON
  nginx_restore   # put the previous nginx config back before rolling the code back
  deploy "$OLD" || echo "rollback failed" >&2
  CHECKS_JSON=$FAIL_CHECKS; LAST_ERROR=$FAIL_ERROR
  write_status false "$NEW"
  notify "Stratum Zero deploy FAILED: ${NEW:0:8} rolled back to ${OLD:0:8}. ${FAIL_ERROR}"
  # remember the bad commit so we don't retry it every minute
  echo "$NEW" > "$BAD"
  exit 1
fi
