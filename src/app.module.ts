import { MiddlewareConsumer, Module, RequestMethod } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthModule } from './modules/auth/auth.module';
import { UserModule } from './modules/user/user.module';
import { MongooseModule } from '@nestjs/mongoose';
import { LoggerMiddleware } from './common/middleware/logger.middleware';
import { ContentModule } from './modules/content/content.module';
import { UPLOADS_DIR } from './common/paths';
import { ServeStaticModule } from '@nestjs/serve-static';
import { ApplicationFormModule } from './modules/application-form/application-form.module';
import { ContactModule } from './modules/contact/contact.module';
import { mongoConfig } from './common/mongo-config';
import { MembershipModule } from './modules/membership/membership.module';
import { LinkPreviewModule } from './modules/link-preview/link-preview.module';
import { AuditModule } from './modules/audit/audit.module';
import { StaffModule } from './modules/staff/staff.module';
import { VolunteersModule } from './modules/volunteers/volunteers.module';
import { MunicipalitiesModule } from './common/municipalities/municipalities.controller';

@Module({
  imports: [
    ServeStaticModule.forRoot({
      rootPath: UPLOADS_DIR,
      serveRoot: '/uploads',
    }),
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: mongoConfig,
    }),
    AuthModule,
    UserModule,
    ContentModule,
    ApplicationFormModule,
    ContactModule,
    MembershipModule,
    LinkPreviewModule,
    AuditModule,
    StaffModule,
    VolunteersModule,
    MunicipalitiesModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LoggerMiddleware).forRoutes({
      path: '{*splat}',
      method: RequestMethod.ALL,
    });
  }
}
