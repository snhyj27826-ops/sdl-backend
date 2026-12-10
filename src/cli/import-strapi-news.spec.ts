import { getModelToken } from '@nestjs/mongoose';
import { promises as fs } from 'fs';
import { Model } from 'mongoose';
import sharp = require('sharp');
import { createMongoTestingModule } from '../test-utils/mongo-memory';
import { NEWS_FILES } from '../modules/content/news/news-images';
import {
  NewsArticle,
  NewsArticleSchema,
} from '../modules/content/news/news.schema';
import { NewsService } from '../modules/content/news/news.service';
import { Fetch, importStrapiNews, StrapiArticle } from './import-strapi-news';

jest.mock('../common/paths', () => ({
  UPLOADS_DIR: require('path').join(
    require('os').tmpdir(),
    `sdl-news-import-test-${process.pid}`,
  ),
  ASSETS_DIR: '',
}));

jest.setTimeout(120_000);

const SOURCE = 'https://cms.test';

const article = (
  locale: string,
  extra: Partial<StrapiArticle> = {},
): StrapiArticle => ({
  documentId: 'doc1',
  locale,
  title: `Наслов ${locale}`,
  slug: 'prv-kongres',
  excerpt: `Кратко ${locale}`,
  content: `Текст ${locale}\r\n\r\nВтор`,
  category: 'events',
  author: 'Српска Демоктарска Лига',
  externalLinks: ['https://youtu.be/abcdefghijk', '', { url: 'https://x.mk' }],
  coverImage: { url: '/uploads/cover.jpg' },
  imageGallery: [{ url: '/uploads/a.jpg' }, { url: 'https://cdn.test/b.jpg' }],
  displayPublishedAt: '2026-10-13T21:37:36.573Z',
  publishedAt: '2026-12-03T09:00:00.000Z',
  ...extra,
});

const json = (body: unknown, ok = true) =>
  ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;

describe('importStrapiNews', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let articles: Model<NewsArticle>;
  let jpg: Buffer;
  let pages: Record<string, StrapiArticle[][]>;
  let requested: string[];

  const get: Fetch = async (url) => {
    requested.push(url);
    if (url.includes('/api/articles?')) {
      const params = new URL(url).searchParams;
      const locale = params.get('locale')!;
      const page = Number(params.get('pagination[page]'));
      const list = pages[locale] ?? [[]];
      return json({
        data: list[page - 1] ?? [],
        meta: { pagination: { pageCount: list.length } },
      });
    }
    if (url.endsWith('missing.jpg')) return json(null, false);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () =>
        jpg.buffer.slice(jpg.byteOffset, jpg.byteOffset + jpg.length),
    } as Response;
  };

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: NewsArticle.name, schema: NewsArticleSchema },
    ]);
    articles = db.module.get(getModelToken(NewsArticle.name));
    jpg = await sharp({
      create: { width: 2400, height: 1600, channels: 3, background: '#a33' },
    })
      .jpeg()
      .toBuffer();
  });
  beforeEach(() => {
    requested = [];
    pages = {
      mk: [[article('mk')]],
      sr: [[article('sr', { imageGallery: [] })]],
      en: [[article('en', { excerpt: null })]],
    };
  });
  afterEach(async () => {
    await db.clear();
    await fs.rm(NEWS_FILES.publicDir, { recursive: true, force: true });
  });
  afterAll(() => db.close());

  it('copies articles in three languages with resized pictures', async () => {
    const lines: string[] = [];
    const result = await importStrapiNews(articles, `${SOURCE}/`, get, (line) =>
      lines.push(line),
    );
    expect(result).toEqual({ added: ['prv-kongres'], skipped: [] });
    expect(lines).toEqual(['+ prv-kongres (3 pictures)']);
    expect(requested).toContain(`${SOURCE}/uploads/cover.jpg`);
    expect(requested).toContain('https://cdn.test/b.jpg');

    const doc = (await articles.findOne({ slug: 'prv-kongres' }).lean())!;
    expect(doc).toMatchObject({
      title: { mk: 'Наслов mk', sr: 'Наслов sr', en: 'Наслов en' },
      // English had no summary: its first paragraph is used.
      excerpt: { mk: 'Кратко mk', en: 'Текст en' },
      content: { sr: 'Текст sr\n\nВтор' },
      category: 'events',
      author: 'Српска Демоктарска Лига',
      externalLinks: ['https://youtu.be/abcdefghijk', 'https://x.mk'],
      isPublished: true,
      publishedAt: new Date('2026-10-13T21:37:36.573Z'),
      cover: { url: '/uploads/news/prv-kongres-cover.jpg', width: 1920 },
    });
    // The gallery follows the Macedonian version.
    expect(doc.gallery.map((g) => g.url)).toEqual([
      '/uploads/news/prv-kongres.jpg',
      '/uploads/news/prv-kongres-2.jpg',
    ]);
    expect(
      (await new NewsService(articles).findBySlug('prv-kongres', 'sr'))!.title,
    ).toBe('Наслов sr');
  });

  it('skips articles already there and reads every page', async () => {
    await importStrapiNews(articles, SOURCE, get);
    pages.mk = [
      [article('mk')],
      [
        article('mk', {
          documentId: 'doc2',
          slug: 'vtora',
          category: 'sport',
          author: ' ',
          externalLinks: 'https://single.mk',
          coverImage: null,
          imageGallery: null,
          displayPublishedAt: null,
        }),
      ],
    ];
    const result = await importStrapiNews(articles, SOURCE, get);
    expect(result).toEqual({ added: ['vtora'], skipped: ['prv-kongres'] });
    expect(await articles.findOne({ slug: 'vtora' }).lean()).toMatchObject({
      // No Serbian or English version: the Macedonian text stands in.
      title: { sr: 'Наслов mk' },
      category: 'general',
      author: 'Српска демократска лига',
      externalLinks: ['https://single.mk'],
      gallery: [],
      publishedAt: new Date('2026-12-03T09:00:00.000Z'),
    });
  });

  it('stops on a Strapi error or a bad slug, leaving no files behind', async () => {
    pages.mk = [
      [article('mk', { imageGallery: [{ url: '/uploads/missing.jpg' }] })],
    ];
    await expect(importStrapiNews(articles, SOURCE, get)).rejects.toThrow(
      'Downloading https://cms.test/uploads/missing.jpg failed: 500',
    );
    await expect(fs.readdir(NEWS_FILES.publicDir)).resolves.toEqual([]);
    expect(await articles.countDocuments()).toBe(0);

    pages.mk = [[article('mk', { slug: 'Прв конгрес' })]];
    await expect(importStrapiNews(articles, SOURCE, get)).rejects.toThrow(
      'unusable slug',
    );

    const down: Fetch = async () => json(null, false);
    await expect(importStrapiNews(articles, SOURCE, down)).rejects.toThrow(
      'Strapi answered 500 for mk',
    );
  });
});
