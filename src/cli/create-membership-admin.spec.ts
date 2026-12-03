import { getModelToken } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { createMongoTestingModule } from '../test-utils/mongo-memory';
import { User, UserSchema } from '../modules/user/user.schema';
import {
  createMembershipAdmin,
  resetTwoFactor,
} from './create-membership-admin';

jest.setTimeout(120_000);

describe('createMembershipAdmin', () => {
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

  it('creates a membership admin with a random password', async () => {
    const result = await createMembershipAdmin(users, 'ana@sdl.mk', false);

    expect(result.action).toBe('created');
    expect(result.password).toHaveLength(16);
    const user = await users.findOne({ email: 'ana@sdl.mk' }).lean();
    expect(user.role).toBe('membership_admin');
    expect(await bcrypt.compare(result.password, user.password)).toBe(true);
  });

  it('only resets an existing admin password when asked', async () => {
    await createMembershipAdmin(users, 'ana@sdl.mk', false);
    await expect(
      createMembershipAdmin(users, 'ana@sdl.mk', false),
    ).rejects.toThrow(/--reset-password/);

    const reset = await createMembershipAdmin(users, 'ana@sdl.mk', true);
    expect(reset.action).toBe('reset');
    const user = await users.findOne({ email: 'ana@sdl.mk' }).lean();
    expect(await bcrypt.compare(reset.password, user.password)).toBe(true);
  });

  it('never changes the role of another account', async () => {
    await users.create({
      email: 'editor@sdl.mk',
      password: 'x',
      role: 'admin',
    });
    await expect(
      createMembershipAdmin(users, 'editor@sdl.mk', true),
    ).rejects.toThrow(/role "admin"/);
    expect((await users.findOne({ email: 'editor@sdl.mk' }).lean()).role).toBe(
      'admin',
    );
  });

  it('resets two-factor sign-in for a membership admin', async () => {
    await createMembershipAdmin(users, 'ana@sdl.mk', false);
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
  });

  it('only resets membership admins', async () => {
    await users.create({
      email: 'editor@sdl.mk',
      password: 'x',
      role: 'admin',
    });
    await expect(resetTwoFactor(users, 'editor@sdl.mk')).rejects.toThrow(
      /not a membership admin/,
    );
    await expect(resetTwoFactor(users, 'nobody@sdl.mk')).rejects.toThrow();
  });
});
