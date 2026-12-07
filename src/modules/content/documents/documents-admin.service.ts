import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { LocalizedTextValue } from '../../../common/localization/localization';
import {
  assertPdf,
  deleteFile,
  savePdf,
  UploadedDocumentFile,
} from './document-files';
import { DocumentCategory, PublicDocument } from './document.schema';
import {
  AdminDocumentDto,
  UpdateAdminDocumentDto,
} from './dto/admin-document.dto';

export interface AdminDocumentView {
  _id: string;
  path: string;
  title: LocalizedTextValue;
  lastUpdated: Date;
  format: string;
  category: DocumentCategory;
  isPublished: boolean;
}

// Documents on the website, managed in sdl-admin by staff with the
// `documents` permission. Every file is a PDF in uploads/documents.
@Injectable()
export class DocumentsAdminService {
  constructor(
    @InjectModel(PublicDocument.name)
    private readonly documents: Model<PublicDocument>,
  ) {}

  async findAll(): Promise<AdminDocumentView[]> {
    const docs = await this.documents
      .find()
      .sort({ lastUpdated: -1, _id: -1 })
      .lean()
      .exec();
    return docs.map(toView);
  }

  async create(
    dto: AdminDocumentDto,
    file: UploadedDocumentFile | undefined,
  ): Promise<AdminDocumentView> {
    assertPdf(file);
    const path = await savePdf(file!, dto.titleMk);
    try {
      const doc = await this.documents.create({
        path,
        format: 'pdf',
        title: { mk: dto.titleMk, sr: dto.titleSr, en: dto.titleEn },
        category: dto.category,
        lastUpdated: new Date(dto.lastUpdated),
        isPublished: dto.isPublished ?? true,
      });
      return toView(doc.toObject());
    } catch (error) {
      await deleteFile(path);
      throw error;
    }
  }

  // A new file replaces the old one, which is then deleted unless another
  // document still points to it.
  async update(
    id: string,
    dto: UpdateAdminDocumentDto,
    file: UploadedDocumentFile | undefined,
  ): Promise<AdminDocumentView> {
    const existing = await this.load(id);
    if (file) assertPdf(file);

    const set: Record<string, unknown> = {};
    if (dto.titleMk !== undefined) set['title.mk'] = dto.titleMk;
    if (dto.titleSr !== undefined) set['title.sr'] = dto.titleSr;
    if (dto.titleEn !== undefined) set['title.en'] = dto.titleEn;
    if (dto.category !== undefined) set.category = dto.category;
    if (dto.lastUpdated !== undefined) {
      set.lastUpdated = new Date(dto.lastUpdated);
    }
    if (dto.isPublished !== undefined) set.isPublished = dto.isPublished;

    const newPath = file
      ? await savePdf(file, dto.titleMk ?? existing.title.mk)
      : null;
    if (newPath) {
      set.path = newPath;
      set.format = 'pdf';
    }
    let updated: PublicDocument & { _id: unknown };
    try {
      updated = await this.documents
        .findByIdAndUpdate(
          id,
          { $set: set },
          {
            returnDocument: 'after',
            runValidators: true,
          },
        )
        .lean()
        .exec();
    } catch (error) {
      if (newPath) await deleteFile(newPath);
      throw error;
    }
    if (newPath) await this.deleteIfUnused(existing.path);
    return toView(updated);
  }

  async remove(id: string): Promise<{ deleted: true }> {
    const existing = await this.load(id);
    await this.documents.deleteOne({ _id: id }).exec();
    await this.deleteIfUnused(existing.path);
    return { deleted: true };
  }

  private async load(id: string) {
    const doc = isValidObjectId(id)
      ? await this.documents.findById(id).lean().exec()
      : null;
    if (!doc) throw new NotFoundException('Document not found');
    return doc;
  }

  private async deleteIfUnused(path: string) {
    if (!(await this.documents.exists({ path }).exec())) {
      await deleteFile(path);
    }
  }
}

function toView(doc: PublicDocument & { _id: unknown }): AdminDocumentView {
  return {
    _id: String(doc._id),
    path: doc.path,
    title: {
      mk: doc.title?.mk ?? '',
      sr: doc.title?.sr ?? '',
      en: doc.title?.en ?? '',
    },
    lastUpdated: doc.lastUpdated,
    format: doc.format,
    category: doc.category,
    isPublished: doc.isPublished,
  };
}
