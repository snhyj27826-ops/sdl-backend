import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Locale } from '../../../common/localization/localization';
import { AdminBranchDto } from './branch.dto';
import { Branch } from './branch.schema';

const TEXTS = ['name', 'address', 'contactName'] as const;
const SUFFIX = { mk: 'Mk', sr: 'Sr', en: 'En' } as const;

export interface PublicBranch {
  _id: string;
  name: string;
  address: string;
  contactName: string;
  phone: string;
  email: string;
}

@Injectable()
export class BranchesService {
  constructor(
    @InjectModel(Branch.name) private readonly branches: Model<Branch>,
  ) {}

  // The website: published branches in one language.
  async findPublished(locale: Locale = 'mk'): Promise<PublicBranch[]> {
    const docs = await this.branches
      .find({ isPublished: true })
      .sort({ sortOrder: 1, [`name.${locale}`]: 1 })
      .lean()
      .exec();
    return docs.map((doc) => ({
      _id: String(doc._id),
      name: doc.name?.[locale] ?? '',
      address: doc.address?.[locale] ?? '',
      contactName: doc.contactName?.[locale] ?? '',
      phone: doc.phone ?? '',
      email: doc.email ?? '',
    }));
  }

  findAll() {
    return this.branches
      .find()
      .sort({ sortOrder: 1, 'name.mk': 1 })
      .lean()
      .exec();
  }

  async create(dto: AdminBranchDto) {
    const doc = await this.branches.create(toRecord(dto));
    return doc.toObject();
  }

  async update(id: string, dto: AdminBranchDto) {
    const updated = isValidObjectId(id)
      ? await this.branches
          .findByIdAndUpdate(id, toUpdate(toRecord(dto)), {
            returnDocument: 'after',
            runValidators: true,
          })
          .lean()
          .exec()
      : null;
    if (!updated) throw new NotFoundException('Branch not found.');
    return updated;
  }

  async remove(id: string): Promise<{ deleted: true }> {
    const result = isValidObjectId(id)
      ? await this.branches.deleteOne({ _id: id }).exec()
      : { deletedCount: 0 };
    if (!result.deletedCount) throw new NotFoundException('Branch not found.');
    return { deleted: true };
  }
}

// Empty contact fields are removed, not kept from before.
function toUpdate(record: Record<string, unknown>) {
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, 1> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) $unset[key] = 1;
    else $set[key] = value;
  }
  return Object.keys($unset).length ? { $set, $unset } : { $set };
}

// The whole record from the form. Each optional text is in all three
// languages or none, so the website never shows a gap in one language.
function toRecord(dto: AdminBranchDto) {
  const record: Record<string, unknown> = {
    phone: dto.phone || undefined,
    email: dto.email || undefined,
    sortOrder: dto.sortOrder,
    isPublished: dto.isPublished ?? true,
  };
  for (const field of TEXTS) {
    const text = Object.fromEntries(
      Object.entries(SUFFIX).map(([locale, suffix]) => [
        locale,
        (dto[`${field}${suffix}` as keyof AdminBranchDto] as string) ?? '',
      ]),
    );
    const filled = Object.values(text).filter(Boolean).length;
    if (filled !== 0 && filled !== 3) {
      throw new BadRequestException(
        `${field} must be given in all three languages or left empty.`,
      );
    }
    record[field] = text;
  }
  return record;
}
