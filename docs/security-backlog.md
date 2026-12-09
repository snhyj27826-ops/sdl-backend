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
- 2026-12-07: nginx security headers, live since 19:09. The site configs are
  versioned in `deploy/nginx/` and applied with `apply.sh`.
  - Every response from the website, internal-dev and sdl-admin, including
    `/uploads`, now has `nosniff`, HSTS (without `includeSubDomains`) and a
    `Permissions-Policy`.
  - Website: `SAMEORIGIN` and `strict-origin-when-cross-origin`. sdl-admin:
    `DENY`, `no-referrer` and `noindex`.
  - `/api` sends each header once; the backend's CSP passes through.
  - nginx no longer shows its version.

- 2026-12-07: staff accounts are managed in sdl-admin ("Администратори"),
  by owners (`all`) only. Owners can create accounts, change permissions,
  send a new password invitation, reset 2FA, and turn an account off or on.
  - Nobody but the person knows their password. A new account, or a
    forgotten password, gets an emailed one-time link (48 hours) to choose
    it. The token is in the link's `#` part, so it never reaches a server
    log; only its SHA-256 is stored. A new link cancels the old one and
    the current password.
  - Every change needs a fresh authenticator code (`POST /auth/2fa/step-up`).
    The code gives a token valid for 5 minutes, sent as `X-Step-Up`, so a
    stolen open session alone cannot create or change accounts.
  - An owner cannot change their own account there, and at least one
    owner that can sign in always remains.
  - A turned-off account cannot sign in, and its open session ends at the
    next request.
  - Every change is in the audit log, with permissions before and after.
  - The CLI stays as the way back in: `create-admin.js <email> --enable`,
    `--permissions all`, `--reset-password`, `--reset-2fa`.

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

Nothing open.

## Medium

- [x] **Hidden files are still public.** Fixed 2026-12-07: files of hidden
      documents and officials live in `uploads/hidden/<folder>/` under a
      random name. nginx and the backend both answer 404 for
      `/uploads/hidden/`. sdl-admin opens them through
      `GET /api/admin/documents/:id/file` and `GET /api/admin/organization/:id/photo`.
      Hiding or publishing moves the file; files that were hidden before
      the fix are moved when the backend starts. Also, nginx now refuses
      `/uploads/applications/` as a second layer.
- [x] **Alert on failed sign-ins.** Done 2026-12-09
      (`audit/sign-in-alerts.service.ts`). Every active owner (`all`) gets an
      email in Macedonian and Serbian:
  - when an account locks after 5 wrong authenticator codes. The code is
    asked only after a correct password, so the email says the password
    may be known;
  - when staff accounts have more than 10 failed sign-ins (wrong password,
    wrong code, turned-off account) in an hour, listing accounts and IPs.
    Then at most one such email an hour.

  Mail is sent in the background: a slow or broken SMTP server never delays
  or fails a sign-in, it is only logged. Failures for addresses that are not
  staff accounts are not recorded, so they do not count; the login rate
  limit covers those.
- [x] **Log who viewed member records.** Done 2026-12-09: the access log
      (`access_log` collection, "Дневник на пристап" in sdl-admin, `all`
      permission only). Owners also get a „Кој ги гледал податоците“ link on
      each member page.
  - Every successful read of member data is recorded with who, when, the IP
    and the member numbers shown: the member list and searches, a member's
    page (with its possible duplicates), the duplicates list, website
    application PDFs, and the scan list, a scan and its PDF. A scan not
    yet saved as a member is recorded by its id.
  - Only member numbers are kept, never the data, and never the search
    text, which can be an EMBG or a phone number.
  - Entries are deleted after 2 years, like the audit log. Writing an entry
    never fails or slows down the request; an error is only logged.
  - A test fails if a GET endpoint in `MembershipController` has no
    `@Accessed`, unless it is listed as returning no member data.

## Low

- [ ] **Website Content-Security-Policy.** The website and sdl-admin pages
      have no CSP; only `/api` responses do. A CSP for the Angular apps needs
      testing against YouTube embeds, Google Fonts and the inline styles
      Angular adds. Start with `Content-Security-Policy-Report-Only`.

- [x] **Sign-out does not revoke the token.** Done 2026-12-09
      (`auth/sessions.ts`). Each account has a session version that every
      login token carries and every request checks. Raising it ends every
      open session of the account at its next request:
  - signing out in sdl-admin (`POST /auth/logout`, in the audit log as
    "Одјава"). It ends the account's sessions in every tab and device;
  - changing the own password: the other sessions end, and this tab gets a
    new token;
  - a new password link and accepting it, a 2FA reset, turning the account
    off (it stays signed out if turned back on), and the CLI
    `--reset-password` and `--reset-2fa`.

  A sign-in waiting for its authenticator code also ends when the version
  changes. Tokens from before the change keep working until they expire.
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
