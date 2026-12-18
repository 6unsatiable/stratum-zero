#!/usr/bin/env bash
# Restore DATA_DIR from a backup archive. Usage: restore.sh /var/backups/stratum/stratum-nightly-YYYYMMDD-HHMMSS.tar.gz
# Stops the game service, moves the current data aside (never deleted), extracts, restarts.
set -euo pipefail
ARCHIVE=${1:?usage: restore.sh <archive.tar.gz>}
DATA_DIR=${DATA_DIR:-/var/lib/stratum}
SERVICE=${SERVICE:-stratum}
APP_USER=${APP_USER:-stratum}
tar -tzf "$ARCHIVE" >/dev/null
systemctl stop "$SERVICE"
if [ -d "$DATA_DIR" ]; then mv "$DATA_DIR" "$DATA_DIR.before-restore.$(date +%Y%m%d-%H%M%S)"; fi
mkdir -p "$DATA_DIR"
tar -C "$DATA_DIR" -xzf "$ARCHIVE"
chown -R "$APP_USER:$APP_USER" "$DATA_DIR"
systemctl start "$SERVICE"
sleep 2
curl -fs http://127.0.0.1:${PORT:-8080}/health && echo && echo "restored from $ARCHIVE"
