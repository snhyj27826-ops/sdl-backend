import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { generateSync } from 'otplib';
import { createMongoTestingModule } from '../../test-utils/mongo-memory';
import { User, UserDocument, UserSchema } from '../user/user.schema';
import { UserService } from '../user/user.service';
import { AuditEntry, AuditEntrySchema } from '../audit/audit.schema';
import { AuditService } from '../audit/audit.service';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import {
  LOCK_MINUTES,
  MAX_FAILED_ATTEMPTS,
  TwoFactorService,
} from './two-factor.service';

jest.setTimeout(120_000);

const config = {
  get: (key: string) => (key === 'JWT_SECRET' ? 'jwt-secret' : undefined),
};

// The reason the service gave for refusing, e.g. 'invalid-code'.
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

describe('TwoFactorService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let service: TwoFactorService;
  let users: Model<UserDocument>;
  let jwt: JwtService;
  let audit: Model<AuditEntry>;

  beforeAll(async () => {
    db = await createMongoTestingModule(
      [
        { name: User.name, schema: UserSchema },
        { name: AuditEntry.name, schema: AuditEntrySchema },
      ],
      [
        TwoFactorService,
        AuditService,
        AuthService,
        UserService,
        { provide: ConfigService, useValue: config },
        {
          provide: JwtService,
          useValue: new JwtService({
            secret: 'jwt-secret',
            signOptions: { expiresIn: '10m' },
          }),
        },
      ],
    );
    service = db.module.get(TwoFactorService);
    users = db.module.get(getModelToken(User.name));
    jwt = db.module.get(JwtService);
    audit = db.module.get(getModelToken(AuditEntry.name));
  });

  afterEach(() => db.clear());
  afterAll(() => db.close());

  async function admin() {
    return users.create({
      email: 'ana@sdl.org.mk',
      password: 'hash',
      role: 'staff',
    });
  }

  // Sets up 2FA and returns the secret the app would hold.
  async function enrolled() {
    const user = await admin();
    const { challengeToken } = await service.challenge(user);
    const { secret } = await service.setup(challengeToken);
    await service.verify(challengeToken, generateSync({ secret }));
    // The code just used is spent; later tests start from a clean slate.
    await users.updateOne(
      { _id: user._id },
      { $unset: { 'twoFactor.lastUsedStep': 1 } },
    );
    // Reloaded, as login does, so it reflects the finished setup.
    return { user: await users.findById(user._id).lean(), secret };
  }

  it('asks for setup until the app is added', async () => {
    expect(await service.challenge(await admin())).toMatchObject({
      twoFactorRequired: true,
      setupRequired: true,
    });
  });

  it('sets up the app with the first correct code and logs in', async () => {
    const user = await admin();
    const { challengeToken } = await service.challenge(user);

    const setup = await service.setup(challengeToken);
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.otpauthUrl).toBe(
      `otpauth://totp/SDL:ana%40sdl.org.mk?secret=${setup.secret}&issuer=SDL`,
    );
    expect(setup.qrCode).toMatch(/^data:image\/png;base64,/);

    const result = await service.verify(
      challengeToken,
      generateSync({ secret: setup.secret }),
      '203.0.113.7',
    );
    expect(await audit.find({}, { _id: 0, at: 0 }).lean()).toEqual([
      {
        area: 'sign-in',
        action: 'signed-in',
        actorId: String(user._id),
        actorEmail: 'ana@sdl.org.mk',
        ip: '203.0.113.7',
      },
    ]);
    const payload = jwt.verify(result.accessToken, { secret: 'jwt-secret' });
    expect(payload).toMatchObject({
      username: 'ana@sdl.org.mk',
      role: 'staff',
    });

    const saved = await users
      .findById(user._id)
      .select('+twoFactor.secret +twoFactor.pendingSecret')
      .lean();
    expect(saved.twoFactor).toMatchObject({
      enabled: true,
      secret: setup.secret,
    });
    expect(saved.twoFactor.pendingSecret).toBeUndefined();
    expect(saved.twoFactor.enabledAt).toBeInstanceOf(Date);
  });

  it('never returns the secrets in normal queries', async () => {
    const { user } = await enrolled();
    const plain = await users.findById(user._id).lean();
    expect(plain.twoFactor.enabled).toBe(true);
    expect(plain.twoFactor.secret).toBeUndefined();
  });

  it('does not set up twice', async () => {
    const { user } = await enrolled();
    const { challengeToken, setupRequired } = await service.challenge(user);
    expect(setupRequired).toBe(false);
    expect(await reasonOf(service.setup(challengeToken))).toEqual({
      status: 400,
      reason: 'already-enabled',
    });
  });

  it('asks for setup before a code can be checked', async () => {
    const { challengeToken } = await service.challenge(await admin());
    expect(await reasonOf(service.verify(challengeToken, '123456'))).toEqual({
      status: 400,
      reason: 'setup-required',
    });
  });

  it('rejects wrong, malformed and reused codes', async () => {
    const { user, secret } = await enrolled();
    const { challengeToken } = await service.challenge(user);
    const code = generateSync({ secret });
    const wrong = code === '000000' ? '111111' : '000000';

    expect(await reasonOf(service.verify(challengeToken, wrong))).toEqual({
      status: 401,
      reason: 'invalid-code',
    });
    expect(
      await reasonOf(service.verify(challengeToken, '12ab56')),
    ).toMatchObject({
      reason: 'invalid-code',
    });

    // Spaces are fine ("123 456" as the app shows it).
    await expect(
      service.verify(challengeToken, `${code.slice(0, 3)} ${code.slice(3)}`),
    ).resolves.toHaveProperty('accessToken');
    expect(await reasonOf(service.verify(challengeToken, code))).toMatchObject({
      reason: 'invalid-code',
    });
  });

  it('lets only one of two simultaneous requests use a code', async () => {
    const { user, secret } = await enrolled();
    const { challengeToken } = await service.challenge(user);
    const code = generateSync({ secret });

    const results = await Promise.allSettled([
      service.verify(challengeToken, code),
      service.verify(challengeToken, code),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it(`locks for ${LOCK_MINUTES} minutes after ${MAX_FAILED_ATTEMPTS} wrong codes`, async () => {
    const { user, secret } = await enrolled();
    const { challengeToken } = await service.challenge(user);
    const code = generateSync({ secret });
    const wrong = code === '000000' ? '111111' : '000000';

    // Enrolling signed in once; only what follows matters here.
    await audit.deleteMany({});

    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      await service.verify(challengeToken, wrong).catch(() => undefined);
    }
    const events = await audit.find().sort({ at: 1, _id: 1 }).lean();
    expect(events.map((event) => event.action)).toEqual([
      ...Array(MAX_FAILED_ATTEMPTS).fill('wrong-code'),
      'locked',
    ]);

    // Even the right code is refused while locked.
    expect(await reasonOf(service.verify(challengeToken, code))).toEqual({
      status: 429,
      reason: 'locked',
    });
    const saved = await users.findById(user._id).lean();
    expect(saved.twoFactor.lockedUntil.getTime()).toBeGreaterThan(
      Date.now() + (LOCK_MINUTES - 1) * 60_000,
    );

    // After the lock, the right code works and the counters are cleared.
    await users.updateOne(
      { _id: user._id },
      { $set: { 'twoFactor.lockedUntil': new Date(Date.now() - 1000) } },
    );
    await expect(service.verify(challengeToken, code)).resolves.toHaveProperty(
      'accessToken',
    );
    const after = await users.findById(user._id).lean();
    expect(after.twoFactor.failedAttempts).toBe(0);
    expect(after.twoFactor.lockedUntil).toBeUndefined();
  });

  it('counts a wrong code during setup too', async () => {
    const user = await admin();
    const { challengeToken } = await service.challenge(user);
    await service.setup(challengeToken);
    await service.verify(challengeToken, '000000').catch(() => undefined);
    // 000000 could be right by chance; either way setup is not broken.
    const saved = await users.findById(user._id).lean();
    expect(
      saved.twoFactor.failedAttempts + Number(saved.twoFactor.enabled),
    ).toBe(1);
  });

  describe('challenge tokens', () => {
    it('are refused when expired, forged or for a deleted user', async () => {
      const user = await admin();
      const expired = await jwt.signAsync(
        { sub: String(user._id), purpose: 'two-factor' },
        { secret: 'jwt-secret:two-factor-challenge', expiresIn: '-1s' },
      );
      const wrongPurpose = await jwt.signAsync(
        { sub: String(user._id) },
        { secret: 'jwt-secret:two-factor-challenge' },
      );
      // A login token is signed with a different key.
      const login = await jwt.signAsync({
        sub: String(user._id),
        purpose: 'two-factor',
      });

      for (const token of [
        expired,
        wrongPurpose,
        login,
        'garbage',
        undefined,
      ]) {
        expect(await reasonOf(service.setup(token))).toEqual({
          status: 401,
          reason: 'challenge-expired',
        });
      }

      const { challengeToken } = await service.challenge(user);
      await users.deleteOne({ _id: user._id });
      expect(await reasonOf(service.setup(challengeToken))).toMatchObject({
        reason: 'challenge-expired',
      });
    });

    it('end when the password or 2FA is reset after the password was typed', async () => {
      const user = await admin();
      const { challengeToken } = await service.challenge(user.toObject());
      await expect(service.setup(challengeToken)).resolves.toBeDefined();

      await users.updateOne({ _id: user._id }, { $inc: { sessionVersion: 1 } });
      expect(await reasonOf(service.setup(challengeToken))).toEqual({
        status: 401,
        reason: 'challenge-expired',
      });
      const fresh = await service.challenge(
        (await users.findById(user._id).lean())!,
      );
      await expect(service.setup(fresh.challengeToken)).resolves.toBeDefined();
    });

    it('are not accepted as a login by the API', async () => {
      const { challengeToken } = await service.challenge(await admin());
      const strategy = new JwtStrategy(
        config as never,
        { findOne: jest.fn().mockResolvedValue({}) } as never,
      );
      // Signed with another key, so passport rejects it before validate();
      // validate() also refuses its payload.
      expect(() =>
        jwt.verify(challengeToken, { secret: 'jwt-secret' }),
      ).toThrow();
      const payload = jwt.decode(challengeToken);
      await expect(strategy.validate(payload)).resolves.toBeNull();
    });
  });
});
