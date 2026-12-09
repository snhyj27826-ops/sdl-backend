import { AuthModule } from '../auth/auth.module';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  ApplicationForm,
  ApplicationFormSchema,
} from '../application-form/application-form.schema';
import { MembershipController } from './membership.controller';
import { ProfileController } from './profile/profile.controller';
import { Counter, CounterSchema } from './members/counter.schema';
import { MemberDocumentsService } from './members/member-documents.service';
import { Member, MemberSchema } from './members/member.schema';
import { MembersService } from './members/members.service';
import { ScannedForm, ScannedFormSchema } from './scans/scanned-form.schema';
import { ScannedFormsService } from './scans/scanned-forms.service';
import { ProfileService } from './profile/profile.service';
import { MemberSyncService } from './sync/member-sync.service';
import { User, UserSchema } from '../user/user.schema';

// Party members: the daily import of website applications, paper forms typed
// in by admins, duplicate review and the documents behind each member.
@Module({
  imports: [
    // AuthService: a new token after the admin changes their own password.
    AuthModule,
    MongooseModule.forFeature([
      { name: Member.name, schema: MemberSchema },
      { name: Counter.name, schema: CounterSchema },
      { name: ScannedForm.name, schema: ScannedFormSchema },
      { name: ApplicationForm.name, schema: ApplicationFormSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [MembershipController, ProfileController],
  providers: [
    MembersService,
    MemberDocumentsService,
    MemberSyncService,
    ScannedFormsService,
    ProfileService,
  ],
})
export class MembershipModule {}
