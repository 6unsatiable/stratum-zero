#!/usr/bin/env bash
# Pull-based auto deploy. Runs as root from a systemd timer inside the LXC.
# Fetches the tracked branch; if it moved: build, restart, health-check, roll back on failure.
set -euo pipefail
APP=${APP:-/opt/stratum-zero/app}
BRANCH=${BRANCH:-claude/optimistic-mayer-e4vozq}
USER_=${APP_USER:-stratum}
DATA_DIR=${DATA_DIR:-/var/lib/stratum}   # persistent accounts/saves: outside the repo, so `git reset --hard` never touches it
run() { runuser -u "$USER_" -- "$@"; }
cd "$APP"
install -d -o "$USER_" -g "$USER_" -m 700 "$DATA_DIR"
exec 9>/run/stratum-update.lock; flock -n 9 || exit 0

run git fetch -q origin "$BRANCH"
OLD=$(run git rev-parse HEAD); NEW=$(run git rev-parse "origin/$BRANCH")
[ "$OLD" = "$NEW" ] && exit 0
[ -f /var/lib/stratum-bad-commit ] && [ "$(cat /var/lib/stratum-bad-commit)" = "$NEW" ] && exit 0
echo "[$(date -Is)] updating $OLD -> $NEW"

deploy() {
  run git reset -q --hard "$1"
  run npm ci --no-audit --no-fund
  run npm run typecheck
  run npm run build
  systemctl restart stratum
  for _ in $(seq 1 20); do
    curl -fs http://127.0.0.1:8080/health >/dev/null && return 0; sleep 1
  done
  return 1
}
if deploy "$NEW"; then echo "deployed $NEW"
else
  echo "FAILED, rolling back to $OLD" >&2
  deploy "$OLD" || echo "rollback failed" >&2
  # remember the bad commit so we don't retry it every minute
  echo "$NEW" > /var/lib/stratum-bad-commit
  exit 1
fi
