import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as bcrypt from 'bcrypt';
import { Model, Types } from 'mongoose';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { User, UserSchema } from '../../user/user.schema';
import { UpdateProfileDto } from './profile.dto';
import { ProfileService } from './profile.service';

jest.setTimeout(120_000);

describe('ProfileService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let service: ProfileService;
  let users: Model<User>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [{ name: User.name, schema: UserSchema }],
      [ProfileService],
    );
    service = db.module.get(ProfileService);
    users = db.module.get(getModelToken(User.name));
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
      scope: { all: false, municipalities: [] },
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
    });

    expect(profile).toMatchObject({
      firstName: 'Ана',
      lastName: 'Петрова',
      phoneNumber: '',
      partyRole: 'Член',
      twoFactorEnabledAt: null,
    });
    const stored = await users.findById(id).lean();
    expect(stored.phoneNumber).toBeUndefined();
    expect(stored.role).toBe('staff');
  });

  it('trims fields; municipalities are set by owners only', async () => {
    const dto = plainToInstance(UpdateProfileDto, { firstName: '  Ана ' });
    expect(await validate(dto)).toEqual([]);
    expect(dto.firstName).toBe('Ана');

    const blank = plainToInstance(UpdateProfileDto, { lastName: '  ' });
    expect(await validate(blank)).toHaveLength(1);
    const scope = plainToInstance(UpdateProfileDto, {
      assignedMunicipalities: ['kumanovo'],
      allMunicipalities: true,
    });
    expect(
      await validate(scope, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(2);
  });

  it('shows the scope an owner set, and everyone for owners', async () => {
    const local = await admin({ assignedMunicipalities: ['kumanovo'] });
    expect((await service.get(local)).scope).toEqual({
      all: false,
      municipalities: ['kumanovo'],
    });
    await users.updateOne({ _id: local }, { permissions: ['all'] });
    expect((await service.get(local)).scope).toEqual({
      all: true,
      municipalities: [],
    });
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
});
