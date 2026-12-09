import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { promises as fs } from 'fs';
import { Model } from 'mongoose';
import { join } from 'path';
import { PERMISSIONS_KEY } from '../../../common/decorators/permissions.decorator';
import { HIDDEN_DIR } from '../../../common/upload-area';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { Permission } from '../../auth/roles.enum';
import {
  AdminTimelineEventDto,
  UpdateAdminTimelineEventDto,
} from './dto/admin-timeline-event.dto';
import { TimelineAdminController } from './timeline-admin.controller';
import { TimelineAdminService } from './timeline-admin.service';
import { IMAGE_FILES, normalizeImagePath } from './timeline-images';
import { TimelineEvent, TimelineEventSchema } from './timeline.schema';
import { TimelineService } from './timeline.service';

// Keeps the real uploads folder out of the tests.
jest.mock('../../../common/paths', () => ({
  UPLOADS_DIR: require('path').join(
    require('os').tmpdir(),
    `sdl-history-test-${process.pid}`,
  ),
  ASSETS_DIR: '',
}));

jest.setTimeout(120_000);

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const image = (buffer = JPG) => ({
  buffer,
  originalname: 'a.jpg',
  size: buffer.length,
});

const fields: AdminTimelineEventDto = {
  year: 1371,
  titleMk: 'Маричка битка',
  titleSr: 'Маричка битка',
  titleEn: 'Battle of Maritsa',
  descriptionMk: 'Опис мк',
  descriptionSr: 'Опис ср',
  descriptionEn: 'Description en',
  sortOrder: 0,
};

const exists = (path: string) =>
  fs.access(IMAGE_FILES.filePath(path)!).then(
    () => true,
    () => false,
  );

describe('AdminTimelineEventDto', () => {
  const check = (cls: new () => object, body: Record<string, unknown>) =>
    validateSync(plainToInstance(cls, body), {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

  it('reads form fields: numbers and booleans as text', () => {
    const form = {
      ...fields,
      year: '1903',
      sortOrder: '2',
      isPublished: 'false',
    };
    const dto = plainToInstance(AdminTimelineEventDto, form);
    expect(check(AdminTimelineEventDto, form)).toEqual([]);
    expect(dto.year).toBe(1903);
    expect(dto.sortOrder).toBe(2);
    expect(dto.isPublished).toBe(false);
  });

  it('requires the year and every text in all three languages', () => {
    const fails = (body: Record<string, unknown>) =>
      check(AdminTimelineEventDto, body).length > 0;
    expect(fails({ ...fields, descriptionEn: '  ' })).toBe(true);
    expect(fails({ ...fields, titleSr: undefined })).toBe(true);
    expect(fails({ ...fields, year: undefined })).toBe(true);
    expect(fails({ ...fields, year: '99' })).toBe(true);
    expect(fails({ ...fields, year: '1903.5' })).toBe(true);
    expect(fails({ ...fields, titleMk: 'x'.repeat(121) })).toBe(true);
    expect(fails({ ...fields, image: '/etc/passwd' })).toBe(true);
  });

  it('allows partial updates', () => {
    expect(check(UpdateAdminTimelineEventDto, { year: '1944' })).toEqual([]);
    expect(
      check(UpdateAdminTimelineEventDto, { descriptionMk: '' }),
    ).not.toEqual([]);
  });
});

describe('TimelineAdminService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let events: Model<TimelineEvent>;
  let service: TimelineAdminService;

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: TimelineEvent.name, schema: TimelineEventSchema },
    ]);
    events = db.module.get(getModelToken(TimelineEvent.name));
    service = new TimelineAdminService(events);
  });
  afterEach(async () => {
    await db.clear();
    await fs.rm(IMAGE_FILES.publicDir, { recursive: true, force: true });
    await fs.rm(HIDDEN_DIR, { recursive: true, force: true });
  });
  afterAll(() => db.close());

  it('creates an entry with an image named after the English title', async () => {
    const entry = await service.create(fields, image());

    expect(entry).toMatchObject({
      year: 1371,
      title: { mk: 'Маричка битка', en: 'Battle of Maritsa' },
      description: { sr: 'Опис ср' },
      image: '/uploads/timeline/battle-of-maritsa.jpg',
      sortOrder: 0,
      isPublished: true,
    });
    expect(await exists(entry.image!)).toBe(true);
    expect((await service.create(fields, image())).image).toBe(
      '/uploads/timeline/battle-of-maritsa-2.jpg',
    );
  });

  it('creates an entry without an image, and refuses a file that is not one', async () => {
    expect((await service.create(fields, undefined)).image).toBeNull();
    await expect(
      service.create(fields, image(Buffer.from('%PDF-1.7'))),
    ).rejects.toThrow(BadRequestException);
    expect(await events.countDocuments()).toBe(1);
  });

  it('lists every entry, hidden too, in website order', async () => {
    await service.create({ ...fields, year: 1944, titleMk: 'В' }, undefined);
    await service.create(
      { ...fields, year: 1903, titleMk: 'Б', sortOrder: 2, isPublished: false },
      undefined,
    );
    await service.create(
      { ...fields, year: 1903, titleMk: 'А', sortOrder: 1 },
      undefined,
    );

    const list = await service.findAll();
    expect(list.map((e) => e.title.mk)).toEqual(['А', 'Б', 'В']);
    expect(list[1].isPublished).toBe(false);
  });

  it('updates single fields and keeps the subtitle and category it does not edit', async () => {
    const entry = await service.create(fields, image());
    await events.updateOne(
      { _id: entry._id },
      {
        $set: {
          subtitle: { mk: 'п', sr: 'п', en: 's' },
          category: 'battle',
        },
      },
    );

    const updated = await service.update(
      entry._id,
      { year: 1372, titleEn: 'Battle on the Maritsa', sortOrder: 4 },
      undefined,
    );

    expect(updated).toMatchObject({
      year: 1372,
      title: {
        mk: 'Маричка битка',
        sr: 'Маричка битка',
        en: 'Battle on the Maritsa',
      },
      sortOrder: 4,
      image: entry.image,
    });
    const stored = await events.findById(entry._id).lean();
    expect(stored).toMatchObject({
      subtitle: { en: 's' },
      category: 'battle',
    });
  });

  it('replaces and removes the image, deleting old files', async () => {
    const entry = await service.create(fields, image());

    const replaced = await service.update(entry._id, {}, image(PNG));
    expect(replaced.image).toBe('/uploads/timeline/battle-of-maritsa.png');
    expect(await exists(entry.image!)).toBe(false);

    const removed = await service.update(
      entry._id,
      { removeImage: true },
      undefined,
    );
    expect(removed.image).toBeNull();
    expect(await exists(replaced.image!)).toBe(false);
    await expect(
      service.update(entry._id, { removeImage: true }, image()),
    ).rejects.toThrow(BadRequestException);
  });

  it('keeps hidden entries’ images out of the public folder', async () => {
    const hidden = await service.create(
      { ...fields, isPublished: false },
      image(PNG),
    );
    expect(hidden.image).toMatch(
      /^\/uploads\/hidden\/timeline\/[\w-]{16}-battle-of-maritsa\.png$/,
    );

    const shown = await service.update(
      hidden._id,
      { isPublished: true },
      undefined,
    );
    expect(shown.image).toBe('/uploads/timeline/battle-of-maritsa.png');
    expect(await exists(hidden.image!)).toBe(false);

    const again = await service.update(
      shown._id,
      { isPublished: false },
      undefined,
    );
    expect(again.image).toMatch(/^\/uploads\/hidden\/timeline\//);
    const file = await service.image(again._id);
    expect(file.getHeaders()).toMatchObject({ type: 'image/png' });

    // The website never sees the hidden entry.
    const site = await new TimelineService(events as never).findPublished({
      page: 1,
      limit: 10,
      locale: 'mk',
    });
    expect(site.total).toBe(0);
  });

  it('fixes old paths without a slash and hides old images at startup', async () => {
    await fs.mkdir(IMAGE_FILES.publicDir, { recursive: true });
    await fs.writeFile(join(IMAGE_FILES.publicDir, 'history-1.png'), PNG);
    await fs.writeFile(join(IMAGE_FILES.publicDir, 'history-2.png'), PNG);
    const base = {
      year: 1903,
      title: { mk: 'x', sr: 'x', en: 'x' },
      description: { mk: 'x', sr: 'x', en: 'x' },
    };
    const shown = await events.create({
      ...base,
      image: 'uploads/timeline/history-1.png',
    });
    const hidden = await events.create({
      ...base,
      isPublished: false,
      image: 'uploads/timeline/history-2.png',
    });
    const external = await events.create({
      ...base,
      isPublished: false,
      image: 'https://example.com/a.jpg',
    });

    await service.onApplicationBootstrap();

    expect((await events.findById(shown._id).lean())!.image).toBe(
      '/uploads/timeline/history-1.png',
    );
    expect(await exists('/uploads/timeline/history-1.png')).toBe(true);
    expect((await events.findById(hidden._id).lean())!.image).toMatch(
      /^\/uploads\/hidden\/timeline\/[\w-]{16}-history-2\.png$/,
    );
    expect(await exists('/uploads/timeline/history-2.png')).toBe(false);
    expect((await events.findById(external._id).lean())!.image).toBe(
      'https://example.com/a.jpg',
    );
  });

  it('keeps an image another entry still uses, also under its old path', async () => {
    const entry = await service.create(fields, image());
    await events.create({
      year: 1900,
      title: { mk: 'x', sr: 'x', en: 'x' },
      description: { mk: 'x', sr: 'x', en: 'x' },
      image: entry.image!.slice(1),
    });

    await expect(service.remove(entry._id)).resolves.toEqual({ deleted: true });
    expect(await exists(entry.image!)).toBe(true);
    expect(await events.countDocuments()).toBe(1);
  });

  it('deletes the entry and its image', async () => {
    const entry = await service.create(fields, image());
    await service.remove(entry._id);
    expect(await events.countDocuments()).toBe(0);
    expect(await exists(entry.image!)).toBe(false);
  });

  it('answers 404 for unknown or malformed ids', async () => {
    await expect(service.remove('nope')).rejects.toThrow(NotFoundException);
    await expect(
      service.update('6aeb7ead45973b74d0408935', {}, undefined),
    ).rejects.toThrow(NotFoundException);
    await expect(service.image('nope')).rejects.toThrow(NotFoundException);
  });
});

describe('normalizeImagePath', () => {
  it('adds the missing slash only to uploads paths', () => {
    expect(normalizeImagePath('uploads/timeline/a.png')).toBe(
      '/uploads/timeline/a.png',
    );
    expect(normalizeImagePath('/uploads/timeline/a.png')).toBe(
      '/uploads/timeline/a.png',
    );
    expect(normalizeImagePath('https://x.mk/a.png')).toBe('https://x.mk/a.png');
    expect(normalizeImagePath('')).toBeUndefined();
    expect(normalizeImagePath(null)).toBeUndefined();
  });
});

describe('TimelineAdminController', () => {
  it('needs the history permission and delegates', async () => {
    expect(
      new Reflector().get(PERMISSIONS_KEY, TimelineAdminController),
    ).toEqual([Permission.History]);
    const service = {
      findAll: jest.fn().mockResolvedValue('all'),
      create: jest.fn().mockResolvedValue('created'),
      update: jest.fn().mockResolvedValue('updated'),
      remove: jest.fn().mockResolvedValue('removed'),
      image: jest.fn().mockResolvedValue('image'),
    };
    const controller = new TimelineAdminController(service as never);
    const file = image();

    expect(await controller.findAll()).toBe('all');
    expect(await controller.image('id1')).toBe('image');
    expect(await controller.create(fields, file)).toBe('created');
    expect(service.create).toHaveBeenCalledWith(fields, file);
    expect(await controller.update('id1', { year: 1900 })).toBe('updated');
    expect(service.update).toHaveBeenCalledWith(
      'id1',
      { year: 1900 },
      undefined,
    );
    expect(await controller.remove('id1')).toBe('removed');
  });
});
