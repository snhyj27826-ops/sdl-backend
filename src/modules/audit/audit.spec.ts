import { Reflector } from '@nestjs/core';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { defer, lastValueFrom, of, throwError } from 'rxjs';
import { Connection, Model, Types } from 'mongoose';
import { createMongoTestingModule } from '../../test-utils/mongo-memory';
import { mockExecutionContext } from '../../test-utils/mongoose-mock';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../auth/permissions.guard';
import { ALL_PERMISSIONS, Permission } from '../auth/roles.enum';
import { Video, VideoSchema } from '../content/videos/video.schema';
import { Member, MemberSchema } from '../membership/members/member.schema';
import { diff, displayValue, flatten, MAX_VALUE_LENGTH } from './audit-diff';
import { AuditController } from './audit.controller';
import { AuditInterceptor } from './audit.interceptor';
import {
  AUDIT_RETENTION_DAYS,
  AuditEntry,
  AuditEntrySchema,
} from './audit.schema';
import { AuditService } from './audit.service';
import { Audited, AuditOptions } from './audited.decorator';

jest.setTimeout(120_000);

describe('audit diff', () => {
  it('flattens nested objects into dotted paths and skips bookkeeping', () => {
    const id = new Types.ObjectId();
    const at = new Date('2026-12-07T10:00:00Z');
    expect(
      Object.fromEntries(
        flatten(
          {
            _id: id,
            __v: 0,
            updatedAt: at,
            title: { mk: 'Статут', en: 'Statute' },
            owner: id,
            lastUpdated: at,
            tags: ['a', { since: at }],
            match: { embg: 'x' },
          },
          ['match'],
        ),
      ),
    ).toEqual({
      'title.mk': 'Статут',
      'title.en': 'Statute',
      owner: String(id),
      lastUpdated: '2026-12-07T10:00:00.000Z',
      tags: ['a', { since: '2026-12-07T10:00:00.000Z' }],
    });
    expect(flatten(null).size).toBe(0);
  });

  it('shows values as short text', () => {
    expect(displayValue(undefined)).toBeNull();
    expect(displayValue('')).toBeNull();
    expect(displayValue(3)).toBe(3);
    expect(displayValue(false)).toBe(false);
    expect(displayValue(['president'])).toBe('["president"]');
    const long = displayValue('x'.repeat(500)) as string;
    expect(long).toHaveLength(MAX_VALUE_LENGTH + 1);
    expect(long.endsWith('…')).toBe(true);
  });

  it('lists only the fields that changed, in order', () => {
    expect(
      diff(
        { title: { mk: 'А', en: 'A' }, url: 'u', notes: '', isPublished: true },
        { title: { mk: 'Б', en: 'A' }, url: 'u', notes: null, sortOrder: 2 },
      ),
    ).toEqual([
      { field: 'isPublished', from: true, to: null },
      { field: 'sortOrder', from: null, to: 2 },
      { field: 'title.mk', from: 'А', to: 'Б' },
    ]);
    expect(diff(null, { url: 'u' })).toEqual([
      { field: 'url', from: null, to: 'u' },
    ]);
  });
});

describe('audit log', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let service: AuditService;
  let interceptor: AuditInterceptor;
  let entries: Model<AuditEntry>;
  let videos: Model<Video>;
  let members: Model<Member>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: AuditEntry.name, schema: AuditEntrySchema },
        { name: Video.name, schema: VideoSchema },
        { name: Member.name, schema: MemberSchema },
      ],
      [AuditService],
    );
    service = db.module.get(AuditService);
    entries = db.module.get(getModelToken(AuditEntry.name));
    videos = db.module.get(getModelToken(Video.name));
    members = db.module.get(getModelToken(Member.name));
    interceptor = new AuditInterceptor(
      new Reflector(),
      service,
      db.module.get<Connection>(getConnectionToken()),
    );
  });
  afterEach(() => db.clear());
  afterAll(() => db.close());

  const admin = { userId: 'u1', email: 'ana@sdl.mk' };

  // Runs the interceptor around a handler marked with `options`.
  async function run(
    options: AuditOptions,
    request: Record<string, unknown>,
    handler: () => Promise<unknown> | unknown,
  ) {
    class Target {
      @Audited(options)
      endpoint() {}
    }
    const context = mockExecutionContext(
      { user: admin, ip: '203.0.113.7', params: {}, ...request },
      Target.prototype.endpoint,
    );
    // Like Nest: an async handler's result is awaited before interceptors
    // see it.
    return lastValueFrom(
      interceptor.intercept(context, {
        handle: () => defer(async () => handler()),
      } as never),
    );
  }

  const video = (title = 'Колегиум') =>
    videos.create({
      title,
      url: 'https://www.youtube.com/watch?v=ytaNI_ASp8Q',
      source: 'youtube',
      externalId: 'ytaNI_ASp8Q',
      category: 'interview',
    });

  const videoOptions: AuditOptions = {
    area: 'videos',
    action: 'update',
    model: 'Video',
    label: (record) => record.title,
    values: true,
  };

  it('records a change to website content with old and new values', async () => {
    const saved = await video();
    await run(videoOptions, { params: { id: String(saved._id) } }, () =>
      videos
        .updateOne({ _id: saved._id }, { $set: { title: 'Ново' } })
        .then(() => ({ ok: true })),
    );

    const [entry] = await entries.find().lean();
    expect(entry).toMatchObject({
      actorId: 'u1',
      actorEmail: 'ana@sdl.mk',
      area: 'videos',
      action: 'update',
      targetId: String(saved._id),
      label: 'Колегиум',
      changes: [{ field: 'title', from: 'Колегиум', to: 'Ново' }],
      ip: '203.0.113.7',
    });
    expect(entry.fields).toBeUndefined();
  });

  it('records a new record from the id the endpoint returns', async () => {
    let created: { _id: Types.ObjectId } | undefined;
    await run({ ...videoOptions, action: 'create', target: 'result' }, {}, () =>
      video('Нов').then((doc) => (created = doc.toObject())),
    );
    const [entry] = await entries.find().lean();
    expect(entry.targetId).toBe(String(created!._id));
    expect(entry.label).toBe('Нов');
    expect(entry.changes).toContainEqual({
      field: 'title',
      from: null,
      to: 'Нов',
    });
  });

  it('records a deletion with the label it had', async () => {
    const saved = await video('Стар');
    await run(
      { ...videoOptions, action: 'delete' },
      { params: { id: String(saved._id) } },
      () =>
        videos.deleteOne({ _id: saved._id }).then(() => ({ deleted: true })),
    );
    // What the deleted record said stays readable.
    const [entry] = await entries.find().lean();
    expect(entry).toMatchObject({ action: 'delete', label: 'Стар' });
    expect(entry.changes).toContainEqual({
      field: 'title',
      from: 'Стар',
      to: null,
    });
  });

  it('keeps only field names for members, never their values', async () => {
    const member = await members.create({
      memberNumber: 'SDL-000001',
      memberSince: new Date('2026-01-01'),
      firstName: 'Ана',
      lastName: 'Петрова',
      address: 'Стара улица 1',
    });
    await run(
      {
        area: 'members',
        action: 'update',
        model: 'Member',
        label: (record) => record.memberNumber,
        skip: ['match'],
      },
      { params: { id: String(member._id) } },
      () =>
        members.updateOne(
          { _id: member._id },
          { $set: { address: 'Нова улица 2', phoneNumber: '070123456' } },
        ),
    );
    const [entry] = await entries.find().lean();
    expect(entry).toMatchObject({
      label: 'SDL-000001',
      fields: ['address', 'phoneNumber'],
    });
    expect(entry.changes).toBeUndefined();
    expect(JSON.stringify(entry)).not.toContain('улица');
  });

  it('adds facts for the sentence, dropping empty ones', async () => {
    const other = await members.create({
      memberNumber: 'SDL-000002',
      memberSince: new Date(),
      firstName: 'Б',
      lastName: 'В',
    });
    await run(
      {
        area: 'members',
        action: 'dismiss-duplicate',
        meta: async ({ params, load }) => ({
          other: (await load('Member', params.otherId))?.memberNumber as string,
          missing: (await load('Member', 'not-an-id'))?.memberNumber as string,
        }),
      },
      { params: { id: 'x', otherId: String(other._id) } },
      () => ({ ok: true }),
    );
    const [entry] = await entries.find().lean();
    expect(entry.meta).toEqual({ other: 'SDL-000002' });
  });

  it('records the signed-in admin as the target of their own account', async () => {
    await run(
      { area: 'account', action: 'password-changed', target: 'self' },
      {},
      () => undefined,
    );
    const [entry] = await entries.find().lean();
    expect(entry).toMatchObject({
      area: 'account',
      action: 'password-changed',
      targetId: 'u1',
    });
    expect(entry.meta).toBeUndefined();
  });

  it('records nothing when the endpoint fails or is not marked', async () => {
    class Target {
      @Audited(videoOptions)
      marked() {}
      plain() {}
    }
    const failing = interceptor.intercept(
      mockExecutionContext(
        { user: admin, params: {} },
        Target.prototype.marked,
      ),
      { handle: () => throwError(() => new Error('refused')) } as never,
    );
    await expect(lastValueFrom(failing)).rejects.toThrow('refused');

    const plain = interceptor.intercept(
      mockExecutionContext({ user: admin }, Target.prototype.plain),
      { handle: () => of('result') } as never,
    );
    await expect(lastValueFrom(plain)).resolves.toBe('result');
    expect(await entries.countDocuments()).toBe(0);
  });

  it('never fails a change because the log could not be written', async () => {
    const create = jest
      .spyOn(entries, 'create')
      .mockRejectedValueOnce(new Error('disk full') as never);
    await expect(
      run({ area: 'videos', action: 'update' }, {}, () => 'done'),
    ).resolves.toBe('done');
    create.mockRestore();
    expect(await entries.countDocuments()).toBe(0);
  });

  it('still returns the result when describing the change fails', async () => {
    await expect(
      run(
        {
          area: 'videos',
          action: 'update',
          meta: () => {
            throw new Error('bad meta');
          },
        },
        {},
        () => 'done',
      ),
    ).resolves.toBe('done');
    expect(await entries.countDocuments()).toBe(0);
  });

  it('lists the newest first, filtered and paged', async () => {
    for (const [area, actorEmail] of [
      ['videos', 'ana@sdl.mk'],
      ['members', 'ana@sdl.mk'],
      ['videos', 'boris@sdl.mk'],
    ] as const) {
      await service.record({ area, action: 'update', actorEmail });
    }

    const all = await service.list({ page: 1, pageSize: 2 });
    expect(all.total).toBe(3);
    expect(all.items.map((item) => item.actorEmail)).toEqual([
      'boris@sdl.mk',
      'ana@sdl.mk',
    ]);
    const filtered = await service.list({
      area: 'videos',
      actor: 'ana@sdl.mk',
      page: 1,
      pageSize: 50,
    });
    expect(filtered.total).toBe(1);
    await expect(service.list({} as never)).resolves.toMatchObject({
      page: 1,
      pageSize: 50,
    });
    expect(await service.actors()).toEqual(['ana@sdl.mk', 'boris@sdl.mk']);
  });

  it('deletes entries after two years', async () => {
    await entries.syncIndexes();
    const ttl = (await entries.collection.indexes()).find(
      (index) => index.expireAfterSeconds !== undefined,
    );
    expect(ttl).toMatchObject({
      key: { at: 1 },
      expireAfterSeconds: AUDIT_RETENTION_DAYS * 86_400,
    });
  });
});

describe('AuditController', () => {
  it('delegates to the service', async () => {
    const service = {
      list: jest.fn().mockResolvedValue('page'),
      actors: jest.fn().mockResolvedValue(['a']),
    };
    const controller = new AuditController(service as never);
    await expect(controller.list({ page: 1, pageSize: 50 })).resolves.toBe(
      'page',
    );
    await expect(controller.actors()).resolves.toEqual(['a']);
  });
});

describe('the all permission', () => {
  const guard = new PermissionsGuard(new Reflector());
  class Target {
    @RequirePermissions(ALL_PERMISSIONS)
    handler() {}
  }
  const allowed = (permissions: string[]) =>
    guard.canActivate(
      mockExecutionContext(
        { user: { role: 'staff', permissions } },
        Target.prototype.handler,
      ),
    );

  it('opens the audit log to holders of `all` only', () => {
    expect(allowed(['all'])).toBe(true);
    expect(
      allowed([
        Permission.Members,
        Permission.Videos,
        Permission.Documents,
        Permission.Organization,
        Permission.History,
      ]),
    ).toBe(false);
  });
});
