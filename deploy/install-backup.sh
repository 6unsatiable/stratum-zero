#!/usr/bin/env bash
# Run once as root: installs the nightly backup timer (keeps 14 days in /var/backups/stratum).
set -euo pipefail
APP=${APP:-/opt/stratum-zero/app}
install -m 755 "$APP/deploy/backup.sh" /usr/local/bin/stratum-backup
install -m 755 "$APP/deploy/restore.sh" /usr/local/bin/stratum-restore
install -m 644 "$APP/deploy/stratum-backup.service" /etc/systemd/system/
install -m 644 "$APP/deploy/stratum-backup.timer" /etc/systemd/system/
mkdir -p /var/backups/stratum && chmod 700 /var/backups/stratum
systemctl daemon-reload && systemctl enable --now stratum-backup.timer
systemctl list-timers stratum-backup.timer --no-pager
