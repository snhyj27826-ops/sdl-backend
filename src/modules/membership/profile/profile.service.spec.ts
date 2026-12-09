import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as bcrypt from 'bcrypt';
import { Model, Types } from 'mongoose';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { User, UserSchema } from '../../user/user.schema';
import { Member, MemberSchema } from '../members/member.schema';
import { UpdateProfileDto } from './profile.dto';
import { ProfileService } from './profile.service';

jest.setTimeout(120_000);

describe('ProfileService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let service: ProfileService;
  let users: Model<User>;
  let members: Model<Member>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: User.name, schema: UserSchema },
        { name: Member.name, schema: MemberSchema },
      ],
      [ProfileService],
    );
    service = db.module.get(ProfileService);
    users = db.module.get(getModelToken(User.name));
    members = db.module.get(getModelToken(Member.name));
  });

  afterEach(() => db.clear());
  afterAll(() => db.close());

  const admin = async (extra: Partial<User> = {}) =>
    (
      await users.create({
        email: 'ana@sdl.mk',
        password: await bcrypt.hash('old-password', 4),
        role: 'staff',
        ...extra,
      })
    )._id.toString();

  it('returns the profile with empty values for missing fields', async () => {
    const id = await admin({
      twoFactor: {
        enabled: true,
        enabledAt: new Date('2026-12-01'),
        failedAttempts: 0,
      },
    });
    expect(await service.get(id)).toEqual({
      email: 'ana@sdl.mk',
      role: 'staff',
      permissions: [],
      firstName: '',
      lastName: '',
      phoneNumber: '',
      partyRole: '',
      municipalities: [],
      twoFactorEnabledAt: new Date('2026-12-01'),
    });
  });

  it('does not show other accounts or unknown ids', async () => {
    const website = (
      await users.create({ email: 'u@b.mk', password: 'x', role: 'user' })
    )._id.toString();
    await expect(service.get(website)).rejects.toThrow(NotFoundException);
    await expect(service.get('nope')).rejects.toThrow(NotFoundException);
    await expect(
      service.update(new Types.ObjectId().toString(), { firstName: 'А' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('updates the given fields and clears emptied ones', async () => {
    const id = await admin({ phoneNumber: '070 111 222', partyRole: 'Член' });

    const profile = await service.update(id, {
      firstName: 'Ана',
      lastName: 'Петрова',
      phoneNumber: '',
      municipalities: ['Куманово', 'Старо Нагоричане'],
    });

    expect(profile).toMatchObject({
      firstName: 'Ана',
      lastName: 'Петрова',
      phoneNumber: '',
      partyRole: 'Член',
      municipalities: ['Куманово', 'Старо Нагоричане'],
      twoFactorEnabledAt: null,
    });
    const stored = await users.findById(id).lean();
    expect(stored.phoneNumber).toBeUndefined();
    expect(stored.role).toBe('staff');
  });

  it('cleans the municipality list and rejects unknown fields', async () => {
    const dto = plainToInstance(UpdateProfileDto, {
      firstName: '  Ана ',
      municipalities: [' Куманово ', '', 'Куманово', 'Центар'],
    });
    expect(await validate(dto)).toEqual([]);
    expect(dto.firstName).toBe('Ана');
    expect(dto.municipalities).toEqual(['Куманово', 'Центар']);

    const blank = plainToInstance(UpdateProfileDto, { lastName: '  ' });
    expect(await validate(blank)).toHaveLength(1);
    const notList = plainToInstance(UpdateProfileDto, { municipalities: 'x' });
    expect(await validate(notList)).toHaveLength(1);
  });

  describe('changePassword', () => {
    it('changes the password after checking the current one', async () => {
      const id = await admin();
      const returned = await service.changePassword(id, {
        currentPassword: 'old-password',
        newPassword: 'new-password-1',
      });
      const stored = await users.findById(id).lean();
      expect(await bcrypt.compare('new-password-1', stored.password)).toBe(
        true,
      );
      // Every open session ends; the account comes back for a new token.
      expect(stored.sessionVersion).toBe(1);
      expect(returned).toMatchObject({ _id: stored._id, sessionVersion: 1 });
    });

    it('refuses a wrong current password or an unchanged one', async () => {
      const id = await admin();
      const wrong = service.changePassword(id, {
        currentPassword: 'guess',
        newPassword: 'new-password-1',
      });
      await expect(wrong).rejects.toThrow(BadRequestException);
      await expect(wrong).rejects.toMatchObject({
        response: { reason: 'wrong-password' },
      });
      await expect(
        service.changePassword(id, {
          currentPassword: 'old-password',
          newPassword: 'old-password',
        }),
      ).rejects.toMatchObject({ response: { reason: 'same-password' } });
    });
  });

  it('suggests the municipalities used on members, sorted and unique', async () => {
    await members.collection.insertMany([
      { memberNumber: 'SDL-1', municipality: 'Центар' },
      { memberNumber: 'SDL-2', municipality: 'Аеродром ' },
      { memberNumber: 'SDL-3', municipality: 'Аеродром' },
      { memberNumber: 'SDL-4', municipality: '' },
      { memberNumber: 'SDL-5', firstName: 'без општина' },
    ]);
    expect(await service.municipalitySuggestions()).toEqual([
      'Аеродром',
      'Центар',
    ]);
  });
});
