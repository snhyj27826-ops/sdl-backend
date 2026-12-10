# Link previews (WhatsApp, Viber, Facebook, Telegram, X…)

When a website link is pasted into a chat or post, the app's crawler fetches
the page and reads its Open Graph `<meta>` tags. Crawlers do not run
JavaScript. Since 2026-12 the website is rendered on the server (see
`sdl-frontend/docs/ssr.md`), so every page already arrives with its own tags.
Crawlers on Macedonian pages still go to sdl-backend, as below; crawlers on
`/sr/…` and `/en/…` pages get the server-rendered page in that language.

How it works:

1. **Defaults in `sdl-frontend/src/index.html`**: site name, description and
   the logo card `assets/share/sdl-share.jpg` (1200×630). Every page has at
   least these.
2. **Page-specific tags from sdl-backend**: nginx sends known crawlers to
   `/api/link-preview/<page path>`, which returns a small HTML page with:
   - news articles (`/news/<slug>`, from the `news_articles` collection, in
     Macedonian): title, excerpt, cover image (the large version when it is
     under 300 KB, which WhatsApp needs, else the 800 px one), publish date;
     the logo card if there is no cover;
   - people (`/organization/president`, `/organization/member/<id>`, …):
     name, role, profession, photo;
   - fixed pages (`/apply`, `/news`, `/contact`, …): their title and
     description from `src/modules/link-preview/static-pages.ts`;
   - anything else: the defaults.

   Results are cached for 10 minutes. If the database query fails, the
   defaults are used; if sdl-backend is down, nginx serves the server-rendered
   page instead. People are never sent there, only crawlers.

Optional `.env` setting (default shown): `SITE_URL=https://sdl.org.mk`.

## nginx (applied on the server on 2026-12-06)

Production (`sdl.org.mk`) only. internal-dev shares the same backend, whose
`SITE_URL` is sdl.org.mk, so it is left unchanged. The backup of the
previous config is `/root/nginx-frontend.backup-20261206-130353`.

`/etc/nginx/conf.d/sdl-link-preview-map.conf`:

```nginx
map $http_user_agent $sdl_link_preview_bot {
    default 0;
    "~*(facebookexternalhit|facebookcatalog|facebot|meta-externalagent|whatsapp|viber|telegrambot|twitterbot|linkedinbot|slackbot|discordbot|skypeuripreview|microsoftpreview|pinterest|redditbot|embedly|vkshare|snapchat|iframely|mastodon|bluesky|applebot)" 1;
}
```

The site config is versioned in `deploy/nginx/frontend` (applied with
`deploy/nginx/apply.sh`). Its `$sdl_backend_preview` map sends a crawler to
`/__link-preview<path>` (proxied to `/api/link-preview/<path>`) when the path
has no `/sr/` or `/en/` prefix; every other page request goes to the website
renderer on port 4000.

To undo: copy an `apply.sh` backup back over the site file, then
`nginx -t && systemctl reload nginx`.

Check from your machine:

```bash
curl -s -A "WhatsApp/2.24" https://sdl.org.mk/news/<slug> | grep og:
```

## Already-shared links

Apps cache previews. To refresh one:
- Facebook / Messenger / WhatsApp: https://developers.facebook.com/tools/debug/
  → paste the URL → "Scrape Again".
- Telegram: send the URL to @WebpageBot.
- Viber and others refresh on their own after a while.

## sitemap.xml

`https://sdl.org.mk/sitemap.xml` is built by `SitemapService` on each request
(nginx proxies it to `/api/sitemap.xml`; `robots.txt` in sdl-frontend points
search engines at it). It lists each page three times, at its Macedonian
(`/news`), Serbian (`/sr/news`) and English (`/en/news`) address, and each
entry names the other two as `xhtml:link` alternates, with Macedonian as
`x-default`. The pages are:

- the fixed pages in `SITEMAP_PAGES` (`static-pages.ts`);
- the pages of `CATEGORY_PAGES` (president, central committee…), but only while
  someone of that category is published, so empty pages stay out;
- every published news article, with its last change as `lastmod`; the home
  page and the news list carry the newest article's date;
- every published person's page (`/organization/member/<id>`).

When the website gets a new page, add it to `SITEMAP_PAGES`, and to
`STATIC_PAGES` for its link preview.
