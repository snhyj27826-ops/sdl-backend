import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import { OrganizationCategory } from '../content/organization/organization-category';
import { THUMB } from '../content/news/news-images';
import { NewsArticleDocument } from '../content/news/news.schema';
import { NewsService } from '../content/news/news.service';
import { OrganizationService } from '../content/organization/organization.service';
import { renderPreviewHtml } from './link-preview.render';
import { PreviewImage, PreviewMeta } from './link-preview.types';
import {
  DEFAULT_DESCRIPTION,
  DEFAULT_TITLE,
  PERSON_PAGES,
  STATIC_PAGES,
} from './static-pages';

const CACHE_MS = 10 * 60 * 1000;
const MAX_CACHED = 500;
const DESCRIPTION_LENGTH = 200;
// WhatsApp drops preview images much larger than this.
const MAX_IMAGE_BYTES = 300 * 1024;

// Builds the link preview (title, text, picture) for any website URL.
@Injectable()
export class LinkPreviewService {
  private readonly logger = new Logger(LinkPreviewService.name);
  private readonly cache = new Map<string, { html: string; expires: number }>();

  constructor(
    private readonly config: ConfigService,
    private readonly organization: OrganizationService,
    private readonly news: NewsService,
  ) {}

  private get siteUrl() {
    return (
      this.config.get<string>('SITE_URL') ?? 'https://sdl.org.mk'
    ).replace(/\/+$/, '');
  }

  private get defaultImage(): PreviewImage {
    return {
      url: `${this.siteUrl}/assets/share/sdl-share.jpg`,
      width: 1200,
      height: 630,
      type: 'image/jpeg',
      alt: 'Лого на Српската демократска лига',
    };
  }

  async html(rawPath: string): Promise<string> {
    const path = normalizePath(rawPath);
    const cached = this.cache.get(path);
    if (cached && cached.expires > Date.now()) {
      return cached.html;
    }
    const html = renderPreviewHtml(await this.meta(path));
    if (this.cache.size >= MAX_CACHED) {
      this.cache.delete(this.cache.keys().next().value as string);
    }
    this.cache.set(path, { html, expires: Date.now() + CACHE_MS });
    return html;
  }

  async meta(path: string): Promise<PreviewMeta> {
    const base = this.page(path, DEFAULT_TITLE, DEFAULT_DESCRIPTION);
    const person = PERSON_PAGES[path];
    const known = STATIC_PAGES[path];
    // What the page shows when there is nothing more specific to say.
    const fallback: PreviewMeta = person
      ? { ...base, title: `${person.role} | СДЛ` }
      : known
        ? {
            ...base,
            title: known.title,
            description: known.description ?? DEFAULT_DESCRIPTION,
          }
        : base;

    try {
      const news = /^news\/([^/]+)$/.exec(path);
      const member = /^organization\/member\/([^/]+)$/.exec(path);
      const found = news
        ? await this.article(decodeURIComponent(news[1]), base)
        : member
          ? await this.person(base, undefined, member[1])
          : person
            ? await this.person(base, person.category, undefined, person.role)
            : null;
      return found ?? fallback;
    } catch (error) {
      // A database error must not break sharing: fall back to defaults.
      this.logger.warn(
        `Link preview for /${path} fell back to defaults: ${(error as Error).message}`,
      );
      return fallback;
    }
  }

  private page(path: string, title: string, description: string): PreviewMeta {
    return {
      title,
      description,
      url: `${this.siteUrl}/${path}`,
      type: 'website',
      image: this.defaultImage,
    };
  }

  // Previews are in Macedonian, the site's default language.
  private async article(
    slug: string,
    base: PreviewMeta,
  ): Promise<PreviewMeta | null> {
    const article = await this.news.findPublishedDocument(slug);
    const title = article?.title?.mk;
    if (!title) {
      return null;
    }
    const description = summary(article.excerpt?.mk);
    return {
      ...base,
      type: 'article',
      title,
      description: description || DEFAULT_DESCRIPTION,
      image: this.articleImage(article, title) ?? base.image,
      publishedTime: article.publishedAt?.toISOString(),
      modifiedTime: article.updatedAt?.toISOString(),
    };
  }

  // The large cover when it is small enough for WhatsApp, else the small
  // one; the logo card when the article has no cover.
  private articleImage(
    article: NewsArticleDocument,
    title: string,
  ): PreviewImage | null {
    const cover = article.cover;
    if (!cover?.url) {
      return null;
    }
    const large = cover.size <= MAX_IMAGE_BYTES;
    const scale = large
      ? 1
      : Math.min(1, THUMB / Math.max(cover.width, cover.height));
    return {
      url: this.absolute(large ? cover.url : cover.thumb, this.siteUrl),
      width: Math.round(cover.width * scale),
      height: Math.round(cover.height * scale),
      type: 'image/jpeg',
      alt: title,
    };
  }

  private async person(
    base: PreviewMeta,
    category?: string,
    id?: string,
    role?: string,
  ): Promise<PreviewMeta | null> {
    if (id && !Types.ObjectId.isValid(id)) {
      return null;
    }
    const member = await this.organization
      .findPublishedMember(
        'mk',
        category as OrganizationCategory | undefined,
        id,
      )
      .catch(() => null);
    if (!member?.fullName) {
      return null;
    }
    const title = role
      ? `${role}: ${member.fullName} | СДЛ`
      : `${member.fullName} | СДЛ`;
    return {
      ...base,
      type: 'profile',
      title,
      description:
        summary(member.profession) ||
        summary(stripMarkdown(member.biography)) ||
        DEFAULT_DESCRIPTION,
      image: member.photo
        ? {
            url: this.absolute(member.photo, this.siteUrl),
            alt: member.fullName,
          }
        : base.image,
    };
  }

  private absolute(url: string, origin: string) {
    return /^https?:\/\//.test(url)
      ? url
      : `${origin}/${url.replace(/^\/+/, '')}`;
  }
}

// "/news/abc/?x=1" -> "news/abc"
export function normalizePath(path: string): string {
  return path.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
}

function summary(text?: string | null): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= DESCRIPTION_LENGTH) {
    return clean;
  }
  const cut = clean.slice(0, DESCRIPTION_LENGTH);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : cut.length)}…`;
}

// Enough to turn article Markdown into a plain sentence.
export function stripMarkdown(markdown?: string | null): string {
  return (markdown ?? '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_`~]+/g, '');
}
