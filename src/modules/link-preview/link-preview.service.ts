import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import { OrganizationCategory } from '../content/organization/organization-category';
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
const STRAPI_TIMEOUT_MS = 4000;
const DESCRIPTION_LENGTH = 200;
// WhatsApp drops preview images much larger than this.
const MAX_IMAGE_KB = 300;
// Article locales to try, the site's default language first.
const ARTICLE_LOCALES = ['mk', 'sr', 'en'];

interface StrapiFormat {
  url: string;
  width?: number;
  height?: number;
  size?: number;
  mime?: string;
}

interface StrapiMedia extends StrapiFormat {
  alternativeText?: string | null;
  formats?: Record<string, StrapiFormat | undefined> | null;
}

interface StrapiArticle {
  title?: string;
  excerpt?: string | null;
  content?: string | null;
  coverImage?: StrapiMedia | null;
  displayPublishedAt?: string | null;
  publishedAt?: string | null;
  updatedAt?: string | null;
}

// Builds the link preview (title, text, picture) for any website URL.
@Injectable()
export class LinkPreviewService {
  private readonly logger = new Logger(LinkPreviewService.name);
  private readonly cache = new Map<string, { html: string; expires: number }>();

  constructor(
    private readonly config: ConfigService,
    private readonly organization: OrganizationService,
  ) {}

  private get siteUrl() {
    return (
      this.config.get<string>('SITE_URL') ?? 'https://sdl.org.mk'
    ).replace(/\/+$/, '');
  }

  private get strapiUrl() {
    return (
      this.config.get<string>('STRAPI_URL') ?? 'https://cms.sdl.org.mk'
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
      // A slow or broken CMS must not break sharing: fall back to defaults.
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

  private async article(
    slug: string,
    base: PreviewMeta,
  ): Promise<PreviewMeta | null> {
    for (const locale of ARTICLE_LOCALES) {
      const article = await this.fetchArticle(slug, locale);
      if (!article?.title) {
        continue;
      }
      const description =
        summary(article.excerpt) || summary(stripMarkdown(article.content));
      return {
        ...base,
        type: 'article',
        title: article.title,
        description: description || DEFAULT_DESCRIPTION,
        image: this.articleImage(article) ?? base.image,
        publishedTime:
          article.displayPublishedAt ?? article.publishedAt ?? undefined,
        modifiedTime: article.updatedAt ?? undefined,
      };
    }
    return null;
  }

  private async fetchArticle(
    slug: string,
    locale: string,
  ): Promise<StrapiArticle | null> {
    const params = new URLSearchParams({
      'filters[slug][$eq]': slug,
      locale,
      'populate[coverImage]': 'true',
    });
    const response = await fetch(`${this.strapiUrl}/api/articles?${params}`, {
      signal: AbortSignal.timeout(STRAPI_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`CMS answered ${response.status}`);
    }
    const body = (await response.json()) as { data?: StrapiArticle[] };
    return body.data?.[0] ?? null;
  }

  // The largest version of the cover that is still small enough for
  // WhatsApp; the logo card when the article has no cover.
  private articleImage(article: StrapiArticle): PreviewImage | null {
    const cover = article.coverImage;
    if (!cover?.url) {
      return null;
    }
    const versions = [
      cover.formats?.large,
      cover.formats?.medium,
      cover,
      cover.formats?.small,
    ].filter((version): version is StrapiFormat => !!version?.url);
    const chosen =
      versions.find(
        (version) => version.size === undefined || version.size <= MAX_IMAGE_KB,
      ) ?? versions[versions.length - 1];
    return {
      url: this.absolute(chosen.url, this.strapiUrl),
      width: chosen.width,
      height: chosen.height,
      type: chosen.mime ?? cover.mime,
      alt: cover.alternativeText || article.title,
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
