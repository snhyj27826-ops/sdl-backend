import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { promises as fs } from 'fs';
import { Model, Types } from 'mongoose';
import { basename } from 'path';
import { ApplicationForm } from '../../application-form/application-form.schema';
import { resolveUploadPath } from '../uploads';
import {
  EVERY_MUNICIPALITY,
  MunicipalityScope,
} from '../../auth/municipality-scope';
import { MembersService } from './members.service';

export interface MemberDocumentLink {
  kind: 'application' | 'party-rules' | 'paper-scan';
  // Path under /api to download it, with the admin's token.
  url: string;
  fileName: string;
  addedAt: Date;
}

// Lists and serves the PDFs behind a member: the generated website PDFs and
// the scanned paper forms.
@Injectable()
export class MemberDocumentsService {
  constructor(
    @InjectModel(ApplicationForm.name)
    private readonly applicationModel: Model<ApplicationForm>,
    private readonly membersService: MembersService,
  ) {}

  async listForMember(
    memberId: string,
    scope: MunicipalityScope = EVERY_MUNICIPALITY,
  ): Promise<MemberDocumentLink[]> {
    const member = await this.membersService.findById(memberId, scope);
    const documents: MemberDocumentLink[] = [];

    for (const source of member.sources) {
      if (source.type === 'website' && source.applicationId) {
        const application = await this.applicationModel
          .findById(source.applicationId)
          .select('delivery.attachments createdAt')
          .lean()
          .exec();
        (application?.delivery?.attachments ?? []).forEach((path, index) => {
          documents.push({
            // The application PDF is stored first, the party rules second.
            kind: index === 0 ? 'application' : 'party-rules',
            url: `/admin/applications/${source.applicationId}/files/${index}`,
            fileName: basename(path),
            addedAt: application.createdAt,
          });
        });
      }
      if (source.type === 'paper' && source.scannedFormId) {
        documents.push({
          kind: 'paper-scan',
          url: `/admin/scans/${source.scannedFormId}/file`,
          fileName: `${member.memberNumber}-scan.pdf`,
          addedAt: source.addedAt,
        });
      }
    }
    return documents;
  }

  // Outside the scope, or not yet a member, is "not found" for staff who do
  // not see every municipality.
  async applicationFilePath(
    applicationId: string,
    index: number,
    scope: MunicipalityScope = EVERY_MUNICIPALITY,
  ) {
    if (!Types.ObjectId.isValid(applicationId)) {
      throw new NotFoundException('File not found');
    }
    if (
      !scope.all &&
      !(await this.membersService.anyInScope(
        { 'sources.applicationId': new Types.ObjectId(applicationId) },
        scope,
      ))
    ) {
      throw new NotFoundException('File not found');
    }
    const application = await this.applicationModel
      .findById(applicationId)
      .select('delivery.attachments')
      .lean()
      .exec();
    const relative = application?.delivery?.attachments?.[index];
    if (!relative) {
      throw new NotFoundException('File not found');
    }
    return resolveUploadPath(relative);
  }
}

// Fails with 404 instead of a stream error when the file is missing on disk.
export async function assertFileExists(path: string) {
  try {
    await fs.access(path);
  } catch {
    throw new NotFoundException('The file is missing on the server.');
  }
}
