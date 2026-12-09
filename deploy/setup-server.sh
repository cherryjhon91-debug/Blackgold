#!/usr/bin/env bash
# Sets up a fresh Ubuntu/Debian server for Black Gold and (re)starts the site.
#   sudo bash setup-server.sh <domain> [www-domain]
# Expects /tmp/blackgold-app.tgz (the app) and, on the first run only, /tmp/blackgold-data.tgz (database + photos).
# Safe to run again for an update: the database and photos in /var/lib/blackgold are never overwritten.
set -euo pipefail
DOMAIN="${1:?give the domain, e.g. example.com}"; WWW="${2:-}"
APP=/opt/blackgold; DATA=/var/lib/blackgold
export DEBIAN_FRONTEND=noninteractive

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash - && apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update && apt-get install -y caddy
fi

id blackgold >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin blackgold
mkdir -p "$APP" "$DATA"
systemctl stop blackgold 2>/dev/null || true
find "$APP" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
tar -xzf /tmp/blackgold-app.tgz -C "$APP"
if [ ! -f "$DATA/blackgold.db" ] && [ -f /tmp/blackgold-data.tgz ]; then tar -xzf /tmp/blackgold-data.tgz -C "$DATA"; fi
(cd "$APP" && npm ci --omit=dev --no-audit --no-fund)
[ -f /etc/blackgold.env ] || { printf 'PORT=4000\nDATA_DIR=%s\nNODE_ENV=production\nJWT_SECRET=%s\n' "$DATA" "$(openssl rand -hex 32)" > /etc/blackgold.env; chmod 600 /etc/blackgold.env; }
chown -R blackgold:blackgold "$APP" "$DATA"

cat > /etc/systemd/system/blackgold.service <<UNIT
[Unit]
Description=Black Gold Rent A Car
After=network.target
[Service]
User=blackgold
WorkingDirectory=$APP
EnvironmentFile=/etc/blackgold.env
ExecStart=/usr/bin/node server/index.js
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
UNIT

if [ -n "$WWW" ]; then printf '%s {\n\tredir https://%s{uri} permanent\n}\n' "$WWW" "$DOMAIN" > /etc/caddy/Caddyfile; else : > /etc/caddy/Caddyfile; fi
printf '%s {\n\tencode gzip\n\trequest_body {\n\t\tmax_size 300MB\n\t}\n\treverse_proxy 127.0.0.1:4000\n}\n' "$DOMAIN" >> /etc/caddy/Caddyfile

systemctl daemon-reload && systemctl enable --now blackgold && systemctl restart blackgold && systemctl reload caddy || systemctl restart caddy
sleep 3; curl -fsS -o /dev/null -w 'site answers on the server: HTTP %{http_code}\n' http://127.0.0.1:4000/
