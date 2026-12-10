import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { createMongoTestingModule } from '../../test-utils/mongo-memory';
import {
  OrganizationMember,
  OrganizationMemberSchema,
} from '../content/organization/organization-member.schema';
import { OrganizationService } from '../content/organization/organization.service';
import { NewsArticle, NewsArticleSchema } from '../content/news/news.schema';
import { NewsService } from '../content/news/news.service';
import { SitemapController } from './sitemap.controller';
import { SitemapService, escapeXml } from './sitemap.service';
import { SITEMAP_PAGES } from './static-pages';

jest.setTimeout(120_000);

const config = (values: Record<string, string> = {}) => ({
  get: (key: string) => values[key],
});

const localized = (mk: string) => ({ mk, sr: mk, en: mk });

/** The sitemap's addresses, each with its lastmod (or undefined) and translations. */
function parse(xml: string) {
  return [
    ...xml.matchAll(
      /<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?((?:<xhtml:link [^>]+\/>)*)<\/url>/g,
    ),
  ].map(([, loc, lastmod, links]) => ({
    loc,
    lastmod,
    alternates: Object.fromEntries(
      [...links.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map(
        ([, lang, href]) => [lang, href],
      ),
    ),
  }));
}

describe('SitemapService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let members: Model<OrganizationMember>;
  let articles: Model<NewsArticle>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: OrganizationMember.name, schema: OrganizationMemberSchema },
        { name: NewsArticle.name, schema: NewsArticleSchema },
      ],
      [OrganizationService, NewsService],
    );
    members = db.module.get(getModelToken(OrganizationMember.name));
    articles = db.module.get(getModelToken(NewsArticle.name));
  });

  const create = (siteUrl?: string) =>
    new SitemapService(
      config(siteUrl ? { SITE_URL: siteUrl } : {}) as never,
      db.module.get(NewsService),
      db.module.get(OrganizationService),
    );

  afterEach(() => db.clear());
  afterAll(() => db.close());

  const article = (slug: string, isPublished = true) =>
    articles.create({
      slug,
      title: localized(slug),
      excerpt: localized('Краток текст'),
      content: localized('Текст'),
      isPublished,
      publishedAt: new Date('2026-10-13T10:00:00Z'),
    });

  const person = (category: string[], isPublished = true) =>
    members.create({
      fullName: localized('Петар Петровиќ'),
      profession: localized('Правник'),
      biography: localized('Биографија'),
      category: category as never,
      isPublished,
    });

  it('lists the fixed pages, and nothing else when there is no content', async () => {
    const xml = await create().xml();
    expect(
      xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset'),
    ).toBe(true);
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(parse(xml).map((url) => url.loc)).toEqual(
      SITEMAP_PAGES.flatMap((path) => [
        `https://sdl.org.mk/${path}`,
        `https://sdl.org.mk/sr/${path}`,
        `https://sdl.org.mk/en/${path}`,
      ]),
    );
    expect(xml).not.toContain('agenda');
    expect(xml).not.toContain('<lastmod>');
  });

  it('names every translation of a page, with Macedonian as the default', async () => {
    const urls = parse(await create().xml());
    const home = {
      mk: 'https://sdl.org.mk/',
      sr: 'https://sdl.org.mk/sr/',
      en: 'https://sdl.org.mk/en/',
      'x-default': 'https://sdl.org.mk/',
    };
    for (const loc of [home.mk, home.sr, home.en]) {
      expect(urls.find((url) => url.loc === loc)?.alternates).toEqual(home);
    }
    expect(
      urls.find((url) => url.loc === 'https://sdl.org.mk/en/news')?.alternates,
    ).toEqual({
      mk: 'https://sdl.org.mk/news',
      sr: 'https://sdl.org.mk/sr/news',
      en: 'https://sdl.org.mk/en/news',
      'x-default': 'https://sdl.org.mk/news',
    });
  });

  it('adds published articles and dates the home page and news list by the newest', async () => {
    const first = await article('prv-kongres');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await article('vtor-kongres');
    await article('nacrt', false);

    const urls = parse(await create().xml());
    const byLoc = Object.fromEntries(urls.map((url) => [url.loc, url.lastmod]));
    expect(byLoc['https://sdl.org.mk/news/prv-kongres']).toBe(
      first.updatedAt!.toISOString(),
    );
    expect(byLoc['https://sdl.org.mk/sr/news/prv-kongres']).toBe(
      first.updatedAt!.toISOString(),
    );
    expect(byLoc['https://sdl.org.mk/news/vtor-kongres']).toBe(
      second.updatedAt!.toISOString(),
    );
    expect(byLoc['https://sdl.org.mk/']).toBe(second.updatedAt!.toISOString());
    expect(byLoc['https://sdl.org.mk/news']).toBe(
      second.updatedAt!.toISOString(),
    );
    expect(Object.keys(byLoc).some((loc) => loc.includes('nacrt'))).toBe(false);
  });

  it('adds published people and the pages of the roles someone holds', async () => {
    const president = await person(['president']);
    const committee = await person(['central-committee', 'contact-person']);
    await person(['executive-committee'], false);

    const locs = parse(await create().xml()).map((url) => url.loc);
    expect(locs).toEqual(
      expect.arrayContaining([
        'https://sdl.org.mk/organization/president',
        'https://sdl.org.mk/public-information/contact-person',
        'https://sdl.org.mk/public-information/party-bodies/central-committee',
        `https://sdl.org.mk/organization/member/${String(president._id)}`,
        `https://sdl.org.mk/organization/member/${String(committee._id)}`,
      ]),
    );
    // Nobody published holds these roles, so their pages would be empty.
    for (const empty of [
      'organization/vice-president',
      'organization/secretary-general',
      'public-information/party-bodies/executive-committee',
    ]) {
      expect(locs).not.toContain(`https://sdl.org.mk/${empty}`);
    }
    expect(
      locs.filter((loc) => loc.includes('/organization/member/')),
    ).toHaveLength(2 * 3);
  });

  it('honours SITE_URL', async () => {
    const xml = await create('https://example.org/').xml();
    expect(parse(xml)[0].loc).toBe('https://example.org/');
  });

  it('escapes XML', () => {
    expect(escapeXml(`a<b>&'"`)).toBe('a&lt;b&gt;&amp;&apos;&quot;');
  });
});

describe('SitemapController', () => {
  it('returns the sitemap', async () => {
    const sitemap = { xml: jest.fn().mockResolvedValue('<urlset/>') };
    const controller = new SitemapController(sitemap as never);
    await expect(controller.xml()).resolves.toBe('<urlset/>');
  });
});
