# Security backlog

Open hardening work for the backend, sdl-admin, the website and the server.
It follows the review of the admin CRUD endpoints (videos, documents,
organization) on 2026-12-07. Tick an item off or delete it when it is done.

## Already in place

- Admin routes need a JWT that is valid for 10 minutes. Each request reloads
  the user's role and permissions from the DB.
- Staff accounts must use TOTP 2FA, with a lockout. It can be turned off only
  with `TWO_FACTOR_DISABLED=true` **and** `NODE_ENV=development`.
- `PermissionsGuard`: role `staff` and the area's permission, or `all`.
- Rate limits:

  | Route | Limit |
  | --- | --- |
  | login | 20 per 15 min |
  | 2FA | 30 per 15 min |
  | `/api/admin/*` | 1500 requests and 300 changes per 15 min, per address |

- The `ValidationPipe` whitelist rejects unknown fields. Uploads are checked by
  their first bytes and their size. File names are chosen by the server, and
  an upload never overwrites an existing file.
- Express sends helmet headers: a strict CSP, `nosniff`, `X-Frame-Options:
  DENY`, HSTS and no `X-Powered-By`.
- 2026-12-07: the `admin/content/*` endpoints (role `admin`, no 2FA) and
  `GET /api/user` were removed, along with the `admin` role. That endpoint
  returned every account with its password hash.
- 2026-12-07: dependency advisories fixed, so `npm audit --omit=dev` reports
  0. That moved mongoose to 9.13 (critical prototype pollution) and
  nodemailer to 10, and updated multer, body-parser and proxy-addr. The
  unused sequelize packages were removed. Moderate advisories remain only in
  dev tools (`glob` and `minimatch`), which never reach the server.
- 2026-12-07: `sdl-test-backend` now runs `npm run typecheck` before the
  tests. `src/app.module.spec.ts` fails on a broken module import, so plain
  `npm test` catches one too.
- 2026-12-07: CORS allows only the SDL sites, plus localhost:4200/4300 when
  `NODE_ENV=development`; `CORS_ORIGINS` adds more. In production no
  page calls the API cross-origin, so nothing changes for users.
- 2026-12-07: the backend, website and internal-dev deploys use
  `rsync --delete` instead of `scp`. The website deploys first list any
  server file that would be deleted, other than old Angular bundles, and ask
  before deleting it.

## Check on the server now

- [x] **NODE_ENV.** Checked 2026-12-07: `production`, both in `.env` and
      in the systemd unit. `TWO_FACTOR_DISABLED` is not set.
- [ ] **TRUST_PROXY_HOPS.** On 2026-12-07 it was `0`, so every visitor seems
      to come from 127.0.0.1 and they all share one rate-limit bucket. Then 20
      failed logins by anyone lock out everyone for 15 minutes.
  - All three nginx `/api/` blocks set `X-Forwarded-For`, so `1` is right.
  - **But switch only after the BIND_ADDRESS deploy below.** Until then,
    port 3000 is open to the internet and a made-up `X-Forwarded-For` would
    be trusted.
  - Steps:
    1. `sed -i 's/^TRUST_PROXY_HOPS=0$/TRUST_PROXY_HOPS=1/' /var/www/sdl-backend/.env`
    2. `systemctl restart sdl-backend`
- [ ] **Port 3000 was open to the internet.** Found 2026-12-07: the backend
      listened on `*:3000`, ufw is inactive, and
      `http://169.58.109.107:3000/api/videos` answered 200. That is the API
      without nginx and without TLS.
  - Since 2026-12-07 the backend listens on `127.0.0.1` (`BIND_ADDRESS`).
  - After deploying, check that `ss -ltnp | grep 3000` shows
    `127.0.0.1:3000`, and that the URL above no longer answers from outside.
- [x] **Leftover `admin` accounts.** Checked 2026-12-07: none.
- [x] **Stale build files.** Nothing to do by hand any more. Since
      2026-12-07 the backend deploy syncs `dist/` with `rsync --delete`, so
      the next `sdl-deploy-backend` removes `dist/modules/content-admin`.

## High

- [ ] **nginx security headers.** nginx serves `/uploads/*`, the website and
      sdl-admin itself, so the helmet headers never reach them. A response
      today has no `nosniff` and no frame protection, and nginx announces
      its version (`Server: nginx/1.24.0`).
  - Add `server_tokens off;` in the `http` block.
  - In the `frontend`, `internal-dev.sdl.org.mk` and `admin.sdl.org.mk`
    sites, add:
    `add_header X-Content-Type-Options nosniff always;`,
    `add_header Referrer-Policy strict-origin-when-cross-origin always;`
    and `add_header Strict-Transport-Security "max-age=31536000" always;`.
  - For sdl-admin, also add `add_header X-Frame-Options DENY always;`.
  - For the website, use `SAMEORIGIN`, because the party-rules dialog
    shows a PDF in a frame.
  - Note: an `add_header` inside a `location` block replaces the server-level
    ones, so repeat them there. Test with `nginx -t`, then reload.

## Medium

- [ ] **Audit log.** Nothing records who created, changed or deleted a
      video, document, organization member or member record.
  - Add an `audit` collection: who, when, action, collection, id, and the
    changed fields (for members, without the personal data itself).
  - Write the entries from an interceptor on the admin controllers.
  - Show the log in sdl-admin only with the `all` permission.
- [ ] **Hidden files are still public.** Unpublished documents and photos
      stay under `/uploads/...` and open for anyone who knows or guesses the
      URL; the slug names are predictable. Options:
  - serve unpublished files only through an admin endpoint;
  - or add a random suffix to file names.
- [ ] **Alert on failed sign-ins.** Repeated failed logins, 2FA lockouts and
      429s are only in `journalctl`. Send an email to the owner when an
      account locks, or when there are more than N failures an hour.
## Low

- [ ] **Sign-out does not revoke the token.** It stays valid for up to 10
      minutes. Add a `tokenVersion` on the user that `JwtStrategy` compares,
      and bump it on sign-out and on password or 2FA reset.
- [ ] **PDF content.** Uploaded PDFs can carry JavaScript or embedded files.
      Only trusted staff upload them, but they could be re-written, for
      example with `qpdf`, or checked for `/JavaScript` and `/EmbeddedFile`.
- [ ] **Rate limit per account.** The admin limits are per IP address. If
      several staff work from one office NAT, they share them. Counting by
      user id would need the limit to run after authentication.
- [ ] **Site history (timeline).** Before 2026-12-07 it could be edited
      only through the removed `admin/content/history` endpoints. If it needs
      editing, add it to sdl-admin with its own permission, like the other
      sections.
