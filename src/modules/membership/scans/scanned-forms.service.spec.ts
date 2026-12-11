import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { promises as fs } from 'fs';
import { Model, Types } from 'mongoose';
import { tmpdir } from 'os';
import { join } from 'path';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { Counter, CounterSchema } from '../members/counter.schema';
import { Member, MemberSchema } from '../members/member.schema';
import { MembersService } from '../members/members.service';
import { ScannedForm, ScannedFormSchema } from './scanned-form.schema';
import { ScannedFormsService } from './scanned-forms.service';

const mockUploadsDir = join(tmpdir(), `sdl-scans-${process.pid}`);
jest.mock('../../../common/paths', () => ({
  UPLOADS_DIR: jest
    .requireActual('path')
    .join(jest.requireActual('os').tmpdir(), `sdl-scans-${process.pid}`),
}));

jest.setTimeout(120_000);

const pdf = (text = 'scan') => ({
  buffer: Buffer.from(`%PDF-1.4 ${text}`),
  originalname: 'form.pdf',
  size: 13,
});

describe('ScannedFormsService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let service: ScannedFormsService;
  let scans: Model<ScannedForm>;
  let members: Model<Member>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: Member.name, schema: MemberSchema },
        { name: Counter.name, schema: CounterSchema },
        { name: ScannedForm.name, schema: ScannedFormSchema },
      ],
      [MembersService, ScannedFormsService],
    );
    service = db.module.get(ScannedFormsService);
    scans = db.module.get(getModelToken(ScannedForm.name));
    members = db.module.get(getModelToken(Member.name));
  });

  afterEach(() => db.clear());
  afterAll(async () => {
    await db.close();
    await fs.rm(mockUploadsDir, { recursive: true, force: true });
  });

  async function uploaded() {
    const scan = await service.upload(pdf(), 'admin@sdl.mk');
    return scan._id.toString();
  }

  describe('upload', () => {
    it('stores the PDF under applications/paper, waiting for entry', async () => {
      const scan = await service.upload(pdf('one'), 'admin@sdl.mk');
      expect(scan).toMatchObject({
        status: 'pending',
        uploadedBy: 'admin@sdl.mk',
      });
      expect(scan.filePath).toMatch(
        new RegExp(
          `^applications/paper/${new Date().getFullYear()}/[\\w-]+\\.pdf$`,
        ),
      );
      const saved = await fs.readFile(
        join(mockUploadsDir, scan.filePath),
        'latin1',
      );
      expect(saved).toBe('%PDF-1.4 one');

      expect(await service.list('pending')).toHaveLength(1);
      expect(await service.filePath(scan._id.toString())).toBe(
        join(mockUploadsDir, scan.filePath),
      );
    });

    it('rejects a missing file or a file that is not a PDF', async () => {
      await expect(service.upload(undefined, 'a')).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        service.upload(
          { buffer: Buffer.from('hello'), originalname: 'x.pdf', size: 5 },
          'a',
        ),
      ).rejects.toThrow('The file is not a PDF.');
    });
  });

  describe('confirm', () => {
    const fields = {
      firstName: 'Ана',
      lastName: 'Петрова',
      municipalityCode: 'kumanovo',
      memberSince: new Date('2026-11-30'),
    };

    it('creates a paper member linked to the form', async () => {
      const id = await uploaded();
      const member = await service.confirm(id, fields, 'admin@sdl.mk');

      expect(member).toMatchObject({
        memberNumber: 'SDL-000001',
        memberSince: new Date('2026-11-30'),
        sources: [{ type: 'paper', addedBy: 'admin@sdl.mk' }],
      });
      expect(member.sources[0].scannedFormId.toString()).toBe(id);
      expect(await service.findById(id)).toMatchObject({
        status: 'confirmed',
        confirmedBy: 'admin@sdl.mk',
        member: { memberNumber: 'SDL-000001' },
      });
    });

    it('can only be done once', async () => {
      const id = await uploaded();
      await service.confirm(id, fields, 'a');
      await expect(service.confirm(id, fields, 'b')).rejects.toThrow(
        ConflictException,
      );
      expect(await members.countDocuments()).toBe(1);
    });

    it('404s for an unknown form', async () => {
      await expect(
        service.confirm(new Types.ObjectId().toString(), fields, 'a'),
      ).rejects.toThrow(NotFoundException);
      await expect(service.findById('bad')).rejects.toThrow(NotFoundException);
    });

    it('puts the form back if saving the member fails', async () => {
      const id = await uploaded();
      jest
        .spyOn(MembersService.prototype, 'create')
        .mockRejectedValueOnce(new Error('db down'));

      await expect(service.confirm(id, fields, 'a')).rejects.toThrow('db down');
      const scan = await service.findById(id);
      expect(scan.status).toBe('pending');
      expect(scan.confirmedBy).toBeUndefined();
    });
  });

  describe('remove', () => {
    it('deletes an unsaved form and its file', async () => {
      const id = await uploaded();
      const path = await service.filePath(id);

      expect(await service.remove(id)).toEqual({ deleted: true });
      await expect(fs.access(path)).rejects.toThrow();
      await expect(service.findById(id)).rejects.toThrow(NotFoundException);
    });

    it('keeps forms that belong to a member', async () => {
      const id = await uploaded();
      await service.confirm(
        id,
        { firstName: 'А', lastName: 'Б', municipalityCode: 'kumanovo' },
        'a',
      );
      await expect(service.remove(id)).rejects.toThrow(/belongs to a member/);
    });
  });
});
