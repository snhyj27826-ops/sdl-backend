import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { LocalizedTextValue } from '../../../common/localization/localization';
import { UploadedPhoto } from '../organization/member-photos';
import {
  AdminTimelineEventDto,
  UpdateAdminTimelineEventDto,
} from './dto/admin-timeline-event.dto';
import {
  assertImage,
  deleteImage,
  IMAGE_FILES,
  normalizeImagePath,
  saveImage,
} from './timeline-images';
import { TimelineEvent } from './timeline.schema';

export interface AdminTimelineEventView {
  _id: string;
  year: number;
  title: LocalizedTextValue;
  description: LocalizedTextValue;
  image: string | null;
  sortOrder: number;
  isPublished: boolean;
}

const LOCALIZED = ['title', 'description'] as const;
const SUFFIX = { mk: 'Mk', sr: 'Sr', en: 'En' } as const;

// The website's History page, managed in sdl-admin by staff with the
// `history` permission. Subtitle and category are not edited here; values
// already stored are kept.
@Injectable()
export class TimelineAdminService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TimelineAdminService.name);

  constructor(
    @InjectModel(TimelineEvent.name)
    private readonly events: Model<TimelineEvent>,
  ) {}

  // Once, at the first start: old image paths get their leading slash, and
  // images of hidden entries move out of the public folder.
  async onApplicationBootstrap() {
    try {
      const fixed = await this.normalizePaths();
      if (fixed) this.logger.log(`Fixed ${fixed} history image paths`);
      const moved = await this.placeFiles();
      if (moved)
        this.logger.log(`Moved ${moved} history images to match visibility`);
    } catch (error) {
      this.logger.error(
        'Preparing history images failed',
        (error as Error).stack,
      );
    }
  }

  async findAll(): Promise<AdminTimelineEventView[]> {
    const docs = await this.events
      .find()
      .sort({ year: 1, sortOrder: 1 })
      .lean()
      .exec();
    return docs.map(toView);
  }

  async create(
    dto: AdminTimelineEventDto,
    image: UploadedPhoto | undefined,
  ): Promise<AdminTimelineEventView> {
    if (image) assertImage(image);
    const isPublished = dto.isPublished ?? true;
    const path = image
      ? await saveImage(image, dto.titleEn, !isPublished)
      : undefined;
    try {
      const doc = await this.events.create({
        year: dto.year,
        ...localized(dto),
        sortOrder: dto.sortOrder,
        isPublished,
        ...(path ? { image: path } : {}),
      });
      return toView(doc.toObject());
    } catch (error) {
      await deleteImage(path);
      throw error;
    }
  }

  // A new image replaces the old one, which is then deleted unless another
  // entry still uses it. Hiding an entry moves its image out of the public
  // folder; publishing moves it back.
  async update(
    id: string,
    dto: UpdateAdminTimelineEventDto,
    image: UploadedPhoto | undefined,
  ): Promise<AdminTimelineEventView> {
    const existing = await this.load(id);
    if (image && dto.removeImage) {
      throw new BadRequestException('Send a new image or remove it, not both.');
    }
    if (image) assertImage(image);

    const set: Record<string, unknown> = {};
    for (const field of LOCALIZED) {
      for (const [locale, suffix] of Object.entries(SUFFIX)) {
        const value = dto[`${field}${suffix}` as keyof typeof dto];
        if (value !== undefined) set[`${field}.${locale}`] = value;
      }
    }
    if (dto.year !== undefined) set.year = dto.year;
    if (dto.sortOrder !== undefined) set.sortOrder = dto.sortOrder;
    if (dto.isPublished !== undefined) set.isPublished = dto.isPublished;

    const current = normalizeImagePath(existing.image);
    const published = dto.isPublished ?? existing.isPublished ?? true;
    const newPath = image
      ? await saveImage(image, dto.titleEn ?? existing.title.en, !published)
      : dto.removeImage
        ? null
        : await IMAGE_FILES.copyTo(current, published);
    const update: Record<string, unknown> = { $set: set };
    if (newPath) set.image = newPath;
    else if (dto.removeImage) update.$unset = { image: 1 };

    let updated: TimelineEvent & { _id: unknown };
    try {
      updated = await this.events
        .findByIdAndUpdate(id, update, {
          returnDocument: 'after',
          runValidators: true,
        })
        .lean()
        .exec();
    } catch (error) {
      if (newPath) await deleteImage(newPath);
      throw error;
    }
    if ((newPath || dto.removeImage) && current) {
      await this.deleteIfUnused(current);
    }
    return toView(updated);
  }

  // The image for sdl-admin, also while the entry is hidden.
  async image(id: string) {
    return IMAGE_FILES.stream(normalizeImagePath((await this.load(id)).image));
  }

  async remove(id: string): Promise<{ deleted: true }> {
    const existing = await this.load(id);
    await this.events.deleteOne({ _id: id }).exec();
    const current = normalizeImagePath(existing.image);
    if (current) await this.deleteIfUnused(current);
    return { deleted: true };
  }

  // Stores "uploads/…" paths as "/uploads/…". Returns how many changed.
  async normalizePaths(): Promise<number> {
    let fixed = 0;
    const old = await this.events
      .find({ image: /^uploads\// })
      .select({ image: 1 })
      .lean()
      .exec();
    for (const event of old) {
      await this.events.updateOne(
        { _id: event._id },
        { $set: { image: normalizeImagePath(event.image) } },
      );
      fixed++;
    }
    return fixed;
  }

  // Moves images of entries whose visibility does not match where the
  // image is. Returns how many moved.
  async placeFiles(): Promise<number> {
    let moved = 0;
    for (const event of await this.events.find().lean().exec()) {
      const current = normalizeImagePath(event.image);
      const newPath = await IMAGE_FILES.copyTo(
        current,
        event.isPublished ?? true,
      );
      if (!newPath) continue;
      await this.events.updateOne(
        { _id: event._id },
        { $set: { image: newPath } },
      );
      await this.deleteIfUnused(current!);
      moved++;
    }
    return moved;
  }

  private async load(id: string) {
    const doc = isValidObjectId(id)
      ? await this.events.findById(id).lean().exec()
      : null;
    if (!doc) throw new NotFoundException('History entry not found');
    return doc;
  }

  private async deleteIfUnused(path: string) {
    const legacy = path.replace(/^\//, '');
    const used = await this.events
      .exists({ image: { $in: [path, legacy] } })
      .exec();
    if (!used) await deleteImage(path);
  }
}

function localized(dto: AdminTimelineEventDto) {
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

function toView(doc: TimelineEvent & { _id: unknown }): AdminTimelineEventView {
  return {
    _id: String(doc._id),
    year: doc.year,
    title: text(doc.title),
    description: text(doc.description),
    image: normalizeImagePath(doc.image) ?? null,
    sortOrder: doc.sortOrder ?? 0,
    isPublished: doc.isPublished ?? true,
  };
}
