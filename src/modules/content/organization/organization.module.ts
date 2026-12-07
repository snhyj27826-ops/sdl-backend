import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { OrganizationAdminController } from './organization-admin.controller';
import { OrganizationAdminService } from './organization-admin.service';
import { OrganizationController } from './organization.controller';
import { OrganizationService } from './organization.service';
import {
  OrganizationMember,
  OrganizationMemberSchema,
} from './organization-member.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: OrganizationMember.name, schema: OrganizationMemberSchema },
    ]),
  ],
  controllers: [OrganizationController, OrganizationAdminController],
  providers: [OrganizationService, OrganizationAdminService],
  exports: [OrganizationService],
})
export class OrganizationModule {}
