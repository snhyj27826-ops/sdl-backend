import { NotFoundException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { join } from 'path';
import { UPLOADS_DIR } from '../../../common/paths';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import {
  ApplicationForm,
  ApplicationFormSchema,
} from '../../application-form/application-form.schema';
import { Counter, CounterSchema } from './counter.schema';
import {
  assertFileExists,
  MemberDocumentsService,
} from './member-documents.service';
import { Member, MemberSchema } from './member.schema';
import { MembersService } from './members.service';

jest.setTimeout(120_000);

describe('MemberDocumentsService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let service: MemberDocumentsService;
  let members: MembersService;
  let applications: Model<ApplicationForm>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: Member.name, schema: MemberSchema },
        { name: Counter.name, schema: CounterSchema },
        { name: ApplicationForm.name, schema: ApplicationFormSchema },
      ],
      [MembersService, MemberDocumentsService],
    );
    service = db.module.get(MemberDocumentsService);
    members = db.module.get(MembersService);
    applications = db.module.get(getModelToken(ApplicationForm.name));
  });

  afterEach(() => db.clear());
  afterAll(() => db.close());

  async function memberWithBothSources() {
    const applicationId = new Types.ObjectId();
    await applications.collection.insertOne({
      _id: applicationId,
      createdAt: new Date('2026-10-01'),
      delivery: {
        attachments: ['applications/Ana/ana.pdf', 'applications/Ana/rules.pdf'],
      },
    });
    const scannedFormId = new Types.ObjectId();
    const member = await members.create(
      { firstName: 'Ана', lastName: 'Петрова' },
      { type: 'website', applicationId, addedAt: new Date() },
    );
    await db.connection.collection('members').updateOne(
      { _id: member._id },
      {
        $push: {
          sources: {
            type: 'paper',
            scannedFormId,
            addedAt: new Date('2026-11-01'),
          },
        } as never,
      },
    );
    return { member, applicationId, scannedFormId };
  }

  it('lists the website PDFs and the paper scan', async () => {
    const { member, applicationId, scannedFormId } =
      await memberWithBothSources();

    expect(await service.listForMember(member._id.toString())).toEqual([
      {
        kind: 'application',
        url: `/admin/applications/${applicationId}/files/0`,
        fileName: 'ana.pdf',
        addedAt: new Date('2026-10-01'),
      },
      {
        kind: 'party-rules',
        url: `/admin/applications/${applicationId}/files/1`,
        fileName: 'rules.pdf',
        addedAt: new Date('2026-10-01'),
      },
      {
        kind: 'paper-scan',
        url: `/admin/scans/${scannedFormId}/file`,
        fileName: 'SDL-000001-scan.pdf',
        addedAt: new Date('2026-11-01'),
      },
    ]);
  });

  it('lists nothing for an application without stored files', async () => {
    const member = await members.create(
      { firstName: 'А', lastName: 'Б' },
      {
        type: 'website',
        applicationId: new Types.ObjectId(),
        addedAt: new Date(),
      },
    );
    expect(await service.listForMember(member._id.toString())).toEqual([]);
  });

  it('resolves an application file by index', async () => {
    const { applicationId } = await memberWithBothSources();
    expect(await service.applicationFilePath(applicationId.toString(), 1)).toBe(
      join(UPLOADS_DIR, 'applications/Ana/rules.pdf'),
    );
  });

  it('404s for unknown applications and indexes', async () => {
    const { applicationId } = await memberWithBothSources();
    await expect(
      service.applicationFilePath(applicationId.toString(), 5),
    ).rejects.toThrow(NotFoundException);
    await expect(service.applicationFilePath('bad', 0)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('checks the file exists on disk', async () => {
    await expect(assertFileExists(__filename)).resolves.toBeUndefined();
    await expect(assertFileExists('/no/such/file.pdf')).rejects.toThrow(
      /missing on the server/,
    );
  });
});
