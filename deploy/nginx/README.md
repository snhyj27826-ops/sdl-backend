# nginx configs

The three SDL sites as they run on the server, plus shared header snippets.
Edit them here and apply with `apply.sh`, not by hand on the server.

| File | Installed as |
| --- | --- |
| `frontend` | `/etc/nginx/sites-available/frontend` (sdl.org.mk) |
| `internal-dev.sdl.org.mk` | `/etc/nginx/sites-available/internal-dev.sdl.org.mk` |
| `admin.sdl.org.mk` | `/etc/nginx/sites-available/admin.sdl.org.mk` |
| `snippets/*.conf` | `/etc/nginx/snippets/` |

The `# managed by Certbot` lines are copied from the server. If certbot
changes them there, copy the change back here.

The link-preview map (`$sdl_link_preview_bot`) lives in `/etc/nginx/conf.d`
and is not managed here; see `docs/link-previews.md`.

## Headers

- Every site: `nosniff`, HSTS for one year (without `includeSubDomains`) and
  a `Permissions-Policy` that turns off camera, microphone, location, payment
  and USB.
- Website and internal-dev: `X-Frame-Options: SAMEORIGIN` (the party-rules
  PDF is shown in a frame) and `Referrer-Policy:
  strict-origin-when-cross-origin` (YouTube embeds need the origin).
- sdl-admin and internal-dev: `X-Robots-Tag: noindex, nofollow`.
- sdl-admin: `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`.
- `/api`: nginx hides the backend's copies of these headers, so each arrives
  once. The backend's `Content-Security-Policy` passes through.

An `add_header` inside a `location` drops every server-level `add_header`.
So each location with its own `add_header` includes the site's snippet again.

## Folders that are never public

`/uploads/applications/` (membership applications and paper scans) and
`/uploads/hidden/` (files of website content that is hidden) answer 404 on
the website and internal-dev. sdl-backend serves them only to signed-in
staff.

## Apply

```bash
scp -r deploy/nginx root@<server>:/root/sdl-nginx
ssh root@<server> bash /root/sdl-nginx/apply.sh
```

`apply.sh` backs up the files it replaces to `/root/nginx-backup-<time>`,
installs the new ones, turns on `server_tokens off;` in `nginx.conf` and runs
`nginx -t`. It reloads only if the test passes. Otherwise it restores the
backup.

Check from outside:

```bash
for u in https://sdl.org.mk/ https://sdl.org.mk/uploads/members/placeholder-image.jpg \
         https://sdl.org.mk/api/videos https://admin.sdl.org.mk/ https://internal-dev.sdl.org.mk/; do
  echo "== $u"; curl -sI "$u" | grep -iE '^(HTTP|server|x-frame|x-content|referrer|strict|permissions|x-robots)'
done
```
