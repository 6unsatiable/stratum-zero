#!/usr/bin/env bash
# Run once as root inside the LXC: installs a 30-second auto-update timer (each tick is one cheap git ls-remote when nothing changed).
set -euo pipefail
APP=${APP:-/opt/stratum-zero/app}
USER_=${APP_USER:-stratum}; DATA_DIR=${DATA_DIR:-/var/lib/stratum}
# Persistent account store (owned by the service user, never wiped by auto-update).
install -d -o "$USER_" -g "$USER_" -m 700 "$DATA_DIR"
mkdir -p /etc/systemd/system/stratum.service.d
cat > /etc/systemd/system/stratum.service.d/data.conf <<UNIT
[Service]
Environment=DATA_DIR=$DATA_DIR TRUST_PROXY=1
UNIT
install -m 755 "$APP/deploy/auto-update.sh" /usr/local/bin/stratum-update
cat > /etc/systemd/system/stratum-update.service <<UNIT
[Unit]
Description=Stratum Zero auto-update
[Service]
Type=oneshot
ExecStart=/usr/local/bin/stratum-update
UNIT
cat > /etc/systemd/system/stratum-update.timer <<UNIT
[Unit]
Description=Poll GitHub for Stratum Zero updates
[Timer]
OnBootSec=1min
OnUnitActiveSec=30s
AccuracySec=5s
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload && systemctl enable --now stratum-update.timer
echo "installed. logs: journalctl -u stratum-update -f"
