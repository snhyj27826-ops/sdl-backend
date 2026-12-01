import {
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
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
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(userService as never, jwtService as never);
  });

  describe('validateUser', () => {
    it('throws NotFound when the email is unknown', async () => {
      userService.findOne.mockResolvedValue(null);
      await expect(service.validateUser('a@b.c', 'pw')).rejects.toThrow(
        NotFoundException,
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

    it('returns undefined when the password does not match', async () => {
      const hash = await bcrypt.hash('secret', 4);
      userService.findOne.mockResolvedValue({
        password: hash,
        toObject: jest.fn(),
      });

      await expect(
        service.validateUser('a@b.c', 'wrong'),
      ).resolves.toBeUndefined();
    });
  });

  it('login signs a payload with email, id and role', async () => {
    const result = await service.login({
      email: 'a@b.c',
      _id: 'id1',
      role: 'admin',
    });

    expect(jwtService.sign).toHaveBeenCalledWith({
      username: 'a@b.c',
      sub: 'id1',
      role: 'admin',
    });
    expect(result).toEqual({ accessToken: 'signed-token' });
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
  });
});

describe('AuthController', () => {
  const authService = {
    register: jest.fn().mockResolvedValue({ accessToken: 'r' }),
    validateUser: jest.fn().mockResolvedValue({ email: 'a@b.c' }),
    login: jest.fn().mockResolvedValue({ accessToken: 'l' }),
  };
  const controller = new AuthController(authService as never);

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

  it('maps the payload to the request user', async () => {
    userService.findOne.mockResolvedValue({});
    await expect(
      strategy.validate({ username: 'a@b.c', sub: 'id1', role: 'admin' }),
    ).resolves.toEqual({ userId: 'id1', email: 'a@b.c', role: 'admin' });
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
      @Roles(Role.Admin)
      handler() {}
    }
    const handler = Target.prototype.handler;
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([Role.Admin]);

    expect(
      guard.canActivate(
        mockExecutionContext({ user: { role: 'admin' } }, handler),
      ),
    ).toBe(true);
    expect(
      guard.canActivate(
        mockExecutionContext({ user: { role: 'user' } }, handler),
      ),
    ).toBe(false);
  });
});
