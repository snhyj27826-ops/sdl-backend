import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { mongoConfig } from '../common/mongo-config';
import { parseVideoUrl } from '../modules/content/videos/video-url';
import {
  Video,
  VideoCategory,
  VideoSchema,
} from '../modules/content/videos/video.schema';

// Adds the videos that were hard-coded in sdl-frontend before the videos
// collection existed. Safe to run more than once: a video already in the
// collection is left as it is.
//
//   node dist/cli/seed-videos.js

export const INITIAL_VIDEOS: {
  title: string;
  url: string;
  category: VideoCategory;
}[] = [
  {
    title: 'КОЛЕГИУМ (22.09.2026) ГОСТИН: САША БОГДАНОВИЌ - ПРЕТСЕДАТЕЛ НА СДЛ',
    url: 'https://www.youtube.com/watch?v=ytaNI_ASp8Q',
    category: 'interview',
  },
  {
    title:
      'ЗЛАТНИ ВИЗИ, ВНАТРЕШНИ СУДИРИ И НОВИ ПАРТИИ - разговараме со Саша Богдановиќ',
    url: 'https://www.youtube.com/watch?v=jNF4lznz4eA',
    category: 'interview',
  },
  {
    title: 'Што подготвува Саша Богдановиќ?',
    url: 'https://www.youtube.com/watch?v=12LCc241EZ4',
    category: 'interview',
  },
  {
    title: 'ВЕЧЕРНОТО ШОУ НА БОГДАН ИЛИЕВСКИ 19 03 2026 ГОСТИН САША БОГДАНОВИЌ',
    url: 'https://www.youtube.com/watch?v=dQ6X3SnsM0M',
    category: 'interview',
  },
  {
    title: 'Студио 10 - Разговор со Саша Богдановиќ',
    url: 'https://www.youtube.com/watch?v=vF9CTXijRhc',
    category: 'interview',
  },
  {
    title:
      'ЗАСПИЈ АКО МОЖЕШ (07.10.2025) ГОСТИН: САША БОГДАНОВИЌ - ПОРАНЕШЕН ГРАДОНАЧАЛНИК НА ОПШТИНА ЦЕНТАР',
    url: 'https://www.youtube.com/watch?v=Z13TP58rUeg',
    category: 'interview',
  },
  {
    title:
      'Интервју со Саша Богдановиќ: Српска демократска лига ќе бара поддршка од сите граѓани',
    url: 'https://www.youtube.com/watch?v=6n9DqjuGxvw',
    category: 'interview',
  },
];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: mongoConfig,
    }),
    MongooseModule.forFeature([{ name: Video.name, schema: VideoSchema }]),
  ],
})
class CliModule {}

// The list is newest first, as the website showed it, so each video is
// dated a minute before the one above it to keep that order.
export async function seedVideos(
  videos: Model<Video>,
  now = new Date(),
): Promise<number> {
  let added = 0;
  for (const [index, video] of INITIAL_VIDEOS.entries()) {
    const parsed = parseVideoUrl(video.url);
    if (!parsed) {
      throw new Error(`Cannot read ${video.url}`);
    }
    const createdAt = new Date(now.getTime() - index * 60_000);
    const result = await videos.updateOne(
      parsed,
      {
        $setOnInsert: { ...video, ...parsed, createdAt, updatedAt: createdAt },
      },
      { upsert: true, timestamps: false },
    );
    added += result.upsertedCount;
  }
  return added;
}

async function main() {
  const app = await NestFactory.createApplicationContext(CliModule, {
    logger: ['error'],
  });
  try {
    const videos = app.get<Model<Video>>(getModelToken(Video.name));
    await videos.syncIndexes();
    const added = await seedVideos(videos);
    console.log(
      `Added ${added} of ${INITIAL_VIDEOS.length} videos (the rest were already there).`,
    );
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  void main();
}
