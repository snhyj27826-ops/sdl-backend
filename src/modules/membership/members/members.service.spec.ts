import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { getModelToken } from '@nestjs/mongoose';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { Counter, CounterSchema } from './counter.schema';
import { Member, MemberSchema, MemberSource } from './member.schema';
import { MembersService } from './members.service';

jest.setTimeout(120_000);

const manual = (): MemberSource => ({ type: 'manual', addedAt: new Date() });
const website = (): MemberSource => ({
  type: 'website',
  applicationId: new Types.ObjectId(),
  addedAt: new Date(),
});

describe('MembersService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let service: MembersService;
  let memberModel: Model<Member>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: Member.name, schema: MemberSchema },
        { name: Counter.name, schema: CounterSchema },
      ],
      [MembersService],
    );
    service = db.module.get(MembersService);
    memberModel = db.module.get(getModelToken(Member.name));
  });

  afterEach(() => db.clear());
  afterAll(() => db.close());

  describe('create', () => {
    it('numbers members in order and stores trimmed fields and match keys', async () => {
      const first = await service.create(
        { firstName: ' Ана ', lastName: 'Петрова', email: ' Ana@B.mk ' },
        manual(),
        new Date('2026-01-01'),
      );
      const second = await service.create(
        { firstName: 'Марко', lastName: 'Николов', notes: '' },
        manual(),
      );

      expect(first.memberNumber).toBe('SDL-000001');
      expect(second.memberNumber).toBe('SDL-000002');
      expect(first.firstName).toBe('Ана');
      expect(first.email).toBe('ana@b.mk');
      expect(first.memberSince).toEqual(new Date('2026-01-01'));
      expect(first.match.email).toBe('ana@b.mk');
      expect(second.notes).toBeUndefined();
    });

    it('flags likely duplicates on both members', async () => {
      const ana = await service.create(
        { firstName: 'Ана', lastName: 'Петрова', phoneNumber: '070 123 456' },
        manual(),
      );
      const again = await service.create(
        { firstName: 'Ана', lastName: 'Петрова', phoneNumber: '+38970123456' },
        manual(),
      );

      expect(again.toObject().duplicateCandidates).toEqual([
        { member: ana._id, reasons: ['phone', 'name'] },
      ]);
      const reloaded = await memberModel.findById(ana._id).lean();
      expect(reloaded.duplicateCandidates).toEqual([
        { member: again._id, reasons: ['phone', 'name'] },
      ]);
    });

    it('does not flag members without anything in common', async () => {
      await service.create({ firstName: 'Ана', lastName: 'А' }, manual());
      const other = await service.create(
        { firstName: 'Марко', lastName: 'Б' },
        manual(),
      );
      expect(other.toObject().duplicateCandidates).toEqual([]);
    });

    it('refuses to import the same application twice', async () => {
      const source = website();
      await service.create({ firstName: 'А', lastName: 'Б' }, source);
      await expect(
        service.create({ firstName: 'А', lastName: 'Б' }, { ...source }),
      ).rejects.toThrow(/duplicate key/);
    });

    it('createManual records the admin and the given date', async () => {
      const member = await service.createManual(
        {
          firstName: 'Ана',
          lastName: 'Петрова',
          municipalityCode: 'kumanovo',
          memberSince: new Date('2025-05-05'),
        },
        'admin@sdl.mk',
      );
      expect(member.sources[0]).toMatchObject({
        type: 'manual',
        addedBy: 'admin@sdl.mk',
      });
      expect(member.memberSince).toEqual(new Date('2025-05-05'));
    });
  });

  describe('list', () => {
    beforeEach(async () => {
      await service.create(
        {
          firstName: 'Ана',
          lastName: 'Петрова',
          email: 'ana@b.mk',
          phoneNumber: '+389 70 123 456',
          embg: '0101990450001',
        },
        website(),
      );
      await service.create(
        { firstName: 'Марко', lastName: 'Николов' },
        manual(),
      );
    });

    const names = async (query: Parameters<MembersService['list']>[0]) =>
      (await service.list(query)).items.map((m) => m.lastName);

    it('pages newest first', async () => {
      const result = await service.list({ page: 1, pageSize: 1 });
      expect(result).toMatchObject({ total: 2, page: 1, pageSize: 1 });
      expect(result.items.map((m) => m.lastName)).toEqual(['Николов']);
    });

    it('finds members by Cyrillic or Latin name', async () => {
      expect(await names({ search: 'петр' })).toEqual(['Петрова']);
      expect(await names({ search: 'Petrova' })).toEqual(['Петрова']);
      expect(await names({ search: 'Ана Петрова' })).toEqual(['Петрова']);
    });

    it('finds members by number, email, phone and EMBG', async () => {
      expect(await names({ search: 'SDL-000002' })).toEqual(['Николов']);
      expect(await names({ search: 'ana@b' })).toEqual(['Петрова']);
      expect(await names({ search: '070 123 456' })).toEqual(['Петрова']);
      expect(await names({ search: '0101990450' })).toEqual(['Петрова']);
    });

    it('treats search text literally', async () => {
      expect(await names({ search: '.*' })).toEqual([]);
    });

    it('filters by status and source', async () => {
      expect(await names({ source: 'website' })).toEqual(['Петрова']);
      expect(await names({ status: 'inactive' })).toEqual([]);
    });
  });

  describe('findById and update', () => {
    it('404s for unknown or malformed ids', async () => {
      await expect(service.findById('nope')).rejects.toThrow(NotFoundException);
      await expect(
        service.findById(new Types.ObjectId().toString()),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.update(new Types.ObjectId().toString(), {}),
      ).rejects.toThrow(NotFoundException);
    });

    it('updates fields, clears empty ones and recomputes match keys', async () => {
      const member = await service.create(
        { firstName: 'Ана', lastName: 'Петрова', email: 'a@b.mk' },
        manual(),
      );

      const updated = await service.update(member._id.toString(), {
        email: '',
        phoneNumber: '075 000 111',
        status: 'inactive',
        memberSince: new Date('2024-01-01'),
      });

      expect(updated.email).toBeUndefined();
      expect(updated.status).toBe('inactive');
      expect(updated.memberSince).toEqual(new Date('2024-01-01'));
      expect(updated.match).toMatchObject({ phone: '075000111' });
      expect(updated.match.email).toBeUndefined();
    });
  });

  describe('duplicates', () => {
    async function pair() {
      const a = await service.create(
        {
          firstName: 'Ана',
          lastName: 'Петрова',
          email: 'a@b.mk',
          notes: 'Веб',
          address: 'Партизанска 1',
        },
        website(),
        new Date('2026-03-01'),
      );
      const b = await service.create(
        {
          firstName: 'Ана',
          lastName: 'Петрова',
          email: 'a@b.mk',
          notes: 'Хартија',
          embg: '0101990450001',
          address: 'Друга адреса',
        },
        {
          type: 'paper',
          scannedFormId: new Types.ObjectId(),
          addedAt: new Date(),
        },
        new Date('2026-01-01'),
      );
      return { a, b };
    }

    it('lists members waiting for review with the other member filled in', async () => {
      const { a } = await pair();
      const list = await service.listDuplicates();
      expect(list).toHaveLength(2);
      const forB = list.find((m) => !m._id.equals(a._id));
      expect(forB.duplicateCandidates[0].member).toMatchObject({
        memberNumber: 'SDL-000001',
      });
      expect((await service.stats()).withPossibleDuplicates).toBe(2);
    });

    it('dismissing clears both sides and stops them being flagged again', async () => {
      const { a, b } = await pair();
      await service.dismissDuplicate(b._id.toString(), a._id.toString());

      expect(await service.listDuplicates()).toEqual([]);
      const reloaded = await memberModel.findById(a._id).lean();
      expect(reloaded.notDuplicateOf).toEqual([b._id]);
    });

    it('merging keeps the target, fills gaps and moves the sources', async () => {
      const { a, b } = await pair();
      const third = await service.create(
        { firstName: 'Друг', lastName: 'Човек', email: 'a@b.mk' },
        manual(),
      );

      const merged = await service.merge(b._id.toString(), a._id.toString());

      expect(merged.address).toBe('Партизанска 1');
      expect(merged.embg).toBe('0101990450001');
      expect(merged.notes).toBe('Веб\n\nХартија');
      expect(merged.memberSince).toEqual(new Date('2026-01-01'));
      expect(merged.sources.map((s) => s.type)).toEqual(['website', 'paper']);
      expect(merged.match.embg).toBe('0101990450001');
      expect(await memberModel.findById(b._id)).toBeNull();
      // Nobody points at the removed member any more.
      const other = await memberModel.findById(third._id).lean();
      expect(other.duplicateCandidates.map((c) => c.member.toString())).toEqual(
        [a._id.toString()],
      );
    });

    it('drops the removed member from dismissed lists when merging', async () => {
      const { a, b } = await pair();
      const c = await service.create(
        { firstName: 'Ана', lastName: 'Петрова' },
        manual(),
      );
      await service.dismissDuplicate(c._id.toString(), b._id.toString());
      await service.dismissDuplicate(a._id.toString(), b._id.toString());

      await service.merge(b._id.toString(), a._id.toString());

      const reloadedC = await memberModel.findById(c._id).lean();
      expect(reloadedC.notDuplicateOf).toEqual([]);
    });

    it('rejects merging a member into itself', async () => {
      const { a } = await pair();
      await expect(
        service.merge(a._id.toString(), a._id.toString()),
      ).rejects.toThrow(BadRequestException);
    });

    it('gives the sources back if saving the merged member fails', async () => {
      const { a, b } = await pair();
      const save = jest
        .spyOn(memberModel.prototype, 'save')
        .mockRejectedValueOnce(new Error('disk full'));

      await expect(
        service.merge(b._id.toString(), a._id.toString()),
      ).rejects.toThrow('disk full');

      save.mockRestore();
      const reloaded = await memberModel.findById(b._id).lean();
      expect(reloaded.sources).toHaveLength(1);
    });
  });

  it('reports totals per source', async () => {
    await service.create({ firstName: 'А', lastName: 'Б' }, website());
    await service.create({ firstName: 'В', lastName: 'Г' }, manual());
    expect(await service.stats()).toEqual({
      total: 2,
      active: 2,
      withPossibleDuplicates: 0,
      sources: { website: 1, manual: 1 },
    });
  });

  it('counts new members per month in Skopje time, by status', async () => {
    const a = await service.create({ firstName: 'А', lastName: 'Б' }, manual());
    const b = await service.create({ firstName: 'В', lastName: 'Г' }, manual());
    const c = await service.create({ firstName: 'Д', lastName: 'Ѓ' }, manual());
    // 2026-03-01 00:30 in Skopje is still February in UTC.
    await memberModel.updateOne(
      { _id: a._id },
      { memberSince: new Date('2026-02-28T23:30:00Z') },
    );
    await memberModel.updateOne(
      { _id: b._id },
      { memberSince: new Date('2026-03-15'), status: 'inactive' },
    );
    await memberModel.updateOne(
      { _id: c._id },
      { memberSince: new Date('2026-01-10') },
    );

    expect(await service.monthlyJoins()).toEqual([
      { month: '2026-01', active: 1, inactive: 0 },
      { month: '2026-03', active: 1, inactive: 1 },
    ]);
  });

  it('lists the applications already imported', async () => {
    const source = website();
    await service.create({ firstName: 'А', lastName: 'Б' }, source);
    expect(await service.linkedApplicationIds()).toEqual([
      source.applicationId,
    ]);
  });

  describe('municipality scope', () => {
    const local = (...municipalities: string[]) => ({
      all: false,
      municipalities,
    });
    const add = (firstName: string, municipalityCode?: string) =>
      service.create(
        { firstName, lastName: 'Б', municipalityCode },
        manual(),
        new Date('2026-03-10'),
      );

    it('takes the name from the list and ignores unknown codes', async () => {
      const member = await add('А', 'kumanovo');
      expect(member.municipality).toBe('Куманово');
      const unknown = await add('В', 'atlantis');
      expect(unknown.municipalityCode).toBeUndefined();
    });

    it('lists and counts only the scope; none assigned sees nobody', async () => {
      await add('А', 'kumanovo');
      await add('В', 'bitola');
      await add('Г');

      const names = async (scope = local('kumanovo'), query = {}) =>
        (await service.list(query, scope)).items.map((m) => m.firstName);
      expect(await names()).toEqual(['А']);
      expect(await names(local())).toEqual([]);
      expect((await names({ all: true, municipalities: [] })).sort()).toEqual([
        'А',
        'В',
        'Г',
      ]);
      expect(
        await names(
          { all: true, municipalities: [] },
          { municipality: 'none' },
        ),
      ).toEqual(['Г']);
      // A filter cannot widen the scope.
      expect(
        await names(local('kumanovo'), { municipality: 'bitola' }),
      ).toEqual([]);

      expect(await service.stats(local('kumanovo'))).toMatchObject({
        total: 1,
        active: 1,
        withPossibleDuplicates: 0,
        sources: { manual: 1 },
      });
      expect(await service.monthlyJoins(local('bitola'))).toEqual([
        { month: '2026-03', active: 1, inactive: 0 },
      ]);
    });

    it('hides members outside the scope and their possible duplicates', async () => {
      const a = await service.create(
        {
          firstName: 'Ана',
          lastName: 'Б',
          email: 'a@b.mk',
          municipalityCode: 'kumanovo',
        },
        manual(),
      );
      const b = await service.create(
        {
          firstName: 'Ана',
          lastName: 'Б',
          email: 'a@b.mk',
          municipalityCode: 'bitola',
        },
        manual(),
      );

      await expect(
        service.findById(b._id.toString(), local('kumanovo')),
      ).rejects.toThrow(NotFoundException);
      const seen = await service.findById(a._id.toString(), local('kumanovo'));
      expect(seen.duplicateCandidates).toEqual([]);
      const [listed] = (await service.list({}, local('kumanovo'))).items;
      expect(listed.duplicateCandidates).toEqual([]);
      const all = await service.findById(a._id.toString());
      expect(all.duplicateCandidates).toHaveLength(1);
      await expect(
        service.update(b._id.toString(), { notes: 'x' }, local('kumanovo')),
      ).rejects.toThrow(NotFoundException);
    });

    it('lets local staff edit but not move a member', async () => {
      const a = await add('А', 'kumanovo');
      const id = a._id.toString();
      const scope = local('kumanovo', 'bitola');

      expect((await service.update(id, { notes: 'бел.' }, scope)).notes).toBe(
        'бел.',
      );
      // Sending the same municipality back is not a change.
      await service.update(id, { municipalityCode: 'kumanovo' }, scope);
      await expect(
        service.update(id, { municipalityCode: 'bitola' }, scope),
      ).rejects.toThrow(ForbiddenException);

      const moved = await service.update(id, { municipalityCode: 'bitola' });
      expect(moved).toMatchObject({
        municipalityCode: 'bitola',
        municipality: 'Битола',
      });
    });

    it('lets local staff add members only in their municipalities', async () => {
      const fields = { firstName: 'А', lastName: 'Б' };
      await expect(
        service.createManual(
          { ...fields, municipalityCode: 'bitola' },
          'a@sdl.mk',
          local('kumanovo'),
        ),
      ).rejects.toThrow(ForbiddenException);
      const member = await service.createManual(
        { ...fields, municipalityCode: 'kumanovo' },
        'a@sdl.mk',
        local('kumanovo'),
      );
      expect(member.municipalityCode).toBe('kumanovo');
    });

    it('checks files by the member they belong to', async () => {
      const source = website();
      await service.create(
        { firstName: 'А', lastName: 'Б', municipalityCode: 'kumanovo' },
        source,
      );
      const filter = { 'sources.applicationId': source.applicationId };
      expect(await service.anyInScope(filter, local('kumanovo'))).toBe(true);
      expect(await service.anyInScope(filter, local('bitola'))).toBe(false);
    });
  });
});
