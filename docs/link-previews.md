# Link previews (WhatsApp, Viber, Facebook, Telegram, X…)

When a website link is pasted into a chat or post, the app's crawler fetches
the page and reads its Open Graph `<meta>` tags. Crawlers do not run
JavaScript, so the Angular site alone can only show one fixed preview.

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
   defaults are used; if sdl-backend is down, nginx serves `index.html` with
   its defaults. People are never sent there, only crawlers.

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

In `/etc/nginx/sites-available/frontend`, the former
`location / { try_files $uri $uri/ /index.html; }` became:

```nginx
location / {
    try_files $uri $uri/ @sdl_spa;
}

location @sdl_spa {
    if ($sdl_link_preview_bot) {
        rewrite ^ /__link-preview$uri last;
    }
    # Internal redirect, so the "location = /index.html" no-cache header
    # still applies.
    try_files $uri /index.html;
}

location ^~ /__link-preview/ {
    internal;
    proxy_pass http://127.0.0.1:3000/api/link-preview/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 3s;
    proxy_read_timeout 8s;
    # If sdl-backend fails, crawlers still get index.html with default tags.
    proxy_intercept_errors on;
    error_page 404 500 502 503 504 = /index.html;
}
```

To undo: copy the backup back over the site file, delete the map file,
then `nginx -t && systemctl reload nginx`.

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
search engines at it). It lists:

- the fixed pages in `SITEMAP_PAGES` (`static-pages.ts`);
- the pages of `CATEGORY_PAGES` (president, central committee…), but only while
  someone of that category is published, so empty pages stay out;
- every published news article, with its last change as `lastmod`; the home
  page and the news list carry the newest article's date;
- every published person's page (`/organization/member/<id>`).

When the website gets a new page, add it to `SITEMAP_PAGES`, and to
`STATIC_PAGES` for its link preview.
