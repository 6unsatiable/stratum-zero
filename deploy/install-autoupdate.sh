#!/usr/bin/env bash
# Run once as root inside the LXC: installs a 1-minute auto-update timer.
set -euo pipefail
APP=${APP:-/opt/stratum-zero/app}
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
OnUnitActiveSec=1min
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload && systemctl enable --now stratum-update.timer
echo "installed. logs: journalctl -u stratum-update -f"
