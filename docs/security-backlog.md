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

## Check on the server now

- [ ] **NODE_ENV and proxy settings.** `ssh sdl-vps` and run:
      `grep -E '^(NODE_ENV|TRUST_PROXY_HOPS|TWO_FACTOR_DISABLED)=' /var/www/sdl-backend/.env; systemctl show sdl-backend -p Environment`.
      You want `NODE_ENV=production`, `TRUST_PROXY_HOPS=1` (nginx is one hop)
      and no `TWO_FACTOR_DISABLED`.
  - If `TRUST_PROXY_HOPS` is 0, every visitor seems to come from 127.0.0.1
    and they all share one rate-limit bucket. Then 20 failed logins by
    anyone lock out everyone for 15 minutes.
- [ ] **Leftover `admin` accounts.** Find them with
      `db.users.find({ role: { $in: ['admin', 'membership_admin'] } }, { email: 1, role: 1 })`
      and delete them. They no longer open anything, but they are dead
      credentials.
- [ ] **Stale build files.** The backend deploy copies with `scp` and does
      not delete old files, so remove the stale folder by hand:
      `rm -r /var/www/sdl-backend/dist/modules/content-admin`. It is not
      loaded, so this is only clean-up.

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
- [ ] **Dependency advisories.** `npm audit --omit=dev` reports high
      advisories in `body-parser` (DoS) and in `brace-expansion` (DoS,
      reached through `sequelize-typescript`). Run `npm audit fix` and test.
      Also check whether `sequelize-typescript` is used at all.
- [ ] **Deploy gate misses compile errors.** On 2026-12-07 the tests passed
      while `app.module.ts` imported a deleted module. Only `nest build`
      caught it. Either add `npm run build` before the tests in
      `sdl-deploy-backend`, or add a test that compiles `AppModule`.

## Medium

- [ ] **Audit log.** Nothing records who created, changed or deleted a
      video, document, organization member or member record.
  - Add an `audit` collection: who, when, action, collection, id, and the
    changed fields (for members, without the personal data itself).
  - Write the entries from an interceptor on the admin controllers.
  - Show the log in sdl-admin only with the `all` permission.
- [ ] **CORS allowlist.** `app.enableCors()` allows every origin. Limit it
      to `https://sdl.org.mk`, `https://internal-dev.sdl.org.mk`,
      `https://admin.sdl.org.mk` and, in development, `http://localhost:4200`
      and `http://localhost:4300`. The risk is low because tokens are not
      cookies.
- [ ] **Hidden files are still public.** Unpublished documents and photos
      stay under `/uploads/...` and open for anyone who knows or guesses the
      URL; the slug names are predictable. Options:
  - serve unpublished files only through an admin endpoint;
  - or add a random suffix to file names.
- [ ] **Alert on failed sign-ins.** Repeated failed logins, 2FA lockouts and
      429s are only in `journalctl`. Send an email to the owner when an
      account locks, or when there are more than N failures an hour.
- [ ] **Deploy with `rsync --delete`** instead of `scp`, so deleted code
      does not stay on the server (see "Stale build files" above).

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
