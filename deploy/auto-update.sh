#!/usr/bin/env bash
# Pull-based auto deploy. Runs as root from a systemd timer inside the LXC.
# Fetches the tracked branch; if it moved: build, install nginx config (nginx -t + reload), restart,
# health-check, run deploy/smoke-test.sh, roll back on failure. Writes $DATA_DIR/deploy-status.json (served in /health
# as "deploy") and optionally notifies Discord (DISCORD_WEBHOOK_URL in /etc/stratum/notify.env).
# FORCE=1 re-deploys even if HEAD already equals the branch tip (use once after the updater itself changed) and forces the
# full path: npm ci, local build, immediate restart (no waiting for rooms to empty).
# Speedups (docs/OPS.md): cheap `git ls-remote` poll; deploy mode chosen from `git diff --name-only` (docs-only = no build or
# restart, client-only = rebuild client without restarting the server, npm ci only when package-lock.json changed);
# optional prebuilt client/dist from CI (verified, falls back to a local build); gentle restart (wait for rooms to empty).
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
RESTART_MAX_WAIT=${RESTART_MAX_WAIT:-600}   # seconds to wait for rooms to empty before a restart (0 = never wait)
PREBUILT_WAIT=${PREBUILT_WAIT:-90}          # seconds to wait for the CI-built client when the commit ships build.yml
PREBUILT=${PREBUILT:-1}                     # 0 = never use the CI-built client
TOKEN_FILE=${TOKEN_FILE:-/etc/stratum/github-token}   # optional, only needed for private repos
run() { runuser -u "$USER_" -- "$@"; }
cd "$APP"
# Root-run git (manual fixes) can leave root-owned files in .git; heal that so the stratum user can always fetch.
[ -n "$(find "$APP/.git" ! -user "$USER_" -print -quit 2>/dev/null)" ] && chown -R "$USER_:$USER_" "$APP/.git" 2>/dev/null || true
install -d -o "$USER_" -g "$USER_" -m 700 "$DATA_DIR"
exec 9>/run/stratum-update.lock; flock -n 9 || exit 0

BAD=/var/lib/stratum-bad-commit   # stays outside DATA_DIR so restores/backups never carry it
# Set while a deploy (or rollback) is in flight; still present at the start of a run = the last run was killed or its rollback
# failed, so HEAD may not match what is built/running. Then redeploy fully (npm ci, build, restart) instead of trusting the diff.
INCOMPLETE=/var/lib/stratum-deploy-incomplete
RECOVER=0; [ -f "$INCOMPLETE" ] && RECOVER=1
rm -f "$DATA_DIR/update-pending"   # a killed run must not leave "server updating" notices looping forever
OLD=$(run git rev-parse HEAD)
# Cheap poll: one ls-remote round trip, nothing else when the branch tip is unchanged (or is the remembered bad commit).
REMOTE=$(run git ls-remote origin "refs/heads/$BRANCH" 2>/dev/null | cut -f1 | head -1) || REMOTE=""
[ -n "$REMOTE" ] || exit 0   # offline / transient git error: try again on the next tick
[ "$OLD" = "$REMOTE" ] && [ "${FORCE:-0}" != 1 ] && [ $RECOVER = 0 ] && exit 0
[ -f "$BAD" ] && [ "$(cat "$BAD")" = "$REMOTE" ] && [ "${FORCE:-0}" != 1 ] && [ $RECOVER = 0 ] && exit 0
run git fetch -q origin "$BRANCH"
NEW=$(run git rev-parse "origin/$BRANCH")
[ "$OLD" = "$NEW" ] && [ "${FORCE:-0}" != 1 ] && [ $RECOVER = 0 ] && exit 0
if [ -f "$BAD" ] && [ "$(cat "$BAD")" = "$NEW" ] && [ "${FORCE:-0}" != 1 ]; then
  [ $RECOVER = 0 ] && exit 0
  NEW=$OLD   # recovering, and the tip is the known-bad commit: rebuild the commit we are on instead
fi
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

# ---- deploy mode: what actually changed between the deployed commit and the target ----
# MODE: full (server restart) | client (rebuild client only, no restart) | none (docs etc.: no install/build/restart)
# NPM_CI=1 only when package-lock.json changed. NGINX_STEP=1 when deploy/nginx/ changed (always for full).
# shared/ is NOT treated as client-only: the server imports it, so it needs a restart to pick it up.
MODE=full; NPM_CI=1; NGINX_STEP=1; WAIT_ROOMS=1; USE_PREBUILT=1
classify() { # old new
  MODE=full; NPM_CI=1; NGINX_STEP=1
  [ "${FORCE:-0}" = 1 ] || [ "$RECOVER" = 1 ] && return 0
  local files f; files=$(run git diff --name-only "$1" "$2" 2>/dev/null) || return 0   # unknown diff: do everything
  MODE=none; NPM_CI=0; NGINX_STEP=0
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    case "$f" in
      package-lock.json) NPM_CI=1; MODE=full ;;
      docs/*|e2e/*|.github/*|scripts/*|tools/*|*.md|.gitignore|deploy/backup.sh|deploy/restore.sh|deploy/install-*|deploy/stratum-backup.*) ;;   # no runtime effect
      deploy/auto-update.sh|deploy/smoke-test.sh) ;;   # picked up by selfupdate / run from the repo
      deploy/nginx/*) NGINX_STEP=1 ;;
      client/*) [ "$MODE" = none ] && MODE=client ;;
      *) MODE=full ;;
    esac
  done <<<"$files"
  [ "$MODE" = full ] && NGINX_STEP=1
  return 0
}

# ---- optional prebuilt client (built by .github/workflows/build.yml, published as a release asset) ----
# Public repo: no token needed. Private repo: put a read-only token in $TOKEN_FILE (mode 600). Verified by sha256 + a
# BUILD_COMMIT marker that must equal the target commit; any problem returns 1 and the caller builds locally.
prebuilt_base() {
  [ -n "${PREBUILT_URL_BASE:-}" ] && { echo "$PREBUILT_URL_BASE"; return; }
  local u; u=$(run git remote get-url origin 2>/dev/null) || return 1
  u=${u%.git}; u=${u#git@github.com:}; u=${u#https://github.com/}; u=${u#http://github.com/}
  case "$u" in */*) echo "https://github.com/$u/releases/download" ;; *) return 1 ;; esac
}
curl_prebuilt() { # url outfile -> uses the token via a curl config on stdin so it never shows in ps
  local cfg=""; [ -r "$TOKEN_FILE" ] && cfg=$(printf 'header = "Authorization: Bearer %s"\n' "$(head -c 200 "$TOKEN_FILE" | tr -d '\r\n ')")
  printf '%s\n' "$cfg" | curl -fsSL -m 120 -K - -o "$2" "$1" 2>/dev/null
}
fetch_prebuilt() { # commit
  [ "$PREBUILT" = 1 ] || return 1
  local base tag url tmp dir deadline
  base=$(prebuilt_base) || return 1
  tag="client-$1"; url="$base/$tag"
  tmp=$(mktemp -d) || return 1; chmod 755 "$tmp"
  # CI needs a minute to publish: only wait when the target commit actually ships the workflow
  deadline=$(( $(date +%s) + $( run git cat-file -e "$1:.github/workflows/build.yml" 2>/dev/null && echo "$PREBUILT_WAIT" || echo 0 ) ))
  while ! curl_prebuilt "$url/client-dist.sha256" "$tmp/sum"; do
    [ "$(date +%s)" -lt "$deadline" ] || { echo "prebuilt client: not available, building locally"; rm -rf "$tmp"; return 1; }
    sleep 10
  done
  curl_prebuilt "$url/client-dist.tar.gz" "$tmp/dist.tgz" || { echo "prebuilt client: download failed"; rm -rf "$tmp"; return 1; }
  local want got; want=$(awk '{print $1; exit}' "$tmp/sum"); got=$(sha256sum "$tmp/dist.tgz" | awk '{print $1}')
  [ -n "$want" ] && [ "$want" = "$got" ] || { echo "prebuilt client: checksum mismatch, building locally"; rm -rf "$tmp"; return 1; }
  # refuse absolute paths, .. and links; then extract as the service user and check the commit marker
  if tar -tzf "$tmp/dist.tgz" | grep -qE '(^/|(^|/)\.\.(/|$))' || tar -tvzf "$tmp/dist.tgz" | grep -qvE '^[-d]'; then echo "prebuilt client: unsafe archive, building locally"; rm -rf "$tmp"; return 1; fi
  dir="$tmp/out"; mkdir "$dir"; tar -xzf "$tmp/dist.tgz" --no-same-owner --no-same-permissions -C "$dir" || { rm -rf "$tmp"; return 1; }
  chown -R "$USER_:$USER_" "$dir" 2>/dev/null || true
  [ -f "$dir/index.html" ] && [ "$(cat "$dir/BUILD_COMMIT" 2>/dev/null)" = "$1" ] || { echo "prebuilt client: wrong or incomplete build, building locally"; rm -rf "$tmp"; return 1; }
  rm -rf "$APP/client/dist.old"; [ -d "$APP/client/dist" ] && mv "$APP/client/dist" "$APP/client/dist.old"
  mv "$dir" "$APP/client/dist" && rm -rf "$tmp" "$APP/client/dist.old" && echo "using prebuilt client for ${1:0:8}"
}

# ---- gentle restart: let running games finish; players see a 'server updating' notice meanwhile ----
# The server watches $DATA_DIR/update-pending and broadcasts its text through the existing 'notice' message.
wait_for_rooms() {
  [ "${FORCE:-0}" = 1 ] || [ "$WAIT_ROOMS" = 0 ] || [ "$RESTART_MAX_WAIT" -le 0 ] && return 0
  local rooms deadline; rooms=$(curl -fs -m 3 "http://127.0.0.1:$PORT_/health" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).rooms??0))}catch{process.stdout.write("0")}})') || rooms=0
  [ "${rooms:-0}" -gt 0 ] || return 0
  echo "waiting up to ${RESTART_MAX_WAIT}s for $rooms active room(s) to finish before restarting"
  printf 'Server update ready - it restarts when games end. Finish your run soon; you can resume afterwards.\n' > "$DATA_DIR/update-pending"
  chown "$USER_:$USER_" "$DATA_DIR/update-pending" 2>/dev/null || true
  deadline=$(( $(date +%s) + RESTART_MAX_WAIT ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    sleep "${ROOM_POLL_S:-10}"
    rooms=$(curl -fs -m 3 "http://127.0.0.1:$PORT_/health" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).rooms??0))}catch{process.stdout.write("0")}})') || rooms=0
    [ "${rooms:-0}" -gt 0 ] || { echo "rooms emptied"; break; }
  done
  # final warning, then the restart itself flushes saves and clients reconnect (run checkpoints allow Resume)
  [ "${rooms:-0}" -gt 0 ] && printf 'Server restarting for an update in a few seconds - you will reconnect and can resume your run.\n' > "$DATA_DIR/update-pending" && sleep "${ROOM_FINAL_S:-6}"
  return 0
}
clear_pending() { rm -f "$DATA_DIR/update-pending"; }

deploy() {
  # NB: deploy runs inside `if`, where set -e is off, so every step must return explicitly.
  run git reset -q --hard "$1" || { LAST_ERROR="git reset failed"; return 1; }
  [ "$NPM_CI" = 1 ] && { run npm ci --no-audit --no-fund || { LAST_ERROR="npm ci failed"; return 1; }; }
  if [ "$MODE" != none ]; then
    run npm run typecheck || { LAST_ERROR="typecheck failed"; return 1; }
    if [ "$USE_PREBUILT" = 1 ] && fetch_prebuilt "$1"; then
      [ "$MODE" = full ] && { run npm run build -w shared -w server || { LAST_ERROR="build failed"; return 1; }; }
    elif [ "$MODE" = client ]; then run npm run build -w client || { LAST_ERROR="build failed"; return 1; }
    else run npm run build || { LAST_ERROR="build failed"; return 1; }
    fi
  fi
  [ "$NGINX_STEP" = 1 ] && { nginx_install || return 1; }
  write_version "$1"
  if [ "$MODE" = full ]; then
    wait_for_rooms
    systemctl restart stratum   # SIGTERM -> graceful shutdown flushes saves and tells clients
    clear_pending
    local up=0
    for _ in $(seq 1 20); do
      curl -fs "http://127.0.0.1:$PORT_/health" >/dev/null && { up=1; break; }; sleep 1
    done
    [ $up = 1 ] || { LAST_ERROR="/health did not come up within 20s"; return 1; }
  fi
  smoke "$1"
}
selfupdate() {  # keep the installed copies of the deploy scripts in sync with the repo
  [ -f "$APP/deploy/auto-update.sh" ] && install -m 755 "$APP/deploy/auto-update.sh" /usr/local/bin/stratum-update.new && mv /usr/local/bin/stratum-update.new /usr/local/bin/stratum-update
  local t=/etc/systemd/system/stratum-update.timer   # 30 s poll (older installs used 1 min)
  if [ -f "$t" ] && ! grep -q '^OnUnitActiveSec=30s' "$t"; then
    sed -i 's/^OnUnitActiveSec=.*/OnUnitActiveSec=30s/; /^AccuracySec=/d; /^\[Timer\]/a AccuracySec=5s' "$t" && systemctl daemon-reload && systemctl restart stratum-update.timer || true
  fi
  command -v stratum-backup >/dev/null || { [ -f "$APP/deploy/install-backup.sh" ] && APP="$APP" bash "$APP/deploy/install-backup.sh" || true; }
}
classify "$OLD" "$NEW"
[ "$RECOVER" = 1 ] && echo "previous deploy did not finish cleanly: full redeploy"
# [urgent] in the commit subject (e.g. a security fix): restart at once instead of waiting for games to end
run git log -1 --format=%s "$NEW" 2>/dev/null | grep -qiF '[urgent]' && WAIT_ROOMS=0
touch "$INCOMPLETE"
echo "deploy mode: $MODE (npm ci: $NPM_CI, nginx: $NGINX_STEP)"
if deploy "$NEW"; then
  rm -f "$INCOMPLETE"; echo "deployed $NEW ($MODE)"; selfupdate
  write_status true "$NEW"
  notify "Stratum Zero deploy OK: ${NEW:0:8}"
else
  echo "FAILED ($LAST_ERROR), rolling back to $OLD" >&2
  FAIL_ERROR=$LAST_ERROR; FAIL_CHECKS=$CHECKS_JSON
  nginx_restore   # put the previous nginx config back before rolling the code back
  clear_pending
  # rollback always takes the full path: npm ci, full build, restart, no waiting for rooms
  MODE=full; NPM_CI=1; NGINX_STEP=1; WAIT_ROOMS=0; USE_PREBUILT=0
  if deploy "$OLD"; then rm -f "$INCOMPLETE"; else echo "rollback failed (next run redeploys fully)" >&2; fi
  CHECKS_JSON=$FAIL_CHECKS; LAST_ERROR=$FAIL_ERROR
  write_status false "$NEW"
  notify "Stratum Zero deploy FAILED: ${NEW:0:8} rolled back to ${OLD:0:8}. ${FAIL_ERROR}"
  # remember the bad commit so we don't retry it every minute
  echo "$NEW" > "$BAD"
  exit 1
fi
