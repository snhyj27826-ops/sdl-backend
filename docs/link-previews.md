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
   - news articles (`/news/<slug>`, read from the CMS): title, excerpt or the
     start of the text, cover image (the largest version under 300 KB, which
     WhatsApp needs), publish date; the logo card if there is no cover;
   - people (`/organization/president`, `/organization/member/<id>`, …):
     name, role, profession, photo;
   - fixed pages (`/apply`, `/news`, `/contact`, …): their title and
     description from `src/modules/link-preview/static-pages.ts`;
   - anything else: the defaults.

   Results are cached for 10 minutes. If the CMS is slow or down, the
   defaults are used; if sdl-backend is down, nginx serves `index.html` with
   its defaults. People are never sent there, only crawlers.

Optional `.env` settings (defaults shown): `SITE_URL=https://sdl.org.mk`,
`STRAPI_URL=https://cms.sdl.org.mk`.

## nginx (one-time, on the server)

In the `http { }` block (e.g. `/etc/nginx/conf.d/sdl-link-preview-map.conf`):

```nginx
map $http_user_agent $sdl_link_preview_bot {
    default 0;
    "~*(facebookexternalhit|facebookcatalog|facebot|meta-externalagent|whatsapp|viber|telegrambot|twitterbot|linkedinbot|slackbot|discordbot|skypeuripreview|microsoftpreview|pinterest|redditbot|embedly|vkshare|snapchat|iframely|mastodon|bluesky|applebot)" 1;
}
```

In the website's `server { }` block, replace the existing
`location / { try_files $uri $uri/ /index.html; }` with:

```nginx
location / {
    try_files $uri $uri/ @sdl_spa;
}

location @sdl_spa {
    if ($sdl_link_preview_bot) {
        rewrite ^ /__link-preview$uri last;
    }
    try_files /index.html =404;
}

location ^~ /__link-preview/ {
    internal;
    proxy_pass http://127.0.0.1:3000/api/link-preview/;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 3s;
    proxy_read_timeout 8s;
    # If sdl-backend is down, crawlers still get the default tags.
    proxy_intercept_errors on;
    error_page 500 502 503 504 = /index.html;
}
```

Then `sudo nginx -t && sudo systemctl reload nginx`. Do the same for
internal-dev if you want to try it there first (set `SITE_URL` on that
backend accordingly).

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
