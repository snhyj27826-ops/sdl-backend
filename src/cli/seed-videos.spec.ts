import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { createMongoTestingModule } from '../test-utils/mongo-memory';
import { Video, VideoSchema } from '../modules/content/videos/video.schema';
import { VideosService } from '../modules/content/videos/videos.service';
import { INITIAL_VIDEOS, seedVideos } from './seed-videos';

jest.setTimeout(120_000);

describe('seedVideos', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let videos: Model<Video>;

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: Video.name, schema: VideoSchema },
    ]);
    videos = db.module.get(getModelToken(Video.name));
    await videos.syncIndexes();
  });
  afterEach(() => db.clear());
  afterAll(() => db.close());

  it('adds the videos the website had, in the same order', async () => {
    expect(await seedVideos(videos)).toBe(7);

    const { data } = await new VideosService(videos).list({
      page: 1,
      limit: 10,
    });
    expect(data.map((v) => v.externalId)).toEqual([
      'ytaNI_ASp8Q',
      'jNF4lznz4eA',
      '12LCc241EZ4',
      'dQ6X3SnsM0M',
      'vF9CTXijRhc',
      'Z13TP58rUeg',
      '6n9DqjuGxvw',
    ]);
    expect(data.every((v) => v.source === 'youtube')).toBe(true);
    expect(data[0].title).toBe(INITIAL_VIDEOS[0].title);
  });

  it('leaves videos that are already there alone', async () => {
    await seedVideos(videos);
    await videos.updateOne(
      { externalId: 'ytaNI_ASp8Q' },
      { $set: { title: 'Edited', category: 'event' } },
    );

    expect(await seedVideos(videos)).toBe(0);
    expect(await videos.countDocuments()).toBe(7);
    const edited = await videos.findOne({ externalId: 'ytaNI_ASp8Q' }).lean();
    expect(edited).toMatchObject({ title: 'Edited', category: 'event' });
  });
});
