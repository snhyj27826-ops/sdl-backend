import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PERMISSIONS_KEY } from '../../../common/decorators/permissions.decorator';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { Permission } from '../../auth/roles.enum';
import { VideosAdminController, VideosController } from './videos.controller';
import { Video, VideoSchema } from './video.schema';
import { VideosService } from './videos.service';

jest.setTimeout(120_000);

const url = (id: string) => `https://www.youtube.com/watch?v=${id}`;

describe('VideosService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let videos: Model<Video>;
  let service: VideosService;

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: Video.name, schema: VideoSchema },
    ]);
    videos = db.module.get(getModelToken(Video.name));
    await videos.syncIndexes();
    service = new VideosService(videos);
  });
  afterEach(() => db.clear());
  afterAll(() => db.close());

  // Each video a minute older than the one before.
  async function seed(count: number, category = 'interview') {
    const now = Date.now();
    await videos.insertMany(
      Array.from({ length: count }, (_, i) => ({
        title: `Video ${i}`,
        url: url(`video${String(i).padStart(6, '0')}`),
        source: 'youtube',
        externalId: `video${String(i).padStart(6, '0')}`,
        category,
        createdAt: new Date(now - i * 60_000),
      })),
    );
  }

  it('works out the source and id from the link', async () => {
    const video = await service.create({
      title: '  Интервју  ',
      url: ' https://youtu.be/ytaNI_ASp8Q ',
      category: 'interview',
    });

    expect(video).toMatchObject({
      title: 'Интервју',
      url: 'https://youtu.be/ytaNI_ASp8Q',
      source: 'youtube',
      externalId: 'ytaNI_ASp8Q',
      category: 'interview',
    });
    expect(typeof video._id).toBe('string');
    expect(video.createdAt).toBeInstanceOf(Date);
  });

  it('rejects links it cannot read', async () => {
    await expect(
      service.create({
        title: 'x',
        url: 'https://vimeo.com/1',
        category: 'other',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(await videos.countDocuments()).toBe(0);
  });

  it('refuses the same video twice, even from another link form', async () => {
    await service.create({
      title: 'a',
      url: url('ytaNI_ASp8Q'),
      category: 'other',
    });
    await expect(
      service.create({
        title: 'b',
        url: 'https://www.youtube.com/shorts/ytaNI_ASp8Q',
        category: 'other',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('lists newest first, a page at a time', async () => {
    await seed(5);

    const first = await service.list({ page: 1, limit: 2 });
    expect(first.data.map((v) => v.title)).toEqual(['Video 0', 'Video 1']);
    expect(first).toMatchObject({ total: 5, hasMore: true });

    const last = await service.list({ page: 3, limit: 2 });
    expect(last.data.map((v) => v.title)).toEqual(['Video 4']);
    expect(last.hasMore).toBe(false);
  });

  it('filters by category', async () => {
    await seed(2, 'interview');
    await service.create({
      title: 'Rally',
      url: url('rally000001'),
      category: 'event',
    });

    const page = await service.list({ page: 1, limit: 10, category: 'event' });
    expect(page.data.map((v) => v.title)).toEqual(['Rally']);
    expect(page.total).toBe(1);
  });

  it('returns only the public fields', async () => {
    await seed(1);
    const [video] = await service.findAll();
    expect(Object.keys(video).sort()).toEqual(
      [
        '_id',
        'category',
        'createdAt',
        'externalId',
        'source',
        'title',
        'url',
      ].sort(),
    );
  });

  it('updates fields and re-reads a changed link', async () => {
    const created = await service.create({
      title: 'a',
      url: url('ytaNI_ASp8Q'),
      category: 'other',
    });

    const updated = await service.update(created._id, {
      title: 'b',
      category: 'campaign',
      url: 'https://www.tiktok.com/@sdl/video/7234567890123456789',
    });

    expect(updated).toMatchObject({
      title: 'b',
      category: 'campaign',
      source: 'tiktok',
      externalId: '7234567890123456789',
    });
    await expect(service.update(created._id, { url: 'nope' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('refuses to change a link into one that is already there', async () => {
    await service.create({
      title: 'a',
      url: url('aaaaaaaaaaa'),
      category: 'other',
    });
    const b = await service.create({
      title: 'b',
      url: url('bbbbbbbbbbb'),
      category: 'other',
    });
    await expect(
      service.update(b._id, { url: url('aaaaaaaaaaa') }),
    ).rejects.toThrow(ConflictException);
  });

  it('deletes, and answers 404 for unknown or malformed ids', async () => {
    const created = await service.create({
      title: 'a',
      url: url('ytaNI_ASp8Q'),
      category: 'other',
    });

    await expect(service.remove(created._id)).resolves.toEqual({
      deleted: true,
    });
    await expect(service.remove(created._id)).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.remove('not-an-id')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.update('not-an-id', { title: 'x' })).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('Videos controllers', () => {
  const service = {
    list: jest.fn().mockResolvedValue('page'),
    findAll: jest.fn().mockResolvedValue('all'),
    create: jest.fn().mockResolvedValue('created'),
    update: jest.fn().mockResolvedValue('updated'),
    remove: jest.fn().mockResolvedValue('removed'),
  };

  it('the public list needs no sign-in', async () => {
    const reflector = new Reflector();
    expect(reflector.get(PERMISSIONS_KEY, VideosController)).toBeUndefined();
    const controller = new VideosController(service as never);
    expect(await controller.list({ page: 1, limit: 4 })).toBe('page');
    expect(service.list).toHaveBeenCalledWith({ page: 1, limit: 4 });
  });

  it('managing videos needs the videos permission', async () => {
    expect(new Reflector().get(PERMISSIONS_KEY, VideosAdminController)).toEqual(
      [Permission.Videos],
    );
    const controller = new VideosAdminController(service as never);
    const dto = { title: 't', url: 'u', category: 'other' as const };
    expect(await controller.findAll()).toBe('all');
    expect(await controller.create(dto)).toBe('created');
    expect(service.create).toHaveBeenCalledWith(dto);
    expect(await controller.update('id1', { title: 'x' })).toBe('updated');
    expect(service.update).toHaveBeenCalledWith('id1', { title: 'x' });
    expect(await controller.remove('id1')).toBe('removed');
  });
});
