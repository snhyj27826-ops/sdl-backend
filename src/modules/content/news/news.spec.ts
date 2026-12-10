import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { promises as fs } from 'fs';
import { Model } from 'mongoose';
import sharp = require('sharp');
import { PERMISSIONS_KEY } from '../../../common/decorators/permissions.decorator';
import { HIDDEN_DIR } from '../../../common/upload-area';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { Permission } from '../../auth/roles.enum';
import { NewsAdminController } from './news-admin.controller';
import { NewsAdminService } from './news-admin.service';
import { NewsController } from './news.controller';
import {
  FindNewsDto,
  GalleryOrderDto,
  NewsArticleDto,
  UpdateNewsArticleDto,
} from './news.dto';
import { NEWS_FILES, saveImage } from './news-images';
import { NewsArticle, NewsArticleSchema } from './news.schema';
import { NewsService } from './news.service';

// Keeps the real uploads folder out of the tests.
jest.mock('../../../common/paths', () => ({
  UPLOADS_DIR: require('path').join(
    require('os').tmpdir(),
    `sdl-news-test-${process.pid}`,
  ),
  ASSETS_DIR: '',
}));

jest.setTimeout(120_000);

const picture = async (width = 3000, height = 2000) => {
  const buffer = await sharp({
    create: { width, height, channels: 3, background: '#3366aa' },
  })
    .jpeg()
    .toBuffer();
  return { buffer, originalname: 'a.jpg', size: buffer.length };
};

const fields: NewsArticleDto = {
  titleMk: 'Прв конгрес на Српската демократска лига',
  titleSr: 'Први конгрес Српске демократске лиге',
  titleEn: 'First congress',
  excerptMk: 'Кратко мк',
  excerptSr: 'Кратко ср',
  excerptEn: 'Short en',
  contentMk: 'Текст мк',
  contentSr: 'Текст ср',
  contentEn: 'Text en',
};

const exists = (path: string) =>
  fs.access(NEWS_FILES.filePath(path)!).then(
    () => true,
    () => false,
  );

describe('news DTOs', () => {
  const check = (cls: new () => object, body: Record<string, unknown>) =>
    validateSync(plainToInstance(cls, body), {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
  const fails = (body: Record<string, unknown>) =>
    check(NewsArticleDto, body).length > 0;

  it('requires every text in all three languages', () => {
    expect(check(NewsArticleDto, { ...fields })).toEqual([]);
    expect(fails({ ...fields, titleSr: undefined })).toBe(true);
    expect(fails({ ...fields, contentEn: '   ' })).toBe(true);
    expect(fails({ ...fields, excerptMk: 'x'.repeat(601) })).toBe(true);
    expect(fails({ ...fields, cover: '/etc/passwd' })).toBe(true);
  });

  it('tidies pasted text: line endings and extra blank lines', () => {
    const dto = plainToInstance(NewsArticleDto, {
      ...fields,
      contentMk: ' Прв.\r\n\r\n\r\n\r\nВтор. ',
    });
    expect(dto.contentMk).toBe('Прв.\n\nВтор.');
  });

  it('checks the slug, category, links and date', () => {
    expect(fails({ ...fields, slug: 'Prv-Kongres' })).toBe(false);
    expect(plainToInstance(NewsArticleDto, { slug: ' A-b ' }).slug).toBe('a-b');
    expect(fails({ ...fields, slug: 'прв' })).toBe(true);
    expect(fails({ ...fields, slug: 'a--b' })).toBe(true);
    expect(fails({ ...fields, category: 'sport' })).toBe(true);
    expect(
      fails({
        ...fields,
        externalLinks: ['https://youtu.be/abcdefghijk', '  '],
      }),
    ).toBe(false);
    expect(fails({ ...fields, externalLinks: ['javascript:alert(1)'] })).toBe(
      true,
    );
    expect(fails({ ...fields, externalLinks: 'https://x.mk' })).toBe(true);
    expect(fails({ ...fields, publishedAt: '2026-12-03T09:00:00Z' })).toBe(
      false,
    );
    expect(fails({ ...fields, publishedAt: 'yesterday' })).toBe(true);
  });

  it('allows partial updates and checks the gallery order and list query', () => {
    expect(check(UpdateNewsArticleDto, { isPublished: true })).toEqual([]);
    expect(check(UpdateNewsArticleDto, { titleMk: '' })).not.toEqual([]);
    expect(
      check(GalleryOrderDto, { ids: ['6560f0000000000000000001'] }),
    ).toEqual([]);
    expect(check(GalleryOrderDto, { ids: ['x'] })).not.toEqual([]);
    const query = plainToInstance(FindNewsDto, { page: '2', pageSize: '9' });
    expect(check(FindNewsDto, { page: '2', pageSize: '9' })).toEqual([]);
    expect(query).toMatchObject({ page: 2, pageSize: 9, locale: 'mk' });
    expect(check(FindNewsDto, { pageSize: '500' })).not.toEqual([]);
    expect(check(FindNewsDto, { category: 'all' })).not.toEqual([]);
  });
});

describe('news images', () => {
  afterEach(() =>
    fs.rm(NEWS_FILES.publicDir, { recursive: true, force: true }),
  );

  it('saves a large and a small JPEG, upright and without enlarging', async () => {
    const { buffer } = await picture(4000, 3000);
    const saved = await saveImage(buffer, 'prv-kongres', false);
    expect(saved).toMatchObject({
      url: '/uploads/news/prv-kongres.jpg',
      thumb: '/uploads/news/prv-kongres-small.jpg',
      width: 1920,
      height: 1440,
    });
    const thumb = await sharp(NEWS_FILES.filePath(saved.thumb)!).metadata();
    expect([thumb.format, thumb.width, thumb.height]).toEqual([
      'jpeg',
      800,
      600,
    ]);

    const small = await saveImage((await picture(500, 300)).buffer, 'x', false);
    expect([small.width, small.height]).toEqual([500, 300]);

    // A phone photo taken upright is stored landscape with a rotation tag.
    const rotated = await sharp((await picture(400, 200)).buffer)
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const upright = await saveImage(rotated, 'r', false);
    expect([upright.width, upright.height]).toEqual([200, 400]);
  });

  it('refuses a file that only looks like a picture', async () => {
    const fake = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(50),
    ]);
    await expect(saveImage(fake, 'x', false)).rejects.toThrow(
      BadRequestException,
    );
  });
});

describe('news', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let articles: Model<NewsArticle>;
  let admin: NewsAdminService;
  let news: NewsService;

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: NewsArticle.name, schema: NewsArticleSchema },
    ]);
    articles = db.module.get(getModelToken(NewsArticle.name));
    admin = new NewsAdminService(articles);
    news = new NewsService(articles);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await db.clear();
    await fs.rm(NEWS_FILES.publicDir, { recursive: true, force: true });
    await fs.rm(HIDDEN_DIR, { recursive: true, force: true });
  });
  afterAll(() => db.close());

  describe('NewsAdminService', () => {
    it('creates a draft with a slug made from the Macedonian title', async () => {
      const article = await admin.create(fields);
      expect(article).toMatchObject({
        slug: 'prv-kongres-na-srpskata-demokratska-liga',
        title: { mk: fields.titleMk, sr: fields.titleSr, en: 'First congress' },
        excerpt: { en: 'Short en' },
        content: { sr: 'Текст ср' },
        category: 'general',
        author: 'Српска демократска лига',
        externalLinks: [],
        cover: null,
        gallery: [],
        isPublished: false,
        publishedAt: null,
      });
      expect((await admin.create(fields)).slug).toBe(
        'prv-kongres-na-srpskata-demokratska-liga-2',
      );
    });

    it('dates a published article today unless a date is given', async () => {
      const now = await admin.create({ ...fields, isPublished: true });
      expect(Date.now() - Date.parse(now.publishedAt!)).toBeLessThan(5000);
      const dated = await admin.create({
        ...fields,
        isPublished: true,
        publishedAt: new Date('2026-10-13T21:37:36Z'),
      });
      expect(dated.publishedAt).toBe('2026-10-13T21:37:36.000Z');
    });

    it('refuses a slug another article has', async () => {
      await admin.create({ ...fields, slug: 'vest' });
      await expect(admin.create({ ...fields, slug: 'vest' })).rejects.toThrow(
        ConflictException,
      );
      const other = await admin.create(fields);
      await expect(admin.update(other._id, { slug: 'vest' })).rejects.toThrow(
        ConflictException,
      );
      // Its own slug is fine.
      expect((await admin.update(other._id, { slug: other.slug })).slug).toBe(
        other.slug,
      );
    });

    it('turns a duplicate key from a race into a conflict', async () => {
      await admin.create({ ...fields, slug: 'vest' });
      jest.spyOn(articles, 'exists').mockReturnValue({
        exec: () => Promise.resolve(null),
      } as never);
      await expect(admin.create({ ...fields, slug: 'vest' })).rejects.toThrow(
        ConflictException,
      );
      jest.restoreAllMocks();
      const other = await admin.create(fields);
      jest.spyOn(articles, 'exists').mockReturnValue({
        exec: () => Promise.resolve(null),
      } as never);
      await expect(admin.update(other._id, { slug: 'vest' })).rejects.toThrow(
        ConflictException,
      );
    });

    it('updates single fields in single languages', async () => {
      const { _id } = await admin.create(fields);
      const updated = await admin.update(_id, {
        titleSr: 'Нови наслов',
        category: 'press',
        author: 'Прес служба',
        externalLinks: ['https://youtu.be/abcdefghijk'],
      });
      expect(updated).toMatchObject({
        title: { mk: fields.titleMk, sr: 'Нови наслов' },
        category: 'press',
        author: 'Прес служба',
        externalLinks: ['https://youtu.be/abcdefghijk'],
      });
      expect(updated.publishedAt).toBeNull();
      // Publishing dates it; publishing again keeps the date.
      const published = await admin.update(_id, { isPublished: true });
      expect(published.publishedAt).not.toBeNull();
      const again = await admin.update(_id, { titleEn: 'X' });
      expect(again.publishedAt).toBe(published.publishedAt);
    });

    it('finds one, lists newest first with drafts by start date, 404s', async () => {
      const old = await admin.create({
        ...fields,
        isPublished: true,
        publishedAt: new Date('2026-01-01'),
      });
      const fresh = await admin.create({
        ...fields,
        isPublished: true,
        publishedAt: new Date('2026-12-01'),
      });
      const draft = await admin.create(fields);
      expect((await admin.findAll()).map((a) => a._id)).toEqual([
        draft._id,
        fresh._id,
        old._id,
      ]);
      expect((await admin.findOne(old._id)).slug).toBe(old.slug);
      await expect(admin.findOne('nope')).rejects.toThrow(NotFoundException);
      await expect(admin.findOne('6560f0000000000000000001')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('keeps a draft’s pictures hidden and moves them when published', async () => {
      const { _id } = await admin.create({ ...fields, slug: 'vest' });
      const withCover = await admin.setCover(_id, await picture());
      expect(withCover.cover!.url).toMatch(
        /^\/uploads\/hidden\/news\/[\w-]{16}-vest-cover\.jpg$/,
      );
      const withGallery = await admin.addToGallery(_id, [
        await picture(),
        await picture(),
      ]);
      expect(withGallery.gallery).toHaveLength(2);
      const hidden = [
        withGallery.cover!.url,
        withGallery.cover!.thumb,
        ...withGallery.gallery.flatMap((g) => [g.url, g.thumb]),
      ];
      expect(hidden.every((p) => p.startsWith('/uploads/hidden/news/'))).toBe(
        true,
      );

      const published = await admin.update(_id, { isPublished: true });
      expect(published.cover!.url).toBe('/uploads/news/vest-cover.jpg');
      expect(published.cover!.thumb).toBe('/uploads/news/vest-cover-small.jpg');
      expect(published.gallery.map((g) => g.url)).toEqual([
        '/uploads/news/vest.jpg',
        '/uploads/news/vest-2.jpg',
      ]);
      expect(published.gallery.map((g) => g._id)).toEqual(
        withGallery.gallery.map((g) => g._id),
      );
      for (const path of hidden) expect(await exists(path)).toBe(false);
      expect(await exists(published.gallery[1].thumb)).toBe(true);

      // Nothing to move on an ordinary edit.
      const edited = await admin.update(_id, { titleEn: 'X' });
      expect(edited.cover).toEqual(published.cover);

      const unpublished = await admin.update(_id, { isPublished: false });
      expect(unpublished.cover!.url).toMatch(/^\/uploads\/hidden\/news\//);
      expect(await exists(published.cover!.url)).toBe(false);
    });

    it('deletes moved copies when the update fails', async () => {
      const { _id } = await admin.create({ ...fields, slug: 'vest' });
      const { cover } = await admin.setCover(_id, await picture());
      await admin.create({ ...fields, slug: 'zafatena' });
      await expect(
        admin.update(_id, { isPublished: true, slug: 'zafatena' }),
      ).rejects.toThrow(ConflictException);
      jest.spyOn(articles, 'findByIdAndUpdate').mockImplementationOnce(() => {
        throw new Error('db down');
      });
      await expect(admin.update(_id, { isPublished: true })).rejects.toThrow(
        'db down',
      );
      expect(await exists(cover!.url)).toBe(true);
      expect(await exists('/uploads/news/vest-cover.jpg')).toBe(false);
    });

    it('replaces and removes the cover, deleting old files', async () => {
      const { _id } = await admin.create({ ...fields, isPublished: true });
      const first = (await admin.setCover(_id, await picture())).cover!;
      const second = (await admin.setCover(_id, await picture())).cover!;
      expect(second.url).not.toBe(first.url);
      expect(await exists(first.url)).toBe(false);
      expect(await exists(first.thumb)).toBe(false);
      expect((await admin.removeCover(_id)).cover).toBeNull();
      expect(await exists(second.url)).toBe(false);

      await expect(admin.setCover(_id, undefined as never)).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        admin.setCover(_id, {
          buffer: Buffer.from('%PDF-1.7'),
          originalname: 'a.pdf',
          size: 8,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('deletes a new cover when saving the record fails', async () => {
      const { _id } = await admin.create({ ...fields, isPublished: true });
      jest.spyOn(articles, 'findByIdAndUpdate').mockImplementationOnce(() => {
        throw new Error('db down');
      });
      await expect(admin.setCover(_id, await picture())).rejects.toThrow(
        'db down',
      );
      await expect(fs.readdir(NEWS_FILES.publicDir)).resolves.toEqual([]);
    });

    it('orders and removes gallery pictures, within the limit', async () => {
      const { _id } = await admin.create({ ...fields, isPublished: true });
      const { gallery } = await admin.addToGallery(_id, [
        await picture(),
        await picture(),
        await picture(),
      ]);
      const ids = gallery.map((g) => g._id);
      const ordered = await admin.orderGallery(_id, [ids[2], ids[0], ids[1]]);
      expect(ordered.gallery.map((g) => g._id)).toEqual([
        ids[2],
        ids[0],
        ids[1],
      ]);
      await expect(admin.orderGallery(_id, [ids[0], ids[1]])).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        admin.orderGallery(_id, [ids[0], ids[1], '6560f0000000000000000001']),
      ).rejects.toThrow(BadRequestException);

      const removed = await admin.removeFromGallery(_id, ids[0]);
      expect(removed.gallery.map((g) => g._id)).toEqual([ids[2], ids[1]]);
      expect(await exists(gallery[0].url)).toBe(false);
      await expect(admin.removeFromGallery(_id, ids[0])).rejects.toThrow(
        NotFoundException,
      );

      await expect(admin.addToGallery(_id, [])).rejects.toThrow(
        BadRequestException,
      );
      const stored = (await articles.findById(_id).lean())!.gallery[0];
      await articles.updateOne(
        { _id },
        {
          $set: {
            gallery: Array.from({ length: 40 }, () => ({
              ...stored,
              _id: undefined,
            })),
          },
        },
      );
      await expect(admin.addToGallery(_id, [await picture()])).rejects.toThrow(
        BadRequestException,
      );
    });

    it('deletes the pictures already saved when a later one fails', async () => {
      const { _id } = await admin.create({ ...fields, isPublished: true });
      const broken = {
        buffer: Buffer.concat([
          Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
          Buffer.alloc(50),
        ]),
        originalname: 'b.jpg',
        size: 54,
      };
      await expect(
        admin.addToGallery(_id, [await picture(), broken]),
      ).rejects.toThrow(BadRequestException);
      await expect(fs.readdir(NEWS_FILES.publicDir)).resolves.toEqual([]);
    });

    it('streams pictures for sdl-admin, also hidden ones', async () => {
      const { _id } = await admin.create(fields);
      const { cover } = await admin.setCover(_id, await picture());
      const { gallery } = await admin.addToGallery(_id, [await picture()]);
      expect(await admin.image(_id, cover!._id, false)).toBeDefined();
      expect(await admin.image(_id, gallery[0]._id, true)).toBeDefined();
      await expect(
        admin.image(_id, '6560f0000000000000000001', false),
      ).rejects.toThrow(NotFoundException);
    });

    it('deletes an article with its pictures', async () => {
      const { _id } = await admin.create({ ...fields, isPublished: true });
      const { cover } = await admin.setCover(_id, await picture());
      const { gallery } = await admin.addToGallery(_id, [await picture()]);
      expect(await admin.remove(_id)).toEqual({ deleted: true });
      expect(await articles.countDocuments()).toBe(0);
      expect(await exists(cover!.thumb)).toBe(false);
      expect(await exists(gallery[0].url)).toBe(false);
    });
  });

  describe('NewsService', () => {
    const add = (slug: string, extra: Partial<NewsArticleDto> = {}) =>
      admin.create({ ...fields, slug, isPublished: true, ...extra });

    it('lists published articles in one language, newest first, by page', async () => {
      await add('a', { publishedAt: new Date('2026-12-01') });
      await add('b', {
        publishedAt: new Date('2026-12-03'),
        category: 'events',
      });
      await add('c', { publishedAt: new Date('2026-12-02') });
      await admin.create({ ...fields, slug: 'draft' });

      const first = await news.findPublished({
        page: 1,
        pageSize: 2,
        locale: 'sr',
      });
      expect(first.data.map((a) => a.slug)).toEqual(['b', 'c']);
      expect(first.data[0]).toEqual({
        id: expect.any(String),
        slug: 'b',
        title: fields.titleSr,
        excerpt: 'Кратко ср',
        category: 'events',
        author: 'Српска демократска лига',
        publishedAt: '2026-12-03T00:00:00.000Z',
        updatedAt: expect.any(String),
        coverImage: null,
      });
      expect(first.meta.pagination).toEqual({
        page: 1,
        pageSize: 2,
        pageCount: 2,
        total: 3,
      });
      const events = await news.findPublished({
        page: 1,
        pageSize: 6,
        category: 'events',
        locale: 'en',
      });
      expect(events.data.map((a) => a.slug)).toEqual(['b']);
      expect(
        (await news.findPublished({ category: 'press' } as FindNewsDto)).meta
          .pagination,
      ).toEqual({ page: 1, pageSize: 6, pageCount: 1, total: 0 });
    });

    it('returns a published article with its text, pictures and links', async () => {
      const { _id } = await add('vest', {
        externalLinks: ['https://youtu.be/abcdefghijk'],
      });
      await admin.setCover(_id, await picture());
      await admin.addToGallery(_id, [await picture()]);
      const article = await news.findBySlug('vest', 'en');
      expect(article).toMatchObject({
        title: 'First congress',
        content: 'Text en',
        externalLinks: ['https://youtu.be/abcdefghijk'],
        coverImage: {
          url: '/uploads/news/vest-cover.jpg',
          thumb: '/uploads/news/vest-cover-small.jpg',
          width: 1920,
          height: 1280,
        },
        gallery: [{ url: '/uploads/news/vest.jpg', width: 1920 }],
      });
      expect(article!.gallery[0]).not.toHaveProperty('size');

      await admin.create({ ...fields, slug: 'draft' });
      expect(await news.findBySlug('draft', 'mk')).toBeNull();
      expect(await news.findBySlug('missing', 'mk')).toBeNull();
    });
  });

  describe('controllers', () => {
    it('admin endpoints need the news permission', () => {
      expect(new Reflector().get(PERMISSIONS_KEY, NewsAdminController)).toEqual(
        [Permission.News],
      );
    });

    it('pass requests through to the services', async () => {
      const controller = new NewsAdminController(admin);
      const { _id } = await controller.create({ ...fields, isPublished: true });
      expect(await controller.findAll()).toHaveLength(1);
      expect((await controller.findOne(_id)).slug).toBeDefined();
      await controller.update(_id, { slug: 'vest' });
      const { cover } = await controller.setCover(_id, await picture());
      const { gallery } = await controller.addToGallery(_id, [
        await picture(),
        await picture(),
      ]);
      await controller.orderGallery(_id, {
        ids: [gallery[1]._id, gallery[0]._id],
      });
      expect(await controller.image(_id, cover!._id, 'thumb')).toBeDefined();
      await controller.removeFromGallery(_id, gallery[0]._id);
      await controller.removeCover(_id);

      const site = new NewsController(news);
      expect((await site.findPublished({} as FindNewsDto)).data).toHaveLength(
        1,
      );
      expect((await site.findBySlug('vest', { locale: 'sr' })).title).toBe(
        fields.titleSr,
      );
      await expect(
        site.findBySlug('missing', { locale: 'mk' }),
      ).rejects.toThrow(NotFoundException);

      await controller.remove(_id);
      expect(await controller.findAll()).toEqual([]);
    });
  });
});
