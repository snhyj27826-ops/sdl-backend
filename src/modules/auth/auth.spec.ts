import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { mockExecutionContext } from '../../test-utils/mongoose-mock';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { JwtStrategy } from './jwt.strategy';
import { Role } from './roles.enum';
import { RolesGuard } from './roles.guard';
import { ROLES_KEY, Roles } from '../../common/decorators/roles.decorator';

describe('AuthService', () => {
  const userService = { findOne: jest.fn(), create: jest.fn() };
  const jwtService = { sign: jest.fn().mockReturnValue('signed-token') };
  const lean = (value: unknown) => ({
    orFail: () => ({ lean: () => ({ exec: () => Promise.resolve(value) }) }),
  });
  const users = {
    updateOne: jest.fn().mockResolvedValue({}),
    findOneAndUpdate: jest.fn(),
  };
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(
      userService as never,
      jwtService as never,
      users as never,
    );
  });

  describe('validateUser', () => {
    it('rejects an unknown email as invalid credentials', async () => {
      userService.findOne.mockResolvedValue(null);
      await expect(service.validateUser('a@b.c', 'pw')).rejects.toThrow(
        new UnauthorizedException('Invalid email or password'),
      );
    });

    it('refuses a turned-off account like a wrong password', async () => {
      const hash = await bcrypt.hash('secret', 4);
      userService.findOne.mockResolvedValue({
        password: hash,
        disabledAt: new Date(),
      });
      await expect(service.validateUser('a@b.c', 'secret')).rejects.toThrow(
        new UnauthorizedException('Invalid email or password'),
      );
    });

    it('returns the user without the password when it matches', async () => {
      const hash = await bcrypt.hash('secret', 4);
      userService.findOne.mockResolvedValue({
        password: hash,
        toObject: () => ({ email: 'a@b.c', password: hash, role: 'user' }),
      });

      const user = await service.validateUser('a@b.c', 'secret');

      expect(user).toEqual({ email: 'a@b.c', role: 'user' });
    });

    it('finds staff accounts only, for logging failed sign-ins', async () => {
      userService.findOne.mockResolvedValueOnce({ role: 'staff', email: 's' });
      await expect(service.findStaff('s')).resolves.toMatchObject({
        email: 's',
      });
      userService.findOne.mockResolvedValueOnce({ role: 'user' });
      await expect(service.findStaff('u')).resolves.toBeNull();
      userService.findOne.mockResolvedValueOnce(null);
      await expect(service.findStaff('x')).resolves.toBeNull();
      await expect(service.findStaff({ $ne: '' })).resolves.toBeNull();
    });

    it('rejects a wrong password the same way as an unknown email', async () => {
      const hash = await bcrypt.hash('secret', 4);
      userService.findOne.mockResolvedValue({
        password: hash,
        toObject: jest.fn(),
      });

      await expect(service.validateUser('a@b.c', 'wrong')).rejects.toThrow(
        new UnauthorizedException('Invalid email or password'),
      );
      await expect(service.validateUser('a@b.c', undefined)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  it('login signs a payload with email, id, role and session version', async () => {
    const result = await service.login({
      email: 'a@b.c',
      _id: 'id1',
      role: 'admin',
    });

    expect(jwtService.sign).toHaveBeenCalledWith({
      username: 'a@b.c',
      sub: 'id1',
      role: 'admin',
      sv: 0,
    });
    expect(result).toEqual({ accessToken: 'signed-token' });
    await service.login({ email: 'a@b.c', _id: 'id1', sessionVersion: 4 });
    expect(jwtService.sign).toHaveBeenLastCalledWith(
      expect.objectContaining({ sv: 4 }),
    );
  });

  it('ends every session by raising the session version', async () => {
    await service.endSessions('id1');
    expect(users.updateOne).toHaveBeenCalledWith(
      { _id: 'id1' },
      { $inc: { sessionVersion: 1 } },
    );
  });

  it('renews this session with the raised version', async () => {
    users.findOneAndUpdate.mockReturnValue(
      lean({ email: 'a@b.c', _id: 'id1', role: 'staff', sessionVersion: 3 }),
    );
    await expect(service.renewSession('id1')).resolves.toEqual({
      accessToken: 'signed-token',
    });
    expect(users.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'id1' },
      { $inc: { sessionVersion: 1 } },
      { returnDocument: 'after' },
    );
    expect(jwtService.sign).toHaveBeenCalledWith(
      expect.objectContaining({ sv: 3 }),
    );
  });

  describe('register', () => {
    it('rejects an existing email', async () => {
      userService.findOne.mockResolvedValue({ email: 'a@b.c' });
      await expect(
        service.register({ email: 'a@b.c', password: 'x' }),
      ).rejects.toThrow(ConflictException);
      expect(userService.create).not.toHaveBeenCalled();
    });

    it('creates the user and returns a token', async () => {
      userService.findOne.mockResolvedValue(null);
      userService.create.mockResolvedValue({
        email: 'a@b.c',
        _id: 'id1',
        role: 'user',
      });

      await expect(
        service.register({ email: 'a@b.c', password: 'x' }),
      ).resolves.toEqual({ accessToken: 'signed-token' });
      expect(userService.create).toHaveBeenCalledWith({
        email: 'a@b.c',
        password: 'x',
      });
    });

    it('ignores a role sent in the request', async () => {
      userService.findOne.mockResolvedValue(null);
      userService.create.mockResolvedValue({ email: 'a@b.c', _id: 'id1' });

      await service.register({
        email: 'a@b.c',
        password: 'x',
        firstName: 'A',
        role: 'staff',
      });

      expect(userService.create).toHaveBeenCalledWith({
        email: 'a@b.c',
        password: 'x',
        firstName: 'A',
      });
    });
  });
});

describe('AuthController', () => {
  const authService = {
    endSessions: jest.fn().mockResolvedValue(undefined),
    register: jest.fn().mockResolvedValue({ accessToken: 'r' }),
    validateUser: jest.fn().mockResolvedValue({ email: 'a@b.c' }),
    login: jest.fn().mockResolvedValue({ accessToken: 'l' }),
    findStaff: jest.fn().mockResolvedValue(null),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const twoFactorService = {
    challenge: jest.fn().mockResolvedValue({ twoFactorRequired: true }),
    setup: jest.fn().mockResolvedValue('setup'),
    verify: jest.fn().mockResolvedValue({ accessToken: 'v' }),
  };
  const controller = new AuthController(
    authService as never,
    twoFactorService as never,
    audit as never,
  );
  beforeEach(() => audit.record.mockClear());

  it('register delegates to the service', async () => {
    await expect(
      controller.register({ email: 'a@b.c', password: 'x' }),
    ).resolves.toEqual({ accessToken: 'r' });
  });

  it('login validates then logs in', async () => {
    await expect(
      controller.login({ email: 'a@b.c', password: 'x' }),
    ).resolves.toEqual({ accessToken: 'l' });
    expect(authService.validateUser).toHaveBeenCalledWith('a@b.c', 'x');
    expect(authService.login).toHaveBeenCalledWith({ email: 'a@b.c' });
  });

  it('asks staff for a code instead of logging them in', async () => {
    const admin = { _id: 'id1', email: 'a@b.c', role: 'staff' };
    authService.validateUser.mockResolvedValueOnce(admin);
    authService.login.mockClear();

    await expect(
      controller.login({ email: 'a@b.c', password: 'x' }),
    ).resolves.toEqual({ twoFactorRequired: true });
    expect(twoFactorService.challenge).toHaveBeenCalledWith(admin);
    expect(authService.login).not.toHaveBeenCalled();
  });

  it('signs staff in with the password alone when 2FA is off locally', async () => {
    const admin = { _id: 'id1', email: 'a@b.c', role: 'staff' };
    authService.validateUser.mockResolvedValueOnce(admin);
    twoFactorService.challenge.mockClear();
    const nodeEnv = process.env.NODE_ENV;
    process.env.TWO_FACTOR_DISABLED = 'true';
    process.env.NODE_ENV = 'development';
    try {
      await expect(
        controller.login({ email: 'a@b.c', password: 'x' }, '203.0.113.7'),
      ).resolves.toEqual({ accessToken: 'l' });
      expect(twoFactorService.challenge).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith({
        area: 'sign-in',
        action: 'signed-in',
        actorId: 'id1',
        actorEmail: 'a@b.c',
        ip: '203.0.113.7',
      });
    } finally {
      delete process.env.TWO_FACTOR_DISABLED;
      process.env.NODE_ENV = nodeEnv;
    }
  });

  it('logs a wrong password for a staff account only', async () => {
    const refused = new Error('Invalid email or password');
    authService.validateUser.mockRejectedValueOnce(refused);
    authService.findStaff.mockResolvedValueOnce({
      _id: 'id1',
      email: 'ana@sdl.mk',
    });
    await expect(
      controller.login({ email: 'ana@sdl.mk', password: 'x' }, '203.0.113.7'),
    ).rejects.toBe(refused);
    expect(audit.record).toHaveBeenCalledWith({
      area: 'sign-in',
      action: 'wrong-password',
      actorId: 'id1',
      actorEmail: 'ana@sdl.mk',
      ip: '203.0.113.7',
    });

    audit.record.mockClear();
    authService.validateUser.mockRejectedValueOnce(refused);
    await expect(
      controller.login({ email: 'someone@x.y', password: 'x' }),
    ).rejects.toBe(refused);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not log website users signing in', async () => {
    await controller.login({ email: 'a@b.c', password: 'x' });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('delegates the two-factor steps', async () => {
    await expect(
      controller.setupTwoFactor({ challengeToken: 't' }),
    ).resolves.toBe('setup');
    await expect(
      controller.verifyTwoFactor(
        { challengeToken: 't', code: '123456' },
        '203.0.113.7',
      ),
    ).resolves.toEqual({ accessToken: 'v' });
    expect(twoFactorService.verify).toHaveBeenCalledWith(
      't',
      '123456',
      '203.0.113.7',
    );
  });

  it('signs out by ending every session, logged for staff', async () => {
    const staff = { userId: 'id1', email: 'ana@sdl.mk', role: 'staff' };
    await expect(
      controller.logout({ user: staff }, '203.0.113.7'),
    ).resolves.toBeUndefined();
    expect(authService.endSessions).toHaveBeenCalledWith('id1');
    expect(audit.record).toHaveBeenCalledWith({
      area: 'sign-in',
      action: 'signed-out',
      actorId: 'id1',
      actorEmail: 'ana@sdl.mk',
      ip: '203.0.113.7',
    });

    audit.record.mockClear();
    await controller.logout({ user: { ...staff, role: 'user' } });
    expect(authService.endSessions).toHaveBeenCalledTimes(2);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('profile returns the request user', async () => {
    await expect(controller.profile({ user: { id: 1 } })).resolves.toEqual({
      id: 1,
    });
  });
});

describe('JwtStrategy', () => {
  const configService = { get: jest.fn().mockReturnValue('jwt-secret') };
  const userService = { findOne: jest.fn() };
  const strategy = new JwtStrategy(
    configService as never,
    userService as never,
  );

  it('reads the secret from config', () => {
    const get = jest.fn().mockReturnValue('jwt-secret');
    new JwtStrategy({ get } as never, userService as never);
    expect(get).toHaveBeenCalledWith('JWT_SECRET');
  });

  it('returns null when the user no longer exists', async () => {
    userService.findOne.mockResolvedValue(null);
    await expect(strategy.validate({ username: 'a@b.c' })).resolves.toBeNull();
  });

  it('rejects tokens that are not login tokens', async () => {
    userService.findOne.mockClear();
    await expect(
      strategy.validate({ sub: 'id1', purpose: 'two-factor' }),
    ).resolves.toBeNull();
    await expect(
      strategy.validate({ username: 'a@b.c', purpose: 'two-factor' }),
    ).resolves.toBeNull();
    expect(userService.findOne).not.toHaveBeenCalled();
  });

  it('takes the role and permissions from the database, not the token', async () => {
    userService.findOne.mockResolvedValue({
      role: 'staff',
      permissions: ['videos'],
    });
    await expect(
      strategy.validate({ username: 'a@b.c', sub: 'id1', role: 'admin' }),
    ).resolves.toEqual({
      userId: 'id1',
      email: 'a@b.c',
      role: 'staff',
      permissions: ['videos'],
      scope: { all: false, municipalities: [] },
    });
  });

  it('ends the sessions of a turned-off account', async () => {
    userService.findOne.mockResolvedValue({
      role: 'staff',
      permissions: ['all'],
      disabledAt: new Date(),
    });
    await expect(
      strategy.validate({ username: 'a@b.c', sub: 'id1' }),
    ).resolves.toBeNull();
  });

  it('ends sessions from before a sign-out or reset', async () => {
    userService.findOne.mockResolvedValue({ role: 'staff', sessionVersion: 2 });
    for (const sv of [undefined, 0, 1, 3]) {
      await expect(
        strategy.validate({ username: 'a@b.c', sub: 'id1', sv }),
      ).resolves.toBeNull();
    }
    await expect(
      strategy.validate({ username: 'a@b.c', sub: 'id1', sv: 2 }),
    ).resolves.toMatchObject({ userId: 'id1' });
  });

  it('accepts tokens from before session versions for untouched accounts', async () => {
    userService.findOne.mockResolvedValue({ role: 'staff' });
    await expect(
      strategy.validate({ username: 'a@b.c', sub: 'id1' }),
    ).resolves.toMatchObject({ userId: 'id1' });
  });

  it('gives an account without permissions an empty list', async () => {
    userService.findOne.mockResolvedValue({ role: 'user' });
    await expect(
      strategy.validate({ username: 'a@b.c', sub: 'id1' }),
    ).resolves.toMatchObject({ role: 'user', permissions: [] });
  });
});

describe('JwtAuthGuard', () => {
  const guard = new JwtAuthGuard();

  it('returns the user when present', () => {
    expect(guard.handleRequest(null, { id: 1 }, null)).toEqual({ id: 1 });
  });

  it('rethrows the passport error', () => {
    const error = new Error('bad');
    expect(() => guard.handleRequest(error, null, null)).toThrow(error);
  });

  it('throws Unauthorized with the info message when there is no user', () => {
    expect(() =>
      guard.handleRequest(null, false, { message: 'jwt expired' }),
    ).toThrow(new UnauthorizedException('jwt expired'));
    expect(() => guard.handleRequest(null, false, undefined)).toThrow(
      UnauthorizedException,
    );
  });

  it('delegates canActivate to passport', async () => {
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ headers: {} }),
        getResponse: () => ({}),
      }),
      getHandler: () => () => {},
      getClass: () => class {},
    } as never;

    await expect(guard.canActivate(context)).rejects.toThrow();
  });
});

describe('RolesGuard', () => {
  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);

  it('allows routes without @Roles', () => {
    expect(
      guard.canActivate(mockExecutionContext({ user: { role: 'user' } })),
    ).toBe(true);
  });

  it('checks the user role against @Roles', () => {
    class Target {
      @Roles(Role.Staff)
      handler() {}
    }
    const handler = Target.prototype.handler;
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([Role.Staff]);

    expect(
      guard.canActivate(
        mockExecutionContext({ user: { role: 'staff' } }, handler),
      ),
    ).toBe(true);
    expect(
      guard.canActivate(
        mockExecutionContext({ user: { role: 'user' } }, handler),
      ),
    ).toBe(false);
  });
});
