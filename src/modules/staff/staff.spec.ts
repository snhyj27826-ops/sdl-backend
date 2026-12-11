import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { generateSync } from 'otplib';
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
import { StaffInvitesService } from './staff-invites.service';
import { EmailService } from '../email/email.service';
import { AcceptInviteDto } from './invite.controller';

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

// The invitation emails sent, with the token taken from each link.
const email = {
  sendStaffInviteEmail: jest.fn(async () => undefined),
};
const sentTokens = () =>
  (email.sendStaffInviteEmail.mock.calls as unknown as [string, string][]).map(
    ([, link]) => link.split('#')[1],
  );

describe('staff accounts', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let staff: StaffService;
  let twoFactor: TwoFactorService;
  let invites: StaffInvitesService;
  let users: Model<UserDocument>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: User.name, schema: UserSchema },
        { name: AuditEntry.name, schema: AuditEntrySchema },
      ],
      [
        StaffService,
        StaffInvitesService,
        { provide: EmailService, useValue: email },
        TwoFactorService,
        AuditService,
        AuthService,
        UserService,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              ({ JWT_SECRET: 's', ADMIN_URL: 'https://admin.test/' })[key],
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
    invites = db.module.get(StaffInvitesService);
    users = db.module.get(getModelToken(User.name));
  });
  afterEach(async () => {
    await db.clear();
    email.sendStaffInviteEmail.mockClear();
  });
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
  // The account's session version (see auth/sessions.ts).
  const sessions = async (user: { _id: unknown }) =>
    (await users.findById(user._id).lean())?.sessionVersion ?? 0;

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

    it('creates an account and emails an invitation, never a password', async () => {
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
        inviteSent: true,
      });
      expect(created).not.toHaveProperty('password');
      expect(created.inviteExpiresAt).toBeInstanceOf(Date);
      const [to, link, expiresAt] = email.sendStaffInviteEmail.mock
        .calls[0] as unknown as [string, string, Date];
      expect(to).toBe('ana@sdl.mk');
      expect(link).toMatch(/^https:\/\/admin\.test\/invite#[\w-]{43}$/);
      const hours = (expiresAt.getTime() - Date.now()) / 3_600_000;
      expect(hours).toBeGreaterThan(47.9);
      expect(hours).toBeLessThanOrEqual(48);
      const user = await users
        .findOne({ email: 'ana@sdl.mk' })
        .select('+invite.tokenHash')
        .lean();
      expect(user.role).toBe('staff');
      // Only a hash of the token is stored.
      expect(user.invite.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(user)).not.toContain(sentTokens()[0]);
    });

    it('still creates the account when the email fails', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      email.sendStaffInviteEmail.mockRejectedValueOnce(new Error('smtp down'));

      const created = await staff.create(id(owner), {
        email: 'ana@sdl.mk',
        permissions: ['videos'],
      });

      expect(created.inviteSent).toBe(false);
      expect(await users.exists({ email: 'ana@sdl.mk' })).toBeTruthy();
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
      expect(await reasonOf(staff.sendInvite(id(owner), id(owner)))).toEqual(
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
      expect(await sessions(ana)).toBe(0);
      expect(
        (await staff.disable(id(owner), id(ana))).disabledAt,
      ).toBeInstanceOf(Date);
      // Turning it back on does not bring the old sessions back.
      expect((await staff.enable(id(owner), id(ana))).disabledAt).toBeNull();
      expect(await sessions(ana)).toBe(1);
    });

    it('sets whose members an account sees, starting with nobody', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      const ana = await account('ana@sdl.mk', ['members']);
      const listed = async () =>
        (await staff.list(id(owner))).find((a) => a.email === 'ana@sdl.mk');

      expect(await listed()).toMatchObject({
        allMunicipalities: false,
        assignedMunicipalities: [],
      });
      expect(
        await staff.setMunicipalities(id(owner), id(ana), false, [
          'kumanovo',
          'staro-nagoricane',
        ]),
      ).toMatchObject({
        allMunicipalities: false,
        assignedMunicipalities: ['kumanovo', 'staro-nagoricane'],
      });
      expect(
        await staff.setMunicipalities(id(owner), id(ana), true, []),
      ).toMatchObject({ allMunicipalities: true, assignedMunicipalities: [] });
      expect(
        await staff.setMunicipalities(id(owner), id(ana), false, []),
      ).toMatchObject({ allMunicipalities: false, assignedMunicipalities: [] });
      await expect(
        staff.setMunicipalities(id(owner), id(owner), true, []),
      ).rejects.toMatchObject({ response: { reason: 'self' } });
    });

    it('a new invitation replaces the password and the earlier link', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      const ana = await account('ana@sdl.mk', ['videos'], {
        password: await bcrypt.hash('old-password', 4),
      });

      await staff.sendInvite(id(owner), id(ana));
      await staff.sendInvite(id(owner), id(ana));

      const after = await users.findById(ana._id).lean();
      expect(await bcrypt.compare('old-password', after.password)).toBe(false);
      expect(await sessions(ana)).toBe(2);
      const [first, second] = sentTokens();
      expect((await reasonOf(invites.check(first))).reason).toBe(
        'invite-invalid',
      );
      expect(await invites.check(second)).toEqual({ email: 'ana@sdl.mk' });
    });

    it('reports a failed invitation email', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      const ana = await account('ana@sdl.mk', ['videos']);
      email.sendStaffInviteEmail.mockRejectedValueOnce(new Error('smtp down'));

      expect(await reasonOf(staff.sendInvite(id(owner), id(ana)))).toEqual({
        status: 502,
        reason: 'email-failed',
      });
    });

    it('resets the 2FA of another account', async () => {
      const owner = await account('owner@sdl.mk', ['all']);
      const ana = await account('ana@sdl.mk', ['videos'], {
        twoFactor: { enabled: true, secret: 'S', failedAttempts: 3 },
      });

      expect(
        (await staff.resetTwoFactor(id(owner), id(ana))).twoFactorEnabled,
      ).toBe(false);
      const after = await users
        .findById(ana._id)
        .select('+twoFactor.secret')
        .lean();
      expect(after.twoFactor).toEqual({ enabled: false, failedAttempts: 0 });
      expect(await sessions(ana)).toBe(1);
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
      // Only the disable that went through ended its sessions.
      expect(await sessions(other)).toBe(1);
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

  describe('invitations', () => {
    async function invited(extra = {}) {
      const owner = await account('owner@sdl.mk', ['all']);
      await staff.create(id(owner), {
        email: 'ana@sdl.mk',
        permissions: ['videos'],
      });
      await users.updateOne({ email: 'ana@sdl.mk' }, { $set: extra });
      return sentTokens()[0];
    }
    const audit = () =>
      db.module.get<Model<AuditEntry>>(getModelToken(AuditEntry.name));

    it('lets the person choose a password, once', async () => {
      const token = await invited();

      expect(await invites.check(token)).toEqual({ email: 'ana@sdl.mk' });
      expect(
        await invites.accept(token, 'my own password', '203.0.113.9'),
      ).toEqual({ email: 'ana@sdl.mk' });

      const user = await users.findOne({ email: 'ana@sdl.mk' }).lean();
      expect(await bcrypt.compare('my own password', user.password)).toBe(true);
      expect(user.invite).toBeUndefined();
      // Sessions end when the link is sent and again when it is used.
      expect(user.sessionVersion).toBe(2);
      expect(
        (await reasonOf(invites.accept(token, 'another password'))).reason,
      ).toBe('invite-invalid');
      const entry = await audit().findOne({ action: 'invite-accepted' }).lean();
      expect(entry).toMatchObject({
        area: 'account',
        actorEmail: 'ana@sdl.mk',
        ip: '203.0.113.9',
      });
    });

    it('refuses expired links, unknown tokens and turned-off accounts', async () => {
      const expired = await invited({
        'invite.expiresAt': new Date(Date.now() - 1000),
      });
      expect((await reasonOf(invites.check(expired))).reason).toBe(
        'invite-invalid',
      );
      expect((await reasonOf(invites.check('nope'))).reason).toBe(
        'invite-invalid',
      );
      expect(
        (await reasonOf(invites.check(undefined as unknown as string))).status,
      ).toBe(400);

      await users.updateOne(
        { email: 'ana@sdl.mk' },
        {
          $set: {
            'invite.expiresAt': new Date(Date.now() + 60_000),
            disabledAt: new Date(),
          },
        },
      );
      expect(
        (await reasonOf(invites.accept(expired, 'my own password'))).reason,
      ).toBe('invite-invalid');
    });

    it('asks for a password of at least 10 characters', async () => {
      const { ValidationPipe } = await import('@nestjs/common');
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
      });
      const run = (value: object) =>
        pipe.transform(value, { metatype: AcceptInviteDto, type: 'body' });
      await expect(run({ token: 't', password: 'short' })).rejects.toThrow();
      await expect(
        run({ token: 't', password: 'long enough', extra: 1 }),
      ).rejects.toThrow();
      await expect(
        run({ token: 't', password: 'long enough' }),
      ).resolves.toBeDefined();
    });
  });

  describe('step-up', () => {
    // A signed-in owner with 2FA set up; returns the app's secret.
    async function enrolled(email = 'owner@sdl.mk') {
      const user = await account(email, ['all']);
      const { challengeToken } = await twoFactor.challenge(user);
      const { secret } = await twoFactor.setup(challengeToken);
      await twoFactor.verify(challengeToken, generateSync({ secret }));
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
        generateSync({ secret }),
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
      const code = generateSync({ secret });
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
        (await reasonOf(twoFactor.stepUp(id(user), generateSync({ secret }))))
          .reason,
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
        generateSync({ secret }),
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
