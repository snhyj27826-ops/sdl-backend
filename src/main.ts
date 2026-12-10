import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { isTwoFactorDisabled } from './modules/auth/two-factor-switch';
import { corsOrigins } from './common/cors-origins';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
  }
  const express = app.getHttpAdapter().getInstance();
  express.set('trust proxy', trustProxyHops);
  express.disable('x-powered-by');
  // Security headers. The API answers JSON, uploaded files and a script-free
  // preview page for crawlers, so nothing it serves needs to run code or be
  // framed. Uploaded images stay loadable from other origins: sdl-admin
  // (admin.sdl.org.mk, and localhost:4300 locally) shows member photos.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: { action: 'deny' },
    }),
  );
  app.use(
    '/api/contact',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 5,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        message: 'Too many contact requests. Please try again later.',
      },
    }),
  );
  app.use(
    '/api/volunteers',
    rateLimit({
      windowMs: 60 * 60 * 1000,
      limit: 5,
      skip: (req) => req.method !== 'POST',
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        message: 'Too many sign-ups. Please try again later.',
      },
    }),
  );
  app.use(
    '/api/applications/party-rules-preview',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 60,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        message: 'Too many preview requests. Please try again later.',
      },
    }),
  );
  // Application PDFs and scanned forms contain personal data, and hidden
  // website files are not public. They are only served through the admin
  // endpoints, never as static files. nginx refuses both folders as well.
  for (const folder of ['/uploads/applications', '/uploads/hidden']) {
    app.use(folder, (_req, res) => {
      res.status(404).end();
    });
  }
  app.use(
    '/api/auth/login',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 20,
      standardHeaders: true,
      legacyHeaders: false,
      message: { message: 'Too many login attempts. Please try again later.' },
    }),
  );
  // Invitation links: a token is 32 random bytes, so this only slows down
  // someone trying many.
  app.use(
    '/api/auth/invite',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 30,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );
  app.use(
    '/api/auth/2fa',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: { message: 'Too many attempts. Please try again later.' },
    }),
  );
  // AI translation costs money per call: enough for a day of editing, not
  // for running up a bill from a stolen session.
  app.use(
    '/api/admin/translate',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 60,
      skip: (req) => req.method !== 'POST',
      standardHeaders: true,
      legacyHeaders: false,
      message: { message: 'Too many translations. Please try again later.' },
    }),
  );
  // Every sdl-admin call, per address: enough for a busy working session,
  // too few to copy out the member list or flood the disk with uploads if a
  // signed-in session falls into the wrong hands. Changes have their own,
  // lower limit.
  app.use(
    '/api/admin',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 1500,
      standardHeaders: true,
      legacyHeaders: false,
      message: { message: 'Too many requests. Please try again later.' },
    }),
  );
  app.use(
    '/api/admin',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 300,
      skip: (req) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
      standardHeaders: true,
      legacyHeaders: false,
      message: { message: 'Too many changes. Please try again later.' },
    }),
  );
  // Sign-in uses a bearer token, never cookies, so credentials stay off.
  app.enableCors({ origin: corsOrigins() });
  app.setGlobalPrefix('api');
  app.useGlobalInterceptors(new LoggingInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());
  if (isTwoFactorDisabled()) {
    new Logger('Auth').warn(
      'Two-factor sign-in is OFF (TWO_FACTOR_DISABLED=true). Local development only.',
    );
  }
  // Only nginx on the same machine talks to the backend, so by default it
  // listens on 127.0.0.1 and is unreachable from outside. That also keeps
  // TRUST_PROXY_HOPS honest: nobody can skip nginx and send a made-up
  // X-Forwarded-For. Set BIND_ADDRESS=0.0.0.0 only behind another firewall.
  await app.listen(
    process.env.PORT || 3000,
    process.env.BIND_ADDRESS || '127.0.0.1',
  );
}
bootstrap().catch((err) => console.log(err));
