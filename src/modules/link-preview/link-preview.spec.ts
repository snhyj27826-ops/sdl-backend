import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { createMongoTestingModule } from '../../test-utils/mongo-memory';
import {
  OrganizationMember,
  OrganizationMemberSchema,
} from '../content/organization/organization-member.schema';
import { OrganizationService } from '../content/organization/organization.service';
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

const cmsAnswer = (data: unknown[], ok = true) =>
  ({
    ok,
    status: ok ? 200 : 500,
    json: () => Promise.resolve({ data }),
  }) as Response;

const localized = (mk: string) => ({ mk, sr: mk, en: mk });

describe('LinkPreviewService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let members: Model<OrganizationMember>;
  let service: LinkPreviewService;
  let fetchMock: jest.SpyInstance;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [{ name: OrganizationMember.name, schema: OrganizationMemberSchema }],
      [OrganizationService],
    );
    members = db.module.get(getModelToken(OrganizationMember.name));
  });

  beforeEach(() => {
    service = new LinkPreviewService(
      config() as never,
      db.module.get(OrganizationService),
    );
    fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(cmsAnswer([]));
  });

  afterEach(async () => {
    fetchMock.mockRestore();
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

  it('honours SITE_URL and STRAPI_URL', async () => {
    service = new LinkPreviewService(
      config({
        SITE_URL: 'https://dev.sdl.mk/',
        STRAPI_URL: 'https://cms.dev/',
      }) as never,
      db.module.get(OrganizationService),
    );
    expect((await service.meta('news')).url).toBe('https://dev.sdl.mk/news');
    await service.meta('news/a');
    expect(String(fetchMock.mock.calls[0][0])).toMatch(
      /^https:\/\/cms\.dev\/api\/articles\?/,
    );
  });

  describe('news articles', () => {
    const article = {
      title: 'Прв конгрес',
      excerpt: '',
      content: '# Наслов\n\nВо **преполната** сала [линк](https://x.mk) ...',
      displayPublishedAt: '2026-10-13T21:37:36.573Z',
      updatedAt: '2026-10-14T08:00:00.000Z',
      coverImage: {
        url: '/uploads/cover.jpg',
        width: 4000,
        height: 3000,
        size: 2400,
        mime: 'image/jpeg',
        alternativeText: '',
        formats: {
          large: {
            url: '/uploads/large_cover.jpg',
            width: 1000,
            height: 750,
            size: 113,
          },
          medium: {
            url: '/uploads/medium_cover.jpg',
            width: 750,
            height: 563,
            size: 68,
          },
        },
      },
    };

    it('shows the title, the text and a cover small enough for WhatsApp', async () => {
      fetchMock.mockResolvedValueOnce(cmsAnswer([article]));
      const meta = await service.meta('news/prv-kongres');

      expect(meta).toMatchObject({
        type: 'article',
        title: 'Прв конгрес',
        description: 'Наслов Во преполната сала линк ...',
        publishedTime: '2026-10-13T21:37:36.573Z',
        modifiedTime: '2026-10-14T08:00:00.000Z',
        image: {
          url: 'https://cms.sdl.org.mk/uploads/large_cover.jpg',
          width: 1000,
          height: 750,
          type: 'image/jpeg',
          alt: 'Прв конгрес',
        },
      });
      const query = new URL(String(fetchMock.mock.calls[0][0])).searchParams;
      expect(query.get('filters[slug][$eq]')).toBe('prv-kongres');
      expect(query.get('locale')).toBe('mk');
    });

    it('prefers the excerpt and shortens long text at a word', async () => {
      fetchMock.mockResolvedValueOnce(
        cmsAnswer([{ ...article, excerpt: 'збор '.repeat(80) }]),
      );
      const { description } = await service.meta('news/x');
      expect(description.length).toBeLessThanOrEqual(201);
      expect(description).toMatch(/збор…$/);
    });

    it('falls back to a smaller version when the large one is too heavy', async () => {
      const heavy = {
        ...article.coverImage,
        formats: {
          large: { ...article.coverImage.formats.large, size: 900 },
          medium: { ...article.coverImage.formats.medium, size: 400 },
          small: {
            url: 'https://cdn.x/small.jpg',
            width: 500,
            height: 375,
            size: 350,
          },
        },
      };
      fetchMock.mockResolvedValueOnce(
        cmsAnswer([{ ...article, coverImage: heavy }]),
      );
      // Nothing is under the limit: the smallest one is used.
      expect((await service.meta('news/x')).image.url).toBe(
        'https://cdn.x/small.jpg',
      );
    });

    it('uses the logo card when there is no cover', async () => {
      fetchMock.mockResolvedValueOnce(
        cmsAnswer([{ ...article, coverImage: null, content: '' }]),
      );
      const meta = await service.meta('news/x');
      expect(meta.image.url).toBe(
        'https://sdl.org.mk/assets/share/sdl-share.jpg',
      );
      expect(meta.description).toBe(DEFAULT_DESCRIPTION);
    });

    it('tries Serbian and English when there is no Macedonian version', async () => {
      fetchMock
        .mockResolvedValueOnce(cmsAnswer([]))
        .mockResolvedValueOnce(
          cmsAnswer([{ ...article, title: 'Први конгрес' }]),
        );
      expect((await service.meta('news/x')).title).toBe('Први конгрес');
      expect(
        new URL(String(fetchMock.mock.calls[1][0])).searchParams.get('locale'),
      ).toBe('sr');
    });

    it('falls back to the news page when the article or the CMS is missing', async () => {
      expect(await service.meta('news/missing')).toMatchObject({
        title: DEFAULT_TITLE,
        type: 'website',
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);

      fetchMock.mockResolvedValueOnce(cmsAnswer([], false));
      expect((await service.meta('news/x')).title).toBe(DEFAULT_TITLE);

      fetchMock.mockRejectedValueOnce(new Error('timeout'));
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

    fetchMock.mockResolvedValue(cmsAnswer([{ title: 'А' }]));
    await service.html('/news/a');
    await service.html('news/a');
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
