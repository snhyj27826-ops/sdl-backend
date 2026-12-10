import { Logger, RequestMethod, ValidationPipe } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { defer, lastValueFrom, throwError } from 'rxjs';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { createMongoTestingModule } from '../../test-utils/mongo-memory';
import { mockExecutionContext } from '../../test-utils/mongoose-mock';
import { Member, MemberSchema } from '../membership/members/member.schema';
import { MembershipController } from '../membership/membership.controller';
import { AccessLogController } from './access.controller';
import { AccessInterceptor } from './access.interceptor';
import { AccessEntry, AccessEntrySchema } from './access.schema';
import { AccessLogService } from './access.service';
import { ACCESS_KEY, numbersOf } from './accessed.decorator';
import { AUDIT_RETENTION_DAYS } from './audit.schema';
import { ListAccessQueryDto } from './dto/list-access-query.dto';

jest.setTimeout(120_000);

type Handler = keyof MembershipController;
const handler = (name: Handler) =>
  MembershipController.prototype[name] as unknown as () => void;

// GET endpoints of MembershipController that return no member data.
const NOT_LOGGED: Record<string, string> = {
  stats: 'counts only',
  monthlyJoins: 'counts only',
  syncStatus: 'when the last sync ran',
  // Always loaded with the member page, which is logged.
  memberDocuments: 'file names of a member already logged as viewed',
};

describe('access log endpoints', () => {
  const reads = Object.getOwnPropertyNames(MembershipController.prototype)
    .filter((name) => name !== 'constructor')
    .filter(
      (name) =>
        Reflect.getMetadata(METHOD_METADATA, handler(name as Handler)) ===
        RequestMethod.GET,
    );

  it('logs every member-data read of MembershipController', () => {
    expect(reads.length).toBeGreaterThan(5);
    const missing = reads
      .filter((name) => !NOT_LOGGED[name])
      .filter(
        (name) => !Reflect.getMetadata(ACCESS_KEY, handler(name as Handler)),
      )
      .map(
        (name) =>
          `${name} (${String(Reflect.getMetadata(PATH_METADATA, handler(name as Handler)))})`,
      );
    expect(missing).toEqual([]);
    // The exceptions must still exist, or the list is stale.
    for (const name of Object.keys(NOT_LOGGED)) {
      expect(reads).toContain(name);
    }
  });

  it('shows the log only to owners', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, AccessLogController)).toEqual([
      'all',
    ]);
  });

  it('collects member numbers without gaps or repeats', () => {
    expect(
      numbersOf([
        { memberNumber: 'SDL-000001' },
        { memberNumber: 'SDL-000001' },
        null,
        {},
        { memberNumber: '' },
        { memberNumber: 7 },
        { memberNumber: 'SDL-000002' },
      ]),
    ).toEqual(['SDL-000001', 'SDL-000002']);
    expect(numbersOf(undefined)).toEqual([]);
  });

  it('accepts a member number in any case, and nothing else', async () => {
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    const parse = (value: object) =>
      pipe.transform(value, { type: 'query', metatype: ListAccessQueryDto });
    await expect(parse({ member: ' sdl-000045 ' })).resolves.toMatchObject({
      member: 'SDL-000045',
      page: 1,
      pageSize: 50,
    });
    await expect(parse({ member: '{"$ne":1}' })).rejects.toThrow();
    await expect(parse({ actor: 'not-an-email' })).rejects.toThrow();
    await expect(parse({ search: 'x' })).rejects.toThrow();
  });
});

describe('access log', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let service: AccessLogService;
  let interceptor: AccessInterceptor;
  let entries: Model<AccessEntry>;
  let members: Model<Member>;
  const admin = { userId: 'u1', email: 'ana@sdl.mk' };

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: AccessEntry.name, schema: AccessEntrySchema },
        { name: Member.name, schema: MemberSchema },
      ],
      [AccessLogService],
    );
    service = db.module.get(AccessLogService);
    entries = db.module.get(getModelToken(AccessEntry.name));
    members = db.module.get(getModelToken(Member.name));
    interceptor = new AccessInterceptor(
      new Reflector(),
      service,
      db.module.get<Connection>(getConnectionToken()),
    );
  });
  afterEach(() => db.clear());
  afterAll(() => db.close());

  function run(
    name: Handler,
    request: Record<string, unknown>,
    result: unknown,
  ) {
    return lastValueFrom(
      interceptor.intercept(
        mockExecutionContext(
          { user: admin, ip: '203.0.113.7', params: {}, query: {}, ...request },
          handler(name),
        ),
        { handle: () => defer(async () => result) } as never,
      ),
    );
  }

  const logged = () =>
    entries.find().sort({ _id: 1 }).select('-_id -at').lean().exec();

  const member = (memberNumber: string, sources: object[] = []) =>
    members.create({
      memberNumber,
      memberSince: new Date(),
      firstName: 'Ана',
      lastName: 'Петрова',
      sources: sources.map((source) => ({ addedAt: new Date(), ...source })),
    });

  it('records a member page with its possible duplicates', async () => {
    const result = {
      memberNumber: 'SDL-000001',
      duplicateCandidates: [
        { member: { memberNumber: 'SDL-000002' } },
        { member: null },
      ],
    };
    await expect(
      run('getMember', { params: { id: 'm1' } }, result),
    ).resolves.toBe(result);
    expect(await logged()).toEqual([
      {
        actorId: 'u1',
        actorEmail: 'ana@sdl.mk',
        action: 'member',
        members: ['SDL-000001', 'SDL-000002'],
        ip: '203.0.113.7',
      },
    ]);
  });

  it('records list pages, and searches without the search text', async () => {
    const page = {
      items: [{ memberNumber: 'SDL-000001' }, { memberNumber: 'SDL-000003' }],
      total: 2,
    };
    await run('listMembers', { query: { page: 2 } }, page);
    await run('listMembers', { query: { search: '0101990450001' } }, page);
    await run('listMembers', { query: { search: '   ' } }, { items: [] });

    const rows = await logged();
    expect(rows.map((row) => [row.action, row.members])).toEqual([
      ['list', ['SDL-000001', 'SDL-000003']],
      ['search', ['SDL-000001', 'SDL-000003']],
      ['list', []],
    ]);
    expect(JSON.stringify(rows)).not.toContain('0101990450001');
  });

  it('records the duplicates list with both sides of each pair', async () => {
    await run('duplicates', {}, [
      {
        memberNumber: 'SDL-000001',
        duplicateCandidates: [{ member: { memberNumber: 'SDL-000002' } }],
      },
      {
        memberNumber: 'SDL-000002',
        duplicateCandidates: [{ member: { memberNumber: 'SDL-000001' } }],
      },
      { memberNumber: 'SDL-000009' },
    ]);
    expect((await logged())[0]).toMatchObject({
      action: 'duplicates',
      members: ['SDL-000001', 'SDL-000002', 'SDL-000009'],
    });
  });

  it('finds the member a website application PDF belongs to', async () => {
    const applicationId = new Types.ObjectId();
    await member('SDL-000004', [{ type: 'website', applicationId }]);
    await member('SDL-000005', [
      { type: 'website', applicationId: new Types.ObjectId() },
    ]);

    await run(
      'applicationFile',
      { params: { applicationId: String(applicationId), index: '0' } },
      'stream',
    );
    expect((await logged())[0]).toMatchObject({
      action: 'application-file',
      members: ['SDL-000004'],
    });
  });

  it('records scans by member, or by scan id before they are saved', async () => {
    const saved = new Types.ObjectId();
    const pending = new Types.ObjectId();
    await member('SDL-000006', [{ type: 'paper', scannedFormId: saved }]);

    await run('scanFile', { params: { id: String(saved) } }, 'stream');
    await run('scanFile', { params: { id: String(pending) } }, 'stream');
    await run(
      'getScan',
      { params: { id: String(saved) } },
      { member: { memberNumber: 'SDL-000006' } },
    );
    await run('listScans', {}, [
      { member: { memberNumber: 'SDL-000006' } },
      { member: null },
    ]);

    expect(await logged()).toEqual([
      expect.objectContaining({
        action: 'scan-file',
        members: ['SDL-000006'],
        scanId: String(saved),
      }),
      expect.objectContaining({
        action: 'scan-file',
        members: [],
        scanId: String(pending),
      }),
      expect.objectContaining({
        action: 'scan',
        members: ['SDL-000006'],
        scanId: String(saved),
      }),
      expect.objectContaining({ action: 'scans', members: ['SDL-000006'] }),
    ]);
  });

  it('records nothing when the request fails or is not marked', async () => {
    const failing = interceptor.intercept(
      mockExecutionContext({ user: admin, params: {} }, handler('getMember')),
      {
        handle: () => throwError(() => new Error('Member not found')),
      } as never,
    );
    await expect(lastValueFrom(failing)).rejects.toThrow('Member not found');
    await run('stats', {}, { total: 3 });
    expect(await logged()).toEqual([]);
  });

  it('answers the request even when the log cannot be written', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const create = jest
      .spyOn(entries, 'create')
      .mockRejectedValueOnce(new Error('disk full') as never);

    await expect(
      run('getMember', {}, { memberNumber: 'SDL-000001' }),
    ).resolves.toEqual({ memberNumber: 'SDL-000001' });
    expect(log).toHaveBeenCalledWith(
      'Could not write access entry member',
      expect.stringContaining('disk full'),
    );
    create.mockRestore();
    log.mockRestore();
  });

  it('logs, and still answers, when finding the members fails', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const find = jest.spyOn(members, 'find').mockImplementationOnce(() => {
      throw new Error('db down');
    });

    const applicationId = String(new Types.ObjectId());
    await expect(
      run('applicationFile', { params: { applicationId } }, 'stream'),
    ).resolves.toBe('stream');
    expect(log).toHaveBeenCalledWith(
      'Access log of applicationFile failed',
      expect.stringContaining('db down'),
    );
    find.mockRestore();
    log.mockRestore();
  });

  it('records an id that is not an ObjectId with no members', async () => {
    await run('scanFile', { params: { id: 'not-an-id' } }, 'stream');
    expect((await logged())[0]).toMatchObject({
      action: 'scan-file',
      members: [],
      scanId: 'not-an-id',
    });
  });

  it('serves the list and the staff filter through the controller', async () => {
    await service.record({
      action: 'member',
      actorEmail: 'ana@sdl.mk',
      members: ['SDL-000001'],
    });
    const controller = new AccessLogController(service);
    await expect(
      controller.list({ member: 'SDL-000001', page: 1, pageSize: 50 }),
    ).resolves.toMatchObject({ total: 1 });
    await expect(controller.actors()).resolves.toEqual(['ana@sdl.mk']);
  });

  it('lists by staff member and by member, newest first', async () => {
    await service.record({
      action: 'member',
      actorEmail: 'ana@sdl.mk',
      members: ['SDL-000001'],
    });
    await service.record({
      action: 'list',
      actorEmail: 'bo@sdl.mk',
      members: ['SDL-000001', 'SDL-000002'],
    });
    await service.record({
      action: 'member',
      actorEmail: 'ana@sdl.mk',
      members: ['SDL-000002'],
    });

    const byMember = await service.list({
      member: 'SDL-000001',
      page: 1,
      pageSize: 50,
    });
    expect(byMember.total).toBe(2);
    expect(byMember.items.map((e) => e.actorEmail)).toEqual([
      'bo@sdl.mk',
      'ana@sdl.mk',
    ]);

    const byActor = await service.list({
      actor: 'ana@sdl.mk',
      page: 1,
      pageSize: 1,
    });
    expect(byActor).toMatchObject({ total: 2, page: 1, pageSize: 1 });
    expect(byActor.items[0].members).toEqual(['SDL-000002']);

    expect((await service.list({ page: 2, pageSize: 2 })).items).toHaveLength(
      1,
    );
    expect(await service.actors()).toEqual(['ana@sdl.mk', 'bo@sdl.mk']);
  });

  it(`deletes entries after ${AUDIT_RETENTION_DAYS} days`, async () => {
    const indexes = await entries.collection.indexes();
    expect(indexes.find((index) => index.key.at === 1)).toMatchObject({
      expireAfterSeconds: AUDIT_RETENTION_DAYS * 24 * 60 * 60,
    });
    expect(indexes.some((index) => index.key.members === 1)).toBe(true);
  });
});
