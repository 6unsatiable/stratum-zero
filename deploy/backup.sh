#!/usr/bin/env bash
# Nightly backup of DATA_DIR (default /var/lib/stratum) -> $BACKUP_DIR (default /var/backups/stratum), keeps 14 days.
# Usage: backup.sh [label]     Restore: see docs/OPS.md
set -euo pipefail
DATA_DIR=${DATA_DIR:-/var/lib/stratum}
BACKUP_DIR=${BACKUP_DIR:-/var/backups/stratum}
KEEP_DAYS=${KEEP_DAYS:-14}
LABEL=${1:-nightly}
[ -d "$DATA_DIR" ] || { echo "no data dir $DATA_DIR, nothing to back up"; exit 0; }
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
OUT="$BACKUP_DIR/stratum-$LABEL-$(date +%Y%m%d-%H%M%S).tar.gz"
TMP="$OUT.partial"
# Prefer a consistent copy: sqlite files via .backup if present, everything else via tar.
STAGE=$(mktemp -d); trap 'rm -rf "$STAGE"' EXIT
cp -a "$DATA_DIR/." "$STAGE/"
if command -v sqlite3 >/dev/null; then
  while IFS= read -r -d '' db; do
    rel=${db#"$DATA_DIR"/}
    sqlite3 "$db" ".backup '$STAGE/$rel'" || echo "warn: sqlite backup of $rel failed, using plain copy" >&2
  done < <(find "$DATA_DIR" -type f \( -name '*.sqlite' -o -name '*.sqlite3' -o -name '*.db' \) -print0)
fi
rm -f "$STAGE"/*.lock "$STAGE"/deployed-version 2>/dev/null || true
tar -C "$STAGE" -czf "$TMP" .
mv "$TMP" "$OUT"
# verify the archive is readable
tar -tzf "$OUT" >/dev/null
find "$BACKUP_DIR" -name 'stratum-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
find "$BACKUP_DIR" -name '*.partial' -mmin +60 -delete
echo "backup ok: $OUT ($(du -h "$OUT" | cut -f1)); $(find "$BACKUP_DIR" -name 'stratum-*.tar.gz' | wc -l) archives kept"
