import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { createMongoTestingModule } from '../test-utils/mongo-memory';
import {
  Member,
  MemberSchema,
} from '../modules/membership/members/member.schema';
import { User, UserSchema } from '../modules/user/user.schema';
import {
  Volunteer,
  VolunteerSchema,
} from '../modules/volunteers/volunteer.schema';
import { assignMunicipalities } from './assign-municipalities';

jest.setTimeout(120_000);

describe('assign-municipalities', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let members: Model<Member>;
  let volunteers: Model<Volunteer>;
  let users: Model<User>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: Member.name, schema: MemberSchema },
        { name: Volunteer.name, schema: VolunteerSchema },
        { name: User.name, schema: UserSchema },
      ],
      [],
    );
    members = db.module.get(getModelToken(Member.name));
    volunteers = db.module.get(getModelToken(Volunteer.name));
    users = db.module.get(getModelToken(User.name));
  });

  afterEach(() => db.clear());
  afterAll(() => db.close());

  const seed = async () => {
    const member = (n: number, municipality?: string) => ({
      memberNumber: `SDL-00000${n}`,
      firstName: 'А',
      lastName: 'Б',
      memberSince: new Date(),
      municipality,
    });
    await members.collection.insertMany([
      member(1, 'Kumanovo'),
      member(2, 'Скопје'),
      member(3, 'Скопје'),
      member(4),
      { ...member(5, 'Битола'), municipalityCode: 'bitola' },
    ]);
    await volunteers.collection.insertOne({
      fullName: 'В Г',
      municipality: 'opstina Centar',
      phone: '070111222',
      email: 'v@g.mk',
    });
    await users.collection.insertOne({
      email: 'ana@sdl.mk',
      role: 'staff',
      municipalities: ['Куманово'],
    });
  };

  it('only reports without --apply', async () => {
    await seed();
    const lines: string[] = [];
    const result = await assignMunicipalities(
      { members, volunteers, users },
      false,
      (line) => lines.push(line),
    );
    expect(result.members.matched).toBe(1);
    expect([...result.members.unmatched]).toEqual([
      ['Скопје', 2],
      ['(празно)', 1],
    ]);
    expect(result.volunteers.matched).toBe(1);
    expect(result.staff).toBe(1);
    expect(lines).toContain('Members: 1 matched, 3 left for an owner.');
    expect(await members.countDocuments({ municipalityCode: 'kumanovo' })).toBe(
      0,
    );
  });

  it('saves the matches and clears self-typed staff municipalities', async () => {
    await seed();
    await assignMunicipalities({ members, volunteers, users }, true, () => {});

    const kumanovo = await members
      .findOne({ memberNumber: 'SDL-000001' })
      .lean();
    expect(kumanovo).toMatchObject({
      municipalityCode: 'kumanovo',
      municipality: 'Куманово',
    });
    expect(kumanovo.match.name).toMatch(/куманово/);
    expect(
      await members.findOne({ memberNumber: 'SDL-000002' }).lean(),
    ).not.toHaveProperty('municipalityCode');
    expect(await volunteers.findOne().lean()).toMatchObject({
      municipalityCode: 'centar',
      municipality: 'Центар',
    });
    expect(await users.collection.findOne()).not.toHaveProperty(
      'municipalities',
    );
  });
});
