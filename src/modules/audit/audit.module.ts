import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { AccessLogController } from './access.controller';
import { AccessInterceptor } from './access.interceptor';
import { AccessEntry, AccessEntrySchema } from './access.schema';
import { AccessLogService } from './access.service';
import { AuditController } from './audit.controller';
import { AuditInterceptor } from './audit.interceptor';
import { AuditEntry, AuditEntrySchema } from './audit.schema';
import { AuditService } from './audit.service';
import { SignInAlertsService } from './sign-in-alerts.service';
import { EmailModule } from '../email/email.module';
import { User, UserSchema } from '../user/user.schema';

// Global, so sign-in code anywhere can record events. Also keeps the access
// log: who saw which member's data.
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AuditEntry.name, schema: AuditEntrySchema },
      { name: AccessEntry.name, schema: AccessEntrySchema },
      { name: User.name, schema: UserSchema },
    ]),
    EmailModule,
  ],
  controllers: [AuditController, AccessLogController],
  providers: [
    AuditService,
    SignInAlertsService,
    AccessLogService,
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AccessInterceptor },
  ],
  exports: [AuditService],
})
export class AuditModule {}
