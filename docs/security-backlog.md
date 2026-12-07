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
- 2026-12-07: the backend listens on `127.0.0.1` only (`BIND_ADDRESS`).
  Port 3000 had been open to the internet.
- 2026-12-07: an audit log (`audit_log` collection, "Дневник на промени" in
  sdl-admin, `all` permission only).
  - It records every change in sdl-admin, plus staff sign-ins, wrong
    passwords, wrong 2FA codes and lockouts, each with the IP.
  - Members and staff accounts: only the names of changed fields.
  - Website content: the old and new values.
  - Entries are deleted after 2 years.
  - A test fails if an admin endpoint that changes data has no `@Audited`.

## Check on the server now

- [x] **NODE_ENV.** Checked 2026-12-07: `production`, both in `.env` and
      in the systemd unit. `TWO_FACTOR_DISABLED` is not set.
- [x] **TRUST_PROXY_HOPS.** Set to `1` and active since 2026-12-07: the
      backend restarted at 18:57, after `.env` was saved at 18:56.
  - Before that it was `0`. Every visitor seemed to come from 127.0.0.1, so
    they all shared one rate-limit bucket, and 20 failed logins by anyone
    locked out everyone.
  - `1` is right because all three nginx `/api/` blocks set
    `X-Forwarded-For`. It is safe because port 3000 is closed to the outside.
- [x] **Port 3000 was open to the internet.** Found 2026-12-07: the backend
      listened on `*:3000` with ufw inactive. Fixed the same day:
  - `ss` shows `127.0.0.1:3000`;
  - a request from outside gets no answer;
  - the sites still reach `/api` through nginx.
- [x] **Leftover `admin` accounts.** Checked 2026-12-07: none.
- [x] **Stale build files.** Nothing to do by hand any more. Since
      2026-12-07 the backend deploy syncs `dist/` with `rsync --delete`, so
      the next `sdl-deploy-backend` removes `dist/modules/content-admin`.

## High

- [ ] **nginx security headers.** Ready, and waiting for the server: run
      `deploy/nginx/apply.sh` there (see `deploy/nginx/README.md`).
      nginx serves `/uploads/*`, the website and sdl-admin itself, so the
      helmet headers never reach them. A response today has no `nosniff`
      and no frame protection, and nginx announces its version
      (`Server: nginx/1.24.0`).
  - The three site configs are now versioned in `deploy/nginx/`, with
    shared header snippets that every location with its own `add_header`
    includes again.
  - Every site: `nosniff`, HSTS (without `includeSubDomains`) and a
    `Permissions-Policy`. Website: `SAMEORIGIN` and
    `strict-origin-when-cross-origin`. sdl-admin: `DENY` and `no-referrer`.
  - `/api` hides the backend's copies, so each header arrives once. That
    also drops helmet's `includeSubDomains`, which would have bound every
    sdl.org.mk subdomain to HTTPS.
  - `server_tokens off;` hides the version.
  - Tested with nginx 1.24 in docker: `nginx -t` passes, and every location
    on all three sites sends the headers.

## Medium

- [ ] **Hidden files are still public.** Unpublished documents and photos
      stay under `/uploads/...` and open for anyone who knows or guesses the
      URL; the slug names are predictable. Options:
  - serve unpublished files only through an admin endpoint;
  - or add a random suffix to file names.
- [ ] **Alert on failed sign-ins.** Wrong passwords, wrong codes and
      lockouts are now in the audit log, but nobody is told about them. Email
      the owner when an account locks, or when there are more than N failures
      an hour. `AuditService.record` is the natural place for it.
- [ ] **Log who viewed member records.** The audit log records changes, not
      reads. A GDPR access log would record who opened which member, scan
      or application PDF.

## Low

- [ ] **Website Content-Security-Policy.** The website and sdl-admin pages
      have no CSP; only `/api` responses do. A CSP for the Angular apps needs
      testing against YouTube embeds, Google Fonts and the inline styles
      Angular adds. Start with `Content-Security-Policy-Report-Only`.

- [ ] **Sign-out does not revoke the token.** It stays valid for up to 10
      minutes. Add a `tokenVersion` on the user that `JwtStrategy` compares,
      and bump it on sign-out and on password or 2FA reset.
- [ ] **PDF content.** Uploaded PDFs can carry JavaScript or embedded files.
      Only trusted staff upload them, but they could be re-written, for
      example with `qpdf`, or checked for `/JavaScript` and `/EmbeddedFile`.
- [ ] **Rate limit per account.** The admin limits are per IP address. If
      several staff work from one office NAT, they share them. Counting by
      user id would need the limit to run after authentication.
- [ ] **The nightly member sync is not logged.** Only a sync started from
      sdl-admin appears in the audit log. The 3 a.m. automatic run could be
      logged with the actor "Систем".
- [ ] **Site history (timeline).** Before 2026-12-07 it could be edited
      only through the removed `admin/content/history` endpoints. If it needs
      editing, add it to sdl-admin with its own permission, like the other
      sections.
