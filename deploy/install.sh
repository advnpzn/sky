#!/usr/bin/env bash
# Install a previously built Sky checkout as loopback-only system services.
set -euo pipefail
cd "$(dirname "$0")/.."
test -f apps/sky/dist/index.html || { echo "Run ./install.sh first." >&2; exit 1; }
# A system Python is required because the service cannot access home directories.
(
    cd apps/backend
    uv sync --locked --python /usr/bin/python3
    .venv/bin/python -m pytest -q
)
if ! getent passwd sky-archive >/dev/null; then
    sudo useradd --system --user-group --home-dir /var/lib/sky --shell /usr/sbin/nologin sky-archive
fi
sudo install -d -m 0750 -o sky-archive -g sky-archive /var/lib/sky
if sudo test -f /var/lib/sky/sky.db; then
    sudo systemctl start sky-backup.service
fi
sudo install -d -m 0755 /opt/sky
release=$(sudo mktemp -d /opt/sky/backend-XXXXXXXX)
sudo chmod 0755 "$release"
sudo cp -r apps/backend/sky apps/backend/.venv apps/sky/dist "$release/"
sudo -u sky-archive "$release/.venv/bin/python" -B -c 'import apsw, fastapi, uvicorn'
sudo -u sky-archive test -r "$release/dist/index.html"
sudo ln -s "$release" /opt/sky/backend.new
sudo mv -Tf /opt/sky/backend.new /opt/sky/backend
sudo install -m 0644 deploy/sky-*.service deploy/sky-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable sky-recorder sky-api sky-backup.timer
sudo systemctl restart sky-recorder sky-api sky-backup.timer
curl --retry 8 --retry-connrefused -fsS http://127.0.0.1:8787/api/v1/health
