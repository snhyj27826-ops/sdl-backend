import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { authenticator } from 'otplib';
import { createMongoTestingModule } from '../../test-utils/mongo-memory';
import { mockExecutionContext } from '../../test-utils/mongoose-mock';
import { AuditEntry, AuditEntrySchema } from '../audit/audit.schema';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { StepUpGuard } from '../auth/step-up.guard';
import { TwoFactorService } from '../auth/two-factor.service';
import { User, UserDocument, UserSchema } from '../user/user.schema';
import { UserService } from '../user/user.service';
import { StaffService } from './staff.service';

jest.setTimeout(120_000);

async function reasonOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return {
      status: (error as HttpException).getStatus(),
      reason: ((error as HttpException).getResponse() as { reason: string })
        .reason,
    };
  }
  throw new Error('Expected a rejection');
}

describe('staff accounts', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let staff: StaffService;
  let twoFactor: TwoFactorService;
  let users: Model<UserDocument>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: User.name, schema: UserSchema },
        { name: AuditEntry.name, schema: AuditEntrySchema },
      ],
      [
        StaffService,
        TwoFactorService,
        AuditService,
        AuthService,
        UserService,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => (key === 'JWT_SECRET' ? 's' : undefined),
          },
        },
        {
          provide: JwtService,
          useValue: new JwtService({
            secret: 's',
            signOptions: { expiresIn: '10m' },
          }),
        },
      ],
    );
    staff = db.module.get(StaffService);
    twoFactor = db.module.get(TwoFactorService);
    users = db.module.get(getModelToken(User.name));
  });
  afterEach(() => db.clear());
  afterAll(() => db.close());

  const account = (email: string, permissions: string[], extra = {}) =>
    users.create({
      email,
      password: 'hash',
      role: 'staff',
      permissions,
      ...extra,
    });
  const id = (user: { _id: unknown }) => String(user._id);

  describe('StaffService', () => {
    it('lists staff only, active first, marking the signed-in owner', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      await account('b@sdl.mk', ['videos'], { disabledAt: new Date() });
      await account('c@sdl.mk', ['members']);
      await users.create({
        email: 'site@user.mk',
        password: 'x',
        role: 'user',
      });

      const list = await staff.list(id(owner));

      expect(list.map((a) => a.email)).toEqual([
        'c@sdl.mk',
        'owner@sdl.mk',
        'b@sdl.mk',
      ]);
      expect(list.find((a) => a.self)?.email).toBe('owner@sdl.mk');
      expect(JSON.stringify(list)).not.toMatch(/hash|password|secret/);
    });

    it('creates an account with a one-time password', async () => {
      const owner = await account('owner@sdl.mk', ['all']);

      const created = await staff.create(id(owner), {
        email: 'ana@sdl.mk',
        firstName: 'Ана',
        permissions: ['videos'],
      });

      expect(created).toMatchObject({
        email: 'ana@sdl.mk',
        permissions: ['videos'],
        self: false,
      });
      expect(created.password).toHaveLength(16);
      const user = await users.findOne({ email: 'ana@sdl.mk' }).lean();
      expect(user.role).toBe('staff');
      expect(await bcrypt.compare(created.password, user.password)).toBe(true);
    });

    it('refuses an email that already has any account', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      await users.create({
        email: 'site@user.mk',
        password: 'x',
        role: 'user',
      });

      expect(
        await reasonOf(
          staff.create(id(owner), {
            email: 'site@user.mk',
            permissions: ['videos'],
          }),
        ),
      ).toEqual({ status: 409, reason: 'email-taken' });
      expect((await users.findOne({ email: 'site@user.mk' }).lean()).role).toBe(
        'user',
      );
    });

    it('never changes the owner’s own account', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      await account('other@sdl.mk', ['all']);
      const self = { status: 400, reason: 'self' };

      expect(
        await reasonOf(staff.setPermissions(id(owner), id(owner), ['videos'])),
      ).toEqual(self);
      expect(await reasonOf(staff.disable(id(owner), id(owner)))).toEqual(self);
      expect(await reasonOf(staff.resetPassword(id(owner), id(owner)))).toEqual(
        self,
      );
      expect(
        await reasonOf(staff.resetTwoFactor(id(owner), id(owner))),
      ).toEqual(self);
      const after = await users.findById(owner._id).lean();
      expect(after.permissions).toEqual(['all']);
      expect(after.disabledAt).toBeUndefined();
    });

    it('changes permissions, and turns accounts off and on', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      const ana = await account('ana@sdl.mk', ['videos']);

      expect(
        (
          await staff.setPermissions(id(owner), id(ana), [
            'members',
            'documents',
          ])
        ).permissions,
      ).toEqual(['members', 'documents']);
      expect(
        (await staff.disable(id(owner), id(ana))).disabledAt,
      ).toBeInstanceOf(Date);
      expect((await staff.enable(id(owner), id(ana))).disabledAt).toBeNull();
    });

    it('resets the password and 2FA of another account', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      const ana = await account('ana@sdl.mk', ['videos'], {
        twoFactor: { enabled: true, secret: 'S', failedAttempts: 3 },
      });

      const { password } = await staff.resetPassword(id(owner), id(ana));
      expect(
        await bcrypt.compare(
          password,
          (await users.findById(ana._id).lean()).password,
        ),
      ).toBe(true);

      expect(
        (await staff.resetTwoFactor(id(owner), id(ana))).twoFactorEnabled,
      ).toBe(false);
      const after = await users
        .findById(ana._id)
        .select('+twoFactor.secret')
        .lean();
      expect(after.twoFactor).toEqual({ enabled: false, failedAttempts: 0 });
    });

    it('keeps at least one owner that can sign in', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      const other = await account('other@sdl.mk', ['all']);

      // With two owners, one may lose full access...
      await staff.setPermissions(id(owner), id(other), ['videos']);
      await staff.setPermissions(id(owner), id(other), ['all']);
      await staff.disable(id(owner), id(other));

      // ...but not the last one, even if the actor's own account were gone
      // in the meantime (two owners removing each other at once).
      await users.updateOne({ _id: other._id }, { $unset: { disabledAt: 1 } });
      await users.updateOne(
        { _id: owner._id },
        { $set: { disabledAt: new Date() } },
      );
      const last = { status: 400, reason: 'last-owner' };
      expect(await reasonOf(staff.disable(id(owner), id(other)))).toEqual(last);
      expect(
        await reasonOf(staff.setPermissions(id(owner), id(other), ['videos'])),
      ).toEqual(last);
      const after = await users.findById(other._id).lean();
      expect(after.permissions).toEqual(['all']);
      expect(after.disabledAt).toBeUndefined();
    });

    it('answers 404 for unknown ids and non-staff accounts', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      const site = await users.create({
        email: 'site@user.mk',
        password: 'x',
        role: 'user',
      });

      for (const target of ['nope', '507f1f77bcf86cd799439011', id(site)]) {
        expect((await reasonOf(staff.disable(id(owner), target))).status).toBe(
          404,
        );
      }
    });
  });

  describe('step-up', () => {
    // A signed-in owner with 2FA set up; returns the app's secret.
    async function enrolled(email = 'owner@sdl.mk') {
      const user = await account(email, ['all']);
      const { challengeToken } = await twoFactor.challenge(user);
      const { secret } = await twoFactor.setup(challengeToken);
      await twoFactor.verify(challengeToken, authenticator.generate(secret));
      // The sign-in used this step's code; the next one is needed.
      await users.updateOne(
        { _id: user._id },
        { $set: { 'twoFactor.lastUsedStep': 0 } },
      );
      return { user, secret };
    }

    it('records the time of each completed sign-in', async () => {
      const { user } = await enrolled();
      expect(
        (await users.findById(user._id).lean()).lastSignInAt,
      ).toBeInstanceOf(Date);
    });

    it('gives a 5-minute token for a fresh code, only for that user', async () => {
      const { user, secret } = await enrolled();
      const other = await account('other@sdl.mk', ['all']);

      const { stepUpToken, expiresAt } = await twoFactor.stepUp(
        id(user),
        authenticator.generate(secret),
      );

      expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(4 * 60_000);
      expect(await twoFactor.isSteppedUp(stepUpToken, id(user))).toBe(true);
      expect(await twoFactor.isSteppedUp(stepUpToken, id(other))).toBe(false);
      expect(await twoFactor.isSteppedUp('garbage', id(user))).toBe(false);
      expect(await twoFactor.isSteppedUp(undefined, id(user))).toBe(false);
    });

    it('refuses a wrong or reused code, and counts it towards the lockout', async () => {
      const { user, secret } = await enrolled();

      expect(await reasonOf(twoFactor.stepUp(id(user), '000000'))).toEqual({
        status: 401,
        reason: 'invalid-code',
      });
      const code = authenticator.generate(secret);
      await twoFactor.stepUp(id(user), code);
      expect((await reasonOf(twoFactor.stepUp(id(user), code))).reason).toBe(
        'invalid-code',
      );
      expect(
        (await users.findById(user._id).lean()).twoFactor.failedAttempts,
      ).toBe(1); // the right code in between reset the count
    });

    it('refuses accounts without 2FA, turned off, or not staff', async () => {
      const plain = await account('plain@sdl.mk', ['all']);
      expect(
        (await reasonOf(twoFactor.stepUp(id(plain), '123456'))).reason,
      ).toBe('setup-required');

      const { user, secret } = await enrolled('off@sdl.mk');
      await users.updateOne(
        { _id: user._id },
        { $set: { disabledAt: new Date() } },
      );
      expect(
        (
          await reasonOf(
            twoFactor.stepUp(id(user), authenticator.generate(secret)),
          )
        ).reason,
      ).toBe('challenge-expired');
    });

    it('a turned-off account cannot continue a sign-in it started', async () => {
      const user = await account('ana@sdl.mk', ['videos']);
      const { challengeToken } = await twoFactor.challenge(user);
      await users.updateOne(
        { _id: user._id },
        { $set: { disabledAt: new Date() } },
      );

      expect((await reasonOf(twoFactor.setup(challengeToken))).reason).toBe(
        'challenge-expired',
      );
    });

    it('StepUpGuard lets through only requests with the user’s token', async () => {
      const { user, secret } = await enrolled();
      const { stepUpToken } = await twoFactor.stepUp(
        id(user),
        authenticator.generate(secret),
      );
      const guard = new StepUpGuard(twoFactor);
      const request = (headers: Record<string, string>) =>
        mockExecutionContext({ user: { userId: id(user) }, headers });

      expect(
        await guard.canActivate(request({ 'x-step-up': stepUpToken })),
      ).toBe(true);
      expect(await reasonOf(guard.canActivate(request({})))).toEqual({
        status: 403,
        reason: 'step-up-required',
      });
      const other = mockExecutionContext({
        user: { userId: 'someone-else' },
        headers: { 'x-step-up': stepUpToken },
      });
      expect((await reasonOf(guard.canActivate(other))).reason).toBe(
        'step-up-required',
      );
    });
  });
});
