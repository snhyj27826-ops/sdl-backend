#!/usr/bin/env bash
# Moves the server to another Node major (default 26) and restarts the backend.
# Run on the server as root:   bash upgrade-node.sh [major]
# Going back is the same command with the old major, e.g. `bash upgrade-node.sh 20`.
set -Eeuo pipefail
trap 'echo "!! Stopped at line $LINENO: $BASH_COMMAND" >&2' ERR

MAJOR="${1:-26}"
BACKEND=/var/www/sdl-backend

echo "== Now: node $(node -v 2>/dev/null || echo none) at $(command -v node || echo -)"
. /etc/os-release && echo "== OS: $PRETTY_NAME"

# Only a Node from apt (NodeSource or the distribution) is handled here.
# nvm, n, or a hand-copied binary would stay first in PATH and win.
if command -v node >/dev/null && ! dpkg -S "$(readlink -f "$(command -v node)")" >/dev/null 2>&1; then
  echo "node was not installed with apt; stopping without changes." >&2
  exit 1
fi

echo "== Installing Node $MAJOR from NodeSource"
curl -fsSL "https://deb.nodesource.com/setup_${MAJOR}.x" -o /tmp/nodesource_setup.sh
bash /tmp/nodesource_setup.sh
rm -f /tmp/nodesource_setup.sh
# The exact version, so that going back to an older major works too.
# awk reads the whole list: stopping early would kill apt-cache (SIGPIPE),
# and with pipefail that ended the script without a word.
VERSION="$(apt-cache madison nodejs | awk -v m="$MAJOR" '!v && $3 ~ "^"m"\\." { v = $3 } END { print v }')"
if [[ -z "$VERSION" ]]; then
  echo "No nodejs $MAJOR.x package found." >&2
  exit 1
fi
apt-get install -y --allow-downgrades "nodejs=$VERSION"
if [[ "$(node -v)" != "v$MAJOR."* ]]; then
  echo "Expected Node $MAJOR, got $(node -v); backend not restarted." >&2
  exit 1
fi
echo "== Installed: node $(node -v), npm $(npm -v)"

echo "== Reinstalling backend packages for the new Node"
cd "$BACKEND"
npm ci --omit=dev
chown -R sdl:sdl "$BACKEND"

echo "== Restarting sdl-backend"
systemctl restart sdl-backend
for _ in $(seq 30); do
  code="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/ || true)"
  [[ "$code" != "000" ]] && break
  sleep 1
done
systemctl --no-pager --lines=0 status sdl-backend | head -5
echo "== The backend answers with HTTP $code (404 for /api/ is fine; 000 means it is not up)"
echo "== Startup log:"
journalctl -u sdl-backend --since "-2 min" --no-pager | grep -E "SMTP|Not accessible|Moved|ERROR|Nest application successfully started" || true
[[ "$code" != "000" ]]
