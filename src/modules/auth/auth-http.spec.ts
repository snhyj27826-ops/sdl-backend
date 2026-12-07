import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuditService } from '../audit/audit.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { TwoFactorService } from './two-factor.service';

// The validation pipe only runs over HTTP; direct controller calls skip it.
describe('Sign-in and registration over HTTP', () => {
  let app: INestApplication;
  const auth = {
    validateUser: jest.fn(),
    findStaff: jest.fn().mockResolvedValue(null),
    login: jest.fn().mockResolvedValue({ accessToken: 'token' }),
    register: jest.fn().mockResolvedValue({ accessToken: 'token' }),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: TwoFactorService, useValue: {} },
        { provide: AuditService, useValue: { record: jest.fn() } },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());
  afterAll(() => app.close());

  const post = (path: string) => request(app.getHttpServer()).post(path);

  it.each([
    ['no body', undefined],
    ['an empty object', {}],
    ['no password', { email: 'a@sdl.mk' }],
    ['an empty email', { email: '', password: 'secret' }],
    ['a number for the password', { email: 'a@sdl.mk', password: 123456 }],
    [
      'an over-long email',
      { email: `${'a'.repeat(320)}@sdl.mk`, password: 'x' },
    ],
  ])('login with %s is a 400, not a 500', async (_case, body) => {
    const response = await (body === undefined
      ? post('/auth/login')
      : post('/auth/login').send(body));
    expect(response.status).toBe(400);
    expect(auth.validateUser).not.toHaveBeenCalled();
  });

  it('signs in with email and password, and drops unknown fields', async () => {
    auth.validateUser.mockResolvedValue({ email: 'a@sdl.mk', role: 'user' });

    const response = await post('/auth/login').send({
      email: 'a@sdl.mk',
      password: 'secret',
      rememberMe: true,
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ accessToken: 'token' });
    expect(auth.validateUser).toHaveBeenCalledWith('a@sdl.mk', 'secret');
  });

  it('register without a body is a 400 and creates nothing', async () => {
    const response = await post('/auth/register');
    expect(response.status).toBe(400);
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('registers with the website form, names optional, unknown fields dropped', async () => {
    const form = {
      firstName: 'Ана',
      lastName: 'Петровска',
      nationality: 'Македонска',
      email: 'ana@sdl.mk',
      password: 'secret',
    };

    expect(
      (await post('/auth/register').send({ ...form, role: 'staff' })).status,
    ).toBe(201);
    expect(auth.register).toHaveBeenCalledWith(form);

    expect(
      (
        await post('/auth/register').send({
          email: 'b@sdl.mk',
          password: 'secret',
        })
      ).status,
    ).toBe(201);
  });
});
