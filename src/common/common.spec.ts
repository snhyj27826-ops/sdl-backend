import {
  BadRequestException,
  ExecutionContext,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { EventEmitter } from 'events';
import { lastValueFrom, of } from 'rxjs';
import { UserDecorator } from './decorators/user.decorator';
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { LoggingInterceptor } from './interceptors/logging.interceptor';
import { isLocale, LOCALES } from './localization/localization';
import { LoggerMiddleware } from './middleware/logger.middleware';
import { mockExecutionContext } from '../test-utils/mongoose-mock';

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();

  const host = () => {
    const response = { status: jest.fn(), json: jest.fn() };
    response.status.mockReturnValue(response);
    return {
      response,
      host: {
        switchToHttp: () => ({
          getResponse: () => response,
          getRequest: () => ({ method: 'POST', url: '/x' }),
        }),
      } as never,
    };
  };

  it('uses the status and body of an HttpException', () => {
    const { response, host: h } = host();
    filter.catch(new BadRequestException('nope'), h);

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        path: '/x',
        message: expect.objectContaining({ message: 'nope' }),
      }),
    );
  });

  it('maps unknown errors to 500 and logs the stack', () => {
    const { response, host: h } = host();
    filter.catch(new Error('kaboom'), h);

    expect(response.status).toHaveBeenCalledWith(
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Internal server error' }),
    );
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      expect.stringContaining('kaboom'),
    );
  });

  it('handles errors without a stack and non-Error values', () => {
    const { response, host: h } = host();
    const error = new Error('no stack');
    error.stack = undefined;
    filter.catch(error, h);
    filter.catch('string thrown', h);

    expect(response.status).toHaveBeenCalledTimes(2);
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      expect.stringContaining('no stack'),
    );
  });
});

describe('LoggingInterceptor', () => {
  it('logs method, url and duration once the handler emits', async () => {
    const interceptor = new LoggingInterceptor();
    const result = interceptor.intercept(
      mockExecutionContext({ method: 'GET', url: '/media' }),
      { handle: () => of('value') },
    ) as ReturnType<typeof of>;

    await expect(lastValueFrom(result)).resolves.toBe('value');
    expect(Logger.prototype.log).toHaveBeenCalledWith(
      expect.stringMatching(/^GET \/media \d+ms$/),
    );
  });
});

describe('LoggerMiddleware', () => {
  it('logs the request when the response finishes', () => {
    const middleware = new LoggerMiddleware();
    const res = Object.assign(new EventEmitter(), { statusCode: 201 });
    const next = jest.fn();
    const req = {
      method: 'POST',
      originalUrl: '/contact',
      ip: '1.2.3.4',
      get: jest.fn().mockReturnValue('jest'),
    };

    middleware.use(req as never, res as never, next);
    expect(next).toHaveBeenCalled();
    expect(Logger.prototype.log).not.toHaveBeenCalled();

    res.emit('finish');
    expect(Logger.prototype.log).toHaveBeenCalledWith(
      'POST /contact 201 - jest 1.2.3.4',
    );
  });

  it('falls back to an empty user agent', () => {
    const middleware = new LoggerMiddleware();
    const res = Object.assign(new EventEmitter(), { statusCode: 200 });
    middleware.use(
      {
        method: 'GET',
        originalUrl: '/',
        ip: 'ip',
        get: () => undefined,
      } as never,
      res as never,
      jest.fn(),
    );
    res.emit('finish');
    expect(Logger.prototype.log).toHaveBeenCalledWith('GET / 200 -  ip');
  });
});

describe('localization', () => {
  it('recognises supported locales only', () => {
    expect(LOCALES).toEqual(['en', 'sr', 'mk']);
    expect(isLocale('mk')).toBe(true);
    expect(isLocale('de')).toBe(false);
  });
});

describe('UserDecorator', () => {
  it('returns request.user', () => {
    class Target {
      handler(@UserDecorator() _user: unknown) {}
    }
    const metadata = Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      Target,
      'handler',
    );
    const { factory } = metadata[Object.keys(metadata)[0]];
    const ctx = mockExecutionContext({ user: { id: 7 } }) as ExecutionContext;

    expect(factory(undefined, ctx)).toEqual({ id: 7 });
  });
});

describe('paths', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
    jest.resetModules();
  });

  it('defaults to <project>/assets and <project>/uploads', () => {
    delete process.env.ASSETS_DIR;
    delete process.env.UPLOADS_DIR;
    jest.isolateModules(() => {
      const paths = require('./paths');
      expect(paths.ASSETS_DIR).toBe(
        require('path').resolve(__dirname, '..', '..', 'assets'),
      );
      expect(paths.UPLOADS_DIR).toBe(
        require('path').resolve(__dirname, '..', '..', 'uploads'),
      );
    });
  });

  it('reads .env, keeping values already set, but never in tests', () => {
    const { mkdtempSync, writeFileSync } = require('fs');
    const dir = mkdtempSync(
      require('path').join(require('os').tmpdir(), 'env-'),
    );
    const file = require('path').join(dir, '.env');
    writeFileSync(file, 'SDL_TEST_A=from-file\nSDL_TEST_B=from-file\n');
    const { loadEnvFile } = require('./paths');

    const inTests: Record<string, string> = { NODE_ENV: 'test' };
    loadEnvFile(file, inTests);
    expect(inTests.SDL_TEST_B).toBeUndefined();

    const env: Record<string, string> = {
      NODE_ENV: 'production',
      SDL_TEST_A: 'preset',
    };
    loadEnvFile(file, env);
    expect(env.SDL_TEST_A).toBe('preset');
    expect(env.SDL_TEST_B).toBe('from-file');

    const none: Record<string, string> = {};
    loadEnvFile(require('path').join(dir, 'missing.env'), none);
    expect(none).toEqual({});
  });

  it('honours ASSETS_DIR and UPLOADS_DIR', () => {
    process.env.ASSETS_DIR = '/srv/assets';
    process.env.UPLOADS_DIR = '/srv/uploads';
    jest.isolateModules(() => {
      const paths = require('./paths');
      expect(paths.ASSETS_DIR).toBe('/srv/assets');
      expect(paths.UPLOADS_DIR).toBe('/srv/uploads');
    });
  });
});
