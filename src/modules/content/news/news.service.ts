import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Locale } from '../../../common/localization/localization';
import { FindNewsDto } from './news.dto';
import { NewsArticle, NewsArticleDocument, NewsImage } from './news.schema';

export interface PublicNewsImage {
  url: string;
  thumb: string;
  width: number;
  height: number;
}

export interface PublicNewsSummary {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  author: string;
  publishedAt: string;
  updatedAt?: string;
  coverImage: PublicNewsImage | null;
}

export interface PublicNewsArticle extends PublicNewsSummary {
  content: string;
  gallery: PublicNewsImage[];
  externalLinks: string[];
}

export interface PublicNewsPage {
  data: PublicNewsSummary[];
  meta: {
    pagination: {
      page: number;
      pageSize: number;
      pageCount: number;
      total: number;
    };
  };
}

const NEWEST_FIRST = { publishedAt: -1, _id: -1 } as const;

// Published articles for the website and link previews.
@Injectable()
export class NewsService {
  constructor(
    @InjectModel(NewsArticle.name)
    private readonly articles: Model<NewsArticle>,
  ) {}

  async findPublished({
    page = 1,
    pageSize = 6,
    category,
    locale = 'mk',
  }: FindNewsDto): Promise<PublicNewsPage> {
    const filter = { isPublished: true, ...(category ? { category } : {}) };
    const [docs, total] = await Promise.all([
      this.articles
        .find(filter)
        .select({ content: 0, gallery: 0 })
        .sort(NEWEST_FIRST)
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean<NewsArticleDocument[]>()
        .exec(),
      this.articles.countDocuments(filter).exec(),
    ]);
    return {
      data: docs.map((doc) => summary(doc, locale)),
      meta: {
        pagination: {
          page,
          pageSize,
          pageCount: Math.max(1, Math.ceil(total / pageSize)),
          total,
        },
      },
    };
  }

  /** Every published article's address and last change, for the sitemap. */
  async sitemapEntries(): Promise<{ slug: string; updatedAt?: Date }[]> {
    return this.articles
      .find({ isPublished: true })
      .select({ slug: 1, updatedAt: 1 })
      .sort(NEWEST_FIRST)
      .lean<{ slug: string; updatedAt?: Date }[]>()
      .exec();
  }

  async findBySlug(
    slug: string,
    locale: Locale,
  ): Promise<PublicNewsArticle | null> {
    const doc = await this.findPublishedDocument(slug);
    if (!doc) return null;
    return {
      ...summary(doc, locale),
      content: doc.content?.[locale] ?? '',
      gallery: (doc.gallery ?? []).map(image),
      externalLinks: doc.externalLinks ?? [],
    };
  }

  findPublishedDocument(slug: string): Promise<NewsArticleDocument | null> {
    return this.articles
      .findOne({ slug: String(slug), isPublished: true })
      .lean<NewsArticleDocument>()
      .exec();
  }
}

function summary(doc: NewsArticleDocument, locale: Locale): PublicNewsSummary {
  return {
    id: String(doc._id),
    slug: doc.slug,
    title: doc.title?.[locale] ?? '',
    excerpt: doc.excerpt?.[locale] ?? '',
    category: doc.category ?? 'general',
    author: doc.author ?? '',
    publishedAt: (doc.publishedAt ?? doc.createdAt)?.toISOString(),
    updatedAt: doc.updatedAt?.toISOString(),
    coverImage: doc.cover ? image(doc.cover) : null,
  };
}

function image(img: NewsImage): PublicNewsImage {
  return {
    url: img.url,
    thumb: img.thumb,
    width: img.width,
    height: img.height,
  };
}
