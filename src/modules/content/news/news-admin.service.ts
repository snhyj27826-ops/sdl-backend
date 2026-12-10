import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { LocalizedTextValue } from '../../../common/localization/localization';
import { slugify } from '../../../common/slugify';
import { NewsArticleDto, UpdateNewsArticleDto } from './news.dto';
import {
  DEFAULT_AUTHOR,
  NewsArticle,
  NewsArticleDocument,
  NewsImage,
} from './news.schema';
import {
  assertImage,
  deleteImage,
  MAX_GALLERY,
  moveImage,
  NEWS_FILES,
  saveImage,
  UploadedImage,
} from './news-images';

export interface AdminNewsImage {
  _id: string;
  url: string;
  thumb: string;
  width: number;
  height: number;
}

export interface AdminNewsView {
  _id: string;
  slug: string;
  title: LocalizedTextValue;
  excerpt: LocalizedTextValue;
  content: LocalizedTextValue;
  category: string;
  author: string;
  externalLinks: string[];
  cover: AdminNewsImage | null;
  gallery: AdminNewsImage[];
  isPublished: boolean;
  publishedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

const LOCALIZED = ['title', 'excerpt', 'content'] as const;
const SUFFIX = { mk: 'Mk', sr: 'Sr', en: 'En' } as const;

// News articles, managed in sdl-admin by staff with the `news` permission.
// Pictures of unpublished articles are kept out of the public folder and
// move when the article is published or hidden.
@Injectable()
export class NewsAdminService {
  constructor(
    @InjectModel(NewsArticle.name)
    private readonly articles: Model<NewsArticle>,
  ) {}

  // Newest first; drafts by when they were started.
  async findAll(): Promise<AdminNewsView[]> {
    const docs = await this.articles
      .find()
      .lean<NewsArticleDocument[]>()
      .exec();
    const when = (doc: NewsArticleDocument) =>
      (doc.publishedAt ?? doc.createdAt)?.getTime() ?? 0;
    return docs.sort((a, b) => when(b) - when(a)).map(toView);
  }

  async findOne(id: string): Promise<AdminNewsView> {
    return toView(await this.load(id));
  }

  async create(dto: NewsArticleDto): Promise<AdminNewsView> {
    const slug = dto.slug
      ? await this.assertFreeSlug(dto.slug)
      : await this.freeSlug(slugify(dto.titleMk, 'vest'));
    const isPublished = dto.isPublished ?? false;
    const doc = await this.articles
      .create({
        slug,
        ...localized(dto),
        category: dto.category ?? 'general',
        author: dto.author ?? DEFAULT_AUTHOR,
        externalLinks: dto.externalLinks ?? [],
        isPublished,
        publishedAt: dto.publishedAt ?? (isPublished ? new Date() : undefined),
      })
      .catch((error) => {
        throw duplicateSlug(error);
      });
    return toView(doc.toObject() as NewsArticleDocument);
  }

  async update(id: string, dto: UpdateNewsArticleDto): Promise<AdminNewsView> {
    const existing = await this.load(id);
    const set: Record<string, unknown> = {};
    for (const field of LOCALIZED) {
      for (const [locale, suffix] of Object.entries(SUFFIX)) {
        const value = dto[`${field}${suffix}` as keyof typeof dto];
        if (value !== undefined) set[`${field}.${locale}`] = value;
      }
    }
    if (dto.slug !== undefined && dto.slug !== existing.slug) {
      set.slug = await this.assertFreeSlug(dto.slug, existing._id);
    }
    for (const key of [
      'category',
      'author',
      'externalLinks',
      'isPublished',
      'publishedAt',
    ] as const) {
      if (dto[key] !== undefined) set[key] = dto[key];
    }
    const published = dto.isPublished ?? existing.isPublished;
    if (published && !dto.publishedAt && !existing.publishedAt) {
      set.publishedAt = new Date();
    }

    // Pictures follow the article in or out of the public folder.
    const moves = await this.movePictures(existing, published);
    if (moves.cover) set.cover = moves.cover;
    if (moves.gallery) set.gallery = moves.gallery;

    let updated: NewsArticleDocument;
    try {
      updated = await this.articles
        .findByIdAndUpdate(
          id,
          { $set: set },
          { returnDocument: 'after', runValidators: true },
        )
        .lean<NewsArticleDocument>()
        .exec();
    } catch (error) {
      await Promise.all(moves.copies.map(deleteImage));
      throw duplicateSlug(error);
    }
    await Promise.all(moves.originals.map(deleteImage));
    return toView(updated);
  }

  async remove(id: string): Promise<{ deleted: true }> {
    const existing = await this.load(id);
    await this.articles.deleteOne({ _id: existing._id }).exec();
    await deleteImage(existing.cover);
    await Promise.all((existing.gallery ?? []).map(deleteImage));
    return { deleted: true };
  }

  // A new cover replaces the old one, whose files are then deleted.
  async setCover(id: string, file: UploadedImage): Promise<AdminNewsView> {
    if (!file) throw new BadRequestException('Send a picture.');
    assertImage(file);
    const existing = await this.load(id);
    const cover = await saveImage(
      file.buffer,
      `${existing.slug}-cover`,
      !existing.isPublished,
    );
    const updated = await this.save(existing._id, { $set: { cover } }, [cover]);
    await deleteImage(existing.cover);
    return toView(updated);
  }

  async removeCover(id: string): Promise<AdminNewsView> {
    const existing = await this.load(id);
    const updated = await this.save(existing._id, { $unset: { cover: 1 } });
    await deleteImage(existing.cover);
    return toView(updated);
  }

  // Adds pictures to the end of the gallery, in the order sent.
  async addToGallery(
    id: string,
    files: UploadedImage[] | undefined,
  ): Promise<AdminNewsView> {
    if (!files?.length) throw new BadRequestException('Send pictures.');
    files.forEach(assertImage);
    const existing = await this.load(id);
    if ((existing.gallery?.length ?? 0) + files.length > MAX_GALLERY) {
      throw new BadRequestException({
        reason: 'gallery-full',
        message: `A gallery holds at most ${MAX_GALLERY} pictures.`,
      });
    }
    const saved = [];
    try {
      for (const file of files) {
        saved.push(
          await saveImage(file.buffer, existing.slug, !existing.isPublished),
        );
      }
    } catch (error) {
      await Promise.all(saved.map(deleteImage));
      throw error;
    }
    const updated = await this.save(
      existing._id,
      { $push: { gallery: { $each: saved } } },
      saved,
    );
    return toView(updated);
  }

  async removeFromGallery(id: string, imageId: string): Promise<AdminNewsView> {
    const existing = await this.load(id);
    const picture = existing.gallery?.find(
      (item) => String(item._id) === imageId,
    );
    if (!picture) throw new NotFoundException('Picture not found');
    const updated = await this.save(existing._id, {
      $pull: { gallery: { _id: picture._id } },
    });
    await deleteImage(picture);
    return toView(updated);
  }

  async orderGallery(id: string, ids: string[]): Promise<AdminNewsView> {
    const existing = await this.load(id);
    const byId = new Map(
      (existing.gallery ?? []).map((item) => [String(item._id), item]),
    );
    if (ids.length !== byId.size || ids.some((item) => !byId.has(item))) {
      throw new BadRequestException({
        reason: 'gallery-changed',
        message: 'The order must list every picture of the gallery once.',
      });
    }
    const updated = await this.save(existing._id, {
      $set: { gallery: ids.map((item) => byId.get(item)) },
    });
    return toView(updated);
  }

  // A picture for sdl-admin, also while the article is unpublished.
  async image(id: string, imageId: string, thumb: boolean) {
    const existing = await this.load(id);
    const picture =
      existing.cover && String(existing.cover._id) === imageId
        ? existing.cover
        : existing.gallery?.find((item) => String(item._id) === imageId);
    if (!picture) throw new NotFoundException('Picture not found');
    return NEWS_FILES.stream(thumb ? picture.thumb : picture.url);
  }

  private async load(id: string): Promise<NewsArticleDocument> {
    const doc = isValidObjectId(id)
      ? await this.articles.findById(id).lean<NewsArticleDocument>().exec()
      : null;
    if (!doc) throw new NotFoundException('Article not found');
    return doc;
  }

  // Applies an update; on failure deletes the files it would have stored.
  private async save(
    id: Types.ObjectId,
    update: Record<string, unknown>,
    newFiles: Partial<NewsImage>[] = [],
  ): Promise<NewsArticleDocument> {
    try {
      const updated = await this.articles
        .findByIdAndUpdate(id, update, {
          returnDocument: 'after',
          runValidators: true,
        })
        .lean<NewsArticleDocument>()
        .exec();
      if (!updated) throw new NotFoundException('Article not found');
      return updated;
    } catch (error) {
      await Promise.all(newFiles.map(deleteImage));
      throw error;
    }
  }

  // Copies the pictures that are in the wrong folder for `published`.
  // `copies` are the new files, `originals` the files they replace.
  private async movePictures(doc: NewsArticleDocument, published: boolean) {
    const copies: NewsImage[] = [];
    const originals: NewsImage[] = [];
    const move = async (item: NewsImage) => {
      const copy = await moveImage(item, published);
      if (!copy) return item;
      copies.push(copy);
      originals.push(item);
      return copy;
    };
    const result: {
      cover?: NewsImage;
      gallery?: NewsImage[];
      copies: NewsImage[];
      originals: NewsImage[];
    } = { copies, originals };
    try {
      const cover = doc.cover ? await move(doc.cover) : undefined;
      if (cover !== doc.cover) result.cover = cover;
      const gallery = [];
      for (const item of doc.gallery ?? []) gallery.push(await move(item));
      if (gallery.some((item, i) => item !== doc.gallery[i])) {
        result.gallery = gallery;
      }
    } catch (error) {
      await Promise.all(copies.map(deleteImage));
      throw error;
    }
    return result;
  }

  private async assertFreeSlug(slug: string, except?: Types.ObjectId) {
    const taken = await this.articles
      .exists({ slug, ...(except ? { _id: { $ne: except } } : {}) })
      .exec();
    if (taken) throw slugTaken();
    return slug;
  }

  // The slug, or slug-2, slug-3 … when it is taken.
  private async freeSlug(base: string): Promise<string> {
    for (let n = 1; ; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      if (!(await this.articles.exists({ slug }).exec())) return slug;
    }
  }
}

function slugTaken() {
  return new ConflictException({
    reason: 'slug-taken',
    message: 'Another article already has this address.',
  });
}

function duplicateSlug(error: unknown) {
  return (error as { code?: number })?.code === 11000 ? slugTaken() : error;
}

function localized(dto: NewsArticleDto) {
  const result: Record<string, LocalizedTextValue> = {};
  for (const field of LOCALIZED) {
    result[field] = {
      mk: dto[`${field}Mk`],
      sr: dto[`${field}Sr`],
      en: dto[`${field}En`],
    };
  }
  return result;
}

function text(
  value: Partial<LocalizedTextValue> | undefined,
): LocalizedTextValue {
  return { mk: value?.mk ?? '', sr: value?.sr ?? '', en: value?.en ?? '' };
}

function image(img: NewsImage): AdminNewsImage {
  return {
    _id: String(img._id),
    url: img.url,
    thumb: img.thumb,
    width: img.width,
    height: img.height,
  };
}

function toView(doc: NewsArticleDocument): AdminNewsView {
  return {
    _id: String(doc._id),
    slug: doc.slug,
    title: text(doc.title),
    excerpt: text(doc.excerpt),
    content: text(doc.content),
    category: doc.category ?? 'general',
    author: doc.author ?? DEFAULT_AUTHOR,
    externalLinks: doc.externalLinks ?? [],
    cover: doc.cover ? image(doc.cover) : null,
    gallery: (doc.gallery ?? []).map(image),
    isPublished: doc.isPublished ?? false,
    publishedAt: doc.publishedAt?.toISOString() ?? null,
    createdAt: doc.createdAt?.toISOString() ?? null,
    updatedAt: doc.updatedAt?.toISOString() ?? null,
  };
}
