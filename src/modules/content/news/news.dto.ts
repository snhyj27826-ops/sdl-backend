import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { LOCALES, Locale } from '../../../common/localization/localization';
import { NEWS_CATEGORIES, NewsCategory } from './news.schema';
import { MAX_GALLERY } from './news-images';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
// Windows line endings and runs of blank lines, as pasted from Word.
const tidy = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .replace(/\r\n?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : value;

export const TITLE = 200;
export const EXCERPT = 600;
// The translate button's limit too.
export const CONTENT = 10_000;
const AUTHOR = 120;
const SLUG = 100;
const LINK = 500;
const MAX_LINKS = 10;

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function Text(max: number, multiline = false) {
  return function (target: object, key: string) {
    Transform(multiline ? tidy : trim)(target, key);
    IsString()(target, key);
    IsNotEmpty()(target, key);
    MaxLength(max)(target, key);
  };
}

function Slug() {
  return function (target: object, key: string) {
    Transform(({ value }) =>
      typeof value === 'string' ? value.trim().toLowerCase() : value,
    )(target, key);
    IsString()(target, key);
    MaxLength(SLUG)(target, key);
    Matches(SLUG_PATTERN, {
      message: 'slug may only have Latin letters, digits and dashes',
    })(target, key);
  };
}

function Links() {
  return function (target: object, key: string) {
    Transform(({ value }) =>
      Array.isArray(value)
        ? value
            .map((link) => (typeof link === 'string' ? link.trim() : link))
            .filter((link) => link !== '')
        : value,
    )(target, key);
    IsArray()(target, key);
    ArrayMaxSize(MAX_LINKS)(target, key);
    IsUrl(
      { protocols: ['http', 'https'], require_protocol: true },
      { each: true },
    )(target, key);
    MaxLength(LINK, { each: true })(target, key);
  };
}

function PublishedAt() {
  return function (target: object, key: string) {
    Type(() => Date)(target, key);
    IsDate()(target, key);
  };
}

export class NewsArticleDto {
  // Made from the Macedonian title when left out.
  @IsOptional() @Slug() slug?: string;

  @Text(TITLE) titleMk: string;
  @Text(TITLE) titleSr: string;
  @Text(TITLE) titleEn: string;

  @Text(EXCERPT, true) excerptMk: string;
  @Text(EXCERPT, true) excerptSr: string;
  @Text(EXCERPT, true) excerptEn: string;

  @Text(CONTENT, true) contentMk: string;
  @Text(CONTENT, true) contentSr: string;
  @Text(CONTENT, true) contentEn: string;

  @IsOptional() @IsIn(NEWS_CATEGORIES) category?: NewsCategory;

  @IsOptional() @Text(AUTHOR) author?: string;

  @IsOptional() @Links() externalLinks?: string[];

  @IsOptional() @IsBoolean() isPublished?: boolean;

  // Today when left out and the article is published.
  @IsOptional() @PublishedAt() publishedAt?: Date;
}

export class UpdateNewsArticleDto {
  @IsOptional() @Slug() slug?: string;

  @IsOptional() @Text(TITLE) titleMk?: string;
  @IsOptional() @Text(TITLE) titleSr?: string;
  @IsOptional() @Text(TITLE) titleEn?: string;

  @IsOptional() @Text(EXCERPT, true) excerptMk?: string;
  @IsOptional() @Text(EXCERPT, true) excerptSr?: string;
  @IsOptional() @Text(EXCERPT, true) excerptEn?: string;

  @IsOptional() @Text(CONTENT, true) contentMk?: string;
  @IsOptional() @Text(CONTENT, true) contentSr?: string;
  @IsOptional() @Text(CONTENT, true) contentEn?: string;

  @IsOptional() @IsIn(NEWS_CATEGORIES) category?: NewsCategory;

  @IsOptional() @Text(AUTHOR) author?: string;

  @IsOptional() @Links() externalLinks?: string[];

  @IsOptional() @IsBoolean() isPublished?: boolean;

  @IsOptional() @PublishedAt() publishedAt?: Date;
}

// The gallery in its new order: every picture's id, once.
export class GalleryOrderDto {
  @IsArray()
  @ArrayMaxSize(MAX_GALLERY)
  @ArrayUnique()
  @IsMongoId({ each: true })
  ids: string[];
}

export class FindNewsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize: number = 6;

  @IsOptional()
  @IsIn(NEWS_CATEGORIES)
  category?: NewsCategory;

  @IsOptional()
  @IsIn(LOCALES)
  locale: Locale = 'mk';
}

export class LocaleDto {
  @IsOptional()
  @IsIn(LOCALES)
  locale: Locale = 'mk';
}
