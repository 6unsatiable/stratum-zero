#!/usr/bin/env bash
# Pull-based auto deploy. Runs as root from a systemd timer inside the LXC.
# Fetches the tracked branch; if it moved: build, restart, health-check, roll back on failure.
set -euo pipefail
APP=${APP:-/opt/stratum-zero/app}
BRANCH=${BRANCH:-claude/optimistic-mayer-e4vozq}
USER_=${APP_USER:-stratum}
DATA_DIR=${DATA_DIR:-/var/lib/stratum}
mkdir -p "$DATA_DIR"; chown "$USER_:$USER_" "$DATA_DIR" 2>/dev/null || true
run() { runuser -u "$USER_" -- "$@"; }
cd "$APP"
# Root-run git (manual fixes) can leave root-owned files in .git; heal that so the stratum user can always fetch.
chown -R "$USER_:$USER_" "$APP/.git" 2>/dev/null || true
install -d -o "$USER_" -g "$USER_" -m 700 "$DATA_DIR"
exec 9>/run/stratum-update.lock; flock -n 9 || exit 0

run git fetch -q origin "$BRANCH"
OLD=$(run git rev-parse HEAD); NEW=$(run git rev-parse "origin/$BRANCH")
[ "$OLD" = "$NEW" ] && exit 0
BAD=/var/lib/stratum-bad-commit   # stays outside DATA_DIR so restores/backups never carry it
[ -f "$BAD" ] && [ "$(cat "$BAD")" = "$NEW" ] && exit 0
echo "[$(date -Is)] updating $OLD -> $NEW"
# safety net: snapshot player data before replacing code (best effort; /usr/local/bin/stratum-backup from install-backup.sh)
command -v stratum-backup >/dev/null && DATA_DIR="$DATA_DIR" stratum-backup pre-update || true

write_version() {
  printf '{"commit":"%s","branch":"%s","deployedAt":"%s"}\n' "$1" "$BRANCH" "$(date -Is)" > "$DATA_DIR/deployed-version.tmp"
  mv "$DATA_DIR/deployed-version.tmp" "$DATA_DIR/deployed-version"; chown "$USER_:$USER_" "$DATA_DIR/deployed-version" 2>/dev/null || true
}

deploy() {
  run git reset -q --hard "$1"
  run npm ci --no-audit --no-fund
  run npm run typecheck
  run npm run build
  write_version "$1"
  systemctl restart stratum   # SIGTERM -> graceful shutdown flushes saves and tells clients
  for _ in $(seq 1 20); do
    curl -fs http://127.0.0.1:${PORT:-8080}/health >/dev/null && return 0; sleep 1
  done
  return 1
}
selfupdate() {  # keep the installed copies of the deploy scripts in sync with the repo
  [ -f "$APP/deploy/auto-update.sh" ] && install -m 755 "$APP/deploy/auto-update.sh" /usr/local/bin/stratum-update.new && mv /usr/local/bin/stratum-update.new /usr/local/bin/stratum-update
  command -v stratum-backup >/dev/null || { [ -f "$APP/deploy/install-backup.sh" ] && APP="$APP" bash "$APP/deploy/install-backup.sh" || true; }
}
if deploy "$NEW"; then echo "deployed $NEW"; selfupdate
else
  echo "FAILED, rolling back to $OLD" >&2
  deploy "$OLD" || echo "rollback failed" >&2
  # remember the bad commit so we don't retry it every minute
  echo "$NEW" > "$BAD"
  exit 1
fi
