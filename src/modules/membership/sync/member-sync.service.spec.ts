import { getModelToken } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import {
  ApplicationForm,
  ApplicationFormSchema,
} from '../../application-form/application-form.schema';
import { Counter, CounterSchema } from '../members/counter.schema';
import { Member, MemberSchema } from '../members/member.schema';
import { MembersService } from '../members/members.service';
import {
  applicationToMemberFields,
  MemberSyncService,
} from './member-sync.service';

jest.setTimeout(120_000);

const application = (overrides: Record<string, unknown> = {}) => ({
  firstName: 'Ana',
  lastName: 'Petrova',
  embg: '0101990450001',
  idCardNumber: 'A123',
  address: 'Partizanska 1',
  municipality: 'Karpos',
  phoneNumber: '+389 70 123 456',
  email: 'ana@example.com',
  education: 'VSS',
  profession: 'Ekonomist',
  employerCompanyName: 'Firma',
  handwrittenSignature: { type: 'drawn', dataUrl: 'x' },
  consent: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

describe('MemberSyncService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let sync: MemberSyncService;
  let applications: Model<ApplicationForm>;
  let members: Model<Member>;
  const config = { get: jest.fn() };

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: Member.name, schema: MemberSchema },
        { name: Counter.name, schema: CounterSchema },
        { name: ApplicationForm.name, schema: ApplicationFormSchema },
      ],
      [
        MembersService,
        MemberSyncService,
        { provide: ConfigService, useValue: config },
      ],
    );
    sync = db.module.get(MemberSyncService);
    applications = db.module.get(getModelToken(ApplicationForm.name));
    members = db.module.get(getModelToken(Member.name));
  });

  const insert = (...docs: Record<string, unknown>[]) =>
    applications.collection.insertMany(docs);

  beforeEach(() => config.get.mockReset());
  afterEach(() => db.clear());
  afterAll(() => db.close());

  it('imports each application once, oldest first, in Cyrillic', async () => {
    await insert(
      application({ createdAt: new Date('2026-02-01') }),
      application({
        firstName: 'Marko',
        lastName: 'Nikolov',
        embg: undefined,
        email: 'marko@example.com',
        phoneNumber: '071 222 333',
        createdAt: new Date('2026-01-01'),
      }),
    );

    expect(await sync.sync()).toMatchObject({ imported: 2, failed: 0 });
    expect(await sync.sync()).toMatchObject({ imported: 0, failed: 0 });

    const all = await members.find().sort({ memberNumber: 1 }).lean();
    expect(all.map((m) => [m.memberNumber, m.firstName, m.lastName])).toEqual([
      ['SDL-000001', 'Марко', 'Николов'],
      ['SDL-000002', 'Ана', 'Петрова'],
    ]);
    expect(all[1]).toMatchObject({
      municipality: 'Карпош',
      email: 'ana@example.com',
      memberSince: new Date('2026-02-01'),
      sources: [{ type: 'website' }],
    });
    expect(sync.status()).toMatchObject({
      running: false,
      lastRun: { imported: 0 },
    });
  });

  it('shares a run already in progress', async () => {
    await insert(application());
    const [first, second] = await Promise.all([sync.sync(), sync.sync()]);
    expect(first).toBe(second);
    expect(await members.countDocuments()).toBe(1);
  });

  it('counts failures and carries on with the rest', async () => {
    await insert(application(), application({ email: 'b@b.mk' }));
    const create = jest
      .spyOn(MembersService.prototype, 'create')
      .mockRejectedValueOnce(new Error('boom'));

    expect(await sync.sync()).toMatchObject({ imported: 1, failed: 1 });
    create.mockRestore();

    // The failed one is picked up by the next run.
    expect(await sync.sync()).toMatchObject({ imported: 1, failed: 0 });
  });

  it('keeps the Cyrillic spelling the applicant confirmed', () => {
    const fields = applicationToMemberFields({
      ...application(),
      firstNameCyrillic: 'Анa-потврдено',
    } as never);
    expect(fields.firstName).toBe('Анa-потврдено');
    expect(fields.phoneNumber).toBe('+389 70 123 456');
  });

  it('gives the member the municipality from the dropdown, or matches the text', () => {
    const typed = applicationToMemberFields(application() as never);
    expect(typed.municipalityCode).toBe('karpos');
    const chosen = applicationToMemberFields(
      application({
        municipality: 'Struga',
        municipalityCode: 'struga',
      }) as never,
    );
    expect(chosen.municipalityCode).toBe('struga');
    const unknown = applicationToMemberFields(
      application({ municipality: 'Skopje' }) as never,
    );
    expect(unknown.municipalityCode).toBeUndefined();
  });

  describe('scheduling', () => {
    afterEach(() => {
      sync.onModuleDestroy();
      jest.useRealTimers();
    });

    it('runs at the configured hour, today or tomorrow', () => {
      config.get.mockReturnValue('3');
      expect(sync.msUntilNextRun(new Date(2026, 0, 1, 1, 0))).toBe(
        2 * 3600_000,
      );
      expect(sync.msUntilNextRun(new Date(2026, 0, 1, 3, 0))).toBe(
        24 * 3600_000,
      );
    });

    it('falls back to 03:00 for a missing or invalid hour', () => {
      config.get.mockReturnValue(undefined);
      expect(sync.msUntilNextRun(new Date(2026, 0, 1, 2, 0))).toBe(3600_000);
      config.get.mockReturnValue('25');
      expect(sync.msUntilNextRun(new Date(2026, 0, 1, 2, 0))).toBe(3600_000);
    });

    it('can be switched off', () => {
      config.get.mockImplementation((key) =>
        key === 'MEMBER_SYNC_DISABLED' ? 'true' : undefined,
      );
      const spy = jest.spyOn(global, 'setTimeout');
      sync.onModuleInit();
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('runs when the timer fires and schedules the next run', async () => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
      const run = jest
        .spyOn(sync, 'sync')
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValue({ imported: 0, failed: 0, finishedAt: new Date() });

      sync.onModuleInit();
      jest.advanceTimersByTime(24 * 3600_000);
      await Promise.resolve();
      await new Promise((resolve) => setImmediate(resolve));

      expect(run).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(1);
      run.mockRestore();
    });
  });
});
