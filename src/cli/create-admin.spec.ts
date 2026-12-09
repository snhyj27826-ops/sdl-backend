import { getModelToken } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { createMongoTestingModule } from '../test-utils/mongo-memory';
import { Permission } from '../modules/auth/roles.enum';
import { User, UserSchema } from '../modules/user/user.schema';
import {
  createOrUpdateAdmin,
  enableAccount,
  optionValue,
  parsePermissions,
  resetPassword,
  resetTwoFactor,
} from './create-admin';

jest.setTimeout(120_000);

describe('parsePermissions', () => {
  it('reads a comma-separated list, ignoring case, spaces and repeats', () => {
    expect(parsePermissions(' Members, videos,members ')).toEqual([
      Permission.Members,
      Permission.Videos,
    ]);
  });

  it('reads "all" as everything, on its own', () => {
    expect(parsePermissions('all')).toEqual(['all']);
    expect(parsePermissions('videos, ALL')).toEqual(['all']);
  });

  it('rejects unknown and missing permissions', () => {
    expect(() => parsePermissions('members,admin')).toThrow(
      /Unknown permission: admin/,
    );
    expect(() => parsePermissions(undefined)).toThrow(/at least one/);
    expect(() => parsePermissions(' , ')).toThrow(/at least one/);
  });
});

describe('optionValue', () => {
  it('reads "--name value" and "--name=value"', () => {
    expect(
      optionValue(['a@b.c', '--permissions', 'videos'], '--permissions'),
    ).toBe('videos');
    expect(
      optionValue(['a@b.c', '--permissions=videos'], '--permissions'),
    ).toBe('videos');
    expect(optionValue(['a@b.c'], '--permissions')).toBeUndefined();
  });
});

describe('admin accounts', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let users: Model<User>;

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: User.name, schema: UserSchema },
    ]);
    users = db.module.get(getModelToken(User.name));
  });
  afterEach(() => db.clear());
  afterAll(() => db.close());

  const find = (email: string) => users.findOne({ email }).lean();

  it('creates a staff account with permissions and a random password', async () => {
    const result = await createOrUpdateAdmin(users, 'ana@sdl.mk', [
      Permission.Members,
    ]);

    expect(result.action).toBe('created');
    const password = (result as { password: string }).password;
    expect(password).toHaveLength(16);
    const user = await find('ana@sdl.mk');
    expect(user.role).toBe('staff');
    expect(user.permissions).toEqual(['members']);
    expect(await bcrypt.compare(password, user.password)).toBe(true);
  });

  it('replaces the permissions of an existing account, keeping its password', async () => {
    await createOrUpdateAdmin(users, 'ana@sdl.mk', [Permission.Members]);
    const before = await find('ana@sdl.mk');

    const result = await createOrUpdateAdmin(users, 'ana@sdl.mk', [
      Permission.Videos,
    ]);

    expect(result).toEqual({ action: 'updated' });
    const after = await find('ana@sdl.mk');
    expect(after.permissions).toEqual(['videos']);
    expect(after.password).toBe(before.password);
  });

  it('resets the password of a staff account', async () => {
    await createOrUpdateAdmin(users, 'ana@sdl.mk', [Permission.Members]);

    const password = await resetPassword(users, 'ana@sdl.mk');

    const user = await find('ana@sdl.mk');
    expect(await bcrypt.compare(password, user.password)).toBe(true);
    expect(user.sessionVersion).toBe(1);
    await expect(resetPassword(users, 'nobody@sdl.mk')).rejects.toThrow(
      /no staff account/,
    );
  });

  it('never touches an account with another role', async () => {
    await users.create({
      email: 'editor@sdl.mk',
      password: 'x',
      role: 'admin',
    });

    await expect(
      createOrUpdateAdmin(users, 'editor@sdl.mk', [Permission.Videos]),
    ).rejects.toThrow(/role "admin"/);
    await expect(resetPassword(users, 'editor@sdl.mk')).rejects.toThrow(
      /role "admin"/,
    );
    await expect(resetTwoFactor(users, 'editor@sdl.mk')).rejects.toThrow(
      /no staff account/,
    );
    const user = await find('editor@sdl.mk');
    expect(user.role).toBe('admin');
    expect(user.permissions).toBeUndefined();
  });

  it('resets two-factor sign-in for a staff account', async () => {
    await createOrUpdateAdmin(users, 'ana@sdl.mk', [Permission.Members]);
    await users.updateOne(
      { email: 'ana@sdl.mk' },
      {
        $set: {
          twoFactor: {
            enabled: true,
            secret: 'S',
            lastUsedStep: 5,
            failedAttempts: 2,
          },
        },
      },
    );

    await resetTwoFactor(users, 'ana@sdl.mk');

    const user = await users
      .findOne({ email: 'ana@sdl.mk' })
      .select('+twoFactor.secret')
      .lean();
    expect(user.twoFactor).toEqual({ enabled: false, failedAttempts: 0 });
    expect(user.sessionVersion).toBe(1);
    await expect(resetTwoFactor(users, 'nobody@sdl.mk')).rejects.toThrow();
  });

  it('turns a turned-off account back on', async () => {
    await createOrUpdateAdmin(users, 'ana@sdl.mk', [Permission.Members]);
    await users.updateOne(
      { email: 'ana@sdl.mk' },
      { $set: { disabledAt: new Date() } },
    );

    await enableAccount(users, 'ana@sdl.mk');

    expect((await find('ana@sdl.mk')).disabledAt).toBeUndefined();
    await expect(enableAccount(users, 'nobody@sdl.mk')).rejects.toThrow(
      /no staff account/,
    );
  });
});
