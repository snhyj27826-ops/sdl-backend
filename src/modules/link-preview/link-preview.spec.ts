import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { createMongoTestingModule } from '../../test-utils/mongo-memory';
import {
  OrganizationMember,
  OrganizationMemberSchema,
} from '../content/organization/organization-member.schema';
import { OrganizationService } from '../content/organization/organization.service';
import { NewsArticle, NewsArticleSchema } from '../content/news/news.schema';
import { NewsService } from '../content/news/news.service';
import { LinkPreviewController } from './link-preview.controller';
import { renderPreviewHtml } from './link-preview.render';
import {
  LinkPreviewService,
  normalizePath,
  stripMarkdown,
} from './link-preview.service';
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE } from './static-pages';

jest.setTimeout(120_000);

const config = (values: Record<string, string> = {}) => ({
  get: (key: string) => values[key],
});

const localized = (mk: string) => ({ mk, sr: mk, en: mk });

describe('LinkPreviewService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let members: Model<OrganizationMember>;
  let articles: Model<NewsArticle>;
  let service: LinkPreviewService;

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
    new LinkPreviewService(
      config(siteUrl ? { SITE_URL: siteUrl } : {}) as never,
      db.module.get(OrganizationService),
      db.module.get(NewsService),
    );

  beforeEach(() => {
    service = create();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await db.clear();
  });
  afterAll(() => db.close());

  it('uses the defaults and the logo card for the home page and unknown pages', async () => {
    for (const path of ['', 'some/unknown']) {
      const meta = await service.meta(path);
      expect(meta).toMatchObject({
        title: DEFAULT_TITLE,
        description: DEFAULT_DESCRIPTION,
        type: 'website',
        url: `https://sdl.org.mk/${path}`,
        image: {
          url: 'https://sdl.org.mk/assets/share/sdl-share.jpg',
          width: 1200,
          height: 630,
        },
      });
    }
  });

  it('gives fixed pages their own title and description', async () => {
    expect(await service.meta('apply')).toMatchObject({
      title: 'Пријава за членство | СДЛ',
      description: expect.stringContaining('член'),
    });
    expect((await service.meta('agenda')).description).toBe(
      DEFAULT_DESCRIPTION,
    );
  });

  it('honours SITE_URL', async () => {
    service = create('https://dev.sdl.mk/');
    expect((await service.meta('news')).url).toBe('https://dev.sdl.mk/news');
  });

  describe('news articles', () => {
    const cover = {
      url: '/uploads/news/prv-kongres-cover.jpg',
      thumb: '/uploads/news/prv-kongres-cover-small.jpg',
      width: 1920,
      height: 1280,
      size: 250 * 1024,
      thumbSize: 60 * 1024,
    };
    const article = (extra: Record<string, unknown> = {}) =>
      articles.create({
        slug: 'prv-kongres',
        title: { mk: 'Прв конгрес', sr: 'Први конгрес', en: 'First congress' },
        excerpt: localized('Во преполната сала ...'),
        content: localized('Текст'),
        cover,
        isPublished: true,
        publishedAt: new Date('2026-10-13T21:37:36.573Z'),
        ...extra,
      });

    it('shows the Macedonian title, the text and the cover', async () => {
      const doc = await article();
      const meta = await service.meta('news/prv-kongres');

      expect(meta).toMatchObject({
        type: 'article',
        title: 'Прв конгрес',
        description: 'Во преполната сала ...',
        publishedTime: '2026-10-13T21:37:36.573Z',
        modifiedTime: doc.updatedAt!.toISOString(),
        image: {
          url: 'https://sdl.org.mk/uploads/news/prv-kongres-cover.jpg',
          width: 1920,
          height: 1280,
          type: 'image/jpeg',
          alt: 'Прв конгрес',
        },
      });
    });

    it('prefers the excerpt and shortens long text at a word', async () => {
      await article({ excerpt: localized('збор '.repeat(80)) });
      const { description } = await service.meta('news/prv-kongres');
      expect(description.length).toBeLessThanOrEqual(201);
      expect(description).toMatch(/збор…$/);
    });

    it('uses the small cover when the large one is too heavy for WhatsApp', async () => {
      await article({ cover: { ...cover, size: 900 * 1024 } });
      expect((await service.meta('news/prv-kongres')).image).toMatchObject({
        url: 'https://sdl.org.mk/uploads/news/prv-kongres-cover-small.jpg',
        width: 800,
        height: 533,
      });
    });

    it('uses the logo card when there is no cover', async () => {
      await article({ cover: undefined });
      const meta = await service.meta('news/prv-kongres');
      expect(meta.image.url).toBe(
        'https://sdl.org.mk/assets/share/sdl-share.jpg',
      );
    });

    it('falls back to the defaults for a missing or unpublished article', async () => {
      await article({ isPublished: false });
      expect(await service.meta('news/prv-kongres')).toMatchObject({
        title: DEFAULT_TITLE,
        type: 'website',
      });
      expect((await service.meta('news/missing')).title).toBe(DEFAULT_TITLE);
    });

    it('falls back to the defaults when the database fails', async () => {
      jest
        .spyOn(db.module.get(NewsService), 'findPublishedDocument')
        .mockRejectedValueOnce(new Error('timeout'));
      expect((await service.meta('news/x')).title).toBe(DEFAULT_TITLE);
    });
  });

  describe('people', () => {
    const person = (extra: Partial<OrganizationMember> = {}) =>
      members.create({
        fullName: localized('Петар Петровиќ'),
        profession: localized('Правник'),
        biography: localized('Долга биографија'),
        category: ['president'],
        ...extra,
      });

    it('shows the role, name, profession and photo', async () => {
      await person({ photo: '/uploads/petar.jpg' });
      expect(await service.meta('organization/president')).toMatchObject({
        type: 'profile',
        title: 'Претседател: Петар Петровиќ | СДЛ',
        description: 'Правник',
        image: {
          url: 'https://sdl.org.mk/uploads/petar.jpg',
          alt: 'Петар Петровиќ',
        },
      });
    });

    it('finds people by id and uses the logo card without a photo', async () => {
      // Older records may have no profession; the model would refuse one.
      const { insertedId } = await members.collection.insertOne({
        fullName: localized('Петар Петровиќ'),
        profession: localized(''),
        biography: localized('Долга биографија'),
        category: ['central-committee'],
        isPublished: true,
        sortOrder: 0,
      });
      const member = { _id: insertedId };
      const meta = await service.meta(`organization/member/${member._id}`);
      expect(meta).toMatchObject({
        title: 'Петар Петровиќ | СДЛ',
        description: 'Долга биографија',
      });
      expect(meta.image.url).toMatch(/sdl-share\.jpg$/);
    });

    it('keeps the page title when nobody is found', async () => {
      expect((await service.meta('organization/president')).title).toBe(
        'Претседател | СДЛ',
      );
      expect(
        (await service.meta(`organization/member/${new Types.ObjectId()}`))
          .title,
      ).toBe(DEFAULT_TITLE);
      expect((await service.meta('organization/member/not-an-id')).title).toBe(
        DEFAULT_TITLE,
      );
    });

    it('ignores unpublished people', async () => {
      await person({ isPublished: false });
      expect((await service.meta('organization/president')).title).toBe(
        'Претседател | СДЛ',
      );
    });
  });

  it('renders HTML once per path and serves repeats from the cache', async () => {
    const first = await service.html('/apply/?utm_source=fb');
    expect(first).toContain('<title>Пријава за членство | СДЛ</title>');
    expect(first).toContain(
      '<meta property="og:url" content="https://sdl.org.mk/apply" />',
    );

    const lookup = jest.spyOn(
      db.module.get(NewsService),
      'findPublishedDocument',
    );
    await service.html('/news/a');
    await service.html('news/a');
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('keeps the cache bounded', async () => {
    for (let i = 0; i < 510; i++) {
      await service.html(`unknown/${i}`);
    }
    const cache = (service as unknown as { cache: Map<string, unknown> }).cache;
    expect(cache.size).toBe(500);
    expect(cache.has('unknown/0')).toBe(false);
  });
});

describe('renderPreviewHtml', () => {
  it('escapes text and leaves out empty tags', () => {
    const html = renderPreviewHtml({
      title: 'A "quote" & <b>tag</b>',
      description: '',
      url: 'http://x.mk/a',
      type: 'website',
      image: { url: 'http://x.mk/i.jpg' },
    });
    expect(html).toContain(
      '<meta property="og:title" content="A &quot;quote&quot; &amp; &lt;b&gt;tag&lt;/b&gt;" />',
    );
    expect(html).not.toContain('name="description"');
    expect(html).not.toContain('og:image:secure_url');
    expect(html).not.toContain('og:image:width');
  });

  it('adds the secure image URL and article times when known', () => {
    const html = renderPreviewHtml({
      title: 'T',
      description: 'D',
      url: 'https://x.mk/a',
      type: 'article',
      image: { url: 'https://x.mk/i.jpg', width: 10, height: 5 },
      publishedTime: '2026-01-01T00:00:00.000Z',
    });
    expect(html).toContain('og:image:secure_url');
    expect(html).toContain('<meta property="og:image:width" content="10" />');
    expect(html).toContain('article:published_time');
    expect(html).toContain(
      '<meta name="twitter:card" content="summary_large_image" />',
    );
  });
});

describe('helpers', () => {
  it('normalizes paths', () => {
    expect(normalizePath('/news/a/?x=1#top')).toBe('news/a');
    expect(normalizePath('/')).toBe('');
  });

  it('turns Markdown into plain text', () => {
    expect(
      stripMarkdown('## Наслов\n- **точка** ![слика](a.jpg) <br/> `код`')
        .replace(/\s+/g, ' ')
        .trim(),
    ).toBe('Наслов точка код');
    expect(stripMarkdown(null)).toBe('');
  });
});

describe('LinkPreviewController', () => {
  const previews = { html: jest.fn().mockResolvedValue('<html>') };
  const controller = new LinkPreviewController(previews as never);

  it('passes the page path on', async () => {
    await controller.page({ path: '/api/link-preview/news/a' } as never);
    await controller.page({ path: '/api/link-preview' } as never);
    await controller.page({ path: '/elsewhere' } as never);
    expect(previews.html.mock.calls).toEqual([['/news/a'], [''], ['']]);
  });
});
