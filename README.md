# sdl-backend

The API behind the SDL website (sdl.org.mk) and the admin app (sdl-admin).
NestJS 12 and MongoDB (Mongoose 9), Node 26 or later. Every route is under
`/api`.

Related projects:

- **sdl-frontend**: the website, rendered on the server.
- **sdl-admin**: the admin app for party staff.

## What it does

**For the website (public):**

| Area | Routes | Notes |
| --- | --- | --- |
| Content | `news`, `videos`, `documents`, `organization`, `history`, `branches` | What staff publish in sdl-admin, per language (mk, sr, en). |
| Membership application | `applications` | Saves the form, makes the application PDF and the party rules PDF, and emails them to info@sdl.org.mk (retried when sending fails). |
| Volunteer sign-up | `volunteers` | Saved for two years, then deleted automatically. The office gets an email with a link only. |
| Contact form | `contact` | |
| Municipalities | `municipalities` | The fixed list of the 80 municipalities, used by every municipality dropdown. |
| Link previews and sitemap | `link-preview` | See `docs/link-previews.md`. |

**For sdl-admin (`/api/admin/*`):** members, paper application scans,
duplicates, volunteers, the website content above, staff accounts, the audit
log and the access log.

## Access in sdl-admin

Only accounts with the `staff` role can sign in to sdl-admin, and two-factor
sign-in (Google Authenticator) is required. What an account may do is set
in two ways, both read from the database on every request, so a change
applies at once:

- **Permissions** decide which sections it sees: `members`, `volunteers`,
  `news`, `videos`, `documents`, `organization`, `branches` and `history`.
  `all` is the owner level: every section, including ones added later, plus
  staff accounts, the audit log and the access log.
- **Municipalities** decide whose members and volunteers it sees
  (`src/modules/auth/municipality-scope.ts`). Owners see everyone. Other
  accounts see either "all municipalities" (for example, the party
  president) or only the municipalities an owner assigned. An account with
  none assigned sees nobody.
  - A member outside the account's municipalities answers "not found".
  - Only staff who see every municipality can change a member's
    municipality, or use the duplicates, paper scans and website import
    (`AllMunicipalitiesGuard`).

Owners manage staff accounts in sdl-admin. Every change there asks for a
fresh authenticator code and is written to the audit log. New accounts get
an emailed link to choose their own password. `create-admin` (below) remains
the way in when nobody can sign in.

Member and volunteer data is GDPR special-category data (political opinion):

- Every view is recorded in the access log.
- The audit log keeps which fields changed, never their values.
- None of it is sent to outside services. AI translation in sdl-admin is for
  public website content only.

## Run locally

```bash
npm install
cp .env.example .env     # then fill in JWT_SECRET and, for email, SMTP_*
npm run start:dev        # http://localhost:3000/api
```

It needs a local MongoDB at `mongodb://localhost:27017` (change it with
`MONGO_URI_LOCAL`). For sdl-admin without an authenticator during local
development, set `TWO_FACTOR_DISABLED=true`. It only works together with
`NODE_ENV=development`.

## Settings

`.env.example` lists every setting with a comment. The main ones:

| Variable | |
| --- | --- |
| `NODE_ENV` | `production` on the server. |
| `MONGO_URI` | Required in production. Locally, `MONGO_URI_LOCAL` is used. |
| `DB_NAME` | Database name. |
| `JWT_SECRET`, `JWT_EXPIRATION` | Sign-in tokens. |
| `PORT`, `BIND_ADDRESS` | Default `3000` on `127.0.0.1`, reachable only through nginx. |
| `TRUST_PROXY_HOPS` | Proxies in front of the app, for the visitor's real IP. |
| `SMTP_*` | Email: applications, contact form, staff invitations. |
| `UPLOADS_DIR`, `ASSETS_DIR` | Uploads, and the PDF templates and fonts. On the server, `UPLOADS_DIR=/var/www/sdl/uploads`. |
| `SITE_URL`, `ADMIN_URL` | Links in emails and link previews. |
| `MEMBER_SYNC_HOUR`, `MEMBER_SYNC_DISABLED` | The daily import of website applications into members (default 03:00). |
| `ANTHROPIC_API_KEY` | Optional. Turns on the translate button for public content in sdl-admin. |
| `CORS_ORIGINS` | Extra browser origins. The SDL sites are always allowed. |

The `assets/` folder (PDF templates and fonts) and `.env` are not in git.
They must exist on the server, and the startup log names anything missing.

## Command-line tools

Build first (`npm run build`), then run them from the backend folder:

| Command | |
| --- | --- |
| `node dist/cli/create-admin.js ana@sdl.org.mk --permissions members,videos` | Creates a staff account or replaces its permissions. Also `--reset-password`, `--reset-2fa` and `--enable`. |
| `node dist/cli/assign-municipalities.js` | Gives members and volunteers saved before the municipality list a municipality, by matching the typed text. It only reports unless you add `--apply`. Text it cannot match is left for an owner to set in sdl-admin. |
| `node dist/cli/import-strapi-news.js` | One-time copy of the news from the old Strapi CMS. |
| `node dist/cli/seed-videos.js` | Adds the videos that used to be hard-coded in the website. |

## Tests

```bash
npm run typecheck
npm test              # or npm run test:cov, which the deploy runs
```

The tests start their own in-memory MongoDB, so no database is needed.

## Deploy

`deploy-sdl.sh` has the deploy commands for all the SDL projects. Load it
into your shell with `source deploy-sdl.sh`, then run `sdl-help` to list
them. For this project:

```bash
sdl-deploy-backend   # type-check, tests, build, back up the server copy, upload, restart
sdl-status           # backend, website renderer and nginx
sdl-logs             # recent logs
```

On the server the backend runs as the systemd unit `sdl-backend` from
`/var/www/sdl-backend`. The server's nginx sites are in `deploy/nginx`, the
website renderer's unit is in `deploy/website`, and Node upgrades are
described in `deploy/node`.

## More

- `docs/security-backlog.md`: open security work.
- `docs/link-previews.md`: link previews for shared links, and the sitemap.
