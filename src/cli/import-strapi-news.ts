import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { mongoConfig } from '../common/mongo-config';
import {
  deleteImage,
  NewsImageFiles,
  saveImage,
} from '../modules/content/news/news-images';
import {
  DEFAULT_AUTHOR,
  NEWS_CATEGORIES,
  NewsArticle,
  NewsArticleSchema,
  NewsCategory,
} from '../modules/content/news/news.schema';
import { SLUG_PATTERN } from '../modules/content/news/news.dto';

// Copies the published articles from the Strapi CMS into the news_articles
// collection, with their pictures resized into uploads/news. Safe to run
// more than once: an article whose slug is already there is left alone.
// Strapi itself is only read, never changed.
//
//   node dist/cli/import-strapi-news.js
//   node dist/cli/import-strapi-news.js --from http://127.0.0.1:1337

const DEFAULT_SOURCE = 'https://cms.sdl.org.mk';
const LOCALES = ['mk', 'sr', 'en'] as const;
type Locale = (typeof LOCALES)[number];
const PAGE_SIZE = 100;
const TIMEOUT_MS = 30_000;

interface StrapiMedia {
  url: string;
}

export interface StrapiArticle {
  documentId: string;
  locale?: string;
  title: string;
  slug: string;
  excerpt?: string | null;
  content?: string | null;
  category?: string | null;
  author?: string | null;
  externalLinks?: unknown;
  coverImage?: StrapiMedia | null;
  imageGallery?: StrapiMedia[] | null;
  displayPublishedAt?: string | null;
  publishedAt?: string | null;
  createdAt?: string | null;
}

export type Fetch = (url: string) => Promise<Response>;

export interface ImportResult {
  added: string[];
  skipped: string[];
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: mongoConfig,
    }),
    MongooseModule.forFeature([
      { name: NewsArticle.name, schema: NewsArticleSchema },
    ]),
  ],
})
class CliModule {}

export async function fetchArticles(
  source: string,
  locale: Locale,
  get: Fetch,
): Promise<StrapiArticle[]> {
  const all: StrapiArticle[] = [];
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({
      locale,
      populate: '*',
      'pagination[page]': String(page),
      'pagination[pageSize]': String(PAGE_SIZE),
    });
    const response = await get(`${source}/api/articles?${params}`);
    if (!response.ok) {
      throw new Error(`Strapi answered ${response.status} for ${locale}`);
    }
    const body = (await response.json()) as {
      data?: StrapiArticle[];
      meta?: { pagination?: { pageCount?: number } };
    };
    all.push(...(body.data ?? []));
    if (page >= (body.meta?.pagination?.pageCount ?? 1)) return all;
  }
}

async function download(
  source: string,
  media: StrapiMedia,
  get: Fetch,
): Promise<Buffer> {
  const url = /^https?:\/\//.test(media.url)
    ? media.url
    : `${source}/${media.url.replace(/^\/+/, '')}`;
  const response = await get(url);
  if (!response.ok) {
    throw new Error(`Downloading ${url} failed: ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function links(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list
    .map((item) =>
      typeof item === 'string'
        ? item.trim()
        : String(item?.url ?? item?.link ?? '').trim(),
    )
    .filter((item) => /^https?:\/\//.test(item));
}

const text = (value: string | null | undefined) =>
  (value ?? '').replace(/\r\n?/g, '\n').trim();

export async function importStrapiNews(
  articles: Model<NewsArticle>,
  source: string,
  get: Fetch,
  log: (line: string) => void = () => undefined,
): Promise<ImportResult> {
  source = source.replace(/\/+$/, '');
  const byLocale = {} as Record<Locale, Map<string, StrapiArticle>>;
  for (const locale of LOCALES) {
    const list = await fetchArticles(source, locale, get);
    byLocale[locale] = new Map(list.map((item) => [item.documentId, item]));
  }

  const result: ImportResult = { added: [], skipped: [] };
  for (const [documentId, mk] of byLocale.mk) {
    const version = (locale: Locale) => byLocale[locale].get(documentId) ?? mk;
    const slug = mk.slug;
    if (!SLUG_PATTERN.test(slug)) {
      throw new Error(`Article "${mk.title}" has an unusable slug: ${slug}`);
    }
    if (await articles.exists({ slug }).exec()) {
      result.skipped.push(slug);
      log(`= ${slug} (already there)`);
      continue;
    }

    // A missing translation falls back to the Macedonian text.
    const field = (key: 'title' | 'content') =>
      Object.fromEntries(
        LOCALES.map((locale) => [
          locale,
          text(version(locale)[key]) || text(mk[key]),
        ]),
      ) as Record<Locale, string>;
    const content = field('content');
    // The website needs a summary; without one the first paragraph serves.
    const excerpt = Object.fromEntries(
      LOCALES.map((locale) => [
        locale,
        text(version(locale).excerpt) || content[locale].split('\n\n')[0],
      ]),
    ) as Record<Locale, string>;

    const saved: NewsImageFiles[] = [];
    const picture = async (media: StrapiMedia, name: string) => {
      const files = await saveImage(
        await download(source, media, get),
        name,
        false,
      );
      saved.push(files);
      return files;
    };
    try {
      const cover = mk.coverImage?.url
        ? await picture(mk.coverImage, `${slug}-cover`)
        : undefined;
      const gallery = [];
      for (const media of mk.imageGallery ?? []) {
        if (media?.url) gallery.push(await picture(media, slug));
      }
      const category = NEWS_CATEGORIES.includes(mk.category as NewsCategory)
        ? (mk.category as NewsCategory)
        : 'general';
      await articles.create({
        slug,
        title: field('title'),
        excerpt,
        content,
        category,
        author: mk.author?.trim() || DEFAULT_AUTHOR,
        externalLinks: links(mk.externalLinks),
        cover,
        gallery,
        isPublished: true,
        publishedAt: new Date(
          mk.displayPublishedAt ?? mk.publishedAt ?? mk.createdAt ?? Date.now(),
        ),
      });
    } catch (error) {
      await Promise.all(saved.map(deleteImage));
      throw error;
    }
    result.added.push(slug);
    log(`+ ${slug} (${saved.length} pictures)`);
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const from = args.indexOf('--from');
  const source = from >= 0 ? args[from + 1] : DEFAULT_SOURCE;
  if (!source || !/^https?:\/\//.test(source)) {
    console.error(
      'Usage: node dist/cli/import-strapi-news.js [--from <Strapi address>]',
    );
    process.exitCode = 1;
    return;
  }
  const app = await NestFactory.createApplicationContext(CliModule, {
    logger: ['error'],
  });
  try {
    const articles = app.get<Model<NewsArticle>>(
      getModelToken(NewsArticle.name),
    );
    await articles.syncIndexes();
    const { added, skipped } = await importStrapiNews(
      articles,
      source,
      (url) => fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }),
      console.log,
    );
    console.log(
      `Imported ${added.length} articles; ${skipped.length} were already there.`,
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
