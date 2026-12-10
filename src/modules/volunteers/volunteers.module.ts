import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { EmailModule } from '../email/email.module';
import {
  VolunteersAdminController,
  VolunteersController,
} from './volunteers.controller';
import { Volunteer, VolunteerSchema } from './volunteer.schema';
import { VolunteersService } from './volunteers.service';

@Module({
  imports: [
    EmailModule,
    MongooseModule.forFeature([
      { name: Volunteer.name, schema: VolunteerSchema },
    ]),
  ],
  controllers: [VolunteersController, VolunteersAdminController],
  providers: [VolunteersService],
})
export class VolunteersModule {}
