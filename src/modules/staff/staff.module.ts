import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { User, UserSchema } from '../user/user.schema';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';
import { StaffInvitesService } from './staff-invites.service';
import { InviteController } from './invite.controller';
import { EmailModule } from '../email/email.module';

// Staff accounts of sdl-admin, managed by owners.
@Module({
  imports: [
    AuthModule,
    EmailModule,
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
  ],
  controllers: [StaffController, InviteController],
  providers: [StaffService, StaffInvitesService],
})
export class StaffModule {}
