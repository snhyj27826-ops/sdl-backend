import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { rateLimit } from 'express-rate-limit';
import { isTwoFactorDisabled } from './modules/auth/two-factor-switch';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
  }
  app.getHttpAdapter().getInstance().set('trust proxy', trustProxyHops);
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
  // Application PDFs and scanned forms contain personal data. They are only
  // served through the admin endpoints, never as public static files.
  app.use('/uploads/applications', (_req, res) => {
    res.status(404).end();
  });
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
  app.enableCors();
  app.setGlobalPrefix('api');
  app.useGlobalInterceptors(new LoggingInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());
  if (isTwoFactorDisabled()) {
    new Logger('Auth').warn(
      'Two-factor sign-in is OFF (TWO_FACTOR_DISABLED=true). Local development only.',
    );
  }
  await app.listen(process.env.PORT || 3000);
}
bootstrap().catch((err) => console.log(err));
