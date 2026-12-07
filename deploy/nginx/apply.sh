#!/usr/bin/env bash
# Installs the SDL nginx site configs and snippets from this folder.
# Run on the server as root, from anywhere:
#   bash /root/sdl-nginx/apply.sh
# Backs up what it replaces, checks with `nginx -t`, and reloads only if the
# check passes. Otherwise it puts the old files back and changes nothing.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
stamp="$(date +%Y-%m-%d-%H%M%S)"
backup="/root/nginx-backup-$stamp"
sites=(frontend internal-dev.sdl.org.mk admin.sdl.org.mk)
snippets=(sdl-security-headers.conf sdl-website-headers.conf sdl-admin-headers.conf sdl-api-proxy.conf)

mkdir -p "$backup/sites-available" "$backup/snippets"
cp -a /etc/nginx/nginx.conf "$backup/"
for site in "${sites[@]}"; do
  cp -a "/etc/nginx/sites-available/$site" "$backup/sites-available/"
done
for snippet in "${snippets[@]}"; do
  [[ -f "/etc/nginx/snippets/$snippet" ]] && cp -a "/etc/nginx/snippets/$snippet" "$backup/snippets/"
done
echo "Backup: $backup"

restore() {
  echo "nginx -t failed. Putting the old files back; nothing was reloaded." >&2
  cp -a "$backup/nginx.conf" /etc/nginx/nginx.conf
  for site in "${sites[@]}"; do
    cp -a "$backup/sites-available/$site" /etc/nginx/sites-available/
  done
  for snippet in "${snippets[@]}"; do
    if [[ -f "$backup/snippets/$snippet" ]]; then
      cp -a "$backup/snippets/$snippet" /etc/nginx/snippets/
    else
      rm -f "/etc/nginx/snippets/$snippet"
    fi
  done
  exit 1
}

mkdir -p /etc/nginx/snippets
for snippet in "${snippets[@]}"; do
  install -m 644 "$here/snippets/$snippet" /etc/nginx/snippets/
done
for site in "${sites[@]}"; do
  install -m 644 "$here/$site" /etc/nginx/sites-available/
done
# Stop announcing the nginx version.
sed -i 's/^\([[:space:]]*\)# *server_tokens off;/\1server_tokens off;/' /etc/nginx/nginx.conf
grep -qE '^[[:space:]]*server_tokens off;' /etc/nginx/nginx.conf || echo 'Note: server_tokens off; is not set in nginx.conf; add it to the http block.' >&2

nginx -t || restore
systemctl reload nginx
echo "nginx reloaded. To undo: copy $backup back and run 'nginx -t && systemctl reload nginx'."
