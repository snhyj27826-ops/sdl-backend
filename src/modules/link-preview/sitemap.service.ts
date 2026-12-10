import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NewsService } from '../content/news/news.service';
import { OrganizationService } from '../content/organization/organization.service';
import { CATEGORY_PAGES, SITEMAP_PAGES } from './static-pages';

interface SitemapUrl {
  path: string;
  lastmod?: Date;
}

// sitemap.xml for search engines: the fixed pages, every published news
// article and every published person's page, each in all three languages. Built from the database on
// each request, so new content appears without a deploy.
@Injectable()
export class SitemapService {
  constructor(
    private readonly config: ConfigService,
    private readonly news: NewsService,
    private readonly organization: OrganizationService,
  ) {}

  private get siteUrl() {
    return (
      this.config.get<string>('SITE_URL') ?? 'https://sdl.org.mk'
    ).replace(/\/+$/, '');
  }

  async xml(): Promise<string> {
    const [articles, people] = await Promise.all([
      this.news.sitemapEntries(),
      this.organization.sitemapEntries(),
    ]);
    const latestNews = newest(articles.map((article) => article.updatedAt));
    const categories = new Set(people.flatMap((person) => person.category));

    const urls: SitemapUrl[] = [
      ...SITEMAP_PAGES.map((path) => ({
        path,
        // The home page and the news list change with every article.
        lastmod: path === '' || path === 'news' ? latestNews : undefined,
      })),
      ...Object.entries(CATEGORY_PAGES)
        .filter(([, category]) => categories.has(category as never))
        .map(([path]) => ({ path })),
      ...articles.map((article) => ({
        path: `news/${encodeURIComponent(article.slug)}`,
        lastmod: article.updatedAt,
      })),
      ...people.map((person) => ({
        path: `organization/member/${encodeURIComponent(String(person._id))}`,
        lastmod: person.updatedAt,
      })),
    ];

    // Every page in every language, each listing its translations, as Google
    // asks for multilingual sites. x-default is the Macedonian page.
    const entries = urls.flatMap(({ path, lastmod }) => {
      const address = (lang: string) =>
        escapeXml(`${this.siteUrl}${localizePath(path, lang)}`);
      const alternates = [
        ...LANGUAGES.map((lang) => [lang, address(lang)]),
        ['x-default', address(DEFAULT_LANGUAGE)],
      ]
        .map(
          ([hreflang, href]) =>
            `<xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}"/>`,
        )
        .join('');
      const date = lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : '';
      return LANGUAGES.map(
        (lang) =>
          `  <url><loc>${address(lang)}</loc>${date}${alternates}</url>`,
      );
    });
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      ...entries,
      '</urlset>',
      '',
    ].join('\n');
  }
}

/** The website's languages: Macedonian at /, the others under /sr/ and /en/. */
export const LANGUAGES = ['mk', 'sr', 'en'];
const DEFAULT_LANGUAGE = 'mk';

/** A page's address in a language: ('news', 'sr') → /sr/news, ('', 'sr') → /sr/. */
export function localizePath(path: string, lang: string): string {
  const prefix = lang === DEFAULT_LANGUAGE ? '' : `/${lang}`;
  return path ? `${prefix}/${path}` : `${prefix}/`;
}

function newest(dates: (Date | undefined)[]): Date | undefined {
  const times = dates.filter((date): date is Date => !!date).map(Number);
  return times.length ? new Date(Math.max(...times)) : undefined;
}

export function escapeXml(text: string): string {
  return text.replace(
    /[<>&'"]/g,
    (char) =>
      ({
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        "'": '&apos;',
        '"': '&quot;',
      })[char] as string,
  );
}
