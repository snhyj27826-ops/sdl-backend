import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { Model, Types } from 'mongoose';
import { dirname } from 'path';
import { MemberFieldsDto } from '../members/member.dto';
import { MembersService } from '../members/members.service';
import { resolveUploadPath } from '../uploads';
import { ScannedForm, ScannedFormStatus } from './scanned-form.schema';

export const MAX_SCAN_BYTES = 20 * 1024 * 1024;

export interface UploadedPdf {
  buffer: Buffer;
  originalname: string;
  size: number;
}

// Paper application forms: an admin uploads the scan, then types the
// fields in next to it. The scan never leaves the server.
@Injectable()
export class ScannedFormsService {
  constructor(
    @InjectModel(ScannedForm.name)
    private readonly scanModel: Model<ScannedForm>,
    private readonly membersService: MembersService,
  ) {}

  // Saves the PDF next to the website applications.
  async upload(file: UploadedPdf | undefined, adminEmail: string) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Attach a PDF file.');
    }
    if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new BadRequestException('The file is not a PDF.');
    }

    const year = new Date().getFullYear();
    const filePath = `applications/paper/${year}/${randomUUID()}.pdf`;
    const absolute = resolveUploadPath(filePath);
    await fs.mkdir(dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, file.buffer, { flag: 'wx' });

    const scan = await this.scanModel.create({
      filePath,
      originalName: file.originalname.slice(0, 255),
      size: file.size,
      uploadedBy: adminEmail,
      status: 'pending',
    });
    return scan.toObject();
  }

  async list(status?: ScannedFormStatus) {
    return this.scanModel
      .find(status ? { status } : {})
      .sort({ createdAt: -1 })
      .limit(200)
      .populate('member', 'memberNumber firstName lastName')
      .lean()
      .exec();
  }

  async findById(id: string) {
    const scan = await this.scanModel
      .findById(this.toObjectId(id))
      .populate('member', 'memberNumber firstName lastName')
      .lean()
      .exec();
    if (!scan) {
      throw new NotFoundException('Scanned form not found');
    }
    return scan;
  }

  async filePath(id: string): Promise<string> {
    const scan = await this.findById(id);
    return resolveUploadPath(scan.filePath);
  }

  // Saves the fields the admin typed in as a new member.
  async confirm(id: string, dto: MemberFieldsDto, adminEmail: string) {
    const objectId = this.toObjectId(id);
    // Claim the form first so two admins cannot confirm it twice.
    const claimed = await this.scanModel.findOneAndUpdate(
      { _id: objectId, status: 'pending' },
      {
        $set: {
          status: 'confirmed',
          confirmedBy: adminEmail,
          confirmedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    );
    if (!claimed) {
      await this.findById(id);
      throw new ConflictException('This form was already saved.');
    }

    try {
      const { memberSince, ...fields } = dto;
      const member = await this.membersService.create(
        fields,
        {
          type: 'paper',
          scannedFormId: objectId,
          addedAt: new Date(),
          addedBy: adminEmail,
        },
        memberSince,
      );
      await this.scanModel.updateOne(
        { _id: objectId },
        { $set: { member: member._id } },
      );
      return this.membersService.findById(member._id.toString());
    } catch (error) {
      await this.scanModel.updateOne(
        { _id: objectId },
        {
          $set: { status: 'pending' },
          $unset: { confirmedBy: 1, confirmedAt: 1 },
        },
      );
      throw error;
    }
  }

  // Removes an uploaded form that was not saved as a member (wrong file,
  // duplicate upload). Saved forms stay, since they are the member's record.
  async remove(id: string) {
    const scan = await this.findById(id);
    if (scan.status === 'confirmed') {
      throw new ConflictException(
        'This form belongs to a member and cannot be deleted.',
      );
    }
    await this.scanModel.deleteOne({ _id: scan._id });
    await fs.rm(resolveUploadPath(scan.filePath), { force: true });
    return { deleted: true };
  }

  private toObjectId(id: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Scanned form not found');
    }
    return new Types.ObjectId(id);
  }
}
