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
import {
  AdminOrganizationMemberDto,
  UpdateAdminOrganizationMemberDto,
} from './dto/admin-organization-member.dto';
import {
  assertPhoto,
  deletePhoto,
  PHOTO_FILES,
  savePhoto,
  UploadedPhoto,
} from './member-photos';
import { OrganizationCategory } from './organization-category';
import { OrganizationMember } from './organization-member.schema';

export interface AdminOrganizationMemberView {
  _id: string;
  fullName: LocalizedTextValue;
  profession: LocalizedTextValue;
  biography: LocalizedTextValue;
  category: OrganizationCategory[];
  photo: string | null;
  sortOrder: number;
  isPublished: boolean;
}

const LOCALIZED = ['fullName', 'profession', 'biography'] as const;
const SUFFIX = { mk: 'Mk', sr: 'Sr', en: 'En' } as const;

// The party's officials on the website's About pages, managed in sdl-admin
// by staff with the `organization` permission.
@Injectable()
export class OrganizationAdminService implements OnApplicationBootstrap {
  private readonly logger = new Logger(OrganizationAdminService.name);

  constructor(
    @InjectModel(OrganizationMember.name)
    private readonly members: Model<OrganizationMember>,
  ) {}

  // Files of content hidden before hidden files were kept apart move once,
  // at the first start; after that nothing is out of place.
  async onApplicationBootstrap() {
    const moved = await this.placeFiles().catch((error: Error) => {
      this.logger.error('Moving official photos failed', error.stack);
      return 0;
    });
    if (moved)
      this.logger.log(`Moved ${moved} official photos to match visibility`);
  }

  async findAll(): Promise<AdminOrganizationMemberView[]> {
    const docs = await this.members
      .find()
      .sort({ sortOrder: 1, 'fullName.mk': 1 })
      .lean()
      .exec();
    return docs.map(toView);
  }

  async create(
    dto: AdminOrganizationMemberDto,
    photo: UploadedPhoto | undefined,
  ): Promise<AdminOrganizationMemberView> {
    if (photo) assertPhoto(photo);
    const isPublished = dto.isPublished ?? true;
    const path = photo
      ? await savePhoto(photo, dto.fullNameEn, !isPublished)
      : undefined;
    try {
      const doc = await this.members.create({
        ...localized(dto),
        category: dto.category,
        sortOrder: dto.sortOrder,
        isPublished,
        ...(path ? { photo: path } : {}),
      });
      return toView(doc.toObject());
    } catch (error) {
      await deletePhoto(path);
      throw error;
    }
  }

  // A new photo replaces the old one, which is then deleted unless another
  // member still uses it. Hiding an official moves the photo out of the
  // public folder; publishing moves it back.
  async update(
    id: string,
    dto: UpdateAdminOrganizationMemberDto,
    photo: UploadedPhoto | undefined,
  ): Promise<AdminOrganizationMemberView> {
    const existing = await this.load(id);
    if (photo && dto.removePhoto) {
      throw new BadRequestException('Send a new photo or remove it, not both.');
    }
    if (photo) assertPhoto(photo);

    const set: Record<string, unknown> = {};
    for (const field of LOCALIZED) {
      for (const [locale, suffix] of Object.entries(SUFFIX)) {
        const value = dto[`${field}${suffix}` as keyof typeof dto];
        if (value !== undefined) set[`${field}.${locale}`] = value;
      }
    }
    if (dto.category !== undefined) set.category = dto.category;
    if (dto.sortOrder !== undefined) set.sortOrder = dto.sortOrder;
    if (dto.isPublished !== undefined) set.isPublished = dto.isPublished;

    const published = dto.isPublished ?? existing.isPublished ?? true;
    const newPath = photo
      ? await savePhoto(
          photo,
          dto.fullNameEn ?? existing.fullName.en,
          !published,
        )
      : dto.removePhoto
        ? null
        : await PHOTO_FILES.copyTo(existing.photo, published);
    const update: Record<string, unknown> = { $set: set };
    if (newPath) set.photo = newPath;
    else if (dto.removePhoto) update.$unset = { photo: 1 };

    let updated: OrganizationMember & { _id: unknown };
    try {
      updated = await this.members
        .findByIdAndUpdate(id, update, {
          returnDocument: 'after',
          runValidators: true,
        })
        .lean()
        .exec();
    } catch (error) {
      if (newPath) await deletePhoto(newPath);
      throw error;
    }
    if ((newPath || dto.removePhoto) && existing.photo) {
      await this.deleteIfUnused(existing.photo);
    }
    return toView(updated);
  }

  // The photo for sdl-admin, also while the official is hidden.
  async photo(id: string) {
    return PHOTO_FILES.stream((await this.load(id)).photo);
  }

  // Moves photos of officials whose visibility does not match where the
  // photo is. Returns how many moved.
  async placeFiles(): Promise<number> {
    let moved = 0;
    for (const member of await this.members.find().lean().exec()) {
      const newPath = await PHOTO_FILES.copyTo(
        member.photo,
        member.isPublished ?? true,
      );
      if (!newPath) continue;
      await this.members.updateOne(
        { _id: member._id },
        { $set: { photo: newPath } },
      );
      await this.deleteIfUnused(member.photo!);
      moved++;
    }
    return moved;
  }

  async remove(id: string): Promise<{ deleted: true }> {
    const existing = await this.load(id);
    await this.members.deleteOne({ _id: id }).exec();
    if (existing.photo) await this.deleteIfUnused(existing.photo);
    return { deleted: true };
  }

  private async load(id: string) {
    const doc = isValidObjectId(id)
      ? await this.members.findById(id).lean().exec()
      : null;
    if (!doc) throw new NotFoundException('Member not found');
    return doc;
  }

  private async deleteIfUnused(path: string) {
    if (!(await this.members.exists({ photo: path }).exec())) {
      await deletePhoto(path);
    }
  }
}

function localized(dto: AdminOrganizationMemberDto) {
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

function toView(
  doc: OrganizationMember & { _id: unknown },
): AdminOrganizationMemberView {
  return {
    _id: String(doc._id),
    fullName: text(doc.fullName),
    profession: text(doc.profession),
    biography: text(doc.biography),
    category: doc.category ?? [],
    photo: doc.photo || null,
    sortOrder: doc.sortOrder ?? 0,
    isPublished: doc.isPublished ?? true,
  };
}
